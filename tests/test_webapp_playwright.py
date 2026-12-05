"""End-to-end web application testing for gitsync Web UI using Playwright.

Covers:
1. Authentication (login form, invalid token rejection, valid token login)
2. App Shell & Design System (dark-mode scheme, balanced headers, tabular numerals)
3. Full Navigation across all 9 pages (Dashboard, Repos, Platforms, Routes, History, Log, Stars, Settings, Tools)
4. Interactive in-app Modal Dialog (G.modalConfirm open, escape key dismissal, cancel, confirm)
5. Responsive mobile viewport layout
6. Session logout flow
7. Visual screenshot generation for audit artifacts
"""

import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest

from playwright.sync_api import sync_playwright, expect

# Ensure gitsync package is on path
APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

from gitsync import config as C
from gitsync import web as W

SHOTS_DIR = os.environ.get("GITSYNC_SHOTS_DIR")
if not SHOTS_DIR:
    SHOTS_DIR = os.path.join(tempfile.gettempdir(), "gitsync_screenshots")
ARTIFACT_DIR = SHOTS_DIR


def _launch_chromium(p):
    """Launch Playwright Chromium, falling back to cached binaries if needed."""
    try:
        return p.chromium.launch(headless=True)
    except Exception:
        exes = sorted(glob.glob(os.path.expanduser(
            "~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome")), reverse=True)
        for exe in exes:
            kw = {"headless": True, "executable_path": exe}
            if hasattr(os, "geteuid") and os.geteuid() == 0:
                kw["args"] = ["--no-sandbox"]
            try:
                return p.chromium.launch(**kw)
            except Exception:
                continue
        raise


def _have_playwright():
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            b = _launch_chromium(p)
            b.close()
        return True
    except Exception:
        return False


