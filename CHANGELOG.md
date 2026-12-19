# Changelog

All notable changes to gitsync are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.25] - 2026-12-19

### Security, Reliability & Python 3.8 Compatibility
- **Webhook receiver & askpass (`webhooks.py`, `askpass.py`, `glab_askpass.py`)**:
  Fixed `UnboundLocalError` on `cfg` in webhook `do_POST`, stripped query strings,
  lowercased HMAC header lookups, bounded `_Deduper` to 2,048 entries, wrote
  secrets atomically with mode `0600`, filtered disabled routes, added
  `glab_askpass.py` shebang and host-aware env handling, and extracted hosts
  properly in `askpass.py`.
- **Config, sync & git safety (`config.py`, `sync.py`, `gitinspect.py`, `platforms.py`, `notify.py`, `stars.py`, `__main__.py`)**:
  Added `load_config(strict=True)` so `config.update()` never overwrites config
  on transient read errors; kept omitted secrets on import; removed silent TLS
  downgrade in SMTP; enforced `--`, flag/`ext::`/CGNAT checks, and bounded blob
  reads in `gitinspect.py` (using Python 3.8-compatible slicing instead of
  `removeprefix`); added same-host redirect protection, URL quoting, pagination
  caps, and Bitbucket API host mapping in `platforms.py`; blocked `auto_prune`
  on scheduled/filtered runs, fixed dry-run planning, added Windows `msvcrt`
  locking, and wrote `records.json` atomically (`0600`).
- **Web API hardening & diagnostics (`web.py`)**: Fixed IPv6 Host/Origin parsing,
  PBKDF2 timing leak, SSE `line_offset` stall after 20k lines, `os.killpg`
  cancel, and `POST /api/logout`; expanded redaction to all notification/web
  tokens; confined `selection-file` strictly to `CONFIG_DIR/selections/`; made
  sync hooks read-only from the Web UI (`403` on changes); added `_history_stats`
  analytics, `min_free_gb`/`top_mirrors` health fields, and redacted
  `GET /api/diagnostic-bundle`.

### Web UI, Accessibility & TUI Polish
- **New UX & analytics (`webui/`)**: Added `Ctrl+K` / `Jump…` command palette,
  outcome-colored History duration bar chart and 4-card analytics strip
  (success rate, clean streak, median/p95 duration, issues & pruned), clickable
  Mirror Hub storage modal and Token Health expiry modal, rate-limit reset
  countdown, login password/token visibility toggle, and `Copy diagnostic`.
- **Design, responsive & WCAG 2 AA polish**: Fixed full-height sticky sidebar
  (`.side-inner`), opaque matte top bar, crisp Light Mode borders, aligned 2-col
  Maintenance grid, mobile stacked History cards, collapsible mobile Repos
  filters, `0px` overflow at 375px, roving subtab keyboard nav, and accessible
  contrast across all 9 pages in light and dark themes (0 axe-core violations).
- **Bug fixes (`repos.js`, `settings.js`, `routes.js`, `platforms.js`, `log.js`, `stars.js`, `tui.py`)**:
  Made Compare tab lazy-loaded, separated Danger Zone delete checkboxes, added
  confirmation dialogs and unsaved-change warnings, fixed `#s-relax` dirty
  tracking and `saveNotify` error handling, and fixed TUI sync cancel panel
  height (`4`), tool-output preservation (`hold_tool_out`), inverted `g`/`G`,
  scrolling in `menu()`/`_form()`/narrow Settings, mouse tab scroll resets, and
  `repos_screen` row-1 collision.

## [2.1.24] - 2026-12-03

### Startup, API & TUI Performance + Web UI Polish
- **Stale-while-revalidate & startup warm-up (`web.py`)**: Added server startup
  cache warm-up (`_warm_from_disk()`, `_warm_startup()`), persisted sanitized
  platform/health snapshots, single-flight background refresh (`_cached_swr()`),
  and 60s caches for `/api/repos` and `/api/stars`. Cold/reopen `/api/platforms`
  and `/api/health` responses now return immediately (~1–2 ms) instead of
  blocking 5–19 s on live remote probes.
- **HTTP keep-alive, gzip & ETag (`platforms.py`, `web.py`)**: Replaced one-shot
  `urllib` connections in `_http()` with a thread-safe keep-alive `http.client`
  connection pool with `Accept-Encoding: gzip`; added in-memory static asset
  caching, `ETag` / `304 Not Modified`, and `gzip` compression for Web UI assets
  and JSON responses.
- **Fast local & platform probes (`platforms.py`)**: Replaced per-repo
  `git rev-parse` / `git rev-list --count --all` subprocesses in
  `LocalPlatform.list_repos()` with pure-Python bare/empty repository detection
  (reducing 57-repo local listing from ~2.1 s to a few ms warm); added fast
  header-based GitLab `repo_count()` (`simple=true&per_page=1`, `x-total`) and
  pooled HTTPS fast path for `gh` auth tokens with full `gh` fallback.
- **Parallel checks & tail reads (`tokencheck.py`, `scheduler.py`, `sync.py`, `tui.py`, `web.py`)**:
  Parallelized `TK.check()` and `sync.verify()` remote probes; combined
  scheduler status and next-run into one `systemctl show` query
  (`status_and_next()`); cached `route_state.json` and `records.json` by
  `(mtime_ns, size)`; and switched unfiltered log tail reads to EOF seeking.
- **Instant TUI open & smoother Web UI (`tui.py`, `webui/`)**: Restored
  stale-ok probe & non-secret health/scheduler caches on TUI frame 1,
  deduplicated Dashboard boot `/api/status` calls, added a `Refresh` button on
  Platforms, aligned `repos.js` auto-compare with the server cache TTL, and
  added motion-safe card entrance polish and `saturate` top-bar blur.

## [2.1.23] - 2026-12-03

### Notification delivery, formatting and validation
Discord alerts previously sent embed-only payloads that appeared blank in mobile
channel lists; alerts now include a text `content` headline as well. Partial
runs no longer double-count or trigger hard-failure alerts when per-route totals
are present, failure lists label each entry `PART` or `FAIL` with fuller error
context and a truncation notice when capped, Telegram messages use escaped HTML,
and truncated or placeholder Discord webhook URLs are rejected on save in both
the CLI and Web UI.

### Web UI, accessibility and TUI polish
- **Web UI & WCAG AA**: Syncing a paused route from the Web UI passes `force`;
  log line classification uses word boundaries and distinct `l-head` section
  headers; modals trap focus cleanly, contain overscroll, and support
  single-button alerts; `url` and `email` inputs share consistent styling; the
  mobile top bar stays on one row; and WCAG AA contrast and card-header
  wrapping were tightened. Dashboard notification status and HTML escaping,
  Settings `telegram_chat_id` preservation, session revocation and save
  feedback, Tools spinner cleanup and card layout, and Routes, Repos,
  Platforms, History, and Stars edge cases were fixed.
- **TUI**: Fixed 80x24 Dashboard log panel clipping so the newest line remains
  above the footer, omitted duplicate hub text in the health strip when the
  Mirror Hub card is shown, aligned the Routes `NEXT` column for `on next timer run`,
  cleaned up skipped and singular History rows, removed the duplicate Settings
  hint while adding `[N] notifications`, updated Global Help (`Tab 3` and all 5
  channels), kept idle clock ticks lightweight, and added mouse wheel support
  to `menu()` and `_scroll_view()`.
- **Tests**: Added regression coverage in `tests/test_logic.py` and expanded
  `tests/test_webapp_playwright.py` to 9 Playwright + `axe-core` browser tests
  with cached Chromium fallback.

## [2.1.22] - 2026-11-21

### Review-team fixes: accurate schedule, errors and dashboard health
A route's `at` stamp was rewritten at run end, so a run that finished just
before a timer tick made that tick "not due" and doubled the effective cadence.
The completion mark now keeps the start stamp recorded when the route began,
so the documented 6h timer fires on time again. No timer hack is needed.

`_protection_error()` treated any `pre-receive hook declined` as branch
protection. GitLab emits the same text for missing LFS objects, so operators
were told to set `relax_protection=true` — a lasting force-push change — for
an LFS problem. The matcher now only accepts protection-specific text.

The dashboard's "Sync is overdue" banner measured staleness from the last
*perfectly clean* run, so one chronically partial repo made healthy syncs look
three days overdue. Staleness now tracks the last run that actually did work;
fully-clean runs remain separately visible. The Settings Save button no longer
writes the schedule behind the timer's back — only Install / Update applies it.
The scheduler-install API now persists under the shared config lock, config
import backups are created 0600, and the troubleshooting/LFS docs match the
current behavior. A plain `bash install.sh` no longer resets the saved
schedule to hourly — it now derives the timer from config, as the CLI does.


## [2.1.21] - 2026-11-16

