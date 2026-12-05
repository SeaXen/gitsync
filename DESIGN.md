---
name: gitsync
description: Precision multi-platform Git repository synchronization and backup dashboard
colors:
  bg: "#0d1117"
  side: "#0a0e14"
  panel: "#131922"
  panel-subtle: "#1b2330"
  panel-elevated: "#18202c"
  input-bg: "#0f151e"
  hover: "#222c3c"
  line: "rgba(230,237,243,0.12)"
  line-strong: "rgba(230,237,243,0.21)"
  text: "#eaf0f6"
  secondary: "#b7c2cf"
  muted: "#8b95a3"
  accent: "#5aa8f0"
  accent-strong: "#3b8eea"
  accent-ink: "#05111e"
  ok: "#4cc38a"
  bad: "#f06e67"
  warn: "#e0b15d"
  light-bg: "#f3f5f8"
  light-side: "#e9edf2"
  light-panel: "#ffffff"
  light-panel-subtle: "#eef2f6"
  light-hover: "#e4e9f0"
  light-text: "#161c24"
  light-secondary: "#374151"
  light-muted: "#56606e"
  light-accent: "#0969da"
  light-accent-strong: "#0550ae"
  light-ok: "#1a7f37"
  light-bad: "#cf222e"
  light-warn: "#9a6700"
typography:
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace"
rounded:
  xs: "4px"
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
