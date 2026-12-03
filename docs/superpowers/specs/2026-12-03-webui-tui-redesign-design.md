# gitsync Web UI Redesign & Feature Consolidation Design

**Date:** 2026-12-03
**Scope:** Web UI (`gitsync/webui/*`), Web API (`gitsync/web.py`), Design System (`DESIGN.md`), TUI polish (`gitsync/tui.py`), and E2E/unit verification (`tests/`).

## 1. Intent & Why

The current Web UI suffers from classic AI-template visual clutter (uppercase wide-tracked labels, gradient active nav, pulsing halos, radial washes, ASCII sparklines, raw multi-line API error walls inside narrow cards) and fractured information architecture (9 disconnected sidebar pages, blank text inputs in `Tools` where configured platforms/routes should be dropdowns, a `Schedule` dropdown in `Settings` that triggers "Unsaved changes" without saving on Submit, and a cramped first-run wizard mixed into an empty/broken dashboard).

The goal is a calm, cohesive, zero-dependency operator dashboard that:
1. Removes all visual slop and establishes an authentic precision-instrument aesthetic (`unslop` + `modern-web-guidance` + `accessibility`).
2. Replaces 9 fragmented pages with **5 unified workspaces** while keeping all existing `.html` entrypoints working seamlessly.
3. Makes the Web UI **100% self-sufficient** (no user ever needs the TUI or CLI to set up, mirror, compare, verify, restore, prune extras, manage schedules/webhooks/notifications, or download repo snapshots).
4. Adopts the best UX patterns from `DeSynkro/RepoHerder` (status summary strip, quick mirror by URL, comfortable/compact view, sort/search, per-repo commit & timestamp metadata, ZIP download via `git archive`).
5. Polishes minor TUI label bugs while preserving all existing TUI & CLI contracts.

## 2. Constraints

- **Python 3.8+ standard library only** (no pip, npm, or CDN runtime dependencies).
- **Zero-build vanilla web assets** (`HTML5`, `CSS3`, `ES6`).
- **Strict CSP (`script-src 'self'`, `style-src 'self'`)**: zero inline scripts, zero `style=""` HTML attributes, zero `eval()`. Dynamic progress widths/visibility use CSSOM / classes only.
- **No `window.alert` / `window.confirm` / `window.prompt`**; use accessible native `<dialog>` modals.
- **Safe defaults**: `safe` mode by default, mandatory dry-run preview + typed confirmation before destructive `prune` or `restore`, token redaction on all logs/APIs.

## 3. Unslop Direction

- **Product:** Zero-dependency multi-platform Git repository mirror and backup operator for developers and self-hosters.
- **Character:** Quiet, mechanical, trustworthy.
- **World:** Precision instrument panel / git terminal — matte slate surfaces, hairline borders (`rgba(text, 8%)`), crisp monospace telemetry.
- **Moments:** (1) The `Source -> Targets` pipeline & commit comparison matrix; (2) The 4-segment repository & sync health strip.
- **Signature:** Live node status indicators and tabular `short-sha` commit badges aligned on a strict 4px grid.

## 4. Information Architecture (5 Workspaces)

Sidebar navigation reduces from 9 items to 5:

1. **Overview (`index.html`)**
   - *Unconfigured state* (no runnable routes / `< 2` ready platforms): renders a focused, calm **3-step Guided Setup** (`1. Connect sites`, `2. Create route`, `3. Select repos & first sync`) + a **Quick Mirror by URL** card, with zero noisy empty/error dashboard cards behind it. Platform forms dynamically show only fields matching the chosen type (`local` vs `github` vs `gitlab` vs `generic`).
   - *Configured state*:
     - **4-card Health Strip**: `Last run` (status, counts, duration, Retry Failed action), `Next sync` (schedule, countdown, timer status + 1-click Install Timer when needed), `Mirror hub` (mirror count, size, disk % full), `Sites & tokens` (connected count, token alerts).
     - **Actionable Alert Banner**: shown only for overdue sync, uninstalled scheduler, or failing/expiring tokens.
     - **Live Sync Progress Card**: shown during active syncs with Stop button and live streamed lines.
     - **Connected Sites & Active Routes (2-column)**: clean 1-line platform status (long errors truncated with an inspect button, never 7-line error walls) and active routes with 1-click `Run` / `Dry run`.
     - **Recent Log Tail**: compact 15-line live tail linking to `Activity`.

2. **Repositories (`repos.html`)**
   - **Unified Toolbar**: Platform/Route switcher, instant search (`/`), status filter chips (`All`, `Mirrored`, `Not mirrored`), Sort (`Name`, `Mirrored first`, `Last commit`, `Private first`), **Comfortable / Compact** density toggle (persisted in `localStorage`), and **Quick Mirror URL** toggle.
   - **Two Integrated Sub-tabs**:
     - **Browse & Manage**: Repo rows with visibility (`pub`/`priv`, `fork`, `archived`), hub mirror status, **hub HEAD short SHA + commit timestamp** (new `/api/repos` enrichment), inline `Sync`, and inline **Download ZIP** (`/api/repos/archive`, using `git archive --format=zip`). Multi-select sticky action bar supports `Sync to target`, `Local only`, or **Attach selection to route** (dropdown of matching routes instead of opaque "Save to File").
     - **Compare & Cleanup**: Route `<select>`, filter input, `Compare now`, `Verify backup`, and `Fix drift` in one place. Commit matrix with clean SVG status icons (`in-sync`, `differs`, `missing`, `unreachable`) and **Extra repos on targets** inline cleanup (per-target opt-in + typed confirmation).

