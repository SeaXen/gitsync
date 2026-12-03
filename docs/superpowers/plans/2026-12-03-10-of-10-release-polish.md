# gitsync 10/10 Web UI, TUI & Release Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate every functional bug, layout/design defect, WCAG AA contrast/keyboard gap, TUI glitch, and release-packaging discrepancy found in the full audit so gitsync scores 10/10 across Web UI, TUI, tests, and release readiness.

**Architecture:** All changes remain 100% dependency-free (Python 3.8+ stdlib + vanilla HTML5/CSS3/ES6) and preserve existing API contracts, CSP (`style-src 'self'`), and curses rendering patterns (`safe_add`, `commit_screen`, background-cached health/status). Fixes are grouped into six independently testable tasks: Web core/API, CSS design & WCAG AA, Web page renderers, TUI polish, automated test hardening, and release/install hygiene.

**Tech Stack:** Python 3.8+ stdlib (`http.server`, `curses`, `unittest`), vanilla ES6 + CSS3 custom properties, Playwright + `axe-core` (for browser verification), `tmux` (for TUI verification).

**Spec:** `DESIGN.md` plus the live browser, `axe-core`, and `tmux` audit findings from 2026-12-03.

## Global Constraints

- Python 3.8+ standard library only — zero third-party runtime dependencies in `gitsync/`.
- Web UI must remain 100% vanilla HTML5/CSS3/ES6 with zero build step and strict CSP (`style-src 'self'` — no inline `style="..."` attributes in HTML or JS strings).
- Never use native `window.confirm()` or `window.alert()`; use `G.modalConfirm()`.
- Never touch live operator config/data (`~/.config/gitsync`, `~/.local/share/gitsync`, `/mnt/sg/Sea/6Repo/1git`) in tests; always isolate `GITSYNC_CONFIG_DIR` and `GITSYNC_DATA_DIR`.
- All logic assertions belong in `tests/test_logic.py`; browser E2E & WCAG checks belong in `tests/test_webapp_playwright.py`.
- Re-run `bash install.sh` after source edits before testing installed binaries, and check `crontab -l` for duplicate `gitsync sync --scheduled` lines.
- Git author identity: `SeaXen <SeaXen@users.noreply.github.com>`.

## Review Focus

1. **Paused global sync + "Run anyway" from Web UI**: Clicking Sync now or Dry run while globally paused must send `force: true` to `POST /api/sync`, actually run the sync, and record a history entry instead of silently exiting 0 with `"sync is paused globally"`. Pinned in Task 1 & Task 5.
2. **Theme switch dark ↔ light mid-transition WCAG AA contrast**: Switching `data-theme` on any page must never briefly render white text on light-blue `#6ea8fe` (contrast < 4.5:1) and must pass `axe-core` WCAG 2 A/AA with zero serious/critical violations across all 9 pages in both themes. Pinned in Task 2 & Task 5.
3. **375px mobile viewport top bar & zero horizontal overflow**: Every page at `375x667` must keep the top bar on a single row (`height <= 64px`, all visible buttons on the same `y` band) with `scrollWidth <= clientWidth`. Pinned in Task 2 & Task 5.
4. **Updating Telegram chat ID or non-Discord/Telegram notify channels**: Saving a new `telegram_chat_id` when a token is already stored must succeed without re-pasting the token, and Dashboard must display all 5 active channels (`NT.channels`) rather than `"not set"`. Pinned in Task 1, Task 3 & Task 5.
5. **Small-terminal TUI (`80x24` and `60x18`) & skipped-run history rows**: Resizing Dashboard to `80x24` must keep the LOG panel bottom border above the footer and show the newest log line; Tab 6 History must label `skipped` ticks distinctly instead of green `0 0 0 0`. Pinned in Task 4 & Task 5.

---

## File Structure

