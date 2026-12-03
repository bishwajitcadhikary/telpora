use app::models::Announcement;
use laravel::testing::prelude::*;

#[laravel::test]
async fn regions_and_client_latest_discovery_endpoints_work(app: Application) -> laravel::Result<()> {
    let regions_resp = app.get("/api/v1/regions").await;
    regions_resp.assert_ok();
    let regions_json: serde_json::Value = regions_resp.json();
    assert!(regions_json["default_region"].as_str().is_some());
    let list = regions_json["regions"].as_array().expect("regions array");
    assert!(!list.is_empty());
    assert!(list[0]["edge_url"].as_str().unwrap_or("").contains("/_telpora/connect"));
    assert!(list[0]["ping_url"].as_str().unwrap_or("").contains("/_telpora/ping"));

    let ann = Announcement::factory()
        .state(|a, _| {
            a.title("Min Version")
                .message("Upgrade soon.")
                .min_client_version(Some("0.2.0".to_owned()))
                .block_below_min_version(true)
                .is_active(true)
        })
        .create()
        .await?;

    let latest_resp = app.get("/api/v1/client/latest").await;
    latest_resp.assert_ok();
    let latest_json: serde_json::Value = latest_resp.json();
    assert!(latest_json["latest_version"].as_str().is_some());
    assert_eq!(latest_json["min_client_version"].as_str(), Some("0.2.0"));
    assert_eq!(latest_json["block_below_min_version"].as_bool(), Some(true));

    ann.delete().await?;
    Ok(())
}
