#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PROFILE="${1:-debug}"
TARGET_TRIPLE="${TARGET_TRIPLE:-$(rustc -vV | awk '/^host:/ {print $2}')}"

BIN_EXT=""
case "$TARGET_TRIPLE" in
    *windows*) BIN_EXT=".exe" ;;
esac

echo "[telpora] building telpora-cli ($PROFILE) for $TARGET_TRIPLE..."
HOST_TRIPLE="$(rustc -vV | awk '/^host:/ {print $2}')"
if [[ "$PROFILE" == "release" ]]; then
    if [[ "$TARGET_TRIPLE" == "$HOST_TRIPLE" ]]; then
        cargo build --release -p telpora-cli
        SRC_BIN="target/release/telpora${BIN_EXT}"
    else
        cargo build --release -p telpora-cli --target "$TARGET_TRIPLE"
        SRC_BIN="target/$TARGET_TRIPLE/release/telpora${BIN_EXT}"
    fi
else
    if [[ "$TARGET_TRIPLE" == "$HOST_TRIPLE" ]]; then
        cargo build -p telpora-cli
        SRC_BIN="target/debug/telpora${BIN_EXT}"
    else
        cargo build -p telpora-cli --target "$TARGET_TRIPLE"
        SRC_BIN="target/$TARGET_TRIPLE/debug/telpora${BIN_EXT}"
    fi
fi

# Support custom CARGO_TARGET_DIR if configured
if [[ ! -f "$SRC_BIN" ]]; then
    CARGO_DIR="$(cargo metadata --format-version 1 --no-deps | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.target_directory);")"
    if [[ "$PROFILE" == "release" ]]; then
        if [[ -f "$CARGO_DIR/$TARGET_TRIPLE/release/telpora${BIN_EXT}" ]]; then
            SRC_BIN="$CARGO_DIR/$TARGET_TRIPLE/release/telpora${BIN_EXT}"
        else
            SRC_BIN="$CARGO_DIR/release/telpora${BIN_EXT}"
        fi
    else
        SRC_BIN="$CARGO_DIR/debug/telpora${BIN_EXT}"
    fi
fi

if [[ ! -f "$SRC_BIN" ]]; then
    echo "error: compiled telpora binary not found at $SRC_BIN" >&2
    exit 1
fi

DEST_DIR="$ROOT_DIR/apps/desktop/src-tauri/binaries"
mkdir -p "$DEST_DIR"
DEST_BIN="$DEST_DIR/telpora-${TARGET_TRIPLE}${BIN_EXT}"

cp "$SRC_BIN" "$DEST_BIN"
chmod +x "$DEST_BIN" || true
echo "[telpora] sidecar ready: $DEST_BIN"
