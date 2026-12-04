# Multi-stage minimal production Dockerfile for standalone `telpora-edge` (`apps/edge`)
# Rust compilation runs natively on $BUILDPLATFORM (no QEMU emulation).
FROM --platform=$BUILDPLATFORM rust:bookworm AS chef-base
WORKDIR /app
RUN cargo install cargo-chef --locked

FROM chef-base AS planner
COPY Cargo.toml Cargo.lock ./
COPY crates/protocol/Cargo.toml ./crates/protocol/Cargo.toml
COPY crates/edge/Cargo.toml ./crates/edge/Cargo.toml
COPY crates/client/Cargo.toml ./crates/client/Cargo.toml
COPY apps/console/Cargo.toml ./apps/console/Cargo.toml
COPY apps/edge/Cargo.toml ./apps/edge/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p crates/protocol/src crates/edge/src crates/client/src \
        apps/console/src apps/edge/src apps/cli/src apps/desktop/src-tauri/src \
    && touch crates/protocol/src/lib.rs crates/edge/src/lib.rs crates/client/src/lib.rs \
        apps/console/src/lib.rs apps/console/src/main.rs apps/edge/src/main.rs \
        apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs \
    && cargo chef prepare --recipe-path recipe.json

FROM chef-base AS builder
ARG TARGETARCH
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        dpkg --add-architecture arm64 && \
        apt-get update && \
        apt-get install -y --no-install-recommends \
            gcc-aarch64-linux-gnu libc6-dev-arm64-cross && \
        rm -rf /var/lib/apt/lists/* && \
        rustup target add aarch64-unknown-linux-gnu; \
    fi

COPY --from=planner /app/recipe.json recipe.json
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        export RUST_TARGET="aarch64-unknown-linux-gnu"; \
        export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER="aarch64-linux-gnu-gcc"; \
        export CC_aarch64_unknown_linux_gnu="aarch64-linux-gnu-gcc"; \
    else \
        export RUST_TARGET="x86_64-unknown-linux-gnu"; \
    fi; \
    cargo chef cook --release --target "$RUST_TARGET" -p telpora-edged --bin telpora-edge --recipe-path recipe.json

COPY Cargo.toml Cargo.lock .env.example ./
COPY crates ./crates
COPY apps/edge ./apps/edge
COPY apps/console/Cargo.toml ./apps/console/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p apps/console/src apps/cli/src apps/desktop/src-tauri/src \
    && touch apps/console/src/lib.rs apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        export RUST_TARGET="aarch64-unknown-linux-gnu"; \
        export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER="aarch64-linux-gnu-gcc"; \
        export CC_aarch64_unknown_linux_gnu="aarch64-linux-gnu-gcc"; \
    else \
        export RUST_TARGET="x86_64-unknown-linux-gnu"; \
    fi; \
    cargo build --release --target "$RUST_TARGET" -p telpora-edged --bin telpora-edge \
    && cp "/app/target/${RUST_TARGET}/release/telpora-edge" /tmp/telpora-edge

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
