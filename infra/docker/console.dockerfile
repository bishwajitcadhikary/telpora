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

FROM rust:1.88-bookworm AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY apps/console ./apps/console
COPY apps/edge/Cargo.toml ./apps/edge/Cargo.toml
COPY apps/cli/Cargo.toml ./apps/cli/Cargo.toml
COPY apps/desktop/src-tauri/Cargo.toml ./apps/desktop/src-tauri/Cargo.toml
RUN mkdir -p apps/edge/src apps/cli/src apps/desktop/src-tauri/src \
    && touch apps/edge/src/main.rs apps/cli/src/main.rs apps/desktop/src-tauri/src/lib.rs
RUN cargo build --release -p telpora-console --bin telpora-console

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 telpora
WORKDIR /app
COPY --from=builder /app/target/release/telpora-console /usr/local/bin/telpora-console
COPY --from=frontend /app/apps/console/public /app/public
USER telpora
ENV APP_ENV=production
ENV APP_DEBUG=false
ENV TELPORA_EMBEDDED_EDGE=false
EXPOSE 8000 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:8000/api/version || exit 1
ENTRYPOINT ["/usr/local/bin/telpora-console"]
CMD ["serve"]
