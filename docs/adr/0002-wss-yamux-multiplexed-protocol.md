# ADR-0002: Telpora-Native Multiplexed Protocol Over WSS + Yamux

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Legacy Expose (PHP) opens a brand-new WebSocket connection for every single incoming HTTP request (`createProxy` -> `registerProxy`), adding handshake overhead per request, breaking clean HTTP/2 & streaming backpressure, and suffering from a single-connection overwrite bug in TCP sharing.

## Decision
Design a **Telpora-native binary multiplexed protocol** (`telpora-protocol`) over a **single persistent WebSocket (WSS) connection multiplexed with Yamux** per tunnel session:

- **Stream 0 (Control Stream):** Carries structured control messages (`ClientHello`, `ServerWelcome`, `RegisterRoutes`, `Heartbeat`, `SessionCountdown`, `Motd`, `ForceDisconnect`, `Drain`).
- **Streams 1..N (Data Streams):** Each incoming HTTP request, WebSocket upgrade, SSE response, or accepted TCP socket opens a lightweight Yamux stream prefixed with a compact binary `StreamOpenHeader` (`Http`, `WebSocket`, `Tcp`) followed by raw bidirectional streaming bytes with per-stream flow control.
- **No Legacy Expose Wire Compatibility:** Telpora targets `telpora-cli` exclusively, freeing us from Expose's per-request WS architecture.
- **QUIC-Ready Abstraction:** Encapsulate the underlying byte transport behind a small `TunnelTransport` trait so QUIC (HTTP/3) can be added later without changing upper layers.
- **Auto-Reconnect & Grace Hold:** Clients receive an opaque `resume_token` on handshake. On unexpected drop, `telpora-edge` holds the tunnel's subdomain/port reservation for a short grace window (default 45s) so exponential-backoff reconnects reclaim the exact URL without interruption.

## Consequences
- Passes cleanly through Caddy, Cloudflare, AWS ALB, Nginx, and restrictive corporate firewalls on TCP/443.
- Zero per-request handshake overhead; native backpressure and concurrency for HTTP/1.1, HTTP/2, WebSockets, SSE, and 100+ simultaneous TCP connections.
- Single source of truth for framing in `crates/protocol` prevents client/edge drift.