| File | Responsibility in this plan |
|---|---|
| `gitsync/web.py` | Fix duplicate `"web: "` prefix in `h_pause`; expose `telegram_chat_id` in `_public_settings` and allow updating it in `h_settings_put` when `telegram_token` already exists. |
| `gitsync/webui/app.js` | Forward `opts.force` in `startSync`; fix `stateClass` header precedence; preserve top-bar `title` tooltips; prevent duplicate login submit listeners; fix prompted-modal Enter-on-Cancel; add Tab focus trap to `shortcutsHelp`; add `.catch()` to `doLogout`/`pauseBtn`; reset progress `aria-valuenow`; allow single-button info modals (`cancelText: null`). |
| `gitsync/webui/style.css` | Style `input[type=url]`/`input[type=email]`; fix 1-row mobile top bar (`≤540px`); transition `color` with `background` on `.btn`; fix `.field > label:not(.check)` and consolidate `.check`; fix `.empty-state a:not(.btn)`; fix `.label` link alignment beside `.min`; add `overscroll-behavior: contain` on `.modal`/`.modal-body`; hide duplicate `.top .brand` on desktop (`>860px`); add `.tools-fields` (1-col inside tool cards) and `.actions-nowrap`. |
| `gitsync/webui/pages/dashboard.js` | Render all channels from `notify.channels`; eliminate `/api/status` vs `/api/settings` race; remove stray `</span>`; escape `names` in wizard; add `type="button"` + `aria-expanded` to `repos ▾`. |
| `gitsync/webui/pages/platforms.js` | Call `dismiss()` on GitHub device-login success to remove `keydown` listener; use `.actions-nowrap` on table action cells. |
| `gitsync/webui/pages/routes.js` | `return` the `G.api(...)` promise in `saveAdd()`; close `<details class="more-menu">` on action click or Escape; hide Conflicts select when Add Route direction is `one-way`; clear `"running…"` placeholder on first line/done; add `tabindex="0"` + `aria-label` to `#live-lines`. |
| `gitsync/webui/pages/repos.js` | Sync `r-plat.value` to `state.platform`; don't overwrite `"Pick a platform"` when `!state.platform`; skip `scrollIntoView` during automatic `autoCompare()`; fix `mt4` → `u-mt4`; clear `"running…"` on first line/done; add `tabindex="0"` + `aria-label` to `#r-cmp-lines` and `#rp-lines`. |
| `gitsync/webui/pages/stars.js` | Don't overwrite `"Pick a platform"` when `!state.source`; add `tabindex="0"` + `aria-label` to `#s-out`. |
| `gitsync/webui/pages/history.js` | Use `G.formatDate(r.finished_at)` in Run Execution Report; pass `cancelText: null` so the read-only report has a single `Close` button. |
| `gitsync/webui/pages/settings.js` | Remove duplicate `+ " ago"` in Active Sessions; use `G.formatDate` in `when()`; add a **Save** button in Notifications card; wire dirty tracking on `#notify-card`; refresh `load()` after `saveSettings()`; populate `#n-tgchat` and allow chat-id-only save; show accurate destructive modal when `replace` is ticked on Config Import; add `beforeunload` warning when dirty. |
| `gitsync/webui/pages/tools.js` | Remove spinning `"running…"` row on first output line and on `onDone`; use `.tools-fields` (single-column) inside tool cards; make `Uninstall…` `.btn.danger` and routine tools secondary `.btn`; add `tabindex="0"` + `aria-label` to `#tool-out`. |
| `gitsync/tui.py` | Draw Tab 7 Settings hint once and rename `[N] notifications`; fix Help overlay (`Tab 3` + 5 channels); fix `80x24` Dashboard LOG height/windowing; widen Routes `NEXT` column; handle skipped runs, 20-char ISO timestamps, singular `1 run`, and 1-item sparkline in History tab; remove redundant hub line from Dashboard health strip; keep clock-only ticks lightweight (`dirty = False`); add `KEY_MOUSE` support to `menu()` and `_scroll_view()`. |
| `tests/test_logic.py` | Add unit tests for every backend & TUI fix above. |
| `tests/test_webapp_playwright.py` | Add auto-fallback to cached Chromium binary in `/root/.cache/ms-playwright`, plus E2E assertions for paused "Run anyway", `input[type=url]` styling, 1-row `375px` top bar, no `"ago ago"`, Tools spinner cleanup, and 0 `axe-core` violations. |
| `gitsync/__init__.py`, `CHANGELOG.md`, `packaging/homebrew/gitsync.rb`, `README.md`, `SHA256SUMS` | Bump to `2.1.23`, document fixes + prior 2 notification commits, align Homebrew formula & README tag example, regenerate `SHA256SUMS`. |

---

### Task 1: Web UI Core & API Fixes (`app.js` + `web.py`)

**Files:**
- Modify: `gitsync/web.py:714-733`, `gitsync/web.py:1693-1696`, `gitsync/web.py:2435-2442`
- Modify: `gitsync/webui/app.js:97-116`, `gitsync/webui/app.js:158-252`, `gitsync/webui/app.js:312-347`, `gitsync/webui/app.js:431-437`, `gitsync/webui/app.js:569-621`, `gitsync/webui/app.js:689-777`, `gitsync/webui/app.js:810-819`
- Test: `tests/test_logic.py`

**Interfaces:**
- Produces:
  - `Gitsync.startSync(opts)` forwards `opts.force === true` as `body.force = true` to `POST /api/sync`.
  - `Gitsync.modalConfirm(opts)` supports `opts.cancelText === null` to render a single-button informational dialog (consumed by Task 3 `history.js`).
  - `GET /api/settings` returns `settings.notify.telegram_chat_id` (non-secret string); `PUT /api/settings` accepts `telegram_chat_id` alone when `telegram_token` is already configured (consumed by Task 3 `settings.js`).

- [ ] **Step 1: Write failing backend unit tests in `tests/test_logic.py`**

