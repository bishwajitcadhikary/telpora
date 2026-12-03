---
name: telpora-phase-execution
description: >-
  Guides step-by-step implementation of a Telpora engineering phase from docs/phases/.
  Use whenever starting, implementing, verifying, or closing out a Telpora phase (phase-00 through phase-12).
---

# Telpora Phase Execution Runbook

Use this workflow to build Telpora incrementally without context drift or cross-crate regressions.

## 1. Pre-Flight Context Loading (Spec-First)
1. Open `docs/roadmap.md` to confirm prerequisite phases are `[x] Done`.
2. Open the active phase file under `docs/phases/phase-XX-*.md`.
3. Read **only** the ADRs, `docs/specs/*.md` sections, and domain skills listed under the phase's **Required Reading**.
4. If working in `server/`, also consult the installed `laravel-rust` docs via `server/.agents/skills/writing-laravel-rust-apps/scripts/docs-path.sh` before using any framework API.

## 2. Scoped Implementation Rules
- Implement only the deliverables listed in the active phase doc; do not silently pull future-phase scope into the current phase.
- If a genuine contract change is discovered (new DB column, wire field, Redis key, or route), update the matching `docs/specs/*.md` file **first**, then implement the code so specs stay authoritative.
- Keep commits/changes logically grouped by crate (`protocol` -> `server` / `edge` -> `client` -> frontend -> tests).

## 3. Mandatory Verification Gate (Before Closing a Phase)
Run every applicable check from the repository root (`/Users/bishwajit/Frolax/telpora`):

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
(cd server && npm run types:check && npm run check && npm run build)
.agents/skills/telpora-phase-execution/scripts/check-filenames.sh
```

From **Phase 08 onward**, also verify the embedded Preact inspector build:
```sh
(cd client/inspector && npm run types:check && npm run build)
```

Execute the phase's specific smoke test or integration test described under **Verification Gate** in the phase doc.

## 4. Mandatory 100% QA Auditor Sign-Off (Before Closing Any Phase)
Never self-approve a phase on surface checks alone. Before closing any phase:
1. Launch the **`telpora-phase-auditor`** subagent to independently audit every deliverable against the phase doc, ADRs, and specs — catching unused template residue, thin tests, subtle framework/Base UI warnings, and convention drift, fixing them, and re-running the full verification gate.
2. For any phase that touches UI (`server/resources/` or `client/inspector/`), boot the local server and run a **real browser check** (via the `browser` subagent) verifying layout, interactive states, and **zero console errors or warnings**.
3. Only close the phase once both automated gates and the auditor confirm **100% satisfaction**.

## 5. Phase Closeout
1. Tick completed checkboxes (`[x]`) in `docs/phases/phase-XX-*.md` and mark its header status `[x] Done`.
2. Update the phase row in `docs/roadmap.md` to `[x] Done`.
3. Summarize what was built, verified, and what the next phase unlocks before moving on.
