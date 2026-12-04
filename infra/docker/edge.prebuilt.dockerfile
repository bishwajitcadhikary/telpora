# Fast production Dockerfile for standalone `telpora-edge` (`apps/edge`) using CI-prebuilt binaries.
FROM debian:bookworm-slim
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10002 telpora-edge
COPY ${TARGETARCH}/telpora-edge /usr/local/bin/telpora-edge
RUN chmod +x /usr/local/bin/telpora-edge
USER telpora-edge
ENV TELPORA_EDGE_ADDR=0.0.0.0:8080
ENV LOG_FORMAT=json
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:8080/_telpora/ready || exit 1
ENTRYPOINT ["/usr/local/bin/telpora-edge"]
