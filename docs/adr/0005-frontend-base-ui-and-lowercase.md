# ADR-0005: Frontend Architecture (Base UI + Preact Inspector) and Strict Lowercase Filenames

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Telpora ships two distinct web UIs:
1. The full **SaaS User Portal & Super-Admin Panel** inside `server` (Inertia v3 + React 19 + TypeScript + Tailwind v4).
2. The **Local Web Inspector** bundled inside the single-binary `telpora-cli` (`127.0.0.1:4040`), where keeping binary size small and startup instant matters.

Additionally, mixed-case filenames (`Posts/Index.tsx` vs `button.tsx`) cause subtle cross-OS bugs between case-insensitive macOS and case-sensitive Linux CI/Docker builds.

## Decision
1. **SaaS Portal UI Primitives — shadcn/ui on Base UI:**
   - Use **Base UI** (`@base-ui/react`) as the headless accessibility primitive layer beneath shadcn/ui components — **never** install or import `@radix-ui/*`.
   - Style exclusively with Tailwind CSS v4 (`@import "tailwindcss";` and `@theme` tokens in `server/resources/css/app.css`).
2. **Embedded CLI Inspector — Preact + Tailwind SPA:**
   - Build `client/inspector/` as a lightweight Preact + TypeScript + Tailwind v4 SPA (~100 KB gzipped) matching Telpora's design tokens and dark/light theme.
   - Embed the built static assets directly into `telpora-cli` via `rust-embed`.
3. **Strict Lowercase Filenames Everywhere (`kebab-case` Frontend/Docs, `snake_case` Rust/SQL):**
   - Every frontend directory and file (React/Preact components, Inertia pages, layouts, hooks, utilities, stylesheets) plus docs and scripts **must use lowercase `kebab-case`** (e.g., `resources/js/pages/admin/audit-logs/index.tsx`, `resources/js/components/ui/dropdown-menu.tsx`, `resources/js/layouts/auth-layout.tsx`).
   - Every Rust module, handler, model, job, test, and migration **must use lowercase `snake_case`** (e.g., `src/models/audit_log.rs`, `src/http/handlers/api_tokens.rs`).
   - Inertia render calls must match lowercase `kebab-case` paths verbatim: `inertia::render("admin/audit-logs/index", ...)` -> `resources/js/pages/admin/audit-logs/index.tsx`.
   - The **only** permitted non-lowercase filenames are external tool-mandated filenames (`Cargo.toml`, `Cargo.lock`, `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `LICENSE.md`, `README.md`, `Dockerfile`).

## Consequences
- Zero macOS-vs-Linux case-sensitivity drift across Rust, Inertia, and Vite builds.
- Consistent modern Base UI primitives without Radix dependency bloat.
- Fast, cohesive Local Inspector without inflating the CLI binary with full React + Base UI bundles.
