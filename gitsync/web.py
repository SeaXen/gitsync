"""gitsync web UI — a browser dashboard for everything the TUI does.

    gitsync web                       # http://127.0.0.1:7765 (this machine)
    gitsync web --port 7765 --bind 127.0.0.1
    gitsync web --bind 0.0.0.0        # LAN/proxy — auth is always required
    gitsync web --install             # always-on systemd service (binds 0.0.0.0)

Zero dependencies: Python standard library only (http.server, like
webhooks.py). The engine (config/sync/platforms/stars/tokencheck/diskutil/
scheduler) is called directly for fast, read-only and config-mutating
actions; long-running actions (sync, compare, doctor, fix, restore, mirror,
disk) are spawned as `python3 -m gitsync <subcommand>` subprocesses — the
same command the timer runs — and streamed to the browser over Server-Sent
Events. No sync logic is reimplemented here.

Security model (the config holds platform tokens, so this is the priority):
  * `gitsync web` (foreground) binds 127.0.0.1 by default — this machine only;
    the always-on service (`gitsync web --install`) and Docker bind 0.0.0.0
    (LAN). Authentication is ALWAYS required on every request, whatever the
    bind; the chosen bind/port is remembered in settings.web
  * a random access token (CONFIG_DIR/web.token, 0600) plus an optional
    username + password (PBKDF2 hash, 0600) guard every /api call — via
    `Authorization: Bearer` or an HttpOnly, SameSite=Strict cookie
    (hmac.compare_digest on bytes)
  * a token is NEVER returned in any API response or HTML page — only state
    (set/missing/gh/glab). The first-run token is not printed when stdout is
    the systemd journal or a pipe (read CONFIG_DIR/web.token instead)
  * state-changing requests are CSRF-guarded (custom header for cookie
    sessions) and DNS-rebinding-guarded (Host/Origin allowlist on every
    request, including the public login/auth routes)
  * every outgoing body/SSE line is passed through a redactor that strips
    any known secret, on top of the engine's own sync.redact()
  * all subprocesses are argv lists (never a shell); all names/paths/URLs are
    validated; static files and local-folder targets are confined (no
    traversal); config writes are serialized and atomic
"""

import gzip
import hashlib
import hmac
import html
import ipaddress
import json
import mimetypes
import os
import signal
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import __version__
from . import config as C
from . import platforms as P
from . import sync as SYNC
from . import stars as ST
from . import tokencheck as TK
from . import diskutil as DK
from . import gitinspect as GI
from . import scheduler as S
from . import notify as NT
from . import permissions as PERM
from . import sessions as SS
from . import webhooks as WH

DEFAULT_PORT = 7765
# `gitsync web` in the foreground is for the person on this machine, so it
# binds localhost by default. The always-on service (`gitsync web --install`)
# and Docker are the "share it on the LAN" paths and bind 0.0.0.0. Any bind
# still requires authentication on every request — never an open port.
DEFAULT_BIND = "127.0.0.1"
LAN_BIND = "0.0.0.0"
WEBUI_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "webui")

# A browser that mistypes a URL should get a page, not {"error": "not found"}.
# Self-contained on purpose: it must render even if the asset path is what was
# wrong. Uses the same palette as the app.
_NOT_FOUND_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>404 — gitsync</title>
<link rel="stylesheet" href="/notfound.css"></head><body><div class="card">
<div class="code">404 · no such page</div>
<h1>That page does not exist</h1>
<p><code>__PATH__</code> is not part of the gitsync web UI. Check the address, or
start from the dashboard.</p>
<a href="/">Back to the dashboard</a>
</div></body></html>
"""
# Every response carries this. script-src 'self' is the part that matters:
# there is no inline <script> and no eval, so an injected string cannot
# become code. style-src is 'self' too — no markup carries a style=""
# attribute (one-off tweaks are utility classes in style.css) and the 404
# page links its own stylesheet. The only CSS applied at runtime comes from
# JS property writes (a progress bar's width), which CSP does not police.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; "
       "img-src 'self' data:; "
       "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; "
       "base-uri 'none'; form-action 'self'")
PERMISSIONS_POLICY = ("geolocation=(), camera=(), microphone=(), "
                      "payment=(), usb=()")

MAX_BODY = 1 << 20                      # 1 MB request cap
_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_REPO_RE = re.compile(r"^[A-Za-z0-9._/*?][A-Za-z0-9._/*?-]{0,127}$")

_TTY = sys.stdout.isatty()
_UNDER_SYSTEMD = bool(os.environ.get("JOURNAL_STREAM")
                      or os.environ.get("INVOCATION_ID"))


def _c(code, text):
    if not _TTY:
        return text
    return "\033[%sm%s\033[0m" % (code, text)


def _say(msg):
    print(msg, flush=True)


def _audit(msg):
    """one redacted, timestamped line to gitsync.log for security-relevant
    web events (auth failures, guard rejections, 5xx, mutations, job end)."""
    line = "[%s] web: %s" % (
        datetime.now().strftime("%Y-%m-%d %H:%M:%S"), _redactor().redact(msg))
    try:
        C.ensure_dirs()
        if os.path.exists(C.log_file()) and os.path.getsize(C.log_file()) > (2 << 20):
            os.replace(C.log_file(), C.log_file() + ".1")
        with open(C.log_file(), "a") as f:
            f.write(line + "\n")
        os.chmod(C.log_file(), 0o600)
    except OSError:
        pass


class _Http(Exception):
    """raised inside a config transaction to abort with (code, message)."""

    def __init__(self, code, msg):
        self.code = code
        self.msg = msg


# ---------------------------------------------------------------- token

def _token_path():
    return os.path.join(C.CONFIG_DIR, "web.token")


def get_web_token():
    """(token, freshly_generated). Order: $GITSYNC_WEB_TOKEN, then the
    stored file, then generate+persist a new one."""
    env = (os.environ.get("GITSYNC_WEB_TOKEN") or "").strip()
    if env:
        return env, False
    try:
        with open(_token_path()) as f:
            tok = f.read().strip()
            if tok:
                return tok, False
    except OSError:
        pass
    tok = secrets.token_urlsafe(32)
    try:
        C.ensure_dirs()
        flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
        fd = os.open(_token_path(), flags, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(tok)
    except OSError:
        pass
    return tok, True


# ---------------------------------------------------------------- password auth

def _auth_path():
    return os.path.join(C.CONFIG_DIR, "web.auth.json")


_PBKDF2_ITER = 200_000


def get_auth():
    """{'username','salt','hash','iterations'} or None when unset."""
    try:
        with open(_auth_path()) as f:
            d = json.load(f)
        if d.get("salt") and d.get("hash") and d.get("username"):
            return d
    except (OSError, ValueError):
        pass
    return None


def set_password(username, password):
    if not (username or "").strip():
        raise ValueError("a username is required")
    if not password or len(password) < 8:
        raise ValueError("password must be at least 8 characters")
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt,
                             _PBKDF2_ITER)
    data = {"username": username.strip(), "salt": salt.hex(),
            "hash": dk.hex(), "iterations": _PBKDF2_ITER,
            "set_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    C.ensure_dirs()
    C.atomic_write_text(_auth_path(), json.dumps(data), 0o600)


def clear_password():
    try:
        os.remove(_auth_path())
        return True
    except OSError:
        return False


def check_password(username, password):
    a = get_auth()
    if not a:
        return False
    try:
        salt = bytes.fromhex(a["salt"])
        iterations = int(a.get("iterations", _PBKDF2_ITER))
    except (ValueError, KeyError, TypeError):
        return False
    # Always run PBKDF2 so invalid usernames do not short-circuit ~100ms faster.
    dk = hashlib.pbkdf2_hmac("sha256", (password or "").encode("utf-8"),
                             salt, iterations)
    user_ok = hmac.compare_digest(str(username or "").encode("utf-8"),
                                  str(a.get("username", "")).encode("utf-8"))
    hash_ok = hmac.compare_digest(dk.hex(), str(a.get("hash", "")))
    return bool(user_ok and hash_ok)


class _Throttle:
    """in-memory brake on guessing, keyed per client+account, lost on
    restart (documented trade-off)."""

    MAX_KEYS = 2048

    def __init__(self, max_fails=8, window=120):
        self.max_fails = max_fails
        self.window = window
        self._fails = {}
        self._lock = threading.Lock()

    def _prune(self, now):
        if len(self._fails) < self.MAX_KEYS:
            return
        fresh = {}
        for k, ts in self._fails.items():
            keep = [t for t in ts if now - t < self.window]
            if keep:
                fresh[k] = keep
        self._fails = fresh
        if len(self._fails) >= self.MAX_KEYS:
            self._fails.clear()

    def locked(self, key):
        with self._lock:
            now = time.time()
            recent = [t for t in self._fails.get(key, []) if now - t < self.window]
            if recent:
                self._fails[key] = recent
            else:
                self._fails.pop(key, None)
            return len(recent) >= self.max_fails

    def fail(self, key):
        with self._lock:
            now = time.time()
            self._prune(now)
            self._fails.setdefault(key, []).append(now)

    def reset(self, key):
        with self._lock:
            self._fails.pop(key, None)


_pw_throttle = _Throttle(max_fails=8, window=120)
_tok_throttle = _Throttle(max_fails=40, window=120)


# ---------------------------------------------------------------- redaction

class Redactor:
    """Strip any known secret from text before it leaves the process.

    The engine already redacts git error text (sync.redact), and it never
    serialises a token — but the web layer is a new exit path, so it gets its
    own pass as defence in depth. The unit test plants real token strings and
    greps every response for them.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._secrets = set()
        self.reload()

    def reload(self):
        secs = set()
        try:
            cfg = C.load_config()
            for p in (cfg.get("platforms") or {}).values():
                t = p.get("token")
                if t:
                    secs.add(t)
            n = (cfg.get("settings") or {}).get("notify") or {}
            for k in ("telegram_token", "discord_webhook", "slack_webhook",
                      "ntfy_token", "ntfy_url", "webhook_url", "smtp_password"):
                v = n.get(k)
                if v:
                    secs.add(v)
        except Exception:
            pass
        try:
            if WH.get_secret():
                secs.add(WH.get_secret())
        except Exception:
            pass
        try:
            with open(_token_path(), "r", encoding="utf-8") as tf:
                wt = tf.read().strip()
                if wt:
                    secs.add(wt)
        except OSError:
            pass
        for k in ("GITHUB_TOKEN", "GITLAB_TOKEN", "FORGEJO_TOKEN",
                  "GITEA_TOKEN", "BITBUCKET_TOKEN", "GITSYNC_WEB_TOKEN"):
            v = os.environ.get(k)
            if v:
                secs.add(v)
        with self._lock:
            # a 1-2 char "secret" would shred unrelated text; ignore tiny ones
            self._secrets = {s for s in secs if len(s) >= 6}

    def redact(self, text):
        if not text or not isinstance(text, str):
            return text
        with self._lock:
            secs = list(self._secrets)
        for s in secs:
            if s in text:
                text = text.replace(s, "***")
        try:
            return SYNC.redact(text)
        except Exception:
            return text


_redactor_singleton = None
_redactor_lock = threading.Lock()


def _redactor():
    """lazy singleton — constructing at import time would read the live
    config (and load every real token into memory) merely on `import web`."""
    global _redactor_singleton
    with _redactor_lock:
        if _redactor_singleton is None:
            _redactor_singleton = Redactor()
        return _redactor_singleton


# ---------------------------------------------------------------- caches

_cache = {"sched": ("unknown", 0.0), "next": (None, 0.0), "health": (None, 0.0),
          "platforms": (None, 0.0)}
_cache_lock = threading.Lock()
_disk_cache_lock = threading.Lock()
_swr_inflight = set()
_static_cache = {}
_static_cache_lock = threading.Lock()


def _disk_cache_path():
    return os.path.join(C.DATA_DIR, "web_probe_cache.json")


def _persist_cache_entry(key, val):
    if key not in ("platforms", "health"):
        return
    with _disk_cache_lock:
        try:
            path = _disk_cache_path()
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if not isinstance(data, dict):
                    data = {}
            except (OSError, ValueError):
                data = {}
            data[key] = {"at": time.time(), "val": val}
            C.atomic_write_text(path, json.dumps(data), 0o600)
        except OSError:
            pass


