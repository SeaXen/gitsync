"""Local mirror-hub and working-tree Git inspection & ref management.

All operations run against a verified local mirror (bare repo in MIRROR_DIR)
or local working directory using git plumbing/porcelain via platforms.run().
"""

import ipaddress
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.parse

from . import platforms as P
from . import sync as SYNC

_SHA_RE = re.compile(r"^[0-9a-fA-F]{4,64}$")
_SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9._/\-]{1,200}$")


def validate_ref(ref, allow_head=True):
    """Validate a git ref/branch/tag/SHA safely (no leading '-', '..', NUL)."""
    r = str(ref or "").strip()
    if not r or len(r) > 200:
        raise ValueError("empty or oversized ref")
    if allow_head and r == "HEAD":
        return r
    if _SHA_RE.match(r):
        return r
    if r.startswith("-") or ".." in r or any(ord(c) < 32 for c in r):
        raise ValueError("invalid ref format")
    if not _SAFE_NAME_RE.match(r):
        raise ValueError("invalid ref characters")
    rc, _, _ = P.run(["git", "check-ref-format", "--allow-onelevel", r], timeout=10)
    if rc != 0:
        raise ValueError("invalid git ref name: %s" % r)
    return r


def validate_rel_path(subpath):
    """Normalize and confine a repository-relative POSIX path."""
    raw = str(subpath or "").replace("\\", "/").strip("/")
    if not raw:
        return ""
    if any(ord(c) < 32 for c in raw) or raw.startswith("-"):
        raise ValueError("invalid path")
    parts = [p for p in raw.split("/") if p and p != "."]
    if any(p == ".." for p in parts):
        raise ValueError("path traversal not allowed")
    return "/".join(parts)


def _git(hub, args, timeout=60, env=None):
    return P.run(["git", "-C", hub] + list(args), timeout=timeout, env=env)


def _git_bytes(hub, args, timeout=60):
    import subprocess
    try:
        r = subprocess.run(["git", "-C", hub] + list(args),
                           capture_output=True, stdin=subprocess.DEVNULL,
                           timeout=timeout)
        return r.returncode, r.stdout, r.stderr
    except subprocess.TimeoutExpired:
        return 124, b"", b"timeout"
    except Exception as e:
        return 1, b"", str(e).encode("utf-8", errors="replace")


def has_commits(hub):
    rc, _, _ = _git(hub, ["rev-parse", "--verify", "--quiet", "HEAD"], timeout=10)
    if rc == 0:
        return True
    rc2, out, _ = _git(hub, ["for-each-ref", "--count=1", "--format=%(refname)",
                             "refs/heads/"], timeout=10)
    return rc2 == 0 and bool(out.strip())


def list_refs(hub):
    """Return {default_branch, branches: [...], tags: [...]} for a hub mirror."""
    default_branch = SYNC._hub_head_branch(hub) or ""
    sep = "\x1f"
    fmt = sep.join([
        "%(refname)",
        "%(refname:short)",
        "%(objectname)",
        "%(objecttype)",
        "%(*objectname)",
        "%(committerdate:iso-strict)",
        "%(creatordate:iso-strict)",
        "%(authorname)",
        "%(taggername)",
        "%(subject)",
    ])
    rc, out, err = _git(hub, ["for-each-ref", "--sort=-committerdate",
                              "--format=" + fmt, "refs/heads/", "refs/tags/"],
                        timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "cannot list refs"))

    branches = []
    tags = []
    for line in out.splitlines():
        cols = line.split(sep)
        if len(cols) < 10:
            continue
        full, short, sha, otype, deref, cdate, crdate, author, tagger, subj = cols[:10]
        if full.startswith("refs/heads/"):
            branches.append({
                "name": short,
                "ref": full,
                "sha": sha,
                "short": sha[:8],
                "date": cdate or crdate,
                "author": author,
                "subject": subj,
                "is_head": short == default_branch,
            })
        elif full.startswith("refs/tags/"):
            tags.append({
                "name": short,
                "ref": full,
                "sha": deref or sha,
                "short": (deref or sha)[:8],
                "annotated": otype == "tag",
                "date": crdate or cdate,
                "tagger": tagger or author,
                "subject": subj,
            })
    branches.sort(key=lambda b: (0 if b["is_head"] else 1, b["name"].lower()))
    if not default_branch and branches:
        default_branch = branches[0]["name"]
    return {"default_branch": default_branch, "branches": branches, "tags": tags}


