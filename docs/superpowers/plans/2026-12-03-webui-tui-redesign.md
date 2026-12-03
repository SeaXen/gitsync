# gitsync Web UI Redesign & Feature Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign and consolidate the gitsync Web UI into 5 cohesive, unslopped workspaces with full CLI/TUI feature parity, RepoHerder-inspired repository management (ZIP download, commit metadata, comfortable/compact view, quick-add URL), native `<dialog>` modals, and fixed Settings/Maintenance UX, plus minor TUI polish.

**Architecture:** Vanilla HTML5/CSS3/ES6 frontend served by Python 3.8+ stdlib `gitsync/web.py`. Existing 9 `.html` entrypoints map cleanly onto 5 unified sidebar workspaces (via `data-page` + `data-tab`) so old URLs never break. Backend adds hub commit metadata enrichment, `git archive` ZIP streaming, redacted log download, quick-add URL handling, and unified schedule saving.

**Tech Stack:** Python 3.8+ standard library (`http.server`, `subprocess`, `json`), vanilla CSS3 (no inline styles per CSP `style-src 'self'`), vanilla ES6 (no inline scripts per CSP `script-src 'self'`), Playwright + axe-core + unittest for verification.

**Spec:** `docs/superpowers/specs/2026-12-03-webui-tui-redesign-design.md`

## Global Constraints

- Python 3.8+ standard library only; zero pip/npm/CDN runtime dependencies.
- CSP `script-src 'self'; style-src 'self'`: NO inline `<script>`, NO `style="..."` HTML attributes.
- No `window.alert`, `window.confirm`, `window.prompt`; use native `<dialog>` modals.
- Safe defaults preserved: `safe` mode default, mandatory dry-run + typed confirmation for `prune` and `restore`, secret redaction on all logs/API outputs.
- All existing `tests.test_logic` checks and `python3 -m gitsync ci` (including `SHA256SUMS`) must pass after edits.
- Reinstall via `bash install.sh` if testing installed binary; clean up any duplicate cron line if running as root.

## Review Focus

- **Empty/unconfigured hub mirror on ZIP download or commit lookup**: Empty bare repo (`HEAD` missing) must return clean 409/400 JSON error for `/api/repos/archive` and `null` commit fields for `/api/repos`, never 500.
- **Route/platform names with special chars or path traversal in `/api/repos/archive` and `/api/repos/quick-add`**: Reject invalid platform/repo names with 400 and confine mirror paths.
- **Schedule save & apply in Settings**: Changing `schedule` in General Settings and clicking Save must persist AND apply (or clearly report) without silently reverting the dropdown.
- **CSP compliance**: Zero `style=""` attributes in dynamically rendered HTML strings; dynamic progress bar widths set via CSSOM (`el.style.width = ...`) or CSS classes only.
- **Mobile (375x667) and Accessibility (axe-core WCAG 2 A/AA, dark & light themes)**: Zero horizontal overflow, visible focus rings, native `<dialog>` focus return and `Esc` dismissal.

---

### Task 1: Backend API Enhancements & TUI Schedule Polish

**Files:**
- Modify: `gitsync/web.py`
- Modify: `gitsync/tui.py`
- Test: `tests/test_logic.py`

**Interfaces:**
- Produces:
  - `_mirror_commit_info(mirror_dir: str) -> dict` (`{"sha": str|None, "at": str|None, "branch": str|None}`)
  - `h_repo_archive(handler)` at `GET /api/repos/archive`
  - `h_repo_quick_add(handler)` at `POST /api/repos/quick-add`
  - `h_log_download(handler)` at `GET /api/log/download`
  - `h_repos` enriched with `last_commit`, `last_commit_at`, `default_branch`

- [ ] **Step 1: Write failing unit tests in `tests/test_logic.py` for `_mirror_commit_info`, `parse_repo_url`, and TUI schedule card label**
- [ ] **Step 2: Run targeted unit tests to confirm failure**
- [ ] **Step 3: Implement backend endpoints (`h_repo_archive`, `h_repo_quick_add`, `h_log_download`, `_mirror_commit_info`) in `gitsync/web.py` and fix TUI `_dashboard_cards` schedule text in `gitsync/tui.py`**
- [ ] **Step 4: Run `python3 -m unittest tests.test_logic` and verify PASS**

### Task 2: Design System & Core Shell (`DESIGN.md`, `style.css`, `app.js`, HTML entrypoints)

**Files:**
- Modify: `DESIGN.md`
- Modify: `gitsync/webui/style.css`
- Modify: `gitsync/webui/app.js`
- Modify: `gitsync/webui/*.html` (keep all 9 `.html` entrypoints cleanly wired)

**Interfaces:**
- Produces:
  - 5-item sidebar (`Overview`, `Repositories`, `Sync & Routes`, `Activity`, `Settings`) with active state mapping across deep-linked `.html` pages
  - Native `<dialog>`-backed `G.modalConfirm`, `G.modalDialog`, `G.shortcutsHelp`
  - Clean unslopped CSS tokens (matte slate surfaces, 4px grid, sentence-case labels, no gradient nav, no pulsing halos, no login radial wash, `@container` responsive tables, sub-tab bar `.subtabs`, density row `.repo-row`, SVG status icons `G.I`)