def _warm_from_disk():
    try:
        with open(_disk_cache_path(), "r", encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return
    if not isinstance(data, dict):
        return
    with _cache_lock:
        for k in ("platforms", "health"):
            entry = data.get(k)
            if isinstance(entry, dict) and "val" in entry:
                _cache[k] = (entry["val"], float(entry.get("at") or 1.0))


def _cached(key, ttl, fn, default=None):
    now = time.time()
    with _cache_lock:
        val, at = _cache.get(key, (default, 0.0))
        # cache on the timestamp, not the value: a legitimate None (no
        # timer installed, no next run) must be cached too, or /api/status
        # shells out to systemctl on every poll
        if at and now - at < ttl:
            return val
    try:
        val = fn()
    except Exception:
        val = default
    with _cache_lock:
        _cache[key] = (val, time.time())
    return val


def _refresh_swr_bg(key, fn, default=None, persist=False):
    with _cache_lock:
        if key in _swr_inflight:
            return
        _swr_inflight.add(key)

    def _run():
        try:
            try:
                val = fn()
            except Exception:
                val = default
            with _cache_lock:
                _cache[key] = (val, time.time())
            if persist and val is not None:
                _persist_cache_entry(key, val)
        finally:
            with _cache_lock:
                _swr_inflight.discard(key)

    threading.Thread(target=_run, daemon=True, name="swr-%s" % key).start()


def _cached_swr(key, ttl, fn, default=None, force=False, persist=False):
    """stale-while-revalidate: serve stale entry immediately in <1ms and refresh
    in a single-flight background thread unless cold or `force=True`."""
    now = time.time()
    if not force:
        with _cache_lock:
            entry = _cache.get(key)
            if entry is not None:
                val, at = entry
                if at and now - at < ttl:
                    return val, False
                if at:
                    _need_bg = key not in _swr_inflight
                else:
                    _need_bg = False
            else:
                _need_bg = False
                val, at = None, 0.0
        if at:
            if _need_bg:
                _refresh_swr_bg(key, fn, default=default, persist=persist)
            return val, key in _swr_inflight
    try:
        val = fn()
    except Exception:
        val = default
    with _cache_lock:
        _cache[key] = (val, time.time())
    if persist and val is not None:
        _persist_cache_entry(key, val)
    return val, False


def _invalidate(*keys):
    """drop cached probes after a mutation so the next GET is fresh."""
    with _cache_lock:
        for key in keys:
            _cache.pop(key, None)
            prefix = key + ":"
            for ck in [k for k in _cache if str(k).startswith(prefix)]:
                _cache.pop(ck, None)


def _refresh_sched_pair():
    st, nxt = S.status_and_next()
    now = time.time()
    with _cache_lock:
        _cache["sched"] = (st or "unknown", now)
        _cache["next"] = (nxt, now)
    return st or "unknown", nxt


def _cached_scheduler():
    val, _ = _cached_swr("sched", 30, lambda: _refresh_sched_pair()[0], "unknown")
    return val


def _cached_next_run():
    val, _ = _cached_swr("next", 30, lambda: _refresh_sched_pair()[1], None)
    return val


def _safe(fn, default):
    try:
        return fn()
    except Exception:
        return default


def _trusted_proxies():
    """settings.trusted_proxies as a CIDR list (cached briefly).

    Empty by default: a header cannot be trusted unless the operator says
    which peer is a proxy.
    """
    def read():
        try:
            st = (C.load_config().get("settings") or {})
        except Exception:
            return []
        val = st.get("trusted_proxies") or []
        if isinstance(val, str):
            val = [x for x in val.replace(";", ",").split(",")]
        out = []
        for cidr in val:
            cidr = str(cidr).strip()
            if not cidr:
                continue
            try:
                ipaddress.ip_network(cidr, strict=False)
            except ValueError:
                continue          # a typo must not break every request
            out.append(cidr)
        return out
    return _cached("proxies", 15, read, [])


# ---------------------------------------------------------------- jobs

class Job:
    """one subprocess run (sync or a tool), streamed to any number of
    SSE subscribers via a shared condition variable."""

    MAX_LINES = 20000

    def __init__(self, kind, argv, mutating=True):
        self.id = secrets.token_hex(8)
        self.kind = kind
        self.argv = argv
        self.mutating = mutating
        self.lines = []
        self.line_offset = 0
        self.progress = {"done": 0, "total": 0, "repo": "", "status": ""}
        self.done = False
        self.exit = None
        self.error = None
        self.started = time.time()
        self.finished = None
        self.cond = threading.Condition()
        self.proc = None

    def snapshot(self):
        with self.cond:
            return {"job_id": self.id, "kind": self.kind,
                    "progress": dict(self.progress), "done": self.done,
                    "exit": self.exit,
                    "error": _redactor().redact(self.error)
                    if self.error else None,
                    "elapsed": round((self.finished or time.time())
                                     - self.started, 1)}


_jobs = {}
_jobs_lock = threading.Lock()
_mutating_busy = threading.Lock()      # web-level: one mutating job at a time
_current_sync = None                   # most recent sync job (for /sync/state)


def _run_job(job):
    try:
        env = dict(os.environ, PYTHONPATH=_app_dir())
        # detach from the server's session so Ctrl-C on `gitsync web` does not
        # SIGINT an in-flight push; stdout is still piped for SSE streaming
        job.proc = subprocess.Popen(job.argv, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, text=True,
                                    env=env, cwd=_app_dir(),
                                    start_new_session=True)
        try:
            for line in job.proc.stdout:
                line = _redactor().redact(line.rstrip("\n"))
                with job.cond:
                    job.lines.append(line)
                    if len(job.lines) > Job.MAX_LINES:
                        drop = len(job.lines) - Job.MAX_LINES
                        del job.lines[:drop]
                        job.line_offset += drop
                    parsed = SYNC.parse_progress_line(line)
                    if parsed:
                        d, t, st, repo = parsed
                        if t:
                            job.progress["total"] = t
                        job.progress["done"] = max(job.progress["done"], d)
                        job.progress["status"] = st
                        job.progress["repo"] = repo
                    job.cond.notify_all()
        finally:
            # close the pipe even when the read loop dies early, otherwise the
            # fd lives until the process exits (ResourceWarning in tests)
            try:
                job.proc.stdout.close()
            except (AttributeError, OSError):
                pass
        job.proc.wait()
        job.exit = job.proc.returncode
        _remember_job_result(job)
    except Exception as e:
        job.error = _redactor().redact(str(e)[:200])
        with job.cond:
            job.lines.append("error: %s" % job.error)
    finally:
        with job.cond:
            job.done = True
            job.finished = time.time()
            job.cond.notify_all()
        if job.mutating:
            try:
                _mutating_busy.release()
            except Exception:
                pass
        _audit("job %s (%s) finished: exit=%s elapsed=%ss"
               % (job.kind, job.id, job.exit,
                  round((job.finished or time.time()) - job.started, 1)))
        _redactor().reload()


def start_job(kind, argv, mutating=True):
    """returns a Job, or None if a mutating job is already running."""
    if mutating and not _mutating_busy.acquire(blocking=False):
        return None
    job = Job(kind, argv, mutating)
    with _jobs_lock:
        _jobs[job.id] = job
        if len(_jobs) > 50:                     # bound memory: drop oldest
            for old in sorted(_jobs.values(), key=lambda j: j.started)[:25]:
                if old.done:
                    _jobs.pop(old.id, None)
    try:
        threading.Thread(target=_run_job, args=(job,), daemon=True).start()
    except Exception:
        # never leak the mutex if the thread could not start
        with _jobs_lock:
            _jobs.pop(job.id, None)
        if mutating:
            try:
                _mutating_busy.release()
            except Exception:
                pass
        raise
    return job


def _engine_sync_busy():
    return SYNC.engine_busy()


# ---- compare cache, so the Repos page shows the matrix with no click ----
_CMP_CACHE = {"at": 0.0, "data": None}
_CMP_TTL = 300.0


def _remember_job_result(job):
    """keep the last compare matrix per route (and drop it when a sync ran).

    A compare is 40 repos x 4 sites of git ls-remote (~15s); caching it
    makes the Repos page instant on every revisit, and a finished sync
    invalidates it because the answer just changed.

    Keyed by route name: compare --json prints one matrix per route, and a
    single-route compare must not throw the other routes away.
    """
    if job.kind == "compare" and job.exit == 0:
        with job.cond:
            lines = list(job.lines)
        found = {}
        for line in lines:
            try:
                data = json.loads(line)
            except ValueError:
                continue
            if (isinstance(data, dict) and "repos" in data
                    and data.get("route")):
                found[data["route"]] = data
        if not found:
            return
        fresh = (time.time() - _CMP_CACHE["at"]) <= _CMP_TTL
        prev = _CMP_CACHE["data"] if fresh and isinstance(
            _CMP_CACHE["data"], dict) else {}
        prev = dict(prev)
        prev.update(found)
        _CMP_CACHE["at"] = time.time()
        _CMP_CACHE["data"] = prev
    elif job.kind in ("sync", "fix", "restore", "mirror"):
        _CMP_CACHE["at"] = 0.0
        _CMP_CACHE["data"] = None
        _invalidate("repos_list", "platforms", "hub_size")
        _drop_health_cache()


def _drop_health_cache():
    _invalidate("health")


def _drop_compare_cache():
    """a route edit changes the answer (prune_repos, filters), so the cached
    matrix is no longer the current configuration."""
    _CMP_CACHE["at"] = 0.0
    _CMP_CACHE["data"] = None
    _drop_health_cache()

def _app_dir():
    return C.APP_DIR


def _is_loopback(bind):
    try:
        return ipaddress.ip_address(bind).is_loopback
    except ValueError:
        return bind in ("localhost",)


# ---------------------------------------------------------------- validation

def _valid_name(s):
    return bool(s) and bool(_NAME_RE.match(s))


def _clean_repo_list(s):
    """comma list -> validated names; rejects anything with shell/space junk.
    Argv lists mean injection is impossible, but nonsense is still rejected."""
    out = []
    for part in (s or "").split(","):
        name = part.strip()
        if not name:
            continue
        if not _REPO_RE.match(name):
            raise ValueError("bad repo name: %r" % name[:40])
        out.append(name)
    return out


def _confined_path(path, root):
    """realpath of path if it sits inside root, else None (no traversal)."""
    try:
        full = os.path.realpath(os.path.expanduser(path))
        root_real = os.path.realpath(root)
        return full if (full == root_real
                        or full.startswith(root_real + os.sep)) else None
    except (OSError, ValueError):
        return None


def _valid_platform_url(url):
    """http(s) only, with a real host — stops the stored token being relayed
    to an arbitrary scheme/host (SSRF / confused deputy)."""
    if not url:
        return True
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    if parts.scheme not in ("http", "https"):
        return False
    if not parts.hostname:
        return False
    if parts.username or parts.password:
        return False
    return True


def _valid_local_path(path):
    """a local-folder target must be absolute-ish and not a sensitive system
    dir; confined enough to avoid clobbering / , /etc, home config, etc."""
    if not path:
        return False
    full = os.path.realpath(os.path.expanduser(path))
    if full in ("/",) or full.startswith("/etc") or \
            full.startswith("/sys") or full.startswith("/proc") or \
            full.startswith("/boot") or full == os.path.expanduser("~"):
        return False
    if _confined_path(full, C.CONFIG_DIR) == full:
        return False
    return True


def parse_repo_url(url):
    """Parse an HTTPS/HTTP git repository URL into host, owner, repo, ptype."""
    raw = (url or "").strip()
    if not raw:
        raise ValueError("repository URL is required")
    try:
        parts = urllib.parse.urlsplit(raw)
    except ValueError:
        raise ValueError("invalid URL")
    if parts.scheme not in ("http", "https"):
        raise ValueError("URL must start with http:// or https://")
    if parts.username or parts.password:
        raise ValueError("do not include credentials in the URL")
    host = (parts.hostname or "").lower()
    if not host:
        raise ValueError("URL is missing a host")
    segs = [s for s in parts.path.split("/") if s]
    if len(segs) < 2:
        raise ValueError("URL must look like https://host/owner/repo")
    repo = segs[-1]
    if repo.endswith(".git"):
        repo = repo[:-4]
    owner = "/".join(segs[:-1])
    if not repo or not owner or not re.match(r"^[A-Za-z0-9._-]{1,128}$", repo):
        raise ValueError("invalid repository name in URL")
    if ".." in segs:
        raise ValueError("invalid path in URL")
    if host == "github.com":
        ptype = "github"
    elif "gitlab" in host:
        ptype = "gitlab"
    elif host == "codeberg.org":
        ptype = "forgejo"
    elif "bitbucket" in host:
        ptype = "bitbucket"
    else:
        ptype = "forgejo"
    port_part = (":%d" % parts.port) if parts.port else ""
    base_url = "%s://%s%s" % (parts.scheme, host, port_part)
    return {
        "scheme": parts.scheme,
        "host": host,
        "base_url": base_url,
        "owner": owner,
        "repo": repo,
        "full_name": "%s/%s" % (owner, repo),
        "ptype": ptype,
    }


_COMMIT_CACHE = {}
_COMMIT_CACHE_LOCK = threading.Lock()


def _mirror_commit_info(path):
    """Return latest commit {sha, at, branch} from a bare mirror dir, or None values."""
    empty = {"sha": None, "at": None, "branch": None}
    if not path or not os.path.isdir(path):
        return empty
    try:
        head_st = os.stat(os.path.join(path, "HEAD")).st_mtime_ns
    except OSError:
        head_st = 0
    try:
        packed_st = os.stat(os.path.join(path, "packed-refs")).st_mtime_ns
    except OSError:
        packed_st = 0
    try:
        dir_st = os.stat(os.path.join(path, "refs", "heads")).st_mtime_ns
    except OSError:
        dir_st = 0
    key = (path, head_st, packed_st, dir_st)
    with _COMMIT_CACHE_LOCK:
        hit = _COMMIT_CACHE.get(key)
        if hit is not None:
            return dict(hit)
    res = dict(empty)
    try:
        r_br = subprocess.run(
            ["git", "-C", path, "symbolic-ref", "--short", "HEAD"],
            capture_output=True, text=True, timeout=5)
        if r_br.returncode == 0 and r_br.stdout.strip():
            res["branch"] = r_br.stdout.strip()
        r_log = subprocess.run(
            ["git", "-C", path, "log", "-1", "--format=%h%x00%cI"],
            capture_output=True, text=True, timeout=5)
        line = (r_log.stdout or "").strip() if r_log.returncode == 0 else ""
        if not line:
            r_ref = subprocess.run(
                ["git", "-C", path, "for-each-ref", "--count=1",
                 "--sort=-committerdate",
                 "--format=%(objectname:short)%00%(committerdate:iso-strict)%00%(refname:short)",
                 "refs/heads"],
                capture_output=True, text=True, timeout=5)
            if r_ref.returncode == 0 and r_ref.stdout.strip():
                parts = r_ref.stdout.strip().split("\x00")
                if len(parts) >= 2:
                    res["sha"] = parts[0] or None
                    res["at"] = parts[1] or None
                    if not res["branch"] and len(parts) >= 3:
                        res["branch"] = parts[2] or None
        else:
            parts = line.split("\x00")
            res["sha"] = parts[0] or None
            if len(parts) >= 2:
                res["at"] = parts[1] or None
    except Exception:
        pass
    with _COMMIT_CACHE_LOCK:
        if len(_COMMIT_CACHE) > 2048:
            _COMMIT_CACHE.clear()
        _COMMIT_CACHE[key] = dict(res)
    return res


def _archive_zip_bytes(path, repo_name):
    """Build a ZIP archive of a bare mirror's HEAD (or newest branch)."""
    if not path or not os.path.isdir(path) or not SYNC.mirror_is_valid(path):
        raise _Http(404, "repository is not mirrored in the hub yet")
    try:
        ref = "HEAD"
        if not GI.has_commits(path):
            raise _Http(409, "repository has no commits to archive")
        chk = subprocess.run(
            ["git", "-C", path, "rev-parse", "--verify", "--quiet", "HEAD"],
            capture_output=True, text=True, timeout=5)
        if chk.returncode != 0:
            refs = GI.list_refs(path).get("branches") or []
            if not refs:
                raise _Http(409, "repository has no commits to archive")
            ref = refs[0]["ref"]
        return GI.archive_bytes(path, repo_name, ref=ref, fmt="zip")
    except _Http:
        raise
    except Exception as e:
        raise _Http(500, str(e)[:120] or "could not create archive")


# ---------------------------------------------------------------- public views

def _token_state(p):
    if p.get("type") == "local":
        return "local"
    if p.get("auth") == "oauth":
        return "oauth"
    if p.get("token"):
        return "set"
    if p.get("auth") == "gh":
        return "gh"
    if p.get("auth") == "glab":
        return "glab"
    return "missing"


def _public_platform(name, p):
    res = {"name": name, "type": p.get("type", "?"),
            "enabled": bool(p.get("enabled")),
            "token_state": _token_state(p),
            "url": p.get("url", ""), "owner": p.get("owner", ""),
            "path": p.get("path", ""), "protocol": p.get("protocol", "http"),
            "ssh_port": p.get("ssh_port"),
            "ssh_key": p.get("ssh_key", ""),
            "local_mode": p.get("local_mode", "bare"),
            "local_layout": p.get("local_layout", "flat"),
            "url_template": p.get("url_template", ""),
            "user": p.get("user", ""), "ns_id": p.get("ns_id", ""),
            "affiliation": p.get("affiliation", "")}
    if p.get("type") == "github":
        try:
            plat = P.make(name, p)
            if hasattr(plat, "rate_limit_info"):
                res["rate_limit"] = plat.rate_limit_info()
        except Exception:
            pass
    return res


def _public_settings(cfg):
    """settings with notify secrets reduced to booleans — the other place raw
    webhook/telegram credentials live, so it gets the same care as platforms."""
    st = dict(cfg.get("settings") or {})
    notify = dict(st.get("notify") or {})
    st["notify"] = {
        "on": notify.get("on", "failure"),
        "events": list(notify.get("events") or []),
        "repos": list(notify.get("repos") or []),
        "discord_set": bool(notify.get("discord_webhook")),
        "slack_set": bool(notify.get("slack_webhook")),
        "telegram_set": bool(notify.get("telegram_token")
                             and notify.get("telegram_chat_id")),
        "telegram_chat_id": notify.get("telegram_chat_id", ""),
        "ntfy_set": bool(notify.get("ntfy_url")),
        "webhook_set": bool(notify.get("webhook_url")),
        "smtp_set": bool(notify.get("smtp_host") and notify.get("smtp_to")),
        # mail headers are not secrets and the UI needs them to edit a
        # configured server without retyping the password
        "smtp_host": notify.get("smtp_host", ""),
        "smtp_port": notify.get("smtp_port", 587),
        "smtp_user": notify.get("smtp_user", ""),
        "smtp_from": notify.get("smtp_from", ""),
        "smtp_to": notify.get("smtp_to", ""),
        "smtp_tls": notify.get("smtp_tls", True),
        "channels": NT.channels({"settings": st}),
        "problem": NT.problem({"settings": st}),
    }
    return st


def _route_view(cfg, r):
    paused = set(r.get("paused_targets") or [])
    return {"name": r.get("name"), "source": r.get("source"),
            "targets": list(r.get("targets") or []),
            "direction": r.get("direction") or "one-way",
            "enabled": r.get("enabled") is not False,
            "paused_targets": sorted(paused),
            "schedule": r.get("schedule"),
            "effective_schedule": C.route_schedule(cfg, r),
            "next": SYNC.next_due_text(r, cfg),
            "last_result": SYNC.last_route_result(r.get("name")),
            "include": list(r.get("include") or []),
            "exclude": list(r.get("exclude") or []),
            "include_file": r.get("include_file", ""),
            "workers": r.get("workers"), "mode": r.get("mode"),
            "auto_prune": r.get("auto_prune"),
            "effective_auto_prune": C.route_auto_prune(cfg, r),
            "mesh_conflict": r.get("mesh_conflict"),
            "effective_mode": C.route_mode(cfg, r),
            "notify_on": r.get("notify_on") or "",
            "include_forks": r.get("include_forks"),
            "skip_archived": r.get("skip_archived"),
            "skip_empty": bool(r.get("skip_empty", False)),
            "ref_include": list(r.get("ref_include") or []),
            "ref_exclude": list(r.get("ref_exclude") or []),
            "tag_include": list(r.get("tag_include") or []),
            "tag_exclude": list(r.get("tag_exclude") or []),
            "sync_lfs": bool(r.get("sync_lfs", False)),
            "sync_submodules": bool(r.get("sync_submodules", False)),
            "sync_meta": bool(r.get("sync_meta", False)),
            "sync_releases": bool(r.get("sync_releases", False)),
            "prune_repos": C.prune_targets(cfg, r)}


def _public_record(r):
    if not r:
        return None
    fails = [{"route": f.get("route"), "repo": f.get("repo"),
              "error": _redactor().redact(str(f.get("error", ""))[:200]),
              "partial": bool(f.get("partial"))}
             for f in (r.get("failures") or [])]
    per_route = {}
    for rn, rv in (r.get("per_route") or {}).items():
        if isinstance(rv, dict):
            per_route[str(rn)] = {
                "ok": int(rv.get("ok") or 0),
                "partial": int(rv.get("partial") or 0),
                "failed": int(rv.get("failed") or 0),
            }
    synced_list = r.get("synced_repos") or []
    return {"finished_at": r.get("finished_at"), "ok": r.get("ok", 0),
            "partial": r.get("partial", 0), "failed": r.get("failed", 0),
            "repos": r.get("repos", 0), "elapsed_sec": r.get("elapsed_sec"),
            "routes": r.get("routes", 0), "failures": fails,
            "dry_run": bool(r.get("dry_run")),
            # a scheduled run where no route was due still records, with
            # skipped=1: without this the dashboard read "0 OK of 0" as a
            # run that did nothing rather than "nothing was due yet"
            "skipped": r.get("skipped", 0),
            "would_change": r.get("would_change"),
            "blocked": r.get("blocked") or None,
            "error": _redactor().redact(str(r.get("error") or "")[:200]) or None,
            "pruned": int(r.get("pruned") or 0),
            "prune_failed": int(r.get("prune_failed") or 0),
            "per_route": per_route,
            "synced_repos_count": len(synced_list) if isinstance(synced_list, list) else 0}


def _probe(name, p):
    try:
        plat = P.make(name, p)
        ok, info = plat.test()
        count = None
        if ok and p.get("enabled"):
            try:
                if hasattr(plat, "repo_count"):
                    count = plat.repo_count()
                else:
                    repos = plat.list_repos()
                    count = len(repos)
                    key = "repos_list:%s:%s" % (name, C.CONFIG_FILE)
                    with _cache_lock:
                        _cache[key] = (repos, time.time())
            except Exception:
                count = None
    except Exception as e:
        ok, info, count = False, _redactor().redact(str(e)[:120]), None
    row = _public_platform(name, p)
    row.update(ok=bool(ok), info=_redactor().redact(info or ""),
               repo_count=count)
    return row


def _probe_all(cfg):
    plats = list((cfg.get("platforms") or {}).items())
    if not plats:
        return []
    rows = [None] * len(plats)
    with ThreadPoolExecutor(max_workers=max(1, len(plats))) as ex:
        futs = {ex.submit(_probe, n, p): i for i, (n, p) in enumerate(plats)}
        for f in as_completed(futs):
            rows[futs[f]] = f.result()
    return rows


def _tool_argv(kind, b):
    """(argv_after-'gitsync', mutating) for a Tools action — reuses the CLI.
    Accepts the 'doctorfix' card id as an alias for doctor --fix so the
    frontend contract can never silently drift again."""
    route = (b.get("route") or "").strip()
    if kind in ("compare", "verify"):
        # both read-only. compare --json because the last line it prints is
        # the matrix the Repos page renders; verify has no machine-readable
        # mode, so its human report streams straight to the output viewer.
        argv = [kind] + (["--json"] if kind == "compare" else [])
        return argv + (["--route", route] if route else []), False
    if kind == "doctor":
        return ["doctor"] + (["--fix"] if b.get("fix") else []), bool(b.get("fix"))
    if kind == "doctorfix":                     # alias for doctor --fix
        return ["doctor", "--fix"], True
    if kind == "fix":
        argv = ["fix"] + (["--route", route] if route else [])
        if b.get("dry_run"):
            argv.append("--dry-run")
        return argv, not b.get("dry_run")
    if kind == "prune":
        # deletion is opt-in per target and per run: the route must name the
        # target in prune_repos, and this job only ever runs from an
        # explicit click (never from the timer). "only" carries the rows
        # the operator ticked in the Repos table ("name" or "target:name"),
        # so a single dead repo no longer drags every extra with it.
        only = b.get("only") or []
        if not isinstance(only, list):
            raise ValueError("only must be a list of repo names")
        if len(only) > 500:
            raise ValueError("too many repos selected (max 500)")
        argv = ["prune"] + (["--route", route] if route else []) + ["--yes"]
        for item in only:
            name = str(item or "").strip()
            if not name:
                continue
            # a leading '-' would be read as a flag; control characters
            # would split the argv entry
            if name.startswith("-") or any(ord(c) < 32 for c in name):
                raise ValueError("invalid repo name")
            argv.append("--only=" + name)
        return argv, True
    if kind == "tokens":
        return ["tokens"], False
    if kind == "disk":
        argv = ["disk"]
        if b.get("orphans"):
            argv.append("--orphans")
        if b.get("top"):
            argv += ["--top", str(int(b["top"]))]
        return argv, False
    if kind in ("prune_orphans", "prune-orphans"):
        return ["disk", "--orphans", "--prune-orphans"], True
    if kind == "gc":
        argv = ["disk", "--gc"]
        if b.get("older_than"):
            argv += ["--older-than", str(int(b["older_than"]))]
        if b.get("aggressive"):
            argv.append("--aggressive")
        return argv, True
    if kind == "restore":
        to = (b.get("to") or "").strip()
        if not _valid_name(to.split(",")[0]):
            raise ValueError("restore needs --to PLATFORM")
        argv = ["restore", "--to", to]
        repos = _clean_repo_list(b.get("repos"))
        if repos:
            argv += ["--repos", ",".join(repos)]
        if b.get("dry_run"):
            argv.append("--dry-run")
        if b.get("prune"):
            argv.append("--prune")
        if b.get("public"):
            argv.append("--public")
        return argv, True
    if kind == "mirror":
        repos = _clean_repo_list(b.get("repos"))
        if not repos:
            raise ValueError("mirror needs at least one repo")
        argv = ["mirror"] + repos
        if b.get("src") and _valid_name(b["src"]):
            argv += ["--from", b["src"]]
        if b.get("to") and _valid_name(b["to"]):
            argv += ["--to", b["to"]]
        return argv, True
    if kind == "update":
        # reinstalls to /opt and rewrites the timer; the running web process
        # keeps its old code until it is restarted, which the card says.
        # Non-TTY subprocess needs --yes (web UI confirms via modal first).
        return ["update", "--yes"], True
    if kind == "uninstall":
        # the CLI refuses to run unattended without --yes; the web card makes
        # the operator type the word first, so the flag is earned, not assumed
        return ["uninstall", "--yes"], True
    raise ValueError("unknown tool: %s" % kind)


# ---------------------------------------------------------------- bind/port

def resolve_bind_port(cli_bind, cli_port, cfg, default_bind=None):
    """Effective (bind, port): explicit CLI flag > saved preference > default.
    Pure, so it can be unit-tested without starting a server."""
    web = (cfg.get("settings") or {}).get("web") or {}
    bind = cli_bind or web.get("bind") or default_bind or DEFAULT_BIND
    port = cli_port or web.get("port") or DEFAULT_PORT
    try:
        port = int(port)
    except (TypeError, ValueError):
        port = DEFAULT_PORT
    return bind, port


def remember_bind_port(cfg, cli_bind, cli_port):
    """persist an explicitly-chosen bind/port so `gitsync web` (bare) reuses
    it. No-op when neither flag was given (the default/saved value stands)."""
    if not cli_bind and not cli_port:
        return
    web = cfg.setdefault("settings", {}).setdefault("web", {})
    if cli_bind:
        web["bind"] = cli_bind
    if cli_port:
        try:
            web["port"] = int(cli_port)
        except (TypeError, ValueError):
            pass
    C.save_config(cfg)


def _usable_ip(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return not (a.is_loopback or a.is_unspecified or a.is_link_local
                or a.is_multicast)


def _local_ips():
    """this machine's non-loopback IPv4 addresses, best guess first."""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))            # no traffic; picks the route
        ip = s.getsockname()[0]
        s.close()
        if ip and _usable_ip(ip):
            ips.append(ip)
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None,
                                       socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and _usable_ip(ip):
                ips.append(ip)
    except Exception:
        pass
    return ips


# ================================================================ HTTP layer

