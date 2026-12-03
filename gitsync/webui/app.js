/* gitsync web UI — core: auth gate, API client, SSE, app shell, helpers.
   Vanilla JS, no build step. Each page registers a render function with
   Gitsync.mount(name, fn); this file renders the shell (icon sidebar + top
   bar) and calls it. */
(function () {
  "use strict";

  // ---- inline SVG icons (no emoji, per the design brief) ----
  var I = {
    logo: '<svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 8.2v7.6M8.2 6h4.3a3 3 0 0 1 3 3v0a3 3 0 0 1-3 3H8.2"/></svg>',
    dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
    platforms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
    routes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M6 16.5V11a4 4 0 0 1 4-4h5M18 7.5v9"/></svg>',
    repos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    stars: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z"/></svg>',
    log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    tools: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14.7 6.3a4 4 0 0 0 5 5L21 21H3l7.7-7.7a4 4 0 0 1 4-6.9z"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
    sync: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><polygon points="7 4 20 12 7 20 7 4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true" focusable="false"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6L9 17l-5-5"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/></svg>',
    theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    caretd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>',
    caretr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>'
  };

  var NAV = [
    { id: "dashboard", href: "index.html", label: "Dashboard", icon: "dashboard" },
    { id: "platforms", href: "platforms.html", label: "Platforms", icon: "platforms" },
    { id: "routes", href: "routes.html", label: "Routes", icon: "routes" },
    { id: "repos", href: "repos.html", label: "Repos", icon: "repos" },
    { id: "stars", href: "stars.html", label: "Stars", icon: "stars" },
    { id: "log", href: "log.html", label: "Log", icon: "log" },
    { id: "history", href: "history.html", label: "History", icon: "history" },
    { id: "tools", href: "tools.html", label: "Tools", icon: "tools" },
    { id: "settings", href: "settings.html", label: "Settings", icon: "settings" }
  ];

  var pages = {};
  var syncListeners = [];
  var _activeJob = null;
  var pausedNow = false;      // set by refreshStatus(), gates "run anyway"

  // ---- escaping: all dynamic data goes through here before innerHTML ----
  function esc(s) {
    if (s === null || s === undefined) return "";
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
               "'": "&#39;" }[c];
    });
  }
  function apiError(e) {
    if (typeof e === "string") return e;      // errorBox("...") is a message
    return (e && (e.error || e.message)) || "request failed";
  }

  // ---- api client ----
  function api(method, path, body) {
    var opt = { method: method, credentials: "same-origin",
                headers: { "X-Gitsync-Request": "1" } };
    if (body !== undefined) {
      opt.headers["Content-Type"] = "application/json";
      opt.body = JSON.stringify(body);
    }
    return fetch(path, opt).then(function (res) {
      if (res.status === 401 && path !== "/api/session") {
        showLogin();
        var e = new Error("unauthorized"); e.status = 401; throw e;
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var e = new Error((data && data.error) || res.statusText);
          e.status = res.status; e.data = data;
          // callers check e.error (and e.status === 409); keep both working
          e.error = (data && data.error) || "";
          throw e;
        }
        return data;
      });
    });
  }

  function checkSession() {
    return api("GET", "/api/session").then(function () { return true; })
      .catch(function () { return false; });
  }

  // ---- global sync control (top bar drives it; pages may listen) ----
  function startSync(opts) {
    opts = opts || {};
    var dry = !!opts.dry_run;
    var body = { dry_run: dry };
    if (opts.route) body.route = opts.route;
    if (opts.to) body.to = opts.to;
    if (opts.repos) body.repos = opts.repos;
    if (opts.retry_failed) body.retry_failed = true;
    if (opts.force) body.force = true;
    return api("POST", "/api/sync", body)
      .then(function (r) {
        _activeJob = r.job_id;
        syncListeners.forEach(function (cb) { try { cb(r.job_id, opts); }
                                              catch (e) {} });
        return r;
      })
      .catch(function (e) {
        if (e.status !== 409) toast(apiError(e), "bad");
        throw e;
      });
  }
  function onSync(cb) {
    syncListeners.push(cb);
    if (_activeJob) { try { cb(_activeJob, {}); } catch (e) {} }
  }

  // ---- toast (aria-live; never empty) ----
  function toast(msg, kind) {
    if (msg === null || msg === undefined || msg === "") {
      msg = kind === "bad" ? "Something went wrong" : "Done";
    }
    var host = document.getElementById("toast");
    if (!host) {
      host = document.createElement("div");
      host.id = "toast";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      host.setAttribute("aria-atomic", "true");
      document.body.appendChild(host);
    }
    var el = document.createElement("div");
    el.className = "toast " + (kind || "");
    var ic = kind === "bad" ? I.alert : kind === "warn" ? I.info : I.check;
    el.innerHTML = ic + "<span>" + esc(msg) + "</span>";
    host.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0"; el.style.transition = "opacity .3s";
      setTimeout(function () { el.remove(); }, 300);
    }, kind === "bad" ? 6000 : 4000);
  }

  // ---- disable a button while its action runs (no double-submit) ----
  function busy(btn, fn) {
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
    var done = function () {
      if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); }
    };
    return Promise.resolve(fn()).then(function (r) { done(); return r; },
      function (e) { done(); throw e; });
  }

  // ---- accessible confirmation modal (replaces native window.confirm) ----
  function modalConfirm(opts) {
    opts = (typeof opts === "string") ? { message: opts } : (opts || {});
    return new Promise(function (resolve) {
      var title = opts.title || "Confirm";
      var message = opts.message || "Are you sure?";
      var confirmLabel = opts.confirmText || "Confirm";
      var hasCancel = opts.cancelText !== null;
      var cancelLabel = hasCancel ? (opts.cancelText || "Cancel") : "";
      var danger = (opts.danger !== undefined) ? !!opts.danger
        : /remove|delete|disable|rewrite|prune/i.test(message + " " + title);
      // prompt: the user must retype this exact text (used before anything
      // that deletes); resolves with the typed string, or false
      var prompt = opts.prompt || "";

      var prevFocus = document.activeElement;
      var backdrop = document.createElement("div");
      backdrop.className = "modal-backdrop";
      backdrop.setAttribute("role", "presentation");

      var modal = document.createElement("div");
      modal.className = "modal";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-labelledby", "gs-modal-title");
      modal.setAttribute("aria-describedby", "gs-modal-desc");

      modal.innerHTML =
        '<div class="modal-head">' +
          '<h2 class="modal-title" id="gs-modal-title">' + esc(title) + "</h2>" +
        "</div>" +
        '<div class="modal-body" id="gs-modal-desc">' + esc(message) + "</div>" +
        (prompt
          ? '<div class="modal-body u-pt0">' +
            field("Type " + prompt,
                  '<input type="text" id="gs-modal-prompt" autocomplete="off" ' +
                  'spellcheck="false" placeholder="' + esc(prompt) + '">') +
            '<p class="muted u-hint u-hint-flush" id="gs-modal-prompt-err"' +
            ' role="alert"></p></div>'
          : "") +
        '<div class="modal-foot">' +
          (hasCancel ? '<button class="btn" id="gs-modal-cancel" type="button">' + esc(cancelLabel) + "</button>" : "") +
          '<button class="btn ' + (danger ? "danger" : "primary") + '" id="gs-modal-ok" type="button">' + esc(confirmLabel) + "</button>" +
        "</div>";

      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);

      var okBtn = modal.querySelector("#gs-modal-ok");
      var cancelBtn = modal.querySelector("#gs-modal-cancel");
      var promptEl = modal.querySelector("#gs-modal-prompt");

      function cleanup(result) {
        document.removeEventListener("keydown", onKey);
        backdrop.remove();
        if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
        resolve(result);
      }

      function onKey(e) {
        if (e.key === "Escape") {
          e.preventDefault();
          cleanup(false);
        } else if (e.key === "Tab") {
          var focusable = [];
          if (promptEl) focusable.push(promptEl);
          if (cancelBtn) focusable.push(cancelBtn);
          focusable.push(okBtn);
          var idx = focusable.indexOf(document.activeElement);
          if (e.shiftKey) {
            if (idx <= 0) { focusable[focusable.length - 1].focus(); e.preventDefault(); }
          } else {
            if (idx === -1 || idx >= focusable.length - 1) { focusable[0].focus(); e.preventDefault(); }
          }
        } else if (e.key === "Enter" && promptEl && document.activeElement === promptEl) {
          e.preventDefault();
          okBtn.click();
        }
      }

      if (cancelBtn) cancelBtn.addEventListener("click", function () { cleanup(false); });
      okBtn.addEventListener("click", function () {
        if (!promptEl) { cleanup(true); return; }
        var typed = (promptEl.value || "").trim();
        if (typed !== prompt) {
          var err = modal.querySelector("#gs-modal-prompt-err");
          if (err) err.textContent = "that does not match — nothing was deleted";
          promptEl.focus();
          return;
        }
        cleanup(typed);
      });
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) cleanup(false);
      });
      document.addEventListener("keydown", onKey);
      (promptEl || (danger && cancelBtn ? cancelBtn : okBtn)).focus();
    });
  }

  // ---- formatting ----
  // ---- theme -------------------------------------------------------
  // theme.js applies the saved palette before first paint; this is the
  // in-app control. Purely client-side: it is a per-browser preference, so
  // it never goes through /api/settings (writing it there would make one
  // operator's choice the default for every browser).
  var THEME_LABEL = { auto: "Auto", light: "Light", dark: "Dark" };

  function themeMode() {
    return (window.gitsyncTheme && window.gitsyncTheme.get()) || "auto";
  }

  function setTheme(mode) {
    if (window.gitsyncTheme) window.gitsyncTheme.apply(mode, true);
    var btn = document.getElementById("top-theme");
    if (btn) {
      btn.setAttribute("title", "Theme: " + THEME_LABEL[themeMode()] +
        " (click to change)");
    }
    var lbl = document.getElementById("top-theme-text");
    if (lbl) lbl.textContent = THEME_LABEL[themeMode()];
    var sel = document.getElementById("s-apptheme");
    if (sel) sel.value = themeMode();
    return themeMode();
  }

  function cycleTheme() {
    var next = window.gitsyncTheme
      ? window.gitsyncTheme.next(themeMode()) : "auto";
    setTheme(next);
    var eff = (window.GITSYNC_THEME || {}).effective || next;
    toast("Theme: " + THEME_LABEL[next] +
      (next === "auto" ? " (follows your system, now " + eff + ")" : ""), "ok");
    return next;
  }

  // ---- keyboard shortcuts ------------------------------------------
  // The TUI has key bindings; the browser had none, so every action meant a
  // mouse trip to the top bar. These are the same three verbs (sync, dry run,
  // pause) plus the help sheet.
  var SHORTCUTS = [
    ["?", "show this list"],
    ["/", "jump to the filter box on this page"],
    ["s", "sync now"],
    ["d", "dry run (preview, changes nothing)"],
    ["p", "pause / resume background sync"],
    ["Esc", "close a dialog"],
    ["t", "cycle the theme (Auto → Light → Dark)"]
  ];

  function isTyping(e) {
    var t = e.target;
    if (!t) return false;
    var tag = (t.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
      t.isContentEditable === true;
  }

  function shortcutsHelp() {
    var prevFocus = document.activeElement;
    var backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.setAttribute("role", "presentation");
    var rows = SHORTCUTS.map(function (r) {
      return "<div><span><kbd>" + esc(r[0]) + "</kbd></span><span>" +
        esc(r[1]) + "</span></div>";
    }).join("");
    backdrop.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true" ' +
        'aria-labelledby="gs-keys-title">' +
        '<div class="modal-head"><h2 class="modal-title" id="gs-keys-title">' +
          "Keyboard shortcuts</h2></div>" +
        '<div class="modal-body"><div class="shortcuts">' + rows +
        "</div><p class=\"muted u-shotnote\">" +
          "Shortcuts are ignored while you are typing in a field.</p></div>" +
        '<div class="modal-foot"><button class="btn primary" id="gs-keys-ok" ' +
          'type="button">Got it</button></div>' +
      "</div>";
    document.body.appendChild(backdrop);
    var okBtn = document.getElementById("gs-keys-ok");
    var esc_ = function (e) {
      if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); close(); }
      else if (e.key === "Tab") { e.preventDefault(); if (okBtn) okBtn.focus(); }
    };
    function close() {
      document.removeEventListener("keydown", esc_, true);
      backdrop.remove();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    }
    document.addEventListener("keydown", esc_, true);
    if (okBtn) {
      okBtn.addEventListener("click", close);
      okBtn.focus();
    }
    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) close();
    });
  }

  function wireShortcuts() {
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e) || document.querySelector(".modal-backdrop")) return;
      var k = e.key;
      if (k === "?") {
        e.preventDefault();
        shortcutsHelp();
      } else if (k === "/") {
        var box = document.getElementById("r-q") || document.getElementById("l-q");
        if (box) { e.preventDefault(); box.focus(); }
      } else if (k === "s") {
        var b = document.getElementById("top-sync");
        if (b && b.offsetParent !== null) { e.preventDefault(); b.click(); }
      } else if (k === "d") {
        var d = document.getElementById("top-dry");
        if (d && d.offsetParent !== null) { e.preventDefault(); d.click(); }
      } else if (k === "p") {
        var p2 = document.getElementById("top-pause");
        if (p2 && p2.offsetParent !== null) { e.preventDefault(); p2.click(); }
      } else if (k === "t") {
        var t = document.getElementById("top-theme");
        if (t) { e.preventDefault(); t.click(); }
      }
    });
  }

  function bytes(n) {
    if (n === null || n === undefined) return "—";
    var u = ["B", "K", "M", "G", "T", "P"], i = 0; n = Number(n);
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(1)) + u[i];
  }
  function ago(sec) {
    if (sec === null || sec === undefined) return "—";
    sec = Math.max(0, Math.floor(sec));
    if (typeof Intl !== "undefined" && Intl.RelativeTimeFormat) {
      try {
        var rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
        if (sec < 60) return rtf.format(-sec, "second");
        var m = Math.floor(sec / 60); if (m < 60) return rtf.format(-m, "minute");
        var h = Math.floor(m / 60); if (h < 24) return rtf.format(-h, "hour");
        return rtf.format(-Math.floor(h / 24), "day");
      } catch (e) {}
    }
    if (sec < 60) return sec + "s ago";
    var min = Math.floor(sec / 60); if (min < 60) return min + "m ago";
    var hr = Math.floor(min / 60); if (hr < 24) return hr + "h ago";
    return Math.floor(hr / 24) + "d ago";
  }
  function formatDate(isoStr) {
    if (!isoStr) return "—";
    try {
      var d = new Date(isoStr);
      if (!isNaN(d.getTime()) && typeof Intl !== "undefined" && Intl.DateTimeFormat) {
        return new Intl.DateTimeFormat(undefined, {
          dateStyle: "short",
          timeStyle: "medium"
        }).format(d);
      }
    } catch (e) {}
    return String(isoStr);
  }
  function pct(done, total) {
    return total ? Math.min(100, Math.round(100 * done / total)) : 0;
  }
  function spark(vals) {                       // one shared sparkline
    if (!vals || !vals.length) return "";
    var blocks = " ▁▂▃▄▅▆▇";
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var span = (hi - lo) || 1;
    return vals.map(function (v) {
      return blocks[Math.min(7, Math.floor((v - lo) / span * 7) || 0)];
    }).join("");
  }
  function tokenStateBadge(state) {
    var map = { set: ["ok", "token"], oauth: ["ok", "oauth"], missing: ["warn", "no token"],
                gh: ["ok", "gh CLI"], glab: ["ok", "glab CLI"],
                local: ["muted", "local"] };
    var m = map[state] || ["muted", state];
    return '<span class="badge ' + m[0] + '">' + esc(m[1]) + "</span>";
  }
  function stateClass(line) {
    if (/^\[.*?\]\s+===/.test(line)) return "l-head";
    if (/(?:^|[\s(\[])(FAIL|failed|error|DEAD|CRIT)(?=[\s,:;)\]]|$)/i.test(line)) return "l-bad";
    if (/(?:^|[\s(\[])(WARN|partial|PART|skip|skipped)(?=[\s,:;)\]]|$)/i.test(line)) return "l-warn";
    if (/ OK |===|\bdone\b|\bok\b/i.test(line)) return "l-ok";
    return "";
  }

  // ---- SSE ----
  function sse(path, onEvent) {
    var es = new EventSource(path, { withCredentials: true });
    var fails = 0;
    es.onmessage = function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      fails = 0;
      onEvent(d, es);
      // a finished run is terminal: close, or EventSource reconnects and
      // re-streams the same done job forever
      if (d && d.done) { try { es.close(); } catch (e) {} }
    };
    es.onerror = function () {
      // the job is gone (server restarted) or the socket dropped: stop
      // hammering the server and tell the caller once
      if (++fails >= 3 || es.readyState === EventSource.CLOSED) {
        try { es.close(); } catch (e) {}
        if (onEvent._onlost) onEvent._onlost();
      }
    };
    return es;
  }
  // watch one streamed job; hooks: onLine(line,cls) onProgress(prog)
  // onDone(evt) onLost()
  function watchJob(path, hooks) {
    hooks = hooks || {};
    var wrapped = function (d, es) {
      if (d.line && hooks.onLine) hooks.onLine(d.line, stateClass(d.line));
      if (d.progress && hooks.onProgress) hooks.onProgress(d.progress);
      if (d.done && hooks.onDone) hooks.onDone(d);
    };
    wrapped._onlost = hooks.onLost;
    return sse(path, wrapped);
  }

  // ---- DOM helpers ----
  function el(html) {
    var t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }
  function bar(title, subtitle, actionsHtml, subId, rawSub) {
    var sub = "";
    if (subtitle) {
      sub = '<div class="muted sub"' + (subId ? ' id="' + subId + '"' : "") +
        ">" + (rawSub ? subtitle : esc(subtitle)) + "</div>";
    }
    return '<div class="bar"><div><h1>' + esc(title) + "</h1>" + sub +
      '</div><div class="actions">' + (actionsHtml || "") + "</div></div>";
  }
  // field(): auto-emits <label for> from the first id="..." in `inner`, so
  // every existing call site gets an accessible name for free
  function field(label, inner, hint) {
    var m = /id="([^"]+)"/.exec(inner);
    var forAttr = m ? ' for="' + m[1] + '"' : "";
    return '<div class="field"><label' + forAttr + ">" + esc(label) +
      "</label>" + inner +
      (hint ? '<div class="hint">' + esc(hint) + "</div>" : "") + "</div>";
  }
  // select(): one escaped builder for every dropdown
  function select(id, value, options) {
    var opts = options.map(function (o) {
      var v = (o && typeof o === "object") ? o.v : o;
      var l = (o && typeof o === "object") ? o.l : o;
      return '<option value="' + esc(v) + '"' +
        (String(value) === String(v) ? " selected" : "") + ">" + esc(l) +
        "</option>";
    }).join("");
    return '<select id="' + esc(id) + '" name="' + esc(id) + '">' + opts + "</select>";
  }
  function loading(msg) {
    return '<div class="skel-card" role="status" aria-busy="true">' +
      '<div class="skel title"></div><div class="skel skel-row w80"></div>' +
      '<div class="skel skel-row w60"></div><div class="skel skel-row w40"></div>' +
      (msg ? '<div class="muted u-mt8 u-fs125">' +
        esc(msg) + "</div>" : "") + "</div>";
  }
  // action: raw HTML for the one button that gets the user out of the empty
  // state (a dead end with no way forward is the worst kind of page)
  function emptyState(title, msg, icon, action) {
    return '<div class="empty-state">' + (I[icon || "box"] || I.box) +
      '<div class="t">' + esc(title) + "</div>" +
      (msg ? "<div>" + esc(msg) + "</div>" : "") +
      (action ? '<div class="mt">' + action + "</div>" : "") + "</div>";
  }
  function errorBox(err) {
    return '<div class="state error">' + esc(apiError(err)) + "</div>";
  }

  // ---- collapsible card ("minimise") — state remembered per card id ----
  function collapsible(card, key) {
    if (!card) return;
    var label = card.querySelector(".label");
    if (!label) return;
    var btn = el('<button class="min" type="button" aria-expanded="true"></button>');
    label.appendChild(btn);
    var store = "gs:col:" + key;
    var open = true;
    try { open = localStorage.getItem(store) !== "0"; } catch (e) {}
    function apply() {
      card.classList.toggle("collapsed", !open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.innerHTML = open ? I.caretd : I.caretr;
      btn.title = open ? "Minimise panel" : "Expand panel";
      btn.setAttribute("aria-label", btn.title);
    }
    btn.addEventListener("click", function () {
      open = !open;
      try { localStorage.setItem(store, open ? "1" : "0"); } catch (e) {}
      apply();
    });
    apply();
  }

  // ---- login gate ----
  function showLogin() {
    if (document.body.dataset.login) return;
    document.body.dataset.login = "1";
    var app = document.getElementById("app");
    app.innerHTML =
      '<div class="login-wrap"><div class="login">' +
      '<div class="logo">' + I.logo + "gitsync</div>" +
      '<p class="lead">Sign in to your sync dashboard.</p>' +
      '<form id="login-form" novalidate>' + loading() + "</form>" +
      "</div></div>";
    fetch("/api/auth").then(function (r) { return r.json(); })
      .then(renderLoginForm)
      .catch(function () { renderLoginForm({ password_set: false }); });
  }

  function renderLoginForm(info) {
    var host = document.getElementById("login-form");
    if (!host) return;
    var html = "";
    if (info.password_set) {
      html = field("Username", '<input type="text" id="lu" name="username" ' +
        'autocomplete="username" spellcheck="false" placeholder="' +
        esc((info.username || "admin") + "…") + '">') +
        field("Password", '<input type="password" id="lp" name="password" ' +
        'autocomplete="current-password" spellcheck="false" placeholder="password…">') +
        '<button class="btn primary u-w100" id="loginbtn" type="submit">' +
        "Sign in</button>" +
        '<p class="muted mt u-fs125 u-center">' +
        '<button class="btn ghost sm" id="use-token" type="button">Use access token instead</button></p>';
    } else {
      html = field("Access token", '<input type="password" id="tok" name="token" ' +
        'autocomplete="current-password" spellcheck="false" placeholder="paste the token…">') +
        '<button class="btn primary u-w100" id="loginbtn" type="submit">' +
        "Sign in</button>" +
        '<p class="muted mt u-fs125 u-center">' +
        "Tip: after signing in, set a username &amp; password in Settings.</p>";
    }
    html += '<p class="muted mt u-hint u-center" id="loginerr" ' +
      'role="alert"></p>';
    host.innerHTML = html;

    function submit() {
      var body, lu = document.getElementById("lu");
      if (info.password_set && lu) {
        body = { username: lu.value.trim(),
                 password: document.getElementById("lp").value };
      } else {
        var t = document.getElementById("tok");
        body = { token: t ? t.value.trim() : "" };
      }
      api("POST", "/api/session", body)
        .then(function () { location.reload(); })
        .catch(function (e) {
          document.getElementById("loginerr").textContent =
            (e && e.status === 429) ? "Too many attempts — wait a minute."
            : "Sign-in failed — check your credentials.";
        });
    }
    host.onsubmit = function (e) { e.preventDefault(); submit(); };
    var ut = document.getElementById("use-token");
    if (ut) ut.addEventListener("click", function (e) {
      e.preventDefault(); renderLoginForm({ password_set: false });
    });
    var isTouch = ("ontouchstart" in window) || (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    var first = host.querySelector("input");
    if (!isTouch && first) first.focus();
  }

  // ---- shell (icon sidebar + top bar) ----
  function renderShell(page) {
    document.body.dataset.login = "";
    var navHtml = NAV.map(function (n) {
      return '<a class="nav' + (n.id === page ? " on" : "") + '" href="' +
        n.href + '"' + (n.id === page ? ' aria-current="page"' : "") + ">" +
        I[n.icon] + "<span>" + esc(n.label) + "</span></a>";
    }).join("") +
    '<button class="nav mobile-logout u-linkbtn" id="side-logout" type="button" title="Sign out" aria-label="Sign out">' +
      I.logout + "<span>Sign out</span></button>";
    var app = document.getElementById("app");
    app.innerHTML =
      '<a class="skip" href="#main">Skip to content</a>' +
      '<div class="shell">' +
      '<nav class="side" aria-label="Sections">' +
        '<div class="logo">' + I.logo + "<span>gitsync</span></div>" + navHtml +
        '<div class="foot">' +
          '<div class="meta" id="side-version">gitsync</div>' +
          '<button class="nav u-linkbtn u-linkbtn-block" id="logout" type="button">' +
            I.logout + "<span>Sign out</span></button>" +
        "</div>" +
      "</nav>" +
      '<div class="content">' +
        '<header class="top">' +
          '<div class="brand">' + I.logo + "<span>gitsync</span></div>" +
          '<span class="status" id="top-status"><span class="pip"></span>' +
            '<span id="top-status-text" role="status">connecting…</span></span>' +
          '<div class="spacer"></div>' +
          '<button class="btn ghost hide" id="top-stop" title="Stop the running sync" ' +
            'aria-label="Stop the running sync">' + I.stop +
            "<span>Stop</span></button>" +
          '<button class="btn ghost" id="top-pause" title="Pause / resume background sync" aria-label="Pause / resume background sync">' +
            '<span id="top-pause-icon" aria-hidden="true">' + I.pause + "</span>" +
            '<span id="top-pause-text">Pause</span></button>' +
          '<button class="btn ghost" id="top-dry" title="Dry run" aria-label="Dry run">' + I.eye +
            "<span>Dry run</span></button>" +
          '<button class="btn primary" id="top-sync" title="Sync now" aria-label="Sync now">' + I.sync +
            "<span>Sync now</span></button>" +
          '<button class="btn icon" id="top-help" title="Keyboard shortcuts (?)" ' +
            'aria-label="Keyboard shortcuts">?</button>' +
          '<button class="btn icon" id="top-theme" title="Theme: Auto (click to change)" ' +
            'aria-label="Change colour theme">' + I.theme + '</button>' +
          '<button class="btn icon" id="top-logout" title="Sign out" ' +
            'aria-label="Sign out">' + I.logout + "</button>" +
          '<div class="topbar-progress" id="top-progress" role="progressbar" aria-label="Sync progress" ' +
            'aria-valuenow="0" aria-valuemin="0" aria-valuemax="100"></div>' +
        "</header>" +
        '<main class="main" id="main" tabindex="-1"></main>' +
      "</div></div>";

    document.getElementById("logout").addEventListener("click", doLogout);
    var sideLogout = document.getElementById("side-logout");
    if (sideLogout) sideLogout.addEventListener("click", doLogout);
    document.getElementById("top-logout").addEventListener("click", doLogout);
    var themeBtn = document.getElementById("top-theme");
    if (themeBtn) {
      themeBtn.addEventListener("click", cycleTheme);
    }
    setTheme(themeMode());       // reflect the saved choice in the tooltip
    wireTopbar();
    var help = document.getElementById("top-help");
    if (help) help.addEventListener("click", shortcutsHelp);
    wireShortcuts();
    return document.getElementById("main");
  }

  function doLogout(e) {
    if (e) e.preventDefault();
    api("GET", "/api/logout")
      .then(function () { location.href = "index.html"; })
      .catch(function (err) { toast(apiError(err), "bad"); });
  }

  function setStatus(text, cls) {
    var s = document.getElementById("top-status");
    var t = document.getElementById("top-status-text");
    if (!s || !t) return;
    t.textContent = text;
    // the pill ellipsises on a narrow window (style.css caps it below
    // 1100px), so the full sentence stays reachable as a tooltip
    s.title = text;
    s.className = "status" + (cls ? " " + cls : "");
  }

  function wireTopbar() {
    var dry = document.getElementById("top-dry");
    var sync = document.getElementById("top-sync");
    var stop = document.getElementById("top-stop");
    var pauseBtn = document.getElementById("top-pause");
    var bar = document.getElementById("top-progress");
    function run(d, btn) {
      var go = function (force) {
        return busy(btn, function () {
          return startSync({ dry_run: d, force: force });
        }).catch(function (e) {
          if (e.status === 409) toast(e.error || "a sync is already running", "warn");
        });
      };
      // global pause is a real gate: without --force the engine refuses, so
      // the browser could not run a sync at all until it was unpaused
      if (pausedNow) {
        return modalConfirm({
          title: "Sync is paused",
          message: "Background sync is paused globally. Run this sync anyway?",
          confirmText: "Run anyway",
          danger: false
        }).then(function (ok) { if (ok) return go(true); });
      }
      return go(false);
    }
    if (dry) dry.addEventListener("click", function () { run(true, dry); });
    if (sync) sync.addEventListener("click", function () { run(false, sync); });
    if (stop) {
      stop.addEventListener("click", function () {
        busy(stop, function () {
          return api("POST", "/api/sync/cancel", {}).then(function () {
            toast("stopping the sync…", "warn");
          }).catch(function (e) { toast(apiError(e), "bad"); });
        });
      });
    }
    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        busy(pauseBtn, function () {
          return api("POST", "/api/pause", {}).then(function (res) {
            toast(res.paused ? "Sync paused globally" : "Sync resumed", "ok");
            refreshStatus();
          }).catch(function (e) { toast(apiError(e), "bad"); });
        });
      });
    }

    onSync(function (jobId) {
      setStatus("syncing…", "live");
      if (stop) stop.classList.remove("hide");  // show it the moment it starts
      if (bar) { bar.style.width = "4%"; bar.setAttribute("aria-valuenow", "4"); }
      watchJob("/api/sync/stream?job_id=" + encodeURIComponent(jobId), {
        onProgress: function (p) {
          if (p.total) {
            setStatus("[" + p.done + "/" + p.total + "] " + (p.repo || ""), "live");
            var pc = pct(p.done, p.total);
            if (bar) { bar.style.width = pc + "%"; bar.setAttribute("aria-valuenow", String(pc)); }
          }
        },
        onDone: function (d) {
          if (bar) { bar.style.width = "100%"; bar.setAttribute("aria-valuenow", "100"); }
          if (stop) stop.classList.add("hide");
          setTimeout(function () {
            if (bar) { bar.style.width = "0%"; bar.setAttribute("aria-valuenow", "0"); }
          }, 800);
          setStatus(d.exit === 0 ? "sync complete" :
                    "sync finished (exit " + d.exit + ")", d.exit === 0 ? "ok" : "");
          toast(d.exit === 0 ? "Sync finished" :
                "Sync finished (exit " + d.exit + ")", d.exit === 0 ? "ok" : "bad");
          _activeJob = null;
          refreshStatus();
        }
      });
    });

    refreshStatus();
    api("GET", "/api/sync/state").then(function (s) {
      if (s.syncing && s.job_id) {
        _activeJob = s.job_id;
        syncListeners.forEach(function (cb) { try { cb(s.job_id, {}); } catch (e) {} });
      }
    }).catch(function () {});
    // a run started elsewhere (the timer, another browser) must still show
    // the Stop button, so the status is polled — /api/status is cached and
    // cheap, and this is the only always-on request the shell makes
    setInterval(function () {
      if (document.visibilityState === "visible") refreshStatus();
    }, 15000);
  }

  var _statusPromise = null;

  function refreshStatus() {
    var p = api("GET", "/api/status").then(function (s) {
      var v = document.getElementById("side-version");
      if (v) v.textContent = "gitsync " + s.version;
      pausedNow = !!s.paused;
      var stop = document.getElementById("top-stop");
      if (stop) stop.classList.toggle("hide", !s.syncing);
      var pBtn = document.getElementById("top-pause");
      var pTxt = document.getElementById("top-pause-text");
      var pIcon = document.getElementById("top-pause-icon");
      if (pTxt) pTxt.textContent = s.paused ? "Resume" : "Pause";
      if (pIcon) pIcon.innerHTML = s.paused ? I.play : I.pause;
      if (pBtn) {
        if (s.paused) pBtn.classList.add("warn");
        else pBtn.classList.remove("warn");
      }
      var dryBtn = document.getElementById("top-dry");
      var syncBtn = document.getElementById("top-sync");
      if (s.has_runnable_routes === false) {
        if (dryBtn) { dryBtn.disabled = true; dryBtn.title = "No runnable routes configured"; }
        if (syncBtn) { syncBtn.disabled = true; syncBtn.title = "No runnable routes configured"; }
      } else {
        if (dryBtn) { dryBtn.disabled = false; dryBtn.title = "Dry run"; }
        if (syncBtn) { syncBtn.disabled = false; syncBtn.title = "Sync now"; }
      }
      if (s.paused) { setStatus("PAUSED · all syncs suspended", "warn"); return s; }
      if (s.syncing) { setStatus("syncing…", "live"); return s; }
      if (s.has_runnable_routes === false) {
        setStatus("idle · no runnable routes");
        return s;
      }
      var next = s.next_run ? " · next " + s.next_run : "";
      if (s.stale && s.stale.stale) {
        // a configuration that will never sync should not look idle
        setStatus("idle · sync overdue" + next, "warn");
        return s;
      }
      setStatus("idle · " + s.schedule + next);
      return s;
    }).catch(function (err) { setStatus("offline"); throw err; });
    _statusPromise = p;
    p.then(function () { if (_statusPromise === p) _statusPromise = null; },
           function () { if (_statusPromise === p) _statusPromise = null; });
    return p;
  }

  function getStatus() {
    return _statusPromise || refreshStatus();
  }

  window.Gitsync = {
    I: I, esc: esc, apiError: apiError, api: api, checkSession: checkSession,
    toast: toast, busy: busy, modalConfirm: modalConfirm, bytes: bytes,
    ago: ago, formatDate: formatDate, pct: pct, spark: spark,
    tokenStateBadge: tokenStateBadge, stateClass: stateClass, sse: sse,
    watchJob: watchJob, showLogin: showLogin, renderShell: renderShell,
    el: el, bar: bar, field: field, select: select, loading: loading,
    emptyState: emptyState, errorBox: errorBox, startSync: startSync,
    onSync: onSync, refreshStatus: refreshStatus, getStatus: getStatus, collapsible: collapsible,
    theme: themeMode, setTheme: setTheme, cycleTheme: cycleTheme,
    themeLabel: function (m) { return THEME_LABEL[m] || m; },
    shortcutsHelp: shortcutsHelp,
    mount: function (name, fn) { pages[name] = fn; }
  };

  // ---- boot ----
  document.addEventListener("DOMContentLoaded", function () {
    var page = document.body.dataset.page || "dashboard";
    checkSession().then(function (authed) {
      if (!authed) { showLogin(); return; }
      var main = renderShell(page);
      var fn = pages[page];
      if (fn) { fn(main); } else { main.innerHTML = errorBox("no such page"); }
    });
  });
})();