### install.sh — an update no longer leaves the old guides behind
`cp -r docs` merges, so a guide that was deleted or renamed in the source
stayed in `/opt/gitsync/docs` forever and every later update kept serving it
— which is how `FIX-PLAN.md` outlived its move into `docs/archive/`. The
installer now replaces the directory instead of merging into it. Nothing under
the install dir is user data (config and mirrors live in the user's home), so
the stale copy is safe to drop. `gitsync update` inherits the fix.



### Docs catch up with the product, and the README tells an agent how to install it
Nothing in the engine changed; four guides were describing an older gitsync.

- **TUI.md** — the Tools row listed six actions; there are fourteen now. Added
  verify backup, token health, reclaim (`gc`), export config, web sessions,
  restore, retry-failed, and the `X` Extras key. Notifications now documents
  all five channels with every field, the TLS toggle and clear-a-channel.
- **WEB-UI.md** — new sections for the **Verify** card (the read-only "is the
  backup really a backup?" check), config export *and* import (what import
  keeps, backs up, and reports), the Update and Uninstall cards with their
  confirmations, per-repo deletion on the Repos page, and the responsive top
  bar.
- **SCHEDULING.md** — a new "the clock is the anchor, not your last run"
  section: the fixed firing times for every schedule, why a tick can
  legitimately do nothing (each route checks its own last run), and how to get
  custom times like 09:30/15:30 with your own cron without `gitsync install`
  overwriting it.
- **CLI.md** — `prune` now documents `--only [TARGET:]NAME`.
- **README** — the pinned-install example was three releases stale
  (`--tag v2.1.12` → `v2.1.21`); the "Everything in a UI" row now names verify,
  sessions and config backup; a new row covers per-repo deletion.

### New: "Install and set up with an AI agent"

A copy-paste block in the README for Claude Code, Codex, OpenCode, Cline —
anything that can run shell commands. It walks install → `gitsync setup` →
verify, and states the rules that keep an agent from doing damage on this
kind of tool: never echo a token, never delete or gc the mirror hub without
asking, keep `mode: safe`, re-run `install.sh` after editing source, run
`gitsync ci` before committing, and isolate any test config with
`GITSYNC_CONFIG_DIR`/`GITSYNC_DATA_DIR` instead of pointing at the live one.

## [2.1.20] - 2026-11-16

### Web UI — one row of top bar at every width
Verified on a live 912px window (the content column is 672px): the brand +
a full status pill + six labelled/icon buttons came to 750px, so the theme
and sign-out buttons wrapped to a second row and the sticky bar grew to
117px — 17% of a 670px-tall window.

- Below ~1100px the wordmark goes (the sidebar already carries it) and every
  top-bar button becomes an icon. Each keeps its `title` and `aria-label`,
  and the page headers repeat **Sync now** / **Dry run** with their labels.
- The status pill caps at 240px and ellipsises; `setStatus()` now also puts
  the full sentence in its `title`, so nothing is lost — and the dashboard's
  SCHEDULE card shows the next run anyway.
- Above ~1100px nothing changed: that is the layout that has been in
  production, and the new rule starts exactly where the old one stopped
  fitting.

Measured on all nine pages at 912px: a 65px bar, the last button inside the
viewport, no horizontal page scroll, nothing clipped. Lighthouse on the
dashboard: accessibility 100, best practices 100.

## [2.1.19] - 2026-11-16

### Web and TUI are now the same product
Audited every action against both surfaces. Five things were one-sided, and
all five are now on both:

| Action | Was | Now |
|---|---|---|
| Notification channels | web: all 5 · TUI: Discord + Telegram only | **both: all 5** (Discord, Telegram, ntfy, generic webhook, SMTP — every field, plus the TLS toggle) |
| Web sessions (who is signed in, revoke all) | web only | **both** |
| Config export | web only | **both** (TUI: Tools → Export config) |
| Config import | CLI only | **both** — Settings → paste an export, merge or replace |
| Update / Uninstall | TUI only | **both** (web: Tools, both behind a typed confirmation) |

Notes on the two that needed care:

- **Import keeps your credentials.** `C.import_config()` already backs the
  current config up first and carries over any secret the pasted file left
  blank, so importing an export never locks you out of your own accounts;
  a platform that arrives without a token is named in the result.
- **Uninstall from the web** removes the scheduler and the command (config
  and mirrors are kept) and says so, because the page you are reading is the
  thing being removed. Typing `uninstall` is required, as in the TUI.
- The TUI's export prompt no longer pre-fills the path: `prompt_line`
  leaves the cursor at the end of a pre-filled value, so typing appended to
  the default and wrote to the wrong place.

Parity is enforced by tests now: every web Tools card id must map to a
backend tool, the TUI tools menu must contain every one of those actions,
and the notifications screen must expose every field of every channel.

## [2.1.18] - 2026-11-16

### Both surfaces can now do everything — and `verify` was missing from both
`gitsync verify` is the one command that answers "is the backup actually a
backup?" long before a restore is needed — it compares the hub against every
target branch by branch and tag by tag, and it is read-only. Neither the web
app nor the TUI exposed it: both offered `compare` (source vs targets) and
stopped there.

- **Web Tools**: new *Verify backup* card (route optional). Read-only, so it
  cannot be confused with the mutating tools around it.
- **TUI Tools**: *Verify backup*, *Token health*, *Reclaim mirror space*
  (`disk --gc`, asks first) and *Restore from hub* (prompts for the target
  platform and an optional repo list, asks first) — the four tools the web
  page had and the terminal did not. The menu is now the same 13 actions in
  both orders of risk: read-only checks first, then the ones that change
  something.
- **Web Settings → Paths**: *Download config*. It is the credential-stripped
  export `gitsync config export` already produces (verified by a test that
  asserts no token reaches the response), behind the same auth gate as every
  other API call. Import stays on the CLI: pasting a config that may carry
  tokens into a browser is a worse trade than `gitsync config import FILE`,
  which backs the current config up first.

Parity is now enforced by tests rather than by memory: the Tools page's card
ids must all map to a backend tool, and the TUI tools menu must contain every
action the web page has.

## [2.1.17] - 2026-11-16

### Nothing in the repo identifies the machine it was built on
Audited every tracked file and the whole git history: no token, config,
`records.json`, mirror or `web.token` was ever committed, and `.gitignore`
covers all of them. What *was* shipping was the operator's own environment
pasted into examples:

- `AGENTS.md` — this project's working notes for the machine it is developed
  on (its real backup-hub path, all three remotes with usernames, git
  identity) — was tracked, so it rode along in every clone and release
  tarball. It is now local-only (`git rm --cached` + `.gitignore`); the file
  stays on disk, and the Docker image never copied it.
- `docs/GETTING-STARTED.md` used the real backup-hub path
  `/mnt/sg/Sea/6Repo/1git` as the wizard's example, twice.
- `docs/CLI.md`'s sample `gitsync disk --orphans` output listed real repo
  names and a real disk size, and its stars example named real owners.
- `docs/WEB-UI.md` / `docs/GETTING-STARTED.md` used `192.168.0.222` — this
  box's actual LAN address — as the example instance.
- Two tests and one docstring used the operator's usernames as fixtures.

All replaced with neutral examples (`/mnt/backup/git`, `192.168.1.50`,
`alice`/`bob`, `acme`). The project's own `SeaXen/gitsync` URLs stay: the
updater, the Homebrew formula and the clone instructions need them.

A fresh clone now starts from a genuinely blank config: `gitsync setup`
creates zero platforms and a random web token, so the first-run experience
is identical for everyone.

## [2.1.16] - 2026-11-16

### Web UI — the top bar pushed Sign out off the screen
Measured on a 1000px window (the default on a 1080p laptop, and any split
screen): the wordmark + the status pill + three labelled buttons + three
icon buttons is 847px of content in a 760px box, so the theme, account and
sign-out buttons ran past the right edge and the whole page scrolled
sideways. The pill grows with the schedule text ("idle · 6h · next Mon
2026-11-16 18:00:00 +06"), so it got worse the longer a box stayed up.

- Below ~1100px the top bar drops the wordmark (the sidebar already shows
  it) and takes the ghost buttons down to icons, each keeping its `title`
  and `aria-label`. The primary **Sync now** stays labelled.
- The bar also wraps now, so a longer status text can never push a control
  off-screen again, and the pill ellipsises instead of growing.
- The phone rule (≤540px) hid *every* `<span>` inside the top buttons —
  including the Pause icon, which is itself a span — leaving an empty 36px
  box. It now excludes that span by id.
- `.row` (platform name + state + repo count + "repos ▾") was 4px wider
  than its card and clipped the toggle; it wraps instead.

Verified live at 1000px on every page: one 65px bar, no horizontal page
scroll, no clipped element. Lighthouse on the dashboard: accessibility 100,
best practices 100 (the only miss is a meta description, irrelevant for a
login-gated local app).

## [2.1.15] - 2026-11-16

### Dashboard — "0/0 ok" right after a good sync
A timer run that finds no route due still writes a record, with `repos=0`,
`ok=0` and `skipped=N`. The LAST SYNC card read only the newest record, so
after a manual sync the 12:00 timer run replaced "47/47 ok" with "0/0 ok" —
the one number the card exists to show. It now reads the last record that
actually did work and appends when the last *check* happened; a config whose
only record is such a check reads "not due" instead of inventing a
zero-repo sync.

## [2.1.14] - 2026-11-16

### compare — it told you to delete 8 repos that were fine
`gitsync compare` built its own source list and dropped **every** fork,
ignoring `include_forks` entirely. The live config mirrors its forks, so
`compare` reported `39` repos and named the 8 GitHub forks (`9router`,
`OmniRoute`, `OpenTerminal`, `hermes-agent`, `hermes-telemetry`, `manifest`,
`mnemosyne`, `mnemosyne-dashboard`) as "extra repos" on gitlab, forgejo and
the backup hub — 24 perfectly healthy repositories, presented as deletable
extras. `gitsync verify` disagreed and said 47, because it filtered nothing
at all: it checked repos a route deliberately excludes, so a fork on a
config with `include_forks: false` would have reported NO MIRROR forever.

Both now use `SYNC.route_selection()` — the same include/exclude globs and
the same fork/archived/empty skips that `sync` applies — so all three
commands name the same repositories. `gitsync compare` on this box went
from `39 repos, extra {gitlab: 8, forgejo: 8, backup: 8}` to
`47 repos, extra {}`.

Nothing was deleted: the prune path never used the filtered list, so a
multi-repo delete could not have followed the bad advice — but a human
reading the report could have.

## [2.1.13] - 2026-11-16

### Deletion — one repo at a time, from every surface
`gitsync prune` could only ever delete *everything* a target had and the
source did not, so a config that deliberately keeps one local-only repo
could not use it at all: the keeper was always in the same list as the dead
ones. Deletion is now selectable.

- `gitsync prune --only NAME` deletes just that repo; `--only target:NAME`
  limits it to one site. Repeatable and comma-split.
  `SYNC.filter_prune()` is the pure helper behind it and reports the names
  that matched nothing (a typo) instead of claiming a deletion.
- Web UI: the Repos page lists the extras as per-repo checkboxes with
  select all / none / clear and a "Delete selected…" button that stays
  disabled at zero. It sends `only: ["target:name", …]`; the existing locks
  (route `prune_repos`, full mode, an explicit click, never the timer) are
  unchanged.
- TUI: `X` on the Routes tab opens an Extras screen — space to tick, `A`/`N`
  for all/none, `D` to delete after typing the route name. `T` toggles which
  targets may have repositories deleted at all (`prune_repos`), so the
  feature is reachable without hand-editing JSON.
- The prune log line was missing its colon (`... does not have%s`), which
  made it read as one run-on word.

### GitLab — "permanently delete" now is permanent
A plain `DELETE /projects/:path` on gitlab.com only *schedules* removal 30
days out and renames the project to `<name>-deletion_scheduled-<id>`. Those
ghosts then appeared as brand-new "extra repos" on every later prune run,
so a target could never actually get clean. The adapter now finishes the
job: after the scheduled delete it resolves the renamed project by id and
issues `permanently_remove=true&full_path=…`, which the owner is allowed to
do once the project is marked. The purge only ever touches projects in the
route's own namespace. Verified by deleting three throwaway projects through
the new TUI screen and confirming `search=` returns nothing afterwards.

### TUI — the pages were haphazard; the dashboard said nothing
Every page now shares one panel primitive that can draw at an exact
rectangle, which is what made side-by-side layout possible in the first
place.

- **Dashboard**: four stat cards (LAST SYNC / SCHEDULE / MIRROR HUB /
  ROUTES) instead of a bare platform table, then platforms and routes side
  by side at ≥110 columns, then the health strip, then the log. A card
  answers "did the last run work", "when is the next one" and "how big is
  the hub" at a glance; the routes card counts paused routes.
- **Platforms / Routes / History**: dim column headers and fixed columns.
  History gained OK/PART/FAIL/OF/TIME columns and a duration bar, so a
  20-run list is scannable. Routes shows ROUTE/DIRECTION/EVERY/NEXT/PATH
  plus a digest line (last run, delete-on targets, filters).
- **Settings**: two columns — what a sync does vs when/where — with paths
  shortened to `~/…` so they stop being cut mid-name.
- Panels size to their content on the list pages (a 4-row table in a
  33-row box read as "this page is empty"), and a narrow terminal shows
  "... +N more" rather than dropping the tail silently.
- The health strip packs whole segments and drops the ones that do not fit
  instead of printing `webhooks: conf`.

## [2.1.12] - 2026-11-16

### Web UI — the route list understated what a route does
A route with no per-route override stores `mode: null`; the engine then runs
the **global** mode. Both the dashboard's "Routes status" card and the
Routes page printed `mode: safe` in that case, because they read the raw
override field. A route configured `full` (force-push + prune heads/tags)
was therefore labelled harmless — the one badge an operator checks before
trusting a route with a destructive run.

- Both now read `effective_mode` from `/api/routes` (the value
  `C.route_mode()` resolves), and show `(inherited)` when there is no
  override — the same convention the schedule chip already used.
- The TUI was correct all along: it calls `C.route_mode()` directly.
- Regression test asserts the pages read `effective_mode` and that the API
  keeps exposing it.

Found while visually verifying the dashboard against a live 4-platform
config; the platforms card looked empty in a screenshot only because the
capture raced its fetch.

## [2.1.11] - 2026-11-16

### Scheduler — 6h/12h timers were wrong by an order of magnitude
`SCHEDULES["6h"]` shipped `OnCalendar=*:0/6`. In systemd's calendar syntax
the part after the colon is *minutes*, so that normalises to
`*-*-* *:00/6:00` — **every six minutes**, not every six hours. The timer
woke ten times an hour; only the per-route "not due yet" check kept it from
syncing that often, so the setting appeared to work while quietly ignoring
the schedule the user chose.

- `6h` → `*-*-* 00/6:00:00`, `12h` → `*-*-* 00/12:00:00` (step the hour
  field).
- Regression test asserts the step lands in the hour field, and cross-checks
  the normalisation with `systemd-analyze calendar` when it is available.

Anyone on 2.1.10 or earlier with a 6h/12h timer should re-run
`gitsync install`. Hourly, daily and weekly were unaffected.

## [2.1.10] - 2026-11-16

### Auth — `auth: "gh"` really works now
Two bugs stacked into one failure mode, seen live: a route syncing 47 **private**
GitHub repos reported `33 failed` with `remote: Invalid username or token.
Password authentication is not supported`.

- `askpass.py` built the `gh`/`glab` subprocess environment as `{"PATH": ...}`,
  throwing away `HOME`. Both CLIs find their credentials in `~/.config/gh`
  (and `~/.config/glab`), so the lookup failed with *"no oauth token found for
  github.com"* and the helper printed an **empty password**. Git then sent that
  empty password, which GitHub rejects. The helper now inherits the caller's
  environment and reconstructs `HOME` from the passwd entry when a unit runs
  without it.
- `askpass_env()` set `GIT_CONFIG_PARAMETERS="'credential.helper='"` even when
  it had no token to offer, which disabled a perfectly good global helper
  (`!gh auth git-credential`). It is now applied only when an explicit token is
  supplied, so the askpass is a fallback instead of the sole source of truth.
- `glab` lookups get the same environment fix (`GLAB_HOST` still passed).

Verified against the live config: 47/47 repos synced, `verify` reported
141/141 in-sync.

### Scheduler
- `timer_status()` no longer scrapes the fixed-width `systemctl list-timers`
  table, which collapses into one unreadable line without a tty. It reads
  `systemctl show` properties (`ActiveState`, next/last elapse, `Result`).
- `gitsync install` warns when it falls back to cron while a user timer unit
  already exists — that combination means two schedulers, usually because the
  installer ran under `sudo` and could not reach the user manager.

## [2.1.9] - 2026-11-16

### Data Safety
- Atomic config writes: `save_config`, session persistence and the web password file now go through one `config.atomic_write_text()` helper (temp file in the same directory, `fsync`, `os.replace`, `0600`). A crash or full disk can no longer truncate the live config.
- `load_config` no longer renames the live config to `.broken` on a transient read error; it retries once and only quarantines files that are genuinely unparseable. A config that is a JSON list/scalar is treated as empty instead of crashing.
- Mesh sync no longer pushes stale refs for a peer whose fetch failed. Failed peers are marked `dead`, their namespace refs are dropped, and the peer is reported as "not pushed (fetch failed — its refs are unknown)" instead of silently overwriting newer peer history.
- `route_state` is written atomically and a route is marked `running` before work starts, so an interrupted run is visible rather than stale.

### Correctness
- Fixed `NameError` in the GitHub browser device-login flow (`wizard.py` used `time` without importing it), which made that option always fail.
- Fixed `IndexError` in the wizard when no platform ends up enabled, and clamped the `workers` answer to 1–16.
- `gitsync compare` no longer reports "all in sync" and exits 0 when every route was skipped; it now says nothing was compared.
- `gitsync mirror` counts partial results separately and exits 1 when any repo only partially mirrored.
- `gitsync disk --orphans` refuses to claim success when no enabled route's source could be listed, and the reclaimed total only sums sizes actually deleted.
- `gitsync schedule remove` no longer uninstalls cron and systemd twice with conflicting scope flags.

### Scheduler
- Cron install refuses to overwrite an unreadable crontab instead of replacing it with a single gitsync line.
- User-scope systemd units (`~/.config/systemd/user`) are now detected by `systemd_installed()`, `timer_status()` and `next_run()`; previously a user timer was invisible, so the CLI reported "not installed" and installs duplicated cron entries alongside it.

### Auth
- Private GitHub repos over `https` with `auth: "gh"` now work without a global credential helper: `GitHubPlatform.git_env()` sets `GIT_ASKPASS` and the askpass helper falls back to `gh auth token` (then `glab`).

### Observability & TUI
- Prometheus `gitsync_last_run_ok` is 0 for `partial` runs, matching how `status` treats them.
- History tab shows and colour-codes the partial count; the Repos browser marks mirrored state from one cached lookup instead of a `stat` per frame per row.

## [2.1.8] - 2026-11-15

### Core Sync & Disk Reclaim
- Accurate orphan mirror detection (R5-1): Updated `diskutil.orphans()` and `cmd_disk` to match expected relative hub paths and handle collision-safe folder names (such as `a_b-7dbde9` generated for `a b`). Prevents live repositories with sanitized or hashed names from being marked as orphans or pruned by `--prune-orphans`.
- Legacy flat mirror recognition: Maintained backward compatibility for plain repo mirror paths while honoring unique platform-scoped paths.

### CLI Enhancements
- Added `gitsync schedule` command: Supports `status`, `install`, and `remove`/`uninstall` subcommands, aligning the CLI with documented scheduler controls.

### TUI Polish
- Ellipsis on line truncation: Lines exceeding terminal width in the Dashboard live log, Log tab, and History panels are now trimmed cleanly with an ellipsis (`…`) rather than being cut abruptly at 80 columns.

### Packaging & Documentation
- Release formula template: Clarified Homebrew packaging formula in `packaging/homebrew/gitsync.rb` with release tag tarball checksum placeholders.
- Documentation consistency: Replaced hard-coded version strings in active documentation with placeholders and added an automated CI packaging check to prevent doc version drift.

## [2.1.7] - 2026-11-14

### Core Sync & CLI Polish
- Fixed `cmd_fix` mesh route recovery crash by instantiating platform objects (`P.make`) before invoking `mesh_sync_repo`.
- Scoped mirror safety: updated `diskutil.orphans()` to parse base repo names, preventing false-positive orphan deletion of `owner__repo` bare mirrors.
- Cross-platform storage diagnostics: modernized `cmd_doctor` and `_doctor_fix()` to inspect nested mirror directories and utilize standard library `diskutil.fs_free()` on Windows and POSIX without failing on missing `df`.
- Cleaned duplicate `cmd_status` output and eliminated conflicting `last run` print statements.
- Whitespace stripping on comma-separated `--repos` arguments in `cmd_sync`.
- Thread pool exception tracking: preserved repository identity on unhandled worker exceptions in `run_sync`.
- Cross-platform file locking: integrated `msvcrt` fallback for atomic locking on Windows in `config.py` and `_doctor_fix()`.

### TUI & UX Polish
- Route deletion confirmation modal: added safeguard dialog (`_remove_route_screen`) to prevent accidental deletion of routes.
- Token secret masking: sensitive credential fields in `_form` and `prompt_line` now mask input characters with asterisks (`*`).
- Mouse wheel scroll direction fix: corrected inverted scroll math in `_wheel` for Platforms and Stars tabs.
- Full keyboard log navigation: added Up/Down/PgUp/PgDn/Home/End and vim keys `j`/`k`/`g`/`G` on Dashboard (Tab 0) and Log (Tab 4).
- Dashboard search filtering: applied live search query (`/`) to the Dashboard log panel.
- Visual consistency across all 7 tabs: styled History (Tab 5) and Settings (Tab 6) inside bordered panels via `_panel_rows` with interactive scrolling.
- 80x24 terminal adaptability: streamlined dashboard layout to preserve live log tail on compact terminals.
- Adaptive column widths: dynamically sized repository name column in repo browser and bounded platform names (`%-14.14s`) to prevent column misalignment.
- Keyboard tab cycling: added `[` / `]` and Left / Right arrow navigation to quickly switch tabs.
- Subprocess portability: standardized all subprocess invocations in `tui.py` and `cmd_ci` to `sys.executable`.

### Windows Task Scheduler Integration
- Automated background synchronization on Windows via native Windows Task Scheduler (`schtasks.exe`): `gitsync install` now registers a persistent background task on Windows without requiring WSL or manual setup.
- `gitsync status`, `gitsync schedule status`, and the Web UI accurately reflect Windows Task Scheduler status and next scheduled run time.
- `gitsync uninstall` cleanly deletes the Windows scheduled task.
- Fixed `install_cron` to honestly check return codes from `crontab -` rather than returning True unconditionally on platforms lacking cron.

### Cloud-Native Token Overrides (12-Factor / Container Ready)
- Any configured platform named `<name>` can receive its access token via the `GITSYNC_<NAME>_TOKEN` environment variable (e.g. `GITSYNC_WORK_GH_TOKEN`), allowing secret injection without writing tokens to disk in container and Kubernetes deployments.
- Unified provider environment fallbacks across GitHub, GitLab, Forgejo, Gitea, Bitbucket, and Generic platforms.

### Route Observability and Web UI Polish
- Per-route last run status (`ok`, `partial`, `failed`) and repository counts are persisted in `route_state.json`.
- Routes page in the Web UI renders live result status chips (`last: ok`, `last: partial`, `last: bad`) with hover details showing exact success and failure counts.

### Packaging & Documentation
- Added Homebrew formula template under `packaging/homebrew/gitsync.rb`.
- Updated `docs/SCHEDULING.md` with complete Windows Task Scheduler operational documentation.
- Documented environment variable credential overrides in `docs/SECURITY-MODEL.md` and `SECURITY.md`.
- Updated test documentation in `PRODUCT.md` reflecting 301+ automated tests.
- Reconciled CI check count documentation to all 6 checks across `docs/DEVELOPING.md`, `AGENTS.md`, and `.gitlab-ci.yml`.

## [2.1.6] - 2026-11-14

### Mesh routes propagate fast-forwards and report divergence cleanly
- Fast-forward commits on any peer in a mesh route propagate smoothly across all peers even when `settings.mesh_conflict` is left at the default `skip`. Previously, `skip` refused any differing SHAs even when one was an ancestor of another; `git merge-base --is-ancestor` is now checked inside the hub mirror to fast-forward ahead branches without manual intervention.
- When branches truly diverge under `skip` policy, gitsync leaves both peers untouched and logs the exact divergence: `diverged SKIPPED: branch (sha1 vs sha2)`. The run finishes with status `partial` instead of failing silently.
- Default mesh conflict policy is now `skip` everywhere (`C.DEFAULT_MESH_CONFLICT = "skip"`).

### Calmer onboarding and empty-state handling
- Fresh installations start with an empty route list (`DEFAULT_CONFIG["routes"] = []`).
- The first-run setup wizard remains visible until at least one runnable route is configured (both source and target platforms are configured with valid credentials or directories).
- The overdue banner is suppressed when there are no runnable routes configured, avoiding false alarms on first launch before platforms are connected.
- Topbar "Sync now" and "Dry run" buttons are gracefully disabled with an explanatory tooltip ("No runnable routes configured") when no routes are runnable.

### Accessibility and Web UI polish (WCAG 2.1 AA)
- Integrated axe-core 4.10.2 automated accessibility testing into Playwright test suite (`tests/test_webapp_playwright.py`) verifying 0 violations across all 9 pages in both dark and light modes.
- Color contrast calibrated for WCAG AA compliance (contrast ratio >= 4.5:1 for text, >= 3:1 for graphical elements and chips) across both light and dark themes, including `--side-meta`, log status chips (`.l-ok`, `.l-warn`, `.l-bad`), and banner links with explicit underlines.
- Scrollable log regions (`#logtail`, `#l-lines`, `#rl-lines`) are keyboard-accessible with `tabindex="0"`, `role="region"`, and descriptive `aria-label` attributes.
- Synchronized `root.style.colorScheme` with theme changes for consistent OS scrollbar and native widget rendering.

### Reliability and Platform compatibility
- Safe directory removal across Windows, Linux, and macOS: bare repo deletion and mirror cleaning handle read-only file permissions (`stat.S_IWRITE`) to prevent `Access is denied` errors on Windows.
- Disk free-space checking uses `shutil.disk_usage` for cross-platform support without POSIX-only `statvfs`.
- Web UI cache invalidation: health status cache is invalidated alongside comparison matrix after sync, fix, restore, or mirror operations.
- `gitsync update`: enhanced error reporting when auto-updating from source or binary, printing exact manual fallback instructions (`git pull --ff-only && bash install.sh` or tag archive with checksum verification).
- CI test suite: added opt-in secrets-gated `real-platform-smoke` test job across GitHub Actions, GitLab CI, and Forgejo workflows.

## [2.1.5] - 2026-11-13

### Notifications reach more than Discord and Telegram
- Five channels now, all optional and independent: **Discord**, **Telegram**,
  **ntfy** (push to a phone, no account needed), a **generic JSON webhook**
  (Slack-style relays, Home Assistant, n8n…) and **SMTP email** with STARTTLS
  and AUTH. Standard library only — `urllib` and `smtplib`, no new dependency.
- `notify --test` reports each channel on its own line, so a half-configured
  setup says `telegram: FAILED` instead of "sent". `send()` only reports
  success when a channel accepted the message, and Settings shows which
  channels are active and warns about a half-typed one.
- A **route** may set `notify_on` (`failure` / `success` / `always` /
  `never`), overriding the global mode for that route only. The rule is now
  decided per route instead of once per run: a chatty route can page on every
  run while the quiet ones stay silent until something breaks, and `never` on
  a route beats a global `always`.
- ntfy and generic webhook URLs are treated as credentials on
  `config export` (they usually embed a token) and carried over on import.

### Fewer failures that are not the user's fault
- Routes can skip **archived** repositories (default: on — they are read-only
  on every supported host, so a push can only fail), choose **forks** per
  route, and skip **empty** local repos. The log line counts what was
  skipped, so a shrinking repo count is never a mystery.
- A sync now **refuses to start on a full disk**: `settings.min_free_gb`
  (default 0.5) is a free-space floor on the mirror disk, and a blocked run is
  recorded, notified, and exits 1 so the timer's mail fires. A full disk used
  to turn a fetch into a half-written mirror that then failed every later run
  with a confusing git error.
- `settings.hooks.pre` / `hooks.post` run around a real sync — `shlex.split`,
  never a shell, because the config is web-writable. A failing **pre** hook
  blocks the run (use it to wake a NAS); a failing **post** hook only logs,
  because the backup did succeed.
- `sync --retry-failed` is scoped **per route and repo**: it re-runs only what
  failed on that route instead of replaying the same names everywhere.
- Repos using **Git LFS** or **submodules** get a log line, and
  `git lfs fetch --all` runs into the hub when `git-lfs` is installed — refs
  are synced either way, so it is a note rather than a red run.

### Web UI
- **First-run wizard** on the dashboard while no route exists: add two sites,
  connect them with a route, pick (or take all) repos, preview with a dry run,
  then sync. Dismissible per browser session, gone as soon as a route exists.
- **Restore previews first** — it always runs the dry run, streams it, and then
  asks you to type `restore` before pushing hub mirrors out.
- Settings gained the full channel list, the free-space floor and the two
  hooks; Routes gained notify-on, forks and the two skip toggles.

### CI
- `gitsync ci` has a **packaging check**: `install.sh` and the Dockerfile must
  still ship `docs/`. A dropped `COPY docs ./docs` line makes every guide
  vanish from an install while the source tree still looks complete.

### Known limits (unchanged, now written down)
- Git LFS blobs and submodule working trees are not mirrored; only refs are.
- The TUI is 280 columns by design; the web UI is the responsive one.
- Windows: the engine runs, but there is no installer or scheduler.

## [2.1.4] - 2026-11-13

### Web sign-in is a real session, not the token in a cookie
- The browser used to store the **machine access token** in a cookie. Now the
  cookie carries a random opaque id (`secrets.token_urlsafe(32)`) and the
  server persists only its SHA-256, in `sessions.json` (mode 0600). Sessions
  expire after **12 idle hours** or **30 days** absolute; **Settings →
  Sessions** lists them (browser, address, last seen) and can sign one out or
  all out. Setting or clearing the password revokes every session and then
  mints a fresh one for the browser doing it, so you are not logged out of the
  tab you are typing in. `Authorization: Bearer <web.token>` is unchanged and
  is still the way to script the API.

### `gitsync update` installs a verified release
- It used to run whatever script the branch pointed at. It now installs a
  **pinned tag**, verifies the downloaded files against that tag's
  `SHA256SUMS`, writes the installer to a `mkstemp` file (0600, directory
  0700) and deletes it in a `finally`. A git checkout takes the gentler path
  (`git pull --ff-only` + `bash install.sh`). The target version is printed
  and confirmed unless `--yes`. `quickinstall.sh` gained `--tag` and
  `--sha256`, and refuses a tag with no published checksums.

### Two repos can no longer be merged into one mirror
- Sanitising turned `a b.git` and `a_b.git` into the same folder, and a
  non-ASCII name into an empty one. `_fs_safe()` is now Unicode-aware
  (`[^\w.\-]` → `_`) and `_fs_unique()` appends `sha1(name)[:6]` **only when
  sanitising changed the name**, so existing ASCII names keep their current
  hub and target paths (nothing to migrate). The same rule is used for the hub
  path, `LocalPlatform.repo_url`, `ensure_repo` and `delete_repo`, and a
  route-level guard skips a colliding pair, names both repos, and says how to
  exclude one instead of mixing two histories.

### Reverse proxies
- New `settings.trusted_proxies` (list of CIDRs, default empty). Only when the
  peer is inside that list is the right-most untrusted `X-Forwarded-For` hop
  used for the login throttle and the audit log, and `X-Forwarded-Proto`
  honoured for cookie security. With the list empty both headers are ignored,
  so a client cannot claim an address. Editable in **Settings → Network**;
  a bad CIDR is rejected with 400 instead of silently saved.

### Backup integrity you can check
- **`gitsync verify`** compares every branch and tag on the hub against every
  target (`git ls-remote`), read-only: it creates nothing and pushes nothing.
  `--route` narrows it, `--json` is for scripts, and the exit code is 1 when
  anything drifted. A target that quietly stopped accepting pushes was
  invisible before: the run records only say what was attempted.

### Moving a config between machines
- **`gitsync config export`** prints the configuration with every credential
  blanked (`token`, `password`, `api_key`, `*_token`, `*_secret`,
  `*_password`, `*_webhook`, `web_token`, `password_hash`), suitable for an
  issue or a dotfiles repo; `--out` writes it 0600. **`gitsync config import`**
  reads one back, keeps the credentials already on this machine, backs up the
  current file, lists platforms that still need a token, and refuses anything
  that is not a config before writing a byte.

### Prometheus `/metrics`
- A new endpoint in the format monitoring stacks already scrape: version,
  paused, syncing, stale, platforms, routes, live sessions, hub mirror count
  and bytes, and last-run/ok/failed/duration plus last-success timestamp.
  Auth is the same as every other endpoint (Bearer token or a session), and
  every value is cached or a small file read, so a 15-second scrape never
  shells out to git.

### Web UI
- **Light theme.** Auto / Dark / Light in the top bar and **Settings →
  Appearance**, persisted per browser in `localStorage` and applied before
  first paint by `theme.js`, so there is no flash. Every pair keeps 4.5:1
  contrast; only the palette and a few `--var`s differ, no layout.
- **Stale-sync banner** on the dashboard, with the reason and a **Sync now**
  button, and the top-bar chip reads `idle · sync overdue` instead of a
  reassuring `idle`.
- **Keyboard shortcuts** (`?`, plus `s` sync, `d` dry run, `p` pause, `t`
  theme, `/` filter, `Esc`), ignored while typing, with a help sheet.
- **A POST whose body the route ignores no longer corrupts the connection.**
  The body was left in the socket, so on keep-alive the browser's *next*
  request arrived as `{}GET /index.html` and got a 501 error page — clicking
  **Sign out everywhere** and then landing on the dashboard showed
  "Unsupported method" instead of the sign-in form. The body is now read
  exactly once per request, before dispatch, whatever the handler does. Found
  by driving the real UI in a browser; covered by a regression test that
  reuses one `HTTPConnection` for both requests.
- `prefers-reduced-motion` now covers every animation and transition, not
  three of them.
- Content-Security-Policy is `script-src 'self'`: there is no inline
  JavaScript in any page.

### Cleanups
- `subprocess.run(["rm","-rf", …])` replaced with `shutil.rmtree(onerror=…)`,
  which is portable and cannot be fooled by an option-looking path.
- The tests are warning-clean under `python3 -W error::ResourceWarning`, and
  **`gitsync ci` and all three CI workflows now run with that flag**: a leaked
  socket or file fails the build instead of scrolling past. Fixed: a leaked
  client socket on a refused connection, an unclosed job pipe in the web
  server, an unclosed test HTTP server, and a socket leaked by the hermetic
  network guard raising `RuntimeError` where `socket.create_connection` only
  catches `OSError`.
- A `SHA256SUMS` manifest of every shipped file is committed and checked by
  `gitsync ci`; `gitsync ci --update-sums` regenerates it. A missing file only
  fails inside a git checkout.
- Docs split out of a 1320-line README into `docs/` (CLI, routes and modes,
  web UI, TUI, Docker, configuration, platforms, notifications, security
  model, how it works, scheduling, troubleshooting, developing). Finished
  round plans moved to `docs/archive/`, the empty review stub deleted, and the
  README states plainly which platforms are supported (Linux and macOS yes,
  Windows no — WSL2 is Linux).
- Error copy now says what to do: a rejected Host header names
  `GITSYNC_ALLOWED_HOSTS`, and a folder collision names
  `gitsync routes edit NAME --exclude …`.
- CI runs the suite on Python **3.8, 3.10, 3.12 and 3.13** (GitHub), 3.8
  (GitLab) and 3.8 (Forgejo), so the "3.8+" promise is enforced rather than
  claimed.

### Still open
- The big modules are not split into packages (`tui.py`, `__main__.py`,
  `web.py`); it is a pure refactor with no user-visible behaviour and was left
  for a dedicated change.
- Email/SMTP notifications, Git LFS/submodule awareness, and an axe-core pass
  in CI are not implemented.


## [2.1.3] - 2026-11-12

### The TUI quit instead of hanging on `Q`
- Platform probing ran in a `ThreadPoolExecutor`, and that pool registers an `atexit` hook that **joins its workers**. A probe caught in `urllib` — GitHub answers 429 and `_http` honours `Retry-After` for up to three attempts — therefore kept the process alive after `Q`, so the TUI appeared to ignore the quit (observed: still running 8 s after the keypress). The probes now run on named daemon threads (`probe-<platform>`) that feed a `queue.Queue`, and exit no longer waits for them: quit is ~1.5 s again, and `TestTUISmoke` passes.
- A regression test asserts the refresh uses daemon `probe-*` threads and no `ThreadPoolExecutor*` thread exists while it runs.

## [2.1.2] - 2026-11-12

### A skipped run no longer looks like a failed one
- A scheduled tick where **no route was due** records `skipped: 1, repos: 0`, and the dashboard summarised that as “**0 OK**, 0 failed of 0, in ?s” — a green run that appeared to have done nothing. `_public_record` dropped the field, so the UI could not tell. It is published now, the LAST RUN card says **skipped — the timer ran, no route was due yet**, and the history table shows `skipped` with `Status: SKIPPED (no route was due)` in the report (instead of `SUCCESS` with 0 repos).
- A real `0.0s` duration rendered as `?` in both views; only a missing value is `?` now.

## [2.1.1] - 2026-11-12

### Tests no longer write runs into the real data dir
- `LOG_FILE` and `RECORDS_FILE` were module constants computed once at import, so any caller that redirected `C.DATA_DIR` — the tests, or an embedded user — still appended to the **real** `gitsync.log` and `records.json`. Running the unit tests on the live box therefore recorded fake runs (route `r`, `cannot list`) and the dashboard's LAST RUN card showed a failure that never happened. Both paths are now resolved at call time via `config.log_file()` / `config.records_file()` (with `_route_state_path()` already following `DATA_DIR`), and `tests/test_logic.py` redirects `DATA_DIR`/`MIRROR_DIR` for the whole module in `setUpModule`, so no test can touch the operator's log, records or hub mirrors even if it forgets to.
- A regression test asserts the paths follow `DATA_DIR`; the previous 2.1.0 release notes stand.

## [2.1.0] - 2026-11-12

### Web UI audit fixes (36 page × viewport combinations, real browser)
- **`compare --json` printed an array with 2+ routes**, so the Repos page parsed the last line as one matrix, found no `repos` key and showed “compare produced no data”. It now prints **one JSON object per route, one per line (NDJSON)** — the shape no longer depends on how many routes exist. The page collects the matrices from the stream and the server caches them **per route**, so a single-route compare no longer discards the other routes and the picker can switch between them without a re-run.
- **Repos page gained a Route picker** when the config has more than one route (one-way + mesh); switching re-renders that route's matrix.
- **A browser mistyping a URL got `{"error": "not found"}`.** Static 404s now return a styled page (status 404, “Back to the dashboard”) when the client asks for `text/html`; API clients still get the JSON error. A `%` in the stylesheet had made the first version answer 500 — the template now substitutes the path with `str.replace`.
- **`errorBox("message")` rendered “request failed”** because the helper only understood error objects; it now passes strings through.
- **Touch targets**: `.min` (card minimise), `.linkbtn` (dashboard “repos ▾”) and `.check` rows are now at least 32 px tall/wide on phones, so every button, link button and checkbox row clears the 32 px tap minimum at 390 px width.
- **Dashboard said “not mirrored” for every repo on a local-folder platform** — a local path has no hub mirror by design, so it now says “local folder”. `/api/repos` returns the platform `type` for it.
- **`HEAD` requests returned 501** (the server only implemented GET/POST/PUT/DELETE), which reads as “broken” to uptime checks and proxies; `HEAD` now answers with GET's headers and no body. Static responses also sent `Cache-Control` twice (`no-store` from `_send`, `no-cache` from the caller) — one header now, the caller's value wins.

### Opt-in repository deletion (option C)
- **Per-target opt-in**: a route gains `"prune_repos": ["gitlab"]` — set on the Routes page (“Delete extra repos”, one checkbox per target) or in `config.json`. Only names that are actually targets of that route are accepted; a string is accepted as well as a list.
- **Four locks, all of which must be open**: the route names the target, the caller asks for it (`gitsync sync --prune-repos`, `gitsync prune --yes`, or the WebUI action), the route is in **full** mode, and the run is **not** scheduled — repo deletion is never something the timer decides.
- **`gitsync prune`** (new command): dry-run by default, lists `target/repo` per extra repository, deletes only with `--yes`. `sync --prune-repos` does the same inside a normal sync and prints `repo deletion: N deleted, N failed`.
- **WebUI**: the Repos matrix gains a **“Delete them…”** button when the route allows it and extras exist; it shows the exact list, then a second modal that requires **typing the route name** (a wrong entry deletes nothing). Deleting streams live output into its own card and re-runs the comparison afterwards. With no opt-in the button is replaced by a hint pointing at the Routes page.
- **Platforms** gained `delete_repo()`: GitHub/GitLab/Forgejo/Gitea use their DELETE API (GitLab by project path), local folders `rmtree` the bare repo. Deleting something that is already gone is not an error.
- **Refuses to delete when the source lists nothing** — a failed listing or an empty account must never be read as “delete everything”.
- Tests: not-opted-in, unknown target filtered, dry-run plans and deletes nothing, `--yes` deletes only the extra repo, safe mode refuses, empty source refuses, local delete is idempotent.

### WebUI gaps closed
- **Stop button** in the top bar while a sync runs (`POST /api/sync/cancel`) — the browser had no equivalent of the TUI's `X`.
- **Run while paused**: pausing used to be a one-way door from the browser; Sync/Dry-run now ask “Sync is paused — run anyway?” and pass `--force`.
- **`fix --dry-run`** is reachable from the Tools page (checkbox), so drift can be previewed without pushing.
- The shell polls `/api/status` every 15s (only while the tab is visible) so a run started by the timer or another browser still shows Stop.

### Docs
- README: the container's TUI command is `python3 -m gitsync tui` (`bin/` is not on `PATH`), and Docker is documented as having **no scheduler**, with a sidecar example.

### The matrix loads by default
- **Repos page auto-runs the comparison** on open: `GET /api/compare` returns the last result (rendered immediately, ~2s on a revisit) and a stale or missing one refreshes in the background (~16s for 40 repos × 4 sites). "Compare all sites" / "Re-run" still forces it.
- The server caches the last compare matrix for 5 minutes and **drops it when any sync/fix/restore/mirror job finishes**, because the answer just changed. A failed compare is never cached.

### Compare must not report a failed probe as a missing repo
- **`_head_probe()` returns `(sha, err)`** instead of a bare sha. A remote `ls-remote` that fails — rate limit, timeout, DNS — returns nothing, and the first version of the matrix rendered that as `✗ missing`, which reported two healthy repos as absent. A failed probe is now `⚠ not checked` with the reason in the tooltip, counted separately as "N could not be checked", and excluded from the problem count.
- Each probe retries once with a short backoff before it is declared unknown.
- Tests: same/different/missing/extra with real bare repos, plus a fake unreachable target proving `problems == 0, unknown == 1` rather than a false missing.

### Repo × site matrix + dashboard expander fix- **Repos page: "Compare all sites"** builds a repo × platform table from `gitsync compare --json`: each row is a repo with its source commit and, per target, `✓` same commit, `⇄` different commit, or `✗` not on that site. Chips summarise `N repos · N in sync · N off` plus `+N extra` per target, and an "extra" list names the repos a target has that the source does not. Runs as a job (progress streams, non-mutating), re-runnable and filterable.
- **`compare --json`** prints one JSON object (`repos`, `extra`, `problems`) as its final line, with progress lines before it; HEADs resolve in a thread pool (40 repos × 4 sites ≈ 15s).
- **Dashboard platform expander could not be collapsed** — `.repo-list{display:flex}` overrode the `hidden` attribute, so the list stayed open. Fixed with `.repo-list[hidden]{display:none}`.
- **Answer to "why doesn't full mode match github?"**: `full` prunes *refs* inside a repo; it never deletes a whole repository from a target (gitsync creates what is missing and pushes, but deleting a repo is not something it will do). The matrix's `extra` list is exactly that gap — e.g. 40 source repos, 18 extra on gitlab, 17 on forgejo, 13 on backup.

### Web UI polish (post-2.0.3)
- **Favicon**: every page ships an inline SVG icon, so the browser stops requesting a missing `/favicon.ico` and logging a 404 on every load.
- **Version on the dashboard**: `/api/settings` now reports `version`, and the Current Settings card shows it instead of "—".
- **Card labels align**: the label row is a flex line, so "Change →" / "Manage routes →" links sit right before the minimise button and wrap tidily on phones.
- **Quick reference rows**: command and description are separate flex items, so a long description drops to its own line instead of breaking mid-command on narrow screens.

## [2.0.3] - 2026-11-11

Correctness fixes across the sync engine, the web API and the TUI: dry runs are reported as dry runs, the destructive-mode default is consistent, cron installs show a next run, and several TUI panels that read the whole hub per frame no longer do.

### Sync engine
- **One mode default**: added `config.route_mode()`; the engine used to fall back to `full` (force-push + prune) while the config template and `restore` used `safe`, so a config without `settings["mode"]` was treated as a mirror. `run_sync`, `restore`, `sync`/`fix`/`compare` CLI paths and the TUI now all resolve through it.
- **Dry runs count what would change**: `run_sync(dry_run=True)` now reports `would_change` (and the history record keeps `dry_run`), instead of an `ok` count that read like a completed sync. `notify_run` no longer sends "sync complete" for a preview.
- **`gitsync fix --dry-run`**: the flag existed in the docs but not in argparse, so `fix --dry-run` exited with an error. It now reports drift without pushing.

### Scheduler
- **Next run under cron**: added `cron_next()` for the minute/hour/list/step expressions gitsync installs; `next_run()` falls back to it when no systemd timer exists. Cron installs no longer show "next run —" in the TUI, the web dashboard or `gitsync schedule status`.

### Web API
- **Selection-file write is confined**: `platform` is validated as a platform name (it becomes part of the file name), the route that will own the file is found *before* anything is written, and the target is realpath-checked against the config dir.
- **Probe cache is invalidated**: adding, editing, deleting or toggling a platform (and settings/scheduler writes) now drop the cached `/api/status` and health probes instead of serving the previous answer for 15s.
- **`/api/settings` returns `scheduler` and `next_run`**; scheduler "off" persists so the dashboard stops offering to install the old schedule.
- **`/api/repos` mirrors** are detected with `sync.mirror_path` (the hub moved to `mirrors/<type>/…`) and each repo now carries its `id`.
- **`/api/sync` rejects an unusable tool argv with 400** instead of a 500, and route `workers` must be a number.

### TUI
- **Per-frame disk work is cached**: the Routes tab re-read config, route state and records every second (the dashboard redraws every second for the clock) — now a 3s TTL cache invalidated on any config change, with a fresh 5s read for the effective mode.
- **Dry runs read as dry runs** in the dashboard log title, the History tab and the per-route "last run" digest ("no sync yet / last was a dry run — N would change").
- **Tab bar is windowed around the active tab** with `‹ ›` hints, and a click maps to the bar that was actually drawn instead of the centred full strip.
- **The footer keeps `[?]Help [Q]uit`**: it was centred then clipped at both ends, which hid exactly those two keys at 120 columns.
- **The Log tab has a panel border and an empty state** — it used to draw straight onto the screen and looked blank with no log.
- **Mouse wheel scrolls** the active list (platforms, stars, log tail) instead of adjusting a scroll offset nothing read; Esc snaps the log back to "follow".
- **Full log viewer**: `/` opens the filter the footer has always advertised, `End` jumps to the last *page*, and a filter that shrinks the list can no longer leave the view blank.
- **Device login restores the input timeout**: `nodelay(False)` used to make the main loop block forever, freezing the clock after a cancelled GitHub browser login.
- **Stars**: `R` re-reads on the Stars tab, a failed read is remembered (with a 60s backoff) instead of retrying on every frame, and the copy streams its lines into the log panel.
- **On the Stars tab `S` means Source**, matching the footer, instead of starting a global sync behind the modal.
- **A terminal that disappears is not a crash**: curses teardown failures (`nocbreak`/`endwin`) are no longer written into the log as a TUI crash traceback.

## [2.0.2] - 2026-11-11

Credential helper reliability, network fault tolerance in token telemetry, TUI window resize resilience, and UI accessibility polish.

### Credential Helper & Container Hermeticity (R1)
- **Executable Mode in Git Index**: Explicitly marked `gitsync/askpass.py` and `gitsync/glab_askpass.py` executable (`100755`) in the repository index to prevent permission denied errors on source clones and unzips outside `install.sh`.
- **Runtime Helper Fallback**: `sync.askpass_env()` and `platforms.GitLabPlatform.git_env()` now dynamically ensure executable permissions (`os.chmod`) and automatically fall back to an isolated generated POSIX wrapper script (`0700` in private temp dir with atexit cleanup) if the underlying filesystem is read-only.
- **Docker Layer Hardening**: Ensured execute bits are preserved on askpass helpers inside container builds.

### Token Telemetry & Health Accuracy (R2, R3)
- **Network Resilience**: `tokencheck.check()` distinguishes host unreachability (`error == "unreachable"`) from credential rejection, reporting `level="unknown"` with `"could not reach host — not verified"` instead of raising critical alert banners. Aligned `GitLabPlatform`, `ForgejoPlatform`, and `BitbucketPlatform` `token_info()` probes.
- **Local & Non-Expiring Credentials**: Assigned `level="n/a"` to local folders and CLI auth (excluding them from verification alerts), and `level="ok-no-expiry"` to verified tokens without expiration dates so healthy tokens are not counted as unverified.

### TUI Window Resize & Navigation Help (R4, R5)
- **Dynamic Tab Switch Help**: Replaced static help overlay text with dynamically computed tab list (`1 - 7 Switch tabs (...)`) sourced directly from `TABS`, preventing tab drift.
- **Interactive Window Resize Handling**: Integrated `KEY_RESIZE` / `curses.update_lines_cols()` handling across all 15 modal and full-screen loops, ensuring clean redraws upon terminal geometry changes (e.g., 120x30 to 80x24 to 40x12).

### UI Polish & Route Scoping
- **Design System Token Harmony**: Enforced unified semantic tokens across WebUI CSS and component scripts, aligning all radii (4px/9px/12px/14px/99px), type ramp steps (12px caption/label), and modal backdrop elevation to zero-drift specification.
- **Accessible Mobile Top Bar**: Mobile action buttons feature clear `aria-label` and `title` tooltips, distinct play icon for sync triggers, and responsive topbar layout.
- **Web Scheduler Install Action**: Converted raw anchor link in dashboard notice to an accessible action `<button>` wired to the scheduler install endpoint.
- **Scoped Retry Failed**: `--retry-failed` CLI option supports route isolation when combined with `--route <name>`.
- **Documentation Organization**: Relocated review and plan files to `docs/FIX-PLAN.md` with updated references.

## [2.0.1] - 2026-11-11

Security hardening, secret protection, GitHub browser login (Device Flow), live rate limits, global sync pause/resume, and UI clarity improvements.

### GitHub Device Authorization & Rate-Limit Tracking
- **Browser Login (OAuth Device Flow RFC 8628)**: Added interactive GitHub Device Flow authentication in TUI (`L` in accounts, wizard option), WebUI ("Sign in with GitHub" modal with live polling), and CLI without requiring PAT copy-pasting or open inbound ports. Standard library only (`urllib.request`).
- **Live Rate-Limit Telemetry**: Automated capture of GitHub API `x-ratelimit-*` headers across all requests; surfaced in TUI account probes (`[rate: rem/limit (reset_min)]`) and WebUI platform cards and tables.

### Global Sync Pause & Resume
- **Master Pause Switch**: Added `gitsync pause` and `gitsync resume` CLI commands, TUI `P` toggle with persistent `[PAUSED]` indicator in title and status lines, WebUI topbar Pause/Resume toggle button, and `/api/pause` endpoint.
- **Sync Guard**: `run_sync()` respects global pause setting, exiting cleanly with `skipped="paused"`, with `--force` override option.

### Repository Management & Route Filter Additions
- **Mirror Hub Status**: Repo browser in both TUI (`E`) and WebUI (`/repos`) displays real-time `mirrored` status vs unmirrored.
- **TUI Repo Browser Shortcuts**: Added `P` shortcut to quickly switch source accounts without backing out, and `+` shortcut to add selected repos directly to existing route filters.


### Security & Secret Handling
- **Scrubbed stored credentials in mirrors (S2)**: Hub mirror configs rewritten to store clean, token-less URLs in `remote.origin.url`; credentials supplied per command via `GIT_ASKPASS`.
- **Zero tokens in process arguments (S3)**: Git clone and push invocations pass clean URLs on argv; credentials delivered privately through environment variables and `gitsync/askpass.py`.
- **Full error redaction (S1)**: `sync_repo` clone-failed error path now passes through `_redact()` so remote credential echoes never leak into logs or records.

### Core & Platform Robustness
- **HTTP error handling (B1)**: `_http()` honors `want_headers` on all failure and retry branches; `GitHubPlatform.token_info()` safely classifies unreachable endpoints without unpacking crashes.
- **Unverified token telemetry (W2.1)**: `tokencheck.summary()` reports unverified/unknown tokens as unverified rather than asserting all tokens healthy.

### Web UI & Mobile Responsiveness
- **Zero mobile horizontal overflow (W1)**: Resolved 375px mobile viewport horizontal clipping; top bar buttons collapse gracefully to icon-only controls on narrow screens with accessible labels; accessible mobile sign-out button added.
- **Dashboard clarity & error handling (W2)**: Replaced truncated platform error strings with clear plain-language diagnostic messages; accurate scheduler notice displayed when route schedule is active but no timer is installed; silenced non-security 401 audit logging on unauthenticated session probes.
- **Visual polish & workflow features**: Route cards now show mode (`safe` / `full` warning badge) with proper spacing and streamlined action menus; form checkboxes styled with system theme; dirty state indicator added to settings; added "Retry failed" button and per-run execution report viewer modal linked from History.

### TUI Resilience & Enhancements
- **Crash diagnostics & logging (5.1)**: Full exception tracebacks written to `gitsync.log` with log file path surfaced to the user.
- **Dynamic modal resizing & deduplication (5.2)**: All modal loops dynamically re-query terminal dimensions (`getmaxyx()`), preventing layout clipping on terminal resize; merged duplicate confirm dialog runners into a unified `_confirm_modal`.
- **Unicode search & input (5.3)**: Search and prompt text inputs support full Unicode codepoints and multi-byte wide characters via `get_wch()`.
- **Mouse support & text selection (5.4)**: Restricted mouse mask to left clicks and scroll wheel events, preventing terminal text selection hijacking; added wheel scrolling across views.
- **NO_COLOR support (5.5)**: Honored the standard `NO_COLOR` environment variable with non-colored pairs while preserving explicit text badges (`[OK]`, `[FAIL]`, `[WARN]`).
- **Global Help (5.6)**: Added searchable global keyboard shortcuts and usage guide screen bound to `?`, with persistent footer hints.
- **Empty state guidance (5.7)**: Replaced blank panels on unconfigured installs with clear guidance to add platforms or run the setup wizard.
- **Run progress & cancellation (5.8)**: Added live per-repo breakdown (ok, failed, skipped) and safe sync cancellation via `X`.
- **Full mode safety confirmation (5.9)**: Required explicit route name or `yes` confirmation before executing any route in destructive `full` mode.
- **Zero-subprocess draw guard (5.10)**: Offloaded background scheduler status checks so terminal drawing makes no synchronous subprocess calls.

### Hermetic Testing & CI
- **Hermetic test suite (T1, T2)**: Global test environment enforces offline hermeticity with local loopback socket filtering; `TestRestore` carries explicit committer identity and asserts commit setup status.
- **Playwright suite cross-platform paths (T3, T4)**: Removed hardcoded screenshot paths; added automated mobile responsiveness assertions across all 9 pages; added optional Playwright jobs across GitHub Actions, Forgejo, and GitLab CI.
- **TUI smoke & performance tests (T5, 5.10)**: Added TUI smoke test harness and draw performance verification ensuring zero subprocess calls during UI rendering. All 163 logic tests pass.

## [2.0.0] - 2026-11-10

Major 2.0 milestone release — Web UI, E2E testing, design system, and cross-platform hardening.

### Milestone Highlights
- **Impeccable Design System & Craft Floor**: Eliminated all AI design antipatterns (zero-offset chromatic glow halos, side-tab borders); added themed browser surfaces (`::selection`, custom dark scrollbars, accent caret coloring); generated canonical `DESIGN.md` tokens and `PRODUCT.md` product record.
- **End-to-End Automated Testing Suite**: Added dedicated Playwright headless browser E2E test suite (`tests/test_webapp_playwright.py`) covering authentication, all 9 navigation surfaces, keyboard-accessible in-app modal confirmations (`G.modalConfirm`), and responsive mobile viewports (375×667). 157 total automated tests passing.
- **Cross-Platform Hardening**: Fixed Windows static file path resolution in `web.py` (`.lstrip("/\\")`); silenced client keep-alive disconnect socket errors (`ConnectionAbortedError`); ensured strict lock file descriptor cleanup across CLI and background jobs.
- **Web Interface Guidelines Compliance**: Full compliance with dark-mode color-scheme metadata, tabular numeric typography (`font-variant-numeric: tabular-nums`), balanced text wrapping (`text-wrap: balance`), standard ellipsis placeholders (`…`), semantic `<button>` action controls, and touch optimization (`touch-action: manipulation`).

## [1.9.9] - 2026-11-10

Cross-platform static path resolution fix and end-to-end Playwright test suite.

### Fixed — Windows static files & socket handling
- **Windows static asset path resolution**: Fixed a bug where `os.path.normpath(path).lstrip("/")` retained leading backslashes (`\index.html`) on Windows, causing `os.path.join(root, ...)` to evaluate to `D:\index.html` (the drive root) and fail directory containment with 403 Forbidden. Now strips both forward and backslashes (`.lstrip("/\\")`).
- **Suppressed client disconnect socket noise**: Added `ConnectionAbortedError: [WinError 10053]` handling to `_send` and `_Server.handle_error` to cleanly ignore standard keep-alive teardowns and client aborts without printing tracebacks.

### Added — E2E Testing
- **Playwright E2E browser test suite**: Added `tests/test_webapp_playwright.py` exercising the full Web UI in headless Chromium across authentication, all 9 navigation pages, in-app modal confirmation dialogs, mobile responsive viewports (375×667), and session logout.
- **Cross-platform static regression guard**: Added `test_static_files_serve_200_cross_platform` to `tests/test_logic.py`.

## [1.9.8] - 2026-11-10

Web Interface Guidelines compliance pass across the entire web UI.

### Changed — Web UI guidelines & design polish
- **Accessible modal confirm dialogs**: Replaced native browser `window.confirm()` popups across Platform, Route, Tools (gc & restore), and Settings views with a non-blocking, keyboard-accessible in-app modal (`G.modalConfirm`) featuring backdrop blur, focus trapping, Escape key dismissal, and trigger focus restoration.
- **Tabular numeric typography**: Added `font-variant-numeric: tabular-nums` to `.mono`, `table`, `.status`, `.badge`, `.big`, `.chip`, and `.kv` for rock-solid visual column stability across metrics, timers, and byte counts.
- **Balanced headline wrapping**: Added `text-wrap: balance` to page headers, modal titles, and route cards to prevent orphaned words on narrow viewports.
- **Form UX & semantics**: Added proper `name` attributes, `spellcheck="false"`, `inputmode="numeric"`, `inputmode="url"`, and standardized ellipsis placeholders (`…`) across all input fields and textareas.
- **Action buttons over links**: Replaced action anchor tags (`#use-token`, `#logout`) with semantic `<button type="button">` elements.
- **Dark mode metadata**: Added `<meta name="color-scheme" content="dark">`, `<meta name="theme-color" content="#0d1117">`, and `style="color-scheme: dark"` across all 9 HTML shells.
- **Touch & mobile interaction**: Added `touch-action: manipulation` and disabled `-webkit-tap-highlight-color` to prevent tap delays and unstyled tap flashes on mobile viewports.
- **Reduced motion compliance**: Extended `prefers-reduced-motion` media queries to eliminate infinite spinner animations and modal transitions when requested by the OS.
- **Native formatting**: Implemented `Intl.DateTimeFormat` and `Intl.RelativeTimeFormat` for standardized localized timestamps and relative durations.

## [1.9.7] - 2026-11-10

Comprehensive 10/10 quality and hardening pass across all sectors.

### Fixed — correctness & platforms
- **Platform token URLs are percent-encoded**: `GitHubPlatform` and `GitLabPlatform` now properly quote tokens containing reserved characters (`@`, `:`, `/`) via `urllib.parse.quote()`, preventing malformed git push URLs.
- **GitHub HTTP URLs handled cleanly**: Local or self-hosted GitHub Enterprise instances using `http://` URLs are cleanly parsed without mangled hosts.
- **GitLab `glab` CLI option in wizard**: The setup wizard now allows selecting `glab` CLI authentication for GitLab instead of forcing manual personal access token entry.
- **Fallback in `ask_secret`**: When `termios` is unavailable, `ask_secret` falls back cleanly to `getpass.getpass()`, preventing crashes and infinite retry loops.

### Fixed — install & scheduling
- **Webhook service installation for unprivileged users**: `install_webhooks()` and `uninstall_webhooks()` now default to unprivileged systemd user units (`~/.config/systemd/user/`) and support `--system`, matching `install_systemd_web()` and eliminating non-root `PermissionError` crashes.
- **Removed hardcoded root `%h` in system units**: Webhook service template no longer sets `Environment=HOME=%h` on system units.
- **`webhooks_active()` checks both scopes**: Correctly probes user-level systemd units as well as system-level services.

### Fixed — TUI & anti-slop architecture
- **Unified progress parsing**: Eliminated duplicate `_REPO_RE` regex in `gitsync/tui.py`; TUI now imports and reuses `sync.parse_progress_line()`.
- **Deduplicated `_app_dir()`**: Replaced redundant local implementations across `tui.py`, `web.py`, and `webhooks.py` with `config.APP_DIR`.
- **Refined TUI log coloring**: Log level detection uses word-boundary matching instead of naive substring containment, preventing false positive colorings on repository or branch names.
- **Curses & POSIX graceful fallbacks**: Safe fallbacks allow module imports, testing, and informative messaging on environments where `curses` or `fcntl` are not installed.

### Fixed — Web UI LAN access
- **DNS rebinding guard supports LAN & mDNS**: When bound to `0.0.0.0`, `web.py` host validation allows `.local`, `.lan`, `.home.arpa`, and single-label local hostnames.

## [1.9.6] - 2026-11-10

Web UI review pass (a fleet of correctness, security, architecture,
code-quality, simplicity, UX/a11y, telemetry and testing reviewers) plus a
TUI resource fix. Backwards-compatible; no interactive behaviour change.

### Fixed — TUI resource use
- An **orphaned TUI busy-spun at ~100% CPU**. The event loop paced itself on
  `getch()`'s 1-second timeout, but when the terminal closes, `getch()` returns
  instantly at EOF, so the `while True` loop never slept. The TUI now detects a
  dead terminal (`getch()` returning empty in <50 ms, 20× in a row — a live
  idle terminal blocks the full ~1 s, so it never false-triggers) and exits
  cleanly instead of burning a core. Interactive use is unchanged.

### Fixed — web UI correctness (dead/unsafe features)
- **Route pause/resume returned 500** — the handlers called a non-existent
  `self._pause_resolve`; now wired correctly.
- **"Doctor — auto-repair" button was dead** — the Tools page sent
  `kind:"doctorfix"`, which the backend rejected; the id is now an accepted
  alias for `doctor --fix`, with a contract test pinning every card id.
- **Repos target dropdown was ignored** — selecting a site and hitting Sync
  pushed to *every* target; the chosen target is now honoured.
- **Platforms subtitle rendered literal `<a>` markup** — the scopes link is a
  real button; the stale "0 sites" subtitle now refreshes after load.
- `save-config` selection-file accepted an arbitrary write path (could clobber
  `config.json`/`web.token`) — now confined to the config dir; returns 400 when
  no route matches instead of a false success.
- `scheduler/install` accepted an unknown `schedule` (corrupted the setting,
  installed the wrong timer, then 500'd) — now validated.
- SSE stream could wedge every mutating job (a slow reader held the job lock
  across a blocking socket write) — the lock is now released around writes and
  the socket has a timeout; a finished run closes its EventSource (no more
  reconnect loop), and a lost stream stops retrying.

### Security
- Config read-modify-write is now serialized (process lock + `flock`) so
  concurrent web writes (or web vs TUI) don't lose updates.
- `save_config` writes its temp file `0600` before replace (tokens were briefly
  world-readable in the write window).
- Platform `url` must be http(s) with a bare host (no token relay / SSRF);
  local-folder paths are validated (no writing bare repos into `/etc` etc.).
- The first-run access token is no longer printed to the journal/pipe — read
  `web.token` (0600). `/api/auth` no longer leaks the username unauthenticated,
  and the DNS-rebinding Host guard now covers the public login/auth routes.
- Login throttle is keyed per client+account and also covers the token branch;
  `compare_digest` runs on bytes (a non-ASCII token no longer drops the
  connection); job errors are redacted and job output is bounded; a socket
  timeout reaps half-open connections; `nosniff`/`X-Frame-Options` added.
- Security-relevant web events (auth failures, guard rejections, 5xx, config
  and security mutations, job start/finish) are audit-logged (redacted) to
  `gitsync.log`.

### Architecture / quality
- The 39 HTTP handlers moved out of the 900-line `make_handler` closure to
  module level (testable); the config transaction is one `config.update()`
  helper. Shared progress parsing + `engine_busy()` live in `sync.py`; the
  redactor is a lazy singleton (no import-time read of the live config) and
  calls the now-public `sync.redact`. `web_active`/uninstall understand
  `--system`; the webhook-install bind matches the CLI; `DISCORD_PREFIXES`
  moved to `notify.py`; dead code and the Google-Fonts CDN link removed.

### UX / accessibility
- Every form control has an accessible name (labels emit `for`); toasts, status
  and progress bars are ARIA live regions; skeletons announce busy; loaders
  show their message; error toasts are never empty; buttons disable while busy.
- `<nav>` landmark + skip link; decorative icons `aria-hidden`; login is a
  `<form>` with focus management; `prefers-reduced-motion` honoured.
- Mobile: tables scroll instead of the page, 44px touch targets, status stays
  visible, sign-out moved into the top bar. Theme control labelled "TUI theme".
- Settings has one authoritative schedule control; dashboard surfaces
  per-token expiry; log viewer only auto-scrolls when already pinned.

### Tests
- 142 unit tests (was 124): a new HTTP-layer suite (auth, cookie login, CSRF,
  Host guard, traversal, 413, the pause endpoint, the doctorfix alias, setting
  validation), the tools-page contract test, locked-case `engine_busy`, token
  reuse + `0600`, `_public_settings` redaction, `_apply_setting` rejection, and
  progress-line parsing.

## [1.9.5] - 2026-11-10

### Changed — two clear run modes, and web UI fixes

- **Two ways to run gitsync**, now the documented default. The **native** install
  gives you the TUI plus a **localhost** web UI — `gitsync web` binds `127.0.0.1`
  by default (private to the machine). The **always-on service**
  (`gitsync web --install`) and **Docker** are the LAN paths and bind `0.0.0.0`.
  `--bind` still overrides either and is remembered. A "Two ways to run gitsync"
  table sits at the top of the README.

### Fixed (web UI)

- **SSE reconnect loop**: a finished run now closes its EventSource, so the
  browser stops reconnecting and re-streaming a done job forever.
- **One sync path**: the top-bar Sync/Dry-run, the Routes per-route Run, and the
  Repos selection all go through the same coordinator, so the top bar's live
  progress reflects every run, not just the global one.

CLI/TUI otherwise unchanged; 126 unit tests.

## [1.9.4] - 2026-11-10

### Added — always-on web dashboard

`gitsync web --install` installs and starts a **systemd user service** so the
dashboard is up on boot and stays up (same pattern as the sync timer / webhook
receiver). Binds `0.0.0.0:7765` by default; authentication is still required on
every request.

```bash
gitsync web --install            # always-on service, starts on boot
loginctl enable-linger "$USER"   # keep running while logged out
gitsync web --status             # active / not running
gitsync web --uninstall          # remove it
journalctl --user -u gitsync-web -f
```

`--system` installs a root system service instead. In Docker there's no systemd,
but the container itself is the always-on process (`restart: unless-stopped`) —
so the dashboard can be run **Docker-only**, configured entirely from the
browser (Platforms + Routes), with no native install. CLI/TUI otherwise
unchanged; 126 unit tests.

## [1.9.3] - 2026-11-10

### Changed

- The one-click installer's final message now lists `gitsync web`, so a fresh
  install points you at the browser dashboard (which ships in the package and
  binds `0.0.0.0` by default — see 1.9.2).

## [1.9.2] - 2026-11-10

### Changed — web UI is LAN-reachable out of the box

`gitsync web` now binds `0.0.0.0` by default, so the dashboard is reachable
from your phone/laptop the moment you start it (a browser dashboard is meant
to be opened from another device). **Authentication is still always required
on every request** — this is not an open port. On start it prints the exact
URLs to open (e.g. `http://192.168.0.222:7765`).

- The chosen `--bind` / `--port` is **remembered** in `settings.web`, so
  `gitsync web --bind 127.0.0.1 --port 7782` sticks — bare `gitsync web` reuses
  it. Nothing is written unless you pass a flag explicitly.
- Restrict to this machine any time with `gitsync web --bind 127.0.0.1`.
- Docker already binds `0.0.0.0` internally; publish the port as before.

CLI/TUI otherwise unchanged. 126 unit tests (adds bind/port resolution).

## [1.9.1] - 2026-11-10

### Changed — Web UI design polish

The web dashboard now reads as a real app, not a prototype.

- **App shell**: a sticky, blurred **top bar** (brand + live status pill + global
  **Sync now / Dry run** with an inline progress bar) and an **icon sidebar**
  (inline SVG nav, active-item accent indicator, version + sign-out footer).
  The top-bar sync drives a live progress readout everywhere; the Dashboard
  reflects the same run in its "Syncing now" card and log.
- **Refined components**: gradient primary buttons, elevated cards (12px,
  layered shadow), hover-highlighted tables, focused form controls with
  chevron selects, refined badges/chips/dots, and top-right toasts with icons.
- **Skeleton loaders** replace spinners on first paint; nicer empty/error
  states. Mobile layout tightened (sidebar → tab strip, top bar compresses).

No API or engine changes; the CLI and TUI are untouched. Still 124 unit tests.

## [1.9.0] - 2026-11-10

### Added — Web UI (`gitsync web`) and Docker

Everything the TUI does, now from a browser — plus live streaming and a
container image. Zero new dependencies: Python standard library only on the
server, plain HTML/CSS/vanilla JS on the front end, no build step.

- **`gitsync web [--port 7765] [--bind 127.0.0.1]`** opens a dark,
  terminal-flavoured dashboard (matching `docs/design/`). Tabs: Dashboard,
  Platforms, Routes, Repos, Stars, Log, History, Tools, Settings.
- **Every TUI feature has a web equivalent**: accounts (add/edit/remove/test/
  enable-disable), routes (add/edit/remove/pause/resume a route *or* one
  target, per-route workers/mode/conflict/schedule, filters), repo browser
  with selective sync + save-to-file, star copy, full log viewer, run history,
  options, notifications, webhook-receiver control, scheduler install, and the
  tools (doctor, compare, fix, tokens, disk, gc, restore, mirror).
- **Live sync over Server-Sent Events**: the same `python3 -m gitsync sync`
  subprocess the timer runs, streamed to the browser with a parsed
  `[done/total]` progress bar — nothing reimplemented, nothing can drift.
- **Security first** (the config holds platform tokens):
  - binds `127.0.0.1` by default; any other bind needs an explicit `--bind`
    and always requires auth
  - a random access token (`web.token`, 0600) guards every `/api` call via
    `Authorization: Bearer` or an `HttpOnly, SameSite=Strict` cookie
    (`hmac.compare_digest`)
  - a token is **never** returned in any response, log line or page — only
    state (`set`/`missing`/`gh`/`glab`); token fields are write-only in forms;
    a redactor strips any known token from every body and SSE line, on top of
    the engine's own `_redact()`
  - CSRF guard (custom header for cookie sessions) + DNS-rebinding guard
    (Host/Origin allowlist, private/loopback IPs allowed for LAN access)
  - **optional username + password sign-in** (`gitsync web --set-password USER`
    or the web Settings): a PBKDF2 hash at mode 0600, never the plaintext, with a
    brute-force throttle. Web/Docker only; the TUI keeps no login. The access
    token still works for API access
  - all subprocesses are argv lists (never a shell); names/paths validated;
    static files and local paths confined (no traversal)
- **One sync at a time**: respects the engine's `sync.lock` and reports
    "already running" (409) cleanly.
- **Docker**: `Dockerfile` + `docker-compose.yml`. Runs the same `gitsync web`
    on `0.0.0.0:7765`; config + mirror hub live on volumes; token auto-generated
    on first run (or set `GITSYNC_WEB_TOKEN`); unprivileged user; `/healthz`
    healthcheck. The base image bundles git, so the build needs no apt network.
- The CLI and TUI behave exactly as before (the only engine change is the
  additive `web` subcommand). 124 unit tests (was 107), including auth,
  input validation, token redaction, password hashing, atomic config write and
  the sync lock.

## [1.8.1] - 2026-11-10

### Performance

Measured before and after on the real setup (4 platforms, 53 mirrors):

- **Warm TUI start: 4.4s -> 0.21s.** The platform probe (2.7s, mostly the
  `gh` CLI at ~0.7s a call) ran on every start and the dashboard showed
  "loading..." for all of it. The last result is now cached on disk for 60s
  (`~/.local/share/gitsync/probe_cache.json`, 0600): a repeat launch paints
  real counts immediately and the background refresh corrects them. `R`
  forces a refresh, and the "counts: Ns old" line reports the data's real
  age, not the launch time.
- **Cold TUI start: 4.4s -> 3.3s.** GitHub's probe ran `gh auth status` and
  then `gh api user`; it now makes one call, which says "not authenticated"
  just as clearly.
- **Log tab: 2.2ms -> 0.33ms per frame.** `read_log_tail` re-read the whole
  log file on every frame; it is now cached by (mtime, size, n), as is the
  full-log viewer.

No behaviour change: nothing is cached across a real change, a stale cache
is ignored, and the probe still runs in the background on every start.

### Changed

- 107 unit tests (was 103), including the caches (stale ignored, age
  reported, log cache invalidated by a write).

## [1.8.0] - 2026-11-10

The features the review deferred until the fixes were in, plus the P2 polish.

### Added

- **F1 `gitsync restore`** — when the source host is gone, no route can list
  its repos, but the hub still holds every mirror. `restore --to PLATFORM`
  pushes them back out: creates missing repos (private unless `--public`),
  skips empty mirrors with a log line, deletes nothing unless `mode: full`
  and `--prune`, exits non-zero on any failure. Verified live over the real
  53-mirror hub.
- **F2 pick repos in the wizard** — step 3 lists the source's repos (capped
  at 50 with a count) and accepts Enter for all, a comma list, or globs,
  stored as the route's include. No more silently mirroring the whole
  account.
- **F3 `glab` auth, for real** — `"auth": "glab"` on a GitLab platform uses
  `glab api` for the API and a `GIT_ASKPASS` helper for git, so the token is
  read at call time and never written into a remote URL, a hub config or a
  log. If `glab` is missing or not logged in, `platforms test` says so.
  Verified end-to-end against the live GitLab account.
- **F4 `include_file`** — `gitsync routes edit NAME --from-file repos.txt`
  (one repo per line, `#` comments), or `W` in the repo browser. A missing
  file means "no filtering", never "sync nothing".
- **F5 plain-language doctor** — ends with "what to type next": at most
  three commands mapped from the problems actually found.
- **F6 activity summary** — `gitsync status` gains hub size, mirror count,
  last successful run, and next due route.
- **P2** — log rotation at 2 MB (one backup), `platforms test` says
  `disabled` instead of `FAIL` for a disabled platform, the mesh heuristic
  in `routes add` prints "interpreted as a two-way (mesh) route",
  `CONTRIBUTING.md` describes the real CI, `import json` moved to the top of
  `sync.py`.

### Fixed

- **GitLab `star()` never actually starred.** It issued a `GET` (which only
  reports the current status) and treated a `200` as success, so an
  unstarred project looked "already ok" and nothing was starred. It now
  POSTs, and falls back to a path lookup then a POST by id.
- The GitLab star path was double-encoded (`%252F`); the earlier fix for it
  had not actually landed. Both are now covered by tests, which is how they
  were caught.

### Changed

- 103 unit tests (was 91).
- README gains "If the source host disappears" and "A repo list in a file",
  plus rows for every new command and key; `docs/OPTIONS.md` gains the repo
  selection, `glab` and restore sections.

## [1.7.1] - 2026-11-10

### Documentation

- **`docs/OPTIONS.md`** — what every setting means, in plain language, and
  when to change it: the two decisions that matter (`mode`, `mesh_conflict`),
  every global setting with its cost, per-route overrides, notifications, the
  platform keys, and where the files live.
- **README configuration reference** — tables for every `settings`,
  `platforms` and `routes` key with values, defaults and the TUI key that
  changes it. The example previously showed 4 of the 9 settings.
- **README command + flag reference** — the commands that were missing
  (`install`, `ci`, `doctor`, `update`, `watch`, `uninstall`, `notify
  --set-url/--set-telegram`, `fix --route`) and a "flags worth knowing" table
  (`--dry-run`, `--scheduled`, `--to` on a mesh route, `--orphans
  --prune-orphans`, `--system`/`--user`/`--yes`).
- **README TUI key reference** — every key on every tab, including the ones
  added since 1.5 (`D`, `T`, `V`, `?`, `W`, per-tab keys, mouse).

Every value in the new tables was checked against the code, and every flag
was checked against `--help`.

## [1.7.0] - 2026-11-09

A full review pass: 14 correctness/safety bugs, 10 honesty fixes, and one
test module instead of four drifting copies. The short version for users:

- **A new setup no longer deletes anything.** `mode: safe` is the default
  (never deletes, never force-pushes) and a mesh defaults to
  `mesh_conflict: skip`, which reports a disagreement instead of silently
  overwriting the older side. Existing configs that say `full`/`newest`
  keep their setting.
- **`compare` and `fix` now tell the truth.** They probed the source URL for
  every target, so drift was invisible; they use each platform's own URL and
  no longer create repos during a read-only check.
- **The one-click install works for a normal user.** `--yes` was rejected,
  a non-root install died writing `/etc/systemd/system`, and the timer ran
  as root against `/root`'s config. It now installs a *user* unit (or user
  cron) for the schedule the wizard chose, and previews with `--dry-run`
  before offering the first real sync.
- **No silent security changes.** Turning on force-push over branch
  protection on a destination is now opt-in
  (`settings.relax_protection`).
- **No false claims.** Every `glab` path is deleted — it never existed.
  Tokens are hidden in the wizard, and re-running setup asks before it
  replaces your accounts.
- **Secrets stay put.** Git error text is redacted before it is logged or
  stored, and the log, `records.json` and every hub `config` are `0600`.

### Fixed

- **P0-1** installer: `--yes` rejected (reproduced), non-root install died
  at the system unit, the unit ran as root against `/root`, `ExecStart`
  lacked `--scheduled`, `weekly` raised KeyError, `--user` called sudo.
  One unit builder (`gitsync install`), user unit by default,
  `finest_schedule` decides the calendar, an all-off config installs
  nothing, quickinstall installs the scheduler *after* the wizard.
- **P0-2** Bitbucket crashed on every call (`_api` returns 2 values, the
  methods unpacked 3); `repo_url` pointed at the API host with no workspace
  and no token.
- **P0-3** Forgejo/Gitea git URLs carried no token, so private clone/push
  failed; the token is percent-encoded and the login is cached.
- **P0-4** `compare`/`fix` used the source's `clone_url` for every target
  (false "all in sync") and called `ensure_repo` in a read-only path.
- **P0-5** the hub was keyed by the short repo name, so two `docs` projects
  in different groups shared one mirror. Keyed by a stable id
  (`owner/name`, `path_with_namespace`, ...) with a read-only migration of
  the existing flat layout.
- **P0-6** a dry run or a failed listing consumed the schedule slot;
  `sync` exits 0 only when nothing failed *and* nothing was partial.
- **P0-7** `safe` still `--force`-pushed and `full` used `--mirror` against
  every host. One pure `push_args()`; `safe` never forces or prunes,
  `full` force-prunes heads and tags only, `--mirror` only for a local
  target.
- **P0-8** a mesh that refused to overwrite reported `ok`; it now reports
  `partial` and lists the skipped refs.
- **P0-9** `glab` was documented and never implemented; wizard tokens were
  echoed; re-running setup wiped every account silently.
- **P0-10** tokens leaked through git error text; `bash -c "df -h %s"` was
  shell injection.
- **P0-11** `doctor --fix` unlinked `sync.lock` during a live sync (two
  syncs could push the same repo); `disk --orphans` compared against the
  first route only and `--prune-orphans` could delete live mirrors.
- **P0-12** GitHub token check crashed on 401 instead of reporting
  "token rejected".
- **P0-13** Telegram-only users never got sync alerts; `notify --set-url`
  and `ci --install-hook` were parsed and ignored; `ci` hid assertion
  failures.
- **P0-14** GitHub listing capped at 500, org repos never listed, GitHub
  Enterprise impossible.
- Plus: an unreachable target crashed the dry-run plan; Forgejo over plain
  http was forced to https; `config.VERSION` disagreed with `__version__`;
  `mirror_is_valid` re-cloned empty repos every run; `watch --interval 0`
  busy-looped; the TUI options screen always showed notify mode `failure`.

### Changed

- **One test module.** The assertion blob that lived in `UNIT_CHECKS` plus a
  heredoc in each of the three CI files (with different quoting per copy,
  and one already drifted) is now `tests/test_logic.py`, run by `gitsync ci`
  and all three workflows. The offline sync smoke also performs the real
  pushes and asserts both modes.
- 85 unit tests (was 136 loose asserts in four places).
- New config keys: `github.affiliation`, `settings.mesh_conflict`,
  `settings.relax_protection`. New defaults for *new* configs:
  `mode: safe`, `mesh_conflict: skip`.

## [1.6.2] - 2026-11-09

### Fixed

- **`gitsync status` said "4 site(s), 0 connected"** while every platform
  showed `OK`. The count compared the table's `"ON "` / `"OK "` (with their
  trailing spaces) against `"ON"` / `"OK"`, so it never matched. The TUI's
  count was correct; only the CLI line was wrong.