Add tests inside the Web API test class in `tests/test_logic.py`:
- `test_pause_audit_no_duplicate_prefix`: `POST /api/pause` writes `web: sync paused globally` (never `web: web:`).
- `test_settings_telegram_chat_id_roundtrip_and_update`: seed config with `telegram_token: "123:abc"` and `telegram_chat_id: "111"`; assert `GET /api/settings` includes `settings.notify.telegram_chat_id == "111"` (and never `telegram_token`); then `PUT /api/settings` with `{"telegram_chat_id": "222"}` (no token) returns 200 and updates `telegram_chat_id` to `"222"` while preserving `telegram_token`.
- `test_sync_start_passes_force_flag`: verify `POST /api/sync` with `{"force": true, "dry_run": true}` passes `--force` in `argv` to `start_job`.

- [ ] **Step 2: Run the new tests to verify they fail**

Run:
```bash
PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-t1/cfg GITSYNC_DATA_DIR=/tmp/gs-t1/data \
  python3 -m unittest tests.test_logic -k "pause_audit_no_duplicate_prefix or telegram_chat_id_roundtrip or sync_start_passes_force" -v
```
Expected: FAIL on `test_pause_audit_no_duplicate_prefix` and `test_settings_telegram_chat_id_roundtrip_and_update`.

- [ ] **Step 3: Implement backend fixes in `gitsync/web.py`**

- In `_public_settings(cfg)` (`gitsync/web.py:714-733`): include `"telegram_chat_id": notify.get("telegram_chat_id", "")` (chat ID is a routing destination like `smtp_to`, not a secret; `telegram_token` stays write-only).
- In `h_pause(handler)` (`gitsync/web.py:1695`): change `_audit("web: sync %s globally" ...)` to `_audit("sync %s globally" ...)` because `_audit()` already prepends `"web: "`.
- In `h_settings_put(handler)` (`gitsync/web.py:2435-2442`): if `telegram_token` is supplied, require non-empty `telegram_chat_id` (new or existing); if only `telegram_chat_id` is supplied and `notify.get("telegram_token")` is already set, update `notify["telegram_chat_id"]` (reject empty chat ID with 400).

- [ ] **Step 4: Implement core JS fixes in `gitsync/webui/app.js`**

- `startSync(opts)` (`app.js:97-105`): add `if (opts.force) body.force = true;`.
- `modalConfirm(opts)` (`app.js:158-252`):
  - If `opts.cancelText === null`, omit `#gs-modal-cancel` and trap Tab on `[okBtn]` (or `[promptEl, okBtn]`).
  - On `Enter` with `promptEl` (`app.js:228`): only trigger `okBtn.click()` when `document.activeElement === promptEl` (never override `Enter` when `cancelBtn` has focus).
- `shortcutsHelp()` (`app.js:312-347`): add a `Tab` key focus trap keeping focus on `#gs-keys-ok` while open.
- `stateClass(line)` (`app.js:431-437`): check `/^\[.*?\]\s+===/.test(line)` **first** (returning `"l-head"`), before `l-bad`/`l-warn`/`l-ok`, and tighten `/\b(FAIL|failed|error|DEAD|CRIT)\b/i` and `/\b(WARN|partial|PART|skip|skipped)\b/i` so repo names like `part-tracker` aren't miscolored.
- `renderLoginForm(info)` (`app.js:612`): assign `host.onsubmit = function (e) { e.preventDefault(); submit(); };` instead of `addEventListener` so switching to `"Use access token instead"` never registers duplicate submit handlers.
- `doLogout` (`app.js:689-692`) & `pauseBtn` (`app.js:742-750`): attach `.catch(function (e) { toast(apiError(e), "bad"); })`.
- `onDone` (`app.js:765-775`): update `bar.setAttribute("aria-valuenow", "100")` then reset to `"0"` in the 800ms timeout.
- `refreshStatus()` (`app.js:816-817`): restore `dryBtn.title = "Dry run"` and `syncBtn.title = "Sync now"` instead of `""`.

- [ ] **Step 5: Run unit tests to verify Task 1 passes**

Run:
```bash
PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-t1/cfg GITSYNC_DATA_DIR=/tmp/gs-t1/data \
  python3 -m unittest tests.test_logic -k "pause_audit_no_duplicate_prefix or telegram_chat_id_roundtrip or sync_start_passes_force" -v && rm -rf /tmp/gs-t1
```
Expected: PASS (3 tests OK).

- [ ] **Step 6: Commit Task 1**

```bash
git add gitsync/web.py gitsync/webui/app.js tests/test_logic.py
git commit -m "web: pass force on paused sync, fix log classes, tooltips, modals and telegram chat_id"
```

---

### Task 2: Web UI Design System, Responsive Layout & WCAG AA Contrast (`style.css`)

**Files:**
- Modify: `gitsync/webui/style.css:101-215`, `gitsync/webui/style.css:267-348`
- Test: `tests/test_webapp_playwright.py` (axe-core & mobile layout assertions)

