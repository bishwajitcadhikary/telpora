use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};

use bytes::Bytes;
use http_body_util::BodyExt;
use hyper::body::{Body, Frame};

use crate::inspector::store::{InspectorStore, SseEventRecord, WsFrameRecord, now_millis};

/// Lightweight incremental RFC 6455 WebSocket frame sniffer.
/// Observes raw bytes flowing in one direction without altering the wire stream.
pub struct WsFrameSniffer {
    buf: Vec<u8>,
    direction: String,
    entry_id: String,
    store: Arc<InspectorStore>,
}

impl WsFrameSniffer {
    pub fn new(direction: &str, entry_id: String, store: Arc<InspectorStore>) -> Self {
        Self {
            buf: Vec::new(),
            direction: direction.to_owned(),
            entry_id,
            store,
        }
    }

    pub fn feed(&mut self, chunk: &[u8]) {
        if self.buf.len().saturating_add(chunk.len()) > 256 * 1024 {
            // Keep sniffer memory bounded on giant binary transfers.
            self.buf.clear();
            return;
        }
        self.buf.extend_from_slice(chunk);

        while let Some((consumed, frame)) = parse_one_ws_frame(&self.buf, &self.direction) {
            self.buf.drain(..consumed);
            self.store.push_ws_frame(&self.entry_id, frame);
        }
    }
}

fn parse_one_ws_frame(buf: &[u8], direction: &str) -> Option<(usize, WsFrameRecord)> {
    if buf.len() < 2 {
        return None;
    }
    let b0 = buf[0];
    let b1 = buf[1];
    let opcode_num = b0 & 0x0f;
    let masked = (b1 & 0x80) != 0;
    let mut payload_len = (b1 & 0x7f) as usize;
    let mut offset = 2usize;

    if payload_len == 126 {
        if buf.len() < offset + 2 {
            return None;
        }
        payload_len = u16::from_be_bytes([buf[offset], buf[offset + 1]]) as usize;
        offset += 2;
    } else if payload_len == 127 {
        if buf.len() < offset + 8 {
            return None;
        }
        let len64 = u64::from_be_bytes(buf[offset..offset + 8].try_into().ok()?);
        payload_len = usize::try_from(len64).ok()?;
        offset += 8;
    }

    let mask_key = if masked {
        if buf.len() < offset + 4 {
            return None;
        }
        let key = [buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]];
        offset += 4;
        Some(key)
    } else {
        None
    };

    let total_len = offset.checked_add(payload_len)?;
    if buf.len() < total_len {
        return None;
    }

    let raw_payload = &buf[offset..total_len];
    let preview_len = payload_len.min(512);
    let mut unmasked = Vec::with_capacity(preview_len);
    for (i, &byte) in raw_payload[..preview_len].iter().enumerate() {
        let val = match mask_key {
            Some(key) => byte ^ key[i % 4],
            None => byte,
        };
        unmasked.push(val);
    }

    let opcode = match opcode_num {
        0x0 => "continuation",
        0x1 => "text",
        0x2 => "binary",
        0x8 => "close",
        0x9 => "ping",
        0xA => "pong",
        _ => "other",
    };

    let preview = if opcode_num == 0x1 {
        String::from_utf8_lossy(&unmasked).into_owned()
    } else if opcode_num == 0x8 && unmasked.len() >= 2 {
        let code = u16::from_be_bytes([unmasked[0], unmasked[1]]);
        let reason = String::from_utf8_lossy(&unmasked[2..]);
        format!("code={code} {reason}").trim().to_owned()
    } else if unmasked.is_empty() {
        String::new()
    } else {
        format!("<{} bytes>", payload_len)
    };

    Some((
        total_len,
        WsFrameRecord {
            direction: direction.to_owned(),
            opcode: opcode.to_owned(),
            preview,
            size_bytes: payload_len,
            timestamp_ms: now_millis(),
        },
    ))
}

/// Incremental SSE (`text/event-stream`) parser that emits `SseEventRecord` on blank-line boundaries.
#[derive(Default)]
pub struct SseParser {
    line_buf: String,
    cur_id: Option<String>,
    cur_event: Option<String>,
    cur_data: Vec<String>,
}

impl SseParser {
    pub fn new() -> Self {
        Self {
            line_buf: String::new(),
            cur_id: None,
            cur_event: None,
            cur_data: Vec::new(),
        }
    }

