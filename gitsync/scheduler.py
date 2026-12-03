"""Scheduler management: systemd timer (preferred, catches up missed runs)
with a cron fallback."""

import os
import shutil
import subprocess
import sys

from . import config as C

SYSTEMD_DIR = "/etc/systemd/system"
SERVICE = "gitsync.service"
TIMER = "gitsync.timer"
WEBHOOK_SERVICE = "gitsync-webhooks.service"

WEBHOOK_TEMPLATE = """[Unit]
Description=gitsync webhook receiver (push-triggered sync)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
Environment=GH_CONFIG_DIR=%h/.config/gh
Environment=XDG_CONFIG_HOME=%h/.config
ExecStart={gitsync} webhooks --serve --port {port} --bind {bind}
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy={wantedby}
"""

SERVICE_TEMPLATE = """[Unit]
Description=gitsync repository sync
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
# a user unit already has the right $HOME, so no Environment=HOME here:
# on a system unit %h expands to /root and the timer would read root's
# config instead of the installing user's
Environment=GH_CONFIG_DIR=%h/.config/gh
Environment=XDG_CONFIG_HOME=%h/.config
ExecStart={gitsync} sync --scheduled --quiet
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=default.target
"""

TIMER_TEMPLATE = """[Unit]
Description=Run gitsync on schedule

[Timer]
OnCalendar={calendar}
Persistent=true
AccuracySec=1min
Unit={service}

[Install]
WantedBy=timers.target
"""


def have_systemd():
    return os.path.isdir(SYSTEMD_DIR) and subprocess.run(
        ["systemctl", "--version"], capture_output=True).returncode == 0


def gitsync_bin():
    # prefer the installed command, fall back to this checkout's entry
    if sys.platform == "win32":
        return '"%s" -m gitsync' % sys.executable
    for p in ("/usr/local/bin/gitsync", "/usr/bin/gitsync"):
        if os.path.exists(p):
            return p
    home = os.environ.get("GITSYNC_HOME", "")
    if home:
        return os.path.join(home, "bin", "gitsync")
    return "gitsync"


def _sh(cmd, stdin_text=None, timeout=20):
    try:
        return subprocess.run(cmd, capture_output=True, text=True,
                              input=stdin_text, timeout=timeout)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, 124, "", "timeout")
    except Exception as e:
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def _user_unit_dir():
    """the per-user systemd unit directory, resolved at call time.

    install_systemd() writes here by default (a user unit inherits $HOME, so
    `gh` and the tokens are visible to it), so every reader — status,
    next_run, uninstall — has to look here too.
    """
    return os.path.join(os.path.expanduser("~"), ".config", "systemd", "user")


def user_systemd_installed():
    return os.path.exists(os.path.join(_user_unit_dir(), TIMER))


def systemd_installed():
    # checking only /etc meant the DEFAULT (user) install was invisible: the
    # status line said "not scheduled", `schedule remove` silently kept the
    # timer, and `uninstall` deleted the binary while the timer kept firing
    return (os.path.exists(os.path.join(SYSTEMD_DIR, TIMER))
            or user_systemd_installed())


def install_systemd(schedule_key=None, system=False):
    """write + enable the timer for the given schedule.

    A *user* unit by default: the scheduler must run as the user who owns
    the config, or `gh`/tokens in $HOME are invisible to it. Pass
    system=True for the old root-level system unit.
    """
    cfg = C.load_config()
    # the timer fires as often as the most demanding route needs; routes
    # with a looser schedule are skipped by `sync --scheduled` itself
    key = schedule_key or C.finest_schedule(cfg)
    cal = timer_calendar(cfg, key)
    if cal is None:
        return uninstall_systemd(system=system)      # every route is off

    if system:
        with open(os.path.join(SYSTEMD_DIR, SERVICE), "w") as f:
            f.write(SERVICE_TEMPLATE.format(gitsync=gitsync_bin()))
        with open(os.path.join(SYSTEMD_DIR, TIMER), "w") as f:
            f.write(TIMER_TEMPLATE.format(calendar=cal, service=SERVICE))
        _sh(["systemctl", "daemon-reload"])
        _sh(["systemctl", "enable", "--now", TIMER])
        return True

    unit_dir = _user_unit_dir()
    try:
        os.makedirs(unit_dir, exist_ok=True)
        with open(os.path.join(unit_dir, SERVICE), "w") as f:
            f.write(SERVICE_TEMPLATE.format(gitsync=gitsync_bin()))
        with open(os.path.join(unit_dir, TIMER), "w") as f:
            f.write(TIMER_TEMPLATE.format(calendar=cal, service=SERVICE))
    except OSError:
        return False
    _sh(["systemctl", "--user", "daemon-reload"])
    ok = _sh(["systemctl", "--user", "enable", "--now", TIMER])
    if ok.returncode != 0:
        return False
    print("  timer: systemctl --user list-timers gitsync.timer")
    print("  to keep it running while logged out: "
          "loginctl enable-linger $USER")
    return True