**Interfaces:**
- Produces:
  - CSS utility classes `.tools-fields` (single-column stack inside tool cards) and `.actions-nowrap` (`flex-wrap: nowrap` for table row actions), consumed by Task 3 (`tools.js`, `platforms.js`).
  - Unified `.field > label:not(.check)` selector so checkbox labels render in normal sentence case and `--text` color.

- [ ] **Step 1: Verify current `axe-core` failure baseline**

Run:
```bash
PYTHONPATH=$PWD python3 -c '
import unittest
from playwright.sync_api import BrowserType
_orig = BrowserType.launch
BrowserType.launch = lambda self, *a, **kw: _orig(self, *a, executable_path="/root/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome", args=["--no-sandbox"], **kw)
res = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromName("tests.test_webapp_playwright.TestGitsyncWebappPlaywright.test_07_accessibility_axe_core_audit"))
raise SystemExit(0 if res.wasSuccessful() else 1)
'
```
Expected: FAIL with `color-contrast` violation on light-theme primary buttons.

- [ ] **Step 2: Apply CSS design & accessibility fixes in `gitsync/webui/style.css`**

- **Line 108 / desktop media query (`@media (min-width:861px)`)**: hide `.top .brand { display: none; }` when the desktop sidebar `.side .logo` is visible (eliminates duplicate logo side-by-side).
- **Line 131 (`.btn`)**: remove `background` from the theme-sensitive transition or add `color .15s` alongside `background .15s` — better: transition `border-color .15s, transform .05s` only (instant background+color swap on theme switch, zero mid-transition contrast flash for `axe-core` and human eyes!).
- **Line 155 & 171 (`.min` and `.label a`)**: keep `.label a { margin-left: auto; }` and give `.min` `margin-left: 0` when preceded by `.label a` (`a + .min { margin-left: 0; }`), keeping `.min { margin-left: auto; }` when it is the only right-side item — fixes Dashboard's centered `"Change →"` / `"Manage routes →"` / `"View full log →"`.
- **Line 189**: add `.tools-fields { display: grid; gap: 0 14px; grid-template-columns: 1fr; }` and `.actions-nowrap { display: flex; gap: 6px; flex-wrap: nowrap; align-items: center; }`.
- **Line 201 (`.field > label`)**: change to `.field > label:not(.check)` so checkboxes inside `G.field()` keep normal case and `--text` contrast.
- **Line 203 (inputs)**: add `input[type=url],input[type=email]` to the styled input selector list.
- **Lines 209 & 311 (`.check`)**: remove the duplicate conflicting rule at line 209 and keep one `.check` rule with `min-height: 38px` (matches `DESIGN.md` control target size).
- **Lines 297–307 (`@media (max-width:540px)`)**: keep `.top` strictly single-row (`flex-wrap: nowrap; padding: 8px; gap: 4px;`), shrink `.top .btn` / `.top .btn.icon` to `min-width: 34px; width: 34px; min-height: 36px; padding: 0;`, shrink `.top .status` to `flex: 1 1 auto; min-width: 0; max-width: none; font-size: 11.5px; padding: 4px 8px;`, and hide `.top .spacer` on `≤540px` so status + 6 icon buttons fit cleanly in `375px` (`34*6 + 4*6 + 16 = 244px`, leaving `131px` for the status pill on row 1).
- **Line 320**: change `.empty-state a` to `.empty-state a:not(.btn)` so empty-state CTA buttons are not underlined.
- **Lines 330 & 333 (`.modal`, `.modal-body`)**: add `overscroll-behavior: contain;`.

- [ ] **Step 3: Re-run `test_07_accessibility_axe_core_audit` and `test_04_responsive_mobile_viewport`**

Run:
```bash
PYTHONPATH=$PWD python3 -c '
import unittest
from playwright.sync_api import BrowserType
_orig = BrowserType.launch
BrowserType.launch = lambda self, *a, **kw: _orig(self, *a, executable_path="/root/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome", args=["--no-sandbox"], **kw)
suite = unittest.TestSuite([
    unittest.defaultTestLoader.loadTestsFromName("tests.test_webapp_playwright.TestGitsyncWebappPlaywright.test_04_responsive_mobile_viewport"),
    unittest.defaultTestLoader.loadTestsFromName("tests.test_webapp_playwright.TestGitsyncWebappPlaywright.test_07_accessibility_axe_core_audit"),
])
res = unittest.TextTestRunner(verbosity=2).run(suite)
raise SystemExit(0 if res.wasSuccessful() else 1)
'
```
Expected: PASS (both tests OK, 0 `axe-core` serious/critical violations across all 9 pages in dark & light themes).

- [ ] **Step 4: Commit Task 2**

```bash
git add gitsync/webui/style.css
git commit -m "webui: style url/email inputs, fix mobile single-row topbar, card headers and WCAG contrast"
```