    pub fn feed(&mut self, chunk: &[u8]) -> Vec<SseEventRecord> {
        let mut events = Vec::new();
        self.line_buf.push_str(&String::from_utf8_lossy(chunk));

        while let Some(pos) = self.line_buf.find('\n') {
            let mut line = self.line_buf.drain(..=pos).collect::<String>();
            if line.ends_with('\n') {
                line.pop();
            }
            if line.ends_with('\r') {
                line.pop();
            }

            if line.is_empty() {
                if !self.cur_data.is_empty() || self.cur_event.is_some() || self.cur_id.is_some() {
                    events.push(SseEventRecord {
                        id: self.cur_id.take(),
                        event: self.cur_event.take(),
                        data: self.cur_data.join("\n"),
                        timestamp_ms: now_millis(),
                    });
                    self.cur_data.clear();
                }
                continue;
            }

            if line.starts_with(':') {
                continue;
            }

            if let Some(rest) = line.strip_prefix("id:") {
                self.cur_id = Some(rest.trim().to_owned());
            } else if let Some(rest) = line.strip_prefix("event:") {
                self.cur_event = Some(rest.trim().to_owned());
            } else if let Some(rest) = line.strip_prefix("data:") {
                self.cur_data.push(rest.trim_start_matches(' ').to_owned());
            }
        }

        events
    }
}

/// Zero-copy-passthrough streaming body wrapper that taps SSE events (or captures up to
/// `capture_cap` bytes for regular HTTP responses) without buffering or stalling the stream.
pub struct TappedResponseBody<B> {
    inner: B,
    store: Arc<InspectorStore>,
    entry_id: String,
    path: String,
    status: u16,
    headers: Vec<(String, String)>,
    is_sse: bool,
    sse_parser: SseParser,
    captured: Vec<u8>,
    capture_cap: usize,
    truncated: bool,
    finalized: bool,
}

impl<B> TappedResponseBody<B> {
    pub fn new(
        inner: B,
        store: Arc<InspectorStore>,
        entry_id: String,
        path: String,
        status: u16,
        headers: Vec<(String, String)>,
        is_sse: bool,
    ) -> Self {
        let capture_cap = store.max_body_bytes();
        Self {
            inner,
            store,
            entry_id,
            path,
            status,
            headers,
            is_sse,
            sse_parser: SseParser::new(),
            captured: Vec::new(),
            capture_cap,
            truncated: false,
            finalized: false,
        }
    }

    fn finalize_capture(&mut self) {
        if self.finalized {
            return;
        }
        self.finalized = true;
        if self.is_sse {
            return;
        }

        let (body_text, skipped) = if self.truncated {
            (None, Some("Response body exceeded capture limit".to_owned()))
        } else {
            self.store
                .sanitize_body(&self.path, Some(self.status), &self.headers, &self.captured)
        };

        self.store.update_entry(&self.entry_id, |entry| {
            entry.response_body = body_text;
            entry.response_body_skipped = skipped;
        });
    }
}

impl<B> Drop for TappedResponseBody<B> {
    fn drop(&mut self) {
        self.finalize_capture();
    }
}

impl<B> Body for TappedResponseBody<B>
where
    B: Body<Data = Bytes> + Unpin,
{
    type Data = Bytes;
    type Error = B::Error;

    fn poll_frame(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, Self::Error>>> {
        let this = self.get_mut();
        match Pin::new(&mut this.inner).poll_frame(cx) {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(data) = frame.data_ref() {
                    if this.is_sse {
                        for evt in this.sse_parser.feed(data) {
                            this.store.push_sse_event(&this.entry_id, evt);
                        }
                    } else if !this.truncated {
                        if this.captured.len() + data.len() <= this.capture_cap {
                            this.captured.extend_from_slice(data);
                        } else {
                            this.truncated = true;
                            this.captured.clear();
                        }
                    }
                }
                Poll::Ready(Some(Ok(frame)))
            }
            Poll::Ready(None) => {
                this.finalize_capture();
                Poll::Ready(None)
            }
            other => other,
        }
    }
}

pub async fn copy_bidirectional_sniffed<A, B>(
    a: A,
    b: B,
    entry_id: String,
    store: Arc<InspectorStore>,
) -> std::io::Result<()>
where
    A: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
    B: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let (mut a_read, mut a_write) = tokio::io::split(a);
    let (mut b_read, mut b_write) = tokio::io::split(b);

    let mut c2s = WsFrameSniffer::new("in", entry_id.clone(), Arc::clone(&store));
    let mut s2c = WsFrameSniffer::new("out", entry_id, store);

    let a_to_b = async move {
        let mut buf = [0_u8; 8192];
        loop {
            let n = a_read.read(&mut buf).await?;
            if n == 0 {
                let _ = b_write.shutdown().await;
                break;
            }
            c2s.feed(&buf[..n]);
            b_write.write_all(&buf[..n]).await?;
        }
        Ok::<(), std::io::Error>(())
    };

    let b_to_a = async move {
        let mut buf = [0_u8; 8192];
        loop {
            let n = b_read.read(&mut buf).await?;
            if n == 0 {
                let _ = a_write.shutdown().await;
                break;
            }
            s2c.feed(&buf[..n]);
            a_write.write_all(&buf[..n]).await?;
        }
        Ok::<(), std::io::Error>(())
    };

    let _ = tokio::join!(a_to_b, b_to_a);
    Ok(())
}

