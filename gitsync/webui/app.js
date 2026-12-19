/* gitsync web UI — core: auth gate, API client, SSE, 5-workspace shell, helpers.
   Vanilla JS, zero dependencies, CSP strict (no inline scripts or styles). */
(function () {
  "use strict";

  // ---- unified outline SVG icon set (18px, stroke 1.6) ----
  var I = {
    logo: '<svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 8.2v7.6M8.2 6h4.3a3 3 0 0 1 3 3v0a3 3 0 0 1-3 3H8.2"/></svg>',
    dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    repos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    routes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 15.5V10a4 4 0 0 1 4-4h5.5M18 8.5v7"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
    platforms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
    stars: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z"/></svg>',
    log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    tools: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14.7 6.3a4 4 0 0 0 5 5L21 21H3l7.7-7.7a4 4 0 0 1 4-6.9z"/></svg>',
    sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.6-2.4 2.1-2.4 3.4M12 17h.01"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6L9 17l-5-5"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/></svg>',
    theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    caretd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>',
    caretr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z"/></svg>',
    branch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M8.5 18H13a5 5 0 0 0 5-5v-2.5"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.2"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
  };

  // Consolidated 5-workspace sidebar; deep-linked pages map to their workspace.
  var NAV = [
    { id: "dashboard", href: "index.html", label: "Overview", icon: "dashboard" },
    { id: "repos", href: "repos.html", label: "Repositories", icon: "repos" },
    { id: "routes", href: "routes.html", label: "Sync & Routes", icon: "routes" },
    { id: "history", href: "history.html", label: "Activity", icon: "activity" },
    { id: "settings", href: "settings.html", label: "Settings", icon: "settings" }
  ];
  var NAV_GROUP = {
    dashboard: "dashboard",
    repos: "repos",
    routes: "routes",
    platforms: "routes",
    stars: "routes",
    history: "history",
    log: "history",
    settings: "settings",
    tools: "settings"
  };

  var pages = {};
  var syncListeners = [];
  var _activeJob = null;
  var _statusTimer = null;
  var pausedNow = false;

  function esc(s) {
    if (s === null || s === undefined) return "";
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function apiError(e) {
    if (typeof e === "string") return e;
    return (e && (e.error || e.message)) || "request failed";
  }

  function cleanError(err) {
    if (!err) return "unknown error";
    var s = String(err);
    if (/errno -2|name or service not known|getaddrinfo/i.test(s)) {
      return "Cannot reach host — check network or DNS";
    }
    if (/timed? out/i.test(s)) return "Connection timed out";
    if (/401|403|bad credentials|rejected|forbidden/i.test(s)) {
      return "Authentication or access error — inspect token/permissions";
    }
    if (s.indexOf("API failed:") === 0) s = s.slice(11).trim();
    return s.length > 90 ? s.slice(0, 88) + "…" : s;
  }

  // ---- api client ----
  function api(method, path, body) {
    var opt = {
      method: method,
      credentials: "same-origin",
      headers: { "X-Gitsync-Request": "1" }
    };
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
          var err = new Error((data && data.error) || res.statusText);
          err.status = res.status; err.data = data;
          err.error = (data && data.error) || "";
          throw err;
        }
        return data;
      });
    });
  }

  function checkSession() {
    return api("GET", "/api/session").then(function () { return true; })
      .catch(function () { return false; });
  }

  function startSync(opts) {
    opts = opts || {};
    var body = { dry_run: !!opts.dry_run };
    if (opts.route) body.route = opts.route;
    if (opts.to) body.to = opts.to;
    if (opts.repos) body.repos = opts.repos;
    if (opts.retry_failed) body.retry_failed = true;
    if (opts.force) body.force = true;
    return api("POST", "/api/sync", body)
      .then(function (r) {
        _activeJob = r.job_id;
        syncListeners.forEach(function (cb) { try { cb(r.job_id, opts); } catch (e) {} });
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

  // ---- toast ----
  function toast(msg, kind) {
    if (msg === null || msg === undefined || msg === "") {
      msg = kind === "bad" ? "Request failed — check Activity log for details" : "Done";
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
    var elNode = document.createElement("div");
    elNode.className = "toast " + (kind || "");
    elNode.title = "Click to dismiss";
    var ic = kind === "bad" ? I.alert : kind === "warn" ? I.info : I.check;
    elNode.innerHTML = ic + "<span>" + esc(msg) + "</span>";
    elNode.addEventListener("click", function () { elNode.remove(); });
    host.appendChild(elNode);
    setTimeout(function () {
      elNode.style.opacity = "0"; elNode.style.transition = "opacity .25s";
      setTimeout(function () { elNode.remove(); }, 260);
    }, kind === "bad" ? 6000 : 4000);
  }

  function busy(btn, fn) {
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
    var done = function () {
      if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); }
    };
    return Promise.resolve(fn()).then(function (r) { done(); return r; },
      function (e) { done(); throw e; });
  }

  // ---- native <dialog> modal (Modern Web Guidance compliant) ----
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
      var prompt = opts.prompt || "";

      var dlg = document.createElement("dialog");
      dlg.className = "gs-dialog" + (opts.wide ? " wide" : "");
      dlg.setAttribute("aria-labelledby", "gs-modal-title");
      dlg.setAttribute("aria-describedby", "gs-modal-desc");
      if (!prompt) dlg.setAttribute("closedby", "any");

      dlg.innerHTML =
        '<div class="modal-head">' +
          '<h2 class="modal-title" id="gs-modal-title">' + esc(title) + "</h2>" +
          '<button class="btn sm icon ghost" id="gs-modal-x" type="button" aria-label="Close">' + I.x + "</button>" +
        "</div>" +
        '<div class="modal-body" id="gs-modal-desc">' + esc(message) + "</div>" +
        (prompt
          ? '<div class="modal-body u-pt0">' +
            field("Type " + prompt,
                  '<input type="text" id="gs-modal-prompt" autocomplete="off" ' +
                  'spellcheck="false" placeholder="' + esc(prompt) + '">') +
            '<p class="muted u-hint u-hint-flush" id="gs-modal-prompt-err" role="alert"></p></div>'
          : "") +
        '<div class="modal-foot">' +
          (hasCancel ? '<button class="btn" id="gs-modal-cancel" type="button">' + esc(cancelLabel) + "</button>" : "") +
          '<button class="btn ' + (danger ? "danger" : "primary") + '" id="gs-modal-ok" type="button">' + esc(confirmLabel) + "</button>" +
        "</div>";

      document.body.appendChild(dlg);

      var okBtn = dlg.querySelector("#gs-modal-ok");
      var cancelBtn = dlg.querySelector("#gs-modal-cancel");
      var xBtn = dlg.querySelector("#gs-modal-x");
      var promptEl = dlg.querySelector("#gs-modal-prompt");
      var result = false;

      if (xBtn) {
        xBtn.addEventListener("click", function () {
          result = false;
          dlg.close("cancel");
        });
      }

      if (cancelBtn) {
        cancelBtn.addEventListener("click", function () {
          result = false;
          dlg.close("cancel");
        });
      }
      okBtn.addEventListener("click", function () {
        if (!promptEl) {
          result = true;
          dlg.close("ok");
          return;
        }
        var typed = (promptEl.value || "").trim();
        if (typed !== prompt) {
          var err = dlg.querySelector("#gs-modal-prompt-err");
          if (err) err.textContent = "That does not match — nothing was changed.";
          promptEl.focus();
          return;
        }
        result = typed;
        dlg.close("ok");
      });
      if (promptEl) {
        promptEl.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); okBtn.click(); }
        });
      }
      // Click-outside fallback when closedby="any" is unsupported
      if (!prompt && !("closedBy" in HTMLDialogElement.prototype)) {
        var pressedOutside = false;
        var outside = function (e) {
          var r = dlg.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        dlg.addEventListener("pointerdown", function (e) { pressedOutside = outside(e); });
        dlg.addEventListener("pointerup", function (e) {
          if (pressedOutside && outside(e)) { result = false; dlg.close(""); }
        });
      }
      dlg.addEventListener("close", function () {
        dlg.returnValue = "";
        dlg.remove();
        resolve(result);
      });

      dlg.showModal();
      (promptEl || (danger && cancelBtn ? cancelBtn : okBtn)).focus();
    });
  }

  // ---- theme ----
  var THEME_LABEL = { auto: "Auto", light: "Light", dark: "Dark" };

  function themeMode() {
    return (window.gitsyncTheme && window.gitsyncTheme.get()) || "auto";
  }

  function setTheme(mode) {
    if (window.gitsyncTheme) window.gitsyncTheme.apply(mode, true);
    var cur = themeMode();
    var eff = (window.GITSYNC_THEME && window.GITSYNC_THEME.effective) ||
      (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    var btn = document.getElementById("top-theme");
    if (btn) {
      btn.innerHTML = eff === "light" ? I.moon : I.theme;
      btn.setAttribute("title", "Theme: " + THEME_LABEL[cur] + " (click to change)");
    }
    var sel = document.getElementById("s-apptheme");
    if (sel) sel.value = cur;
    return cur;
  }

  function cycleTheme() {
    var next = window.gitsyncTheme ? window.gitsyncTheme.next(themeMode()) : "auto";
    setTheme(next);
    var eff = (window.GITSYNC_THEME || {}).effective || next;
    toast("Theme: " + THEME_LABEL[next] +
      (next === "auto" ? " (system: " + eff + ")" : ""), "ok");
    return next;
  }

  // ---- keyboard shortcuts ----
  var SHORTCUTS = [
    ["Ctrl+K", "open quick command palette"],
    ["?", "show keyboard shortcuts"],
    ["/", "focus search / filter box"],
    ["s", "sync now"],
    ["d", "dry run (preview without pushing)"],
    ["p", "pause or resume scheduled sync"],
    ["t", "cycle theme (Auto / Light / Dark)"],
    ["Esc", "close active dialog"]
  ];

  function isTyping(e) {
    var t = e.target;
    if (!t) return false;
    var tag = (t.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable === true) return true;
    return !!(t.closest && t.closest(".gs-sel"));
  }

  function shortcutsHelp() {
    var dlg = document.createElement("dialog");
    dlg.className = "gs-dialog wide";
    dlg.setAttribute("aria-labelledby", "gs-keys-title");
    dlg.setAttribute("closedby", "any");
    var active = "guide";

    function keyRows() {
      return SHORTCUTS.map(function (r) {
        return "<div><span><kbd>" + esc(r[0]) + "</kbd></span><span>" + esc(r[1]) + "</span></div>";
      }).join("");
    }

    function guideHtml() {
      if (active === "keys") {
        return '<div class="shortcuts">' + keyRows() +
          '</div><p class="muted u-shotnote">Shortcuts pause automatically while typing inside any input.</p>';
      }
      if (active === "features") {
        var defs = [
          ["Sync now / Dry run", "Sync now fetches source changes into the local hub cache and pushes to targets. Dry run previews what would change without modifying any remote."],
          ["Sync & delete mode (Settings)", "Safe keeps everything; Branches & tags mirrors commits/branches; Full 1:1 also removes repos deleted from your source host."],
          ["Repositories → Browse", "Filter/sort repos on any connected site, sync individual repos, download a ZIP snapshot from cache, or mirror any public/private repo URL."],
          ["Repositories → Compare & Cleanup", "Checks commit alignment across sites, repairs out-of-sync repos, and lets you manually delete extra repos on targets."],
          ["Sync & Routes", "Connect Git hosts (GitHub, GitLab, Forgejo, Gitea, Bitbucket, local folders) and link them in one-way or two-way mesh routes."],
          ["Settings → Maintenance", "Health checks, login token inspection, local cache cleanup (GC), full disaster recovery restore from hub, and JSON config export/import."]
        ];
        return '<div class="guide-sec">' + defs.map(function (d) {
          return '<div class="guide-item"><strong>' + esc(d[0]) + '</strong><span>' + esc(d[1]) + "</span></div>";
        }).join("") + "</div>";
      }
      return '<div class="guide-sec">' +
        '<div class="guide-item"><strong>1. How syncing works</strong>' +
          '<span>Source host → Local Hub cache → Target backups. Keeping a local hub cache makes syncs fast, resumable, and lets you restore everything if a host goes down.</span></div>' +
        '<div class="guide-item"><strong>2. Picking the right Sync &amp; delete mode</strong>' +
          '<span><strong>Safe backup:</strong> only adds/updates branches &amp; tags (never deletes).<br>' +
          '<strong>Branches &amp; tags only:</strong> keeps repos 1:1 on commits/branches/tags, never deletes whole repos.<br>' +
          '<strong>Full 1:1 sync (auto-delete):</strong> also deletes repositories on backup targets after you delete them from the source.</span></div>' +
        '<div class="guide-item"><strong>3. Forks &amp; extra repositories</strong>' +
          '<span>Forked repos are skipped unless <strong>Mirror forked repositories</strong> is enabled in Settings. Source-account forks are never auto-deleted from targets even when skipped.</span></div>' +
        '<div class="guide-item"><strong>4. One place to control settings</strong>' +
          '<span>Set schedule, mode, workers, and forks once in <strong>Settings → General &amp; Schedule</strong>. Check <strong>Apply defaults to all routes</strong> so every route follows Settings cleanly.</span></div>' +
        "</div>";
    }

    dlg.innerHTML =
      '<div class="modal-head">' +
        '<h2 class="modal-title" id="gs-keys-title">User Guide &amp; Shortcuts</h2>' +
        '<div class="modal-head-right">' +
          '<div id="gs-guide-tabs"></div>' +
          '<button class="btn sm icon ghost" id="gs-keys-x" type="button" aria-label="Close">' + I.x + "</button>" +
        "</div>" +
      '</div>' +
      '<div class="modal-body" id="gs-guide-body"></div>' +
      '<div class="modal-foot"><button class="btn primary" id="gs-keys-ok" type="button" autofocus>Got it</button></div>';
    document.body.appendChild(dlg);

    function draw() {
      subtabs(dlg.querySelector("#gs-guide-tabs"), [
        { id: "guide", label: "How it works", icon: "info" },
        { id: "features", label: "Buttons & pages", icon: "tools" },
        { id: "keys", label: "Shortcuts", icon: "settings" }
      ], active, function (id) { active = id; draw(); });
      dlg.querySelector("#gs-guide-body").innerHTML = guideHtml();
    }
    draw();

    dlg.querySelector("#gs-keys-x").addEventListener("click", function () { dlg.close("cancel"); });
    dlg.querySelector("#gs-keys-ok").addEventListener("click", function () { dlg.close("ok"); });
    dlg.addEventListener("close", function () { dlg.returnValue = ""; dlg.remove(); });
    dlg.showModal();
  }

  function commandPalette() {
    if (document.getElementById("gs-cmdk")) return;
    var dlg = document.createElement("dialog");
    dlg.id = "gs-cmdk";
    dlg.className = "gs-dialog wide";
    dlg.setAttribute("aria-label", "Quick command palette");
    dlg.setAttribute("closedby", "any");
    dlg.innerHTML =
      '<div class="cmdk-box">' + I.search +
        '<input type="search" id="gs-cmdk-q" aria-label="Search pages, routes, platforms, and actions" ' +
        'placeholder="Jump to page, route, platform, or action…" autocomplete="off" spellcheck="false">' +
        '<kbd>Esc</kbd></div>' +
      '<div class="cmdk-list" id="gs-cmdk-list" role="listbox" aria-label="Commands"></div>' +
      '<div class="cmdk-foot"><span>↑/↓ navigate · Enter run</span><span>gitsync command palette</span></div>';
    document.body.appendChild(dlg);

    var items = [
      { label: "Overview", sub: "index.html", run: function () { location.href = "index.html"; } },
      { label: "Repositories", sub: "repos.html", run: function () { location.href = "repos.html"; } },
      { label: "Compare & Cleanup", sub: "repos.html#compare", run: function () { location.href = "repos.html#compare"; } },
      { label: "Sync & Routes", sub: "routes.html", run: function () { location.href = "routes.html"; } },
      { label: "Platforms & Accounts", sub: "platforms.html", run: function () { location.href = "platforms.html"; } },
      { label: "Starred Repos", sub: "stars.html", run: function () { location.href = "stars.html"; } },
      { label: "Run History & Analytics", sub: "history.html", run: function () { location.href = "history.html"; } },
      { label: "Live Log", sub: "log.html", run: function () { location.href = "log.html"; } },
      { label: "Settings & Schedule", sub: "settings.html", run: function () { location.href = "settings.html"; } },
      { label: "Maintenance & Recovery", sub: "tools.html", run: function () { location.href = "tools.html"; } },
      { label: "Run Sync now", sub: "action · s", run: function () { var b = document.getElementById("top-sync"); if (b) b.click(); } },
      { label: "Run Dry run preview", sub: "action · d", run: function () { var b = document.getElementById("top-dry"); if (b) b.click(); } },
      { label: "Toggle Pause / Resume", sub: "action · p", run: function () { var b = document.getElementById("top-pause"); if (b) b.click(); } },
      { label: "Cycle Theme (Auto / Light / Dark)", sub: "action · t", run: function () { cycleTheme(); } },
      { label: "Copy diagnostic bundle (redacted)", sub: "support", run: function () { copyDiagnosticBundle(); } },
      { label: "Open User Guide & Shortcuts", sub: "help · ?", run: function () { shortcutsHelp(); } }
    ];

    var listEl = dlg.querySelector("#gs-cmdk-list");
    var qEl = dlg.querySelector("#gs-cmdk-q");
    var active = 0;
    var filtered = items.slice();

    function draw() {
      var q = (qEl.value || "").trim().toLowerCase();
      filtered = items.filter(function (it) {
        return !q || it.label.toLowerCase().indexOf(q) >= 0 || it.sub.toLowerCase().indexOf(q) >= 0;
      });
      if (active >= filtered.length) active = 0;
      if (!filtered.length) {
        listEl.innerHTML = '<div class="muted u-py8 u-center u-fs125">No matching commands</div>';
        return;
      }
      listEl.innerHTML = filtered.map(function (it, idx) {
        return '<button class="cmdk-item' + (idx === active ? " on" : "") + '" type="button" role="option" ' +
          'aria-selected="' + (idx === active ? "true" : "false") + '" data-ci="' + idx + '">' +
          '<span>' + esc(it.label) + '</span><span class="cmdk-sub">' + esc(it.sub) + "</span></button>";
      }).join("");
      listEl.querySelectorAll(".cmdk-item").forEach(function (b) {
        b.addEventListener("click", function () {
          var it = filtered[parseInt(b.getAttribute("data-ci"), 10)];
          dlg.close("ok");
          if (it && it.run) it.run();
        });
      });
    }

    qEl.addEventListener("input", function () { active = 0; draw(); });
    qEl.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filtered.length) { active = (active + 1) % filtered.length; draw(); }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filtered.length) { active = (active - 1 + filtered.length) % filtered.length; draw(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        var it = filtered[active];
        dlg.close("ok");
        if (it && it.run) it.run();
      }
    });
    dlg.addEventListener("close", function () { dlg.remove(); });
    draw();
    dlg.showModal();
    qEl.focus();

    api("GET", "/api/routes").then(function (d) {
      (d.routes || []).forEach(function (r) {
        items.push({
          label: "Run route: " + r.name,
          sub: (r.direction === "mesh" ? "mesh" : r.source + " → " + (r.targets || []).join(",")),
          run: function () { startSync({ route: r.name }); }
        });
      });
      if (dlg.open) draw();
    }).catch(function () {});
  }

  function copyDiagnosticBundle() {
    return api("GET", "/api/diagnostic-bundle").then(function (d) {
      var text = JSON.stringify(d, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () {
          toast("Diagnostic bundle copied to clipboard (secrets redacted)", "ok");
        });
      }
      modalConfirm({
        title: "Diagnostic bundle (redacted)",
        message: text,
        confirmText: "Close",
        cancelText: null,
        wide: true
      });
    }).catch(function (e) { toast(apiError(e), "bad"); });
  }

  function wireShortcuts() {
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        var openDlg = document.getElementById("gs-cmdk");
        if (openDlg) openDlg.close();
        else if (!document.querySelector("dialog[open]")) commandPalette();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e) || document.querySelector("dialog[open]")) return;
      var k = e.key;
      if (k === "?") {
        e.preventDefault();
        shortcutsHelp();
      } else if (k === "/") {
        var box = document.getElementById("r-q") || document.getElementById("l-q") ||
                  document.getElementById("s-q") || document.getElementById("r-cmp-q");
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

  // ---- formatting ----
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

  function agoIso(isoStr) {
    if (!isoStr) return "—";
    try {
      var t = new Date(isoStr).getTime();
      if (!isNaN(t)) return ago((Date.now() - t) / 1000);
    } catch (e) {}
    return String(isoStr);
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

  function outcomeChart(points) {
    if (!points || !points.length) return "";
    var w = 480, h = 68, padL = 34, padR = 6, padT = 8, padB = 14;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var vals = points.map(function (p) { return p.elapsed_sec; }).filter(function (v) { return typeof v === "number" && !isNaN(v); });
    var hi = vals.length ? Math.max.apply(null, vals) : 1;
    if (hi <= 0) hi = 1;
    var n = points.length;
    var step = plotW / Math.max(1, n);
    var barW = Math.max(4, Math.min(18, step - 3));
    var bars = points.map(function (p, i) {
      var x = padL + i * step + (step - barW) / 2;
      var hasVal = typeof p.elapsed_sec === "number" && !isNaN(p.elapsed_sec);
      var bh = hasVal ? Math.max(3, (p.elapsed_sec / hi) * plotH) : 6;
      var y = padT + (plotH - bh);
      var cls = hasVal ? ("bar-" + (p.outcome || "ok")) : "bar-null";
      var tip = (p.finished_at || "Run") + " · " + (p.outcome || "ok") +
        " · " + (hasVal ? p.elapsed_sec + "s" : "no duration") +
        " (" + (p.ok || 0) + " ok, " + (p.failed || 0) + " failed)";
      return '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
        '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2">' +
        "<title>" + esc(tip) + "</title></rect>";
    }).join("");
    var midLbl = (hi / 2).toFixed(hi < 2 ? 1 : 0) + "s";
    var hiLbl = hi.toFixed(hi < 2 ? 1 : 0) + "s";
    return '<div class="spark-wrap"><svg class="spark-svg" viewBox="0 0 ' + w + " " + h +
      '" role="img" aria-label="Sync run duration and outcome chart">' +
      '<line class="grid" x1="' + padL + '" y1="' + padT + '" x2="' + (w - padR) + '" y2="' + padT + '"/>' +
      '<line class="grid" x1="' + padL + '" y1="' + (padT + plotH / 2) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH / 2) + '"/>' +
      '<line class="grid" x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '"/>' +
      '<text class="axis" x="2" y="' + (padT + 4) + '">' + esc(hiLbl) + "</text>" +
      '<text class="axis" x="2" y="' + (padT + plotH / 2 + 3) + '">' + esc(midLbl) + "</text>" +
      '<text class="axis" x="2" y="' + (padT + plotH + 2) + '">0s</text>' +
      '<text class="axis" x="' + padL + '" y="' + (h - 2) + '">oldest</text>' +
      '<text class="axis" x="' + (w - padR - 32) + '" y="' + (h - 2) + '">latest</text>' +
      bars + "</svg>" +
      '<div class="chart-legend">' +
        '<span><i class="ok"></i>OK</span>' +
        '<span><i class="warn"></i>Partial</span>' +
        '<span><i class="bad"></i>Failed / Blocked</span>' +
        '<span><i class="dry"></i>Dry run</span>' +
      "</div></div>";
  }

  function barList(items) {
    if (!items || !items.length) return "";
    var max = Math.max.apply(null, items.map(function (it) { return Number(it.value) || 0; })) || 1;
    return '<div class="bar-list">' + items.map(function (it) {
      var w = Math.max(2, Math.min(100, Math.round(100 * (Number(it.value) || 0) / max)));
      var cls = it.tone ? " " + it.tone : "";
      return '<div class="bar-row">' +
        '<div class="bar-row-head"><span class="mono truncate">' + esc(it.label) + '</span>' +
        '<span class="mono muted nowrap">' + esc(it.right || "") + "</span></div>" +
        '<div class="bar-track"><div class="bar-fill' + cls + '" data-bar-w="' + w + '"></div></div></div>';
    }).join("") + "</div>";
  }

  function applyBarWidths(root) {
    (root || document).querySelectorAll("[data-bar-w]").forEach(function (el) {
      el.style.width = el.getAttribute("data-bar-w") + "%";
    });
  }

  function svgSpark(vals) {
    if (!vals || !vals.length) return "";
    var w = 360, h = 56, pad = 5;
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var span = (hi - lo) || 1;
    var coords = vals.map(function (v, idx) {
      var x = vals.length === 1 ? w / 2 : pad + (idx / (vals.length - 1)) * (w - pad * 2);
      var y = h - pad - ((v - lo) / span) * (h - pad * 2);
      return [x.toFixed(1), y.toFixed(1)];
    });
    var pts = coords.map(function (p) { return p[0] + "," + p[1]; }).join(" ");
    var areaPts = (coords.length > 1)
      ? (coords[0][0] + "," + (h - pad) + " " + pts + " " + coords[coords.length - 1][0] + "," + (h - pad))
      : "";
    return '<div class="spark-wrap"><svg class="spark-svg" viewBox="0 0 ' + w + " " + h +
      '" preserveAspectRatio="none" role="img" aria-label="Duration trend">' +
      '<line class="grid" x1="0" y1="' + (h * 0.25) + '" x2="' + w + '" y2="' + (h * 0.25) + '"/>' +
      '<line class="grid" x1="0" y1="' + (h * 0.5) + '" x2="' + w + '" y2="' + (h * 0.5) + '"/>' +
      '<line class="grid" x1="0" y1="' + (h * 0.75) + '" x2="' + w + '" y2="' + (h * 0.75) + '"/>' +
      (areaPts ? '<polygon class="area" points="' + areaPts + '"/>' : "") +
      '<polyline class="line" points="' + pts + '"/></svg></div>';
  }

  function tokenStateBadge(state) {
    var map = {
      set: ["", "token"], oauth: ["", "oauth"], missing: ["warn", "no token"],
      gh: ["", "gh CLI"], glab: ["", "glab CLI"], local: ["muted", "local"]
    };
    var m = map[state] || ["muted", state];
    return '<span class="badge' + (m[0] ? " " + m[0] : "") + '">' + esc(m[1]) + "</span>";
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
      if (d && d.done) { try { es.close(); } catch (e) {} }
    };
    es.onerror = function () {
      if (++fails >= 3 || es.readyState === EventSource.CLOSED) {
        try { es.close(); } catch (e) {}
        if (onEvent._onlost) onEvent._onlost();
      }
    };
    return es;
  }

  function watchJob(path, hooks) {
    hooks = hooks || {};
    var wrapped = function (d) {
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

  function bar(title, subtitle, actionsHtml, subId, rawSub, tabsSlotId, actionsId) {
    if (tabsSlotId) {
      return '<div class="bar ws-bar">' +
        '<div class="ws-left"><h1>' + esc(title) + '</h1><div id="' + esc(tabsSlotId) + '"></div></div>' +
        '<div class="actions"' + (actionsId ? ' id="' + esc(actionsId) + '"' : "") + ">" + (actionsHtml || "") + "</div>" +
      "</div>";
    }
    var sub = "";
    if (subtitle) {
      sub = '<div class="muted sub"' + (subId ? ' id="' + subId + '"' : "") +
        ">" + (rawSub ? subtitle : esc(subtitle)) + "</div>";
    }
    return '<div class="bar ws-bar"><div><h1>' + esc(title) + "</h1>" + sub +
      '</div><div class="actions"' + (actionsId ? ' id="' + esc(actionsId) + '"' : "") + ">" + (actionsHtml || "") + "</div></div>";
  }

  function subtabs(host, tabs, activeId, onChange) {
    if (!host) return;
    host.innerHTML = '<div class="subtabs" role="tablist">' +
      tabs.map(function (t) {
        var on = t.id === activeId;
        var cnt = (t.count !== undefined && t.count !== null)
          ? '<span class="tab-count">' + esc(t.count) + "</span>" : "";
        return '<button class="subtab' + (on ? " on" : "") + '" type="button" role="tab" aria-selected="' +
          (on ? "true" : "false") + '" tabindex="' + (on ? "0" : "-1") + '" data-tab="' + esc(t.id) + '">' +
          (t.icon && I[t.icon] ? I[t.icon] : "") + "<span>" + esc(t.label) + "</span>" + cnt + "</button>";
      }).join("") + "</div>";
    var btns = Array.prototype.slice.call(host.querySelectorAll(".subtab"));
    btns.forEach(function (btn, idx) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-tab");
        if (onChange) onChange(id);
      });
      btn.addEventListener("keydown", function (e) {
        var next = -1;
        if (e.key === "ArrowRight") next = (idx + 1) % btns.length;
        else if (e.key === "ArrowLeft") next = (idx - 1 + btns.length) % btns.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = btns.length - 1;
        if (next >= 0) {
          e.preventDefault();
          var targetBtn = btns[next];
          var nid = targetBtn.getAttribute("data-tab");
          if (onChange) onChange(nid);
          var focused = host.querySelector('.subtab[data-tab="' + nid + '"]');
          if (focused) focused.focus();
        }
      });
    });
  }

  function field(label, inner, hint) {
    var m = /id="([^"]+)"/.exec(inner);
    var forAttr = m ? ' for="' + m[1] + '"' : "";
    return '<div class="field"><label' + forAttr + ">" + esc(label) + "</label>" +
      inner + (hint ? '<div class="hint">' + esc(hint) + "</div>" : "") + "</div>";
  }

  function select(id, value, options) {
    var opts = options.map(function (o) {
      var v = (o && typeof o === "object") ? o.v : o;
      var l = (o && typeof o === "object") ? o.l : o;
      return '<option value="' + esc(v) + '"' +
        (String(value) === String(v) ? " selected" : "") + ">" + esc(l) + "</option>";
    }).join("");
    return '<select id="' + esc(id) + '" name="' + esc(id) + '">' + opts + "</select>";
  }

  // ---- custom accessible dropdowns (.gs-sel) ----
  var _nativeValDesc = (typeof HTMLSelectElement !== "undefined")
    ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value") : null;
  var _nativeIdxDesc = (typeof HTMLSelectElement !== "undefined")
    ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex") : null;
  var _openSelectClose = null;
  var _selectIdSeq = 0;

  function enhanceSelect(sel) {
    if (!sel || sel.nodeType !== 1 || sel.tagName !== "SELECT") return;
    if (sel.dataset.gsSelect === "1" || sel.multiple || Number(sel.size) > 1) return;
    if (sel.closest(".gs-sel")) return;
    sel.dataset.gsSelect = "1";

    var wrap = document.createElement("div");
    wrap.className = "gs-sel";
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);

    sel.classList.add("gs-sel-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gs-sel-btn";
    btn.setAttribute("role", "combobox");
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    var valSpan = document.createElement("span");
    valSpan.className = "gs-sel-val";
    var chev = el('<svg class="gs-sel-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>');
    btn.appendChild(valSpan);
    btn.appendChild(chev);
    wrap.appendChild(btn);

    var listId = "gs-lb-" + (++_selectIdSeq);
    var lbl = null;
    if (sel.id) {
      var labels = document.querySelectorAll("label[for]");
      for (var i = 0; i < labels.length; i++) {
        if (labels[i].getAttribute("for") === sel.id) { lbl = labels[i]; break; }
      }
    }
    if (lbl) {
      if (!lbl.id) lbl.id = sel.id + "-lbl";
      btn.setAttribute("aria-labelledby", lbl.id);
      lbl.addEventListener("click", function (e) {
        e.preventDefault();
        btn.focus();
        if (!btn.disabled) toggle();
      });
    } else if (sel.getAttribute("aria-label")) {
      btn.setAttribute("aria-label", sel.getAttribute("aria-label"));
    } else if (sel.name) {
      btn.setAttribute("aria-label", sel.name);
    }

    var menu = null;
    var activeIdx = -1;
    var typeBuf = "";
    var typeTimer = null;

    function syncLabel() {
      var opt = sel.options[sel.selectedIndex] || sel.options[0];
      valSpan.textContent = opt ? opt.textContent : "—";
      btn.disabled = !!sel.disabled;
    }

    if (_nativeValDesc && _nativeValDesc.set && _nativeValDesc.get) {
      try {
        Object.defineProperty(sel, "value", {
          configurable: true,
          get: function () { return _nativeValDesc.get.call(this); },
          set: function (v) { _nativeValDesc.set.call(this, v); syncLabel(); }
        });
      } catch (e) {}
    }
    if (_nativeIdxDesc && _nativeIdxDesc.set && _nativeIdxDesc.get) {
      try {
        Object.defineProperty(sel, "selectedIndex", {
          configurable: true,
          get: function () { return _nativeIdxDesc.get.call(this); },
          set: function (v) { _nativeIdxDesc.set.call(this, v); syncLabel(); }
        });
      } catch (e) {}
    }

    var mo = new MutationObserver(function () {
      if (!sel.isConnected) { mo.disconnect(); return; }
      syncLabel();
      if (menu) buildOptions();
    });
    mo.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    sel.addEventListener("change", syncLabel);
    syncLabel();

    function optButtons() {
      return menu ? Array.prototype.slice.call(menu.querySelectorAll(".gs-sel-opt")) : [];
    }

    function setActive(idx) {
      var btns = optButtons();
      btns.forEach(function (b, j) { b.classList.toggle("active", j === idx); });
      activeIdx = idx;
      if (idx >= 0 && btns[idx]) {
        btns[idx].scrollIntoView({ block: "nearest" });
        btn.setAttribute("aria-activedescendant", btns[idx].id);
      } else {
        btn.removeAttribute("aria-activedescendant");
      }
    }

    function pickOption(idx) {
      var opt = sel.options[idx];
      if (!opt || opt.disabled) return;
      var changed = sel.selectedIndex !== idx;
      if (_nativeValDesc && _nativeValDesc.set) _nativeValDesc.set.call(sel, opt.value);
      else sel.value = opt.value;
      syncLabel();
      close(true);
      if (changed) sel.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function buildOptions() {
      if (!menu) return;
      menu.innerHTML = "";
      var selIdx = sel.selectedIndex;
      Array.prototype.forEach.call(sel.options, function (opt, idx) {
        var b = document.createElement("button");
        b.type = "button";
        b.id = listId + "-o" + idx;
        b.className = "gs-sel-opt";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", idx === selIdx ? "true" : "false");
        b.disabled = !!opt.disabled;
        b.innerHTML = '<span class="gs-sel-opt-label">' + esc(opt.textContent) + "</span>" +
          '<svg class="gs-sel-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
        b.addEventListener("mouseenter", function () { if (!b.disabled) setActive(idx); });
        b.addEventListener("click", function (e) { e.stopPropagation(); pickOption(idx); });
        menu.appendChild(b);
      });
      setActive(selIdx >= 0 ? selIdx : 0);
    }

    function positionMenu() {
      if (!menu) return;
      var r = btn.getBoundingClientRect();
      var vw = window.innerWidth, vh = window.innerHeight;
      var spaceBelow = vh - r.bottom - 8;
      var spaceAbove = r.top - 8;
      var openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
      var avail = openUp ? spaceAbove : spaceBelow;
      var maxH = Math.max(120, Math.min(280, avail));
      var minW = Math.max(r.width, 140);
      var maxW = Math.min(360, vw - 16);
      menu.style.minWidth = Math.min(minW, maxW) + "px";
      menu.style.maxWidth = maxW + "px";
      menu.style.maxHeight = maxH + "px";
      var mw = menu.offsetWidth || minW;
      var left = Math.min(Math.max(8, r.left), Math.max(8, vw - mw - 8));
      menu.style.left = left + "px";
      if (openUp) {
        menu.style.top = "auto";
        menu.style.bottom = (vh - r.top + 4) + "px";
      } else {
        menu.style.bottom = "auto";
        menu.style.top = (r.bottom + 4) + "px";
      }
    }

    function onDocDown(e) {
      if (!menu) return;
      if (wrap.contains(e.target) || menu.contains(e.target)) return;
      close(false);
    }
    function onWinChange(e) {
      if (e && e.target === menu) return;
      close(false);
    }

    function open(initialMove) {
      if (btn.disabled) return;
      if (_openSelectClose && _openSelectClose !== close) _openSelectClose(false);
      menu = document.createElement("div");
      menu.id = listId;
      menu.className = "gs-sel-menu";
      menu.setAttribute("role", "listbox");
      if (lbl && lbl.id) menu.setAttribute("aria-labelledby", lbl.id);
      else if (btn.getAttribute("aria-label")) menu.setAttribute("aria-label", btn.getAttribute("aria-label"));
      var host = sel.closest("dialog") || document.body;
      host.appendChild(menu);
      buildOptions();
      positionMenu();
      btn.setAttribute("aria-expanded", "true");
      btn.setAttribute("aria-controls", listId);
      _openSelectClose = close;
      if (initialMove) moveActive(initialMove);
      document.addEventListener("pointerdown", onDocDown, true);
      window.addEventListener("resize", onWinChange);
      window.addEventListener("scroll", onWinChange, true);
    }

    function close(restoreFocus) {
      if (!menu) return;
      menu.remove();
      menu = null;
      btn.setAttribute("aria-expanded", "false");
      btn.removeAttribute("aria-controls");
      btn.removeAttribute("aria-activedescendant");
      if (_openSelectClose === close) _openSelectClose = null;
      document.removeEventListener("pointerdown", onDocDown, true);
      window.removeEventListener("resize", onWinChange);
      window.removeEventListener("scroll", onWinChange, true);
      if (restoreFocus) btn.focus();
    }

    function toggle() {
      if (menu) close(true);
      else open(0);
    }

    function moveActive(delta) {
      var btns = optButtons();
      if (!btns.length) return;
      var idx = activeIdx < 0 ? 0 : activeIdx;
      for (var step = 0; step < btns.length; step++) {
        idx = (idx + delta + btns.length) % btns.length;
        if (!btns[idx].disabled) { setActive(idx); return; }
      }
    }

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    });

    btn.addEventListener("keydown", function (e) {
      var k = e.key;
      if (k === "ArrowDown" || k === "Down") {
        e.preventDefault();
        if (!menu) open(0);
        else moveActive(1);
      } else if (k === "ArrowUp" || k === "Up") {
        e.preventDefault();
        if (!menu) open(0);
        else moveActive(-1);
      } else if (k === "Home" && menu) {
        e.preventDefault();
        setActive(0);
      } else if (k === "End" && menu) {
        e.preventDefault();
        setActive(Math.max(0, sel.options.length - 1));
      } else if (k === "Enter" || k === " ") {
        e.preventDefault();
        if (!menu) open(0);
        else if (activeIdx >= 0) pickOption(activeIdx);
      } else if (k === "Escape" && menu) {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (k === "Tab" && menu) {
        close(false);
      } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        typeBuf += k.toLowerCase();
        clearTimeout(typeTimer);
        typeTimer = setTimeout(function () { typeBuf = ""; }, 500);
        for (var j = 0; j < sel.options.length; j++) {
          if (!sel.options[j].disabled && sel.options[j].textContent.trim().toLowerCase().indexOf(typeBuf) === 0) {
            if (menu) setActive(j);
            else pickOption(j);
            break;
          }
        }
      }
    });
  }

  function enhanceSelects(root) {
    var scope = root || document;
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll("select").forEach(enhanceSelect);
  }

  function watchSelects() {
    if (typeof MutationObserver === "undefined" || document.body.dataset.gsSelObs) return;
    document.body.dataset.gsSelObs = "1";
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var nodes = muts[i].addedNodes;
        for (var j = 0; j < nodes.length; j++) {
          var n = nodes[j];
          if (n.nodeType !== 1) continue;
          if (n.tagName === "SELECT") enhanceSelect(n);
          else if (n.querySelectorAll) enhanceSelects(n);
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  function loading(msg) {
    return '<div class="skel-card" role="status" aria-busy="true">' +
      '<div class="skel title"></div><div class="skel skel-row w80"></div>' +
      '<div class="skel skel-row w60"></div><div class="skel skel-row w40"></div>' +
      (msg ? '<div class="muted u-mt8 u-fs125">' + esc(msg) + "</div>" : "") + "</div>";
  }

  function emptyState(title, msg, icon, action) {
    return '<div class="empty-state">' + (I[icon || "box"] || I.box) +
      '<div class="t">' + esc(title) + "</div>" +
      (msg ? "<div>" + esc(msg) + "</div>" : "") +
      (action ? '<div class="mt">' + action + "</div>" : "") + "</div>";
  }

  function errorBox(err) {
    return '<div class="state error">' + esc(apiError(err)) + "</div>";
  }

  function collapsible(card, key) {
    if (!card) return;
    var label = card.querySelector(".card-head-actions") || card.querySelector(".label");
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
    if (_statusTimer) { clearInterval(_statusTimer); _statusTimer = null; }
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
        esc((info.username || "admin")) + '">') +
        field("Password", '<div class="pw-wrap"><input type="password" id="lp" name="password" ' +
        'autocomplete="current-password" spellcheck="false" placeholder="Password">' +
        '<button type="button" class="pw-eye" data-eye="lp" aria-label="Show password">Show</button></div>') +
        '<button class="btn primary u-w100" id="loginbtn" type="submit">Sign in</button>' +
        '<p class="muted mt u-fs125 u-textleft">' +
        '<button class="btn ghost sm" id="use-token" type="button">Use access token instead</button></p>';
    } else {
      html = field("Access token", '<div class="pw-wrap"><input type="password" id="tok" name="token" ' +
        'autocomplete="current-password" spellcheck="false" placeholder="paste the token…">' +
        '<button type="button" class="pw-eye" data-eye="tok" aria-label="Show token">Show</button></div>') +
        '<p class="u-hint u-fs12">Token file: <code>~/.local/share/gitsync/web.token</code> (or run <code>gitsync web --token</code>).</p>' +
        '<button class="btn primary u-w100 u-mt8" id="loginbtn" type="submit">Sign in</button>' +
        '<p class="muted mt u-fs125 u-textleft">' +
        "After signing in, set a username and password in Settings.</p>";
    }
    html += '<p class="muted mt u-hint u-textleft" id="loginerr" role="alert"></p>';
    host.innerHTML = html;

    host.querySelectorAll(".pw-eye").forEach(function (eb) {
      eb.addEventListener("click", function () {
        var inp = document.getElementById(eb.dataset.eye);
        if (!inp) return;
        var show = inp.type === "password";
        inp.type = show ? "text" : "password";
        eb.textContent = show ? "Hide" : "Show";
        eb.setAttribute("aria-label", show ? "Hide secret" : "Show secret");
      });
    });

    function submit() {
      var body, lu = document.getElementById("lu");
      if (info.password_set && lu) {
        body = { username: lu.value.trim(), password: document.getElementById("lp").value };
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

  // ---- shell ----
  function renderShell(page) {
    document.body.dataset.login = "";
    var activeGroup = NAV_GROUP[page] || page;
    var navHtml = NAV.map(function (n) {
      var on = n.id === activeGroup;
      return '<a class="nav' + (on ? " on" : "") + '" href="' + n.href + '"' +
        (on ? ' aria-current="page"' : "") + ">" +
        I[n.icon] + "<span>" + esc(n.label) + "</span></a>";
    }).join("");
    var app = document.getElementById("app");
    app.innerHTML =
      '<a class="skip" href="#main">Skip to content</a>' +
      '<div class="shell">' +
      '<nav class="side" aria-label="Sections">' +
        '<div class="side-inner">' +
          '<div class="logo">' + I.logo + "<span>gitsync</span></div>" +
          '<button class="nav cmdk-trigger" id="side-cmdk" type="button" aria-label="Quick jump (Ctrl+K)">' +
            I.search + '<span>Jump…</span><kbd>⌘K</kbd></button>' +
          navHtml +
          '<div class="foot">' +
            '<div class="meta" id="side-version">gitsync</div>' +
            '<button class="nav u-linkbtn u-linkbtn-block" id="logout" type="button">' +
              I.logout + "<span>Sign out</span></button>" +
          "</div>" +
        "</div>" +
      "</nav>" +
      '<div class="content">' +
        '<header class="top">' +
          '<div class="brand">' + I.logo + "<span>gitsync</span></div>" +
          '<span class="status" id="top-status"><span class="pip"></span>' +
            '<span id="top-status-text" role="status">connecting…</span></span>' +
          '<div class="spacer"></div>' +
          '<button type="button" class="btn sm danger hide" id="top-stop" title="Stop running sync" aria-label="Stop running sync">' +
            I.stop + "<span>Stop</span></button>" +
          '<button type="button" class="btn sm" id="top-pause" title="Pause or resume scheduled sync" aria-label="Pause or resume scheduled sync">' +
            '<span id="top-pause-icon" aria-hidden="true">' + I.pause + "</span>" +
            '<span id="top-pause-text">Pause</span></button>' +
          '<button type="button" class="btn sm" id="top-dry" title="Dry run" aria-label="Dry run">' +
            I.eye + "<span>Dry run</span></button>" +
          '<button type="button" class="btn sm primary" id="top-sync" title="Sync now" aria-label="Sync now">' +
            I.sync + "<span>Sync now</span></button>" +
          '<button type="button" class="btn sm icon" id="top-help" title="User guide &amp; shortcuts (?)" aria-label="User guide and keyboard shortcuts">' + I.help + "</button>" +
          '<button type="button" class="btn sm icon" id="top-theme" title="Theme: Auto (click to change)" aria-label="Change colour theme">' +
            I.theme + "</button>" +
          '<button type="button" class="btn sm icon" id="top-logout" title="Sign out" aria-label="Sign out">' +
            I.logout + "</button>" +
          '<div class="topbar-progress" id="top-progress" role="progressbar" aria-label="Sync progress" ' +
            'aria-valuenow="0" aria-valuemin="0" aria-valuemax="100"></div>' +
        "</header>" +
        '<main class="main" id="main" tabindex="-1"></main>' +
      "</div></div>";

    document.getElementById("logout").addEventListener("click", doLogout);
    document.getElementById("top-logout").addEventListener("click", doLogout);
    var cmdkBtn = document.getElementById("side-cmdk");
    if (cmdkBtn) cmdkBtn.addEventListener("click", commandPalette);
    var themeBtn = document.getElementById("top-theme");
    if (themeBtn) themeBtn.addEventListener("click", cycleTheme);
    setTheme(themeMode());
    wireTopbar();
    var help = document.getElementById("top-help");
    if (help) help.addEventListener("click", shortcutsHelp);
    wireShortcuts();
    return document.getElementById("main");
  }

  function doLogout(e) {
    if (e) e.preventDefault();
    api("POST", "/api/logout", {})
      .then(function () { location.href = "index.html"; })
      .catch(function (err) { toast(apiError(err), "bad"); });
  }

  function setStatus(text, cls) {
    var s = document.getElementById("top-status");
    var t = document.getElementById("top-status-text");
    if (!s || !t) return;
    t.textContent = text;
    s.title = text;
    s.className = "status" + (cls ? " " + cls : "");
  }

  function wireTopbar() {
    var dry = document.getElementById("top-dry");
    var sync = document.getElementById("top-sync");
    var stop = document.getElementById("top-stop");
    var pauseBtn = document.getElementById("top-pause");
    var barEl = document.getElementById("top-progress");
    function run(d, btn) {
      var go = function (force) {
        return busy(btn, function () {
          return startSync({ dry_run: d, force: force });
        }).catch(function (e) {
          if (e.status === 409) toast(e.error || "A sync is already running", "warn");
        });
      };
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
            toast("Stopping sync…", "warn");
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
      if (stop) stop.classList.remove("hide");
      if (barEl) { barEl.style.width = "4%"; barEl.setAttribute("aria-valuenow", "4"); }
      watchJob("/api/sync/stream?job_id=" + encodeURIComponent(jobId), {
        onProgress: function (p) {
          if (p.total) {
            setStatus("[" + p.done + "/" + p.total + "] " + (p.repo || ""), "live");
            var pc = pct(p.done, p.total);
            if (barEl) { barEl.style.width = pc + "%"; barEl.setAttribute("aria-valuenow", String(pc)); }
          }
        },
        onDone: function (d) {
          if (barEl) { barEl.style.width = "100%"; barEl.setAttribute("aria-valuenow", "100"); }
          if (stop) stop.classList.add("hide");
          setTimeout(function () {
            if (barEl) { barEl.style.width = "0%"; barEl.setAttribute("aria-valuenow", "0"); }
          }, 800);
          setStatus(d.exit === 0 ? "sync complete" : "sync finished (exit " + d.exit + ")",
                    d.exit === 0 ? "ok" : "");
          toast(d.exit === 0 ? "Sync finished" : "Sync finished (exit " + d.exit + ")",
                d.exit === 0 ? "ok" : "bad");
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
    if (_statusTimer) clearInterval(_statusTimer);
    _statusTimer = setInterval(function () {
      if (document.body.dataset.login) { clearInterval(_statusTimer); _statusTimer = null; return; }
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
      if (pBtn) pBtn.classList.toggle("warn", !!s.paused);
      var dryBtn = document.getElementById("top-dry");
      var syncBtn = document.getElementById("top-sync");
      if (s.has_runnable_routes === false) {
        if (dryBtn) { dryBtn.disabled = true; dryBtn.title = "No runnable routes configured"; }
        if (syncBtn) { syncBtn.disabled = true; syncBtn.title = "No runnable routes configured"; }
      } else {
        if (dryBtn) { dryBtn.disabled = false; dryBtn.title = "Dry run"; }
        if (syncBtn) { syncBtn.disabled = false; syncBtn.title = "Sync now"; }
      }
      if (s.paused) { setStatus("Paused · all syncs suspended", "warn"); return s; }
      if (s.syncing) {
        if (!_activeJob) setStatus("Syncing…", "live");
        return s;
      }
      if (s.has_runnable_routes === false) {
        setStatus("Setup needed · no active routes");
        return s;
      }
      var next = s.next_run ? " · next " + s.next_run : "";
      if (s.stale && s.stale.stale) {
        setStatus("Idle · sync overdue" + next, "warn");
        return s;
      }
      setStatus("Idle · " + s.schedule + next);
      return s;
    }).catch(function (err) { setStatus("Offline"); throw err; });
    _statusPromise = p;
    p.then(function () { if (_statusPromise === p) _statusPromise = null; },
           function () { if (_statusPromise === p) _statusPromise = null; });
    return p;
  }

  function getStatus() {
    return _statusPromise || refreshStatus();
  }

  window.Gitsync = {
    I: I, esc: esc, apiError: apiError, cleanError: cleanError, api: api,
    checkSession: checkSession, toast: toast, busy: busy, modalConfirm: modalConfirm,
    bytes: bytes, ago: ago, agoIso: agoIso, formatDate: formatDate, pct: pct,
    svgSpark: svgSpark, outcomeChart: outcomeChart, barList: barList, applyBarWidths: applyBarWidths,
    commandPalette: commandPalette, copyDiagnosticBundle: copyDiagnosticBundle,
    tokenStateBadge: tokenStateBadge, stateClass: stateClass,
    sse: sse, watchJob: watchJob, showLogin: showLogin, renderShell: renderShell,
    el: el, bar: bar, subtabs: subtabs, field: field, select: select, enhanceSelects: enhanceSelects, loading: loading,
    emptyState: emptyState, errorBox: errorBox, startSync: startSync, onSync: onSync,
    refreshStatus: refreshStatus, getStatus: getStatus, collapsible: collapsible,
    theme: themeMode, setTheme: setTheme, cycleTheme: cycleTheme,
    themeLabel: function (m) { return THEME_LABEL[m] || m; },
    shortcutsHelp: shortcutsHelp,
    mount: function (name, fn) { pages[name] = fn; }
  };

  document.addEventListener("DOMContentLoaded", function () {
    watchSelects();
    var page = document.body.dataset.page || "dashboard";
    checkSession().then(function (authed) {
      if (!authed) { showLogin(); return; }
      var main = renderShell(page);
      var fn = pages[page];
      if (fn) { fn(main); enhanceSelects(main); } else { main.innerHTML = errorBox("No such page"); }
    });
  });
})();