def list_commits(hub, ref="HEAD", limit=30, skip=0):
    """Return recent commits reachable from ref."""
    if not has_commits(hub):
        return []
    r = validate_ref(ref)
    lim = max(1, min(int(limit or 30), 200))
    sk = max(0, int(skip or 0))
    sep = "\x1f"
    fmt = sep.join(["%H", "%h", "%P", "%an", "%ae", "%aI", "%s"])
    rc, out, err = _git(hub, ["log", r, "--max-count=%d" % lim,
                              "--skip=%d" % sk, "--format=" + fmt], timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "cannot read log"))
    commits = []
    for line in out.splitlines():
        cols = line.split(sep)
        if len(cols) < 7:
            continue
        commits.append({
            "sha": cols[0],
            "short": cols[1],
            "parents": [p for p in cols[2].split() if p],
            "author": cols[3],
            "email": cols[4],
            "date": cols[5],
            "subject": cols[6],
        })
    return commits


def commit_detail(hub, sha, max_diff_bytes=180000):
    """Return metadata, changed files, and unified diff for one commit."""
    s = validate_ref(sha, allow_head=True)
    sep = "\x1f"
    fmt = sep.join(["%H", "%h", "%P", "%an", "%ae", "%aI", "%s", "%b"])
    rc, meta_out, err = _git(hub, ["show", "-s", "--format=" + fmt, s], timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "commit not found"))
    cols = meta_out.rstrip("\n").split(sep, 7)
    info = {
        "sha": cols[0] if len(cols) > 0 else s,
        "short": cols[1] if len(cols) > 1 else s[:8],
        "parents": [p for p in (cols[2] if len(cols) > 2 else "").split() if p],
        "author": cols[3] if len(cols) > 3 else "",
        "email": cols[4] if len(cols) > 4 else "",
        "date": cols[5] if len(cols) > 5 else "",
        "subject": cols[6] if len(cols) > 6 else "",
        "body": (cols[7] if len(cols) > 7 else "").strip(),
    }
    rc_st, st_out, _ = _git(hub, ["diff-tree", "--no-commit-id", "--name-status",
                                  "-r", "--root", s], timeout=30)
    files = []
    if rc_st == 0:
        for ln in st_out.splitlines():
            parts = ln.split("\t", 1)
            if len(parts) == 2:
                files.append({"status": parts[0], "path": parts[1]})
    rc_df, df_raw, _ = _git_bytes(hub, ["show", "--format=", "--patch",
                                        "--root", s], timeout=30)
    diff_text = ""
    truncated = False
    if rc_df == 0:
        if len(df_raw) > max_diff_bytes:
            df_raw = df_raw[:max_diff_bytes]
            truncated = True
        diff_text = df_raw.decode("utf-8", errors="replace")
    info["files"] = files
    info["diff"] = diff_text
    info["truncated"] = truncated
    return info


