"""Platform adapters: GitHub, GitLab, Forgejo/Gitea, and local folders.

Every adapter exposes:
    test()          -> (ok: bool, info: str)
    user()          -> str | None
    list_repos()    -> [{"name", "private", "clone_url"}]   (the source side)
    ensure_repo(r)  -> push URL (creates the repo if missing)  (target side)
    repo_url(r)     -> expected URL, read-only (used by sync --dry-run)

Auth: tokens are embedded in URLs used by the tool (config file is 0600),
so no ambient git credential helper is required.
"""

import gzip
import hashlib
import http.client
import json
import os
import queue
import re
import shlex
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 60


def ssh_git_env(cfg, base_env=None):
    """Apply per-platform SSH private key (GIT_SSH_COMMAND) when configured."""
    raw = (cfg or {}).get("ssh_key") or ""
    raw = str(raw).strip()
    if not raw or any(ord(c) < 32 for c in raw):
        return base_env
    key_path = os.path.expanduser(raw)
    env = dict(base_env if base_env is not None else os.environ)
    env["GIT_SSH_COMMAND"] = "ssh -i %s -o IdentitiesOnly=yes -o BatchMode=yes" % shlex.quote(key_path)
    env["GIT_TERMINAL_PROMPT"] = "0"
    return env


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Strip auth headers whenever a redirect crosses hosts."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new_req = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new_req is None:
            return None
        old_host = (urllib.parse.urlsplit(req.full_url).netloc or "").lower()
        new_host = (urllib.parse.urlsplit(new_req.full_url).netloc or "").lower()
        if old_host != new_host:
            for h in ("Authorization", "PRIVATE-TOKEN", "Private-Token"):
                new_req.remove_header(h)
                new_req.unredirected_hdrs.pop(h, None)
                new_req.unredirected_hdrs.pop(h.title(), None)
        return new_req


_SAFE_OPENER = urllib.request.build_opener(_SafeRedirectHandler())


def _same_host(url, allowed_host):
    if not allowed_host:
        return True
    u_host = (urllib.parse.urlsplit(url or "").hostname or "").lower()
    a_host = (urllib.parse.urlsplit(allowed_host).hostname or allowed_host or "").lower()
    if not u_host or not a_host:
        return False
    return u_host == a_host or (a_host == "github.com" and u_host in ("api.github.com", "github.com"))


def _http_raw(method, url, token=None, data=None, headers=None, timeout=TIMEOUT,
              auth_style="token", max_bytes=26214400, allowed_host=None):
    """Fetch or upload raw bytes (release assets) with bounded memory."""
    hdrs = {"User-Agent": "gitsync"}
    if headers:
        hdrs.update(headers)
    if token and _same_host(url, allowed_host):
        if auth_style == "private-token":
            hdrs["PRIVATE-TOKEN"] = token
        elif auth_style == "bearer":
            hdrs["Authorization"] = "Bearer " + token
        else:
            hdrs["Authorization"] = "token " + token
    req = urllib.request.Request(url, data=data, method=method)
    for k, v in hdrs.items():
        req.add_header(k, v)
    try:
        opener = _SAFE_OPENER if urllib.request.urlopen is _ORIG_URLOPEN else None
        cm = opener.open(req, timeout=timeout) if opener else urllib.request.urlopen(req, timeout=timeout)
        with cm as r:
            buf = r.read(max_bytes + 1)
            if len(buf) > max_bytes:
                return 413, b""
            return r.status, buf
    except urllib.error.HTTPError as e:
        try:
            body = e.read(4096)
        finally:
            e.close()
        return e.code, body
    except Exception:
        return None, b""


def _short_text(err, limit=160):
    """last meaningful line of a CLI error"""
    lines = [l.strip() for l in (err or "").strip().splitlines() if l.strip()]
    return (lines[-1] if lines else "")[:limit]


def _url_quote(s):
    """quote a path segment for a URL (GitLab project paths need %2F)"""
    import urllib.parse
    return urllib.parse.quote(str(s), safe="")


def _norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def ssh_url(host, owner, name, port=None):
    """scp-style SSH url: git@host:owner/name.git (port: ssh://git@host:port/...)"""
    host = host.replace("https://", "").replace("http://", "").rstrip("/")
    if port and int(port) != 22:
        return "ssh://git@%s:%s/%s/%s.git" % (host, int(port), owner, name)
    return "git@%s:%s/%s.git" % (host, owner, name)


def _fs_safe(name):
    """a filesystem-safe folder name. Unicode letters survive.

    The old pattern was [^A-Za-z0-9._-], so every non-ASCII character became
    "_": "ünï" and "öñï" both became "_n_" and shared one folder (and one
    target repo). \\w is Unicode-aware, so those names round-trip.
    """
    return re.sub(r"[^\w.\-]", "_", str(name), flags=re.UNICODE)


def _fs_unique(name):
    """a folder name that is unique per *original* name.

    Sanitising is lossy — "a b" and "a_b" both map to "a_b" — so two repos
    shared one hub mirror and one target folder, and the second push failed
    with "destination path already exists" (or, with parallel workers,
    overwrote the first). A name that needs no change (every normal ASCII
    name) keeps its current path, so existing mirrors and targets are never
    migrated; only the lossy ones gain a short hash of the original.
    """
    name = str(name)
    safe = _fs_safe(name)
    if safe == name:
        return safe
    digest = hashlib.sha1(name.encode("utf-8")).hexdigest()[:6]
    return "%s-%s" % (safe, digest)


GIT_TIMEOUT = 14400        # long operations (clone/push) pass this explicitly
API_TIMEOUT = 120          # CLI/API calls (gh repo list, gh api, ...)


def run(cmd, cwd=None, timeout=300, env=None):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True,
                           stdin=subprocess.DEVNULL,
                           cwd=cwd, timeout=timeout, env=env)
        return r.returncode, r.stdout, r.stderr
    except subprocess.TimeoutExpired:
        return 124, "", "timeout after %ss" % timeout
    except Exception as e:
        return 1, "", str(e)


_ORIG_RUN = run
_ORIG_URLOPEN = urllib.request.urlopen
_HTTP_POOLS = {}
_HTTP_POOLS_LOCK = threading.Lock()
_HTTP_POOL_MAX = 6
_HTTP_POOL_IDLE_TTL = 45.0


