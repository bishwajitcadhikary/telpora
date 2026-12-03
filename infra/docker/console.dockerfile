# Multi-stage production Dockerfile for Telpora Console (`apps/console`)
FROM node:22-bookworm-slim AS frontend
WORKDIR /app/apps/console
COPY apps/console/package.json apps/console/package-lock.json* ./
RUN npm ci
COPY packages /app/packages
RUN cd /app/packages/ui && npm ci
COPY apps/console/resources ./resources
COPY apps/console/vite.config.ts apps/console/tsconfig.json apps/console/postcss.config.js* ./
RUN npm run build

FROM rust:bookworm AS builder
ARG TARGETARCH
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY apps/console ./apps/console
COPY apps/edge/Cargo.toml ./apps/edge/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p apps/edge/src apps/cli/src apps/desktop/src-tauri/src \
    && touch apps/edge/src/main.rs apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs
RUN --mount=type=cache,id=cargo-registry-console-${TARGETARCH},sharing=locked,target=/usr/local/cargo/registry \
    --mount=type=cache,id=cargo-target-console-${TARGETARCH},sharing=locked,target=/app/target \
    cargo build --release -p telpora-console --bin telpora-console \
    && cp /app/target/release/telpora-console /tmp/telpora-console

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
