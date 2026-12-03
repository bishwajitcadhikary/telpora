use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProtocolError {
    #[error("unsupported protocol version: {0}")]
    UnsupportedVersion(u16),
    #[error("frame exceeds maximum allowed size ({size} > {max})")]
    FrameTooLarge { size: usize, max: usize },
    #[error("control json codec error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("binary stream header codec error: {0}")]
    Postcard(#[from] postcard::Error),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("multiplexer connection closed")]
    MuxClosed,
    #[error("yamux error: {0}")]
    Yamux(#[from] yamux::ConnectionError),
}