def _has_proxy_env():
    for k in ("http_proxy", "https_proxy", "all_proxy",
              "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        if os.environ.get(k):
            return True
    return False


def _pool_get(scheme, netloc, timeout):
    key = (scheme, netloc)
    with _HTTP_POOLS_LOCK:
        q = _HTTP_POOLS.get(key)
        if q is None:
            q = queue.LifoQueue(maxsize=_HTTP_POOL_MAX)
            _HTTP_POOLS[key] = q
    now = time.time()
    while True:
        try:
            conn, at = q.get_nowait()
        except queue.Empty:
            break
        if now - at < _HTTP_POOL_IDLE_TTL and getattr(conn, "sock", None) is not None:
            conn.timeout = timeout
            if getattr(conn, "sock", None) is not None:
                try:
                    conn.sock.settimeout(timeout)
                except OSError:
                    try:
                        conn.close()
                    except Exception:
                        pass
                    continue
            return conn
        try:
            conn.close()
        except Exception:
            pass
    if scheme == "https":
        return http.client.HTTPSConnection(netloc, timeout=timeout)
    return http.client.HTTPConnection(netloc, timeout=timeout)


def _pool_put(scheme, netloc, conn):
    key = (scheme, netloc)
    with _HTTP_POOLS_LOCK:
        q = _HTTP_POOLS.get(key)
    if q is None or getattr(conn, "sock", None) is None:
        try:
            conn.close()
        except Exception:
            pass
        return
    try:
        q.put_nowait((conn, time.time()))
    except queue.Full:
        try:
            conn.close()
        except Exception:
            pass


def _decode_http_body(raw_bytes, headers):
    if headers.get("content-encoding", "").lower() == "gzip" and raw_bytes:
        try:
            raw_bytes = gzip.decompress(raw_bytes)
        except OSError:
            pass
    text = raw_bytes.decode("utf-8", errors="replace") if raw_bytes else ""
    try:
        return json.loads(text) if text else {}
    except ValueError:
        return text


def _http_urllib(method, url, headers, data, timeout, want_headers):
    for attempt in range(3):
        req = urllib.request.Request(url, data=data, method=method)
        for k, v in headers.items():
            req.add_header(k, v)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                hdrs = {k.lower(): v for k, v in r.headers.items()}
                parsed = _decode_http_body(raw, hdrs)
                return (r.status, parsed, hdrs) if want_headers \
                    else (r.status, parsed)
        except urllib.error.HTTPError as e:
            try:
                raw = e.read()
            finally:
                e.close()
            hdrs = {k.lower(): v for k, v in (e.headers or {}).items()}
            parsed = _decode_http_body(raw, hdrs) if raw else ""
            if e.code in (429, 500, 502, 503, 504) and attempt < 2:
                wait = 2 ** attempt
                try:
                    ra = e.headers.get("Retry-After") if e.headers else None
                    if ra:
                        wait = min(float(ra), 30)
                except (TypeError, ValueError):
                    pass
                time.sleep(wait)
                continue
            return (e.code, parsed, hdrs) if want_headers else (e.code, parsed)
        except Exception as e:
            return (None, str(e)[:200], {}) if want_headers else (None, str(e)[:200])
    return (None, "request failed after retries", {}) if want_headers else (None, "request failed after retries")


def _http(method, url, token=None, payload=None, timeout=TIMEOUT,
          auth_style="token", want_headers=False):
    """auth_style: 'token' (GitHub/Forgejo), 'private-token' or 'bearer' (GitLab)

    Uses a thread-safe keep-alive http.client connection pool with gzip when
    direct HTTP(S) applies, falling back to urllib when proxies are set or
    urllib.request.urlopen is monkeypatched (e.g. unit tests).

    want_headers=True returns (status, body, headers) instead of
    (status, body) — needed to read GitHub's token-expiry header.
    """
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Accept-Encoding": "gzip", "User-Agent": "gitsync"}
    if token:
        if auth_style == "private-token":
            headers["PRIVATE-TOKEN"] = token
        elif auth_style == "bearer":
            headers["Authorization"] = "Bearer " + token
        else:
            headers["Authorization"] = "token " + token
    if data is not None:
        headers["Content-Type"] = "application/json"

    parts = urllib.parse.urlsplit(url)
    if (urllib.request.urlopen is not _ORIG_URLOPEN
            or _has_proxy_env()
            or parts.scheme not in ("http", "https")
            or not parts.netloc):
        return _http_urllib(method, url, headers, data, timeout, want_headers)

    cur_url = url
    cur_method = method
    cur_data = data
    cur_headers = dict(headers)
    cur_headers["Connection"] = "keep-alive"

    for _redir in range(6):
        parts = urllib.parse.urlsplit(cur_url)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            return (None, "invalid redirect url", {}) if want_headers else (None, "invalid redirect url")
        path = parts.path or "/"
        if parts.query:
            path += "?" + parts.query

        status = None
        parsed = ""
        hdrs = {}
        for attempt in range(3):
            conn = None
            for sock_try in range(2):
                conn = _pool_get(parts.scheme, parts.netloc, timeout)
                reused = getattr(conn, "sock", None) is not None
                try:
                    conn.request(cur_method, path, body=cur_data, headers=cur_headers)
                    resp = conn.getresponse()
                    raw = resp.read()
                    status = resp.status
                    hdrs = {k.lower(): v for k, v in resp.getheaders()}
                    if resp.will_close or hdrs.get("connection", "").lower() == "close":
                        conn.close()
                    else:
                        _pool_put(parts.scheme, parts.netloc, conn)
                    conn = None
                    break
                except (http.client.RemoteDisconnected, BrokenPipeError,
                        ConnectionResetError, http.client.BadStatusLine) as e:
                    try:
                        conn.close()
                    except Exception:
                        pass
                    conn = None
                    # a cached idle socket closed by the server is normal: reconnect
                    # once transparently on a fresh socket
                    if reused and sock_try == 0:
                        continue
                    return (None, str(e)[:200], {}) if want_headers else (None, str(e)[:200])
                except Exception as e:
                    if conn is not None:
                        try:
                            conn.close()
                        except Exception:
                            pass
                    return (None, str(e)[:200], {}) if want_headers else (None, str(e)[:200])
            else:
                return (None, "connection reset", {}) if want_headers else (None, "connection reset")

            parsed = _decode_http_body(raw, hdrs)
            if 200 <= status < 300:
                return (status, parsed, hdrs) if want_headers else (status, parsed)
            if not raw:
                parsed = ""
            if status in (429, 500, 502, 503, 504) and attempt < 2:
                wait = 2 ** attempt
                try:
                    ra = hdrs.get("retry-after")
                    if ra:
                        wait = min(float(ra), 30)
                except (TypeError, ValueError):
                    pass
                time.sleep(wait)
                continue
            break

        if status in (301, 302, 303, 307, 308) and hdrs.get("location"):
            next_url = urllib.parse.urljoin(cur_url, hdrs["location"])
            next_parts = urllib.parse.urlsplit(next_url)
            if (next_parts.netloc or "").lower() != (parts.netloc or "").lower():
                cur_headers.pop("Authorization", None)
                cur_headers.pop("PRIVATE-TOKEN", None)
            if status in (301, 302, 303) and cur_method not in ("GET", "HEAD"):
                cur_method = "GET"
                cur_data = None
                cur_headers.pop("Content-Type", None)
            cur_url = next_url
            continue
        return (status, parsed, hdrs) if want_headers else (status, parsed)
    return (None, "too many redirects", {}) if want_headers else (None, "too many redirects")


# ---------------------------------------------------------------- GitHub

DEFAULT_GITHUB_CLIENT_ID = "Ov23li6dtbvT9gmwepvU"
DEFAULT_GITHUB_SCOPES = "repo,read:user"


def github_device_flow_start(client_id=None, scopes=None):
    """Initiates GitHub Device Authorization Flow (RFC 8628).
    Returns dict:
      {
        "device_code": str,
        "user_code": str,
        "verification_uri": str,
        "expires_in": int,
        "interval": int
      }
    """
    cid = client_id or os.environ.get("GITSYNC_GITHUB_CLIENT_ID") or DEFAULT_GITHUB_CLIENT_ID
    sc = scopes or DEFAULT_GITHUB_SCOPES
    data = urllib.parse.urlencode({"client_id": cid, "scope": sc}).encode("utf-8")
    req = urllib.request.Request(
        "https://github.com/login/device/code",
        data=data,
        headers={"Accept": "application/json", "User-Agent": "gitsync"}
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    if not isinstance(res, dict) or "error" in res:
        err_msg = res.get("error_description", res.get("error", "Failed to start GitHub device flow")) if isinstance(res, dict) else "Invalid response from GitHub"
        raise RuntimeError(err_msg)
    if "device_code" not in res or "user_code" not in res:
        raise RuntimeError("Missing device_code or user_code in GitHub response")
    return res


def github_device_flow_poll(device_code, client_id=None):
    """Polls GitHub token endpoint for Device Flow completion.
    Returns:
      {"status": "pending"}
      {"status": "slow_down", ["interval": int]}
      {"status": "expired", "error": str}
      {"status": "ok", "token": str, "scope": str}
      {"status": "error", "error": str}
    """
    cid = client_id or os.environ.get("GITSYNC_GITHUB_CLIENT_ID") or DEFAULT_GITHUB_CLIENT_ID
    data = urllib.parse.urlencode({
        "client_id": cid,
        "device_code": device_code,
        "grant_type": "urn:ietf:params:oauth:grant-type:device_code"
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://github.com/login/oauth/access_token",
        data=data,
        headers={"Accept": "application/json", "User-Agent": "gitsync"}
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            raw = e.read().decode("utf-8")
            data = json.loads(raw)
        except Exception:
            data = {"error": str(e)}
        finally:
            e.close()
    except Exception as e:
        return {"status": "error", "error": str(e)}

    if not isinstance(data, dict):
        return {"status": "error", "error": "Invalid response from GitHub"}

    if "access_token" in data:
        return {"status": "ok", "token": data["access_token"], "scope": data.get("scope", "")}

    err = data.get("error", "")
    if err == "authorization_pending":
        return {"status": "pending"}
    elif err == "slow_down":
        ret = {"status": "slow_down"}
        if "interval" in data:
            try:
                ret["interval"] = int(data["interval"])
            except (ValueError, TypeError):
                pass
        return ret
    elif err in ("expired_token", "access_denied"):
        return {"status": "expired", "error": err}
    else:
        return {"status": "error", "error": data.get("error_description", err or "unknown error")}


def _env_token(name, *defaults):
    """Retrieve token from GITSYNC_<NAME>_TOKEN or provider default env vars."""
    safe = re.sub(r'[^A-Za-z0-9]', '_', name).upper()
    keys = ["GITSYNC_%s_TOKEN" % safe] + list(defaults)
    for k in keys:
        val = os.environ.get(k)
        if val:
            return val
    return ""


class GitHubPlatform:
    ptype = "github"
    _rate_limits = {}

    def __init__(self, name, cfg):
        self.name = name
        self.cfg = cfg
        self.url = (cfg.get("url") or "https://github.com").rstrip("/")
        self.owner = cfg.get("owner") or ""
        self.token = cfg.get("token") or _env_token(name, "GITHUB_TOKEN")
        self.auth = cfg.get("auth") or "gh"   # "gh" = use gh CLI

    @classmethod
    def update_rate_limit(cls, name, headers):
        if not headers or not name:
            return
        rem = headers.get("x-ratelimit-remaining")
        lim = headers.get("x-ratelimit-limit")
        rst = headers.get("x-ratelimit-reset")
        if rem is not None and lim is not None:
            try:
                cls._rate_limits[name] = {
                    "remaining": int(rem),
                    "limit": int(lim),
                    "reset": int(rst) if rst else 0,
                    "updated_at": time.time(),
                }
            except (ValueError, TypeError):
                pass

    def rate_limit_info(self):
        info = GitHubPlatform._rate_limits.get(self.name)
        if info:
            now = time.time()
            reset_ts = info.get("reset", 0)
            if reset_ts and now >= reset_ts:
                GitHubPlatform._rate_limits.pop(self.name, None)
                return None
            resets_in = max(0, int(reset_ts - now))
            resets_min = (resets_in + 59) // 60
            return {
                "remaining": info["remaining"],
                "limit": info["limit"],
                "reset": info["reset"],
                "resets_in_secs": resets_in,
                "resets_in_mins": resets_min,
            }
        return None

    # -- helpers
    _gh_token_cache = {}
    _gh_token_lock = threading.Lock()

    def _gh(self, args):
        return run(["gh"] + args, timeout=API_TIMEOUT)

    def _can_fast_gh(self):
        return (run is _ORIG_RUN
                and getattr(self._gh, "__func__", None) is _ORIG_GH)

    def _gh_token(self, refresh=False):
        if not self._can_fast_gh():
            return None
        host = urllib.parse.urlsplit(self.url).hostname or "github.com"
        now = time.time()
        with GitHubPlatform._gh_token_lock:
            hit = GitHubPlatform._gh_token_cache.get(host)
            if not refresh and hit and now - hit[0] < 120.0:
                return hit[1]
        cmd = ["gh", "auth", "token"]
        if host and host != "github.com":
            cmd += ["--hostname", host]
        rc, out, _ = run(cmd, timeout=15)
        tok = out.strip() if rc == 0 else ""
        if tok:
            with GitHubPlatform._gh_token_lock:
                GitHubPlatform._gh_token_cache[host] = (time.time(), tok)
            return tok
        return None

    def _invalidate_gh_token(self):
        host = urllib.parse.urlsplit(self.url).hostname or "github.com"
        with GitHubPlatform._gh_token_lock:
            GitHubPlatform._gh_token_cache.pop(host, None)

    def git_env(self):
        """environment for git subprocesses when auth="gh" or ssh_key is set."""
        env = ssh_git_env(self.cfg)
        if self.auth != "gh" or self.token:
            return env
        helper = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                              "askpass.py")
        try:
            from .sync import ensure_executable_helper
            helper = ensure_executable_helper(helper)
        except Exception:
            pass
        env = dict(env if env is not None else os.environ)
        env["GIT_ASKPASS"] = helper
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["GITSYNC_ASKPASS_PROVIDER"] = "gh"
        return env

    def _api_base(self):
        """api.github.com for github.com, {url}/api/v3 for Enterprise.

        GHE was broken before: the API host was hardcoded, so a self-hosted
        instance could never be listed.
        """
        scheme = "http" if self.url.startswith("http://") else "https"
        host = self.url.replace("https://", "").replace("http://", "").rstrip("/")
        if host == "github.com":
            return "https://api.github.com"
        return "%s://%s/api/v3" % (scheme, host)

    def _api(self, path, method="GET", payload=None, token=None):
        rc, out, hdrs = _http(method, self._api_base() + path,
                              token=self.token if token is None else token,
                              payload=payload, want_headers=True)
        self.update_rate_limit(self.name, hdrs)
        return rc, out

    def user(self):
        if self.auth == "gh" and not self.token:
            tok = self._gh_token()
            if tok:
                rc, out = self._api("/user", token=tok)
                if rc == 200 and isinstance(out, dict) and out.get("login"):
                    return out["login"]
                if rc in (401, 403):
                    self._invalidate_gh_token()
            rc, out, _ = self._gh(["api", "user", "--jq", ".login"])
            if rc == 0:
                return out.strip()
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("login"):
            return out["login"]
        return None

    def test(self):
        if self.auth == "gh" and not self.token:
            tok = self._gh_token()
            if tok:
                rc, out = self._api("/user", token=tok)
                if rc == 200 and isinstance(out, dict) and out.get("login"):
                    return True, "gh CLI authenticated as %s" % out["login"]
                if rc in (401, 403):
                    self._invalidate_gh_token()
            # one call, not two: `gh auth status` then `gh api user` cost
            # ~1.4s of the 2.7s probe. If gh is not logged in, `gh api user`
            # says so just as clearly.
            rc, out, _ = self._gh(["api", "user", "--jq", ".login"])
            if rc == 0 and out.strip():
                return True, "gh CLI authenticated as %s" % out.strip()
            return False, ("gh CLI not authenticated "
                           "(run: gh auth login)")
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("login"):
            return True, "token OK — user %s" % out["login"]
        return False, "API failed: %s" % (out if isinstance(out, str)
                                          else out.get("message", out))

    def _clone_url(self, full_name):
        if self.cfg.get("protocol") == "ssh":
            return ssh_url(self.url, *full_name.split("/", 1))
        scheme = "https" if self.url.startswith("https") else "http"
        host = self.url.replace("https://", "").replace("http://", "").rstrip("/")
        if self.token:
            return "%s://x-access-token:%s@%s/%s.git" % (
                scheme, urllib.parse.quote(self.token, safe=""), host, full_name)
        return "%s://%s/%s.git" % (scheme, host, full_name)

    def list_repos(self):
        """every repo this account can see, paginated to the end.

        `gh repo list --limit 500` used to cap the listing, and the REST path
        asked for `affiliation=owner` only, so organization repos were never
        mirrored even with the read:org scope. `github.affiliation` in the
        config now controls that (default owner, as before).
        """
        repos = []
        if self.auth == "gh" and not self.token:
            tok = self._gh_token()
            if tok:
                aff = self.cfg.get("affiliation")
                page = 1
                fast_ok = True
                while True:
                    path = "/user/repos?per_page=100&page=%d" % page
                    if aff:
                        path += "&affiliation=%s" % aff
                    rc, out = self._api(path, token=tok)
                    if rc in (401, 403):
                        self._invalidate_gh_token()
                        fast_ok = False
                        repos = []
                        break
                    if rc != 200 or not isinstance(out, list):
                        fast_ok = False
                        repos = []
                        break
                    for r in out:
                        full_name = r.get("full_name") or r["name"]
                        url = r.get("html_url") or self._clone_url(full_name)
                        repos.append({"name": r["name"], "id": full_name,
                                      "private": bool(r.get("private")),
                                      "archived": bool(r.get("archived")),
                                      "fork": bool(r.get("fork")),
                                      "description": r.get("description") or "",
                                      "default_branch": r.get("default_branch") or "",
                                      "clone_url": url})
                    if len(out) < 100:
                        break
                    page += 1
                    if page > 30:
                        break
                if fast_ok:
                    return repos
            page = 1
            while True:
                rc, out, err = self._gh(
                    ["api", "user/repos?per_page=100&page=%d" % page,
                     "--jq", ".[] | [.name, .visibility, .fork, .html_url, "
                             ".archived] "
                             "| @tsv"])
                if rc != 0:
                    raise RuntimeError("gh api user/repos failed: "
                                       + err[:200])
                rows = [l.split("\t") for l in out.splitlines() if l.strip()]
                for r in rows:
                    name = r[0]
                    vis = r[1] if len(r) > 1 else "PUBLIC"
                    fork = (r[2] if len(r) > 2 else "false") == "true"
                    archived = (r[4] if len(r) > 4 else "false") == "true"
                    url = r[3] if len(r) > 3 else ""
                    rid = (url.split("github.com/")[-1].replace(".git", "")
                           if "github.com/" in url else name)
                    repos.append({"name": name, "id": rid or name,
                                  "private": vis != "PUBLIC", "archived": archived,
                                  "fork": fork, "clone_url": url})
                if len(rows) < 100:
                    break
                page += 1
                if page > 30:            # 3000 repos is already absurd
                    break
            return repos
        affiliation = self.cfg.get("affiliation") or "owner"
        page = 1
        while True:
            rc, out = self._api("/user/repos?per_page=100&page=%d"
                                "&affiliation=%s" % (page, affiliation))
            if not isinstance(out, list):
                raise RuntimeError("GitHub API failed: %s" % out)
            for r in out:
                repos.append({"name": r["name"],
                              "id": r.get("full_name") or r["name"],
                              "private": bool(r.get("private")),
                              "fork": bool(r.get("fork")),
                              "archived": bool(r.get("archived")),
                              "description": r.get("description") or "",
                              "default_branch": r.get("default_branch") or "",
                              "clone_url": self._clone_url(r["full_name"])})
            if len(out) < 100:
                break
            page += 1
            if page > 30:
                break
        return repos

    def repo_url(self, repo):
        """expected URL without creating anything (read-only probing)"""
        owner = self.owner or (self.user() or "")
        return self._clone_url("%s/%s" % (owner, repo["name"]))

    def prepare_push(self, repo, push_url):
        """allow a mirror force-push to succeed. GitHub: nothing to do."""
        return []

    def set_default_branch(self, repo, branch):
        """switch the target repo's default branch so an old branch can prune."""
        if not branch:
            return False, "empty branch name"
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        if not self.token and self.auth == "gh":
            rc, _o, err = self._gh(
                ["api", "-X", "PATCH", "repos/%s/%s" % (owner, qname),
                 "-f", "default_branch=%s" % branch])
            return (True, "") if rc == 0 else (False, _short_text(err))
        rc, out = self._api("/repos/%s/%s" % (owner, qname), "PATCH",
                            {"default_branch": branch})
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)

    def delete_repo(self, repo):
        """permanently delete a repository. Opt-in only (see sync.prune_repos):
        a sync never calls this unless the route names this target."""
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        if not self.token and self.auth == "gh":
            tok = self._gh_token()
            if tok:
                rc, out = self._api("/repos/%s/%s" % (owner, qname), "DELETE", token=tok)
                if rc in (204, 200):
                    return True, ""
                return False, _short_text(out if isinstance(out, str) else
                                          (out or {}).get("message", ""))
            rc, _o, err = self._gh(["api", "-X", "DELETE", "repos/%s/%s" % (owner, qname)])
            return (True, "") if rc == 0 else (False, _short_text(err))
        rc, out = self._api("/repos/%s/%s" % (owner, qname), "DELETE")
        if rc in (204, 200):
            return True, ""
        return False, _short_text(out if isinstance(out, str) else
                                  (out or {}).get("message", ""))

    def token_info(self):
        """expiry + scopes + rate limit, for the token-expiry warning"""
        if not self.token:
            return {"has_token": False,
                    "note": "gh CLI auth — expiry not exposed"}
        rc, out, hdrs = _http("GET", self._api_base() + "/user",
                              token=self.token, want_headers=True)
        self.update_rate_limit(self.name, hdrs)
        if rc is None:
            return {"has_token": True, "error": "unreachable"}
        if rc in (401, 403):
            return {"has_token": True, "error": "token rejected"}
        if not isinstance(out, dict) or not out.get("login"):
            return {"has_token": True, "error": "token rejected"}
        res = {"has_token": True,
               "expires_at": hdrs.get("github-authentication-token-expiration"),
               "scopes": hdrs.get("x-oauth-scopes"),
               "user": out.get("login")}
        rate = self.rate_limit_info()
        if rate:
            res["rate_limit"] = rate
        return res

    def ensure_repo(self, repo):
        owner = self.owner or (self.user() or "")
        name = repo["name"]
        # does it exist?
        rc, out = self._api("/repos/%s/%s" % (owner, name))
        if isinstance(out, dict) and out.get("full_name"):
            return self._clone_url(out["full_name"])
        if self.auth == "gh" and not self.token:
            # the gh CLI owns the credential, so let it do the creation
            rc2, _o, err2 = self._gh(
                ["repo", "create", "%s/%s" % (owner, name),
                 "--private" if repo.get("private") else "--public",
                 "--description", "mirrored by gitsync"])
            if rc2 != 0 and "already exists" not in (err2 or "").lower():
                raise RuntimeError("GitHub create failed: "
                                   + _short_text(err2))
            return self._clone_url("%s/%s" % (owner, name))
        if rc == 404 or (isinstance(out, dict)
                         and out.get("message") == "Not Found"):
            rc2, out2 = self._api("/user/repos", "POST",
                                  {"name": name,
                                   "private": repo.get("private", False),
                                   "auto_init": False})
            if isinstance(out2, dict) and out2.get("full_name"):
                return self._clone_url(out2["full_name"])
            raise RuntimeError("GitHub create failed: %s"
                               % (out2.get("message") if isinstance(out2, dict)
                                  else out2))
        raise RuntimeError("GitHub API error: %s" % out)

    def create_repo(self, name, private=False, description="", default_branch="",
                    auto_init=False):
        """Create a new GitHub repository with optional description & README."""
        owner = self.owner or (self.user() or "")
        if self.auth == "gh" and not self.token:
            args = ["repo", "create", "%s/%s" % (owner, name),
                    "--private" if private else "--public"]
            if description:
                args += ["--description", description]
            if auto_init:
                args.append("--add-readme")
            rc2, _o, err2 = self._gh(args)
            if rc2 != 0:
                raise RuntimeError("GitHub create failed: " + _short_text(err2))
            if default_branch and auto_init:
                self.set_default_branch({"name": name}, default_branch)
            return self._clone_url("%s/%s" % (owner, name))
        payload = {
            "name": name,
            "private": bool(private),
            "description": description or "",
            "auto_init": bool(auto_init),
        }
        rc, out = self._api("/user/repos", "POST", payload)
        if not isinstance(out, dict) or not out.get("full_name"):
            raise RuntimeError("GitHub create failed: %s" % _api_error(out))
        if default_branch and auto_init and out.get("default_branch") != default_branch:
            self.set_default_branch({"name": name}, default_branch)
        return self._clone_url(out["full_name"])

    def update_repo_meta(self, repo, description=None, private=None,
                         archived=None, default_branch=None):
        """Update repository metadata (description, visibility, archived, default branch)."""
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        payload = {}
        if description is not None:
            payload["description"] = str(description)
        if private is not None:
            payload["private"] = bool(private)
        if archived is not None:
            payload["archived"] = bool(archived)
        if default_branch:
            payload["default_branch"] = str(default_branch)
        if not payload:
            return True, "nothing to update"
        if not self.token and self.auth == "gh":
            cmd = ["api", "-X", "PATCH", "repos/%s/%s" % (owner, qname)]
            for k, v in payload.items():
                if isinstance(v, bool):
                    cmd += ["-F", "%s=%s" % (k, "true" if v else "false")]
                else:
                    cmd += ["-f", "%s=%s" % (k, v)]
            rc, _o, err = self._gh(cmd)
            return (True, "") if rc == 0 else (False, _short_text(err))
        rc, out = self._api("/repos/%s/%s" % (owner, qname), "PATCH", payload)
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)

    def list_releases(self, repo):
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        tok = self._gh_token() if (self.auth == "gh" and not self.token) else self.token
        rc, out = self._api("/repos/%s/%s/releases?per_page=50" % (owner, qname), token=tok)
        if rc != 200 or not isinstance(out, list):
            return []
        rels = []
        for r in out:
            assets = []
            for a in (r.get("assets") or []):
                if a.get("browser_download_url") and a.get("name"):
                    assets.append({
                        "name": a["name"],
                        "url": a["browser_download_url"],
                        "size": int(a.get("size") or 0),
                    })
            rels.append({
                "tag_name": r.get("tag_name") or "",
                "name": r.get("name") or r.get("tag_name") or "",
                "body": r.get("body") or "",
                "prerelease": bool(r.get("prerelease")),
                "draft": bool(r.get("draft")),
                "assets": assets,
            })
        return rels

    def ensure_release(self, repo, rel, src_token=None, src_auth_style="token", src_host=None):
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        tok = self._gh_token() if (self.auth == "gh" and not self.token) else self.token
        tag = rel.get("tag_name") or ""
        if not tag:
            return False, "missing tag_name"
        rc_ex, _ = self._api("/repos/%s/%s/releases/tags/%s"
                             % (owner, qname, urllib.parse.quote(tag, safe="")), token=tok)
        if rc_ex == 200:
            return True, "exists"
        rc, out = self._api("/repos/%s/%s/releases" % (owner, qname), "POST", {
            "tag_name": tag,
            "name": rel.get("name") or tag,
            "body": rel.get("body") or "",
            "prerelease": bool(rel.get("prerelease")),
            "draft": bool(rel.get("draft")),
        }, token=tok)
        if rc not in (200, 201) or not isinstance(out, dict):
            return False, _api_error(out)
        up_url = (out.get("upload_url") or "").split("{", 1)[0]
        if up_url:
            for asset in (rel.get("assets") or []):
                if asset.get("size", 0) > 25 * 1024 * 1024:
                    continue
                rc_dl, data = _http_raw("GET", asset["url"], token=src_token,
                                        auth_style=src_auth_style,
                                        allowed_host=src_host)
                if rc_dl == 200 and data:
                    u = "%s?name=%s" % (up_url, urllib.parse.quote(asset["name"], safe=""))
                    _http_raw("POST", u, token=tok, data=data,
                              headers={"Content-Type": "application/octet-stream"})
        return True, "created"


_ORIG_GH = GitHubPlatform._gh


# ---------------------------------------------------------------- GitLab

def gitlab_path(name):
    """sanitise a repo name into a valid GitLab project path.

    GitLab is stricter than GitHub: a path may hold only non-accented
    letters, digits, '_', '-' and '.', may not start with '-', '_' or '.',
    and may not end with '-', '_', '.', '.git' or '.atom'. A GitHub name
    like '_gstest_src' is legal there but rejected here, which used to
    surface as an opaque 'GitLab create failed'.
    """
    import unicodedata
    p = unicodedata.normalize("NFKD", str(name))
    p = p.encode("ascii", "ignore").decode("ascii")
    p = re.sub(r"[^A-Za-z0-9_.\-]", "-", p)
    p = p.lstrip("-_.")
    for suffix in (".git", ".atom"):
        if p.lower().endswith(suffix):
            p = p[:-len(suffix)]
    p = p.rstrip("-_.")
    return p or "repo"


def _api_error(out):
    """flatten a GitLab/Gitea error body into something readable"""
    if isinstance(out, dict):
        msg = out.get("message")
        if isinstance(msg, dict):
            # validation errors: {'path': ['can only include ...']}
            bits = []
            for k, v in msg.items():
                if isinstance(v, list):
                    bits.append("%s: %s" % (k, "; ".join(str(x) for x in v)))
                else:
                    bits.append("%s: %s" % (k, v))
            return " | ".join(bits)
        if isinstance(msg, list):
            return "; ".join(str(x) for x in msg)
        if msg:
            return str(msg)
        if out.get("error"):
            return str(out["error"])
    return str(out)[:200]

class GitLabPlatform:
    ptype = "gitlab"

    def __init__(self, name, cfg):
        self.name = name
        self.cfg = cfg
        self.url = (cfg.get("url") or "https://gitlab.com").rstrip("/")
        self.owner = cfg.get("owner") or ""
        self.token = cfg.get("token") or _env_token(name, "GITLAB_TOKEN")
        self.ns_id = cfg.get("ns_id") or ""
        # auth: "glab" uses the CLI for the API and a GIT_ASKPASS helper for
        # git, so the token never lands in a remote URL
        self.auth = cfg.get("auth") or "token"
        self._cached_login = None

    def _api(self, path, method="GET", payload=None):
        # auth: "glab" shells out to the CLI instead of sending a token
        if self.auth == "glab":
            return self._glab_api(path, method, payload)
        # GitLab wants PRIVATE-TOKEN (PAT) or Bearer, not Authorization: token
        return _http(method, self.url + "/api/v4" + path,
                     token=self.token, payload=payload,
                     auth_style="private-token")

    def _glab(self, args, stdin_text=None):
        if stdin_text is None:
            return run(["glab"] + args, timeout=API_TIMEOUT)
        try:
            r = subprocess.run(["glab"] + args, capture_output=True,
                               text=True, input=stdin_text,
                               timeout=API_TIMEOUT)
            return r.returncode, r.stdout, r.stderr
        except Exception as e:
            return 1, "", str(e)

    def _glab_api(self, path, method="GET", payload=None):
        """glab api <path>. Returns (status, body) like _http."""
        args = ["api", "--method", method, path]
        if payload is not None:
            args += ["--input", "-"]
        rc, out, err = self._glab(
            args, stdin_text=json.dumps(payload) if payload else None)
        if rc != 0:
            return None, (err or out).strip()[:200]
        try:
            return 200, json.loads(out)
        except ValueError:
            return 200, out

    def user(self):
        if self._cached_login:
            return self._cached_login
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("username"):
            self._cached_login = out["username"]
            return self._cached_login
        return None

    def test(self):
        if self.auth == "glab":
            rc, _o, err = self._glab(["auth", "status"])
            if rc != 0:
                return False, ("glab not logged in - run 'glab auth login', "
                               "or paste a token instead")
            u = self.user() or "unknown"
            return True, "glab CLI authenticated as %s" % u
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("username"):
            return True, "token OK — user %s" % out["username"]
        return False, "API failed: %s" % (out.get("message")
                                          if isinstance(out, dict) else out)

    def repo_count(self):
        """fast repository count via X-Total header when using REST token auth."""
        if self.auth != "glab":
            rc, out, hdrs = _http(
                "GET",
                self.url + "/api/v4/projects?membership=true&simple=true&per_page=1",
                token=self.token, auth_style="private-token", want_headers=True)
            if rc == 200 and isinstance(out, list):
                tot = hdrs.get("x-total")
                if tot is not None and str(tot).isdigit():
                    return int(tot)
                if len(out) <= 1 and tot is None:
                    # fallback if server omits X-Total
                    return len(self.list_repos(simple=True))
        return len(self.list_repos(simple=True))

    def list_repos(self, simple=False):
        repos, page = [], 1
        suffix = "&simple=true" if simple else ""
        while True:
            rc, out = self._api("/projects?membership=true%s&per_page=100"
                                "&page=%d" % (suffix, page))
            if not isinstance(out, list):
                raise RuntimeError("GitLab API failed: %s" % out)
            for p in out:
                repos.append({"name": p["name"],
                              "id": p.get("path_with_namespace") or
                              p["name"], "private":
                              p.get("visibility") == "private",
                              "fork": bool(p.get("forked_from_project")),
                              "archived": bool(p.get("archived")),
                              "description": p.get("description") or "",
                              "default_branch": p.get("default_branch") or "",
                              "clone_url": self._url_with_token(
                                  p.get("http_url_to_repo"))})
            if len(out) < 100:
                break
            page += 1
            if page > 100:
                break
        return repos

    def git_env(self):
        """environment for git subprocesses when auth=glab or ssh_key is set."""
        env = ssh_git_env(self.cfg)
        if self.auth != "glab":
            return env
        helper = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                              "glab_askpass.py")
        try:
            from .sync import ensure_executable_helper
            helper = ensure_executable_helper(helper)
        except Exception:
            pass
        env = dict(env if env is not None else os.environ)
        env["GIT_ASKPASS"] = helper
        env["GITLAB_HOST"] = self.url
        return env

    def _url_with_token(self, http_url):
        if self.cfg.get("protocol") == "ssh" and http_url:
            # https://gitlab.com/group/repo.git -> git@gitlab.com:group/repo.git
            path = http_url.split("://", 1)[-1].split("/", 1)[-1]
            if path.endswith(".git"):
                path = path[:-4]
            return ssh_url(self.url, *path.rsplit("/", 1))
        if self.token and http_url:
            return http_url.replace("://", "://oauth2:%s@"
                                    % urllib.parse.quote(self.token, safe=""), 1)
        return http_url

    def _project_path(self, repo):
        """unencoded 'namespace/path' for this GitLab instance, or ''."""
        rid = str(repo.get("id") or "") if isinstance(repo, dict) else ""
        curl = str(repo.get("clone_url") or "") if isinstance(repo, dict) else ""
        host = urllib.parse.urlparse(self.url).netloc
        if host and host in curl and "/" in rid:
            return rid
        name = repo["name"] if isinstance(repo, dict) else str(repo)
        path = gitlab_path(name)
        owner = self.owner or (self.user() or "")
        if owner:
            return "%s/%s" % (owner, path)
        if "/" in rid:
            return rid
        return ""

    def repo_url(self, repo):
        """expected URL without creating anything (read-only probing)"""
        proj = self._project_path(repo) or gitlab_path(repo["name"])
        return self._url_with_token("%s/%s.git" % (self.url, proj))

    def prepare_push(self, repo, push_url):
        """Enable force-push on protected branches.

        A protected branch rejects force-push by default, so a full mirror
        push dies with "You are not allowed to force push code to a
        protected branch". The branch protection itself is kept (merge and
        push access levels unchanged); only allow_force_push is turned on,
        because that is what mirroring requires.
        """
        notes = []
        project = self._project_id(repo)
        if not project:
            return notes
        rc, out = self._api("/projects/%s/protected_branches" % project)
        if not isinstance(out, list):
            return notes
        for b in out:
            name = b.get("name")
            if not name or b.get("allow_force_push"):
                continue
            rc2, res = self._api(
                "/projects/%s/protected_branches/%s"
                % (project, urllib.parse.quote(name, safe="")),
                "PATCH", {"allow_force_push": True})
            if rc2 in (200, 201):
                notes.append("%s: force-push enabled on '%s'" % (self.name,
                                                                 name))
            else:
                notes.append("%s: could not enable force-push on '%s' (%s)"
                             % (self.name, name, _api_error(res)))
        return notes

    def set_default_branch(self, repo, branch):
        """switch the target repo's default branch so an old branch can prune."""
        if not branch:
            return False, "empty branch name"
        project = self._project_id(repo)
        if not project:
            return False, "cannot resolve project"
        rc, out = self._api("/projects/%s" % project, "PUT",
                            {"default_branch": branch})
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)

    def _project_id(self, repo):
        """'owner%2Fpath' for API paths (supports auto-detected owner & subgroups)"""
        proj = self._project_path(repo)
        if proj:
            return urllib.parse.quote(proj, safe="")
        return None

    def delete_repo(self, repo):
        """permanently delete a project. Opt-in only (see sync.prune_repos).

        On gitlab.com only an admin gets an immediate hard delete. Everyone
        else gets a 30-day holding pen where the project is renamed to
        "<name>-deletion_scheduled-<id>" — which then reappears as a fresh
        "extra repo" on the next prune run, forever. A second DELETE by id
        with permanently_remove=true (allowed for the owner once the project
        is marked) removes it now, which is what "permanently delete" has to
        mean here.
        """
        proj = self._project_path(repo) or gitlab_path(repo["name"])
        quoted = urllib.parse.quote(proj, safe="")
        rc, out = self._api("/projects/%s" % quoted, "DELETE")
        if rc not in (202, 204, 200):
            return False, _short_text(out if isinstance(out, str)
                                      else (out or {}).get("message", ""))
        self._purge_scheduled(proj)
        return True, ""

    def _purge_scheduled(self, proj):
        """finish a scheduled delete: remove the -deletion_scheduled- ghost.

        ``search`` matches project names instance-wide on gitlab.com, so the
        namespace is compared too — deleting a stranger's project because it
        happens to share a name is not a risk worth taking.
        """
        if "/" not in proj:
            return
        ns, leaf = proj.rsplit("/", 1)
        q = urllib.parse.urlencode({"search": leaf, "simple": "true",
                                    "per_page": "100"})
        rc, out = self._api("/projects?" + q)
        if rc != 200 or not isinstance(out, list):
            return
        prefix = leaf + "-deletion_scheduled-"
        for p in out:
            fp = str(p.get("path_with_namespace") or "")
            if "/" not in fp:
                continue
            p_ns, p_leaf = fp.rsplit("/", 1)
            if p_ns != ns or not p_leaf.startswith(prefix):
                continue
            qs = urllib.parse.urlencode({"permanently_remove": "true",
                                         "full_path": fp})
            self._api("/projects/%s?%s" % (p.get("id"), qs), "DELETE")

    def token_info(self):
        """expiry + scopes, for the token-expiry warning"""
        if not self.token:
            return {"has_token": False,
                    "note": "glab auth — expiry not exposed"}
        rc, out = self._api("/personal_access_tokens/self")
        if rc is None:
            return {"has_token": True, "error": "unreachable"}
        if rc in (401, 403):
            return {"has_token": True, "error": "token rejected"}
        if not isinstance(out, dict):
            return {"has_token": True, "error": "cannot read token info"}
        return {"has_token": True,
                "expires_at": out.get("expires_at"),
                "scopes": out.get("scopes"),
                "active": out.get("active"),
                "revoked": out.get("revoked"),
                "user": out.get("name")}

    def ensure_repo(self, repo):
        name = repo["name"]
        path = gitlab_path(name)
        # lookup by path under owner namespace
        if self.owner:
            rc, out = self._api("/projects/%s"
                                % urllib.parse.quote("%s/%s" % (self.owner, path), safe=""))
            if isinstance(out, dict) and out.get("http_url_to_repo"):
                return self._url_with_token(out["http_url_to_repo"])
        ns_id = self.ns_id
        if not ns_id:
            # namespaces[0] may be a group, so the repo could be created
            # somewhere the user does not expect. Prefer the namespace whose
            # path matches the account login (the personal namespace).
            rc, out = self._api("/namespaces")
            login = self.user()
            if isinstance(out, list) and out:
                pick = None
                for ns in out:
                    if login and ns.get("path") == login:
                        pick = ns
                        break
                if pick is None:
                    for ns in out:
                        if ns.get("kind") == "user":
                            pick = ns
                            break
                if pick is None:
                    pick = out[0]
                ns_id = str(pick["id"])
        rc, out = self._api("/projects", "POST", {
            "name": name, "path": path,
            "namespace_id": int(ns_id) if str(ns_id).isdigit() else ns_id,
            "visibility": "private" if repo.get("private") else "public",
        })
        if isinstance(out, dict) and out.get("http_url_to_repo"):
            return self._url_with_token(out["http_url_to_repo"])
        # maybe created under a sanitized path — search for it
        rc, out = self._api("/projects?search=%s&membership=true"
                               % urllib.parse.quote(name))
        if isinstance(out, list):
            for p in out:
                if _norm(p["name"]) == _norm(name):
                    return self._url_with_token(p["http_url_to_repo"])
        raise RuntimeError("GitLab create failed for '%s': %s"
                           % (path, _api_error(out)))

    def create_repo(self, name, private=False, description="", default_branch="",
                    auto_init=False):
        path = gitlab_path(name)
        ns_id = self.ns_id
        if not ns_id:
            rc, out = self._api("/namespaces")
            login = self.user()
            if isinstance(out, list) and out:
                pick = next((ns for ns in out if login and ns.get("path") == login), None)
                if pick is None:
                    pick = next((ns for ns in out if ns.get("kind") == "user"), out[0])
                ns_id = str(pick["id"])
        payload = {
            "name": name, "path": path,
            "namespace_id": int(ns_id) if str(ns_id).isdigit() else ns_id,
            "visibility": "private" if private else "public",
            "description": description or "",
            "initialize_with_readme": bool(auto_init),
        }
        if default_branch:
            payload["default_branch"] = default_branch
        rc, out = self._api("/projects", "POST", payload)
        if isinstance(out, dict) and out.get("http_url_to_repo"):
            return self._url_with_token(out["http_url_to_repo"])
        raise RuntimeError("GitLab create failed for '%s': %s" % (path, _api_error(out)))

    def update_repo_meta(self, repo, description=None, private=None,
                         archived=None, default_branch=None):
        project = self._project_id(repo)
        if not project:
            return False, "cannot resolve project"
        payload = {}
        if description is not None:
            payload["description"] = str(description)
        if private is not None:
            payload["visibility"] = "private" if private else "public"
        if default_branch:
            payload["default_branch"] = str(default_branch)
        if payload:
            rc, out = self._api("/projects/%s" % project, "PUT", payload)
            if rc not in (200, 201):
                return False, _api_error(out)
        if archived is True:
            self._api("/projects/%s/archive" % project, "POST", {})
        elif archived is False:
            self._api("/projects/%s/unarchive" % project, "POST", {})
        return True, ""

    def list_releases(self, repo):
        project = self._project_id(repo)
        if not project:
            return []
        rc, out = self._api("/projects/%s/releases?per_page=50" % project)
        if rc != 200 or not isinstance(out, list):
            return []
        rels = []
        for r in out:
            assets = []
            for lk in ((r.get("assets") or {}).get("links") or []):
                if lk.get("url") and lk.get("name"):
                    assets.append({"name": lk["name"], "url": lk["url"], "size": 0})
            rels.append({
                "tag_name": r.get("tag_name") or "",
                "name": r.get("name") or r.get("tag_name") or "",
                "body": r.get("description") or "",
                "prerelease": False,
                "draft": False,
                "assets": assets,
            })
        return rels

    def ensure_release(self, repo, rel, src_token=None, src_auth_style="token"):
        project = self._project_id(repo)
        tag = rel.get("tag_name") or ""
        if not project or not tag:
            return False, "missing project or tag"
        rc_ex, _ = self._api("/projects/%s/releases/%s"
                             % (project, urllib.parse.quote(tag, safe="")))
        if rc_ex == 200:
            return True, "exists"
        rc, out = self._api("/projects/%s/releases" % project, "POST", {
            "tag_name": tag,
            "name": rel.get("name") or tag,
            "description": rel.get("body") or "",
        })
        if rc in (200, 201):
            return True, "created"
        return False, _api_error(out)