def compare_refs(hub, base, head, max_diff_bytes=180000):
    """Compare two refs/SHAs in the hub: ahead/behind, commits, and diff."""
    b = validate_ref(base, allow_head=True)
    h = validate_ref(head, allow_head=True)
    rc_ab, ab_out, err = _git(hub, ["rev-list", "--left-right", "--count",
                                    "%s...%s" % (b, h)], timeout=30)
    if rc_ab != 0:
        raise RuntimeError(SYNC._redact(err or "cannot compare refs"))
    parts = ab_out.strip().split()
    behind = int(parts[0]) if len(parts) >= 1 and parts[0].isdigit() else 0
    ahead = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 0

    sep = "\x1f"
    fmt = sep.join(["%H", "%h", "%an", "%aI", "%s"])
    rc_c, c_out, _ = _git(hub, ["log", "--max-count=50", "--format=" + fmt,
                                "%s..%s" % (b, h)], timeout=30)
    commits = []
    if rc_c == 0:
        for ln in c_out.splitlines():
            cols = ln.split(sep, 4)
            if len(cols) >= 5:
                commits.append({
                    "sha": cols[0], "short": cols[1], "author": cols[2],
                    "date": cols[3], "subject": cols[4],
                })
    rc_st, st_out, _ = _git(hub, ["diff", "--name-status", b, h], timeout=30)
    files = []
    if rc_st == 0:
        for ln in st_out.splitlines():
            p2 = ln.split("\t", 1)
            if len(p2) == 2:
                files.append({"status": p2[0], "path": p2[1]})

    rc_df, df_raw, _ = _git_bytes(hub, ["diff", b, h], timeout=30)
    truncated = False
    diff_text = ""
    if rc_df == 0:
        if len(df_raw) > max_diff_bytes:
            df_raw = df_raw[:max_diff_bytes]
            truncated = True
        diff_text = df_raw.decode("utf-8", errors="replace")

    return {
        "base": b, "head": h, "ahead": ahead, "behind": behind,
        "commits": commits, "files": files, "diff": diff_text,
        "truncated": truncated,
    }


def list_tree(hub, ref="HEAD", subpath=""):
    """List files and subdirectories at ref:subpath inside a hub mirror."""
    if not has_commits(hub):
        return []
    r = validate_ref(ref)
    rel = validate_rel_path(subpath)
    spec = "%s:%s" % (r, rel) if rel else r
    rc, out, err = _git(hub, ["ls-tree", "-l", spec], timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "cannot list files"))
    entries = []
    for ln in out.splitlines():
        # "<mode> <type> <object> <size>\t<file>"
        if "\t" not in ln:
            continue
        meta, name = ln.split("\t", 1)
        cols = meta.split()
        if len(cols) < 4:
            continue
        mode, otype, sha, size_s = cols[0], cols[1], cols[2], cols[3]
        size = int(size_s) if size_s.isdigit() else None
        full = (rel + "/" + name) if rel else name
        entries.append({
            "mode": mode, "type": otype, "sha": sha, "size": size,
            "name": name, "path": full,
        })
    entries.sort(key=lambda e: (0 if e["type"] == "tree" else 1, e["name"].lower()))
    return entries


def _git_bytes_limited(hub, args, max_bytes, timeout=30):
    """Run git and read at most max_bytes + 1 bytes from stdout without OOM."""
    cmd = ["git", "-C", hub, "-c", "core.hooksPath=/dev/null"] + list(args)
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    try:
        chunks = []
        remaining = max_bytes + 1
        while remaining > 0:
            chunk = p.stdout.read(min(65536, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        raw = b"".join(chunks)
        truncated = len(raw) > max_bytes
        if truncated:
            raw = raw[:max_bytes]
            try:
                p.terminate()
            except OSError:
                pass
        try:
            _, err = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            p.kill()
            _, err = p.communicate()
            return 124, raw, b"timeout", truncated
        rc = 0 if truncated else p.returncode
        return rc, raw, err or b"", truncated
    finally:
        if p.stdout:
            try:
                p.stdout.close()
            except OSError:
                pass


def read_blob(hub, ref, filepath, max_bytes=262144):
    """Read file contents at ref:filepath safely."""
    r = validate_ref(ref)
    rel = validate_rel_path(filepath)
    if not rel:
        raise ValueError("file path required")
    spec = "%s:%s" % (r, rel)
    rc_sz, sz_out, err_sz = _git(hub, ["cat-file", "-s", spec], timeout=15)
    if rc_sz != 0:
        raise RuntimeError(SYNC._redact(err_sz or "file not found"))
    size = int(sz_out.strip()) if sz_out.strip().isdigit() else 0
    rc, sample, err, truncated = _git_bytes_limited(hub, ["cat-file", "-p", spec], max_bytes, timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err.decode("utf-8", errors="replace") or "cannot read file"))
    truncated = truncated or (size > max_bytes)
    is_bin = b"\x00" in sample[:8192]
    if is_bin:
        return {"path": rel, "ref": r, "size": size, "binary": True,
                "truncated": truncated, "content": ""}
    return {"path": rel, "ref": r, "size": size, "binary": False,
            "truncated": truncated,
            "content": sample.decode("utf-8", errors="replace")}


def archive_bytes(hub, repo_name, ref="HEAD", fmt="zip"):
    """Return archive bytes (.zip or .tar.gz) for any ref in the hub."""
    if not os.path.isdir(hub):
        raise RuntimeError("repository has not been mirrored to the local hub yet")
    if not has_commits(hub):
        raise RuntimeError("repository has no commits yet")
    r = validate_ref(ref)
    if fmt not in ("zip", "tar.gz"):
        raise ValueError("format must be zip or tar.gz")
    git_fmt = "zip" if fmt == "zip" else "tar.gz"
    rc, out, err = _git_bytes(
        hub, ["archive", "--format=" + git_fmt, "--prefix=%s/" % repo_name, r],
        timeout=120)
    if rc != 0 or not out:
        raise RuntimeError(SYNC._redact(
            err.decode("utf-8", errors="replace") if err else "git archive failed"))
    return out


def create_branch(hub, name, start_point="HEAD"):
    b = validate_ref(name, allow_head=False)
    sp = validate_ref(start_point, allow_head=True)
    rc, _, err = _git(hub, ["branch", b, sp], timeout=15)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "could not create branch"))
    return True