def timer_calendar(cfg, key=None):
    """the OnCalendar value for a schedule key (None = off).

    Pure, so it can be tested without systemctl. `gitsync install` with no
    --schedule uses the finest route schedule, so a route on hourly with a
    global daily still fires hourly.
    """
    if key is None:
        # no explicit key: the most demanding route wins. If every route is
        # off there is nothing to schedule - returning None makes the caller
        # uninstall rather than silently installing hourly.
        key = C.finest_schedule(cfg)
        if key is None and not C.routes(cfg):
            key = "hourly"          # a fresh config: use the global setting
    if key is None:
        return None
    return C.SCHEDULES.get(key, C.SCHEDULES["hourly"])["calendar"]


def uninstall_systemd(system=False):
    if system:
        if not systemd_installed():
            return True
        _sh(["systemctl", "disable", "--now", TIMER])
        for f in (SERVICE, TIMER):
            try:
                os.remove(os.path.join(SYSTEMD_DIR, f))
            except OSError:
                pass
        _sh(["systemctl", "daemon-reload"])
        return True
    unit_dir = _user_unit_dir()
    _sh(["systemctl", "--user", "disable", "--now", TIMER])
    for f in (SERVICE, TIMER):
        try:
            os.remove(os.path.join(unit_dir, f))
        except OSError:
            pass
    _sh(["systemctl", "--user", "daemon-reload"])
    # a root-owned system unit from an older install is left alone unless
    # the caller asks for it explicitly
    return True


def _timer_props():
    """read systemd timer properties in a single `systemctl show` call."""
    if not systemd_installed():
        return None
    # ask the scope that actually has the unit: a user unit is invisible to
    # the system manager
    user = (user_systemd_installed()
            and not os.path.exists(os.path.join(SYSTEMD_DIR, TIMER)))
    props = ("ActiveState", "NextElapseUSecRealtime",
             "LastTriggerUSecRealtime", "Result")
    r = _sh(["systemctl"] + (["--user"] if user else []) +
            ["show", TIMER, "-p", ",".join(props)])
    if r.returncode != 0:
        return {}
    vals = {}
    for line in r.stdout.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            vals[k.strip()] = v.strip()
    return vals


def _format_timer_status(vals):
    if vals is None:
        return None
    if not vals:
        return "installed (status unavailable)" if vals == {} else "installed"
    parts = [vals.get("ActiveState") or "installed"]
    nxt = vals.get("NextElapseUSecRealtime")
    if nxt:
        parts.append("next %s" % nxt)
    last = vals.get("LastTriggerUSecRealtime")
    if last:
        parts.append("last %s" % last)
    result = vals.get("Result")
    if result and result not in ("success", ""):
        parts.append("result %s" % result)
    return ", ".join(parts)


def timer_status():
    return _format_timer_status(_timer_props())


def status_and_next():
    """(status_str, next_run_str) using a single systemctl/cron query."""
    if systemd_installed():
        vals = _timer_props()
        st = "systemd timer: %s" % (_format_timer_status(vals) or "active")
        nxt = (vals or {}).get("NextElapseUSecRealtime") or None
        return st, nxt
    return status(), next_run()


def _cron_field(field, lo, hi):
    """expand one cron field into a sorted list of ints (subset we write)."""
    out = set()
    for piece in field.split(","):
        piece = piece.strip()
        if not piece:
            continue
        step = 1
        if "/" in piece:
            base, raw_step = piece.split("/", 1)
            try:
                step = max(1, int(raw_step))
            except ValueError:
                return []
        else:
            base = piece
        try:
            if base == "*":
                values = range(lo, hi + 1, step)
            elif "-" in base:
                a, b = base.split("-", 1)
                values = range(int(a), int(b) + 1, step)
            else:
                values = [int(base)]
        except ValueError:
            return []
        out.update(v for v in values if lo <= v <= hi)
    return sorted(out)