### Changed

- 136 unit assertions (was 135).

## [1.6.1] - 2026-11-09

The TUI felt slow. It was not the drawing (0.4-2.8 ms a frame) - it was
blocking calls on the main thread.

### Fixed

- **Tools no longer freeze the TUI.** `compare` walks every repo on every
  site and took **3.5 minutes**, `disk` ~12s, `doctor` ~3s - all on the main
  thread, so the dashboard was dead for that long. Disk, doctor, compare,
  mirror and fix now run in the background and stream their output into the
  dashboard's log panel, and the output stays on screen when they finish.
  Verified: switching tabs mid-run works.
- **Start-up and `R` are ~45% faster.** The platform probe was sequential
  (4 sites, ~7.8s, most of it the `gh` CLI at ~0.7s a call). It now probes
  every site in parallel: 4.5s, bounded by the slowest single site.
- **Listing repos no longer blocks.** `E` (and `V` below) froze the screen
  for ~1.5s with no feedback; it now shows "listing repos on github ..."
  and fills in.
- **Testing a platform no longer blocks** the accounts screen.
- **`V` in the accounts manager loaded the wrong platform's repos** - the
  repo screen re-listed from the first route's source. It now takes the
  platform you highlighted.

### Added

- **`V` in the accounts manager browses that site's repos** - so selecting a
  platform does show its repos, with the same select/sync keys as `E`.
  `L` (local only) now follows the route whose source is the platform you
  are browsing.