def delete_branch(hub, name):
    b = validate_ref(name, allow_head=False)
    if SYNC._hub_head_branch(hub) == b:
        raise ValueError("cannot delete the current default branch '%s'" % b)
    rc, _, err = _git(hub, ["branch", "-D", b], timeout=15)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "could not delete branch"))
    return True


def create_tag(hub, name, target="HEAD", message=""):
    t = validate_ref(name, allow_head=False)
    sp = validate_ref(target, allow_head=True)
    cmd = ["tag"]
    msg = (message or "").strip()
    if msg:
        cmd += ["-a", t, "-m", msg, sp]
    else:
        cmd += [t, sp]
    rc, _, err = _git(hub, cmd, timeout=15)
    if rc != 0 and ("identity unknown" in (err or "").lower() or "auto-detect email" in (err or "").lower()):
        rc, _, err = _git(hub, ["-c", "user.name=gitsync", "-c", "user.email=gitsync@localhost"] + cmd, timeout=15)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "could not create tag"))
    return True


def delete_tag(hub, name):
    t = validate_ref(name, allow_head=False)
    rc, _, err = _git(hub, ["tag", "-d", t], timeout=15)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "could not delete tag"))
    return True


def push_ref(plat, repo_obj, hub, refspec, force=False):
    """Push one explicit refspec (e.g. refs/heads/dev or :refs/tags/v1) to a platform."""
    push_url = plat.ensure_repo(repo_obj)
    clean_url, user, token = SYNC.split_url_auth(push_url)
    tenv = plat.git_env() if hasattr(plat, "git_env") else None
    if token or (tenv and "GIT_ASKPASS" in tenv):
        tenv = SYNC.askpass_env(user, token, base_env=tenv)
    cmd = ["git", "push"] + (["--force"] if force else []) + [clean_url, refspec]
    rc, _, err = P.run(cmd, cwd=hub, timeout=P.GIT_TIMEOUT, env=tenv)
    if rc != 0:
        return False, SYNC._short_error(err or "push failed")
    return True, "ok"


