use std::collections::VecDeque;
use std::future::poll_fn;
use std::task::Poll;

use tokio::sync::{mpsc, oneshot};
use tokio_util::compat::{Compat, FuturesAsyncReadCompatExt};
use yamux::{Config, Connection, Mode, Stream};

use crate::error::ProtocolError;
use crate::transport::TunnelTransport;

pub type MuxStream = Compat<Stream>;

enum MuxCommand {
    OpenStream(oneshot::Sender<Result<MuxStream, ProtocolError>>),
    Close(oneshot::Sender<()>),
}

/// Thread-safe handle to a running Yamux session.
/// A single background driver task owns the `yamux::Connection`, preventing any
/// concurrent polling deadlocks between inbound and outbound stream operations.
#[derive(Clone)]
pub struct MuxHandle {
    cmd_tx: mpsc::Sender<MuxCommand>,
}

impl MuxHandle {
    pub async fn open_stream(&self) -> Result<MuxStream, ProtocolError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(MuxCommand::OpenStream(tx))
            .await
            .map_err(|_| ProtocolError::MuxClosed)?;
        rx.await.map_err(|_| ProtocolError::MuxClosed)?
    }

    pub async fn close(&self) {
        let (tx, rx) = oneshot::channel();
        if self.cmd_tx.send(MuxCommand::Close(tx)).await.is_ok() {
            let _ = rx.await;
        }
    }
}

pub struct MuxIncoming {
    inbound_rx: mpsc::Receiver<MuxStream>,
}

impl MuxIncoming {
    pub async fn accept(&mut self) -> Option<MuxStream> {
        self.inbound_rx.recv().await
    }
}

pub fn spawn_mux<T: TunnelTransport>(transport: T, mode: Mode) -> (MuxHandle, MuxIncoming) {
    let mut config = Config::default();
    // yamux requires max_connection_receive_window >= 256 KiB * max_num_streams.
    // 256 concurrent streams * 256 KiB = 64 MiB cap (16x safer than the 1 GiB default).
    config.set_max_num_streams(256);
    config.set_max_connection_receive_window(Some(64 * 1024 * 1024));
    config.set_split_send_size(64 * 1024);

    let connection = Connection::new(transport, config, mode);
    let (cmd_tx, cmd_rx) = mpsc::channel::<MuxCommand>(128);
    let (inbound_tx, inbound_rx) = mpsc::channel::<MuxStream>(256);

    tokio::spawn(run_driver(connection, cmd_rx, inbound_tx));

    (MuxHandle { cmd_tx }, MuxIncoming { inbound_rx })
}