- **Adding a route includes its settings**: workers, mirror mode, mesh
  conflict policy and schedule are all in the same form, each defaulting to
  "inherit" (use the global value).

## [1.6.0] - 2026-11-09

Three things: the risky part of a sync is now visible before it happens, the
last sync option moved into the TUI, and the TUI takes a theme.

### Added

- **A dry run now names every ref a `full`-mode push would delete.** The
  push in full mode is `git push --mirror`, which prunes refs the target has
  and the source does not — the one part of a sync that can lose work. The
  plan now lists them per target:

  ```
  [1/1] PLAN dockeryaml
           - backup: up to date
           - backup: WOULD DELETE 1 ref(s): prune-preview
  ```

  `mode: safe` never reports one, because it never prunes. The CI smoke test
  covers both directions with an offline two-folder repo.
- **`T` in the repo browser** pushes the selected repos to **one site** of
  your choosing (the last sync option that needed the terminal). If every
  route is a mesh, the picker says so, because `--to` does not apply.
- **Colour theme** (`O` → Colour theme): `default`, `mono`, `ocean`,
  `forest`, `sunset`. `mono` is all-white for terminals where colour is
  noise. The change applies immediately, no restart, and shows on the
  Settings tab.

### Changed

- `_plan_repo()` reads each remote's full ref map once instead of issuing
  extra `ls-remote` calls per branch, so a dry run of 52 repos is not
  slower than before despite doing more work.