3. **Sync & Routes (`routes.html`, `platforms.html`, `stars.html`)**
   - Single workspace with 3 sub-tabs (`Routes`, `Platforms`, `Stars`), keeping `platforms.html` and `stars.html` as deep-links that open this workspace on the corresponding tab:
     - **Routes**: `Source -> Targets` (or `Peer <-> Peer` mesh) pipeline cards, `Run`, `Dry run`, `Pause / Resume` (route or target), inline/drawer **Edit** with visual repo picker (load source repos and tick them into `include` or `include_file`), mode (`safe` / `full`), schedule, fork/archived/empty skips, `notify_on`, `prune_repos` opt-in.
     - **Platforms**: Table/cards with status, token state, rate limit, repo count, 1-click `Test`, `Edit`, `Enable/Disable`, `Delete`, `GitHub Browser Login` (Device Flow), and inline `Token Scopes` drawer.
     - **Stars**: Read stars from source account, filter by search, pick targets, dry-run or copy stars.

4. **Activity (`history.html`, `log.html`)**
   - Single workspace with 2 sub-tabs (`Run History`, `Live Log`), keeping `log.html` as a deep-link to the `Log` tab:
     - **Run History**: Clean SVG duration chart (replacing ASCII sparklines), structured table of past runs, `Retry failed` inline button, and native `<dialog>` Run Report modal.
     - **Live Log**: Tail count (`200`..`3000`), substring filter, level filter (`All`, `Errors`, `Warnings`), auto-refresh toggle, and **Download log** button.

5. **Settings & Maintenance (`settings.html`, `tools.html`)**
   - Single workspace with 4 sub-tabs (`General & Schedule`, `Notifications`, `Security & Access`, `Maintenance & Recovery`), keeping `tools.html` as a deep-link to `Maintenance & Recovery`:
     - **General & Schedule**: Fixes the Schedule save bug — changing `Schedule` and clicking **Save** persists AND applies/updates the system timer (or disables it when `off`), reporting exact status in one action. Includes workers, mode, mesh conflicts, forks, pace, min free disk, pre/post hooks, Web UI theme (`Auto/Light/Dark`), TUI theme, trusted proxies, relax branch protection.
     - **Notifications**: Clean per-channel sections (Discord, Telegram, ntfy, Webhook, SMTP Email) with individual clear/test actions and global `Notify on` selector.
     - **Security & Access**: Username/password management, active sessions table with individual / global revoke, and Token Scopes reference.
     - **Maintenance & Recovery**: Replaces the 12-card `Tools` grid. Every action uses `<select>` dropdowns of configured routes/platforms: `Doctor` / `Doctor --fix`, `Token Health`, `Verify Backup`, `Fix Drift`, `Disk Usage & GC`, `Restore from Hub` (mandatory preview + typed confirmation), `Config Export & Import` (with `.json` file picker + paste), `Webhooks Service`, `Update & Uninstall`.

## 5. Backend API Additions (`gitsync/web.py`)

1. **Hub metadata in `GET /api/repos`**: For each repo that has a valid bare mirror at `SYNC.mirror_path(...)`, attach `last_commit` (8-char SHA) and `last_commit_at` (ISO-8601 timestamp) + `default_branch` via a fast single `git log -1 --format=%H%x00%cI` call (bounded timeout, non-fatal if empty).
2. **`GET /api/repos/archive?platform=<name>&repo=<name>`**: Streams a `.zip` archive of the mirrored repository (`git -C <mirror> archive --format=zip --prefix=<repo>/ HEAD`) with strict name/path validation and `Content-Disposition: attachment`.
3. **`POST /api/repos/quick-add`**: Given `{ url, target? }`, parses an HTTPS repository URL (`github.com`, `gitlab.com`, `codeberg.org`, or configured host), matches or creates the source platform, ensures a route to `target` (or mirrors locally if target is omitted/local), and starts a sync job so new users can mirror a single repo by URL in one step.
4. **`PUT /api/settings` schedule sync**: Optionally apply scheduler install/update directly or expose clear `apply_schedule` flag so saving `General & Schedule` never silently discards a changed schedule.
5. **`GET /api/log/download`**: Downloads `gitsync.log` with credentials redacted (`_redactor().redact`).

## 6. TUI Polish (`gitsync/tui.py`)

- Fix `_dashboard_cards` schedule formatting (`"every daily"` / `"every weekly"` -> human-readable `"daily"` / `"weekly"` / `"every 6h"`).
- Ensure `TUI` help/footer references `gitsync web` cleanly for browser management without breaking any existing `tests.test_logic` assertions.

## 7. Non-Goals

- Adding external JS/CSS/Python dependencies.
- Breaking `config.json` format or CLI subcommands.
- Changing core `sync.py` mirroring semantics.
