use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::MAX_STREAM_HEADER_BYTES;
use crate::error::ProtocolError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StreamOpenHeader {
    pub stream_id: [u8; 16],
    pub tunnel_key: String,
    pub kind: StreamKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum StreamKind {
    Http {
        remote_ip: String,
        matched_route_id: Option<String>,
        is_inbox_replay: bool,
        inbox_delivery_id: Option<String>,
    },
    WebSocket {
        remote_ip: String,
        matched_route_id: Option<String>,
    },
    Tcp {
        remote_ip: String,
        remote_port: u16,
    },
}

pub async fn write_stream_header<W>(writer: &mut W, header: &StreamOpenHeader) -> Result<(), ProtocolError>
where
    W: AsyncWrite + Unpin,
{
    let encoded = postcard::to_allocvec(header)?;
    if encoded.len() > MAX_STREAM_HEADER_BYTES {
        return Err(ProtocolError::FrameTooLarge {
            size: encoded.len(),
            max: MAX_STREAM_HEADER_BYTES,
        });
    }

    let len = (encoded.len() as u32).to_be_bytes();
    writer.write_all(&len).await?;
    writer.write_all(&encoded).await?;
    writer.flush().await?;
    Ok(())
}

pub async fn read_stream_header<R>(reader: &mut R) -> Result<StreamOpenHeader, ProtocolError>
where
    R: AsyncRead + Unpin,
{
    let mut len_buf = [0u8; 4];
    reader.read_exact(&mut len_buf).await?;
    let size = u32::from_be_bytes(len_buf) as usize;
    if size > MAX_STREAM_HEADER_BYTES {
        return Err(ProtocolError::FrameTooLarge {
            size,
            max: MAX_STREAM_HEADER_BYTES,
        });
    }

    let mut payload = vec![0u8; size];
    reader.read_exact(&mut payload).await?;
    Ok(postcard::from_bytes(&payload)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn round_trips_binary_stream_open_headers() {
        let headers = [
            StreamOpenHeader {
                stream_id: [7u8; 16],
                tunnel_key: "web".to_owned(),
                kind: StreamKind::Http {
                    remote_ip: "203.0.113.5".to_owned(),
                    matched_route_id: Some("api".to_owned()),
                    is_inbox_replay: false,
                    inbox_delivery_id: None,
                },
            },
            StreamOpenHeader {
                stream_id: [9u8; 16],
                tunnel_key: "ws".to_owned(),
                kind: StreamKind::WebSocket {
                    remote_ip: "127.0.0.1".to_owned(),
                    matched_route_id: None,
                },
            },
            StreamOpenHeader {
                stream_id: [3u8; 16],
                tunnel_key: "pg".to_owned(),
                kind: StreamKind::Tcp {
                    remote_ip: "198.51.100.1".to_owned(),
                    remote_port: 54321,
                },
            },
        ];

        for header in headers {
            let mut buf = Vec::new();
            write_stream_header(&mut buf, &header).await.expect("write header");
            let decoded = read_stream_header(&mut buf.as_slice()).await.expect("read header");
            assert_eq!(decoded, header);
        }
    }
}