- 135 unit assertions (was 129).

## [1.5.2] - 2026-11-09

### Fixed

- **`gitsync sync` crashed with `NameError: name 'SYNC' is not defined`.**
  Shipped in 1.5.0: the module is imported as `sync as SY` while every call
  site says `SYNC`, so `cmd_sync` died before doing any work. That is the
  command the systemd timer runs, so a 1.5.0/1.5.1 install silently stopped
  syncing (`gitsync.service` shows `failed`, status 1). `mirror` still
  worked, which is why it was not obvious. The import is renamed to match
  the call sites.
- **CI could not have caught it**: the smoke test only ran `--help`. It now
  also runs a real offline sync (two local folders, one route) plus
  `status`, `routes` and `stars list`, so a broken `cmd_sync` fails the
  build. Verified by reintroducing the bug in a scratch copy and watching
  the new check fail.

## [1.5.1] - 2026-11-09

### Fixed

- **Ctrl-C inside a suspended run killed the whole TUI.** Pressing Ctrl-C in
  the wizard, in `mirror`, or in any Tools entry that drops to the shell
  propagated out of `curses.wrapper()` and printed the snapshot before
  exiting. It now catches the interrupt, says "cancelled", and returns to
  the dashboard. The wizard, the repo browser's inline sync and every Tools
  entry share one helper, so they all behave the same.