- [ ] **Step 1: Update `DESIGN.md` with unslopped tokens and 5-workspace structure**
- [ ] **Step 2: Rewrite `gitsync/webui/style.css` using unslop tokens, modern `<dialog>` modal rules, responsive `@container` tables, sub-tab bar, and comfortable/compact repo row styles (zero inline styles needed)**
- [ ] **Step 3: Refactor `gitsync/webui/app.js` with 5-workspace nav, unified Lucide-style SVGs, native `<dialog>` modals, clean SVG sparkline helper `G.svgSpark`, and workspace/tab routing**
- [ ] **Step 4: Update `.html` titles and script tags where workspace pages share controllers**

### Task 3: Overview & Guided Onboarding (`gitsync/webui/pages/dashboard.js`)

**Files:**
- Modify: `gitsync/webui/pages/dashboard.js`

- [ ] **Step 1: Build dedicated unconfigured Onboarding view (3-step setup with dynamic fields per platform type + Quick Mirror by URL + inline Token Scopes help, hiding noisy dashboard cards until configured)**
- [ ] **Step 2: Build configured Overview: 4-stat health strip (`Last run`, `Next sync`, `Mirror hub`, `Sites & tokens`), conditional alert banner, live sync progress card, 2-column Connected Sites (truncated clean errors + details `<dialog>`) & Active Routes (with quick Run/Dry run), and Recent Activity tail**

### Task 4: Repositories Workspace & RepoHerder Features (`gitsync/webui/pages/repos.js`)

**Files:**
- Modify: `gitsync/webui/pages/repos.js`

- [ ] **Step 1: Build unified Repositories toolbar (Platform selector, Search `/`, Filter chips, Sort selector, Comfortable/Compact toggle persisted in `localStorage`, Quick Mirror URL panel)**
- [ ] **Step 2: Build `Browse & Manage` sub-tab: rich repo cards/rows with commit SHA + timestamp, inline `Sync` + `Download ZIP`, multi-select sticky bar with `Sync to target`, `Local only`, and `Attach to route` (selecting an existing route)**
- [ ] **Step 3: Build `Compare & Cleanup` sub-tab: Route selector, `Compare now`, `Verify backup`, `Fix drift`, responsive commit matrix with SVG status icons, and inline Extra Repos opt-in + typed-confirmation delete**

### Task 5: Sync & Routes + Activity + Settings & Maintenance (`routes.js`, `platforms.js`, `stars.js`, `history.js`, `log.js`, `settings.js`, `tools.js`)

**Files:**
- Modify: `gitsync/webui/pages/routes.js`
- Modify: `gitsync/webui/pages/platforms.js`
- Modify: `gitsync/webui/pages/stars.js`
- Modify: `gitsync/webui/pages/history.js`
- Modify: `gitsync/webui/pages/log.js`
- Modify: `gitsync/webui/pages/settings.js`
- Modify: `gitsync/webui/pages/tools.js`

- [ ] **Step 1: Unify `Sync & Routes` (`routes.js`, `platforms.js`, `stars.js`) with shared sub-tabs (`Routes`, `Platforms`, `Stars`), visual repo picker inside Route Edit, clean dynamic Platform form + GitHub Browser Login + Token Scopes drawer, and searchable Stars copy**
- [ ] **Step 2: Unify `Activity` (`history.js`, `log.js`) with shared sub-tabs (`Run History`, `Live Log`), clean SVG duration chart, inline `Retry failed`, native `<dialog>` Run Report, log level filter, and Download Log button**
- [ ] **Step 3: Unify `Settings & Maintenance` (`settings.js`, `tools.js`) with 4 sub-tabs (`General & Schedule`, `Notifications`, `Security & Access`, `Maintenance & Recovery`), fix Schedule Save+Install flow, replace all free-text Maintenance inputs with populated `<select>` dropdowns, and add file upload + paste for Config Import**

### Task 6: Update Tests, Run Full Verification, Browse Screenshots, and Update Checksums

**Files:**
- Modify: `tests/test_webapp_playwright.py`
- Modify: `tests/test_logic.py`
- Modify: `SHA256SUMS`

- [ ] **Step 1: Update `tests/test_webapp_playwright.py` to test all 5 workspaces, onboarding, `<dialog>` modals, Comfortable/Compact toggle, ZIP download, Quick-Add URL, Schedule save, Maintenance dropdowns, responsive mobile (375x667), and axe-core WCAG 2 A/AA across both dark & light themes**
- [ ] **Step 2: Run full Playwright suite and visually inspect key desktop + mobile screenshots**
- [ ] **Step 3: Run `python3 -m gitsync ci --update-sums` and `python3 -m gitsync ci` + `python3 -m unittest tests.test_logic`**
- [ ] **Step 4: Run `bash install.sh` and verify `diff -r --exclude=__pycache__ gitsync /opt/gitsync/gitsync` (and clean up any duplicate root cron entry if added)**