def cron_next(expr, now=None):
    """next fire time for the simple cron expressions gitsync installs.

    Supports ``M H * * *`` / ``M H * * D`` (minute and hour may be a
    number, ``*``, ``*/N`` or a list). Returns a local
    ``YYYY-MM-DD HH:MM`` string, or None if the expression is not one we
    understand. Kept deliberately small: it exists so the UI can say
    "next run" on cron installs, not to be a full cron engine.
    """
    import datetime as _dt
    parts = (expr or "").split()
    if len(parts) != 5:
        return None
    mins = _cron_field(parts[0], 0, 59)
    hours = _cron_field(parts[1], 0, 23)
    if not mins or not hours:
        return None
    doms = _cron_field(parts[2], 1, 31) if parts[2] != "*" else None
    months = _cron_field(parts[3], 1, 12) if parts[3] != "*" else None
    dows = _cron_field(parts[4], 0, 6) if parts[4] != "*" else None
    start = now or _dt.datetime.now()
    cur = start.replace(second=0, microsecond=0) + _dt.timedelta(minutes=1)
    for _ in range(366 * 24 * 60):
        if (cur.minute in mins and cur.hour in hours
                and (months is None or cur.month in months)
                and (doms is None or cur.day in doms)
                and (dows is None or ((cur.weekday() + 1) % 7) in dows)):
            return cur.strftime("%Y-%m-%d %H:%M")
        cur += _dt.timedelta(minutes=1)
    return None


def next_run():
    """when the scheduler will next fire, systemd, windows task, or cron.

    Before this returned None unless a systemd timer was installed, so
    every cron install showed "next run —" in the TUI, the web dashboard
    and `gitsync schedule status`.
    """
    if systemd_installed():
        user = (user_systemd_installed()
                and not os.path.exists(os.path.join(SYSTEMD_DIR, TIMER)))
        r = _sh(["systemctl"] + (["--user"] if user else []) +
                ["show", TIMER, "-p", "NextElapseUSecRealtime", "--value"])
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.strip()
        return None
    if windows_task_installed():
        r = _sh(["schtasks", "/Query", "/TN", "gitsync", "/FO", "CSV", "/NH"])
        if getattr(r, "returncode", 1) == 0 and r.stdout.strip():
            parts = [p.strip().strip('"') for p in r.stdout.strip().split(",")]
            if len(parts) >= 2 and parts[1]:
                return parts[1]
    line = [l for l in (_crontab() or "").splitlines()
            if "gitsync" in l and " sync" in l]
    if not line:
        return None
    expr = " ".join(line[0].split()[:5])
    return cron_next(expr)


# ---- cron fallback ----

def _crontab():
    """the user's crontab text, or None when it cannot be read.

    "no crontab for <user>" means an *empty* table. Anything else
    (permission denied, no `crontab` binary, a broken spool) means we must
    not write at all: `crontab -` REPLACES the entire table, so writing the
    one gitsync line we managed to read would delete every other cron job
    on the box.
    """
    r = _sh(["crontab", "-l"])
    if r.returncode == 0:
        return r.stdout
    if "no crontab" in (getattr(r, "stderr", "") or "").lower():
        return ""
    return None


def cron_line():
    cfg = C.load_config()
    key = C.setting(cfg, "schedule", "hourly")
    expr = C.SCHEDULES.get(key, C.SCHEDULES["hourly"])["cron"]
    if expr is None:
        return None
    return "%s %s sync --scheduled --quiet >/dev/null 2>&1" % (
        expr, gitsync_bin())


def install_cron(schedule_key=None):
    cfg = C.load_config()
    key = schedule_key or C.setting(cfg, "schedule", "hourly")
    table = _crontab()
    if table is None:
        # never replace a table we could not read
        print("  cannot read the current crontab — refusing to overwrite it")
        return False
    C.set_setting(cfg, "schedule", key)
    expr = C.SCHEDULES.get(key, C.SCHEDULES["hourly"])["cron"]
    lines = [l for l in table.splitlines() if "gitsync" not in l]
    if expr:
        lines.append("%s %s sync --scheduled --quiet >/dev/null 2>&1"
                     % (expr, gitsync_bin()))
    r = _sh(["crontab", "-"], stdin_text="\n".join(lines) + "\n")
    return getattr(r, "returncode", 1) == 0