- **A route line wider than the panel was cut with no hint.** It now ends
  with `... (P for details)`.

### Added

- **Fix drift can now actually be run** from Tools (preview stays the
  default; the real run asks for confirmation first, because it re-pushes
  every mismatched repo).
- **The token-scope guide is back in the TUI**: `?` on the accounts screen
  lists what each platform needs and where to create the token. It had been
  lost when the read-only accounts screen became the manager.

## [1.5.0] - 2026-11-09

The TUI is now the whole app: no command needs the terminal any more, and
stars can be copied between accounts.

### Added

- **Add / edit / remove / test / enable-disable an account in the TUI**
  (`A`). Pick the type, fill the form (name, URL, token, owner, protocol,
  ssh port - token masked), and it is tested on save. Removing warns when a
  route still uses the platform. This replaces the old read-only screen
  that told you to run `gitsync platforms ...` in a shell.
- **Add / remove a route in the TUI** (Routes → `P` → `A` / `X`), with a
  source picker, a target list and a one-way/mesh switch. Per-route
  schedules now cycle in place instead of printing a command.
- **Stars tab**: read one account's starred repos, scroll the list, and copy
  them to other accounts (`C`). GitHub, GitLab and Forgejo/Gitea are
  supported. Only repos that already exist on the target are starred -
  nothing is created - and matching is by exact `owner/repo` (GitHub →
  GitHub) or by the repo's remote URL, never by name alone:
  `SeaXen/hermes-telemetry` and `nujovich/hermes-telemetry` are different
  projects.