def bundle_bytes(hub):
    """Export the entire mirror (all refs + history) as a git .bundle."""
    if not os.path.isdir(hub) or not has_commits(hub):
        raise RuntimeError("repository mirror has no commits to bundle")
    fd, tmp = tempfile.mkstemp(prefix="gitsync-bundle-", suffix=".bundle")
    os.close(fd)
    try:
        rc, _, err = _git(hub, ["bundle", "create", tmp, "--all"], timeout=120)
        if rc != 0:
            raise RuntimeError(SYNC._redact(err or "git bundle create failed"))
        with open(tmp, "rb") as f:
            return f.read()
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def bundle_import(hub, data):
    """Verify and import a .bundle into the hub mirror. Returns imported refs count."""
    if not data:
        raise ValueError("empty bundle file")
    os.makedirs(hub, exist_ok=True)
    if not os.path.isdir(os.path.join(hub, "objects")):
        rc0, _, err0 = P.run(["git", "init", "--bare", "-q", hub], timeout=30)
        if rc0 != 0:
            raise RuntimeError(SYNC._redact(err0 or "could not init mirror"))
    fd, tmp = tempfile.mkstemp(prefix="gitsync-import-", suffix=".bundle")
    try:
        os.write(fd, data)
        os.close(fd)
        fd = -1
        rc_v, v_out, v_err = _git(hub, ["bundle", "verify", tmp], timeout=60)
        if rc_v != 0:
            raise RuntimeError("invalid git bundle: %s"
                               % SYNC._redact(v_err or v_out or "verify failed"))
        rc_l, l_out, _ = _git(hub, ["bundle", "list-heads", tmp], timeout=30)
        heads = [ln.strip() for ln in l_out.splitlines() if ln.strip()] if rc_l == 0 else []
        rc_f, _, f_err = _git(hub, ["fetch", tmp,
                                    "refs/heads/*:refs/heads/*",
                                    "refs/tags/*:refs/tags/*"], timeout=120)
        if rc_f != 0:
            raise RuntimeError(SYNC._redact(f_err or "bundle fetch failed"))
        SYNC._sync_hub_head(hub, tmp, None)
        return {"ok": True, "refs": len(heads)}
    finally:
        if fd >= 0:
            try:
                os.close(fd)
            except OSError:
                pass
        try:
            os.unlink(tmp)
        except OSError:
            pass


def fsck(hub):
    """Run git fsck --full --no-dangling on one hub mirror."""
    if not os.path.isdir(hub):
        raise RuntimeError("mirror does not exist yet")
    rc, out, err = _git(hub, ["fsck", "--no-progress"], timeout=120)
    combined = ((out or "") + "\n" + (err or "")).strip()
    return {"ok": rc == 0, "output": SYNC._redact(combined) or "ok (no errors)"}


def fetch_sha_from_platform(hub, plat, repo_obj, sha_or_ref):
    """Fetch a remote ref/commit from plat into hub so diffs can be inspected."""
    url = plat.repo_url(repo_obj)
    clean_url, user, token = SYNC.split_url_auth(url)
    tenv = plat.git_env() if hasattr(plat, "git_env") else None
    if token or (tenv and "GIT_ASKPASS" in tenv):
        tenv = SYNC.askpass_env(user, token, base_env=tenv)
    ref = validate_ref(sha_or_ref, allow_head=True)
    tmp_ref = "refs/gitsync-tmp/%s" % re.sub(r"[^A-Za-z0-9_.-]", "_", plat.name)
    rc, _, err = _git(hub, ["fetch", "--force", clean_url,
                            "%s:%s" % (ref, tmp_ref)], timeout=90, env=tenv)
    if rc != 0:
        # Some servers forbid fetching raw SHAs; fallback to heads/tags update
        safe_p = re.sub(r"[^A-Za-z0-9_.-]", "_", plat.name)
        rc2, _, err2 = _git(hub, ["fetch", "--force", "--", clean_url,
                                  "refs/heads/*:refs/gitsync-tmp/%s/heads/*" % safe_p],
                            timeout=90, env=tenv)
        if rc2 != 0:
            return False, SYNC._short_error(err2 or err)
        # Resolve exact fetched ref or commit if available
        rc3, _, _ = _git(hub, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"], timeout=10)
        if rc3 == 0:
            return True, ref
        short_ref = ref[len("refs/heads/"):] if ref.startswith("refs/heads/") else ref
        cand = "refs/gitsync-tmp/%s/heads/%s" % (safe_p, short_ref)
        rc4, _, _ = _git(hub, ["rev-parse", "--verify", "--quiet", cand], timeout=10)
        if rc4 == 0:
            return True, cand
        return False, "fetched heads, but target ref '%s' was not found" % ref
    return True, tmp_ref


def working_status(repo_dir):
    """Inspect a non-bare git working tree cleanly."""
    if not os.path.isdir(os.path.join(repo_dir, ".git")):
        raise RuntimeError("not a git working directory")
    rc, st_out, err = _git(repo_dir, ["status", "--porcelain=v1", "-b"], timeout=30)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or "git status failed"))
    lines = st_out.splitlines()
    branch_line = lines[0] if lines else "## HEAD"
    branch = branch_line[3:].split("...")[0].strip() if branch_line.startswith("## ") else "HEAD"
    changes = [ln for ln in lines[1:] if ln.strip()]
    return {
        "path": repo_dir,
        "branch": branch,
        "header": branch_line.lstrip("# ").strip(),
        "dirty": len(changes) > 0,
        "changed_count": len(changes),
        "changes": changes[:100],
    }


