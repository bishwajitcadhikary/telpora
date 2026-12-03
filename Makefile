.PHONY: dev-console dev-desktop dev-edge build-cli build-desktop sidecar check test fmt

dev-console:
	cd apps/console && cargo run

dev-desktop: sidecar
	cd apps/desktop && npm run tauri dev

dev-edge:
	cargo run -p telpora-edged --bin telpora-edge

sidecar:
	./scripts/build-sidecar.sh debug

build-cli:
	cd apps/inspector && npm run build
	cargo build --release -p telpora-cli --bin telpora

build-desktop:
	cd apps/inspector && npm run build
	./scripts/build-sidecar.sh release
	cd apps/desktop && npm run tauri build

fmt:
	cargo fmt --all

check:
	./scripts/check-conventions.sh
	cd apps/desktop && npm run types:check && npm run build
	cd apps/console && npm run types:check && npm run check && npm run build
	cd apps/inspector && npm run build
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings

test:
	cargo test --workspace
