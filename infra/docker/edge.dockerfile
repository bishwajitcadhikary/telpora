# Multi-stage minimal production Dockerfile for standalone `telpora-edge` (`apps/edge`)
FROM rust:bookworm AS builder
ARG TARGETARCH
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY apps/edge ./apps/edge
COPY apps/console/Cargo.toml ./apps/console/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p apps/console/src apps/cli/src apps/desktop/src-tauri/src \
    && touch apps/console/src/lib.rs apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs
RUN --mount=type=cache,id=cargo-registry-edge-${TARGETARCH},sharing=locked,target=/usr/local/cargo/registry \
    --mount=type=cache,id=cargo-target-edge-${TARGETARCH},sharing=locked,target=/app/target \
    cargo build --release -p telpora-edged --bin telpora-edge \
    && cp /app/target/release/telpora-edge /tmp/telpora-edge

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10002 telpora-edge
COPY --from=builder /tmp/telpora-edge /usr/local/bin/telpora-edge
USER telpora-edge
ENV TELPORA_EDGE_ADDR=0.0.0.0:8080
ENV LOG_FORMAT=json
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:8080/_telpora/ready || exit 1
ENTRYPOINT ["/usr/local/bin/telpora-edge"]