# ------------------------------------------------------- Forgejo / Gitea

class ForgejoPlatform:
    ptype = "forgejo"

    def __init__(self, name, cfg, ptype="forgejo"):
        self.name = name
        self.cfg = cfg
        self.ptype = ptype
        self.url = (cfg.get("url") or "http://localhost:3000").rstrip("/")
        self.owner = cfg.get("owner") or ""
        self.token = (cfg.get("token") or
                      _env_token(name, "FORGEJO_TOKEN", "GITEA_TOKEN"))
        self._login_cache = None

    def _api(self, path, method="GET", payload=None):
        return _http(method, self.url + "/api/v1" + path,
                     token=self.token, payload=payload)

    def git_env(self):
        return ssh_git_env(self.cfg)

    def user(self):
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("login"):
            return out["login"]
        return None

    def test(self):
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("login"):
            return True, "token OK — user %s" % out["login"]
        return False, ("API failed: %s (check url + token scopes: "
                       "write:repository + write:user)"
                       % (out.get("message") if isinstance(out, dict)
                          else out))

    def _login(self):
        """the account login, cached: git URLs need a user, and calling
        /user once per repo made a 50-repo sync do 50 extra round-trips."""
        if self._login_cache is None:
            self._login_cache = self.user() or ""
        return self._login_cache

    def _push_url(self, owner, name):
        if self.cfg.get("protocol") == "ssh":
            host = self.url.replace("https://", "").replace("http://", "")
            if ":" in host:                     # strip the HTTP port
                host = host.rsplit(":", 1)[0]
            # the http port (3000/3002...) is NOT the ssh port - use ssh_port
            # from the config, defaulting to standard 22
            port = self.cfg.get("ssh_port") or 22
            return ssh_url(host, owner, name, port)
        # HTTPS must carry credentials, or a private clone/push fails: stdin
        # is /dev/null during a sync, so git cannot prompt. The token is
        # percent-encoded so one containing @ or / cannot break the URL.
        # The scheme follows the configured URL: a LAN Forgejo served over
        # plain http must not be forced to https.
        scheme = "https" if self.url.startswith("https") else "http"
        host = self.url.replace("https://", "").replace("http://", "")
        user = self.cfg.get("user") or self._login() or "git"
        if self.token:
            return "%s://%s:%s@%s/%s/%s.git" % (
                scheme, user, urllib.parse.quote(self.token, safe=""),
                host, owner, name)
        return "%s://%s/%s/%s.git" % (scheme, host, owner, name)

    def list_repos(self):
        repos, page = [], 1
        while True:
            rc, out = self._api("/user/repos?limit=50&page=%d" % page)
            if not isinstance(out, list):
                raise RuntimeError("%s API failed: %s"
                                   % (self.ptype, out))
            for r in out:
                owner = (r.get("owner") or {}).get("login") or ""
                repos.append({"name": r["name"],
                              "id": "%s/%s" % (owner, r["name"])
                              if owner else r["name"],
                              "private": bool(r.get("private")),
                              "fork": bool(r.get("fork")),
                              "archived": bool(r.get("archived")),
                              "description": r.get("description") or "",
                              "default_branch": r.get("default_branch") or "",
                              "clone_url": self._push_url(
                                  owner, r["name"])})
            if len(out) < 50:
                break
            page += 1
            if page > 100:
                break
        return repos

    def repo_url(self, repo):
        """expected URL without creating anything (read-only probing)"""
        owner = self.owner or self._login()
        return self._push_url(owner, repo["name"])

    def prepare_push(self, repo, push_url):
        """Allow force-push on protected branches (same reason as GitLab)."""
        notes = []
        owner = self.owner or (self.user() or "")
        path = _fs_safe(repo["name"])
        rc, out = self._api("/repos/%s/%s/branch_protections"
                            % (owner, path))
        if not isinstance(out, list):
            return notes
        for b in out:
            name = b.get("branch_name") or b.get("name")
            if not name:
                continue
            body = {"enable_push": True,
                    "enable_push_whitelist": False,
                    "enable_force_push": True}
            qbr = urllib.parse.quote(name, safe="")
            rc2, res = self._api(
                "/repos/%s/%s/branch_protections/%s" % (owner, path, qbr),
                "PATCH", body)
            if rc2 in (200, 201):
                notes.append("%s: force-push enabled on '%s'" % (self.name,
                                                                 name))
            elif rc2 == 404:
                # older Gitea had no PATCH: delete + recreate
                self._api("/repos/%s/%s/branch_protections/%s"
                          % (owner, path, qbr), "DELETE")
                rc3, res3 = self._api(
                    "/repos/%s/%s/branch_protections" % (owner, path),
                    "POST", {"branch_name": name, "enable_push": True,
                             "enable_force_push": True})
                if rc3 in (200, 201):
                    notes.append("%s: recreated protection on '%s' with "
                                 "force-push" % (self.name, name))
                else:
                    notes.append("%s: could not relax '%s' (%s)"
                                 % (self.name, name, _api_error(res3)))
            else:
                notes.append("%s: could not relax '%s' (%s)"
                             % (self.name, name, _api_error(res)))
        return notes

    def set_default_branch(self, repo, branch):
        """switch the target repo's default branch so an old branch can prune."""
        if not branch:
            return False, "empty branch name"
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        rc, out = self._api("/repos/%s/%s" % (owner, qname), "PATCH",
                            {"default_branch": branch})
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)

    def token_info(self):
        """Forgejo/Gitea access tokens do not expire by default"""
        if not self.token:
            return {"has_token": False, "note": "no token configured"}
        rc, out = self._api("/user")
        if rc is None:
            return {"has_token": True, "error": "unreachable"}
        if rc in (401, 403):
            return {"has_token": True, "error": "token rejected"}
        user = out.get("username") or out.get("login") if isinstance(out, dict) else None
        return {"has_token": True, "expires_at": None,
                "note": "%s tokens do not expire" % self.ptype,
                "user": user}

    def ensure_repo(self, repo):
        name = repo["name"]
        owner = self.owner or (self.user() or "")
        rc, out = self._api("/repos/%s/%s" % (owner, name))
        if isinstance(out, dict) and out.get("clone_url"):
            return self._push_url(owner, name)
        rc, out = self._api("/user/repos", "POST", {
            "name": name, "private": bool(repo.get("private")),
            "auto_init": False,
        })
        if isinstance(out, dict) and out.get("name"):
            return self._push_url(owner, out["name"])
        raise RuntimeError("%s create failed: %s"
                           % (self.ptype,
                              out.get("message") if isinstance(out, dict) else out))

    def create_repo(self, name, private=False, description="", default_branch="",
                    auto_init=False):
        owner = self.owner or (self.user() or "")
        payload = {
            "name": name,
            "private": bool(private),
            "description": description or "",
            "auto_init": bool(auto_init),
        }
        if default_branch:
            payload["default_branch"] = default_branch
        rc, out = self._api("/user/repos", "POST", payload)
        if isinstance(out, dict) and out.get("name"):
            return self._push_url(owner, out["name"])
        raise RuntimeError("%s create failed: %s" % (self.ptype, _api_error(out)))

    def update_repo_meta(self, repo, description=None, private=None,
                         archived=None, default_branch=None):
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        payload = {}
        if description is not None:
            payload["description"] = str(description)
        if private is not None:
            payload["private"] = bool(private)
        if archived is not None:
            payload["archived"] = bool(archived)
        if default_branch:
            payload["default_branch"] = str(default_branch)
        if not payload:
            return True, "nothing to update"
        rc, out = self._api("/repos/%s/%s" % (owner, qname), "PATCH", payload)
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)

    def list_releases(self, repo):
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        rc, out = self._api("/repos/%s/%s/releases?limit=50" % (owner, qname))
        if rc != 200 or not isinstance(out, list):
            return []
        rels = []
        for r in out:
            assets = []
            for a in (r.get("assets") or []):
                if a.get("browser_download_url") and a.get("name"):
                    assets.append({
                        "name": a["name"],
                        "url": a["browser_download_url"],
                        "size": int(a.get("size") or 0),
                    })
            rels.append({
                "tag_name": r.get("tag_name") or "",
                "name": r.get("name") or r.get("tag_name") or "",
                "body": r.get("body") or "",
                "prerelease": bool(r.get("prerelease")),
                "draft": bool(r.get("draft")),
                "assets": assets,
            })
        return rels

    def ensure_release(self, repo, rel, src_token=None, src_auth_style="token", src_host=None):
        owner = self.owner or (self.user() or "")
        qname = urllib.parse.quote(repo["name"], safe="")
        tag = rel.get("tag_name") or ""
        if not tag:
            return False, "missing tag_name"
        rc_ex, _ = self._api("/repos/%s/%s/releases/tags/%s"
                             % (owner, qname, urllib.parse.quote(tag, safe="")))
        if rc_ex == 200:
            return True, "exists"
        rc, out = self._api("/repos/%s/%s/releases" % (owner, qname), "POST", {
            "tag_name": tag,
            "name": rel.get("name") or tag,
            "body": rel.get("body") or "",
            "prerelease": bool(rel.get("prerelease")),
            "draft": bool(rel.get("draft")),
        })
        if rc not in (200, 201) or not isinstance(out, dict) or not out.get("id"):
            return False, _api_error(out)
        rid = out["id"]
        for asset in (rel.get("assets") or []):
            if asset.get("size", 0) > 25 * 1024 * 1024:
                continue
            rc_dl, data = _http_raw("GET", asset["url"], token=src_token,
                                    auth_style=src_auth_style,
                                    allowed_host=src_host)
            if rc_dl == 200 and data:
                boundary = "----gitsync-%d" % int(time.time() * 1000)
                aname = os.path.basename(asset["name"]).replace('"', "_")
                body = (
                    ("--%s\r\nContent-Disposition: form-data; name=\"attachment\"; "
                     "filename=\"%s\"\r\nContent-Type: application/octet-stream\r\n\r\n"
                     % (boundary, aname)).encode("utf-8")
                    + data
                    + ("\r\n--%s--\r\n" % boundary).encode("utf-8")
                )
                up = "%s/api/v1/repos/%s/%s/releases/%s/assets?name=%s" % (
                    self.url, owner, qname, rid, urllib.parse.quote(aname, safe=""))
                _http_raw("POST", up, token=self.token, data=body,
                          headers={"Content-Type": "multipart/form-data; boundary=" + boundary})
        return True, "created"

    def delete_repo(self, repo):
        """permanently delete a repository. Opt-in only (see sync.prune_repos):
        no sync path calls this unless the route names this target."""
        owner = self.owner or (self.user() or "")
        rc, out = self._api("/repos/%s/%s" % (owner, repo["name"]), "DELETE")
        if rc in (204, 200):
            return True, ""
        return False, _short_text(out if isinstance(out, str) else
                                  (out or {}).get("message", ""))