- **Tools menu** (`T`): disk usage + orphans, doctor, compare, mirror one
  repo, fix drift (preview), update, uninstall. Read-only checks render
  inside the TUI; the rest drop to the shell and come back.
- CLI: `gitsync stars list [PLATFORM] [--json]` and
  `gitsync stars copy SOURCE t1,t2 [--dry-run] [--repos a,b]`.
- `gitsync platforms add --protocol ssh --ssh-port N`.

### Fixed

- **`stars._norm_url()` mangled `host:port`.** It replaced every colon with
  a slash, so `http://localhost:3002/sagar/gitsync.git` became
  `localhost/3002/...`. Only the scp-style `host:owner/repo` colon is now
  converted; a port is kept, which is what distinguishes two servers on one
  machine. Found by the new unit assertions.
- **The account manager's cursor reset after adding a platform**, so the
  next key press hit the first row (it disabled `github` instead of the new
  site). The cursor now stays on what was just added.
- **`_form()` accepted an empty text field** as "keep the old value" without
  saying so; a field can now be cleared explicitly where that is allowed.

### Changed

- 7 tabs (Stars added between Routes and Log); every footer is tab-aware.
- 129 unit assertions (was 108).

## [1.4.2] - 2026-11-09

### Fixed

- **The Platforms tab could not scroll, and the dashboard hid sites.** There
  is no cap on how many platforms a config can hold, but the panel only drew
  what fit: on a 14-row terminal with 9 sites, the last two were invisible
  and the arrow keys did nothing. The tab now scrolls (up/dn, PgUp/PgDn,
  Home/End) with a `N-M of T sites` counter, and the dashboard appends
  `... +N more site(s) - see the Platforms tab` instead of silently
  truncating.

### Changed

- 108 unit assertions (was 103).

## [1.4.1] - 2026-11-09

### Added

- **The TUI now says how many sites you have.** The Platforms panel title
  reads `PLATFORMS (4 sites, 4 connected)`, counting only platforms that are
  enabled *and* reachable, so a disabled or failing site shows up as
  `(5 sites, 3 connected)` instead of looking healthy. The compact/mobile
  layout leads with the same number (`3/5 sites: github:OK ...`).
  `gitsync status` and the piped `gitsync tui` snapshot print the count too.

### Changed

- 103 unit assertions (was 99).

## [1.4.0] - 2026-11-09

A review pass over the TUI plus the guardrails a mesh needs now that it can
write to every peer.

### Fixed

- **The dashboard hammered the network.** `_health_strip()` ran
  `TK.check()` (an HTTP round-trip per platform) and `diskutil.mirrors()`
  (a full walk of the hub) on *every* frame, and the dashboard redraws once
  a second for the clock — measured at **474 ms per frame and ~240 API
  calls a minute** while the dashboard sat open. Both now run in a
  background thread on a 30 s timer; a frame costs 1.5 ms.
- **The sync progress bar was dead code.** It read `SYNC.progress` in the
  TUI's own process, but the sync runs in a child process, so it always
  showed `starting...` / `in flight: ...`. It now parses the child's own
  `[12/54] OK   repo` output and shows a real bar plus the current repo.
- **`sync --to X` silently crippled a mesh route.** `--to` rewrites a
  route's targets, which on a mesh dropped it to one peer (reproduced:
  `--to backup` → *"mesh needs at least two live peers — skipped"*). It
  now refuses with an explanation instead of quietly doing nothing.
- **`gitsync mirror NAME` bypassed the mesh.** It always ran the one-way
  engine, so on a mesh route it could overwrite a newer commit living on
  another peer. It now runs `mesh_sync_repo` for mesh routes.
- **The webhook receiver panel crashed the TUI.**
  `scheduler.webhooks_active()` unpacked a `CompletedProcess` as a tuple
  (*"cannot unpack non-iterable CompletedProcess"*); it had only ever been
  called inside a bare `try/except`. Now fixed and reachable from the TUI.
- **The pause screen lost the cursor.** With more rows than the screen it
  rendered `rows[:h-4]`, so moving the highlight down past the window made
  it vanish (reproduced: 11 rows on a 14-line terminal). The list now
  windows around the cursor and shows `N-M of M`.
- **The repo browser had no cursor.** Arrows scrolled the list and the top
  row was the implicit, unmarked selection. There is now a highlighted
  cursor with a `N-M of M` counter, and Space selects what it points at.
- **`flash()` was invisible in every modal screen** — it only writes
  `state["message"]`, which `draw()` renders. Pausing a target, "nothing
  selected" and "webhook saved" all vanished. Modals now share a footer
  that shows a fresh message.
- **The compact (mobile) dashboard printed `?`** for the last run's counts
  because it read `synced_ok` / `github_repos`, keys that do not exist in
  `records.json`. It now reads `ok` / `partial` / `repos`, and reports
  partial runs.
- **`L` (full log) opened at the oldest line** — `log_view()` computed a
  scroll offset that `_scroll_view()` ignored, so a 2900-line log needed
  ~30 PgDn presses to reach today. It opens 100 lines from the end, and
  `G`/`End`/`Home` jump.
- **The dashboard hid routes.** The route line was one truncated string;
  with five routes the last two were invisible. It now keeps as many as
  fit and appends `+N more (3:Routes)`.
- **The Settings tab showed stale values** after a change made in Options
  or by hand, because it read a snapshot refreshed only with the platform
  counts. It now reads the config file.