pub fn box_tapped_body<B>(body: TappedResponseBody<B>) -> http_body_util::combinators::BoxBody<Bytes, hyper::Error>
where
    B: Body<Data = Bytes, Error = hyper::Error> + Send + Sync + Unpin + 'static,
{
    body.boxed()
}

/// Zero-interference streaming request body wrapper that captures up to `capture_cap` bytes
/// without buffering unbounded uploads into memory. On completion (or Drop), sanitizes the
/// body, runs webhook decoders, and updates the inspector entry.
pub struct TappedRequestBody<B> {
    inner: B,
    store: Arc<InspectorStore>,
    entry_id: String,
    path: String,
    headers: Vec<(String, String)>,
    captured: Vec<u8>,
    capture_cap: usize,
    truncated: bool,
    finalized: bool,
}

impl<B> TappedRequestBody<B> {
    pub fn new(
        inner: B,
        store: Arc<InspectorStore>,
        entry_id: String,
        path: String,
        headers: Vec<(String, String)>,
    ) -> Self {
        let capture_cap = store.max_body_bytes();
        Self {
            inner,
            store,
            entry_id,
            path,
            headers,
            captured: Vec::new(),
            capture_cap,
            truncated: false,
            finalized: false,
        }
    }

    fn finalize_capture(&mut self) {
        if self.finalized {
            return;
        }
        self.finalized = true;

        let (body_text, skipped) = if self.truncated {
            (
                None,
                Some(format!("Request body exceeded {} byte capture limit", self.capture_cap)),
            )
        } else {
            self.store
                .sanitize_body(&self.path, None, &self.headers, &self.captured)
        };

        let webhook = self
            .store
            .decode_webhook(&self.path, &self.headers, body_text.as_deref());
        if let Some(ref wh) = webhook {
            let label = wh.event_label.as_deref().unwrap_or("event");
            let id_suffix = wh.event_id.as_deref().map(|i| format!(" ({i})")).unwrap_or_default();
            eprintln!("webhook [{}] {label}{id_suffix}", wh.title);
        }

        self.store.update_entry(&self.entry_id, |entry| {
            entry.request_body = body_text;
            entry.request_body_skipped = skipped;
            if webhook.is_some() {
                entry.webhook = webhook;
            }
        });
    }
}

impl<B> Drop for TappedRequestBody<B> {
    fn drop(&mut self) {
        self.finalize_capture();
    }
}

impl<B> Body for TappedRequestBody<B>
where
    B: Body<Data = Bytes> + Unpin,
{
    type Data = Bytes;
    type Error = B::Error;

    fn poll_frame(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, Self::Error>>> {
        let this = self.get_mut();
        match Pin::new(&mut this.inner).poll_frame(cx) {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(data) = frame.data_ref()
                    && !this.truncated
                {
                    if this.captured.len().saturating_add(data.len()) <= this.capture_cap {
                        this.captured.extend_from_slice(data);
                    } else {
                        this.truncated = true;
                        this.captured.clear();
                    }
                }
                Poll::Ready(Some(Ok(frame)))
            }
            Poll::Ready(None) => {
                this.finalize_capture();
                Poll::Ready(None)
            }
            other => other,
        }
    }

    fn is_end_stream(&self) -> bool {
        self.inner.is_end_stream()
    }

    fn size_hint(&self) -> hyper::body::SizeHint {
        self.inner.size_hint()
    }
}