---

### Task 3: Web UI Page Functional & UX Fixes (`pages/*.js`)

**Files:**
- Modify: `gitsync/webui/pages/dashboard.js:73-105`, `gitsync/webui/pages/dashboard.js:272-298`, `gitsync/webui/pages/dashboard.js:418-527`
- Modify: `gitsync/webui/pages/platforms.js:73-80`, `gitsync/webui/pages/platforms.js:338-343`
- Modify: `gitsync/webui/pages/routes.js:113-116`, `gitsync/webui/pages/routes.js:295-341`, `gitsync/webui/pages/routes.js:354-374`
- Modify: `gitsync/webui/pages/repos.js:49-70`, `gitsync/webui/pages/repos.js:110-124`, `gitsync/webui/pages/repos.js:204-208`, `gitsync/webui/pages/repos.js:313`, `gitsync/webui/pages/repos.js:406`, `gitsync/webui/pages/repos.js:432-442`, `gitsync/webui/pages/repos.js:531-547`
- Modify: `gitsync/webui/pages/stars.js:25`, `gitsync/webui/pages/stars.js:64-73`
- Modify: `gitsync/webui/pages/history.js:67-90`
- Modify: `gitsync/webui/pages/settings.js:49-76`, `gitsync/webui/pages/settings.js:101-175`, `gitsync/webui/pages/settings.js:192-237`, `gitsync/webui/pages/settings.js:285-415`
- Modify: `gitsync/webui/pages/tools.js:6-60`, `gitsync/webui/pages/tools.js:175-199`

**Interfaces:**
- Consumes:
  - `Gitsync.modalConfirm({ cancelText: null })` from Task 1.
  - `settings.notify.telegram_chat_id` and chat-id-only `PUT /api/settings` from Task 1.
  - `.tools-fields` and `.actions-nowrap` from Task 2.

- [ ] **Step 1: Fix `dashboard.js`**

- Line 87: escape wizard platform names: `names.map(G.esc).join(" + ")`.
- Line 418–425: remove the stray extra `</span>` before `</div>`; add `type="button" aria-expanded="false"` on `[data-repos]` button and toggle `aria-expanded` on expand/collapse; find the sibling list via `btn.closest(".row").nextElementSibling` instead of an unescaped CSS attribute selector.
- Line 488–490: replace the 2-channel check (`discord_set`/`telegram_set`) with `var channels = notify.channels || [];` (backed by `NT.channels`, covering all 5 channels).
- Line 272–297: store `lastSettings = d` in `fillSettings`, and re-call `if (lastSettings) fillSettings(lastSettings);` inside `fillStatus(s)` so `/api/status` resolving after `/api/settings` never leaves `State`/`Schedule` stale.
- Line 125: add `tabindex="0" aria-label="Wizard output"` to `#wiz-log`, and clear the spinner element on first `onLine` / `onDone`.

- [ ] **Step 2: Fix `platforms.js`**

- Line 73: change `<td class='actions nowrap'>` to `<td><div class='actions-nowrap'>...</div></td>` so 5 buttons never wrap onto two lines.
- Line 339–342: call `dismiss();` instead of `host.innerHTML = "";` on `res.status === "ok"` so `onModalKey` is cleanly removed.

- [ ] **Step 3: Fix `routes.js`**

- Line 113–116: close the parent `<details class="more-menu">` (`var det = b.closest("details"); if (det) det.open = false;`) when any menu button is clicked, and close open `<details.more-menu>` on `Escape`.
- Line 296–315: wrap the Add Route Conflicts field (`#a-conflict`) so it hides when `#a-dir` is `"one-way"` and shows when `"mesh"`.
- Line 334: add `return` before `G.api("POST", "/api/routes", body)...` in `saveAdd()`.
- Line 358–374: add `tabindex="0" aria-label="Route sync output"` to `#live-lines`, and clear the initial `"running…"` text on the first `onLine` (or `onDone`).

- [ ] **Step 4: Fix `repos.js` and `stars.js`**

- `repos.js:58`: set `document.getElementById("r-plat").value = state.platform;` when `first` is picked.
- `repos.js:110` & `205`: accept `runCompare(btn, opts)` where `autoCompare()` passes `{ silent: true }` so `card.scrollIntoView(...)` only runs on explicit user clicks (`Compare all sites` / `Re-run`), never on initial page load.
- `repos.js:313`: fix `class="u-col6 mt4"` → `class="u-col6 u-mt4"`.
- `repos.js:435-440` & `stars.js:66-72`: remove the redundant `renderList()` / `renderStars()` call inside the `!state.platform` / `!state.source` early-return guard so `"Pick a platform"` is not immediately overwritten.
- `repos.js:117, 406, 531` & `stars.js:25`: add `tabindex="0"` and descriptive `aria-label` to `#r-cmp-lines`, `#rp-lines`, `#s-out`; clear `"running…"` on first `onLine` in `#rl-lines`.

