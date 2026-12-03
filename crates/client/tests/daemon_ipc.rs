use std::fs;
use std::time::Duration;

use telpora_client::daemon::client::DaemonClient;
use telpora_client::daemon::protocol::DaemonEvent;
use telpora_client::daemon::server::{DaemonServerHandle, DaemonStartOptions};
use telpora_client::daemon::store::record_vite_hot_journal;
use telpora_client::daemon::{meta_path, socket_path};
use telpora_client::inspector::breakpoints::BreakpointRule;
use telpora_client::inspector::mocks::MockRule;
use telpora_client::inspector::store::{EntryFilter, InspectorEvent, TrafficEntry, TrafficKind, now_millis};

#[tokio::test]
async fn daemon_ipc_persists_rules_syncs_multiple_clients_and_recovers_vite_hot() {
    let temp_dir = std::env::temp_dir().join(format!(
        "telpora-daemon-test-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4().simple()
    ));
    fs::create_dir_all(&temp_dir).expect("create temp dir");
    // SAFETY: test runs in isolated binary process for daemon_ipc integration test.
    unsafe {
        std::env::set_var("TELPORA_DAEMON_DIR", &temp_dir);
        std::env::set_var("TELPORA_CONFIG_DIR", &temp_dir);
    }

    // 1. Simulate a crashed Vite `public/hot` rewrite left behind from a previous SIGKILL.
    let fake_hot = temp_dir.join("hot");
    fs::write(&fake_hot, "https://stale-tunnel.tpl.qd.je\n").expect("write stale hot");
    record_vite_hot_journal(&fake_hot, "http://[::1]:5173\n").expect("record journal");

    // 2. Start daemon #1 (should auto-recover `hot` file on boot).
    let handle = DaemonServerHandle::start(DaemonStartOptions {
        enable_inspector: false,
        inspector_port: None,
    })
    .await
    .expect("daemon should start");

    assert_eq!(
        fs::read_to_string(&fake_hot).expect("read recovered hot"),
        "http://[::1]:5173\n",
        "daemon boot must restore crashed Vite public/hot from journal"
    );

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let sock = socket_path().expect("socket path");
        let sock_mode = fs::metadata(&sock).expect("sock meta").permissions().mode() & 0o777;
        assert_eq!(sock_mode, 0o600, "Unix socket must be 0600");
        let meta = meta_path().expect("meta path");
        let meta_mode = fs::metadata(&meta).expect("meta file").permissions().mode() & 0o777;
        assert_eq!(meta_mode, 0o600, "Daemon metadata file must be 0600");
    }

    // 3. Connect two independent IPC clients (simulating CLI + Desktop).
    let client_a = DaemonClient::try_connect()
        .await
        .expect("try_connect A")
        .expect("client A connected");
    let client_b = DaemonClient::try_connect()
        .await
        .expect("try_connect B")
        .expect("client B connected");

    let health = client_a.health().await.expect("health ok");
    assert!(health.ok);
    assert_eq!(health.active_tunnels, 0);

    let mut events_b = client_b.subscribe_events().await.expect("subscribe B");

    // Drain initial snapshot event on client B.
    let first_evt = tokio::time::timeout(Duration::from_secs(2), events_b.recv())
        .await
        .expect("initial event timeout")
        .expect("initial event");
    assert!(matches!(first_evt, DaemonEvent::Tunnel(_)));

    // 4. Client A upserts a Breakpoint & Mock rule; Client B sees RulesChanged + reads both.
    let bp = client_a
        .breakpoints_upsert(&BreakpointRule {
            id: String::new(),
            name: "Pause Stripe".to_owned(),
            enabled: true,
            method: Some("POST".to_owned()),
            path_pattern: "/webhooks/stripe*".to_owned(),
            tunnel_key: None,
        })
        .await
        .expect("upsert breakpoint");
    let mock = client_a
        .mocks_upsert(&MockRule {
            id: String::new(),
            name: "Mock Health".to_owned(),
            enabled: true,
            method: Some("GET".to_owned()),
            path_pattern: "/health".to_owned(),
            tunnel_key: None,
            status: 200,
            headers: vec![("content-type".to_owned(), "application/json".to_owned())],
            body: r#"{"ok":true}"#.to_owned(),
            delay_ms: 0,
        })
        .await
        .expect("upsert mock");

    let mut saw_rules_changed = false;
    for _ in 0..4 {
        if let Ok(Some(evt)) = tokio::time::timeout(Duration::from_secs(2), events_b.recv()).await
            && matches!(evt, DaemonEvent::RulesChanged)
        {
            saw_rules_changed = true;
            break;
        }
    }
    assert!(saw_rules_changed, "Client B must receive RulesChanged event");
    assert_eq!(client_b.breakpoints_list().await.expect("bp list").len(), 1);
    assert_eq!(client_b.mocks_list().await.expect("mock list").len(), 1);

    // 5. Record a traffic entry in daemon runtime and verify Client B receives live EntryCreated delta.
    handle.runtime.inspector.record_entry(TrafficEntry {
        id: "entry-sync-1".to_owned(),
        parent_entry_id: None,
        tunnel_key: "primary".to_owned(),
        scope_key: "http:demo".to_owned(),
        public_url: "https://demo.tpl.qd.je".to_owned(),
        local_target: "http://127.0.0.1:3000".to_owned(),
        kind: TrafficKind::Http,
        method: "POST".to_owned(),
        path: "/webhooks/stripe".to_owned(),
        query: None,
        status: Some(200),
        duration_ms: Some(12),
        started_at_ms: now_millis(),
        request_headers: vec![],
        request_body: Some(r#"{"type":"invoice.paid"}"#.to_owned()),
        request_body_skipped: None,
        response_headers: vec![],
        response_body: Some("ok".to_owned()),
        response_body_skipped: None,
        webhook: None,
        ws_frames: vec![],
        sse_events: vec![],
    });

    let mut saw_entry_created = false;
    for _ in 0..4 {
        if let Ok(Some(DaemonEvent::Inspector(InspectorEvent::EntryCreated { entry }))) =
            tokio::time::timeout(Duration::from_secs(2), events_b.recv()).await
            && entry.id == "entry-sync-1"
        {
            saw_entry_created = true;
            break;
        }
    }
    assert!(
        saw_entry_created,
        "Client B must stream EntryCreated delta over Unix WS"
    );

    // 6. Gracefully shut down daemon #1 and start daemon #2: persisted breakpoints, mocks & traffic survive!
    handle.shutdown().await;

    let handle2 = DaemonServerHandle::start(DaemonStartOptions {
        enable_inspector: false,
        inspector_port: None,
    })
    .await
    .expect("daemon #2 should start");

    let client_c = DaemonClient::try_connect()
        .await
        .expect("try_connect C")
        .expect("client C connected");

    let persisted_bps = client_c.breakpoints_list().await.expect("persisted bps");
    assert_eq!(persisted_bps.len(), 1);
    assert_eq!(persisted_bps[0].id, bp.id);

    let persisted_mocks = client_c.mocks_list().await.expect("persisted mocks");
    assert_eq!(persisted_mocks.len(), 1);
    assert_eq!(persisted_mocks[0].id, mock.id);

    let persisted_entries = client_c
        .inspector_list(&EntryFilter::default())
        .await
        .expect("persisted entries");
    assert_eq!(persisted_entries.len(), 1);
    assert_eq!(persisted_entries[0].id, "entry-sync-1");

    // 7. Verify per-tunnel capture pause, stats, and scoped clear over Unix IPC.
    let paused = client_c
        .inspector_set_capture_paused("http:demo", true)
        .await
        .expect("pause capture");
    assert_eq!(paused, vec!["http:demo".to_owned()]);
    let stats = client_c.inspector_tunnel_stats().await.expect("tunnel stats");
    assert!(stats.get("http:demo").is_some_and(|s| s.total == 1 && s.capture_paused));
    client_c
        .inspector_clear(Some("http:other"))
        .await
        .expect("clear unrelated tunnel");
    assert_eq!(
        client_c
            .inspector_list(&EntryFilter::default())
            .await
            .expect("list after unrelated clear")
            .len(),
        1
    );
    client_c
        .inspector_clear(Some("http:demo"))
        .await
        .expect("clear demo tunnel");
    assert!(
        client_c
            .inspector_list(&EntryFilter::default())
            .await
            .expect("list after demo clear")
            .is_empty()
    );

    handle2.shutdown().await;
    let _ = fs::remove_dir_all(&temp_dir);
}
