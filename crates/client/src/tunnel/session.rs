use bytes::Bytes;
use futures_util::{Sink, Stream};
use telpora_protocol::{CONTROL_PATH, HEADER_CLIENT_VERSION, HEADER_PROTOCOL, PROTOCOL_VERSION};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message as TungMsg;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

/// Builds a normalized WebSocket upgrade request carrying Telpora Bearer auth,
/// protocol version, and client version headers.
pub fn build_ws_connect_request(edge_ws_url: &str, token: &str) -> Result<http::Request<()>, String> {
    let ws_url = if edge_ws_url.ends_with(CONTROL_PATH) {
        edge_ws_url.to_owned()
    } else {
        format!("{}{}", edge_ws_url.trim_end_matches('/'), CONTROL_PATH)
    };

    let mut req = ws_url
        .as_str()
        .into_client_request()
        .map_err(|err| format!("Invalid edge WebSocket URL `{ws_url}`: {err}"))?;
    req.headers_mut().insert(
        "authorization",
        format!("Bearer {token}")
            .parse()
            .map_err(|_| "Invalid API token format for Authorization header".to_owned())?,
    );
    req.headers_mut().insert(
        HEADER_PROTOCOL,
        PROTOCOL_VERSION
            .to_string()
            .parse()
            .expect("valid protocol version header"),
    );
    req.headers_mut().insert(
        HEADER_CLIENT_VERSION,
        env!("CARGO_PKG_VERSION").parse().expect("valid client version header"),
    );
    Ok(req)
}

/// Shared adapter wrapping a `tokio_tungstenite::WebSocketStream` into a binary `Stream + Sink`
/// suitable for `telpora_protocol::transport::WsByteStream`.
pub struct TungsteniteAdapter {
    pub inner: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

impl TungsteniteAdapter {
    pub fn new(inner: WebSocketStream<MaybeTlsStream<TcpStream>>) -> Self {
        Self { inner }
    }
}

impl Stream for TungsteniteAdapter {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Self::Item>> {
        loop {
            match std::pin::Pin::new(&mut self.inner).poll_next(cx) {
                std::task::Poll::Pending => return std::task::Poll::Pending,
                std::task::Poll::Ready(None) => return std::task::Poll::Ready(None),
                std::task::Poll::Ready(Some(Ok(TungMsg::Binary(data)))) => {
                    return std::task::Poll::Ready(Some(Ok(data)));
                }
                std::task::Poll::Ready(Some(Ok(TungMsg::Close(_)))) => return std::task::Poll::Ready(None),
                std::task::Poll::Ready(Some(Ok(_))) => continue,
                std::task::Poll::Ready(Some(Err(err))) => {
                    return std::task::Poll::Ready(Some(Err(std::io::Error::other(err))));
                }
            }
        }
    }
}

impl Sink<Bytes> for TungsteniteAdapter {
    type Error = std::io::Error;

    fn poll_ready(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Result<(), Self::Error>> {
        std::pin::Pin::new(&mut self.inner)
            .poll_ready(cx)
            .map_err(std::io::Error::other)
    }

    fn start_send(mut self: std::pin::Pin<&mut Self>, item: Bytes) -> Result<(), Self::Error> {
        std::pin::Pin::new(&mut self.inner)
            .start_send(TungMsg::Binary(item))
            .map_err(std::io::Error::other)
    }

    fn poll_flush(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Result<(), Self::Error>> {
        std::pin::Pin::new(&mut self.inner)
            .poll_flush(cx)
            .map_err(std::io::Error::other)
    }

    fn poll_close(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Result<(), Self::Error>> {
        std::pin::Pin::new(&mut self.inner)
            .poll_close(cx)
            .map_err(std::io::Error::other)
    }
}