- [ ] **Step 5: Fix `history.js`**

- Line 68: format `r.finished_at` via `G.formatDate(r.finished_at)`.
- Line 84–89: pass `cancelText: null` so the read-only Run Execution Report modal shows a single `Close` button instead of duplicate `Dismiss` + `Close`.

- [ ] **Step 6: Fix `settings.js`**

- Line 56: add `<button class="btn primary" id="notify-save">Save</button>` inside `#notify-card` actions and wire it to `G.busy(this, saveSettings)`.
- Line 141–148: read `var replacing = document.getElementById("import-replace").checked;` before opening `modalConfirm` — when `replacing` is true, set `title: "Replace entire config?"`, `danger: true`, and warn explicitly that existing platforms/routes not in the paste will be removed (backup still kept).
- Line 195: use `G.formatDate(new Date(Number(ts) * 1000).toISOString())` in `when(ts)`.
- Line 232: change `G.esc(G.ago(age)) + " ago"` to `G.esc(G.ago(age))` (eliminates `"4 seconds ago ago"`).
- Line 288: populate `document.getElementById("n-tgchat").value = N.telegram_chat_id || "";`.
- Line 336–340: also wire `change`/`input` listeners on `#notify-card` to reveal `#settings-dirty`, and register a `window.addEventListener("beforeunload", ...)` guard active while `#settings-dirty` is not hidden.
- Line 382–385: always include `telegram_chat_id: cv` when `tv` is non-empty OR when `S.notify && S.notify.telegram_set && cv !== (S.notify.telegram_chat_id || "")`.
- Line 399–414: call `load();` after `PUT /api/settings` succeeds so `#n-state` updates immediately without a page reload.

- [ ] **Step 7: Fix `tools.js`**