def make_handler():
    class Handler(BaseHTTPRequestHandler):
        server_version = "gitsync-web"
        protocol_version = "HTTP/1.1"
        timeout = 30                          # reap half-open connections

        def log_message(self, *a):            # silence per-request stderr noise
            pass

        # ---- plumbing ----
        @property
        def _token(self):
            return self.server.token

        def _raw_body(self):
            """read the request body exactly once, whatever the handler does.

            A handler that ignores its body used to leave those bytes in the
            socket. With keep-alive on, the *next* request on that connection
            was then parsed starting with "{}", so the browser's follow-up GET
            arrived as "{}GET /index.html" and got a 501. Draining up front
            keeps one request == one read.
            """
            cached = getattr(self, "_raw_cache", None)
            if cached is not None:
                return cached
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length <= 0:
                self._raw_cache = b""
                return b""
            max_cap = (32 << 20) if self.path.split("?", 1)[0].rstrip("/") == "/api/repos/bundle" else MAX_BODY
            if length > max_cap:
                # drain the declared body so the client's send completes and
                # it reads a clean 413 (rejecting without reading desyncs the
                # connection and the client sees a reset)
                self.close_connection = True
                remaining = min(length, 64 << 20)
                while remaining > 0:
                    chunk = self.rfile.read(min(remaining, 65536))
                    if not chunk:
                        break
                    remaining -= len(chunk)
                self._raw_cache = b""
                raise _BodyTooLarge()
            self._raw_cache = self.rfile.read(length)
            return self._raw_cache

        def _body(self):
            raw = self._raw_body()
            if not raw:
                return {}
            try:
                parsed = json.loads(raw.decode("utf-8") or "{}")
            except (UnicodeDecodeError, ValueError):
                raise _BadJson()
            if not isinstance(parsed, dict):
                raise _BadJson()
            return parsed

        def _qs(self):
            if "?" not in self.path:
                return {}
            return urllib.parse.parse_qs(self.path.split("?", 1)[1])

        def _send(self, code, body_bytes, ctype, extra=None):
            try:
                extra = extra or {}
                head_only = getattr(self, "_head_only", False)
                already_enc = any(k.lower() == "content-encoding" for k in extra)
                pre_gz = extra.pop("_pre_gz", None)
                can_gz = (
                    not head_only
                    and not already_enc
                    and code == 200
                    and (ctype.startswith("text/")
                         or ctype.startswith("application/json")
                         or ctype.startswith("application/javascript"))
                    and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
                )
                use_gz = False
                if can_gz and pre_gz is not None:
                    body_bytes = pre_gz
                    use_gz = True
                elif can_gz and len(body_bytes) >= 512:
                    body_bytes = gzip.compress(body_bytes, compresslevel=5)
                    use_gz = True
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body_bytes)))
                # one Cache-Control only: a caller-supplied value wins
                # (static assets say no-cache, JSON says no-store)
                self.send_header("Cache-Control",
                                 extra.get("Cache-Control", "no-store"))
                if use_gz:
                    self.send_header("Content-Encoding", "gzip")
                if ctype.startswith(("text/", "application/json", "application/javascript")):
                    self.send_header("Vary", "Accept-Encoding")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("X-Frame-Options", "DENY")
                self.send_header("Content-Security-Policy", CSP)
                self.send_header("Referrer-Policy", "no-referrer")
                self.send_header("Permissions-Policy", PERMISSIONS_POLICY)
                for k, v in extra.items():
                    if k.lower() == "cache-control":
                        continue
                    self.send_header(k, v)
                self.end_headers()
                # HEAD must advertise the same Content-Length but send no
                # body: proxies and uptime checks probe with HEAD, and a
                # 501 there reads as "the service is broken"
                if not head_only and body_bytes:
                    self.wfile.write(body_bytes)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj).encode(), "application/json")

        def _err(self, code, msg):
            self._json({"error": msg}, code)

        # ---- auth + guards ----
        def _supplied_token(self):
            """('bearer'|'cookie'|None, value).

            A cookie carries an opaque session id, never the access token —
            see gitsync/sessions.py for why.
            """
            auth = self.headers.get("Authorization", "")
            if auth.startswith("Bearer "):
                return ("bearer", auth[7:].strip())
            for part in self.headers.get("Cookie", "").split(";"):
                part = part.strip()
                if part.startswith(SS.COOKIE_NAME + "="):
                    return ("cookie", part.split("=", 1)[1])
            return (None, "")

        def _authed(self):
            kind, tok = self._supplied_token()
            if not tok:
                return False
            if kind == "cookie":
                # server-side session: revocable, idle- and age-limited
                self._session = SS.validate(tok)
                return self._session is not None
            try:
                return hmac.compare_digest(tok.encode("utf-8"),
                                           self._token.encode("utf-8"))
            except (AttributeError, UnicodeError):
                return False

        def _trusted_proxy(self):
            """is the peer one of settings.trusted_proxies (CIDRs)?"""
            peer = self.client_address[0] if self.client_address else ""
            if not peer:
                return False
            try:
                addr = ipaddress.ip_address(peer)
            except ValueError:
                return False
            for cidr in _trusted_proxies():
                try:
                    if addr in ipaddress.ip_network(cidr, strict=False):
                        return True
                except ValueError:
                    continue
            return False

        def _client_ip(self):
            """the real client, honouring X-Forwarded-For only from a proxy."""
            try:
                peer = self.client_address[0]
            except Exception:
                return "?"
            if not self._trusted_proxy():
                return peer
            return _forwarded_ip(peer, self.headers.get("X-Forwarded-For", ""),
                                 _trusted_proxies())

        @staticmethod
        def _extract_host(raw):
            s = (raw or "").strip()
            if "://" in s:
                s = urllib.parse.urlsplit(s).netloc
            if s.startswith("["):
                end = s.find("]")
                if end > 0:
                    return s[1:end].strip().lower()
                return ""
            return s.rsplit(":", 1)[0].strip().lower() if ":" in s else s.lower()

        def _host_ok(self):
            h = self._extract_host(self.headers.get("Host", ""))
            if not h:
                return False
            allowed = ("localhost", "127.0.0.1", "::1", self.server.bind_host)
            if h in allowed or h in self.server.extra_hosts:
                return True
            try:
                ip = ipaddress.ip_address(h)
                return ip.is_loopback or ip.is_private
            except ValueError:
                if self.server.bind_host in ("0.0.0.0", "::"):
                    if h.endswith((".local", ".lan", ".home.arpa", ".internal")):
                        return True
                    if "." not in h and _NAME_RE.match(h):
                        return True
                return False

        def _guard(self, method):
            """(code, msg) on failure, else None. Host + CSRF + Origin."""
            if not self._host_ok():
                return 403, ("bad Host header (possible DNS rebinding); "
                             "add it to GITSYNC_ALLOWED_HOSTS")
            if method in ("POST", "PUT", "DELETE", "PATCH"):
                kind, _tok = self._supplied_token()
                # CSRF only threatens ambient (cookie) credentials; a Bearer
                # token is never attached automatically by a browser.
                if kind == "cookie" and \
                        self.headers.get("X-Gitsync-Request") != "1":
                    return 403, "missing CSRF header"
                origin = self.headers.get("Origin", "")
                if origin:
                    oh = self._extract_host(origin)
                    if not oh:
                        return 403, "bad Origin"
                    try:
                        ip = ipaddress.ip_address(oh)
                        if not (ip.is_loopback or ip.is_private):
                            return 403, "bad Origin"
                    except ValueError:
                        if self.server.bind_host in ("0.0.0.0", "::") and (
                                oh.endswith((".local", ".lan", ".home.arpa", ".internal"))
                                or ("." not in oh and _NAME_RE.match(oh))):
                            pass
                        elif oh not in ("localhost", self.server.bind_host) \
                                and oh not in self.server.extra_hosts:
                            return 403, "bad Origin"
            return None

        # ---- dispatch ----
        def _route(self, method):
            path = self.path.split("?", 1)[0]
            path = re.sub(r"/+$", "", path) or "/"
            self._raw_cache = None
            try:
                if method in ("POST", "PUT", "PATCH", "DELETE"):
                    self._raw_body()      # one read per request, always
                if path == "/healthz":
                    if method == "GET":
                        return self._send(200, b"ok\n", "text/plain")
                    return self._err(405, "method not allowed")
                # /metrics sits outside /api but needs the same auth: a
                # scraper sends Authorization: Bearer <web.token>
                if path.startswith("/api") or path == "/metrics":
                    is_public = ((method == "POST" and path == "/api/session")
                                 or (method == "GET" and path == "/api/auth"))
                    # the DNS-rebinding Host guard applies to EVERY request,
                    # including the public login/auth routes
                    if not self._host_ok():
                        return self._err(
                            403, "bad Host header (possible DNS rebinding); "
                                 "add it to GITSYNC_ALLOWED_HOSTS")
                    if not is_public:
                        if not self._authed():
                            if not (method == "GET" and path == "/api/session"):
                                _audit("401 %s %s from %s"
                                       % (method, path, self._client_ip()))
                            return self._err(401, "unauthorized")
                        g = self._guard(method)
                        if g:
                            _audit("guard %s %s %s from %s"
                                   % (g[0], method, path, self._client_ip()))
                            return self._err(g[0], g[1])
                    for m, rgx, fn in ROUTES:
                        if m != method:
                            continue
                        mt = rgx.match(path)
                        if mt:
                            return fn(self, **mt.groupdict())
                    return self._err(404, "no such endpoint")
                if method != "GET":
                    return self._err(405, "method not allowed")
                return self._serve_static(path)
            except _BodyTooLarge:
                return self._err(413, "request body too large")
            except _BadJson:
                return self._err(400, "invalid JSON body")
            except _Http as h:
                return self._err(h.code, h.msg)
            except Exception as e:
                _audit("500 %s %s: %s" % (method, path,
                                          _redactor().redact(str(e)[:200])))
                return self._err(500, "internal error")

        def do_GET(self):
            self._route("GET")

        def do_HEAD(self):
            # same headers as GET, no body — see _send()
            self._head_only = True
            try:
                self._route("GET")
            finally:
                self._head_only = False

        def do_POST(self):
            self._route("POST")

        def do_PUT(self):
            self._route("PUT")

        def do_DELETE(self):
            self._route("DELETE")

        # ---- static ----
        def _serve_static(self, path):
            if path in ("/", ""):
                path = "/index.html"
            root = os.path.realpath(WEBUI_DIR)
            clean = os.path.normpath(path).lstrip("/\\")
            full = os.path.realpath(os.path.join(root, clean))
            if full != root and not full.startswith(root + os.sep):
                return self._err(403, "forbidden")
            try:
                st = os.stat(full)
                is_file = os.path.isfile(full)
            except OSError:
                is_file = False
                st = None
            if not is_file:
                # a browser navigation gets a page; fetch()/curl still gets
                # the JSON error (they do not ask for text/html)
                accept = self.headers.get("Accept") or ""
                if "text/html" in accept:
                    return self._send(
                        404,
                        _NOT_FOUND_HTML.replace("__PATH__",
                                                html.escape(path)).encode(),
                        "text/html; charset=utf-8")
                return self._err(404, "not found")
            cache_key = (full, st.st_mtime_ns, st.st_size)
            with _static_cache_lock:
                cached = _static_cache.get(cache_key)
            if cached is None:
                ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
                if ctype.startswith("text/") or ctype in ("application/javascript",):
                    ctype += "; charset=utf-8"
                with open(full, "rb") as f:
                    body = f.read()
                etag = '"%s"' % hashlib.sha256(body).hexdigest()[:16]
                gz_body = (gzip.compress(body, compresslevel=6)
                           if len(body) >= 512 and (
                               ctype.startswith("text/")
                               or ctype.startswith("application/javascript")
                               or ctype.startswith("application/json"))
                           else None)
                cached = (body, gz_body, etag, ctype)
                with _static_cache_lock:
                    if len(_static_cache) > 64:
                        _static_cache.clear()
                    _static_cache[cache_key] = cached
            body, gz_body, etag, ctype = cached
            inm = (self.headers.get("If-None-Match") or "").strip()
            if inm and (inm == etag or etag in [x.strip() for x in inm.split(",")]):
                self._send(304, b"", ctype, {"Cache-Control": "no-cache", "ETag": etag})
                return
            extra = {"Cache-Control": "no-cache", "ETag": etag}
            if gz_body is not None:
                extra["_pre_gz"] = gz_body
            self._send(200, body, ctype, extra)

        # ---- SSE ----
        def _sse(self, job):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no")   # defeat proxy buffer
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            try:
                self.connection.settimeout(90)
            except OSError:
                pass

            def send(obj):
                try:
                    self.wfile.write(
                        ("data: " + json.dumps(obj) + "\n\n").encode())
                    self.wfile.flush()
                    return True
                except (socket.timeout, OSError):
                    return False     # stalled/closed client: drop it

            # snapshot under the lock, write OUTSIDE it — otherwise a slow
            # reader blocks the producer, the subprocess stdout pipe fills,
            # and every mutating job wedges on the mutex until restart
            sent = 0
            while True:
                with job.cond:
                    start_idx = max(0, sent - job.line_offset)
                    lines = job.lines[start_idx:]
                    sent = job.line_offset + len(job.lines)
                    snap = dict(job.progress)
                    done, ex, er = job.done, job.exit, job.error
                    el = round((job.finished or time.time()) - job.started, 1)
                for line in lines:
                    if not send({"line": line}):
                        return
                if not send({"progress": snap, "done": done, "exit": ex,
                             "error": _redactor().redact(er) if er else None,
                             "elapsed": el}):
                    return
                if done:
                    break
                with job.cond:
                    if not job.cond.wait(timeout=15):
                        if not send({"ping": True}):
                            return

    return Handler


class _BodyTooLarge(Exception):
    pass


class _BadJson(Exception):
    pass


# ---------------------------------------------------------------- endpoint handlers
# module level (not closures in make_handler) so each is reachable/testable;
# they talk to the request only through `handler` and read server state via
# handler.server.

def h_healthz(handler):
    handler._send(200, b"ok\n", "text/plain")


def h_auth_info(handler):
    a = get_auth()
    authed = handler._authed()
    handler._json({"password_set": bool(a),
                   # the username is only revealed to an authenticated caller
                   "username": a.get("username") if (a and authed) else "",
                   "token_login": True})


def h_login(handler):
    b = handler._body()
    ip = handler._client_ip()
    secure = "; Secure" if _is_https(handler) else ""
    if "username" in b or "password" in b:
        if not get_auth():
            return handler._err(400, "password sign-in is not set up; "
                                     "use the access token")
        key = "%s|%s" % (ip, b.get("username", ""))
        if _pw_throttle.locked(key):
            _audit("429 password login locked from %s" % ip)
            return handler._err(429, "too many attempts — wait a minute")
        if check_password(b.get("username", ""), b.get("password", "")):
            _pw_throttle.reset(key)
            return _session_reply(handler, ip, secure)
        _pw_throttle.fail(key)
        time.sleep(0.25)                     # slow online guessing
        _audit("401 bad password for '%s' from %s" % (b.get("username"), ip))
        return handler._err(401, "invalid username or password")
    tok = b.get("token")
    if tok is not None and not isinstance(tok, str):
        return handler._err(400, "invalid token")
    tok = (tok or "").strip()
    if _tok_throttle.locked(ip):
        return handler._err(429, "too many attempts — wait a minute")
    if tok and hmac.compare_digest(tok.encode("utf-8"),
                                   handler._token.encode("utf-8")):
        _tok_throttle.reset(ip)
        return _session_reply(handler, ip, secure)
    _tok_throttle.fail(ip)
    return handler._err(401, "invalid token")


def _is_https(handler):
    """did this request arrive over TLS?

    ``X-Forwarded-Proto`` is client-controlled, so it is believed only from a
    configured trusted proxy; otherwise a plain-HTTP client could trick the
    server into sending a ``Secure`` cookie the browser would then never
    return (harmless, but it makes sign-in look broken).
    """
    try:
        if getattr(handler.server, "ssl_context", None) is not None:
            return True
        if handler._trusted_proxy():
            return handler.headers.get("X-Forwarded-Proto", "").lower() == "https"
    except Exception:
        pass
    return False


def _cookie(sid, secure):
    return ("%s=%s; Path=/; HttpOnly; SameSite=Strict; Max-Age=%d%s"
            % (SS.COOKIE_NAME, sid, SS.ABSOLUTE_SECONDS, secure))


def _expire_cookie():
    return ("%s=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
            % SS.COOKIE_NAME)


def _session_reply(handler, ip, secure):
    """create a server-side session and hand back only its opaque id."""
    sid = SS.create(ip=ip, ua=handler.headers.get("User-Agent", ""))
    return handler._send(200, b'{"ok":true}', "application/json",
                         {"Set-Cookie": _cookie(sid, secure)})


def h_logout(handler):
    """sign this browser out (the session id stops working immediately)."""
    kind, sid = handler._supplied_token()
    if kind == "cookie":
        SS.revoke(sid)
    _audit("signed out from %s" % handler._client_ip())
    return handler._send(200, b'{"ok":true}', "application/json",
                         {"Set-Cookie": _expire_cookie()})


def _stale_state(cfg, last, last_ok):
    """is a sync overdue? {"stale": bool, "age_hours": n, "every_hours": n}.

    Docker and a freshly-installed host both look healthy while nothing has
    ever synced. Two missed cycles (or none ever, when a schedule is set) is
    the point where the dashboard should say so in red instead of showing a
    calm "—".
    """
    if not C.has_runnable_routes(cfg):
        return {"stale": False, "age_hours": None, "every_hours": None,
                "reason": "no runnable routes"}
    # keep the banner in step with the "Timer:" label, which shows the global
    # setting; route-level overrides are already reflected in the routes tab
    every = C.SCHEDULE_HOURS.get(C.setting(cfg, "schedule", "hourly"))
    if not every:
        return {"stale": False, "age_hours": None, "every_hours": None,
                "reason": "schedule off"}
    if not last:
        return {"stale": True, "age_hours": None, "every_hours": every,
                "reason": "no successful sync yet"}
    try:
        when = datetime.strptime(last.get("finished_at"),
                                 "%Y-%m-%d %H:%M:%S")
    except (TypeError, ValueError):
        return {"stale": False, "age_hours": None, "every_hours": every,
                "reason": "unknown last run"}
    age = (datetime.now() - when).total_seconds() / 3600.0
    stale = age > 2 * every
    part, fail = last.get("partial") or 0, last.get("failed") or 0
    reason = "nothing synced for %s" % _ago(age)
    if not stale and last_ok is None and (part or fail):
        reason = "last sync had %d partial and %d failed repo(s)" % (part, fail)
    return {"stale": stale, "age_hours": round(age, 2),
            "every_hours": every, "partial": part, "failed": fail,
            "reason": reason}


def _ago(hours):
    if hours < 1:
        return "%d min ago" % max(1, int(hours * 60))
    if hours < 48:
        return "%d h ago" % int(hours)
    return "%d days ago" % int(hours / 24)


def h_sessions_list(handler):
    handler._json({"sessions": SS.active(), "idle_seconds": SS.IDLE_SECONDS,
                   "absolute_seconds": SS.ABSOLUTE_SECONDS})


def h_sessions_revoke_all(handler):
    n = SS.revoke_all()
    _audit("signed out everywhere (%d session(s)) from %s"
           % (n, handler._client_ip()))
    return handler._send(200,
                         json.dumps({"ok": True, "revoked": n}).encode(),
                         "application/json",
                         {"Set-Cookie": _expire_cookie()})


def h_session(handler):
    handler._json({"authed": True, "version": __version__})


def h_set_password(handler):
    """set or clear the password, revoking every existing session.

    Changing a credential has to invalidate what was issued under the old
    one, so all sessions are dropped. The browser that made the change gets
    a brand-new session straight away (it just proved it is the operator),
    while every other browser is signed out — which is the point.
    """
    b = handler._body()
    if b.get("disable"):
        clear_password()
        # a cookie minted under the old password must not survive it
        n = SS.revoke_all()
        _audit("web password disabled, %d session(s) revoked" % n)
        return _password_reply(handler, {
            "ok": True, "password_set": False, "revoked": n,
            "message": "password sign-in disabled; signed out everywhere"})
    try:
        set_password(b.get("username", ""), b.get("password", ""))
    except ValueError as e:
        return handler._err(400, str(e))
    n = SS.revoke_all()
    _audit("web password set for '%s', %d session(s) revoked"
           % (b.get("username") or "", n))
    return _password_reply(handler, {
        "ok": True, "password_set": True, "revoked": n,
        "message": "password set — every other browser was signed out"})


def _password_reply(handler, body):
    """JSON reply that keeps the *calling* browser signed in after a revoke."""
    kind, _sid = handler._supplied_token()
    secure = "; Secure" if _is_https(handler) else ""
    if kind == "cookie":
        sid = SS.create(ip=handler._client_ip(),
                        ua=handler.headers.get("User-Agent", ""))
        return handler._send(200, json.dumps(body).encode(),
                             "application/json",
                             {"Set-Cookie": _cookie(sid, secure)})
    handler._json(body)


def _status_payload(handler):
    """the dict behind /api/status (and /metrics). Cached probes only."""
    cfg = C.load_config()
    recs = SYNC.last_records(60)
    last = recs[-1] if recs else None
    # a skipped timer tick writes a 0-repo record: it must not make a stalled
    # sync look fresh. Staleness tracks the last run that actually did work.
    last_real = None
    for rec in reversed(recs):
        if (rec.get("ok") or rec.get("repos")) and not rec.get("dry_run"):
            last_real = rec
            break
    last_ok = None
    for rec in reversed(recs):
        if rec.get("ok") and not (rec.get("failed") or 0) \
                and not (rec.get("partial") or 0) and not rec.get("dry_run"):
            last_ok = rec
            break
    syncing = bool(_current_sync and not _current_sync.done) or _engine_sync_busy()
    return {
        "version": __version__,
        "syncing": syncing,
        "paused": bool(C.setting(cfg, "paused", False)),
        "schedule": C.setting(cfg, "schedule", "hourly"),
        "scheduler": _cached_scheduler(),
        "next_run": _cached_next_run(),
        "config_file": C.CONFIG_FILE, "mirror_dir": C.MIRROR_DIR,
        "log_file": C.log_file(), "bind": handler.server.bind_host,
        "port": handler.server.port,
        "last_run": _public_record(last) if last else None,
        "last_ok_run": _public_record(last_ok) if last_ok else None,
        "stale": _stale_state(cfg, last_real, last_ok),
        "has_runnable_routes": C.has_runnable_routes(cfg),
        "counts": {"platforms": len(cfg.get("platforms") or {}),
                   "routes": len(C.routes(cfg))},
    }


def h_status(handler):
    handler._json(_status_payload(handler))


def _epoch(stamp):
    """'2026-11-13 06:10:53' (local clock) -> seconds since 1970-01-01."""
    try:
        return float((datetime.strptime(str(stamp), "%Y-%m-%d %H:%M:%S")
                      - datetime(1970, 1, 1)).total_seconds())
    except (TypeError, ValueError):
        return None