def working_pull(repo_dir):
    """Fast-forward pull on a clean working directory."""
    st = working_status(repo_dir)
    if st["dirty"]:
        raise RuntimeError("working directory has %d uncommitted change(s) — commit or stash first" % st["changed_count"])
    rc, out, err = _git(repo_dir, ["pull", "--ff-only"], timeout=120)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or out or "git pull failed"))
    return {"ok": True, "output": (out or err or "Already up to date.").strip()}


def working_commit_push(repo_dir, message, push=True):
    """Stage all changes, commit, and optionally push from a working directory."""
    msg = (message or "").strip()
    if not msg:
        raise ValueError("commit message required")
    st = working_status(repo_dir)
    if not st["dirty"]:
        if push:
            rc_p, out_p, err_p = _git(repo_dir, ["push"], timeout=120)
            if rc_p != 0:
                raise RuntimeError(SYNC._redact(err_p or out_p or "git push failed"))
            return {"ok": True, "output": (out_p or err_p or "Pushed.").strip()}
        return {"ok": True, "output": "Nothing to commit, working tree clean."}
    rc_a, _, err_a = _git(repo_dir, ["add", "-A"], timeout=30)
    if rc_a != 0:
        raise RuntimeError(SYNC._redact(err_a or "git add failed"))
    rc_c, out_c, err_c = _git(repo_dir, ["commit", "-m", msg], timeout=30)
    if rc_c != 0:
        raise RuntimeError(SYNC._redact(err_c or out_c or "git commit failed"))
    res_txt = (out_c or "").strip()
    if push:
        rc_p, out_p, err_p = _git(repo_dir, ["push"], timeout=120)
        if rc_p != 0:
            raise RuntimeError(SYNC._redact(err_p or out_p or "commit created, push failed"))
        res_txt = (res_txt + "\n" + (out_p or err_p or "Pushed.")).strip()
    return {"ok": True, "output": res_txt}