- Line 10–12: allow `toolCard` an optional `btnClass` (default `""` for secondary `.btn`, `"danger"` for `Uninstall…`, `"primary"` only if explicitly desired — use secondary `.btn` for routine tools and `.btn.danger` for `Uninstall…` so the page isn't 12 competing blue CTAs), and render `fieldsHtml` inside `<div class="tools-fields mt">` instead of `.form-grid`.
- Line 54: add `tabindex="0" aria-label="Tool output"` to `#tool-out`.
- Line 180–193: tag the initial spinner div with `id="tool-out-spin"` and remove it on the first `onLine` and in `onDone`/`onLost`.

- [ ] **Step 8: Verify all 9 pages in live Chrome via `agent-browser` (no console/page errors)**

Run the live verification check (isolated temp config/data) asserting:
- `URL_INPUT_STYLE` height is `42px` and background matches text inputs
- `PAUSED_RUN_ANYWAY_HIST` records 1 run with `ok: 2`
- `DASH_SETTINGS_NOTIFY_LINE` shows `ntfy`
- `SESSIONS_TEXT` has no `"ago ago"`
- `TOOLS_AFTER_DONE` has `hasSpinner: false`
- `PAGE_ERRORS` and `CONSOLE` errors are empty

- [ ] **Step 9: Commit Task 3**

```bash
git add gitsync/webui/pages/
git commit -m "webui: fix dashboard notify/html, settings sessions/save, tools spinner/layout, and page UX bugs"
```

---

### Task 4: TUI Polish, Layout & Accuracy (`gitsync/tui.py`)

**Files:**
- Modify: `gitsync/tui.py:480-515` (`menu` mouse support), `gitsync/tui.py:1862-1935` (`_scroll_view` mouse support), `gitsync/tui.py:2481-2483` (`_build_route_rows`), `gitsync/tui.py:3560-3608` (`draw_history_tab`), `gitsync/tui.py:3674-3698` (`draw_settings`), `gitsync/tui.py:3720-3750` (`_health_strip`), `gitsync/tui.py:4040-4070` (Dashboard LOG panel), `gitsync/tui.py:4180-4190` (Global Help), `gitsync/tui.py:4298-4302` (main loop clock redraw)
- Test: `tests/test_logic.py` + `tmux` live verification

**Interfaces:**
- Produces: unchanged public TUI entrypoints; fixes rendering contracts tested by Task 5.

- [ ] **Step 1: Write failing TUI unit tests in `tests/test_logic.py`**

Add tests using the existing fake-screen helper in `tests/test_logic.py`:
- `test_tui_draw_settings_single_hint`: render `draw_settings` at `120x32`; assert `"[O] options"` appears **exactly once** (not twice) and `"[N] notifications"` is present (not `"[N] notify test"`).
- `test_tui_draw_history_skipped_and_singular`: render `draw_history_tab` with 1 skipped record (`{"finished_at": "2026-12-03T12:00:05Z", "skipped": True, "repos": 0, "ok": 0, "partial": 0, "failed": 0, "elapsed_sec": 0.1}`); assert title says `"1 run"` (not `"1 runs"`), no blank `"duration trend:  "`, and row shows `"skipped"` instead of green `"0"`.
- `test_tui_dashboard_log_panel_80x24`: render `draw_dashboard` at `80x24` with 4 log lines; assert the newest line (`line 4`) is visible inside the LOG panel and the bottom border does not overwrite row `h - 1`.
- `test_tui_help_lists_tab3_and_all_channels`: assert Help text mentions `Tab 3` for route pause and mentions `ntfy`/`SMTP`/`webhook` alongside Discord/Telegram.

- [ ] **Step 2: Run the new TUI tests to verify they fail**

Run:
```bash
PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-t4/cfg GITSYNC_DATA_DIR=/tmp/gs-t4/data \
  python3 -m unittest tests.test_logic -k "tui_draw_settings_single_hint or tui_draw_history_skipped or tui_dashboard_log_panel_80x24 or tui_help_lists_tab3" -v
```
Expected: FAIL on all 4 tests.

- [ ] **Step 3: Implement TUI fixes in `gitsync/tui.py`**

- **`draw_settings` (`tui.py:3674-3698`)**: change `[N] notify test` → `[N] notifications`, and remove the duplicate `safe_add` at line 3697 (`if w < 100:` draws at `h - 2`, `else:` draws once at `hint_row` — or once at `h - 2` consistently).
- **Global Help (`tui.py:4183-4186`)**: update `Tab 2` → `Tab 3`, and `Notifications (Discord / Telegram webhooks)` → `Notifications (Discord, Telegram, ntfy, webhook, SMTP)`.
- **Dashboard LOG panel (`tui.py:4046-4069`)**: compute `panel_h = h - row - 1`; if `panel_h >= 3`, pass `avail_log = max(1, panel_h - 2)` to `_log_window(lines, avail_log)` and pass `panel_h` (not `max(3, h - row - 1)`) to `_panel_at(...)` so the bottom border never collides with the footer at `h - 1` and the newest line is always shown.
- **`_build_route_rows` (`tui.py:2481-2482`)**: widen `NEXT` column from `%-12.12s` to `%-17.17s` (or map `"on next timer run"` → `"next timer"` when narrow) so it never truncates mid-word to `"on next time"`.
- **`draw_history_tab` (`tui.py:3560-3605`)**:
  - Use singular `"1 run"` vs `"%d runs"`.
  - Only append `"   duration trend: %s"` when `len(durs) >= 2` and `spark.strip()`.
  - Format `finished_at` to `19` chars cleanly (`str(r.get("finished_at") or "").replace("T", " ").rstrip("Z")[:19]`).
  - Handle skipped runs (`not r.get("dry_run") and r.get("skipped") and not r.get("repos") and not bad`) as dim `"skip"` with `"no route due"` in the trailing column.
- **`_health_strip` (`tui.py:3720-3750`)**: omit the duplicate `hub: N mirrors, X, disk Y%` segment when the `MIRROR HUB` stat card is already visible on the Dashboard.
- **Main loop (`tui.py:4298-4301`)**: do NOT set `dirty = True` right after `update_clock(stdscr)` — only set `dirty = True` when `state["dirty"]`, `state["syncing"]`, or input arrives.
- **`menu()` (`tui.py:480-515`) and `_scroll_view()` (`tui.py:1862-1935`)**: handle `curses.KEY_MOUSE` wheel (`BUTTON4_PRESSED`/`BUTTON5_PRESSED`) and `BUTTON1_CLICKED` row selection in `menu()`.

- [ ] **Step 4: Run TUI unit tests + live `tmux` verification (`120x32`, `80x24`, `60x18`)**

Run:
```bash
PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-t4/cfg GITSYNC_DATA_DIR=/tmp/gs-t4/data \
  python3 -m unittest tests.test_logic -k "tui_draw_settings_single_hint or tui_draw_history_skipped or tui_dashboard_log_panel_80x24 or tui_help_lists_tab3" -v && rm -rf /tmp/gs-t4
```
Then launch an isolated `tmux` session (`120x32`, `80x24`, `60x18`) to visually verify Tab 1, Tab 3, Tab 6, Tab 7, and `?` Help overlay.
Expected: All 4 unit tests PASS; `tmux` captures confirm single Settings hint, intact `80x24` LOG box with newest line, clean Routes `NEXT` text, and accurate Help overlay.

- [ ] **Step 5: Commit Task 4**

```bash
git add gitsync/tui.py tests/test_logic.py
git commit -m "tui: fix duplicate settings hint, 80x24 log clipping, help text, history skipped rows and mouse wheel"
```

---

### Task 5: Automated Browser & CI Test Hardening (`tests/test_webapp_playwright.py`)

**Files:**
- Modify: `tests/test_webapp_playwright.py:38-50`, `tests/test_webapp_playwright.py:102-104`, `tests/test_webapp_playwright.py:244-310`, `tests/test_webapp_playwright.py:418-448`

**Interfaces:**
- Consumes: all fixes from Tasks 1–3.
- Produces: self-contained Playwright suite that auto-discovers cached Chromium when Playwright's pinned revision isn't present and guards every regression from this audit.

- [ ] **Step 1: Add Chromium fallback helper and regression tests in `tests/test_webapp_playwright.py`**

- Add `_launch_chromium(p)`: try `p.chromium.launch(headless=True)`; on launch error, scan `~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome` and retry with `executable_path` + `args=["--no-sandbox"]` when running as root. Use `_launch_chromium` in both `_have_playwright()` and `setUpClass()`.
- Extend `test_04_responsive_mobile_viewport`: assert `#top-sync` and `#top-logout` share the same row (`abs(box_sync["y"] - box_logout["y"]) < 10`) on every page at `375x667`.
- Add `test_09_audit_regressions`:
  - Platforms Add form: `#f-url` computed height `>= 38px` and matches `#f-name` background color.
  - Settings Active Sessions: text does not contain `"ago ago"`.
  - Global Pause + Sync now → "Run anyway": dispatches `POST /api/sync` with `force: true` and records a real sync in `/api/history`.
  - Tools → Token health: after `done · exit 0`, `#tool-out .spinner` count is `0`.
  - Dashboard Current Settings: when `ntfy_url` is configured, renders `ntfy` (not `not set`).

- [ ] **Step 2: Run full Playwright suite and isolated `gitsync ci`**

Run:
```bash
PYTHONPATH=$PWD python3 -m unittest tests.test_webapp_playwright -v
```
Expected: **9/9 tests PASS** (0 skipped, 0 `axe-core` violations).

Run:
```bash
mkdir -p /tmp/gs-ci/cfg /tmp/gs-ci/data && \
  PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-ci/cfg GITSYNC_DATA_DIR=/tmp/gs-ci/data \
  python3 -m gitsync ci && rm -rf /tmp/gs-ci
```
Expected: `CI: all 6 checks passed`.

- [ ] **Step 3: Commit Task 5**

```bash
git add tests/test_webapp_playwright.py
git commit -m "tests: add browser regression tests for audit fixes and cached Chromium fallback"
```

---

### Task 6: Release & Packaging Hygiene (`v2.1.23` Prep)

**Files:**
- Modify: `gitsync/__init__.py`
- Modify: `CHANGELOG.md`
- Modify: `packaging/homebrew/gitsync.rb`
- Modify: `README.md:47`
- Modify: `SHA256SUMS`

**Interfaces:**
- Produces: release-ready working tree and installed `/opt/gitsync` copy ready for user confirmation to push/tag across `origin`, `gitlab`, and `forgejo`.

- [ ] **Step 1: Bump version & update changelog/docs/packaging**

- Set `__version__ = "2.1.23"` in `gitsync/__init__.py`.
- Prepend `## [2.1.23] - 2026-12-03` entry in `CHANGELOG.md` summarizing the notification fixes (`d0b4947`, `69f91cc`) and the Web UI / TUI / WCAG polish from Tasks 1–5.
- Update `README.md:47` example tag to `v2.1.23`.
- Update `packaging/homebrew/gitsync.rb` URL/comment to `v2.1.23` (note: update tarball `sha256` immediately after the `v2.1.23` tag is pushed, matching the prior release commits `0547ee3` / `72e33ab`).
- Regenerate `SHA256SUMS` over the exact tracked file list already in `SHA256SUMS` and verify with `sha256sum -c SHA256SUMS`.

- [ ] **Step 2: Reinstall locally and verify installed copy matches source**

Run:
```bash
bash install.sh
gitsync --version
diff -r --exclude=__pycache__ gitsync /opt/gitsync/gitsync
crontab -l 2>/dev/null | grep -n gitsync || true
```
Expected: `gitsync 2.1.23`, empty `diff`, and remove any duplicate `gitsync sync --scheduled` cron line if the installer added one alongside the active user systemd timer.

- [ ] **Step 3: Run final full verification gate**

Run:
```bash
mkdir -p /tmp/gs-final/cfg /tmp/gs-final/data && \
  PYTHONPATH=$PWD GITSYNC_CONFIG_DIR=/tmp/gs-final/cfg GITSYNC_DATA_DIR=/tmp/gs-final/data \
  python3 -m gitsync ci && rm -rf /tmp/gs-final
PYTHONPATH=$PWD python3 -m unittest tests.test_webapp_playwright -v
sha256sum -c SHA256SUMS
```
Expected: `CI: all 6 checks passed`, `9/9` Playwright + `axe-core` tests PASS, all `SHA256SUMS` OK.

- [ ] **Step 4: Commit release prep (do NOT push/tag until user approves)**

```bash
git add gitsync/__init__.py CHANGELOG.md packaging/homebrew/gitsync.rb README.md SHA256SUMS
git commit -m "release: prepare v2.1.23"
```