def _num(value):
    if value is None:
        return "NaN"
    try:
        return repr(float(value)) if value != int(value) else str(int(value))
    except (TypeError, ValueError):
        return "NaN"


def _metric_label(text):
    return str(text).replace("\\", "\\\\").replace('"', '\\"').replace(
        "\n", "\\n")


def h_metrics(handler):
    """Prometheus text format — the format every monitoring stack speaks.

    Auth is the same as every other endpoint (Bearer token or a session
    cookie); Prometheus sends ``Authorization: Bearer <web.token>``. Every
    value here is either cached or a small file read, because a scraper polls
    this every 15s and a scrape must never shell out to git.
    """
    s = _status_payload(handler)
    last = s.get("last_run") or {}
    ok_run = s.get("last_ok_run") or {}
    disk = _cached("hub_size", 60, lambda: _safe(_hub_totals,
                                                {"mirrors": 0, "bytes": 0}),
                   {"mirrors": 0, "bytes": 0})
    lines = []

    def m(name, kind, help_text, value, labels=None):
        if not any(l.startswith("# HELP " + name + " ") for l in lines):
            lines.append("# HELP %s %s" % (name, help_text))
            lines.append("# TYPE %s %s" % (name, kind))
        label = ""
        if labels:
            label = "{%s}" % ",".join('%s="%s"' % (k, _metric_label(v))
                                      for k, v in labels)
        lines.append("%s%s %s" % (name, label, _num(value)))

    m("gitsync_up", "gauge", "1 while the web UI is answering.", 1)
    m("gitsync_info", "gauge", "Build information.", 1,
      [("version", s["version"])])
    m("gitsync_paused", "gauge", "1 when background syncing is paused.",
      1 if s["paused"] else 0)
    m("gitsync_syncing", "gauge", "1 while a sync is running.",
      1 if s["syncing"] else 0)
    m("gitsync_stale", "gauge",
      "1 when no successful sync has run within 2x the schedule.",
      1 if (s.get("stale") or {}).get("stale") else 0)
    m("gitsync_platforms", "gauge", "Configured platforms.",
      s["counts"]["platforms"])
    m("gitsync_routes", "gauge", "Configured routes.", s["counts"]["routes"])
    m("gitsync_sessions_active", "gauge", "Live web sessions.",
      _safe(SS.count, 0))
    m("gitsync_hub_mirrors", "gauge", "Bare mirrors in the hub.",
      disk.get("mirrors", 0))
    m("gitsync_hub_bytes", "gauge", "Size of the mirror hub in bytes.",
      disk.get("bytes", 0))

    if last:
        m("gitsync_last_run_timestamp_seconds", "gauge",
          "When the last run finished (local clock).",
          _epoch(last.get("finished_at")))
        m("gitsync_last_run_ok", "gauge",
          "1 when the last run finished with no failures or partials.",
          1 if not (last.get("failed") or last.get("partial")) else 0)
        m("gitsync_last_run_repos", "gauge", "Repos seen by the last run.",
          last.get("repos", 0))
        m("gitsync_last_run_synced", "gauge", "Repos synced by the last run.",
          last.get("ok", 0))
        m("gitsync_last_run_failed", "gauge", "Repos that failed last run.",
          last.get("failed", 0))
        m("gitsync_last_run_seconds", "gauge",
          "Wall-clock duration of the last run.",
          last.get("elapsed_sec"))
    if ok_run:
        m("gitsync_last_success_timestamp_seconds", "gauge",
          "When a run last finished with zero failures.",
          _epoch(ok_run.get("finished_at")))

    body = ("\n".join(lines) + "\n").encode("utf-8")
    handler._send(200, body, "text/plain; version=0.0.4; charset=utf-8")


def _hub_totals():
    rows = DK.mirrors()
    return {"mirrors": len(rows), "bytes": sum(r[2] for r in rows)}


_device_flow_lock = threading.Lock()
_active_device_flows = {}
MAX_ACTIVE_DEVICE_FLOWS = 25


def h_pause(handler):
    b = handler._body()
    requested_paused = b.get("paused")

    def do(cfg):
        paused = requested_paused
        if paused is None:
            paused = not C.setting(cfg, "paused", False)
        cfg.setdefault("settings", {})["paused"] = bool(paused)
        return {"ok": True, "paused": bool(paused)}

    payload, code = _locked(do)
    if code == 200:
        _audit("sync %s globally" % ("paused" if payload["paused"] else "resumed"))
    handler._json(payload, code)


def h_github_device_start(handler):
    try:
        init_data = P.github_device_flow_start()
    except Exception as e:
        return handler._err(502, "failed to initiate GitHub device flow: %s" % str(e)[:160])

    if not isinstance(init_data, dict) or "device_code" not in init_data or "user_code" not in init_data:
        return handler._err(502, "invalid response from GitHub device authorization")

    flow_id = secrets.token_hex(16)
    now = time.time()
    with _device_flow_lock:
        expired = [fid for fid, f in _active_device_flows.items() if now - f.get("created_at", 0) > 900]
        for fid in expired:
            _active_device_flows.pop(fid, None)

        if len(_active_device_flows) >= MAX_ACTIVE_DEVICE_FLOWS:
            oldest_fid = min(_active_device_flows.keys(), key=lambda k: _active_device_flows[k].get("created_at", 0))
            _active_device_flows.pop(oldest_fid, None)

        _active_device_flows[flow_id] = {
            "device_code": init_data["device_code"],
            "user_code": init_data["user_code"],
            "verification_uri": init_data.get("verification_uri", "https://github.com/login/device"),
            "expires_in": init_data.get("expires_in", 900),
            "interval": int(init_data.get("interval", 5)),
            "created_at": now,
            "last_poll_at": 0.0,
        }

    handler._json({
        "flow_id": flow_id,
        "user_code": init_data["user_code"],
        "verification_uri": init_data.get("verification_uri", "https://github.com/login/device"),
        "expires_in": init_data.get("expires_in", 900),
        "interval": int(init_data.get("interval", 5)),
    })


def h_github_device_poll(handler):
    b = handler._body()
    flow_id = b.get("flow_id")
    with _device_flow_lock:
        flow = _active_device_flows.get(flow_id)
        if not flow:
            return handler._err(404, "flow not found or expired")

        now = time.time()
        min_interval = flow.get("interval", 5)
        last_poll = flow.get("last_poll_at", 0.0)
        if now - last_poll < (min_interval - 0.5):
            return handler._json({"status": "slow_down", "interval": min_interval})

        flow["last_poll_at"] = now
        device_code = flow["device_code"]

    res = P.github_device_flow_poll(device_code)
    status = res.get("status")

    if status == "ok":
        token = res["token"]
        raw_name = (b.get("platform_name") or "").strip()

        temp_plat = P.GitHubPlatform("temp", {"token": token, "auth": "oauth"})
        username = temp_plat.user() or ""

        def do(cfg):
            plats = cfg.setdefault("platforms", {})
            if raw_name:
                plat_name = raw_name
                if not _valid_name(plat_name):
                    raise _Http(400, "invalid platform name")
                if plat_name in plats and plats[plat_name].get("type") != "github":
                    raise _Http(409, "platform '%s' exists and is not github" % plat_name)
            else:
                if "github" not in plats:
                    plat_name = "github"
                elif username and ("github-" + username) not in plats:
                    plat_name = "github-" + username
                else:
                    idx = 2
                    while ("github-%d" % idx) in plats:
                        idx += 1
                    plat_name = "github-%d" % idx

            pcfg = plats.get(plat_name) or {"type": "github"}
            pcfg["type"] = "github"
            pcfg["enabled"] = True
            pcfg["token"] = token
            pcfg["auth"] = "oauth"
            if username:
                pcfg["owner"] = username
            plats[plat_name] = pcfg
            return {
                "status": "ok",
                "user": username,
                "platform": plat_name,
                "message": "Connected to GitHub as @%s" % (username or plat_name),
            }

        payload, code = _locked(do)
        if code != 200:
            return handler._json(payload, code)

        with _device_flow_lock:
            _active_device_flows.pop(flow_id, None)

        _redactor().reload()
        _audit("web: connected GitHub platform '%s' as @%s via device flow" % (payload["platform"], username))
        return handler._json(payload)

    elif status == "slow_down":
        with _device_flow_lock:
            if flow_id in _active_device_flows:
                curr_int = _active_device_flows[flow_id].get("interval", 5)
                new_int = res.get("interval") or (curr_int + 5)
                _active_device_flows[flow_id]["interval"] = new_int
            else:
                new_int = res.get("interval", 10)
        return handler._json({"status": "slow_down", "interval": new_int})

    elif status == "pending":
        return handler._json({"status": "pending"})

    elif status == "expired":
        with _device_flow_lock:
            _active_device_flows.pop(flow_id, None)
        return handler._json({"status": "expired", "error": res.get("error", "authorization expired")})

    else:
        return handler._json({"status": "error", "error": res.get("error", "authorization failed")})


def h_platforms(handler):
    qs = handler._qs()
    cfg = C.load_config()
    if (qs.get("probe") or [None])[0] == "0":
        rows = [_public_platform(n, p)
                for n, p in (cfg.get("platforms") or {}).items()]
        return handler._json({"platforms": rows})
    force = (qs.get("refresh") or [None])[0] == "1"
    rows, refreshing = _cached_swr(
        "platforms", 60, lambda: _probe_all(C.load_config()), [],
        force=force, persist=True)
    handler._json({"platforms": rows, "refreshing": bool(refreshing)})


def h_platform_add(handler):
    b = handler._body()
    name = (b.get("name") or "").strip()
    ptype = (b.get("type") or "").strip()
    if not _valid_name(name):
        raise _Http(400, "invalid platform name")
    if ptype not in C.PLATFORM_TYPES:
        raise _Http(400, "unknown platform type")
    if not _valid_platform_url(b.get("url", "")):
        raise _Http(400, "url must be http(s) with a bare host")
    if b.get("url_template"):
        ut = str(b.get("url_template")).strip()
        if ut.startswith("-") or ut.lower().startswith("ext::") or any(ord(c) < 32 for c in ut):
            raise _Http(400, "invalid url_template")
    if ptype == "local":
        if not _valid_local_path(b.get("path", "")):
            raise _Http(400, "local path must be a writable, non-system folder")

    def do(cfg):
        if name in (cfg.get("platforms") or {}):
            raise _Http(400, "platform '%s' already exists" % name)
        spec = C.platform_template(
            ptype, name, url=b.get("url"), token=b.get("token"),
            owner=b.get("owner"), path=b.get("path"),
            protocol=b.get("protocol"), ssh_port=b.get("ssh_port"))
        if b.get("url_template"):
            spec["url_template"] = b["url_template"]
        if b.get("user"):
            spec["user"] = b["user"]
        if b.get("ns_id"):
            spec["ns_id"] = b["ns_id"]
        if b.get("affiliation"):
            spec["affiliation"] = b["affiliation"]
        if b.get("ssh_key") and not any(ord(c) < 32 for c in str(b["ssh_key"])):
            spec["ssh_key"] = str(b["ssh_key"]).strip()
        if ptype == "local" and b.get("local_mode") in ("bare", "working"):
            spec["local_mode"] = b["local_mode"]
        if ptype == "local" and b.get("local_layout") in ("flat", "category", "owner"):
            spec["local_layout"] = b["local_layout"]
        C.add_platform(cfg, name, spec)
        _audit("platform added: %s (%s)" % (name, ptype))
        return {"ok": True, "platform": _public_platform(name, spec)}

    payload, code = _locked(do)
    if code != 200:
        return handler._json(payload, code)
    _redactor().reload()
    _invalidate("platforms", "health")
    ok, info = False, ""
    try:
        ok, info = P.make(name, C.load_config()["platforms"][name]).test()
    except Exception as e:
        info = str(e)[:120]
    handler._json({"ok": True, "platform": payload["platform"],
                   "test": {"ok": bool(ok),
                            "info": _redactor().redact(info or "")}}, 201)


def h_platform_edit(handler, name):
    if not _valid_name(name):
        raise _Http(400, "invalid platform name")
    b = handler._body()

    def do(cfg):
        p = (cfg.get("platforms") or {}).get(name)
        if not p:
            raise _Http(404, "no such platform")
        if p.get("type") == "local":
            if b.get("path"):
                if not _valid_local_path(b["path"]):
                    raise _Http(400, "invalid local path")
                p["path"] = os.path.expanduser(b["path"])
            if b.get("local_mode") in ("bare", "working"):
                p["local_mode"] = b["local_mode"]
            if b.get("local_layout") in ("flat", "category", "owner"):
                p["local_layout"] = b["local_layout"]
        else:
            if b.get("url") is not None and b["url"] != "":
                if not _valid_platform_url(b["url"]):
                    raise _Http(400, "url must be http(s) with a bare host")
            # token is write-only: an empty/absent field means "keep it"
            if (b.get("token") or "").strip():
                p["token"] = b["token"].strip()
            for f in ("url", "owner", "protocol", "ns_id", "affiliation",
                      "url_template", "user", "ssh_key"):
                if b.get(f):
                    val = str(b[f]).strip()
                    if any(ord(c) < 32 for c in val):
                        raise _Http(400, "invalid characters in %s" % f)
                    p[f] = val
                elif f in b and b[f] == "":        # explicit clear
                    p.pop(f, None)
            if b.get("ssh_port") is not None:
                try:
                    p["ssh_port"] = int(b["ssh_port"])
                except (TypeError, ValueError):
                    raise _Http(400, "ssh_port must be a number")
            if p.get("type") == "github" and not p.get("token"):
                p["auth"] = "gh"
        if "enabled" in b:
            p["enabled"] = bool(b["enabled"])
        _audit("platform edited: %s" % name)
        return {"ok": True, "platform": _public_platform(name, p)}

    payload, code = _locked(do)
    if code != 200:
        return handler._json(payload, code)
    _redactor().reload()
    _invalidate("platforms", "health")
    handler._json(payload)


def h_platform_delete(handler, name):
    force = (handler._qs().get("force") or [None])[0] == "1"

    def do(cfg):
        err = C.remove_platform(cfg, name, force=force)
        if err:
            if not force and C.platform_used_by(cfg, name):
                raise _Http(409, "%s — re-run with force=1 to remove anyway"
                            % err)
            raise _Http(400, err)
        _audit("platform removed: %s" % name)
        return {"ok": True}

    payload, code = _locked(do)
    _redactor().reload()
    _invalidate("platforms", "health")
    handler._json(payload, code)


def h_platform_test(handler, name):
    cfg = C.load_config()
    p = (cfg.get("platforms") or {}).get(name)
    if not p:
        return handler._err(404, "no such platform")
    try:
        ok, info = P.make(name, p).test()
    except Exception as e:
        ok, info = False, str(e)[:120]
    _invalidate("platforms", "health")
    handler._json({"ok": bool(ok), "info": _redactor().redact(info or "")})


def h_platform_toggle(handler, name):
    def do(cfg):
        p = (cfg.get("platforms") or {}).get(name)
        if not p:
            raise _Http(404, "no such platform")
        p["enabled"] = not bool(p.get("enabled"))
        _audit("platform %s: %s" % (name, "enabled" if p["enabled"]
                                    else "disabled"))
        return {"ok": True, "enabled": p["enabled"]}

    payload, code = _locked(do)
    _invalidate("platforms", "health")
    handler._json(payload, code)


def h_repos(handler):
    cfg = C.load_config()
    qs = handler._qs()
    name = (qs.get("platform") or [None])[0]
    if not name:
        routes = C.routes(cfg)
        name = routes[0]["source"] if routes else None
    if not name:
        return handler._err(400, "no platform to list")
    p = C.platform(cfg, name)
    if not p:
        return handler._err(404, "no such platform: %s" % name)
    refresh = (qs.get("refresh") or [None])[0] == "1"
    cache_key = "repos_list:%s:%s" % (name, C.CONFIG_FILE)
    now = time.time()
    repos = None
    if not refresh:
        with _cache_lock:
            hit = _cache.get(cache_key)
            if hit and hit[1] and (now - hit[1]) < 60:
                repos = hit[0]
    if repos is None:
        try:
            repos = P.make(name, p).list_repos()
        except Exception as e:
            return handler._err(502, "cannot list %s: %s"
                                % (name, _redactor().redact(str(e)[:160])))
        with _cache_lock:
            _cache[cache_key] = (repos, time.time())
    q = (qs.get("q") or [""])[0].lower()
    forks = (qs.get("forks") or [None])[0] == "1"
    ptype = p.get("type")
    out = []
    categories = set()
    for _rn, _rm in (cfg.get("repo_meta") or {}).items():
        if isinstance(_rm, dict) and (_rm.get("category") or "").strip():
            categories.add(str(_rm["category"]).strip())
    mirrored_paths = []
    for r in repos:
        if not forks and r.get("fork"):
            continue
        if q and q not in r["name"].lower():
            continue
        rm = C.repo_meta(cfg, r["name"])
        cat = rm.get("category") or r.get("category") or ""
        if cat:
            categories.add(cat)
        # mirrors live at mirrors/{type}/{hub_rel(id)}.git now, so a
        # name+".git" check against the hub root missed every current mirror
        try:
            mpath = SYNC.find_hub_mirror(cfg, name, r, ptype)
            mirrored = bool(mpath) and os.path.isdir(mpath)
        except Exception:
            mpath = ""
            mirrored = False
        inspect_path = mpath if mirrored else ""
        if not inspect_path and ptype == "local" and not r.get("empty"):
            cand_l = r.get("clone_url") or ""
            if not cand_l:
                try:
                    cand_l = plat.repo_url(r)
                except Exception:
                    cand_l = ""
            if cand_l and os.path.isdir(cand_l):
                inspect_path = cand_l
        item = {"name": r["name"], "id": r.get("id") or r["name"],
                "private": bool(r.get("private")),
                "fork": bool(r.get("fork")),
                "archived": bool(r.get("archived")),
                "description": r.get("description") or "",
                "default_branch": r.get("default_branch") or "",
                "working": bool(r.get("working")),
                "dirty": bool(r.get("dirty")),
                "category": cat,
                "paused": bool(rm.get("paused", False)),
                "mirrored": mirrored,
                "local_ready": bool(inspect_path and not mirrored),
                "last_commit": None,
                "last_commit_at": None}
        out.append(item)
        if inspect_path:
            mirrored_paths.append((item, inspect_path))
    if mirrored_paths:
        def _fill_commit(pair):
            item, mpath = pair
            ci = _mirror_commit_info(mpath)
            item["last_commit"] = ci.get("sha")
            item["last_commit_at"] = ci.get("at")
            if ci.get("branch") and not item["default_branch"]:
                item["default_branch"] = ci["branch"]
        with ThreadPoolExecutor(max_workers=min(8, len(mirrored_paths))) as ex:
            list(ex.map(_fill_commit, mirrored_paths))
    out.sort(key=lambda r: r["name"].lower())
    # the platform type travels with the list: the dashboard prints "local
    # folder" instead of "not mirrored" for a local path, which has no hub
    # mirror by design
    handler._json({"platform": name, "type": ptype, "repos": out,
                   "categories": sorted(categories, key=str.lower)})


def _resolve_hub_repo(cfg, platform, repo, require_hub=True):
    """Validate (platform, repo) and resolve (plat, p, repo_obj, hub_path, hub_ok, working_dir)."""
    if not _valid_name(platform):
        raise _Http(400, "invalid platform name")
    if not repo or not re.match(r"^[A-Za-z0-9._-]{1,128}$", repo):
        raise _Http(400, "invalid repository name")
    p = C.platform(cfg, platform)
    if not p:
        raise _Http(404, "no such platform: %s" % platform)
    ptype = p.get("type")
    plat = P.make(platform, p)
    repo_obj = None
    cache_key = "repos_list:%s:%s" % (platform, C.CONFIG_FILE)
    with _cache_lock:
        hit = _cache.get(cache_key)
    repos_cached = hit[0] if (hit and hit[0] is not None and time.time() - hit[1] < 60) else None
    if repos_cached is None and ptype != "generic":
        try:
            repos_cached = plat.list_repos()
            with _cache_lock:
                _cache[cache_key] = (repos_cached, time.time())
        except Exception:
            repos_cached = hit[0] if hit else None
    if repos_cached:
        for cand in repos_cached:
            if cand.get("name") == repo:
                repo_obj = dict(cand)
                break
    if repo_obj is None:
        repo_obj = {"name": repo, "id": repo}
    rm = C.repo_meta(cfg, repo)
    if rm.get("category") and not repo_obj.get("category"):
        repo_obj["category"] = rm["category"]
    mpath = SYNC.find_hub_mirror(cfg, platform, repo_obj, ptype) or SYNC.mirror_path(repo_obj, ptype)
    if not mpath or _confined_path(mpath, C.MIRROR_DIR) != os.path.realpath(mpath):
        raise _Http(403, "forbidden mirror path")
    working_dir = ""
    if ptype == "local" and (p.get("local_mode") or "bare") == "working":
        cand_w = plat.repo_url(repo_obj)
        if os.path.isdir(os.path.join(cand_w, ".git")):
            working_dir = cand_w
    hub_ok = os.path.isdir(mpath) and SYNC.mirror_is_valid(mpath)
    if not hub_ok and ptype == "local":
        # Local bare or working folders can be inspected directly when no hub mirror exists yet
        cand_local = plat.repo_url(repo_obj)
        if os.path.isdir(cand_local) and (P.LocalPlatform._is_bare_git_dir(cand_local)
                                          or os.path.isdir(os.path.join(cand_local, ".git"))):
            mpath = cand_local
            hub_ok = True
    if require_hub and not hub_ok:
        raise _Http(404, "repository '%s' is not mirrored in the local hub yet — click Sync first" % repo)
    return plat, p, repo_obj, mpath, hub_ok, working_dir