def hookless_git_env(base_env=None):
    """Ensure git never executes repository hooks when cloning/fetching external URLs."""
    env = dict(base_env if base_env is not None else os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_CONFIG_PARAMETERS"] = "'core.hooksPath=/dev/null'"
    return env


_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def check_public_url(url, allow_private=False):
    """Block git flag injection, ext:: helpers, and private/internal targets."""
    raw = (url or "").strip()
    if not raw or raw.startswith("-") or raw.lower().startswith("ext::"):
        raise ValueError("invalid or unsafe repository URL")
    parts = urllib.parse.urlsplit(raw)
    scheme = (parts.scheme or "").lower()
    if allow_private:
        if scheme and scheme not in ("http", "https", "ssh", "git", "file"):
            raise ValueError("unsupported URL scheme '%s'" % scheme)
        return True
    if scheme not in ("http", "https"):
        raise ValueError("only http:// and https:// URLs are allowed unless allow_private is enabled")
    host = (parts.hostname or "").strip().lower()
    if not host:
        raise ValueError("URL is missing a hostname")
    if host in ("localhost", "ip6-localhost"):
        raise ValueError("private/loopback host '%s' rejected unless allow_private is enabled" % host)
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        raise ValueError("could not resolve host '%s' (fail-closed SSRF guard)" % host)
    for info in infos:
        addr = info[4][0].split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(addr)
        except ValueError:
            continue
        if (ip.is_private or ip.is_loopback or ip.is_link_local
                or ip.is_multicast or ip.is_reserved or ip.is_unspecified
                or (ip.version == 4 and ip in _CGNAT_NET)):
            raise ValueError("private/internal address rejected for host '%s'" % host)
    return True


def list_remote_branches(url, env=None, allow_private=False):
    """Probe remote heads and default branch via git ls-remote without cloning."""
    clean_url = (url or "").strip()
    check_public_url(clean_url, allow_private=allow_private)
    g_env = hookless_git_env(env)
    rc, out, err = P.run(["git", "ls-remote", "--heads", "--symref", "--", clean_url],
                         timeout=30, env=g_env)
    if rc != 0:
        raise RuntimeError(SYNC._redact(err or out or "cannot probe remote branches"))
    default_branch = ""
    branches = []
    seen = set()
    for ln in out.splitlines():
        ln = ln.strip()
        if ln.startswith("ref: refs/heads/"):
            rest = ln[len("ref: refs/heads/"):]
            cand = rest.split("\t", 1)[0].strip()
            if cand:
                default_branch = cand
        elif "\trefs/heads/" in ln:
            sha, ref = ln.split("\t", 1)
            br = ref[len("refs/heads/"):].strip()
            if br and br not in seen:
                seen.add(br)
                branches.append({"name": br, "sha": sha.strip()[:12]})
    if not default_branch and branches:
        default_branch = "main" if any(b["name"] == "main" for b in branches) else branches[0]["name"]
    branches.sort(key=lambda b: (0 if b["name"] == default_branch else 1, b["name"].lower()))
    return {"default_branch": default_branch, "branches": branches}


def working_repair(repo_dir, remote_url=None, backup=True):
    """Safely re-clone a diverged working directory with automatic .bak rollback."""
    st = working_status(repo_dir)
    if st["dirty"]:
        raise RuntimeError("working directory has %d uncommitted change(s) — commit or clean them first"
                           % st["changed_count"])
    rc_u, u_out, _ = _git(repo_dir, ["remote", "get-url", "origin"], timeout=15)
    url = (remote_url or (u_out.strip() if rc_u == 0 else "")).strip()
    if not url:
        raise RuntimeError("no origin remote URL found for repair")
    branch = st.get("branch") if st.get("branch") not in ("", "HEAD") else None
    if branch and branch.startswith("-"):
        branch = None
    if url.startswith("-") or url.lower().startswith("ext::"):
        raise ValueError("unsafe origin remote URL")
    stamp = time.strftime("%Y%m%d-%H%M%S")
    bak_dir = "%s.bak.%s" % (repo_dir.rstrip("/\\"), stamp)
    if os.path.exists(bak_dir):
        bak_dir = "%s.%d" % (bak_dir, os.getpid())
    os.rename(repo_dir, bak_dir)
    g_env = hookless_git_env()
    cmd = ["git", "clone", "--no-recurse-submodules", "-c", "core.hooksPath=/dev/null"]
    if branch:
        cmd += ["--branch", branch]
    cmd += ["--", url, repo_dir]
    rc, out, err = P.run(cmd, timeout=P.GIT_TIMEOUT, env=g_env)
    if rc != 0:
        # Roll back atomically if the fresh clone fails
        if os.path.exists(repo_dir):
            shutil.rmtree(repo_dir, ignore_errors=True)
        os.rename(bak_dir, repo_dir)
        raise RuntimeError("repair clone failed (backup restored): %s"
                           % SYNC._redact(err or out or "git clone failed"))
    if not backup:
        shutil.rmtree(bak_dir, ignore_errors=True)
        return {"ok": True, "backup": "", "output": "Repaired checkout from origin (previous copy removed)."}
    return {"ok": True, "backup": os.path.basename(bak_dir),
            "output": "Repaired checkout from origin; previous copy saved as %s." % os.path.basename(bak_dir)}
