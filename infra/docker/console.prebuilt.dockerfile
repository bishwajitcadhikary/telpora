# Fast production Dockerfile for Telpora Console (`apps/console`) using CI-prebuilt binaries & assets.
FROM debian:bookworm-slim
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 telpora
WORKDIR /app
COPY ${TARGETARCH}/telpora-console /usr/local/bin/telpora-console
COPY console-assets/public /app/public
COPY console-assets/views /app/resources/views
RUN chmod +x /usr/local/bin/telpora-console \
    && mkdir -p /app/storage \
    && chown -R telpora:telpora /app/storage
USER telpora
ENV APP_ENV=production
ENV APP_DEBUG=false
ENV TELPORA_EMBEDDED_EDGE=false
EXPOSE 8000 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:8000/readyz || exit 1
ENTRYPOINT ["/usr/local/bin/telpora-console"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8000"]