# ---- Windows Task Scheduler ----

def have_task_scheduler():
    return sys.platform == "win32" and shutil.which("schtasks") is not None


def windows_task_installed():
    if not have_task_scheduler():
        return False
    r = _sh(["schtasks", "/Query", "/TN", "gitsync"])
    return getattr(r, "returncode", 1) == 0


def windows_task_status():
    if not windows_task_installed():
        return None
    r = _sh(["schtasks", "/Query", "/TN", "gitsync", "/FO", "CSV", "/NH"])
    if getattr(r, "returncode", 1) == 0 and r.stdout.strip():
        parts = [p.strip().strip('"') for p in r.stdout.strip().split(",")]
        if len(parts) >= 3:
            return "next: %s (%s)" % (parts[1], parts[2])
    return "installed"


def install_windows_task(schedule_key=None):
    if not have_task_scheduler():
        return False
    cfg = C.load_config()
    key = schedule_key or C.finest_schedule(cfg)
    if key is None and not C.routes(cfg):
        key = C.setting(cfg, "schedule", "hourly")
    if key in (None, "off"):
        return uninstall_windows_task()
    C.set_setting(cfg, "schedule", key)
    cmd = '%s sync --scheduled --quiet' % gitsync_bin()
    sc_args = ["/SC", "HOURLY"]
    if key == "6h":
        sc_args = ["/SC", "HOURLY", "/MO", "6"]
    elif key == "12h":
        sc_args = ["/SC", "HOURLY", "/MO", "12"]
    elif key == "daily":
        sc_args = ["/SC", "DAILY"]
    elif key == "weekly":
        sc_args = ["/SC", "WEEKLY"]
    r = _sh(["schtasks", "/Create", "/TN", "gitsync", "/TR", cmd, "/F"] + sc_args)
    return getattr(r, "returncode", 1) == 0


def uninstall_windows_task():
    if not have_task_scheduler():
        return True
    r = _sh(["schtasks", "/Delete", "/TN", "gitsync", "/F"])
    return getattr(r, "returncode", 1) == 0



def install_webhooks(port=8791, bind="127.0.0.1", system=False):
    """write + enable the webhook receiver service"""
    if not have_systemd():
        return False
    wantedby = "multi-user.target" if system else "default.target"
    text = WEBHOOK_TEMPLATE.format(gitsync=gitsync_bin(), port=port,
                                    bind=bind, wantedby=wantedby)
    if system:
        with open(os.path.join(SYSTEMD_DIR, WEBHOOK_SERVICE), "w") as f:
            f.write(text)
        _sh(["systemctl", "daemon-reload"])
        _sh(["systemctl", "enable", "--now", WEBHOOK_SERVICE])
        return True
    unit_dir = _user_unit_dir()
    try:
        os.makedirs(unit_dir, exist_ok=True)
        with open(os.path.join(unit_dir, WEBHOOK_SERVICE), "w") as f:
            f.write(text)
    except OSError:
        return False
    _sh(["systemctl", "--user", "daemon-reload"])
    ok = _sh(["systemctl", "--user", "enable", "--now", WEBHOOK_SERVICE])
    return ok.returncode == 0


def uninstall_webhooks(system=False):
    if system:
        if not os.path.exists(os.path.join(SYSTEMD_DIR, WEBHOOK_SERVICE)):
            return False
        _sh(["systemctl", "disable", "--now", WEBHOOK_SERVICE])
        try:
            os.unlink(os.path.join(SYSTEMD_DIR, WEBHOOK_SERVICE))
        except OSError:
            pass
        _sh(["systemctl", "daemon-reload"])
        return True
    unit_dir = _user_unit_dir()
    existed = os.path.exists(os.path.join(unit_dir, WEBHOOK_SERVICE))
    _sh(["systemctl", "--user", "disable", "--now", WEBHOOK_SERVICE])
    try:
        os.unlink(os.path.join(unit_dir, WEBHOOK_SERVICE))
    except OSError:
        pass
    _sh(["systemctl", "--user", "daemon-reload"])
    return existed


