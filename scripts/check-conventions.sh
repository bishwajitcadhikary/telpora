#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0

# Allowed external tool-mandated filenames that contain uppercase letters.
is_allowed_uppercase() {
    local base="$1"
    case "$base" in
        Cargo.toml|Cargo.lock|AGENTS.md|CLAUDE.md|SKILL.md|LICENSE.md|README.md|UPGRADE.md|CHANGELOG.md|CONTRIBUTING.md|Dockerfile|Makefile)
            return 0
            ;;
        *)
            return 1
            ;;
    esac
}

echo "Checking strict lowercase filenames across Telpora workspace..."
while IFS= read -r path; do
    base="$(basename "$path")"
    if [[ "$base" =~ [A-Z] ]] && ! is_allowed_uppercase "$base"; then
        echo "  [FAIL] Uppercase filename violation: $path"
        errors=$((errors + 1))
    fi
done < <(
    find . \
        -path '*/.git' -prune -o \
        -path '*/.idea' -prune -o \
        -path '*/target' -prune -o \
        -path '*/node_modules' -prune -o \
        -path '*/dist' -prune -o \
        -path '*/apps/desktop/src-tauri/binaries' -prune -o \
        -path '*/apps/desktop/src-tauri/gen' -prune -o \
        -path '*/public/build' -prune -o \
        -path '*/bootstrap/ssr' -prune -o \
        -name '.DS_Store' -prune -o \
        -type f -print
)

echo "Checking strict kebab-case in frontend paths (no underscores)..."
for dir in apps/console/resources/js apps/console/resources/css apps/inspector/src apps/desktop/src packages/ui/src packages/shared/src; do
    if [[ -d "$dir" ]]; then
        while IFS= read -r path; do
            base="$(basename "$path")"
            if [[ "$base" == *"_"* ]]; then
                echo "  [FAIL] Frontend path must be kebab-case (no '_'): $path"
                errors=$((errors + 1))
            fi
        done < <(find "$dir" -mindepth 1 \( -type f -o -type d \) -print)
    fi
done

echo "Checking strict snake_case in Rust source & migration filenames (no hyphens)..."
while IFS= read -r path; do
    base="$(basename "$path")"
    if [[ "$base" == *"-"* ]]; then
        echo "  [FAIL] Rust file must be snake_case (no '-'): $path"
        errors=$((errors + 1))
    fi
done < <(
    find . \
        -path '*/.git' -prune -o \
        -path '*/.idea' -prune -o \
        -path '*/target' -prune -o \
        -path '*/node_modules' -prune -o \
        -name '*.rs' -type f -print
)

echo "Checking for disallowed @radix-ui dependencies or imports..."
for pkg in apps/console/package.json apps/desktop/package.json packages/ui/package.json; do
    if [[ -f "$pkg" ]] && grep -q "@radix-ui/" "$pkg"; then
        echo "  [FAIL] Found @radix-ui/* in $pkg — use @base-ui/react instead."
        errors=$((errors + 1))
    fi
done

for src_dir in apps/console/resources/js apps/desktop/src packages/ui/src; do
    if [[ -d "$src_dir" ]] && grep -rn "@radix-ui/" "$src_dir" >/dev/null 2>&1; then
        echo "  [FAIL] Found @radix-ui/* import in $src_dir — use @base-ui/react instead."
        errors=$((errors + 1))
    fi
done

if (( errors > 0 )); then
    echo "FAILED: $errors convention violation(s) found."
    exit 1
fi

echo "OK: All filenames pass lowercase + frontend kebab-case + Rust snake_case checks, and zero Radix dependencies exist."