- **`routes` list and the TUI showed targets whose platform no longer
  exists (or is disabled) as ordinary pausable rows.** The pause screen now
  labels them `(platform disabled)`.

### Added

- **Mesh conflict policy.** `mesh_conflict: newest` (default, unchanged)
  resolves a disagreement by date. `mesh_conflict: skip` leaves any ref the
  peers disagree about exactly as it is and reports
  `1 conflict(s) skipped: <branch>`, so a mesh can never quietly overwrite
  one platform's commit with another's. Skipped refs are excluded from the
  push as well as from the prune — otherwise the hub's stale copy would
  still have travelled. Settable globally (`O` → Mesh conflicts) or per
  route (Routes → `P` → `O`).
- **Dry run from the TUI.** `D` previews a whole run; inside the pause
  screen `D` previews just that route. Nothing is modified.
- **Per-route overrides.** A route can carry its own `workers` and `mode`,
  and (for mesh) `mesh_conflict`; all default to the global value
  ("inherit"). Editable in Routes → `P` → `O`, shown by `gitsync routes`.
- **Pacing.** `pace` (seconds between repos) slows a run to spare laptop
  heat and disk throttling. Settable in `O`, logged as
  `pacing: 1.0s between repos`.
- **Run one route from the TUI.** `S` inside the pause screen syncs just
  that route, with live output.
- **Route filters without the CLI.** `F` in the pause screen edits a
  route's include/exclude globs.
- **Webhook receiver panel.** `N` → `W` shows the secret, whether the
  receiver is live, the exact payload URL to paste into GitHub/GitLab/
  Forgejo, and installs or stops the systemd service.
- **First-run checklist** on the dashboard when no routes are configured.
- **Per-route last run** on the Routes tab: how long ago that route ran and
  whether the newest record failed for it (routes that never ran say so
  instead of a false "ok").
- **Token warning window** (`token_warn_days`) exposed in Options.
- **Mouse support:** click a tab in the tab bar, or a row in the repo
  browser and the pause screen. Needs a terminal that reports clicks
  (inside tmux: `mouse on`).

### Changed

- 99 unit assertions (was 83), identical in all three CI files.
- `snapshot()` (piped `gitsync tui`) now shows `[mesh]` / `[PAUSED]`
  markers like `routes`, `status` and `doctor`.

## [1.3.0] - 2026-11-09

Two features: sync in **both directions**, and pause any part of a route.

### Added

- **Two-way sync (mesh routes).** A route can now carry
  `"direction": "mesh"`: every peer is both a source and a target. Each run
  fetches every peer into a private namespace in the hub, keeps the **newest
  commit per branch** (and per tag), then pushes the result back to everyone.
  So a commit made on GitLab reaches GitHub, Forgejo and the local hub, and a
  commit made on GitHub flows the other way.

  ```bash
  gitsync routes add all github,gitlab,forgejo,backup
  ```

  Branches and tags are unioned: a ref is only removed from a peer when *no*
  peer still has it, so a deleted branch does not come back and a half-done
  deletion does not wipe anyone. The mesh force-pushes heads and tags only
  (never `--mirror`), leaving platform-specific refs such as GitHub's
  `refs/pull/*` alone. A fast path skips all fetching when every peer already
  holds identical refs, which keeps an idle run cheap. `sync --dry-run`
  reports whether the peers agree without touching anything.

- **Pause a route or a single target.** `gitsync routes pause NAME [TARGET]`
  stops a whole route (`"enabled": false`) or one target
  (`"paused_targets": [...]`); `routes resume` reverses it and the target
  catches up on the next run. In the TUI: **Routes tab → `P`**, ↑/↓ to move,
  Space to toggle — it saves immediately. Paused entries are marked `PAUSED`
  in `routes`, `status`, `doctor`, the Routes tab and the dashboard, and every
  run logs `paused target(s): ...` before skipping them.

### Fixed

- **Creating a GitHub repository never worked.** `GitHubPlatform._api()` was
  GET-only, so the `POST /user/repos` call raised *"takes 2 positional
  arguments but 4 were given"* and a repo that existed only on another
  platform could not be mirrored up. `_api()` now takes a method and payload,
  and when the credential is the `gh` CLI it creates the repo with
  `gh repo create` (tolerating "already exists"), which is also the only path
  that works without a token in the config.

### Changed

- 83 unit assertions (was 76).
- README: new *Two-way sync (mesh)* and *Pause a route or a target* sections,
  plus Features/Commands/TUI-key/FAQ updates.

## [1.2.2] - 2026-11-09

### Fixed

- **`sync --dry-run` could not probe GitLab targets.** `repo_url()` built the
  URL with two `%s` placeholders and three arguments, so the plan printed
  `gitlab: cannot probe (not all arguments converted during string
  formatting)` instead of the real state. The URL is now built correctly and
  the repo name is passed through the same `gitlab_path()` sanitiser as
  creation. Regression test added.

### Changed

- 76 unit assertions (was 75).

## [1.2.1] - 2026-11-09

Fixes the three things that made a sync report "partial" on a healthy setup.

### Fixed

- **Protected branches no longer block a mirror push.** GitLab and
  Forgejo/Gitea refuse `--force` on a protected branch, so a repository
  that had drifted (or was first pushed with different history) failed
  with *"You are not allowed to force push code to a protected branch"*
  and stayed permanently out of sync. The push now detects that specific
  rejection, asks the adapter to enable force-push on the protected
  branches (`allow_force_push`, access levels untouched), and retries the
  same push once. The extra API calls happen only on failure — the happy
  path is unchanged.
- **GitLab API rate limits are retried.** A 50-repo run bursts hard, and
  GitLab.com answers 429 (or 502/503) for some repos; those looked like
  "GitLab create failed" and were counted as partial. `_http` now backs
  off and retries 429/500/502/503/504 up to twice, honouring
  `Retry-After` (capped at 30s).
- **GitLab project paths starting with `_`, `-` or `.`** were rejected by
  GitLab with an opaque "create failed" (its path rules are stricter than
  GitHub's). Names are now sanitised with `gitlab_path()` — leading
  separators stripped, accents transliterated, `.git`/`.atom` suffixes
  removed — and API validation errors are flattened into one readable
  line by `_api_error()` instead of dumping a dict.
- **Shorter push errors.** A failure now reports the first meaningful
  `remote:` line instead of a truncated wall of git noise.

### Changed

- 75 unit assertions (was 58), covering path sanitisation, error
  flattening, protected-branch detection and concise error extraction.

## [1.2.0] - 2026-11-09

Five new capabilities, plus a fix for a rendering bug that had silently
broken most of the TUI since 1.0.0.

### Added

- **Webhook-driven sync** — new `gitsync/webhooks.py`: a stdlib HTTP receiver
  that authenticates GitHub (`X-Hub-Signature-256`, HMAC-SHA256), GitLab and
  Forgejo/Gitea (`X-Gitlab-Token` / `X-Gitea-Token`) push events and syncs
  just that repo. `--install` wires a systemd service; `--secret --rotate`
  manages the shared secret (stored 0600, constant-time compare). Binds to
  127.0.0.1 by default, dedupes bursts, runs the sync detached so platforms
  never time out, and refuses to start without a secret.
- **`sync --dry-run`** — plans a sync with `git ls-remote` and reports
  `would CREATE` / `N ref(s) behind` / `up to date` per target. Creates
  nothing and writes nothing to the hub. Backed by a new read-only
  `repo_url()` on every platform adapter.
- **Per-route schedules** — a route may carry its own
  `hourly|6h|12h|daily|weekly|off`, set via `routes add --schedule` or
  `gitsync route-schedule NAME`. The systemd timer fires at the finest
  schedule any route needs; `sync --scheduled` (what the timer runs) skips
  routes that are not due yet, tracked in `route_state.json`. `gitsync routes`
  now shows each route's schedule and next run.
- **`gitsync disk`** — hub and per-platform sizes, the N largest mirrors,
  orphan detection (mirrors whose repo no longer exists upstream) with
  `--prune-orphans`, and safe reclaim via `--gc`
  (`reflog expire` + `gc --prune=now`, optionally `--older-than N`).
  Sizes count `st_blocks`, so they match `du`.
- **`gitsync tokens`** + a doctor section — checks every credential for
  expiry and revocation. GitLab via `/personal_access_tokens/self`, GitHub
  via the `GitHub-Authentication-Token-Expiration` response header; Forgejo
  and Bitbucket report "not exposed" rather than guessing.
- **Dashboard health strip** — one line showing token health, hub size and
  webhook state.
- **Routes tab** now shows each route's schedule and next run.

### Fixed

- **The TUI's panel rendering was broken in every release so far.** The
  dashboard, Platforms tab and Routes tab drew their boxes into separate
  curses windows and staged them with `noutrefresh()`, but `commit_screen()`
  only calls `doupdate()`, and the clock's bare stdscr flush then overwrote
  those staged windows with blanks. Net effect: an almost-empty dashboard
  and two blank tabs, with only the Log and History tabs (which write to
  stdscr) working. Everything now draws onto stdscr, which is what the
  commit path actually flushes. Found while adding the health strip.
- `update_clock()` repainted 19 cells and called `doupdate()` to keep the
  byte count small; it now requests a full redraw, which is a slightly
  larger diff and always correct.
- Webhook event detection treated GitLab's `Push Hook` header as an unknown
  event and ignored it. GitHub (`push`), GitLab (`Push Hook`, `Tag Push
  Hook`) and Forgejo (`push`) are all recognised now.
- `subprocess.run` in the platform adapters inherited the TTY on stdin; it
  now passes `stdin=DEVNULL` so a child can never read the terminal.
- Removed the now-unused `box()` helper.

### Changed

- 58 unit assertions (was 20), covering the dry-run planner's URL probing,
  size formatting, token-expiry levels, webhook auth/event/dedupe logic and
  per-route schedule resolution.

## [1.1.1] - 2026-11-09

Fixes the route selection behind multi-repo `mirror --to`, and documents
same-site sync (GitHub → GitHub and friends).

### Fixed

- **`mirror --from SRC --to TGT` no longer picks the wrong route.** With
  several routes sharing a source, it took the first match and then failed
  if that route lacked the target. It now prefers a route that actually has
  the requested target, and when none does it prints the candidate routes
  instead of a dead end. Found while wiring up a GitHub → GitHub route.
- **The TUI repo browser names the platform it listed.** The header said
  "REPOS - 53 repos" without saying *whose*; it now reads
  "REPOS on github - 53 repos". Matters as soon as you configure a second
  account on the same site.

### Documentation

- **Same-site sync** — several accounts per site side by side
  (`github → github`, `gitlab → gitlab`, `forgejo → forgejo`), with the
  three-step setup, and the two caveats worth knowing: a second GitHub
  account must use `--token` rather than the `gh` CLI (which is bound to the
  active account), and the local hub mirror is keyed on repo name only, so
  keep one direction per repo name.

## [1.1.0] - 2026-11-09

Selective sync: browse an account's repos and sync only the ones you pick,
instead of always mirroring the whole account.

### Added

- **`gitsync repos`** — list the repos of any configured platform
  (`--platform`, `--forks`, `--private-only`, `--public-only`). Forks are
  hidden by default so you see your own repos first.
- **Repo browser in the TUI** — press `E` to open a scrollable list of the
  source account's repos with private/fork markers, live filtering (`/`),
  multi-select (`space`, `a` = all, `n` = none) and a running count.
  `S` syncs the selection to every target on the route, `L` clones it to
  the local hub only, `B`/`Esc` goes back (Esc clears an active filter
  first).
- **`gitsync sync --repos "a,b,c"`** — run a sync restricted to specific
  repos. Names match exactly (case-insensitive) and apply on top of the
  route's `include`/`exclude` globs.
- **Multi-repo `gitsync mirror`** — `mirror tradex SeaVault SeaDash` syncs
  several repos in one call, plus `--from` to pick the source platform and
  `--to` to restrict the target. Reports `N ok, M failed` at the end and
  names any repo it could not find on the source.
- **`fork` flag on every platform adapter** — `list_repos()` now reports
  whether a repo is a fork (GitHub `isFork`/`fork`, GitLab
  `forked_from_project`, Forgejo/Gitea `fork`), so forks can be filtered
  out of listings.

### Fixed

- **Arrow keys, PgUp/PgDn and Home/End now work throughout the TUI** —
  `stdscr.keypad(True)` was never enabled, so escape sequences arrived as
  raw bytes instead of `curses.KEY_UP`/`KEY_DOWN`/`KEY_NPAGE`. This
  affected every scrollable view, not just the new repo browser.

## [1.0.0] - 2026-11-08

Initial public release.

### Added

- **Six platform adapters** — GitHub, GitLab, Forgejo, Gitea, Bitbucket and
  local folders; any of them can be a sync source or target, and several
  accounts of the same type can run side by side.
- **Any-direction routes** — `github → gitlab`, `gitlab → forgejo`,
  `folder → github`, `bitbucket → everything`, with per-route
  `include`/`exclude` globs and per-target pushes (`sync --to`).
- **Sync engine** — local mirror hub (a free offline copy), parallel
  workers, run locking, self-healing partial mirrors, `full` (exact
  mirror) and `safe` (never delete) modes, fork filtering.
- **TUI dashboard** — six tabs (Dashboard / Platforms / Routes / Log /
  History / Settings), live per-repo sync progress, `/` search filtering,
  duration sparklines, adaptive compact layout for phones and narrow
  terminals, flicker-free rendering.
- **Notifications** — Discord webhooks and Telegram bot messages,
  `failure`/`success`/`always`/`never` modes, set up from the TUI (`N`).
- **Drift detection & repair** — `compare` verifies HEADs across every
  platform; `fix` re-syncs what drifted.
- **Account management** — `platforms add|edit|remove|test` without the
  wizard.
- **Diagnostics** — `doctor` health check with `--fix` auto-repair
  (broken mirror shells, stale locks).
- **Scheduling** — systemd timer with `Persistent=true` (catches up runs
  missed while the machine was off) with a cron fallback; `watch` mode for
  near-real-time foreground polling.
- **SSH transport** — per-platform `protocol: ssh` with `ssh_port`.
- **One-click install** — `quickinstall.sh` bootstraps download, install,
  wizard, scheduler and first sync; `gitsync update` upgrades in place.
- **Docs** — README, `docs/GETTING-STARTED.md` (step-by-step walkthrough),
  `docs/PERMISSIONS.md` (token scopes per platform), `SECURITY.md`.

### Security

- No credentials, tokens, webhooks or personal paths in the repository;
  everything lives in the user's own `~/.config/gitsync/config.json`
  (gitignored, mode `0600`).
- All subprocess calls are bounded by timeouts; no unbounded network or
  git operations.

[1.0.0]: https://github.com/SeaXen/gitsync/releases/tag/v1.0.0