class GiteaPlatform(ForgejoPlatform):
    ptype = "gitea"


# ---------------------------------------------------------------- Local

class LocalPlatform:
    ptype = "local"

    def __init__(self, name, cfg):
        self.name = name
        self.cfg = cfg
        self.path = os.path.expanduser(cfg.get("path") or "")
        self.local_mode = (cfg.get("local_mode") or "bare").lower()
        self.local_layout = (cfg.get("local_layout") or "flat").lower()
        if self.local_layout not in ("flat", "category", "owner"):
            self.local_layout = "flat"

    def _safe_seg(self, val):
        s = re.sub(r"[^A-Za-z0-9._-]+", "-", (val or "").strip()).strip("-.")
        if not s or s in (".", ".."):
            return ""
        return s[:64]

    def _contained(self, *parts):
        """Join inside self.path and reject any symlink escape outside root."""
        root = os.path.realpath(self.path)
        joined = os.path.join(root, *parts)
        real_parent = os.path.realpath(os.path.dirname(joined))
        if real_parent != root and not real_parent.startswith(root + os.sep):
            raise ValueError("path escapes local platform root")
        if os.path.islink(joined):
            raise ValueError("symlink targets are rejected inside local storage")
        return joined

    def _repo_rel_dir(self, repo):
        sub = []
        if self.local_layout == "category":
            c = self._safe_seg(repo.get("category") or "")
            if c:
                sub.append(c)
        elif self.local_layout == "owner":
            owner = (repo.get("owner") or "").strip()
            if not owner and "/" in str(repo.get("id") or ""):
                owner = str(repo.get("id")).rsplit("/", 1)[0]
            o = self._safe_seg(owner)
            if o:
                sub.append(o)
        return sub

    def git_env(self):
        return ssh_git_env(self.cfg)

    def user(self):
        return None

    def test(self):
        if not self.path:
            return False, "no path configured"
        if not os.path.isdir(self.path):
            try:
                os.makedirs(self.path, exist_ok=True)
            except OSError as e:
                return False, "cannot create %s: %s" % (self.path, e)
        return True, "folder ready: %s" % self.path

    @staticmethod
    def _is_bare_git_dir(full):
        """fast bare-repository check matching `git rev-parse --is-bare-repository`
        without spawning one subprocess per directory."""
        head = os.path.join(full, "HEAD")
        if not os.path.isfile(head):
            return False
        if os.path.isdir(os.path.join(full, "reftable")):
            rc, out, _ = run(["git", "rev-parse", "--is-bare-repository"],
                             cwd=full, timeout=30)
            return rc == 0 and out.strip() == "true"
        if not (os.path.isdir(os.path.join(full, "objects"))
                and os.path.isdir(os.path.join(full, "refs"))):
            rc, out, _ = run(["git", "rev-parse", "--is-bare-repository"],
                             cwd=full, timeout=30)
            return rc == 0 and out.strip() == "true"
        cfg_path = os.path.join(full, "config")
        try:
            with open(cfg_path, "r", encoding="utf-8", errors="ignore") as f:
                if re.search(r"(?im)^\s*bare\s*=\s*false\b", f.read()):
                    return False
        except OSError:
            pass
        return True

    @staticmethod
    def _bare_repo_is_empty(full):
        """fast zero-ref check without walking full commit history via rev-list."""
        if os.path.isdir(os.path.join(full, "reftable")):
            rc, out, _ = run(["git", "for-each-ref", "--count=1"],
                             cwd=full, timeout=30)
            return rc == 0 and not out.strip()
        pr = os.path.join(full, "packed-refs")
        if os.path.isfile(pr):
            try:
                with open(pr, "rb") as f:
                    for line in f:
                        if line.strip() and not line.startswith((b"#", b"^")):
                            return False
            except OSError:
                pass
        refs_dir = os.path.join(full, "refs")
        stack = [refs_dir]
        while stack:
            d = stack.pop()
            try:
                with os.scandir(d) as it:
                    for e in it:
                        if e.is_dir(follow_symlinks=False):
                            stack.append(e.path)
                        elif e.is_file(follow_symlinks=False):
                            return False
            except OSError:
                pass
        return True

    def list_repos(self):
        repos = []
        if not os.path.isdir(self.path):
            return repos
        root_real = os.path.realpath(self.path)
        seen = set()

        def _scan(cur_dir, cat_parts, depth):
            try:
                with os.scandir(cur_dir) as it:
                    entries = sorted((e for e in it if e.is_dir(follow_symlinks=False)), key=lambda e: e.name)
            except OSError:
                return
            for e in entries:
                full = e.path
                if os.path.islink(full):
                    continue
                if e.name.endswith(".git") and self._is_bare_git_dir(full):
                    empty = self._bare_repo_is_empty(full)
                    rname = e.name[:-4]
                    if rname in seen:
                        continue
                    seen.add(rname)
                    repos.append({"name": rname, "id": rname,
                                  "private": True, "fork": False,
                                  "archived": False, "empty": empty,
                                  "working": False,
                                  "category": "/".join(cat_parts) if cat_parts else "",
                                  "clone_url": full})
                elif self.local_mode == "working" and not e.name.startswith(".") and os.path.isdir(os.path.join(full, ".git")):
                    if e.name in seen:
                        continue
                    seen.add(e.name)
                    rc_b, b_out, _ = run(["git", "-C", full, "symbolic-ref", "--quiet", "--short", "HEAD"], timeout=10)
                    rc_s, s_out, _ = run(["git", "-C", full, "status", "--porcelain"], timeout=10)
                    repos.append({"name": e.name, "id": e.name,
                                  "private": True, "fork": False,
                                  "archived": False, "empty": False,
                                  "working": True,
                                  "dirty": rc_s == 0 and bool(s_out.strip()),
                                  "category": "/".join(cat_parts) if cat_parts else "",
                                  "default_branch": b_out.strip() if rc_b == 0 else "",
                                  "clone_url": full})
                elif depth < 2 and not e.name.startswith(".") and os.path.realpath(full).startswith(root_real + os.sep):
                    _scan(full, cat_parts + [e.name], depth + 1)

        _scan(self.path, [], 0)
        return repos

    def _find_existing_repo(self, rname, layout_parts):
        """Find existing bare or working repo cleanly across flat or organized folders."""
        fn = _fs_unique(rname)
        cands = []
        if layout_parts:
            if self.local_mode == "working":
                cands.append((self._contained(*layout_parts, fn), True))
            cands.append((self._contained(*layout_parts, fn + ".git"), False))
        if self.local_mode == "working":
            cands.append((self._contained(fn), True))
        cands.append((self._contained(fn + ".git"), False))
        for p, is_work in cands:
            if is_work and os.path.isdir(os.path.join(p, ".git")):
                return p
            if not is_work and os.path.isdir(p):
                return p
        return None

    def repo_url(self, repo):
        """expected URL without creating anything (read-only probing)"""
        parts = self._repo_rel_dir(repo)
        found = self._find_existing_repo(repo["name"], parts)
        if found:
            return found
        fn = _fs_unique(repo["name"])
        return self._contained(*parts, fn + ".git") if parts else self._contained(fn + ".git")

    def create_repo(self, name, private=False, description="", default_branch="",
                    auto_init=False):
        if not self.path:
            raise RuntimeError("local platform has no path configured")
        os.makedirs(self.path, exist_ok=True)
        branch = (default_branch or "main").strip()
        parts = self._repo_rel_dir({"name": name})
        if self.local_mode == "working":
            dest = self._contained(*parts, _fs_unique(name)) if parts else self._contained(_fs_unique(name))
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            if os.path.isdir(dest):
                raise RuntimeError("folder already exists: %s" % dest)
            rc, _, err = run(["git", "init", "-b", branch, dest], timeout=30)
            if rc != 0:
                rc, _, err = run(["git", "init", dest], timeout=30)
                if rc != 0:
                    raise RuntimeError("git init failed: %s" % err[:200])
                run(["git", "-C", dest, "symbolic-ref", "HEAD", "refs/heads/" + branch], timeout=10)
            if auto_init:
                with open(os.path.join(dest, "README.md"), "w", encoding="utf-8") as f:
                    f.write("# %s\n\n%s\n" % (name, description or ""))
                run(["git", "-C", dest, "add", "README.md"], timeout=10)
                run(["git", "-C", dest, "-c", "user.name=gitsync", "-c", "user.email=gitsync@local",
                     "commit", "-m", "Initial commit"], timeout=15)
            return dest
        dest = self._contained(*parts, _fs_unique(name) + ".git") if parts else self._contained(_fs_unique(name) + ".git")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.isdir(dest):
            raise RuntimeError("bare mirror already exists: %s" % dest)
        rc, _, err = run(["git", "init", "--bare", dest], timeout=30)
        if rc != 0:
            raise RuntimeError("git init --bare failed: %s" % err[:200])
        run(["git", "-C", dest, "symbolic-ref", "HEAD", "refs/heads/" + branch], timeout=10)
        if description:
            try:
                with open(os.path.join(dest, "description"), "w", encoding="utf-8") as f:
                    f.write(description + "\n")
            except OSError:
                pass
        if auto_init:
            import tempfile as _tf
            with _tf.TemporaryDirectory() as td:
                run(["git", "init", td], timeout=15)
                run(["git", "-C", td, "symbolic-ref", "HEAD", "refs/heads/" + branch], timeout=10)
                with open(os.path.join(td, "README.md"), "w", encoding="utf-8") as f:
                    f.write("# %s\n\n%s\n" % (name, description or ""))
                run(["git", "-C", td, "add", "README.md"], timeout=10)
                run(["git", "-C", td, "-c", "user.name=gitsync", "-c", "user.email=gitsync@local",
                     "commit", "-m", "Initial commit"], timeout=15)
                run(["git", "-C", td, "push", dest, "HEAD:refs/heads/" + branch], timeout=30)
        return dest

    def update_repo_meta(self, repo, description=None, private=None,
                         archived=None, default_branch=None):
        p = self.repo_url(repo)
        if description is not None:
            desc_file = os.path.join(p, ".git", "description") if os.path.isdir(os.path.join(p, ".git")) else os.path.join(p, "description")
            try:
                with open(desc_file, "w", encoding="utf-8") as f:
                    f.write(str(description) + "\n")
            except OSError as e:
                return False, str(e)[:100]
        if default_branch:
            return self.set_default_branch(repo, default_branch)
        return True, ""

    def prepare_push(self, repo, push_url):
        """a bare folder has no branch protection"""
        return []

    def set_default_branch(self, repo, branch):
        """point repo HEAD at *branch* so pruning the old branch works."""
        if not branch:
            return False, "empty branch name"
        try:
            path = (self.repo_url(repo) if isinstance(repo, dict)
                    else self._contained(_fs_unique(str(repo)) + ".git"))
        except ValueError as e:
            return False, str(e)[:120]
        if not os.path.isdir(path):
            return False, "repository folder missing"
        ref = "refs/heads/" + branch
        rc, _, _ = run(["git", "-C", path, "rev-parse", "--verify", "--quiet",
                        ref], timeout=30)
        if rc != 0:
            return False, "branch %s missing" % branch
        if os.path.isdir(os.path.join(path, ".git")):
            rc2, _, err2 = run(["git", "-C", path, "checkout", branch],
                               timeout=30)
        else:
            rc2, _, err2 = run(["git", "-C", path, "symbolic-ref", "HEAD", ref],
                               timeout=30)
        if rc2 == 0:
            return True, ""
        return False, _short_text(err2)

    def delete_repo(self, repo):
        """remove the local folder for a repo. Opt-in only (see
        sync.prune_repos) — this is the most destructive of the four."""
        import stat
        if not self.path:
            return False, "local platform has no path configured"
        try:
            path = (self.repo_url(repo) if isinstance(repo, dict)
                    else self._contained(_fs_unique(str(repo)) + ".git"))
            root = os.path.realpath(self.path)
            real = os.path.realpath(path)
            if real == root or not real.startswith(root + os.sep):
                return False, "path escapes local platform root"
        except ValueError as e:
            return False, str(e)[:120]
        if not os.path.isdir(path):
            return True, ""                     # already gone
        def _onerror(func, p, _exc):
            try:
                os.chmod(p, stat.S_IWRITE)
                func(p)
            except Exception:
                pass
        try:
            shutil.rmtree(path, onerror=_onerror)
        except OSError as e:
            return False, str(e)[:120]
        return True, ""

    def token_info(self):
        """local folders need no credentials"""
        return {"has_token": False, "note": "local folder — no credentials"}

    def ensure_repo(self, repo):
        if not self.path:
            raise RuntimeError("local platform has no path configured")
        os.makedirs(self.path, exist_ok=True)
        parts = self._repo_rel_dir(repo)
        found = self._find_existing_repo(repo["name"], parts)
        if found:
            return found
        dest = self._contained(*parts, _fs_unique(repo["name"]) + ".git") if parts else self._contained(_fs_unique(repo["name"]) + ".git")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if not os.path.isdir(dest):
            rc, _, err = run(["git", "init", "--bare", dest])
            if rc != 0:
                raise RuntimeError("git init --bare failed: %s" % err[:200])
        return dest



