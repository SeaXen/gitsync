---
name: gitsync
description: Precision multi-platform Git repository synchronization and backup dashboard
colors:
  bg: "#0d1117"
  side: "#080b10"
  panel: "#141920"
  panel-subtle: "#1b222c"
  hover: "#212936"
  line: "rgba(230,237,243,0.09)"
  line-strong: "rgba(230,237,243,0.16)"
  text: "#e6edf3"
  secondary: "#a3adb8"
  muted: "#7d8590"
  accent: "#5aa8f0"
  accent-strong: "#3b8eea"
  accent-ink: "#06111e"
  ok: "#4cc38a"
  bad: "#e5534b"
  warn: "#d29922"
typography:
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace"
rounded:
  sm: "6px"
  md: "8px"
  card: "12px"
  modal: "14px"
  pill: "99px"
spacing:
  grid: "4px"
---

# Design System — gitsync

## Overview
`gitsync` is a zero-dependency, multi-platform Git repository synchronization and backup operator. The Web UI follows a calm, precision-instrument aesthetic: matte slate surfaces, hairline borders, sentence-case typography, strict 4px grid rhythm, and zero decorative gradients, glows, or emojis.

## Workspaces (5 Sections)
1. **Overview (`index.html`)** — Dedicated 3-step onboarding + Quick Mirror by URL when unconfigured; 4-stat health strip, conditional alerts, live progress, connected sites, active routes, and recent activity tail when configured.
2. **Repositories (`repos.html`)** — Unified repository browser with Comfortable/Compact density toggle, sort & search, hub commit metadata, inline Sync & Download ZIP (`git archive`), Quick Mirror URL, plus integrated site comparison matrix & extra-repo cleanup.
3. **Sync & Routes (`routes.html`, `platforms.html`, `stars.html`)** — Routes (`Source -> Targets` and `Mesh`), visual repo selection, Platforms & Accounts (including GitHub Device Flow & Token Scopes), and Starred Repos copy.
4. **Activity (`history.html`, `log.html`)** — Run History with SVG duration chart & failure reports, plus live searchable/downloadable Log.
5. **Settings & Maintenance (`settings.html`, `tools.html`)** — General & Schedule (atomic Save + Timer apply), Notifications, Security & Active Sessions, and Maintenance & Recovery (Doctor, Verify, Fix Drift, Disk/GC, Restore, Config Import/Export, Webhooks, Update/Uninstall).

## Rules
- **CSP (`script-src 'self'; style-src 'self'`)**: No inline scripts, no `style=""` attributes.
- **Native `<dialog>`**: Use `showModal()` for all confirmations, error inspectors, and reports; never `window.alert`/`window.confirm`.
- **Sentence case**: No uppercase tracked label noise.
- **Tabular numbers**: `font-variant-numeric: tabular-nums` on all metrics, SHAs, dates, and tables.
- **Icons**: Single consistent 18px outline SVG set (`stroke-width="1.6"`), zero emojis.