pub fn box_tapped_request_body<B>(
    body: TappedRequestBody<B>,
) -> http_body_util::combinators::BoxBody<Bytes, hyper::Error>
where
    B: Body<Data = Bytes, Error = hyper::Error> + Send + Sync + Unpin + 'static,
{
    body.boxed()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decoders::DecoderRegistry;
    use crate::inspector::store::{SkipBodyLogConfig, TrafficEntry, TrafficKind};

    #[test]
    fn sniffs_masked_and_unmasked_ws_frames_and_sse_events() {
        let store = InspectorStore::new(20, SkipBodyLogConfig::default(), DecoderRegistry::load_default());
        store.record_entry(TrafficEntry {
            id: "ws-1".into(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: "127.0.0.1:3000".into(),
            kind: TrafficKind::Ws,
            method: "GET".into(),
            path: "/ws".into(),
            query: None,
            status: Some(101),
            duration_ms: Some(2),
            started_at_ms: now_millis(),
            request_headers: Vec::new(),
            request_body: None,
            request_body_skipped: None,
            response_headers: Vec::new(),
            response_body: None,
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        });

        let mut sniffer = WsFrameSniffer::new("in", "ws-1".into(), Arc::clone(&store));
        // Masked text frame "hi" with mask [0x11, 0x22, 0x33, 0x44]
        let frame = [0x81, 0x82, 0x11, 0x22, 0x33, 0x44, b'h' ^ 0x11, b'i' ^ 0x22];
        sniffer.feed(&frame);
        let entry = store.get_entry("ws-1").unwrap();
        assert_eq!(entry.ws_frames.len(), 1);
        assert_eq!(entry.ws_frames[0].opcode, "text");
        assert_eq!(entry.ws_frames[0].preview, "hi");

        let mut sse = SseParser::new();
        let events = sse.feed(b"id: 42\nevent: token\ndata: hello\ndata: world\n\n");
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id.as_deref(), Some("42"));
        assert_eq!(events[0].event.as_deref(), Some("token"));
        assert_eq!(events[0].data, "hello\nworld");

        // Huge malformed WS payload_len must not panic on integer overflow.
        let malformed = [0x82, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
        assert!(parse_one_ws_frame(&malformed, "in").is_none());
    }

    #[tokio::test]
    async fn tapped_request_body_bounds_large_uploads_and_decodes_webhooks() {
        let cfg = SkipBodyLogConfig {
            max_size_bytes: 64,
            ..SkipBodyLogConfig::default()
        };
        let store = InspectorStore::new(20, cfg, DecoderRegistry::load_default());

        // 1. Oversized request body is streamed through without OOM and marked skipped.
        store.record_entry(TrafficEntry {
            id: "req-big".into(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: "127.0.0.1:3000".into(),
            kind: TrafficKind::Http,
            method: "POST".into(),
            path: "/upload".into(),
            query: None,
            status: None,
            duration_ms: None,
            started_at_ms: now_millis(),
            request_headers: Vec::new(),
            request_body: None,
            request_body_skipped: None,
            response_headers: Vec::new(),
            response_body: None,
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        });

        let payload = Bytes::from(vec![b'a'; 256]);
        let tapped = TappedRequestBody::new(
            http_body_util::Full::new(payload.clone()),
            Arc::clone(&store),
            "req-big".into(),
            "/upload".into(),
            Vec::new(),
        );
        let collected = tapped.collect().await.unwrap().to_bytes();
        assert_eq!(collected.len(), 256);

        let entry = store.get_entry("req-big").unwrap();
        assert!(entry.request_body.is_none());
        assert!(
            entry
                .request_body_skipped
                .as_deref()
                .is_some_and(|s| s.contains("64 byte capture limit"))
        );

        // 2. Small webhook payload is captured and decoded.
        let wh_headers = vec![
            ("stripe-signature".into(), "t=1,v1=abc".into()),
            ("user-agent".into(), "Stripe/1.0".into()),
        ];
        store.record_entry(TrafficEntry {
            id: "req-wh".into(),
            parent_entry_id: None,
            tunnel_key: "primary".into(),
            public_url: "https://demo.telpora.io".into(),
            local_target: "127.0.0.1:3000".into(),
            kind: TrafficKind::Http,
            method: "POST".into(),
            path: "/webhooks/stripe".into(),
            query: None,
            status: None,
            duration_ms: None,
            started_at_ms: now_millis(),
            request_headers: wh_headers.clone(),
            request_body: None,
            request_body_skipped: None,
            response_headers: Vec::new(),
            response_body: None,
            response_body_skipped: None,
            webhook: None,
            ws_frames: Vec::new(),
            sse_events: Vec::new(),
        });

        let wh_body = Bytes::from_static(br#"{"id":"evt_9","type":"charge.succeeded"}"#);
        let tapped_wh = TappedRequestBody::new(
            http_body_util::Full::new(wh_body),
            Arc::clone(&store),
            "req-wh".into(),
            "/webhooks/stripe".into(),
            wh_headers,
        );
        let _ = tapped_wh.collect().await.unwrap();

        let wh_entry = store.get_entry("req-wh").unwrap();
        assert_eq!(wh_entry.webhook.as_ref().unwrap().provider_id, "stripe");
        assert_eq!(
            wh_entry.webhook.as_ref().unwrap().event_label.as_deref(),
            Some("charge.succeeded")
        );
    }
}