# ---------------------------------------------------------------- Bitbucket

class BitbucketPlatform:
    """Bitbucket Cloud (api.bitbucket.org/2.0).

    Auth: an Atlassian API token sent as a Bearer token (app passwords are
    deprecated). Needs the workspace (owner) to list and create repositories.
    """

    ptype = "bitbucket"

    def __init__(self, name, cfg):
        self.name = name
        self.cfg = cfg
        raw_url = (cfg.get("url") or "https://api.bitbucket.org").rstrip("/")
        # Web URL https://bitbucket.org -> REST API host https://api.bitbucket.org
        if raw_url.lower() in ("https://bitbucket.org", "http://bitbucket.org"):
            raw_url = "https://api.bitbucket.org"
        self.url = raw_url
        self.owner = cfg.get("owner") or ""      # workspace
        self.token = cfg.get("token") or _env_token(name, "BITBUCKET_TOKEN")
        self._cached_login = None

    def _api(self, path, method="GET", payload=None):
        return _http(method, self.url + "/2.0" + path, token=self.token,
                     payload=payload, auth_style="bearer")

    def _git_url(self, owner, slug):
        """authenticated HTTPS URL, or the plain one when no token is set.

        Was `{api-host}/{name}.git` — the API host, no workspace and no
        credentials, so every private clone/push failed.
        """
        host = "bitbucket.org"
        if self.cfg.get("protocol") == "ssh":
            return ssh_url(host, owner, slug)
        if self.token:
            user = self.cfg.get("user") or "x-bitbucket-api-token-auth"
            return "https://%s:%s@%s/%s/%s.git" % (
                user, urllib.parse.quote(self.token, safe=""), host,
                owner, slug)
        return "https://%s/%s/%s.git" % (host, owner, slug)

    def git_env(self):
        return ssh_git_env(self.cfg)

    def user(self):
        if self._cached_login:
            return self._cached_login
        rc, out = self._api("/user")
        if isinstance(out, dict) and out.get("username"):
            self._cached_login = out["username"]
            return self._cached_login
        return None

    def test(self):
        if not self.owner:
            return False, "workspace (owner) is required for Bitbucket"
        rc, out = self._api("/repositories/%s?pagelen=1" % self.owner)
        if isinstance(out, dict) and "values" in out:
            return True, "token OK — workspace %s" % self.owner
        return False, "API failed: %s" % (out.get("message")
                                          if isinstance(out, dict) else out)

    def list_repos(self):
        repos, path = [], "/repositories/%s?pagelen=100" % self.owner
        while path:
            rc, out = self._api(path)
            if not isinstance(out, dict) or "values" not in out:
                raise RuntimeError("Bitbucket API failed: %s" % out)
            for r in out["values"]:
                parent = (r.get("parent") or {}).get("full_name")
                repos.append({"name": r["name"],
                              "id": "%s/%s" % (self.owner, r["name"]),
                              "private": bool(r.get("is_private")),
                              "fork": bool(parent),
                              "clone_url": self._git_url(
                                  self.owner, r.get("slug") or
                                  r["name"].lower().replace(" ", "-")
                                  .replace("_", "-"))})
            nxt = out.get("next")
            path = nxt.replace(self.url + "/2.0", "") if nxt else None
        return repos

    def repo_url(self, repo):
        """expected URL without creating anything (read-only probing)"""
        slug = repo["name"].lower().replace(" ", "-").replace("_", "-")
        return self._git_url(self.owner, slug)

    def prepare_push(self, repo, push_url):
        return []

    def token_info(self):
        """Bitbucket app-password expiry is not exposed by the API"""
        if not self.token:
            return {"has_token": False, "note": "no token configured"}
        rc, out = self._api("/user")
        if rc is None:
            return {"has_token": True, "error": "unreachable"}
        if rc in (401, 403):
            return {"has_token": True, "error": "token rejected"}
        user = out.get("username") if isinstance(out, dict) else None
        return {"has_token": True, "expires_at": None,
                "note": "Bitbucket app-password expiry not exposed",
                "user": user}

    def ensure_repo(self, repo):
        name = repo["name"]
        slug = name.lower().replace(" ", "-").replace("_", "-")
        rc, out = self._api("/repositories/%s/%s" % (self.owner, slug))
        if isinstance(out, dict) and out.get("uuid"):
            return self._git_url(self.owner, slug)
        rc, out = self._api("/repositories/%s/%s" % (self.owner, slug),
                            "POST", {"scm": "git",
                                     "is_private": bool(repo.get("private"))})
        if isinstance(out, dict) and out.get("uuid"):
            return self._git_url(self.owner, slug)
        raise RuntimeError("Bitbucket create failed: %s"
                           % (out.get("message") if isinstance(out, dict)
                              else out))


    def create_repo(self, name, private=False, description="", default_branch="",
                    auto_init=False):
        slug = name.lower().replace(" ", "-").replace("_", "-")
        rc, out = self._api("/repositories/%s/%s" % (self.owner, slug),
                            "POST", {"scm": "git",
                                     "is_private": bool(private),
                                     "description": description or ""})
        if isinstance(out, dict) and out.get("uuid"):
            return self._git_url(self.owner, slug)
        raise RuntimeError("Bitbucket create failed: %s" % _api_error(out))

    def update_repo_meta(self, repo, description=None, private=None,
                         archived=None, default_branch=None):
        slug = repo["name"].lower().replace(" ", "-").replace("_", "-")
        payload = {}
        if description is not None:
            payload["description"] = str(description)
        if private is not None:
            payload["is_private"] = bool(private)
        if not payload:
            return True, "nothing to update"
        rc, out = self._api("/repositories/%s/%s" % (self.owner, slug), "PUT", payload)
        if rc in (200, 201):
            return True, ""
        return False, _api_error(out)