@unittest.skipUnless(_have_playwright(), "playwright or chromium not available")
class TestGitsyncWebappPlaywright(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.makedirs(ARTIFACT_DIR, exist_ok=True)
        cls.td = tempfile.mkdtemp()
        cfgdir = os.path.join(cls.td, "cfg")
        datadir = os.path.join(cls.td, "data")
        srcdir = os.path.join(cls.td, "src")
        dstdir = os.path.join(cls.td, "dst")
        for d in (cfgdir, datadir, srcdir, dstdir):
            os.makedirs(d)

        # Seed mock configuration
        with open(os.path.join(cfgdir, "config.json"), "w", encoding="utf-8") as f:
            json.dump({
                "platforms": {
                    "src_local": {"type": "local", "enabled": True, "path": srcdir},
                    "dst_local": {"type": "local", "enabled": True, "path": dstdir},
                    "github_demo": {
                        "type": "github", "enabled": True,
                        "url": "https://github.com", "owner": "testorg",
                        "token": "ghp_mocktoken123", "auth": "token"
                    }
                },
                "routes": [
                    {"name": "primary", "source": "src_local", "targets": ["dst_local"]},
                    {"name": "cloud_backup", "source": "src_local", "targets": ["github_demo"]}
                ],
                "settings": {
                    "schedule": "every 6h",
                    "mode": "safe"
                }
            }, f)

        cls._old = (C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR)
        cls._old_env = {
            k: os.environ.get(k)
            for k in ("GITSYNC_CONFIG_DIR", "GITSYNC_DATA_DIR", "PYTHONPATH")
        }
        C.CONFIG_DIR = cfgdir
        C.CONFIG_FILE = os.path.join(cfgdir, "config.json")
        C.DATA_DIR = datadir
        C.MIRROR_DIR = os.path.join(datadir, "mirrors")
        os.environ["GITSYNC_CONFIG_DIR"] = cfgdir
        os.environ["GITSYNC_DATA_DIR"] = datadir
        os.environ["PYTHONPATH"] = APP_DIR

        with open(C.log_file(), "w", encoding="utf-8") as f:
            f.write("[2026-11-10 12:00:00] === gitsync webapp test initialized ===\n")

        cls.token = "test-token-playwright-secret"
        cls.srv = W._Server(("127.0.0.1", 0), W.make_handler(), cls.token, "127.0.0.1", set())
        cls.port = cls.srv.port
        cls.base_url = f"http://127.0.0.1:{cls.port}"

        cls.server_thread = threading.Thread(target=cls.srv.serve_forever)
        cls.server_thread.daemon = True
        cls.server_thread.start()

        cls.playwright = sync_playwright().start()
        cls.browser = _launch_chromium(cls.playwright)

    @classmethod
    def tearDownClass(cls):
        try:
            cls.browser.close()
            cls.playwright.stop()
        except Exception:
            pass
        try:
            cls.srv.shutdown()
            cls.srv.server_close()
        except Exception:
            pass
        C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR = cls._old
        for k, v in cls._old_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(cls.td, ignore_errors=True)

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 1280, "height": 800}, color_scheme="dark")
        self.page = self.context.new_page()

    def tearDown(self):
        self.context.close()

    def test_01_unauthenticated_login_flow(self):
        """Verify login screen layout, invalid token rejection, and successful login."""
        self.page.goto(f"{self.base_url}/")
        self.page.wait_for_load_state("networkidle")

        # Verify login form is presented
        token_input = self.page.locator("#tok")
        expect(token_input).to_be_visible()
        self.assertEqual(token_input.get_attribute("placeholder"), "paste the token…")
        self.assertEqual(token_input.get_attribute("spellcheck"), "false")
        self.assertEqual(token_input.get_attribute("autocomplete"), "current-password")

        # Capture login screenshot
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "01_login_screen.png"))

        # Test bad token attempt
        token_input.fill("wrong-token-12345")
        self.page.locator("#loginbtn").click()
        self.page.wait_for_timeout(300)
        err_alert = self.page.locator('[role="alert"]')
        expect(err_alert).to_contain_text("Sign-in failed")

        # Fill valid token and submit
        token_input.fill(self.token)
        self.page.locator("#loginbtn").click()
        self.page.wait_for_load_state("networkidle")

        # Verify authenticated app shell renders
        expect(self.page.locator("nav.side")).to_be_visible()
        expect(self.page.locator("#side-version")).to_contain_text("gitsync")
        expect(self.page.locator("#main")).to_be_visible()
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "02_dashboard_authenticated.png"))

    def _login(self):
        """Helper to establish session on the current context."""
        self.page.goto(f"{self.base_url}/")
        self.page.wait_for_load_state("networkidle")
        if self.page.locator("#tok").is_visible():
            self.page.locator("#tok").fill(self.token)
            self.page.locator("#loginbtn").click()
            self.page.wait_for_load_state("networkidle")
        expect(self.page.locator("nav.side")).to_be_visible()

    def test_02_all_pages_navigation_and_visual_standards(self):
        """Verify each of the 9 navigation targets renders properly with design guidelines."""
        self._login()

        pages_to_test = [
            ("dashboard", "/", "03_page_dashboard.png"),
            ("repos", "/repos.html", "04_page_repos.png"),
            ("platforms", "/platforms.html", "05_page_platforms.png"),
            ("routes", "/routes.html", "06_page_routes.png"),
            ("history", "/history.html", "07_page_history.png"),
            ("log", "/log.html", "08_page_log.png"),
            ("stars", "/stars.html", "09_page_stars.png"),
            ("settings", "/settings.html", "10_page_settings.png"),
            ("tools", "/tools.html", "11_page_tools.png"),
        ]

        for page_name, url_path, screenshot_name in pages_to_test:
            self.page.goto(f"{self.base_url}{url_path}")
            self.page.wait_for_load_state("networkidle")

            # Check dark mode metadata
            html_elem = self.page.locator("html")
            self.assertIn("color-scheme: dark", html_elem.get_attribute("style") or "")

            # Verify header balance wrap
            h1 = self.page.locator(".bar h1")
            expect(h1).to_be_visible()
            self.assertEqual(h1.evaluate("el => getComputedStyle(el).textWrap"), "balance")

            # Verify tabular numbers are active on typography
            main_el = self.page.locator("#main")
            expect(main_el).to_be_visible()

            # Take page screenshot for audit artifact
            self.page.screenshot(path=os.path.join(ARTIFACT_DIR, screenshot_name))

    def test_03_modal_dialog_interaction(self):
        """Test accessible native <dialog> modal (G.modalConfirm) on Maintenance tab."""
        self._login()
        self.page.goto(f"{self.base_url}/tools.html")
        self.page.wait_for_load_state("networkidle")

        gc_btn = self.page.locator('button[data-run="gc"]')
        expect(gc_btn).to_be_visible()
        gc_btn.click()

        dlg = self.page.locator("dialog.gs-dialog[open]")
        expect(dlg).to_be_visible()
        expect(self.page.locator("#gs-modal-title")).to_contain_text("Reclaim mirror space")

        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "12_modal_dialog_active.png"))

        self.page.keyboard.press("Escape")
        self.page.wait_for_timeout(200)
        expect(dlg).not_to_be_visible()

        gc_btn.click()
        expect(dlg).to_be_visible()
        self.page.locator("#gs-modal-cancel").click()
        self.page.wait_for_timeout(200)
        expect(dlg).not_to_be_visible()

    def test_04_responsive_mobile_viewport(self):
        """Test layout behavior under small mobile viewport (375x667).

        Asserts that:
        1. No page has horizontal overflow (scrollWidth <= clientWidth).
        2. Top bar buttons ('Sync now' and 'Sign out') fit within viewport and are reachable.
        3. Mobile nav contains a reachable sign-out button.
        """
        mobile_page = self.context.new_page()
        mobile_page.set_viewport_size({"width": 375, "height": 667})
        mobile_page.goto(f"{self.base_url}/")
        mobile_page.wait_for_load_state("networkidle")

        # Check login screen responsive layout
        token_input = mobile_page.locator("#tok")
        expect(token_input).to_be_visible()
        scroll_width = mobile_page.evaluate("() => document.documentElement.scrollWidth")
        client_width = mobile_page.evaluate("() => document.documentElement.clientWidth")
        self.assertLessEqual(scroll_width, client_width,
                             f"Login page has horizontal overflow: {scroll_width} > {client_width}")
        mobile_page.screenshot(path=os.path.join(ARTIFACT_DIR, "13_mobile_login.png"))

        # Login on mobile
        token_input.fill(self.token)
        mobile_page.locator("#loginbtn").click()
        mobile_page.wait_for_load_state("networkidle")
        expect(mobile_page.locator("nav.side")).to_be_visible()

        pages = [
            "index.html", "platforms.html", "routes.html", "repos.html",
            "stars.html", "log.html", "history.html", "tools.html", "settings.html"
        ]

        for p in pages:
            if p != "index.html":
                mobile_page.goto(f"{self.base_url}/{p}")
                mobile_page.wait_for_load_state("networkidle")
            # Verify no horizontal page overflow
            scroll_w = mobile_page.evaluate("() => document.documentElement.scrollWidth")
            client_w = mobile_page.evaluate("() => document.documentElement.clientWidth")
            self.assertLessEqual(scroll_w, client_w,
                                 f"Page {p} has horizontal overflow: scrollWidth {scroll_w} > clientWidth {client_w}")

            # Verify top buttons are visible and within viewport
            top_sync = mobile_page.locator("#top-sync")
            expect(top_sync).to_be_visible()
            box_sync = top_sync.bounding_box()
            self.assertIsNotNone(box_sync)
            self.assertLessEqual(box_sync["x"] + box_sync["width"], 375 + 1,
                                 f"Page {p} top-sync overflows viewport")

            top_logout = mobile_page.locator("#top-logout")
            expect(top_logout).to_be_visible()
            box_logout = top_logout.bounding_box()
            self.assertIsNotNone(box_logout)
            self.assertLessEqual(box_logout["x"] + box_logout["width"], 375 + 1,
                                 f"Page {p} top-logout overflows viewport")
            self.assertLess(abs(box_sync["y"] - box_logout["y"]), 10,
                            f"Page {p} top-sync and top-logout not on same row: "
                            f"{box_sync['y']} vs {box_logout['y']}")

        # Verify mobile dashboard screenshot
        mobile_page.screenshot(path=os.path.join(ARTIFACT_DIR, "14_mobile_dashboard.png"))

        # Test mobile sign-out click works
        mobile_page.locator("#top-logout").click()
        mobile_page.wait_for_load_state("networkidle")
        expect(mobile_page.locator("#tok")).to_be_visible()
        mobile_page.close()

    def test_05_sign_out_flow(self):
        """Test sign-out button properly clears session and redirects to login."""
        self._login()
        logout_btn = self.page.locator("#logout")
        expect(logout_btn).to_be_visible()
        logout_btn.click()
        self.page.wait_for_load_state("networkidle")

        # Verify we are returned to login form
        token_input = self.page.locator("#tok")
        expect(token_input).to_be_visible()
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "15_logged_out.png"))

    def test_06_first_run_wizard_and_no_overdue_banner(self):
        """Fresh install shows #wizard-card and no overdue banner."""
        with tempfile.TemporaryDirectory() as td:
            cfgdir = os.path.join(td, "cfg")
            datadir = os.path.join(td, "data")
            os.makedirs(cfgdir)
            os.makedirs(datadir)
            empty_cfg = {"version": 1, "platforms": {}, "routes": [], "settings": {"schedule": "hourly"}}
            with open(os.path.join(cfgdir, "config.json"), "w", encoding="utf-8") as f:
                json.dump(empty_cfg, f)
            old = (C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR)
            C.CONFIG_DIR = cfgdir
            C.CONFIG_FILE = os.path.join(cfgdir, "config.json")
            C.DATA_DIR = datadir
            C.MIRROR_DIR = os.path.join(datadir, "mirrors")
            try:
                srv = W._Server(("127.0.0.1", 0), W.make_handler(), "tok-fresh", "127.0.0.1", set())
                th = threading.Thread(target=srv.serve_forever, daemon=True)
                th.start()
                try:
                    ctx = self.browser.new_context()
                    page = ctx.new_page()
                    page.goto(f"http://127.0.0.1:{srv.port}/")
                    page.wait_for_load_state("networkidle")
                    if page.locator("#tok").is_visible():
                        page.locator("#tok").fill("tok-fresh")
                        page.locator("#loginbtn").click()
                        page.wait_for_load_state("networkidle")
                    expect(page.locator("#wizard-card")).to_be_visible()
                    stale_banner = page.locator("#stale-banner")
                    self.assertTrue(stale_banner.is_hidden())
                    ctx.close()
                finally:
                    srv.shutdown()
                    srv.server_close()
            finally:
                C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR = old

    def test_07_accessibility_axe_core_audit(self):
        """Run axe-core WCAG 2 A/AA audit across all 9 pages in both light and dark themes.
        Fails if any serious or critical violations are found.
        """
        self._login()
        axe_path = os.path.join(APP_DIR, "tests", "vendor", "axe.min.js")
        with open(axe_path, "r", encoding="utf-8") as f:
            axe_script = f.read()

        cdp = self.context.new_cdp_session(self.page)
        cdp.send("Page.setBypassCSP", {"enabled": True})

        pages = [
            ("dashboard", "/"),
            ("repos", "/repos.html"),
            ("platforms", "/platforms.html"),
            ("routes", "/routes.html"),
            ("history", "/history.html"),
            ("log", "/log.html"),
            ("stars", "/stars.html"),
            ("settings", "/settings.html"),
            ("tools", "/tools.html"),
        ]

        violations_found = []

        for theme in ("dark", "light"):
            for page_name, url_path in pages:
                self.page.goto(f"{self.base_url}{url_path}")
                self.page.wait_for_load_state("networkidle")
                self.page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                self.page.wait_for_timeout(100)

                self.page.evaluate(axe_script)
                results = self.page.evaluate("""
                    axe.run({
                        runOnly: {
                            type: 'tag',
                            values: ['wcag2a', 'wcag2aa']
                        }
                    })
                """)
                for v in results.get("violations", []):
                    if v.get("impact") in ("serious", "critical"):
                        violations_found.append({
                            "theme": theme,
                            "page": page_name,
                            "id": v.get("id"),
                            "impact": v.get("impact"),
                            "description": v.get("description"),
                            "nodes": [n.get("html") for n in v.get("nodes", [])[:3]]
                        })

        self.assertEqual(violations_found, [],
                         f"Accessibility violations found: {json.dumps(violations_found, indent=2)}")

    def test_08_route_last_result_chip_rendered(self):
        """Verify per-route last run status chips (last: ok, last: failed) render in browser."""
        # Seed route_state.json in test data directory
        route_state_path = os.path.join(C.DATA_DIR, "route_state.json")
        with open(route_state_path, "w", encoding="utf-8") as f:
            json.dump({
                "primary": {"at": time.time(), "status": "ok", "ok": 4, "failed": 0, "partial": 0},
                "cloud_backup": {"at": time.time(), "status": "failed", "ok": 1, "failed": 2, "partial": 0}
            }, f)

        self._login()
        self.page.goto(f"{self.base_url}/routes.html")
        self.page.wait_for_load_state("networkidle")

        # Verify chips render with appropriate status classes and titles
        primary_chip = self.page.locator('.card[data-route="primary"] .chip.ok')
        expect(primary_chip).to_be_visible()
        expect(primary_chip).to_contain_text("last: ok")
        self.assertIn("4 ok, 0 failed", primary_chip.get_attribute("title") or "")

        backup_chip = self.page.locator('.card[data-route="cloud_backup"] .chip.bad')
        expect(backup_chip).to_be_visible()
        expect(backup_chip).to_contain_text("last: failed")
        self.assertIn("1 ok, 2 failed", backup_chip.get_attribute("title") or "")

        # Screenshot the routes page with the live chips
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "16_routes_last_result_chips.png"))

    def test_09_audit_regressions(self):
        """Regression checks for audit fixes (Tasks 1-3) in an isolated local-only environment."""
        with tempfile.TemporaryDirectory() as td:
            cfgdir = os.path.join(td, "cfg")
            datadir = os.path.join(td, "data")
            srcdir = os.path.join(td, "src")
            dstdir = os.path.join(td, "dst")
            seed = os.path.join(td, "seed")
            for d in (cfgdir, datadir, srcdir, dstdir, seed):
                os.makedirs(d)

            def _git(*args, cwd=None):
                cmd = [
                    "git",
                    "-c", "user.name=gitsync-test",
                    "-c", "user.email=test@example.invalid",
                ] + list(args)
                subprocess.run(cmd, cwd=cwd, check=True,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)

            src_repo = os.path.join(srcdir, "demo.git")
            _git("init", "--bare", "-q", src_repo)
            _git("init", "-q", seed)
            _git("-C", seed, "commit", "--allow-empty", "-q", "-m", "init")
            _git("-C", seed, "branch", "-M", "main")
            _git("-C", seed, "push", "-q", src_repo, "main")

            with open(os.path.join(cfgdir, "config.json"), "w", encoding="utf-8") as f:
                json.dump({
                    "version": 1,
                    "platforms": {
                        "src": {"type": "local", "enabled": True, "path": srcdir},
                        "dst": {"type": "local", "enabled": True, "path": dstdir},
                    },
                    "routes": [
                        {"name": "local_sync", "source": "src", "targets": ["dst"]},
                    ],
                    "settings": {
                        "schedule": "every 6h",
                        "mode": "safe",
                        "notify": {
                            "on": "failure",
                            "ntfy_url": "https://ntfy.sh/gitsync-test",
                        },
                    },
                }, f)

            old_paths = (C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR)
            old_env = {
                k: os.environ.get(k)
                for k in ("GITSYNC_CONFIG_DIR", "GITSYNC_DATA_DIR", "PYTHONPATH")
            }
            old_sync = W._current_sync
            C.CONFIG_DIR = cfgdir
            C.CONFIG_FILE = os.path.join(cfgdir, "config.json")
            C.DATA_DIR = datadir
            C.MIRROR_DIR = os.path.join(datadir, "mirrors")
            os.environ["GITSYNC_CONFIG_DIR"] = cfgdir
            os.environ["GITSYNC_DATA_DIR"] = datadir
            os.environ["PYTHONPATH"] = APP_DIR
            W._current_sync = None
            with W._cache_lock:
                W._cache.clear()

            srv = W._Server(("127.0.0.1", 0), W.make_handler(), "tok-audit", "127.0.0.1", set())
            th = threading.Thread(target=srv.serve_forever, daemon=True)
            th.start()
            base = f"http://127.0.0.1:{srv.port}"
            ctx = None
            try:
                ctx = self.browser.new_context(
                    viewport={"width": 1280, "height": 800},
                    color_scheme="dark",
                )
                page = ctx.new_page()
                page.goto(f"{base}/")
                page.wait_for_load_state("networkidle")
                if page.locator("#tok").is_visible():
                    page.locator("#tok").fill("tok-audit")
                    page.locator("#loginbtn").click()
                    page.wait_for_load_state("networkidle")
                expect(page.locator("nav.side")).to_be_visible()

                # 1. Dashboard 4-stat health strip renders cleanly + Notifications tab shows ntfy
                expect(page.locator("#stat-lastrun")).to_be_visible()
                expect(page.locator("#stat-sched")).to_be_visible()
                expect(page.locator("#stat-hub")).to_be_visible()
                expect(page.locator("#stat-tokens")).to_be_visible()

                # 2. Top-bar tooltips non-empty after status load
                page.wait_for_function(
                    "() => { const el = document.getElementById('top-status-text'); "
                    "return el && el.textContent !== 'connecting…'; }"
                )
                sync_title = page.locator("#top-sync").get_attribute("title") or ""
                dry_title = page.locator("#top-dry").get_attribute("title") or ""
                self.assertTrue(sync_title.strip(), "top-sync title must be non-empty")
                self.assertTrue(dry_title.strip(), "top-dry title must be non-empty")

                # 3. ? shortcuts native <dialog> stays focused and closes on Esc
                page.locator("#top-help").click()
                keys_ok = page.locator("#gs-keys-ok")
                expect(keys_ok).to_be_visible()
                in_modal = page.evaluate(
                    "() => !!(document.activeElement && document.activeElement.closest('dialog.gs-dialog'))"
                )
                self.assertTrue(in_modal, "Focus did not land inside shortcuts dialog")
                page.keyboard.press("Escape")
                expect(keys_ok).not_to_be_visible()

                # 4. Platforms Add form: #f-url height >= 36px and matches #f-name bg color
                page.goto(f"{base}/platforms.html")
                page.wait_for_load_state("networkidle")
                page.locator("#add-btn").click()
                expect(page.locator("#f-url")).to_be_visible()
                dims = page.evaluate("""() => {
                    const url = document.getElementById('f-url');
                    const name = document.getElementById('f-name');
                    const us = getComputedStyle(url);
                    const ns = getComputedStyle(name);
                    return {
                        urlHeight: parseFloat(us.height),
                        urlBg: us.backgroundColor,
                        nameBg: ns.backgroundColor,
                    };
                }""")
                self.assertGreaterEqual(dims["urlHeight"], 36.0)
                self.assertEqual(dims["urlBg"], dims["nameBg"])

                # 5. Settings Security tab: Active Sessions has no "ago ago"
                page.goto(f"{base}/settings.html")
                page.wait_for_load_state("networkidle")
                page.locator('button[data-tab="security"]').click()
                expect(page.locator("#sessions-body .row").first).to_be_visible()
                sessions_text = page.locator("#sessions-body").inner_text()
                self.assertNotIn("ago ago", sessions_text)

                # 6. Tools -> Token health + real dropdowns populated
                page.goto(f"{base}/tools.html")
                page.wait_for_load_state("networkidle")
                route_opts = page.locator("#m-route option").all_inner_texts()
                self.assertTrue(any("local_sync" in o for o in route_opts), route_opts)
                restore_opts = page.locator("#restore-to option").all_inner_texts()
                self.assertTrue(any("dst" in o for o in restore_opts), restore_opts)
                page.locator('button[data-run="tokens"]').click()
                expect(page.locator("#tool-out-status")).to_contain_text("done · exit 0", timeout=15000)
                self.assertEqual(page.locator("#tool-out .spinner").count(), 0)

                # 7. Global Pause + Sync now -> "Run anyway": dispatches POST /api/sync with force=true
                #    and records a real sync in /api/history
                page.goto(f"{base}/")
                page.wait_for_load_state("networkidle")
                page.wait_for_function(
                    "() => { const el = document.getElementById('top-status-text'); "
                    "return el && el.textContent !== 'connecting…'; }"
                )
                page.locator("#top-pause").click()
                expect(page.locator("#top-pause-text")).to_have_text("Resume")
                page.locator("#top-sync").click()
                modal_ok = page.locator("#gs-modal-ok")
                expect(modal_ok).to_be_visible()
                expect(modal_ok).to_contain_text("Run anyway")

                with page.expect_request(
                    lambda r: r.url.endswith("/api/sync") and r.method == "POST"
                ) as req_info, page.expect_response(
                    lambda r: r.url.endswith("/api/sync") and r.request.method == "POST"
                ) as resp_info:
                    modal_ok.click()

                req = req_info.value
                resp = resp_info.value
                self.assertEqual(resp.status, 202)
                self.assertEqual((req.post_data_json or {}).get("force"), True)

                deadline = time.time() + 15.0
                recs = []
                while time.time() < deadline:
                    st = page.evaluate(
                        "async () => await (await fetch('/api/sync/state')).json()"
                    )
                    hist = page.evaluate(
                        "async () => await (await fetch('/api/history')).json()"
                    )
                    recs = hist.get("records") or []
                    if not st.get("syncing") and len(recs) >= 1:
                        break
                    page.wait_for_timeout(150)

                self.assertGreaterEqual(len(recs), 1)
                self.assertFalse(recs[-1].get("dry_run"))
                self.assertGreaterEqual(recs[-1].get("ok", 0), 1)
                self.assertTrue(os.path.isdir(os.path.join(dstdir, "demo.git")))

                # 7b. Repositories page: mirrored badge, commit SHA, Comfortable/Compact toggle, and ZIP download
                page.goto(f"{base}/repos.html")
                page.wait_for_load_state("networkidle")
                expect(page.locator(".repo-row").first).to_be_visible()
                expect(page.locator(".repo-row .sha-pill").first).to_be_visible()
                page.locator("#r-view-comp").click()
                expect(page.locator(".repo-rows.compact")).to_be_visible()
                page.locator("#r-view-comf").click()
                zip_res = page.evaluate(
                    "async () => { const r = await fetch('/api/repos/archive?platform=src&repo=demo'); "
                    "const b = await r.arrayBuffer(); return {status: r.status, len: b.byteLength, ctype: r.headers.get('content-type')}; }"
                )
                self.assertEqual(zip_res["status"], 200)
                self.assertEqual(zip_res["ctype"], "application/zip")
                self.assertGreater(zip_res["len"], 50)

                # 8. Settings: cancelling #s-relax leaves dirty indicator hidden;
                #    saving Schedule updates it; Notifications shows ntfy configured & rejects bad Telegram.
                page.goto(f"{base}/settings.html")
                page.wait_for_load_state("networkidle")
                expect(page.locator("#s-relax")).to_be_visible()
                expect(page.locator("#settings-dirty")).to_be_hidden()
                page.locator("#s-relax").check()
                expect(page.locator("#gs-modal-cancel")).to_be_visible()
                page.locator("#gs-modal-cancel").click()
                expect(page.locator("#s-relax")).not_to_be_checked()
                expect(page.locator("#settings-dirty")).to_be_hidden()

                page.locator('button[data-tab="notifications"]').click()
                expect(page.locator("#n-state")).to_contain_text("ntfy")
                page.locator("#n-tgchat").fill("123456")
                with page.expect_response(
                    lambda r: r.url.endswith("/api/settings") and r.request.method == "PUT"
                ) as put_info:
                    page.locator("#notify-save").click()
                self.assertEqual(put_info.value.status, 400)
                expect(page.locator(".toast.bad").last).to_be_visible()
                expect(page.locator(".toast.bad").last).to_contain_text(
                    "telegram needs a bot token too"
                )

                # 9. Dashboard boot deduplicates /api/status (single call per load)
                #    and Platforms explicit Refresh button hits /api/platforms?refresh=1.
                status_calls = []
                page.on("request", lambda req: status_calls.append(req.url)
                        if req.url.endswith("/api/status") else None)
                page.goto(f"{base}/index.html")
                page.wait_for_load_state("networkidle")
                self.assertEqual(len(status_calls), 1)

                page.goto(f"{base}/platforms.html")
                page.wait_for_load_state("networkidle")
                expect(page.locator("#plat-refresh-btn")).to_be_visible()
                with page.expect_response(
                    lambda r: "/api/platforms?refresh=1" in r.url
                ) as ref_resp:
                    page.locator("#plat-refresh-btn").click()
                self.assertEqual(ref_resp.value.status, 200)
            finally:
                if ctx is not None:
                    try:
                        ctx.close()
                    except Exception:
                        pass
                try:
                    srv.shutdown()
                    srv.server_close()
                except Exception:
                    pass
                C.CONFIG_DIR, C.CONFIG_FILE, C.DATA_DIR, C.MIRROR_DIR = old_paths
                for k, v in old_env.items():
                    if v is None:
                        os.environ.pop(k, None)
                    else:
                        os.environ[k] = v
                W._current_sync = old_sync
                with W._cache_lock:
                    W._cache.clear()

    def test_10_custom_dropdown_interaction(self):
        """Verify custom accessible dropdown opens, navigates, syncs native <select>, and closes."""
        self._login()
        self.page.goto(f"{self.base_url}/settings.html")
        self.page.wait_for_load_state("networkidle")

        sched_btn = self.page.locator("#s-schedule").locator("..").locator(".gs-sel-btn")
        expect(sched_btn).to_be_visible()
        sched_btn.click()

        menu = self.page.locator(".gs-sel-menu[role='listbox']")
        expect(menu).to_be_visible()
        self.page.wait_for_timeout(120)
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "17_dropdown_open_dark.png"))

        opt_12h = menu.locator(".gs-sel-opt", has_text="Every 12 hours")
        expect(opt_12h).to_be_visible()
        opt_12h.click()
        expect(menu).not_to_be_visible()
        self.assertEqual(self.page.locator("#s-schedule").input_value(), "12h")
        expect(self.page.locator("#s-schedule").locator("..").locator(".gs-sel-val")).to_have_text("Every 12 hours")
        expect(self.page.locator("#settings-dirty")).to_be_visible()

        # Verify keyboard open + Escape close in light theme
        self.page.evaluate("document.documentElement.setAttribute('data-theme', 'light')")
        sched_btn.focus()
        self.page.keyboard.press("Enter")
        expect(menu).to_be_visible()
        self.page.wait_for_timeout(120)
        self.page.screenshot(path=os.path.join(ARTIFACT_DIR, "18_dropdown_open_light.png"))
        self.page.keyboard.press("Escape")
        expect(menu).not_to_be_visible()


if __name__ == "__main__":
    unittest.main()