def webhooks_active():
    """is the webhook receiver service running? Checks user unit then system."""
    try:
        r = _sh(["systemctl", "--user", "is-active", WEBHOOK_SERVICE])
        if ((r.stdout or "").strip() == "active"
                and getattr(r, "returncode", 1) == 0):
            return True
        r = _sh(["systemctl", "is-active", WEBHOOK_SERVICE])
        return ((r.stdout or "").strip() == "active"
                and getattr(r, "returncode", 1) == 0)
    except Exception:
        return False


# ---- web dashboard service (always-on) ----

WEB_SERVICE = "gitsync-web.service"
WEB_TEMPLATE = """[Unit]
Description=gitsync web dashboard (browser UI)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
# a user unit already has the right $HOME; a system unit would need it
Environment=GH_CONFIG_DIR=%h/.config/gh
Environment=XDG_CONFIG_HOME=%h/.config
ExecStart={gitsync} web --bind {bind} --port {port}
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy={wantedby}
"""


def install_systemd_web(port=7765, bind="0.0.0.0", system=False):
    """write + enable a service that runs the web dashboard on boot.

    A *user* unit by default (it must run as the user who owns the config,
    or ~/.config/gitsync and the gh CLI are invisible to it). Binds 0.0.0.0
    so it is reachable on the LAN; authentication is still required.
    """
    if not have_systemd():
        return False
    wantedby = "multi-user.target" if system else "default.target"
    text = WEB_TEMPLATE.format(gitsync=gitsync_bin(), bind=bind,
                               port=int(port), wantedby=wantedby)
    if system:
        with open(os.path.join(SYSTEMD_DIR, WEB_SERVICE), "w") as f:
            f.write(text)
        _sh(["systemctl", "daemon-reload"])
        _sh(["systemctl", "enable", "--now", WEB_SERVICE])
        return True
    unit_dir = _user_unit_dir()
    try:
        os.makedirs(unit_dir, exist_ok=True)
        with open(os.path.join(unit_dir, WEB_SERVICE), "w") as f:
            f.write(text)
    except OSError:
        return False
    _sh(["systemctl", "--user", "daemon-reload"])
    ok = _sh(["systemctl", "--user", "enable", "--now", WEB_SERVICE])
    if ok.returncode != 0:
        return False
    print("  status: systemctl --user status gitsync-web")
    print("  logs  : journalctl --user -u gitsync-web -f")
    print("  to keep it running while logged out: loginctl enable-linger $USER")
    return True


def uninstall_systemd_web(system=False):
    if system:
        if not os.path.exists(os.path.join(SYSTEMD_DIR, WEB_SERVICE)):
            return False
        _sh(["systemctl", "disable", "--now", WEB_SERVICE])
        try:
            os.remove(os.path.join(SYSTEMD_DIR, WEB_SERVICE))
        except OSError:
            pass
        _sh(["systemctl", "daemon-reload"])
        return True
    unit_dir = _user_unit_dir()
    existed = os.path.exists(os.path.join(unit_dir, WEB_SERVICE))
    _sh(["systemctl", "--user", "disable", "--now", WEB_SERVICE])
    try:
        os.remove(os.path.join(unit_dir, WEB_SERVICE))
    except OSError:
        pass
    _sh(["systemctl", "--user", "daemon-reload"])
    return existed


def web_active():
    """is the always-on web dashboard service running? Checks the user unit
    and, if present, the root system unit (installed with --system)."""
    try:
        r = _sh(["systemctl", "--user", "is-active", WEB_SERVICE])
        if ((r.stdout or "").strip() == "active"
                and getattr(r, "returncode", 1) == 0):
            return True
    except Exception:
        pass
    if os.path.exists(os.path.join(SYSTEMD_DIR, WEB_SERVICE)):
        try:
            r = _sh(["systemctl", "is-active", WEB_SERVICE])
            return ((r.stdout or "").strip() == "active"
                    and getattr(r, "returncode", 1) == 0)
        except Exception:
            return False
    return False


def status():
    """human-readable scheduler status"""
    if systemd_installed():
        return "systemd timer: %s" % (timer_status() or "active")
    if windows_task_installed():
        return "windows task: %s" % (windows_task_status() or "active")
    line = [l for l in (_crontab() or "").splitlines() if "gitsync" in l]
    if line:
        return "cron: %s" % line[0]
    return "not scheduled (manual runs only)"