# ---------------------------------------------------------------- Generic

class GenericPlatform:
    """Any git server without an API — pure URL templates.

    Config example:
        {"type": "generic", "enabled": true,
         "url_template": "https://git.example.com/{owner}/{name}.git",
         "owner": "me", "token": "", "user": ""}

    Works as a TARGET (push). Cannot LIST repositories, so it cannot be a
    sync source — use `gitsync mirror <repo> --url ...` for one-off pushes,
    or pair it as a target of any API platform (github -> generic works).
    """

    ptype = "generic"

    def __init__(self, name, cfg):
        self.name = name
        self.cfg = cfg
        self.template = cfg.get("url_template") or ""
        self.owner = cfg.get("owner") or ""
        self.token = cfg.get("token") or _env_token(name)
        self.git_user = cfg.get("user") or "git"

    def git_env(self):
        return ssh_git_env(self.cfg)

    def user(self):
        return None

    def test(self):
        if not self.template or "{name}" not in self.template:
            return False, "url_template must contain {name}"
        return True, "template: %s" % self.template

    def repo_url(self, repo):
        """generic platforms have no predictable URL"""
        raise RuntimeError("generic platforms cannot probe repos")

    def prepare_push(self, repo, push_url):
        return []

    def token_info(self):
        return {"has_token": bool(self.token), "expires_at": None,
                "note": "generic — expiry unknown"}

    def list_repos(self):
        raise RuntimeError("generic platforms cannot list repos — "
                           "they have no API (use as a target only)")

    def _url(self, name):
        url = self.template.replace("{owner}", self.owner) \
                           .replace("{name}", name)
        if self.token:
            # embed credentials so pushes authenticate
            scheme, rest = url.split("://", 1)
            url = "%s://%s:%s@%s" % (scheme, self.git_user, self.token, rest)
        return url

    def ensure_repo(self, repo):
        return self._url(repo["name"])

# ---------------------------------------------------------------- factory

ADAPTERS = {
    "github": GitHubPlatform,
    "gitlab": GitLabPlatform,
    "forgejo": ForgejoPlatform,
    "gitea": GiteaPlatform,
    "bitbucket": BitbucketPlatform,
    "generic": GenericPlatform,
    "local": LocalPlatform,
}


def make(name, pcfg):
    ptype = pcfg.get("type", "local")
    cls = ADAPTERS.get(ptype)
    if cls is None:
        raise ValueError("unknown platform type: %s" % ptype)
    if cls is GiteaPlatform:
        return cls(name, pcfg, ptype="gitea")
    return cls(name, pcfg)