async fn run_driver<T: TunnelTransport>(
    mut connection: Connection<T>,
    mut cmd_rx: mpsc::Receiver<MuxCommand>,
    inbound_tx: mpsc::Sender<MuxStream>,
) {
    let mut pending_opens: VecDeque<oneshot::Sender<Result<MuxStream, ProtocolError>>> = VecDeque::new();
    let mut closing: Option<Option<oneshot::Sender<()>>> = None;
    let mut buffered_inbound: VecDeque<MuxStream> = VecDeque::new();

    let res = poll_fn(|cx| {
        // 0. Flush any buffered inbound streams when channel capacity frees up.
        while let Some(stream) = buffered_inbound.pop_front() {
            if let Err(tokio::sync::mpsc::error::TrySendError::Full(returned)) = inbound_tx.try_send(stream) {
                buffered_inbound.push_front(returned);
                break;
            }
        }

        // 1. Drain any queued commands from MuxHandle callers.
        while let Poll::Ready(cmd) = cmd_rx.poll_recv(cx) {
            match cmd {
                Some(MuxCommand::OpenStream(reply)) => {
                    if closing.is_some() {
                        let _ = reply.send(Err(ProtocolError::MuxClosed));
                    } else {
                        pending_opens.push_back(reply);
                    }
                }
                Some(MuxCommand::Close(reply)) => {
                    while let Some(waiter) = pending_opens.pop_front() {
                        let _ = waiter.send(Err(ProtocolError::MuxClosed));
                    }
                    closing = Some(Some(reply));
                    break;
                }
                None => {
                    // All MuxHandles dropped; drive Yamux close cleanly so peer sees EOF promptly.
                    if closing.is_none() {
                        closing = Some(None);
                    }
                    break;
                }
            }
        }

        // 2. If closing, drive Yamux close to completion.
        if closing.is_some() {
            return match connection.poll_close(cx) {
                Poll::Ready(res) => {
                    if let Some(Some(reply)) = closing.take() {
                        let _ = reply.send(());
                    }
                    Poll::Ready(res)
                }
                Poll::Pending => Poll::Pending,
            };
        }

        // 3. Open any requested outbound streams.
        while !pending_opens.is_empty() {
            match connection.poll_new_outbound(cx) {
                Poll::Ready(Ok(stream)) => {
                    if let Some(reply) = pending_opens.pop_front() {
                        let _ = reply.send(Ok(stream.compat()));
                    }
                }
                Poll::Ready(Err(err)) => {
                    let msg = err.to_string();
                    while let Some(reply) = pending_opens.pop_front() {
                        let _ = reply.send(Err(ProtocolError::Io(std::io::Error::other(msg.clone()))));
                    }
                    return Poll::Ready(Err(err));
                }
                Poll::Pending => break,
            }
        }

        // 4. Always poll inbound so Yamux advances control/window frames and accepts streams.
        // Buffer overflow streams (bounded to 256) instead of silently dropping them.
        while buffered_inbound.len() < 256 {
            match connection.poll_next_inbound(cx) {
                Poll::Ready(Some(Ok(stream))) => {
                    if let Err(tokio::sync::mpsc::error::TrySendError::Full(returned)) =
                        inbound_tx.try_send(stream.compat())
                    {
                        buffered_inbound.push_back(returned);
                        break;
                    }
                }
                Poll::Ready(Some(Err(err))) => {
                    while let Some(reply) = pending_opens.pop_front() {
                        let _ = reply.send(Err(ProtocolError::MuxClosed));
                    }
                    return Poll::Ready(Err(err));
                }
                Poll::Ready(None) => {
                    while let Some(reply) = pending_opens.pop_front() {
                        let _ = reply.send(Err(ProtocolError::MuxClosed));
                    }
                    return Poll::Ready(Ok(()));
                }
                Poll::Pending => break,
            }
        }

        Poll::Pending
    })
    .await;

    if let Err(err) = res {
        let _ = err;
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio_util::compat::TokioAsyncReadCompatExt;

    use super::*;

    #[tokio::test]
    async fn multiplexes_concurrent_bidirectional_streams() {
        let (a, b) = tokio::io::duplex(64 * 1024);
        let (client_handle, _client_in) = spawn_mux(a.compat(), Mode::Client);
        let (_server_handle, mut server_in) = spawn_mux(b.compat(), Mode::Server);

        let echo_task = tokio::spawn(async move {
            while let Some(mut stream) = server_in.accept().await {
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    if stream.read_to_end(&mut buf).await.is_ok() {
                        let _ = stream.write_all(&buf).await;
                        let _ = stream.shutdown().await;
                    }
                });
            }
        });

        let mut tasks = Vec::new();
        for idx in 0..20usize {
            let handle = client_handle.clone();
            tasks.push(tokio::spawn(async move {
                let mut stream = handle.open_stream().await.expect("open stream");
                let payload = format!("stream-payload-{idx}");
                stream.write_all(payload.as_bytes()).await.expect("write");
                stream.shutdown().await.expect("shutdown write");
                let mut resp = String::new();
                stream.read_to_string(&mut resp).await.expect("read");
                assert_eq!(resp, payload);
            }));
        }

        for task in tasks {
            task.await.expect("join");
        }

        client_handle.close().await;
        echo_task.abort();
    }
}
