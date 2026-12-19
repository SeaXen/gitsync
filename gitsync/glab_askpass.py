#!/usr/bin/env python3
"""GIT_ASKPASS helper for `auth: "glab"` GitLab platforms.

git calls this with a prompt ("Username for 'https://gitlab.com': ") when it
needs credentials. The username is answered with a placeholder; the password
is read from the glab CLI at call time, so the token never appears in a
remote URL, a hub config file, or a log line.

Used only when a platform sets `"auth": "glab"`.
"""

import os
import re
import subprocess
import sys


def _cli_env(host):
    env = dict(os.environ)
    env.setdefault("PATH", "/usr/local/bin:/usr/bin:/bin")
    if not env.get("HOME"):
        try:
            import pwd
            env["HOME"] = pwd.getpwuid(os.getuid()).pw_dir
        except Exception:
            pass
    env["GLAB_HOST"] = host
    return env


def _token(host):
    for args in (["auth", "status", "-t"], ["auth", "token"]):
        try:
            r = subprocess.run(["glab"] + args, capture_output=True,
                               text=True, timeout=20, env=_cli_env(host))
        except Exception:
            continue
        out = (r.stdout or "").strip()
        if out and r.returncode == 0:
            return out.splitlines()[0].strip()
    return ""


def main(argv):
    prompt = argv[1] if len(argv) > 1 else ""
    if "username" in prompt.lower():
        # any non-empty user works; the token carries the identity
        print("oauth2")
        return
    host = os.environ.get("GLAB_HOST") or "https://gitlab.com"
    for a in argv[1:]:
        m = re.search(r"https?://[^\s'\":]+(?::\d+)?", a)
        if m:
            host = m.group(0)
            break
    print(_token(host))


if __name__ == "__main__":
    main(sys.argv)
