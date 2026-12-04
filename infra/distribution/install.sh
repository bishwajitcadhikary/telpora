#!/usr/bin/env sh
set -eu

REPO="${TELPORA_REPO:-bishwajitcadhikary/telpora}"
INSTALL_DIR="${TELPORA_INSTALL_DIR:-/usr/local/bin}"

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

case "${OS}-${ARCH}" in
  darwin-arm64|darwin-aarch64) TARGET="aarch64-apple-darwin" ;;
  darwin-x86_64)               TARGET="x86_64-apple-darwin" ;;
  linux-x86_64)                TARGET="x86_64-unknown-linux-musl" ;;
  linux-aarch64|linux-arm64)   TARGET="aarch64-unknown-linux-musl" ;;
  *)
    echo "Unsupported platform: ${OS}-${ARCH}" >&2
    exit 1
    ;;
esac

ARCHIVE="telpora-${TARGET}.tar.gz"
BASE_URL="https://github.com/${REPO}/releases/latest/download"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading Telpora CLI (${TARGET})..."
curl -fsSL "${BASE_URL}/${ARCHIVE}" -o "${TMP_DIR}/${ARCHIVE}"
curl -fsSL "${BASE_URL}/SHA256SUMS.txt" -o "${TMP_DIR}/SHA256SUMS.txt"

EXPECTED="$(grep " ${ARCHIVE}\$" "${TMP_DIR}/SHA256SUMS.txt" | awk '{print $1}')"
if [ -z "$EXPECTED" ]; then
  echo "Checksum entry for ${ARCHIVE} not found in SHA256SUMS.txt" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL="$(sha256sum "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
else
  ACTUAL="$(shasum -a 256 "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
fi

if [ "$EXPECTED" != "$ACTUAL" ]; then
  echo "SHA-256 mismatch for ${ARCHIVE}!" >&2
  exit 1
fi

tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "${TMP_DIR}"
mkdir -p "${INSTALL_DIR}"
mv "${TMP_DIR}/telpora" "${INSTALL_DIR}/telpora"
chmod +x "${INSTALL_DIR}/telpora"

echo "Installed telpora to ${INSTALL_DIR}/telpora"
"${INSTALL_DIR}/telpora" --version
