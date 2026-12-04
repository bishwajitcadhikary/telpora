# Multi-stage production Dockerfile for Telpora Console (`apps/console`)
# Frontend and Rust build stages run natively on $BUILDPLATFORM (no QEMU emulation).
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS frontend
WORKDIR /app/apps/console
COPY apps/console/package.json apps/console/package-lock.json* ./
RUN npm ci
COPY packages /app/packages
COPY .env.example /app/.env.example
RUN cd /app/packages/ui && npm ci
COPY apps/console/resources ./resources
COPY apps/console/vite.config.ts apps/console/tsconfig.json apps/console/postcss.config.js* ./
RUN npm run build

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
ENV PKG_CONFIG_ALLOW_CROSS=1
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        dpkg --add-architecture arm64 && \
        apt-get update && \
        apt-get install -y --no-install-recommends \
            gcc-aarch64-linux-gnu libc6-dev-arm64-cross libssl-dev:arm64 pkg-config && \
        rm -rf /var/lib/apt/lists/* && \
        rustup target add aarch64-unknown-linux-gnu; \
    else \
        apt-get update && \
        apt-get install -y --no-install-recommends libssl-dev pkg-config && \
        rm -rf /var/lib/apt/lists/*; \
    fi

COPY --from=planner /app/recipe.json recipe.json
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        export RUST_TARGET="aarch64-unknown-linux-gnu"; \
        export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER="aarch64-linux-gnu-gcc"; \
        export CC_aarch64_unknown_linux_gnu="aarch64-linux-gnu-gcc"; \
        export CXX_aarch64_unknown_linux_gnu="aarch64-linux-gnu-g++"; \
        export AR_aarch64_unknown_linux_gnu="aarch64-linux-gnu-ar"; \
        export PKG_CONFIG_LIBDIR="/usr/lib/aarch64-linux-gnu/pkgconfig"; \
        export AARCH64_UNKNOWN_LINUX_GNU_OPENSSL_NO_VENDOR=1; \
    else \
        export RUST_TARGET="x86_64-unknown-linux-gnu"; \
    fi; \
    cargo chef cook --release --target "$RUST_TARGET" -p telpora-console --bin telpora-console --recipe-path recipe.json

COPY Cargo.toml Cargo.lock .env.example ./
COPY crates ./crates
COPY apps/console ./apps/console
COPY apps/edge/Cargo.toml ./apps/edge/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p apps/edge/src apps/cli/src apps/desktop/src-tauri/src \
    && touch apps/edge/src/main.rs apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs
RUN set -eux; \
    if [ "$TARGETARCH" = "arm64" ]; then \
        export RUST_TARGET="aarch64-unknown-linux-gnu"; \
        export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER="aarch64-linux-gnu-gcc"; \
        export CC_aarch64_unknown_linux_gnu="aarch64-linux-gnu-gcc"; \
        export CXX_aarch64_unknown_linux_gnu="aarch64-linux-gnu-g++"; \
        export AR_aarch64_unknown_linux_gnu="aarch64-linux-gnu-ar"; \
        export PKG_CONFIG_LIBDIR="/usr/lib/aarch64-linux-gnu/pkgconfig"; \
        export AARCH64_UNKNOWN_LINUX_GNU_OPENSSL_NO_VENDOR=1; \
    else \
        export RUST_TARGET="x86_64-unknown-linux-gnu"; \
    fi; \
    cargo build --release --target "$RUST_TARGET" -p telpora-console --bin telpora-console \
    && cp "/app/target/${RUST_TARGET}/release/telpora-console" /tmp/telpora-console

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 telpora
WORKDIR /app
COPY --from=builder /tmp/telpora-console /usr/local/bin/telpora-console
COPY --from=frontend /app/apps/console/public /app/public
COPY --from=frontend /app/apps/console/resources/views /app/resources/views
RUN mkdir -p /app/storage && chown -R telpora:telpora /app/storage
USER telpora
ENV APP_ENV=production
ENV APP_DEBUG=false
ENV TELPORA_EMBEDDED_EDGE=false
EXPOSE 8000 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:8000/readyz || exit 1
ENTRYPOINT ["/usr/local/bin/telpora-console"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8000"]