def h_repo_archive(handler):
    """Download a repository snapshot as .zip or .tar.gz for any ref."""
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    ref = (qs.get("ref") or ["HEAD"])[0].strip() or "HEAD"
    fmt = (qs.get("format") or ["zip"])[0].strip().lower() or "zip"
    if fmt not in ("zip", "tar.gz"):
        raise _Http(400, "format must be zip or tar.gz")
    _plat, _pcfg, _robj, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        data = GI.archive_bytes(mpath, repo, ref=ref, fmt=fmt)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(409, str(e))
    _audit("archive downloaded: %s/%s (%s, %s) from %s"
           % (platform, repo, ref, fmt, handler._client_ip()))
    ext = "zip" if fmt == "zip" else "tar.gz"
    ctype = "application/zip" if fmt == "zip" else "application/gzip"
    handler.send_response(200)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Content-Disposition",
                        'attachment; filename="%s.%s"' % (repo, ext))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    if not getattr(handler, "_head_only", False):
        handler.wfile.write(data)


def h_repo_inspect(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    plat, pcfg, robj, mpath, hub_ok, working_dir = _resolve_hub_repo(
        cfg, platform, repo, require_hub=False)
    refs = GI.list_refs(mpath) if hub_ok else {"default_branch": robj.get("default_branch") or "", "branches": [], "tags": []}
    lfs, subs = SYNC._mirror_extras(mpath) if hub_ok else (False, False)
    w_status = None
    if working_dir:
        try:
            w_status = GI.working_status(working_dir)
        except Exception:
            w_status = None
    routes = [r["name"] for r in C.routes(cfg)
              if r.get("source") == platform or platform in (r.get("targets") or [])]
    rm = C.repo_meta(cfg, repo)
    handler._json({
        "platform": platform,
        "ptype": pcfg.get("type"),
        "repo": robj,
        "category": rm.get("category") or robj.get("category") or "",
        "paused": bool(rm.get("paused", False)),
        "mirrored": hub_ok,
        "default_branch": refs.get("default_branch") or robj.get("default_branch") or "",
        "branches": refs.get("branches") or [],
        "tags": refs.get("tags") or [],
        "lfs": lfs,
        "submodules": subs,
        "working_status": w_status,
        "routes": routes,
    })


def h_repo_tree(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    ref = (qs.get("ref") or ["HEAD"])[0].strip() or "HEAD"
    subpath = (qs.get("path") or [""])[0]
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        entries = GI.list_tree(mpath, ref=ref, subpath=subpath)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(404, str(e))
    handler._json({"ref": ref, "path": GI.validate_rel_path(subpath), "entries": entries})


def h_repo_blob(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    ref = (qs.get("ref") or ["HEAD"])[0].strip() or "HEAD"
    filepath = (qs.get("path") or [""])[0]
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        blob = GI.read_blob(mpath, ref=ref, filepath=filepath)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(404, str(e))
    handler._json(blob)


def h_repo_commits(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    ref = (qs.get("ref") or ["HEAD"])[0].strip() or "HEAD"
    try:
        limit = int((qs.get("limit") or ["30"])[0])
    except ValueError:
        limit = 30
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        commits = GI.list_commits(mpath, ref=ref, limit=limit)
    except ValueError as e:
        raise _Http(400, str(e))
    handler._json({"ref": ref, "commits": commits})


def h_repo_commit(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    sha = (qs.get("sha") or ["HEAD"])[0].strip() or "HEAD"
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        detail = GI.commit_detail(mpath, sha)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(404, str(e))
    handler._json(detail)


def h_repo_diff(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    base = (qs.get("base") or [""])[0].strip()
    head = (qs.get("head") or ["HEAD"])[0].strip() or "HEAD"
    fetch_plat = (qs.get("fetch_platform") or [""])[0].strip()
    if not base:
        raise _Http(400, "base ref/SHA is required")
    plat, _pc, robj, mpath, hub_ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=False)
    if not hub_ok:
        if fetch_plat and _confined_path(mpath, C.MIRROR_DIR) == os.path.realpath(mpath):
            os.makedirs(os.path.dirname(mpath), exist_ok=True)
            rc_i, _, _ = P.run(["git", "init", "--bare", mpath], timeout=30)
            hub_ok = rc_i == 0
        if not hub_ok:
            raise _Http(404, "repository '%s' is not mirrored in the local hub yet — click Sync first" % repo)
    if fetch_plat and _valid_name(fetch_plat):
        rc_b, _, _ = P.run(["git", "-C", mpath, "cat-file", "-t", base], timeout=10)
        if rc_b != 0:
            try:
                GI.fetch_sha_from_platform(mpath, plat, robj, base)
            except Exception:
                pass
        fp_cfg = C.platform(cfg, fetch_plat)
        if fp_cfg:
            try:
                GI.fetch_sha_from_platform(mpath, P.make(fetch_plat, fp_cfg),
                                           {"name": repo, "id": repo, "category": robj.get("category", "")}, head)
            except Exception:
                pass
    try:
        res = GI.compare_refs(mpath, base, head)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(404, str(e))
    handler._json(res)


def h_repo_bundle_get(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        data = GI.bundle_bytes(mpath)
    except RuntimeError as e:
        raise _Http(409, str(e))
    _audit("bundle exported: %s/%s from %s" % (platform, repo, handler._client_ip()))
    handler.send_response(200)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Content-Disposition",
                        'attachment; filename="%s.bundle"' % repo)
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    if not getattr(handler, "_head_only", False):
        handler.wfile.write(data)


def h_repo_bundle_post(handler):
    cfg = C.load_config()
    qs = handler._qs()
    platform = (qs.get("platform") or [""])[0].strip()
    repo = (qs.get("repo") or [""])[0].strip()
    raw = handler._raw_body()
    _p, _pc, _r, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=False)
    try:
        res = GI.bundle_import(mpath, raw)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(400, str(e))
    _invalidate("repos_list")
    _audit("bundle imported: %s/%s (%d refs)" % (platform, repo, res.get("refs", 0)))
    handler._json(res)


def h_repo_create(handler):
    b = handler._body()
    name = (b.get("name") or "").strip()
    if not name or not re.match(r"^[A-Za-z0-9._-]{1,128}$", name):
        raise _Http(400, "invalid repository name (use letters, numbers, ., _, -)")
    plats_want = b.get("platforms") or []
    if isinstance(plats_want, str):
        plats_want = [plats_want]
    plats_want = [str(p).strip() for p in plats_want if str(p).strip()]
    if not plats_want:
        raise _Http(400, "select at least one platform")
    private = bool(b.get("private", True))
    description = str(b.get("description") or "").strip()[:300]
    default_branch = str(b.get("default_branch") or "main").strip()
    auto_init = bool(b.get("auto_init", True))
    if default_branch:
        try:
            GI.validate_ref(default_branch, allow_head=False)
        except ValueError as e:
            raise _Http(400, str(e))

    cfg = C.load_config()
    created, errors = [], []
    for pname in plats_want:
        if not _valid_name(pname):
            errors.append({"platform": pname, "error": "invalid platform name"})
            continue
        pcfg = C.platform(cfg, pname)
        if not pcfg or not pcfg.get("enabled"):
            errors.append({"platform": pname, "error": "platform missing or disabled"})
            continue
        plat = P.make(pname, pcfg)
        if not hasattr(plat, "create_repo"):
            errors.append({"platform": pname, "error": "platform type does not support creation"})
            continue
        try:
            url = plat.create_repo(name, private=private, description=description,
                                   default_branch=default_branch, auto_init=auto_init)
            created.append({"platform": pname, "url": _redactor().redact(url or "")})
        except Exception as e:
            errors.append({"platform": pname, "error": _redactor().redact(str(e)[:160])})
    if not created and errors:
        raise _Http(400, "; ".join("%s: %s" % (e["platform"], e["error"]) for e in errors))
    _invalidate("platforms", "repos_list")
    _audit("repo created: %s on %s" % (name, ",".join(c["platform"] for c in created)))
    handler._json({"ok": True, "name": name, "created": created, "errors": errors}, 201)


def _target_platforms_for(cfg, platform, targets_in):
    if targets_in:
        out = []
        for tn in targets_in:
            if _valid_name(tn) and C.platform(cfg, tn) and C.platform(cfg, tn).get("enabled"):
                out.append((tn, P.make(tn, C.platform(cfg, tn))))
        return out
    return [(platform, P.make(platform, C.platform(cfg, platform)))]


def h_repo_branch(handler):
    b = handler._body()
    cfg = C.load_config()
    platform = (b.get("platform") or "").strip()
    repo = (b.get("repo") or "").strip()
    action = (b.get("action") or "").strip()
    branch = (b.get("branch") or "").strip()
    start_point = (b.get("from") or "HEAD").strip() or "HEAD"
    targets_in = b.get("targets") or []
    push_all = bool(b.get("push", True))
    force = bool(b.get("force", False))

    plat, _pc, robj, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        b_name = GI.validate_ref(branch, allow_head=False)
    except ValueError as e:
        raise _Http(400, str(e))

    results = []
    if action == "create":
        try:
            GI.create_branch(mpath, b_name, start_point=start_point)
        except (ValueError, RuntimeError) as e:
            raise _Http(400, str(e))
        if push_all:
            for tn, tp in _target_platforms_for(cfg, platform, targets_in):
                ok_p, msg_p = GI.push_ref(tp, robj, mpath, "refs/heads/%s:refs/heads/%s" % (b_name, b_name), force=force)
                results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    elif action == "delete":
        try:
            GI.delete_branch(mpath, b_name)
        except (ValueError, RuntimeError) as e:
            raise _Http(400, str(e))
        if push_all:
            for tn, tp in _target_platforms_for(cfg, platform, targets_in):
                ok_p, msg_p = GI.push_ref(tp, robj, mpath, ":refs/heads/" + b_name)
                results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    elif action == "push":
        for tn, tp in _target_platforms_for(cfg, platform, targets_in):
            ok_p, msg_p = GI.push_ref(tp, robj, mpath, "refs/heads/%s:refs/heads/%s" % (b_name, b_name), force=force)
            results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    elif action == "set_default":
        rc, _, _ = P.run(["git", "-C", mpath, "rev-parse", "--verify", "--quiet",
                          "refs/heads/" + b_name], timeout=15)
        if rc != 0:
            raise _Http(404, "branch '%s' not found in hub" % b_name)
        P.run(["git", "-C", mpath, "symbolic-ref", "HEAD", "refs/heads/" + b_name], timeout=15)
        for tn, tp in _target_platforms_for(cfg, platform, targets_in):
            if hasattr(tp, "set_default_branch"):
                ok_d, msg_d = tp.set_default_branch(robj, b_name)
                results.append({"platform": tn, "ok": ok_d, "message": msg_d})
    else:
        raise _Http(400, "unknown branch action")
    _invalidate("repos_list")
    _audit("repo branch %s: %s/%s (%s)" % (action, platform, repo, b_name))
    ok_any = (not results) or any(r.get("ok") for r in results)
    handler._json({"ok": ok_any, "action": action, "branch": b_name, "results": results})


def h_repo_tag(handler):
    b = handler._body()
    cfg = C.load_config()
    platform = (b.get("platform") or "").strip()
    repo = (b.get("repo") or "").strip()
    action = (b.get("action") or "").strip()
    tag = (b.get("tag") or "").strip()
    target = (b.get("target") or "HEAD").strip() or "HEAD"
    message = str(b.get("message") or "").strip()
    targets_in = b.get("targets") or []
    push_all = bool(b.get("push", True))
    force = bool(b.get("force", False))

    plat, _pc, robj, mpath, _ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=True)
    try:
        t_name = GI.validate_ref(tag, allow_head=False)
    except ValueError as e:
        raise _Http(400, str(e))

    results = []
    if action == "create":
        try:
            GI.create_tag(mpath, t_name, target=target, message=message)
        except (ValueError, RuntimeError) as e:
            raise _Http(400, str(e))
        if push_all:
            for tn, tp in _target_platforms_for(cfg, platform, targets_in):
                ok_p, msg_p = GI.push_ref(tp, robj, mpath, "refs/tags/%s:refs/tags/%s" % (t_name, t_name), force=force)
                results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    elif action == "delete":
        try:
            GI.delete_tag(mpath, t_name)
        except (ValueError, RuntimeError) as e:
            raise _Http(400, str(e))
        if push_all:
            for tn, tp in _target_platforms_for(cfg, platform, targets_in):
                ok_p, msg_p = GI.push_ref(tp, robj, mpath, ":refs/tags/" + t_name)
                results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    elif action == "push":
        for tn, tp in _target_platforms_for(cfg, platform, targets_in):
            ok_p, msg_p = GI.push_ref(tp, robj, mpath, "refs/tags/%s:refs/tags/%s" % (t_name, t_name), force=force)
            results.append({"platform": tn, "ok": ok_p, "message": msg_p})
    else:
        raise _Http(400, "unknown tag action")
    _audit("repo tag %s: %s/%s (%s)" % (action, platform, repo, t_name))
    ok_any = (not results) or any(r.get("ok") for r in results)
    handler._json({"ok": ok_any, "action": action, "tag": t_name, "results": results})


def h_repo_meta(handler):
    b = handler._body()
    cfg = C.load_config()
    platform = (b.get("platform") or "").strip()
    repo = (b.get("repo") or "").strip()
    targets_in = b.get("targets") or []
    _p, _pc, robj, mpath, hub_ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=False)
    desc = b.get("description") if "description" in b else None
    priv = bool(b["private"]) if "private" in b and b["private"] is not None else None
    arch = bool(b["archived"]) if "archived" in b and b["archived"] is not None else None
    def_br = (b.get("default_branch") or "").strip() or None
    if def_br:
        try:
            GI.validate_ref(def_br, allow_head=False)
        except ValueError as e:
            raise _Http(400, str(e))
        if hub_ok:
            P.run(["git", "-C", mpath, "symbolic-ref", "HEAD", "refs/heads/" + def_br], timeout=15)
    results = []
    for tn, tp in _target_platforms_for(cfg, platform, targets_in):
        if hasattr(tp, "update_repo_meta"):
            ok_m, msg_m = tp.update_repo_meta(robj, description=desc, private=priv,
                                              archived=arch, default_branch=def_br)
            results.append({"platform": tn, "ok": ok_m, "message": _redactor().redact(msg_m or "")})
        else:
            results.append({"platform": tn, "ok": False, "message": "not supported"})
    _invalidate("repos_list")
    _audit("repo meta updated: %s/%s" % (platform, repo))
    ok_any = (not results) or any(r.get("ok") for r in results)
    handler._json({"ok": ok_any, "results": results})


def h_repo_delete(handler):
    b = handler._body()
    cfg = C.load_config()
    platform = (b.get("platform") or "").strip()
    repo = (b.get("repo") or "").strip()
    targets_in = b.get("targets") or []
    delete_hub = bool(b.get("delete_hub", False))
    _p, _pc, robj, mpath, hub_ok, _wd = _resolve_hub_repo(cfg, platform, repo, require_hub=False)
    results = []
    for tn, tp in _target_platforms_for(cfg, platform, targets_in):
        if hasattr(tp, "delete_repo"):
            ok_d, msg_d = tp.delete_repo(robj)
            results.append({"platform": tn, "ok": ok_d, "message": _redactor().redact(msg_d or "")})
        else:
            results.append({"platform": tn, "ok": False, "message": "delete not supported"})
    if delete_hub and hub_ok and _confined_path(mpath, C.MIRROR_DIR) == os.path.realpath(mpath):
        DK.delete_mirror(mpath)
        results.append({"platform": "local-hub", "ok": True, "message": "hub mirror removed"})
    _invalidate("platforms", "repos_list")
    _drop_compare_cache()
    _audit("repo deleted: %s/%s on %s" % (platform, repo, ",".join(r["platform"] for r in results)))
    ok_any = bool(results) and all(r.get("ok") for r in results)
    handler._json({"ok": ok_any, "results": results})


def h_repo_maint(handler):
    b = handler._body()
    cfg = C.load_config()
    platform = (b.get("platform") or "").strip()
    repo = (b.get("repo") or "").strip()
    action = (b.get("action") or "").strip()
    plat, pcfg, robj, mpath, hub_ok, working_dir = _resolve_hub_repo(
        cfg, platform, repo, require_hub=False)

    if action == "fsck":
        if not hub_ok:
            raise _Http(404, "not mirrored yet")
        return handler._json(GI.fsck(mpath))
    if action == "gc":
        if not hub_ok:
            raise _Http(404, "not mirrored yet")
        before = DK.dir_size(mpath)
        reclaimed = DK.gc_mirror(mpath, aggressive=bool(b.get("aggressive")))
        return handler._json({"ok": True, "before": DK.human(before),
                              "reclaimed": DK.human(reclaimed)})
    if action == "reclone":
        if hub_ok and _confined_path(mpath, C.MIRROR_DIR) == os.path.realpath(mpath):
            DK.delete_mirror(mpath)
        _invalidate("repos_list")
        return handler._json({"ok": True, "message": "Mirror cache cleared — run Sync to re-clone cleanly."})
    if action == "lfs":
        if not hub_ok:
            raise _Http(404, "not mirrored yet")
        rc_v, _, _ = P.run(["git", "lfs", "version"], timeout=10)
        if rc_v != 0:
            raise _Http(400, "git-lfs is not installed on this machine")
        rc_f, out_f, err_f = P.run(["git", "-C", mpath, "lfs", "fetch", "--all"], timeout=P.GIT_TIMEOUT)
        if rc_f != 0:
            raise _Http(500, SYNC._short_error(err_f or out_f or "LFS fetch failed"))
        pushed = []
        for tn, tp in _target_platforms_for(cfg, platform, b.get("targets") or []):
            if tp.ptype == "local":
                continue
            url = tp.ensure_repo(robj)
            cu, u, tok = SYNC.split_url_auth(url)
            tenv = tp.git_env() if hasattr(tp, "git_env") else None
            if tok or (tenv and "GIT_ASKPASS" in tenv):
                tenv = SYNC.askpass_env(u, tok, base_env=tenv)
            err_l = SYNC._sync_lfs_target(mpath, cu, tenv)
            pushed.append({"platform": tn, "ok": not err_l, "message": err_l or "ok"})
        return handler._json({"ok": True, "results": pushed})
    if action == "working_pull":
        if not working_dir:
            raise _Http(400, "no working checkout folder found for this repo")
        try:
            return handler._json(GI.working_pull(working_dir))
        except RuntimeError as e:
            raise _Http(409, str(e))
    if action == "working_commit_push":
        if not working_dir:
            raise _Http(400, "no working checkout folder found for this repo")
        try:
            return handler._json(GI.working_commit_push(
                working_dir, b.get("message") or "", push=bool(b.get("push", True))))
        except (ValueError, RuntimeError) as e:
            raise _Http(400, str(e))
    if action == "repair":
        if not working_dir:
            raise _Http(400, "no working checkout folder found to repair")
        try:
            return handler._json(GI.working_repair(
                working_dir, backup=bool(b.get("backup", True))))
        except RuntimeError as e:
            raise _Http(409, str(e))
    raise _Http(400, "unknown maintenance action")


def h_repo_resolve_conflict(handler):
    """Resolve a diverged/out-of-sync branch or repo by pushing winner -> targets."""
    b = handler._body()
    cfg = C.load_config()
    route_name = (b.get("route") or "").strip()
    repo = (b.get("repo") or "").strip()
    winner = (b.get("winner") or "").strip()
    targets = b.get("targets") or []
    ref = (b.get("ref") or "").strip()
    if not _valid_name(winner):
        raise _Http(400, "invalid winning platform")
    if not repo or not re.match(r"^[A-Za-z0-9._-]{1,128}$", repo):
        raise _Http(400, "invalid repository name")
    route = next((r for r in C.routes(cfg) if r.get("name") == route_name), None)
    if not route:
        raise _Http(404, "no such route")
    if not targets:
        peers = [route.get("source")] + list(route.get("targets") or [])
        targets = [p for p in peers if p and p != winner]
    w_cfg = C.platform(cfg, winner)
    if not w_cfg:
        raise _Http(404, "unknown winner platform")
    w_plat = P.make(winner, w_cfg)
    robj = {"name": repo, "id": repo}
    # Find real repo metadata on winner if cached or live
    for r in (w_plat.list_repos() if hasattr(w_plat, "list_repos") else []):
        if r.get("name") == repo:
            robj = r
            break
    rm = C.repo_meta(cfg, repo)
    if rm.get("category") and not robj.get("category"):
        robj["category"] = rm["category"]
    t_map = {}
    for tn in targets:
        if _valid_name(tn) and C.platform(cfg, tn):
            t_map[tn] = P.make(tn, C.platform(cfg, tn))
    refspecs = None
    if ref:
        try:
            r_clean = GI.validate_ref(ref, allow_head=False)
            full_ref = r_clean if r_clean.startswith("refs/") else "refs/heads/" + r_clean
            refspecs = ["+%s:%s" % (full_ref, full_ref)]
        except ValueError as e:
            raise _Http(400, str(e))
    hub = SYNC.find_hub_mirror(cfg, winner, robj, w_plat.ptype) or SYNC.mirror_path(robj, w_plat.ptype)
    # Fetch winner into hub, then force-push chosen ref(s) to target(s)
    if refspecs:
        if not os.path.isdir(hub):
            os.makedirs(os.path.dirname(hub), exist_ok=True)
            P.run(["git", "init", "--bare", hub], timeout=30)
        url = w_plat.repo_url(robj)
        cu, u, tok = SYNC.split_url_auth(url)
        wenv = w_plat.git_env() if hasattr(w_plat, "git_env") else None
        if tok or (wenv and "GIT_ASKPASS" in wenv):
            wenv = SYNC.askpass_env(u, tok, base_env=wenv)
        rc_f, _, err_f = P.run(["git", "-C", hub, "fetch", "--force", cu] + refspecs,
                               timeout=P.GIT_TIMEOUT, env=wenv)
        if rc_f != 0:
            status, detail = "push-failed", (SYNC._short_error(err_f) or "fetch from winner failed")
        else:
            errs = []
            for tn, tp in t_map.items():
                e = SYNC._push_target(tn, tp, robj, hub, "full", refspecs=refspecs,
                                      relax=bool(C.setting(cfg, "relax_protection", False)))
                if e:
                    errs.append(e)
            status, detail = ("partial" if errs else "ok"), "; ".join(errs)
    else:
        status, detail, errs = SYNC.sync_repo(
            robj, w_plat, t_map, "full",
            relax=bool(C.setting(cfg, "relax_protection", False)))
    _drop_compare_cache()
    _audit("conflict resolved: %s/%s winner=%s -> %s (%s)"
           % (route_name, repo, winner, ",".join(t_map), status))
    handler._json({"ok": status == "ok", "status": status, "detail": detail})


def h_verify_report(handler):
    cfg = C.load_config()
    qs = handler._qs()
    route = (qs.get("route") or [""])[0].strip() or None
    rows = SYNC.verify(cfg, route_name=route, log_fn=lambda _m: None)
    handler._json({"rows": rows, "summary": SYNC.verify_summary(rows)})


def h_repo_branches_probe(handler):
    """List remote branches for any URL cleanly before quick-adding."""
    b = handler._body()
    try:
        parsed = parse_repo_url(b.get("url"))
        token = (b.get("token") or "").strip()
        allow_private = bool(b.get("allow_private", False))
        clone_url = (b.get("url") or "").strip()
        if not clone_url.endswith(".git"):
            clone_url = clone_url.rstrip("/") + ".git"
        env = SYNC.askpass_env("", token) if token else None
        res = GI.list_remote_branches(clone_url, env=env, allow_private=allow_private)
    except ValueError as e:
        raise _Http(400, str(e))
    except RuntimeError as e:
        raise _Http(422, str(e))
    res["repo"] = parsed["repo"]
    res["owner"] = parsed["owner"]
    res["ptype"] = parsed["ptype"]
    handler._json(res)


def h_repo_set_meta(handler):
    """Update per-repo category tag or individual pause toggle."""
    b = handler._body()
    repo = (b.get("repo") or "").strip()
    if not repo or not re.match(r"^[A-Za-z0-9._-]{1,128}$", repo):
        raise _Http(400, "invalid repository name")
    cat = b.get("category") if "category" in b else None
    paused = bool(b["paused"]) if "paused" in b else None

    def do(cfg):
        updated = C.set_repo_meta(cfg, repo, category=cat, paused=paused)
        _audit("repo meta %s (category=%r paused=%s)"
               % (repo, updated.get("category"), updated.get("paused")))
        return {"ok": True, "repo": repo, "meta": updated}

    payload, code = _locked(do)
    _invalidate("repos_list")
    handler._json(payload, code)


def h_repo_quick_add(handler):
    """Mirror a single repository by HTTPS URL (RepoHerder-style quick start)."""
    b = handler._body()
    try:
        parsed = parse_repo_url(b.get("url"))
        GI.check_public_url(b.get("url"), allow_private=bool(b.get("allow_private", False)))
    except ValueError as e:
        raise _Http(400, str(e))
    target_req = (b.get("target") or "").strip()
    token = (b.get("token") or "").strip()
    category = str(b.get("category") or "").strip()[:64]
    branches = [str(x).strip() for x in (b.get("branches") or []) if str(x).strip()]
    for br in branches:
        try:
            GI.validate_ref(br, allow_head=False)
        except ValueError as e:
            raise _Http(400, str(e))
    sync_now = b.get("sync_now", True)
    if target_req and not _valid_name(target_req):
        raise _Http(400, "invalid target platform name")

    def do(cfg):
        plats = cfg.setdefault("platforms", {})
        src_name = None
        for pname, pcfg in plats.items():
            if pcfg.get("type") == "local":
                continue
            pu = (pcfg.get("url") or "").rstrip("/").lower()
            p_host = urllib.parse.urlsplit(pu).hostname if pu else ""
            if p_host == parsed["host"] and (pcfg.get("owner") or "").lower() == parsed["owner"].lower():
                src_name = pname
                if token and not pcfg.get("token"):
                    pcfg["token"] = token
                if not pcfg.get("enabled"):
                    pcfg["enabled"] = True
                break
        if not src_name:
            base_slug = re.sub(r"[^A-Za-z0-9._-]+", "-",
                               "%s-%s" % (parsed["host"].split(".")[0], parsed["owner"])).strip("-")[:48] or "src"
            src_name = base_slug
            idx = 2
            while src_name in plats:
                src_name = "%s-%d" % (base_slug[:40], idx)
                idx += 1
            spec = C.platform_template(
                parsed["ptype"], src_name, url=parsed["base_url"],
                token=token, owner=parsed["owner"])
            spec["enabled"] = True
            C.add_platform(cfg, src_name, spec)

        tgt_name = target_req
        if tgt_name:
            if tgt_name == src_name:
                raise _Http(400, "target cannot be the same as source")
            tp = plats.get(tgt_name)
            if not tp:
                raise _Http(404, "unknown target platform: %s" % tgt_name)
            if not tp.get("enabled"):
                tp["enabled"] = True
        else:
            local_match = [n for n, p in plats.items()
                           if p.get("type") == "local" and p.get("enabled") and p.get("path")]
            if local_match:
                tgt_name = local_match[0]
            else:
                tgt_name = "local-backups" if "local" in plats and plats["local"].get("path") else "local"
                backup_dir = os.path.join(C.DATA_DIR, "local-backups")
                os.makedirs(backup_dir, exist_ok=True)
                if tgt_name in plats:
                    plats[tgt_name]["enabled"] = True
                    if not plats[tgt_name].get("path"):
                        plats[tgt_name]["path"] = backup_dir
                else:
                    C.add_platform(cfg, tgt_name, C.platform_template(
                        "local", tgt_name, path=backup_dir))

        routes = cfg.setdefault("routes", [])
        chosen = None
        for r in routes:
            if r.get("source") == src_name and tgt_name in (r.get("targets") or []):
                chosen = r
                break
        if chosen is not None:
            inc = chosen.get("include")
            if isinstance(inc, list) and parsed["repo"] not in inc:
                inc.append(parsed["repo"])
            if branches:
                cur_bi = list(chosen.get("ref_include") or [])
                for br in branches:
                    if br not in cur_bi:
                        cur_bi.append(br)
                chosen["ref_include"] = cur_bi
        else:
            rname = "quick-%s" % src_name
            rname = re.sub(r"[^A-Za-z0-9._-]+", "-", rname)[:48]
            base_r = rname
            idx = 2
            while any(r.get("name") == rname for r in routes):
                rname = "%s-%d" % (base_r[:40], idx)
                idx += 1
            chosen = {
                "name": rname,
                "source": src_name,
                "targets": [tgt_name],
                "include": [parsed["repo"]],
                "mode": "safe",
                "enabled": True,
            }
            if branches:
                chosen["ref_include"] = branches
            routes.append(chosen)
        if category:
            C.set_repo_meta(cfg, parsed["repo"], category=category)
        _audit("quick-add %s -> %s (route %s)"
               % (parsed["full_name"], tgt_name, chosen["name"]))
        return {"ok": True, "platform": src_name, "target": tgt_name,
                "route": chosen["name"], "repo": parsed["repo"]}

    payload, code = _locked(do)
    if code != 200:
        return handler._json(payload, code)
    _redactor().reload()
    _invalidate("platforms", "routes", "health")
    _drop_compare_cache()
    job_id = None
    busy = False
    if sync_now:
        try:
            job = start_job(
                "sync",
                [sys.executable, "-m", "gitsync", "sync",
                 "--route", payload["route"],
                 "--repos", payload["repo"], "--force"],
                mutating=True)
            if job is not None:
                global _current_sync
                _current_sync = job
                job_id = job.id
            else:
                busy = True
        except Exception:
            pass
    payload["job_id"] = job_id
    payload["busy"] = busy
    handler._json(payload, 201)


def h_selection_file(handler):
    b = handler._body()
    repos = b.get("repos") or []
    platform = (b.get("platform") or "").strip()
    if not repos:
        raise _Http(400, "no repos selected")
    # the platform name becomes part of the default file name, so it must
    # be a real platform name — not a path fragment
    if platform and not _valid_name(platform):
        raise _Http(400, "invalid platform name")
    for r in repos:
        if not isinstance(r, str) or not re.match(r"^[A-Za-z0-9._-]{1,128}$", r):
            raise _Http(400, "bad repo name: %r" % (r,)[:40])

    def do(cfg):
        # find the route first: a request that cannot attach the file must
        # not leave a stray file behind
        routes = [r for r in C.routes(cfg) if r.get("source") == platform]
        if not routes:
            # do not silently attach to an unrelated route
            raise _Http(400, "no route has '%s' as its source; nothing attached"
                        % (platform or "?"))
        # confine selection files strictly inside CONFIG_DIR/selections so
        # callers can never clobber config.json, web.token, or sessions.json
        sel_dir = os.path.join(C.CONFIG_DIR, "selections")
        os.makedirs(sel_dir, exist_ok=True)
        rel = (b.get("path") or "").strip()
        default = os.path.join(sel_dir, "repos-%s.txt" % (platform or "selection"))
        target = default
        if rel:
            base_name = os.path.basename(rel)
            if base_name and not base_name.startswith(".") and base_name.lower().endswith(".txt"):
                cand = _confined_path(base_name, sel_dir)
                if cand is not None:
                    target = cand
        if _confined_path(target, sel_dir) is None:
            raise _Http(400, "output path outside the selections dir")
        content = "# repos synced by gitsync — one per line, # comments\n" + "".join(r + "\n" for r in repos)
        C.atomic_write_text(target, content, mode=0o600)
        for r in routes:
            r["include_file"] = target
            r.pop("include", None)
        _audit("selection file written: %s (%d repos) -> %s"
               % (target, len(repos), ", ".join(x.get("name") for x in routes)))
        return {"ok": True, "path": target, "count": len(repos),
                "routes": [r.get("name") for r in routes]}

    handler._json(*_locked(do))


def h_routes(handler):
    cfg = C.load_config()
    handler._json({"routes": [_route_view(cfg, r) for r in C.routes(cfg)]})


def h_route_add(handler):
    b = handler._body()
    name = (b.get("name") or "").strip()
    source = (b.get("source") or "").strip()
    targets = [t.strip() for t in (b.get("targets") or []) if t.strip()]
    if not _valid_name(name):
        raise _Http(400, "invalid route name")
    for n in [source] + targets:
        if not _valid_name(n):
            raise _Http(400, "invalid platform name: %r" % n)
    if not targets:
        raise _Http(400, "a route needs at least one target")
    if b.get("mode") not in (None, "", "inherit", "full", "safe"):
        raise _Http(400, "invalid mode")
    if b.get("mesh_conflict") not in (None, "", "inherit", "newest", "skip"):
        raise _Http(400, "invalid mesh_conflict")
    if b.get("schedule") not in (None, "", "inherit") + tuple(C.SCHEDULES):
        raise _Http(400, "invalid schedule")

    def do(cfg):
        if any(r.get("name") == name for r in cfg.get("routes", [])):
            raise _Http(400, "route '%s' already exists" % name)
        if source not in (cfg.get("platforms") or {}):
            raise _Http(400, "unknown source platform: %s" % source)
        for t in targets:
            if t not in (cfg.get("platforms") or {}):
                raise _Http(400, "unknown target platform: %s" % t)
        route = {"name": name, "source": source, "targets": targets}
        if b.get("direction") == "mesh":
            route["direction"] = "mesh"
        for key in ("workers", "mode", "mesh_conflict", "schedule"):
            v = b.get(key)
            if v and v != "inherit":
                if key == "workers":
                    try:
                        route[key] = int(v)
                    except (TypeError, ValueError):
                        raise _Http(400, "workers must be a number")
                else:
                    route[key] = v
        for lkey in ("ref_include", "ref_exclude", "tag_include", "tag_exclude"):
            if b.get(lkey):
                vals = [str(s).strip() for s in b[lkey] if str(s).strip()]
                if vals:
                    route[lkey] = vals
        for bkey in ("sync_lfs", "sync_submodules", "sync_meta", "sync_releases"):
            if b.get(bkey):
                route[bkey] = True
        if "auto_prune" in b and b["auto_prune"] not in (None, "", "inherit"):
            ap = bool(b["auto_prune"])
            route["auto_prune"] = ap
            if ap and route.get("direction") != "mesh" and route.get("mode", cfg.get("settings", {}).get("mode")) == "full":
                route["prune_repos"] = list(targets)
        cfg.setdefault("routes", []).append(route)
        _audit("route added: %s" % name)
        _drop_compare_cache()
        return {"ok": True, "route": _route_view(cfg, route)}

    payload, code = _locked(do)
    handler._json(payload, 201 if code == 200 else code)


def h_route_edit(handler, name):
    b = handler._body()

    def do(cfg):
        route = next((r for r in cfg.get("routes", [])
                      if r.get("name") == name), None)
        if not route:
            raise _Http(404, "no such route")
        if "targets" in b:
            raw_t = b.get("targets") or []
            if not isinstance(raw_t, list):
                raise _Http(400, "targets must be a list")
            targets = []
            for t in raw_t:
                ts = str(t or "").strip()
                if not ts or not _valid_name(ts):
                    raise _Http(400, "invalid target platform name")
                if ts == route.get("source"):
                    continue
                if ts not in (cfg.get("platforms") or {}):
                    raise _Http(400, "unknown target platform: %s" % ts)
                if ts not in targets:
                    targets.append(ts)
            if not targets:
                raise _Http(400, "a route needs at least one target")
            route["targets"] = targets
            if route.get("paused_targets"):
                kept = [t for t in route["paused_targets"] if t in targets]
                if kept:
                    route["paused_targets"] = kept
                else:
                    route.pop("paused_targets", None)
            if route.get("prune_repos"):
                kept_p = [t for t in route["prune_repos"] if t in targets]
                if kept_p:
                    route["prune_repos"] = kept_p
                else:
                    route.pop("prune_repos", None)
        if b.get("clear_filters"):
            for k in ("include", "include_file", "exclude",
                      "ref_include", "ref_exclude", "tag_include", "tag_exclude"):
                route.pop(k, None)
        if "include" in b:
            route["include"] = [s.strip() for s in (b.get("include") or [])
                                if s.strip()]
            route.pop("include_file", None)
        if "exclude" in b:
            route["exclude"] = [s.strip() for s in (b.get("exclude") or [])
                                if s.strip()]
        for lkey in ("ref_include", "ref_exclude", "tag_include", "tag_exclude"):
            if lkey in b:
                vals = [str(s).strip() for s in (b.get(lkey) or []) if str(s).strip()]
                if vals:
                    route[lkey] = vals
                else:
                    route.pop(lkey, None)
        for bkey in ("sync_lfs", "sync_submodules", "sync_meta", "sync_releases"):
            if bkey in b:
                if b[bkey]:
                    route[bkey] = True
                else:
                    route.pop(bkey, None)
        for key in ("workers", "mode", "mesh_conflict"):
            if key in b:
                v = b[key]
                if v in (None, "", "inherit"):
                    route.pop(key, None)
                elif key == "workers":
                    try:
                        route[key] = int(v)
                    except (TypeError, ValueError):
                        raise _Http(400, "workers must be a number")
                elif key == "mode" and v not in ("full", "safe"):
                    raise _Http(400, "invalid mode")
                elif key == "mesh_conflict" and v not in ("newest", "skip"):
                    raise _Http(400, "invalid mesh_conflict")
                else:
                    route[key] = v
        if "schedule" in b:
            v = b["schedule"]
            if v in (None, "", "inherit"):
                route.pop("schedule", None)
            elif v in C.SCHEDULES:
                route["schedule"] = v
            else:
                raise _Http(400, "invalid schedule")
        if "enabled" in b:
            route["enabled"] = bool(b["enabled"])
        if "notify_on" in b:
            v = b["notify_on"]
            if v in (None, "", "inherit"):
                route.pop("notify_on", None)
            elif v not in ("failure", "success", "always", "never"):
                raise _Http(400, "invalid notify mode")
            else:
                route["notify_on"] = v
        for key in ("include_forks", "skip_archived", "skip_empty", "auto_prune"):
            if key in b:
                v = b[key]
                if v in (None, "", "inherit"):
                    route.pop(key, None)
                else:
                    route[key] = bool(v)
        if "prune_repos" in b:
            # per-target opt-in for whole-repository deletion; only names
            # that are actually targets of this route are accepted
            want = b.get("prune_repos") or []
            if isinstance(want, str):
                want = [want]
            want = [t for t in want if isinstance(t, str)]
            bad = [t for t in want if t not in (route.get("targets") or [])]
            if bad:
                raise _Http(400, "not a target of this route: %s"
                            % ", ".join(bad)[:80])
            if want:
                route["prune_repos"] = sorted(set(want))
            else:
                route.pop("prune_repos", None)
        elif b.get("auto_prune") is True and route.get("direction") != "mesh":
            if not route.get("prune_repos"):
                route["prune_repos"] = sorted(set(route.get("targets") or []))
        _audit("route edited: %s" % name)
        _drop_compare_cache()
        return {"ok": True, "route": _route_view(cfg, route)}

    payload, code = _locked(do)
    handler._json(payload, code)


def h_route_delete(handler, name):
    def do(cfg):
        before = len(cfg.get("routes", []))
        cfg["routes"] = [r for r in cfg.get("routes", [])
                         if r.get("name") != name]
        if len(cfg["routes"]) == before:
            raise _Http(404, "no such route: %s" % name)
        _audit("route removed: %s" % name)
        _drop_compare_cache()
        return {"ok": True}

    payload, code = _locked(do)
    handler._json(payload, code)


def _pause_resume(handler, name, pause):
    b = handler._body()
    want = [t.strip() for t in (b.get("targets") or []) if t.strip()]

    def do(cfg):
        route = next((r for r in cfg.get("routes", [])
                      if r.get("name") == name), None)
        if not route:
            raise _Http(404, "no such route")
        if not want:
            route["enabled"] = not pause
            if not pause:
                route.pop("paused_targets", None)
        else:
            known = set(route.get("targets") or [])
            unknown = [t for t in want if t not in known]
            if unknown:
                raise _Http(400, "%s has no target(s): %s"
                            % (name, ", ".join(unknown)))
            cur = [t for t in (route.get("paused_targets") or []) if t in known]
            if pause:
                cur = sorted(set(cur) | set(want))
            else:
                cur = [t for t in cur if t not in want]
            if cur:
                route["paused_targets"] = cur
            else:
                route.pop("paused_targets", None)
        _drop_compare_cache()
        _audit("route %s: %s %s" % (name, "paused" if pause else "resumed",
                                    ",".join(want) or "(whole)"))
        return {"ok": True, "route": _route_view(cfg, route)}

    payload, code = _locked(do)
    handler._json(payload, code)


def h_route_pause(handler, name):
    return _pause_resume(handler, name, pause=True)


def h_route_resume(handler, name):
    return _pause_resume(handler, name, pause=False)


def h_stars(handler):
    cfg = C.load_config()
    qs = handler._qs()
    name = (qs.get("platform") or [None])[0]
    if not name:
        routes = C.routes(cfg)
        name = routes[0]["source"] if routes else None
    p = C.platform(cfg, name) if name else None
    if not p:
        return handler._err(404, "no platform to read stars from")
    refresh = (qs.get("refresh") or [None])[0] == "1"
    cache_key = "stars:%s:%s" % (name, C.CONFIG_FILE)
    rows = None
    if not refresh:
        with _cache_lock:
            hit = _cache.get(cache_key)
            if hit and hit[1] and (time.time() - hit[1]) < 60:
                rows = hit[0]
    if rows is None:
        try:
            rows = ST.starred(P.make(name, p))
        except Exception as e:
            return handler._err(502, "cannot read stars on %s: %s"
                                % (name, _redactor().redact(str(e)[:160])))
        with _cache_lock:
            _cache[cache_key] = (rows, time.time())
    handler._json({"platform": name,
                   "stars": [{"name": n, "url": u} for n, u in rows]})


def h_stars_copy(handler):
    b = handler._body()
    source = (b.get("source") or "").strip()
    targets = [t.strip() for t in (b.get("targets") or []) if t.strip()]
    if not source or not targets:
        raise _Http(400, "pick a source and at least one target")
    cfg = C.load_config()
    if source not in (cfg.get("platforms") or {}):
        raise _Http(400, "unknown source platform: %s" % source)
    unknown = [t for t in targets if t not in (cfg.get("platforms") or {})]
    if unknown:
        raise _Http(400, "unknown target(s): %s" % ", ".join(unknown))
    only = b.get("repos") or None
    lines = []
    t = ST.copy_stars(cfg, source, targets,
                      dry_run=bool(b.get("dry_run")), only=only,
                      log=lambda m: lines.append(_redactor().redact(m)))
    _invalidate("stars")
    handler._json({"ok": True, "summary": t, "log": lines})


def _tail_log_lines(path, tail):
    """read the last `tail` lines by seeking from EOF, while still counting
    total lines cleanly without splitting the entire file into strings."""
    lines = []
    total = 0
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            if size == 0:
                return [], 0
            # count newlines in 256 KB chunks
            f.seek(0)
            nl = 0
            last_byte = b""
            while True:
                buf = f.read(262144)
                if not buf:
                    break
                nl += buf.count(b"\n")
                last_byte = buf[-1:]
            total = nl + (1 if last_byte != b"\n" else 0)
            if tail <= 0:
                return [], total
            # read trailing chunks until we hold >= tail lines
            chunk_size = max(65536, tail * 256)
            pos = max(0, size - chunk_size)
            while True:
                f.seek(pos)
                raw = f.read(size - pos)
                if pos == 0 or raw.count(b"\n") > tail:
                    break
                chunk_size *= 2
                pos = max(0, size - chunk_size)
            text = raw.decode("utf-8", errors="replace")
            if pos > 0 and "\n" in text:
                text = text.split("\n", 1)[1]
            lines = text.splitlines()[-tail:]
    except OSError:
        return [], 0
    return lines, total


def h_log(handler):
    tail = (handler._qs().get("tail") or ["400"])[0]
    try:
        tail = int(tail)
    except ValueError:
        raise _Http(400, "tail must be a number")
    q = (handler._qs().get("q") or [""])[0].lower()
    if not q:
        lines, total = _tail_log_lines(C.log_file(), tail)
    else:
        lines = []
        try:
            with open(C.log_file(), encoding="utf-8", errors="replace") as f:
                lines = f.read().splitlines()
        except OSError:
            pass
        total = len(lines)
        lines = [l for l in lines if q in l.lower()]
        lines = lines[-tail:] if tail > 0 else []
    handler._json({"lines": [_redactor().redact(l) for l in lines],
                   "total": total, "shown": len(lines)})


def h_log_download(handler):
    """Download the redacted gitsync log file."""
    path = C.log_file()
    lines = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            lines = [_redactor().redact(l.rstrip("\r\n")) for l in f]
    except OSError:
        lines = []
    body = ("\n".join(lines) + ("\n" if lines else "")).encode("utf-8")
    handler._send(200, body, "text/plain; charset=utf-8", extra={
        "Content-Disposition": 'attachment; filename="gitsync.log"',
        "Cache-Control": "no-store",
    })


def _history_stats(pub_recs):
    """Aggregate truthful operator metrics from recorded sync runs."""
    real = [r for r in pub_recs
            if not r.get("dry_run")
            and not (r.get("skipped") and not r.get("repos")
                     and not r.get("failed") and not r.get("partial")
                     and not r.get("blocked"))]
    total = len(real)
    clean = partial = failed = blocked = total_pruned = 0
    durations = []
    flaky = {}
    routes = set()
    for r in real:
        total_pruned += int(r.get("pruned") or 0)
        for rn in (r.get("per_route") or {}):
            routes.add(rn)
        if r.get("blocked"):
            blocked += 1
        elif (r.get("failed") or 0) > 0:
            failed += 1
        elif (r.get("partial") or 0) > 0:
            partial += 1
        else:
            clean += 1
        sec = r.get("elapsed_sec")
        if isinstance(sec, (int, float)) and sec >= 0:
            durations.append(float(sec))
        for f in (r.get("failures") or []):
            rn = f.get("route") or ""
            rp = f.get("repo") or ""
            if rn:
                routes.add(rn)
            if rp and rp not in ("-", "?", "prune"):
                key = "%s/%s" % (rn, rp) if rn else rp
                flaky[key] = flaky.get(key, 0) + 1
    streak = 0
    for r in reversed(real):
        if r.get("blocked") or (r.get("failed") or 0) > 0 or (r.get("partial") or 0) > 0:
            break
        streak += 1
    durations.sort()
    median_sec = None
    p95_sec = None
    if durations:
        mid = len(durations) // 2
        median_sec = round(durations[mid] if len(durations) % 2 else (durations[mid - 1] + durations[mid]) / 2.0, 1)
        p95_idx = min(len(durations) - 1, max(0, int(len(durations) * 0.95) - (0 if len(durations) == 1 else 1)))
        p95_sec = round(durations[p95_idx], 1)
    top_flaky = [{"repo": k, "failures": v}
                 for k, v in sorted(flaky.items(), key=lambda kv: (-kv[1], kv[0]))
                 if v >= 2][:6]
    return {
        "total_runs": total,
        "clean_runs": clean,
        "partial_runs": partial,
        "failed_runs": failed,
        "blocked_runs": blocked,
        "success_rate": round(100.0 * clean / total, 1) if total else None,
        "clean_streak": streak,
        "median_sec": median_sec,
        "p95_sec": p95_sec,
        "total_pruned": total_pruned,
        "flaky_repos": top_flaky,
        "routes": sorted(routes),
    }


def _record_outcome(r):
    if r.get("blocked"):
        return "blocked"
    if r.get("dry_run"):
        return "dry"
    bad = (r.get("failed") or 0) + (r.get("partial") or 0)
    if r.get("skipped") and not r.get("repos") and not bad:
        return "skipped"
    if (r.get("failed") or 0) > 0:
        return "failed"
    if (r.get("partial") or 0) > 0:
        return "partial"
    return "ok"


def h_history(handler):
    n = (handler._qs().get("n") or ["40"])[0]
    try:
        n = max(1, min(200, int(n)))
    except ValueError:
        raise _Http(400, "n must be a number")
    recs = SYNC.last_records(n)
    pub = [_public_record(r) for r in recs]
    spark_points = [{
        "elapsed_sec": r.get("elapsed_sec") if isinstance(r.get("elapsed_sec"), (int, float)) else None,
        "outcome": _record_outcome(r),
        "finished_at": r.get("finished_at"),
        "ok": r.get("ok", 0),
        "partial": r.get("partial", 0),
        "failed": r.get("failed", 0),
        "repos": r.get("repos", 0),
    } for r in pub[-30:]]
    handler._json({
        "records": pub,
        "spark": [r.get("elapsed_sec", 0) or 0 for r in pub[-30:]],
        "spark_points": spark_points,
        "stats": _history_stats(pub),
    })


def h_settings_get(handler):
    cfg = C.load_config()
    st = _public_settings(cfg)
    a = get_auth()
    st["paths"] = {"config": C.CONFIG_FILE, "mirror": C.MIRROR_DIR,
                   "log": C.log_file(), "data": C.DATA_DIR}
    st["schedules"] = {k: v["label"] for k, v in C.SCHEDULES.items()}
    st["themes"] = list(C.THEMES)
    st["scheduler"] = _cached_scheduler()
    st["next_run"] = _cached_next_run()
    st["version"] = __version__
    st["auth"] = {"password_set": bool(a),
                  "username": a.get("username") if a else ""}
    handler._json({"settings": st})


def _apply_setting(st, key, body, cast, choices=None):
    if key not in body or body[key] in (None, ""):
        return
    try:
        val = cast(body[key])
    except (TypeError, ValueError):
        raise _Http(400, "invalid %s" % key)
    if choices and val not in choices:
        raise _Http(400, "invalid %s: %r" % (key, body[key]))
    st[key] = val


def h_settings_put(handler):
    b = handler._body()

    def do(cfg):
        st = cfg.setdefault("settings", {})
        _apply_setting(st, "workers", b, int, [1, 2, 4, 8])
        _apply_setting(st, "mode", b, str, ["safe", "full"])
        _apply_setting(st, "auto_prune", b, bool)
        if st.get("mode") == "safe":
            st["auto_prune"] = False
        _apply_setting(st, "mesh_conflict", b, str, ["newest", "skip"])
        _apply_setting(st, "schedule", b, str, list(C.SCHEDULES))
        _apply_setting(st, "include_forks", b, bool)
        _apply_setting(st, "pace", b, float, [0, 1, 2, 5, 10])
        _apply_setting(st, "relax_protection", b, bool)
        _apply_setting(st, "token_warn_days", b, int, [7, 14, 30, 60, 90])
        _apply_setting(st, "min_free_gb", b, float,
                       [0, 0.25, 0.5, 1, 2, 5, 10])
        if b.get("apply_to_routes"):
            for r in cfg.get("routes", []):
                for k in ("mode", "auto_prune", "schedule", "workers",
                          "mesh_conflict", "include_forks"):
                    r.pop(k, None)
                if r.get("direction") != "mesh":
                    if st.get("mode") == "full" and st.get("auto_prune"):
                        r["prune_repos"] = sorted(set(r.get("targets") or []))
                    else:
                        r.pop("prune_repos", None)
            _drop_compare_cache()
        # Sync hooks execute OS binaries and must not be newly set from the
        # browser (prevents web-cookie-to-RCE). Clearing an existing hook or
        # saving unchanged values still succeeds cleanly.
        for key, name in (("hook_pre", "pre"), ("hook_post", "post")):
            if key in b:
                hooks = st.setdefault("hooks", {})
                cur = (hooks.get(name) or "").strip()
                v = (b.get(key) or "").strip()
                if not v:
                    hooks.pop(name, None)
                elif v != cur:
                    raise _Http(403, "sync hooks can only be set via CLI or config.json (read-only in Web UI for security)")
        _apply_setting(st, "theme", b, str, list(C.THEMES))
        if "trusted_proxies" in b:
            st["trusted_proxies"] = _clean_cidrs(b["trusted_proxies"])
        notify = st.setdefault("notify", {})
        if "on" in b:
            if b["on"] not in ("failure", "success", "always", "never"):
                raise _Http(400, "bad notify mode")
            notify["on"] = b["on"]
        # explicit removal: the fields are write-only, so a blank value
        # means "keep"; only a named clear removes a stored secret
        for what in (b.get("clear_notify") or []):
            if what == "discord":
                notify.pop("discord_webhook", None)
            elif what == "slack":
                notify.pop("slack_webhook", None)
            elif what == "telegram":
                notify.pop("telegram_token", None)
                notify.pop("telegram_chat_id", None)
            elif what == "ntfy":
                notify.pop("ntfy_url", None)
                notify.pop("ntfy_token", None)
            elif what == "webhook":
                notify.pop("webhook_url", None)
            elif what == "smtp":
                for k in ("smtp_host", "smtp_port", "smtp_user",
                          "smtp_password", "smtp_from", "smtp_to",
                          "smtp_tls"):
                    notify.pop(k, None)
            else:
                raise _Http(400, "unknown notify target: %r" % (what,))
        if (b.get("discord_webhook") or "").strip():
            url = b["discord_webhook"].strip()
            if not NT.discord_url_ok(url):
                raise _Http(400, "that is not a complete Discord webhook URL")
            notify["discord_webhook"] = url
        if (b.get("slack_webhook") or "").strip():
            surl = b["slack_webhook"].strip()
            if not NT.slack_url_ok(surl):
                raise _Http(400, "that is not a valid Slack webhook URL (https://hooks.slack.com/services/...)")
            notify["slack_webhook"] = surl
        if "notify_events" in b:
            evs = [str(e).strip().lower() for e in (b.get("notify_events") or [])
                   if str(e).strip().lower() in ("updated", "diverged", "error", "repaired")]
            notify["events"] = evs
        if "notify_repos" in b:
            raw_r = b.get("notify_repos")
            if isinstance(raw_r, str):
                raw_r = [x.strip() for x in raw_r.split(",") if x.strip()]
            notify["repos"] = [str(x).strip() for x in (raw_r or []) if str(x).strip()][:200]
        if (b.get("telegram_token") or "").strip():
            tok = b["telegram_token"].strip()
            if "telegram_chat_id" in b and b["telegram_chat_id"] is not None:
                chat = str(b["telegram_chat_id"]).strip()
            else:
                chat = (notify.get("telegram_chat_id") or "").strip()
            if not chat:
                raise _Http(400, "telegram needs a chat id too")
            notify["telegram_token"] = tok
            notify["telegram_chat_id"] = chat
        elif "telegram_chat_id" in b and b["telegram_chat_id"] is not None:
            chat = str(b["telegram_chat_id"]).strip()
            if notify.get("telegram_token"):
                if not chat:
                    raise _Http(400, "telegram needs a chat id too")
                notify["telegram_chat_id"] = chat
            elif chat:
                raise _Http(400, "telegram needs a bot token too")
        if (b.get("ntfy_url") or "").strip():
            url = b["ntfy_url"].strip()
            if not NT.http_url_ok(url):
                raise _Http(400, "ntfy needs an http(s) topic URL")
            notify["ntfy_url"] = url
        if (b.get("ntfy_token") or "").strip():
            notify["ntfy_token"] = b["ntfy_token"].strip()
        if (b.get("webhook_url") or "").strip():
            url = b["webhook_url"].strip()
            if not NT.http_url_ok(url):
                raise _Http(400, "the webhook needs an http(s) URL")
            notify["webhook_url"] = url
        # email: the host/recipient are not secrets, so they round-trip and
        # can be edited; the password is write-only like every other secret
        for key in ("smtp_host", "smtp_user", "smtp_from", "smtp_to"):
            if key in b:
                notify[key] = (b.get(key) or "").strip()
        if "smtp_port" in b:
            try:
                port = int(b.get("smtp_port") or 587)
            except (TypeError, ValueError):
                raise _Http(400, "smtp_port must be a number")
            if not 1 <= port <= 65535:
                raise _Http(400, "smtp_port must be 1-65535")
            notify["smtp_port"] = port
        if "smtp_tls" in b:
            notify["smtp_tls"] = bool(b["smtp_tls"])
        if (b.get("smtp_password") or "").strip():
            notify["smtp_password"] = b["smtp_password"].strip()
        problem = NT.problem({"settings": st})
        if problem:
            raise _Http(400, problem)
        _invalidate("health")
        _audit("settings updated")
        return {"ok": True}

    payload, code = _locked(do)
    _redactor().reload()
    _invalidate("health", "next", "sched", "proxies")
    handler._json(payload, code)


def _in_cidrs(ip, cidrs):
    for cidr in cidrs or []:
        try:
            if ip in ipaddress.ip_network(cidr, strict=False):
                return True
        except ValueError:
            continue
    return False


def _forwarded_ip(peer, forwarded, trusted):
    """the client address from an X-Forwarded-For chain.

    Behind nginx/Caddy every request arrives from the proxy, so throttling on
    the peer address locks out *everyone* after one attacker and the audit log
    names only the proxy. The header is client-controlled, so it is read only
    when the peer is trusted: the right-most entry that is not itself a
    trusted proxy (right-most, because a client can prepend anything).
    """
    if not trusted:
        return peer          # nobody is a proxy here: the header is a claim
    hops = [h.strip() for h in str(forwarded or "").split(",") if h.strip()]
    for hop in reversed(hops):
        try:
            addr = ipaddress.ip_address(hop)
        except ValueError:
            continue
        if not _in_cidrs(addr, trusted):
            return hop
    return peer


def _clean_cidrs(value):
    """validate settings.trusted_proxies: list or comma/space separated text.

    A typo here silently disables the X-Forwarded-For handling it is meant to
    enable, so bad entries are rejected at save time with the offending value
    named, instead of being dropped later inside a request.
    """
    if isinstance(value, str):
        value = value.replace(";", ",").replace("\n", ",").split(",")
    if not isinstance(value, (list, tuple)):
        raise _Http(400, "trusted_proxies must be a list of CIDRs")
    out = []
    for item in value:
        for cidr in str(item).replace(",", " ").split():
            cidr = cidr.strip()
            if not cidr:
                continue
            try:
                net = ipaddress.ip_network(cidr, strict=False)
            except ValueError:
                raise _Http(400, "not a CIDR: %r (e.g. 10.0.0.0/8, "
                                 "192.168.0.0/16, 127.0.0.1/32)" % cidr)
            out.append(str(net))
    return out


def h_notify_test(handler):
    cfg = C.load_config()
    ok, msg = NT.notify_test(cfg)
    handler._json({"ok": bool(ok), "message": _redactor().redact(msg or "")})


def h_config_export(handler):
    """download the config with every credential blanked.

    `gitsync config export` already does this; the web UI is where an
    operator is when they decide to back the config up, and the stripped
    form is safe to keep in a downloads folder. Import stays on the CLI:
    pasting a config (which may carry tokens) into a browser is a worse
    idea than `gitsync config import FILE`, and that path already backs
    the current config up first.
    """
    try:
        text, removed = C.export_config()
    except OSError as e:
        raise _Http(500, "cannot export the config: %s" % e)
    body = text.encode("utf-8")
    handler._send(200, body, "application/json", extra={
        "Content-Disposition": 'attachment; filename="gitsync-config.json"',
        "X-Gitsync-Redacted-Fields": str(len(removed)),
        "Cache-Control": "no-store",
    })


def h_config_import(handler):
    """merge a pasted config, keeping the credentials already on this box.

    Validates platforms, local paths, URLs, CIDRs, and strips web-supplied
    hooks before handing to C.import_config().
    """
    b = handler._body()
    text = (b.get("config") or "")
    if not isinstance(text, str) or not text.strip():
        raise _Http(400, "paste a gitsync config export first")
    if len(text) > 512 * 1024:
        raise _Http(400, "that config is too large to paste")
    try:
        incoming = json.loads(text)
    except ValueError as e:
        raise _Http(400, "not valid JSON: %s" % str(e)[:120])
    if not isinstance(incoming, dict):
        raise _Http(400, "not a gitsync config (expected an object)")
    # Validate imported platform paths/URLs and block hooks RCE via web import
    for pname, pspec in (incoming.get("platforms") or {}).items():
        if not isinstance(pspec, dict):
            raise _Http(400, "platform '%s' must be an object" % pname)
        if not _valid_name(pname):
            raise _Http(400, "invalid platform name '%s'" % pname)
        ptype = pspec.get("type") or ""
        if ptype and ptype not in C.PLATFORM_TYPES:
            raise _Http(400, "unknown platform type '%s'" % ptype)
        if pspec.get("url") and not _valid_platform_url(pspec.get("url")):
            raise _Http(400, "invalid URL on platform '%s'" % pname)
        if pspec.get("url_template"):
            ut = str(pspec.get("url_template")).strip()
            if ut.startswith("-") or ut.lower().startswith("ext::"):
                raise _Http(400, "unsafe url_template on platform '%s'" % pname)
        if ptype == "local" and pspec.get("path") and not _valid_local_path(pspec.get("path")):
            raise _Http(400, "unsafe local path on platform '%s'" % pname)
    inc_settings = incoming.get("settings")
    if isinstance(inc_settings, dict):
        inc_hooks = inc_settings.get("hooks")
        if isinstance(inc_hooks, dict) and any((inc_hooks.get(k) or "").strip() for k in ("pre", "post")):
            raise _Http(403, "imported config contains sync hooks; edit hooks in config.json or via CLI")
        if "trusted_proxies" in inc_settings and inc_settings["trusted_proxies"]:
            _clean_cidrs(inc_settings["trusted_proxies"])
    fd, tmp = tempfile.mkstemp(prefix="gitsync-import-", suffix=".json",
                               dir=C.CONFIG_DIR)
    os.close(fd)
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        summary = C.import_config(tmp, replace=bool(b.get("replace")))
    except C.ConfigImportError as e:
        raise _Http(400, str(e))
    except OSError as e:
        raise _Http(500, "cannot import: %s" % e)
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass
    _redactor().reload()
    _drop_compare_cache()
    _audit("config imported from the web UI")
    _invalidate("platforms", "routes", "settings", "next", "sched", "health", "proxies")
    handler._json({"ok": True, "summary": summary})


def h_scopes(handler):
    out = []
    for ptype in C.PLATFORM_TYPES:
        g = PERM.guide(ptype)
        out.append({"type": ptype, "title": g["title"],
                    "token_url": g.get("token_url", ""),
                    "minimum": g["minimum"],
                    "scopes": [{"scope": s, "why": w} for s, w in
                               g.get("scopes", [])],
                    "alt_auth": g.get("alt_auth", ""),
                    "env": g.get("env", "")})
    handler._json({"scopes": out})


def _compute_health():
    cfg = C.load_config()
    try:
        tok = TK.check(cfg)
        tokens = [{"platform": t["platform"], "type": t.get("type"),
                   "level": t.get("level"), "note": t.get("note", ""),
                   "days_left": t.get("days_left"),
                   "expires_at": t.get("expires_at")} for t in tok]
        tok_summary = TK.summary(tok)
        tok_bad = bool(TK.bad(tok))
    except Exception:
        tokens, tok_summary, tok_bad = [], "tokens: unknown", False
    disk = {"mirrors": 0, "size": 0, "free": None, "total": None,
            "pct": None, "min_free_gb": float(C.setting(cfg, "min_free_gb", 0) or 0)}
    top_mirrors = []
    try:
        ms = DK.mirrors()
        free, tot = DK.fs_free(C.MIRROR_DIR)
        disk["mirrors"] = len(ms)
        disk["size"] = sum(m[2] for m in ms)
        disk["free"], disk["total"] = free, tot
        if tot:
            disk["pct"] = int(100.0 * (tot - free) / tot)
        now_ts = time.time()
        for name, _path, sz, mt in ms[:8]:
            top_mirrors.append({
                "name": name,
                "bytes": sz,
                "human": DK.human(sz),
                "age_days": round(max(0.0, (now_ts - mt) / 86400.0), 1),
            })
        with _cache_lock:
            _cache["hub_size"] = (
                {"mirrors": disk["mirrors"], "bytes": disk["size"]},
                time.time(),
            )
    except Exception:
        pass
    wh = {"secret_set": bool(WH.get_secret()),
          "active": S.webhooks_active()}
    return {"tokens": tokens, "token_summary": tok_summary,
            "token_bad": tok_bad, "disk": disk, "top_mirrors": top_mirrors,
            "webhooks": wh,
            "disk_human": {"size": DK.human(disk["size"]),
                           "free": DK.human(disk["free"]) if disk["free"]
                           else None,
                           "total": DK.human(disk["total"]) if disk["total"]
                           else None}}


def h_diagnostic_bundle(handler):
    """Secret-redacted operational snapshot for troubleshooting/support."""
    cfg = C.load_config()
    health, _ = _cached_swr("health", 60, _compute_health, {}, force=False, persist=True)
    recs = [_public_record(r) for r in SYNC.last_records(10)]
    bundle = {
        "gitsync_version": __version__,
        "python_version": sys.version.split()[0],
        "platform_os": sys.platform,
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scheduler": _cached_scheduler(),
        "next_run": _cached_next_run(),
        "settings": _public_settings(cfg),
        "platforms": [_public_platform(n, p) for n, p in (cfg.get("platforms") or {}).items()],
        "routes": [_route_view(cfg, r) for r in C.routes(cfg)],
        "health": health,
        "history_stats": _history_stats(recs),
        "recent_runs": recs[-5:],
    }
    raw = _redactor().redact(json.dumps(bundle, indent=2))
    handler._send(200, raw.encode("utf-8"), "application/json", extra={
        "Cache-Control": "no-store",
    })


def h_health(handler):
    force = (handler._qs().get("refresh") or [None])[0] == "1"
    res, _ = _cached_swr("health", 60, _compute_health, {}, force=force, persist=True)
    handler._json(res)


def h_scheduler_install(handler):
    b = handler._body()

    def do(cfg):
        key = b.get("schedule") or C.finest_schedule(cfg) \
            or C.setting(cfg, "schedule", "hourly")
        if key != "off" and key not in C.SCHEDULES:
            raise _Http(400, "unknown schedule '%s' (choose from: %s)"
                        % (key, ", ".join(C.SCHEDULES)))
        if key == "off" or b.get("schedule"):
            # persist under the same lock as every other config write
            cfg.setdefault("settings", {})["schedule"] = key
        return key

    key, code = _locked(do)
    if code != 200:
        handler._json(key, code)
        return
    if key == "off":
        S.uninstall_systemd(system=True)
        S.uninstall_systemd()
        S.install_cron("off")
        _audit("scheduler disabled")
        _invalidate("next", "sched")
        return handler._json({"ok": True, "status": "scheduler disabled"})
    _invalidate("next", "sched")
    if b.get("cron") or not S.have_systemd():
        S.install_cron(key)
        _audit("scheduler installed (cron): %s" % key)
        return handler._json({"ok": True,
                              "status": "cron: %s" % C.SCHEDULES[key]["label"]})
    if S.install_systemd(key):
        _audit("scheduler installed (systemd): %s" % key)
        return handler._json({"ok": True,
                              "status": "timer: %s"
                              % C.SCHEDULES[key]["label"]})
    S.install_cron(key)
    _audit("scheduler installed (cron fallback): %s" % key)
    handler._json({"ok": True,
                   "status": "cron (systemd failed): %s"
                   % C.SCHEDULES[key]["label"]})


def h_webhooks_get(handler):
    cfg = C.load_config()
    endpoints = []
    for name, p in (cfg.get("platforms") or {}).items():
        if p.get("enabled") and p.get("type") in WH.AUTH_STYLE:
            endpoints.append({"name": name, "type": p.get("type"),
                              "path": "/hook/%s" % name})
    handler._json({"secret_set": bool(WH.get_secret()),
                   "active": S.webhooks_active(), "port": WH.DEFAULT_PORT,
                   "endpoints": endpoints})


def h_webhooks_action(handler):
    b = handler._body()
    action = b.get("action")
    if action == "rotate":
        WH.rotate_secret()
        _redactor().reload()
        _say("  %s new webhook secret generated — read it with: "
             "gitsync webhooks --secret --show" % _c("33", "[web]"))
        _audit("webhook secret rotated")
        return handler._json({"ok": True, "secret_set": True,
                              "note": "secret generated; view it with "
                              "'gitsync webhooks --secret --show'"})
    if action == "install":
        # match the CLI default (127.0.0.1); front it with a proxy/tunnel to
        # let platforms reach it — one exposure policy, not two
        ok = S.install_webhooks(port=WH.DEFAULT_PORT, bind="127.0.0.1")
        _audit("webhook service install: %s" % ("ok" if ok else "failed"))
        return handler._json({"ok": bool(ok),
                              "status": "installed" if ok
                              else "install failed (needs systemd)"})
    if action == "stop":
        ok = S.uninstall_webhooks()
        _audit("webhook service removed")
        return handler._json({"ok": True,
                              "status": "removed" if ok else "not installed"})
    raise _Http(400, "unknown webhook action")


def h_sync_start(handler):
    if _engine_sync_busy():
        _audit("409 sync start refused (engine lock held) from %s"
               % handler._client_ip())
        return handler._err(409, "a sync is already running")
    b = handler._body()
    argv = ["sync"]
    if b.get("route"):
        if not _valid_name(b["route"]):
            raise _Http(400, "invalid route name")
        argv += ["--route", b["route"]]
    if b.get("to"):
        if not _valid_name(b["to"]):
            raise _Http(400, "invalid target name")
        argv += ["--to", b["to"]]
    repos = _clean_repo_list(b.get("repos"))
    if repos:
        argv += ["--repos", ",".join(repos)]
    dry = bool(b.get("dry_run"))
    if dry:
        argv += ["--dry-run"]
    if b.get("retry_failed"):
        argv += ["--retry-failed"]
    if b.get("force"):
        # the TUI and the CLI can run while globally paused; without this
        # the WebUI's Pause button was a one-way door
        argv += ["--force"]
    try:
        job = start_job("sync", [sys.executable, "-m", "gitsync"] + argv,
                        mutating=True)
    except Exception:
        return handler._err(500, "could not start the sync")
    if job is None:
        return handler._err(409, "another job is already running")
    global _current_sync
    _current_sync = job
    _audit("sync started (%s) route=%s to=%s repos=%d dry=%s from %s"
           % (job.id, b.get("route") or "*", b.get("to") or "*",
              len(repos), dry, handler._client_ip()))
    handler._json({"ok": True, "job_id": job.id, "dry_run": dry,
                   "kind": "sync"}, 202)


def h_sync_cancel(handler):
    """stop the running sync/job — the WebUI had no equivalent of the TUI's
    X or Ctrl-C, so a runaway sync could only be stopped from a terminal."""
    job = _current_sync
    proc = getattr(job, "proc", None) if job else None
    if not job or job.done or proc is None or proc.poll() is not None:
        return handler._err(409, "nothing is running")
    try:
        if hasattr(os, "killpg") and hasattr(os, "getpgid"):
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        else:
            proc.terminate()
    except ProcessLookupError:
        pass
    except Exception as e:
        return handler._err(500, "could not stop it: %s" % str(e)[:80])
    _audit("sync cancelled from %s" % handler._client_ip())
    handler._json({"ok": True, "job_id": job.id})


def h_sync_state(handler):
    job = _current_sync
    if not job:
        busy = _engine_sync_busy()
        return handler._json({"syncing": busy, "job_id": None,
                              "progress": {"done": 0, "total": 0}})
    snap = job.snapshot()
    handler._json({"syncing": not job.done, "job_id": job.id,
                   "progress": snap["progress"], "done": job.done,
                   "exit": job.exit, "kind": job.kind})


def h_sync_stream(handler):
    jid = (handler._qs().get("job_id") or [None])[0]
    job = _jobs.get(jid) if jid else _current_sync
    if not job:
        return handler._err(404, "no such job")
    handler._sse(job)


def h_compare_cached(handler):
    """the last compare matrices, so the Repos page renders without a click.

    One matrix per route: a config can have several (one-way and mesh), and
    the page needs the one it is showing, not whichever ran last.
    """
    data = _CMP_CACHE["data"]
    if not data or (time.time() - _CMP_CACHE["at"]) > _CMP_TTL:
        return handler._json({"cached": False, "routes": []})
    handler._json({"cached": True,
                   "age_sec": int(time.time() - _CMP_CACHE["at"]),
                   "routes": [data[k] for k in sorted(data)]})


def h_job_start(handler):
    b = handler._body()
    kind = (b.get("kind") or "").strip()
    try:
        argv, mutating = _tool_argv(kind, b)
    except (ValueError, TypeError) as e:
        return handler._err(400, str(e)[:160])
    try:
        job = start_job(kind, [sys.executable, "-m", "gitsync"] + argv,
                        mutating=mutating)
    except Exception:
        return handler._err(500, "could not start the job")
    if job is None:
        return handler._err(409, "another job is already running")
    _audit("tool '%s' started (%s) from %s" % (kind, job.id,
                                               handler._client_ip()))
    handler._json({"ok": True, "job_id": job.id, "kind": kind}, 202)


def h_job_state(handler, job_id):
    job = _jobs.get(job_id)
    if not job:
        return handler._err(404, "no such job")
    snap = job.snapshot()
    with job.cond:
        snap["lines"] = [_redactor().redact(l) for l in job.lines[-2000:]]
    handler._json(snap)


def h_job_stream(handler, job_id):
    job = _jobs.get(job_id)
    if not job:
        return handler._err(404, "no such job")
    handler._sse(job)


def _locked(fn):
    """Run fn(cfg)->payload under the config process-lock + flock (via
    C.update), then save. fn may raise _Http(code,msg) to abort without
    saving. Returns (payload, http_code)."""
    try:
        return C.update(fn), 200
    except _Http as h:
        return {"error": h.msg}, h.code


# ---------------------------------------------------------------- routing table

ROUTES = [
    ("GET", re.compile(r"^/api/auth$"), lambda h: h_auth_info(h)),
    ("POST", re.compile(r"^/api/auth/password$"), lambda h: h_set_password(h)),
    ("POST", re.compile(r"^/api/session$"), lambda h: h_login(h)),
    ("GET", re.compile(r"^/api/session$"), lambda h: h_session(h)),
    ("DELETE", re.compile(r"^/api/session$"), lambda h: h_logout(h)),
    ("POST", re.compile(r"^/api/logout$"), lambda h: h_logout(h)),
    ("GET", re.compile(r"^/api/logout$"), lambda h: h_logout(h)),
    ("GET", re.compile(r"^/api/sessions$"), lambda h: h_sessions_list(h)),
    ("POST", re.compile(r"^/api/sessions/revoke-all$"),
     lambda h: h_sessions_revoke_all(h)),
    ("GET", re.compile(r"^/api/status$"), lambda h: h_status(h)),
    ("GET", re.compile(r"^/metrics$"), lambda h: h_metrics(h)),
    ("POST", re.compile(r"^/api/pause$"), lambda h: h_pause(h)),
    ("POST", re.compile(r"^/api/auth/github/device/start$"),
     lambda h: h_github_device_start(h)),
    ("POST", re.compile(r"^/api/auth/github/device/poll$"),
     lambda h: h_github_device_poll(h)),
    ("GET", re.compile(r"^/api/platforms$"), lambda h: h_platforms(h)),
    ("POST", re.compile(r"^/api/platforms$"), lambda h: h_platform_add(h)),
    ("PUT", re.compile(r"^/api/platforms/(?P<name>[^/]+)$"),
     lambda h, name: h_platform_edit(h, name)),
    ("DELETE", re.compile(r"^/api/platforms/(?P<name>[^/]+)$"),
     lambda h, name: h_platform_delete(h, name)),
    ("POST", re.compile(r"^/api/platforms/(?P<name>[^/]+)/test$"),
     lambda h, name: h_platform_test(h, name)),
    ("POST", re.compile(r"^/api/platforms/(?P<name>[^/]+)/toggle$"),
     lambda h, name: h_platform_toggle(h, name)),
    ("GET", re.compile(r"^/api/repos$"), lambda h: h_repos(h)),
    ("GET", re.compile(r"^/api/repos/archive$"), lambda h: h_repo_archive(h)),
    ("GET", re.compile(r"^/api/repos/inspect$"), lambda h: h_repo_inspect(h)),
    ("GET", re.compile(r"^/api/repos/tree$"), lambda h: h_repo_tree(h)),
    ("GET", re.compile(r"^/api/repos/blob$"), lambda h: h_repo_blob(h)),
    ("GET", re.compile(r"^/api/repos/commits$"), lambda h: h_repo_commits(h)),
    ("GET", re.compile(r"^/api/repos/commit$"), lambda h: h_repo_commit(h)),
    ("GET", re.compile(r"^/api/repos/diff$"), lambda h: h_repo_diff(h)),
    ("GET", re.compile(r"^/api/repos/bundle$"), lambda h: h_repo_bundle_get(h)),
    ("POST", re.compile(r"^/api/repos/bundle$"), lambda h: h_repo_bundle_post(h)),
    ("POST", re.compile(r"^/api/repos/create$"), lambda h: h_repo_create(h)),
    ("POST", re.compile(r"^/api/repos/branch$"), lambda h: h_repo_branch(h)),
    ("POST", re.compile(r"^/api/repos/tag$"), lambda h: h_repo_tag(h)),
    ("POST", re.compile(r"^/api/repos/meta$"), lambda h: h_repo_meta(h)),
    ("POST", re.compile(r"^/api/repos/delete$"), lambda h: h_repo_delete(h)),
    ("DELETE", re.compile(r"^/api/repos/delete$"), lambda h: h_repo_delete(h)),
    ("POST", re.compile(r"^/api/repos/maint$"), lambda h: h_repo_maint(h)),
    ("POST", re.compile(r"^/api/repos/resolve-conflict$"),
     lambda h: h_repo_resolve_conflict(h)),
    ("GET", re.compile(r"^/api/verify/report$"), lambda h: h_verify_report(h)),
    ("POST", re.compile(r"^/api/repos/quick-add$"),
     lambda h: h_repo_quick_add(h)),
    ("POST", re.compile(r"^/api/repos/branches-probe$"),
     lambda h: h_repo_branches_probe(h)),
    ("POST", re.compile(r"^/api/repos/repo-meta$"),
     lambda h: h_repo_set_meta(h)),
    ("POST", re.compile(r"^/api/repos/selection-file$"),
     lambda h: h_selection_file(h)),
    ("GET", re.compile(r"^/api/routes$"), lambda h: h_routes(h)),
    ("POST", re.compile(r"^/api/routes$"), lambda h: h_route_add(h)),
    ("PUT", re.compile(r"^/api/routes/(?P<name>[^/]+)$"),
     lambda h, name: h_route_edit(h, name)),
    ("DELETE", re.compile(r"^/api/routes/(?P<name>[^/]+)$"),
     lambda h, name: h_route_delete(h, name)),
    ("POST", re.compile(r"^/api/routes/(?P<name>[^/]+)/pause$"),
     lambda h, name: h_route_pause(h, name)),
    ("POST", re.compile(r"^/api/routes/(?P<name>[^/]+)/resume$"),
     lambda h, name: h_route_resume(h, name)),
    ("GET", re.compile(r"^/api/stars$"), lambda h: h_stars(h)),
    ("POST", re.compile(r"^/api/stars/copy$"), lambda h: h_stars_copy(h)),
    ("GET", re.compile(r"^/api/log$"), lambda h: h_log(h)),
    ("GET", re.compile(r"^/api/log/download$"), lambda h: h_log_download(h)),
    ("GET", re.compile(r"^/api/history$"), lambda h: h_history(h)),
    ("GET", re.compile(r"^/api/settings$"), lambda h: h_settings_get(h)),
    ("PUT", re.compile(r"^/api/settings$"), lambda h: h_settings_put(h)),
    ("POST", re.compile(r"^/api/notify/test$"), lambda h: h_notify_test(h)),
    ("POST", re.compile(r"^/api/config/import$"), lambda h: h_config_import(h)),
    ("GET", re.compile(r"^/api/config/export$"), lambda h: h_config_export(h)),
    ("GET", re.compile(r"^/api/scopes$"), lambda h: h_scopes(h)),
    ("GET", re.compile(r"^/api/health$"), lambda h: h_health(h)),
    ("GET", re.compile(r"^/api/diagnostic-bundle$"),
     lambda h: h_diagnostic_bundle(h)),
    ("POST", re.compile(r"^/api/scheduler/install$"),
     lambda h: h_scheduler_install(h)),
    ("GET", re.compile(r"^/api/webhooks$"), lambda h: h_webhooks_get(h)),
    ("POST", re.compile(r"^/api/webhooks$"), lambda h: h_webhooks_action(h)),
    ("POST", re.compile(r"^/api/sync$"), lambda h: h_sync_start(h)),
    ("POST", re.compile(r"^/api/sync/cancel$"), lambda h: h_sync_cancel(h)),
    ("GET", re.compile(r"^/api/sync/state$"), lambda h: h_sync_state(h)),
    ("GET", re.compile(r"^/api/sync/stream$"), lambda h: h_sync_stream(h)),
    ("GET", re.compile(r"^/api/compare$"), lambda h: h_compare_cached(h)),
    ("POST", re.compile(r"^/api/jobs$"), lambda h: h_job_start(h)),
    ("GET", re.compile(r"^/api/jobs/(?P<job_id>[^/]+)$"),
     lambda h, job_id: h_job_state(h, job_id)),
    ("GET", re.compile(r"^/api/jobs/(?P<job_id>[^/]+)/stream$"),
     lambda h, job_id: h_job_stream(h, job_id)),
]


# ---------------------------------------------------------------- server

class _Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, addr, handler, token, bind_host, extra_hosts):
        self.token = token
        self.bind_host = bind_host
        self.extra_hosts = extra_hosts
        super().__init__(addr, handler)
        self.port = self.server_address[1]   # actual bound port (may be 0→ephemeral)

    def handle_error(self, request, client_address):
        _cls, exc, _tb = sys.exc_info()
        if exc and isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


def _warm_startup():
    """pre-populate caches right after the server binds so first browser open is instant."""
    try:
        _refresh_sched_pair()
    except Exception:
        pass
    try:
        _cached_swr("platforms", 60, lambda: _probe_all(C.load_config()), [],
                    force=True, persist=True)
    except Exception:
        pass
    try:
        _cached_swr("health", 60, _compute_health, {}, force=True, persist=True)
    except Exception:
        pass


def serve(port=DEFAULT_PORT, bind=DEFAULT_BIND, allowed_hosts=None):
    token, generated = get_web_token()
    _redactor().reload()
    _warm_from_disk()
    extra = set(h.lower() for h in (allowed_hosts or []))
    env_hosts = (os.environ.get("GITSYNC_ALLOWED_HOSTS") or "").split(",")
    extra |= {h.strip().lower() for h in env_hosts if h.strip()}
    handler = make_handler()
    try:
        httpd = _Server((bind, port), handler, token, bind, extra)
    except OSError as e:
        _say("cannot bind %s:%d — %s" % (bind, port, e))
        _say("another gitsync web instance may be running, or the port is "
             "taken. Pick another with --port.")
        return 1

    loop = _is_loopback(bind)
    _say("%s web UI on port %d" % (_c("32", "gitsync"), port))
    _say("  this machine : http://127.0.0.1:%d" % port)
    if loop:
        _say("  bound to %s — reachable from this machine only." % bind)
        _say("  to reach it from other devices: gitsync web --bind 0.0.0.0 "
             "(or: gitsync web --install for always-on)")
    else:
        for ip in _local_ips():
            _say("  your network : http://%s:%d" % (ip, port))
        _say("%s bound to %s — reachable on your network. Authentication is "
             "REQUIRED on every request. Restrict with: gitsync web "
             "--bind 127.0.0.1" % (_c("33", "note:"), bind))
    if generated:
        _say("")
        # never print the token into the journal / a pipe — read the file
        if _TTY and not _UNDER_SYSTEMD:
            _say("  %s %s" % (_c("1", "access token (shown once):"), token))
        else:
            _say("  %s a new access token was generated; read it from:"
                 % _c("1", "note:"))
            _say("      %s   (mode 0600)" % _token_path())
        _say("  open the URL and paste this token to sign in.")
        _say("")
    else:
        src = "$GITSYNC_WEB_TOKEN" if os.environ.get("GITSYNC_WEB_TOKEN") \
            else _token_path()
        _say("  access token: from %s" % src)
        _say("  (lost it? delete that file and restart, or set "
             "GITSYNC_WEB_TOKEN)")
    if get_auth():
        _say("  sign in with username '%s' + password (or the access token)"
             % get_auth().get("username"))
    else:
        _say("  sign in with the access token — or set a username & password "
             "in Settings (or: gitsync web --set-password USER)")
    threading.Thread(target=_warm_startup, daemon=True, name="web-warmup").start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        _say("\nstopped")
    finally:
        httpd.server_close()
    return 0
