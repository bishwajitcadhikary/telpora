---
name: telpora-frontend-base-ui
description: >-
  Enforces Telpora's frontend architecture: Inertia v3 + React 19 + Tailwind CSS v4 +
  shadcn/ui backed by Base UI (@base-ui/react), Preact + Tailwind for the CLI Local Inspector,
  and strict lowercase file naming across all frontend files. Use whenever creating or editing
  files in server/resources/ or client/inspector/.
---

# Telpora Frontend Guide (Base UI + Lowercase Conventions)

Consult [ADR-0005](../../../docs/adr/0005-frontend-base-ui-and-lowercase.md), `design-taste-frontend` (`.agents/skills/design-taste-frontend/SKILL.md` for visual craftsmanship & polish), the **`thinkui` MCP** (real-world UI/UX screen, element, animated icon, and typography/material references), and `server/.agents/skills/inertia-frontend/SKILL.md` alongside this skill. Where defaults conflict (naming or UI primitives), **this skill takes precedence**.

## 0. High-Craft UI Workflow (`thinkui` MCP + `design-taste-frontend`)
Before designing or building any new page, flow, empty state, data table, or component in Telpora:
1. Query the **`thinkui` MCP** (`find_ui_references`, `find_ui_elements`, `find_animated_icons`, `find_ui_materials`) to ground layout, hierarchy, density, and interaction patterns in real top-tier products instead of guessing generic templates.
2. Load **`design-taste-frontend`** for typography, color discipline, spacing, plain product copy, quiet micro-interactions, and the browser finish gate.
3. Implement every pattern using Telpora's **Base UI (`@base-ui/react`) + Tailwind v4** primitives (or **Preact + Tailwind v4** in `client/inspector/`) with strict **`kebab-case`** filenames.

## 1. Strict Lowercase `kebab-case` Filenames (Zero Exceptions)
- Every directory and file under `server/resources/js/`, `server/resources/css/`, and `client/inspector/src/` MUST be **all lowercase `kebab-case`** (no uppercase letters, no underscores `_`).
- Examples:
  - Pages: `server/resources/js/pages/dashboard/index.tsx`, `pages/auth/forgot-password.tsx`, `pages/admin/audit-logs/index.tsx`
  - Layouts: `server/resources/js/layouts/app-layout.tsx`, `layouts/admin-layout.tsx`, `layouts/auth-layout.tsx`
  - UI Primitives: `server/resources/js/components/ui/button.tsx`, `dialog.tsx`, `dropdown-menu.tsx`
  - Types & helpers: `server/resources/js/types/models.ts`, `lib/cn.ts`
- **Rust Inertia render paths MUST match lowercase `kebab-case` paths verbatim:**
  - `inertia::render("dashboard/index", props! { ... })` -> `resources/js/pages/dashboard/index.tsx`
  - `inertia::render("admin/audit-logs/index", props! { ... })` -> `resources/js/pages/admin/audit-logs/index.tsx`
  - Error page: `resources/js/pages/error.tsx` (update `HandleInertiaRequests` error page name to `"error"`).

## 2. shadcn/ui on Base UI (`@base-ui/react`) — Never Radix
- All interactive UI primitives (`Dialog`, `Menu`, `Popover`, `Select`, `Tabs`, `Switch`, `Checkbox`, `Tooltip`, `Toast`, `AlertDialog`, `Field`) MUST import from `@base-ui/react/*` (e.g. `@base-ui/react/dialog`, `@base-ui/react/menu`).
- **Never** install or import `@radix-ui/*`.
- Use Base UI's `render` prop pattern (`<Button render={<Link href="/tokens" />} />` or component wrapper) instead of Radix's `asChild`.
- Style primitives with Tailwind CSS v4 utilities and `@theme` tokens defined in `server/resources/css/app.css` (never create `tailwind.config.js`).
- Keep React component *symbol* names idiomatic PascalCase (`export function Button(...)`), while keeping every *file* name lowercase (`button.tsx`).

## 3. Inertia v3 & Real-Time Patterns (`server`)
- Use `@inertiajs/react` `<Link>` for internal navigation and `<Form>` (or `useForm` when programmatic control is needed) for mutations so CSRF, validation errors, and pending states stay automatic.
- Explicitly type every page's props to match the Rust `props! { ... }` payload.
- Never leak sensitive fields into Inertia shared props (`HandleInertiaRequests`).
- Keep `app-layout.tsx` impersonation-aware: when `props.impersonation` is present, render a prominent top banner with a one-click POST button to leave impersonation.

## 4. Embedded CLI Inspector (`client/inspector/`)
- Built with **Preact + TypeScript + Vite + Tailwind v4** — do NOT import React or Base UI here; keep the gzipped bundle under ~120 KB so `telpora-cli` stays lean.
- Strict lowercase `kebab-case` filenames (`src/app.tsx`, `src/components/http-viewer.tsx`, `src/components/ws-timeline.tsx`, `src/components/response-diff.tsx`).
- Share the same color palette/theme tokens as the SaaS Portal for a cohesive brand experience.

## 5. Verification
```sh
(cd server && npm run types:check && npm run check && npm run build)
.agents/skills/telpora-phase-execution/scripts/check-filenames.sh
```
