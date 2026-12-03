/* Settings — global options, scheduler, notifications, webhooks, scopes. */
(function () {
  var G = window.Gitsync;
  var S = null;   // loaded settings

  function f(label, inner, hint) { return G.field(label, inner, hint); }

  function render(main) {
    main.innerHTML = G.bar("Settings", "Global defaults — a route can override most of these.") +
      '<section class="card"><div class="bar"><span class="route-title">Options <span class="chip warn hide u-fs11" id="settings-dirty">● Unsaved changes</span></span>' +
        '<div class="actions"><button class="btn primary" id="save-settings">Save</button></div></div>' +
        '<div class="form-grid mt" id="settings-form">' + G.loading() + "</div></section>" +

      '<section class="card"><div class="bar"><span class="route-title">Appearance</span></div>' +
        '<div class="form-grid mt">' +
        f("Web UI theme",
          G.select("s-apptheme", G.theme(),
            [{ v: "auto", l: "Auto — follow my system" },
             { v: "light", l: "Light" }, { v: "dark", l: "Dark" }]),
          "Saved in this browser only, so it never changes anyone else's view") +
        "</div>" +
        '<div class="muted mt">Prefer the terminal? The <span class="mono">theme</span> above (TUI theme) colours the curses dashboard instead.</div>' +
        "</section>" +

      '<section class="card"><div class="bar"><span class="route-title">Sign-in</span>' +
        '<div class="actions">' +
        '<button class="btn danger" id="pw-disable">Disable Password</button>' +
        '<button class="btn primary" id="pw-save">Set Password</button></div></div>' +
        '<div class="muted sub" id="pw-state">' + G.loading() + "</div>" +
        '<div class="form-grid mt">' +
        f("Username", '<input type="text" id="pw-user" name="username" autocomplete="username" spellcheck="false" placeholder="e.g. admin…">') +
        f("New password", '<input type="password" id="pw-pass" name="new_password" autocomplete="new-password" spellcheck="false" placeholder="at least 8 characters…">') +
        f("Confirm password", '<input type="password" id="pw-confirm" name="confirm_password" autocomplete="new-password" spellcheck="false" placeholder="repeat password…">') +
        "</div>" +
        '<div class="muted mt">Stored as a PBKDF2 hash (mode 0600) — never sent back to the browser. The access token still works for API / curl sign-in.</div>' +
        '<p class="label mt">Active sessions</p>' +
        '<div id="sessions-body" class="stack">' + G.loading() + "</div>" +
        '<div class="muted mt u-fs125">A session signs itself out after 12 hours of inactivity or 30 days. Changing the password signs out every other browser.</div>' +
        '<div class="mt"><button class="btn danger" id="sessions-revoke-all">Sign out everywhere</button> ' +
        '<button class="btn ghost" id="sessions-refresh">Refresh</button></div>' +
        "</section>" +

      '<section class="card" id="scheduler"><div class="bar"><span class="route-title">Scheduler</span>' +
        '<div class="actions"><button class="btn primary" id="install-sched">Install / Update</button></div></div>' +
        '<div class="muted" id="sched-status">—</div>' +
        '<div class="muted mt u-fs125">Uses the Schedule chosen in Options above. Runs <span class="mono">gitsync sync --scheduled</span> on a systemd timer (or cron).</div>' +
        "</section>" +

      '<section class="card" id="notify-card"><div class="bar"><span class="route-title">Notifications</span>' +
        '<div class="actions">' +
        '<button class="btn sm" id="n-clear-discord" title="Remove the stored Discord webhook">Clear Discord</button>' +
        '<button class="btn sm" id="n-clear-telegram" title="Remove the stored Telegram token">Clear Telegram</button>' +
        '<button class="btn sm" id="n-clear-ntfy" title="Remove the stored ntfy topic">Clear ntfy</button>' +
        '<button class="btn sm" id="n-clear-webhook" title="Remove the stored webhook URL">Clear webhook</button>' +
        '<button class="btn sm" id="n-clear-smtp" title="Remove the stored mail settings">Clear email</button>' +
        '<button class="btn" id="notify-test">Send Test</button>' +
        '<button class="btn primary" id="notify-save">Save</button></div></div>' +
        '<div class="muted mt" id="n-state">—</div>' +
        '<div class="form-grid mt">' +
        f("Notify on", G.select("n-on", "", ["failure", "success", "always", "never"]),
          "Global default. A route can override it in Routes → Edit.") +
        f("Discord webhook", '<input type="password" id="n-discord" name="discord_webhook" autocomplete="off" spellcheck="false" placeholder="leave blank to keep…">', "write-only; validated on save") +
        f("Telegram bot token", '<input type="password" id="n-tgtoken" name="telegram_token" autocomplete="off" spellcheck="false" placeholder="leave blank to keep…">', "write-only") +
        f("Telegram chat id", '<input type="text" id="n-tgchat" name="telegram_chat_id" placeholder="required with token…">') +
        f("ntfy topic URL", '<input type="password" id="n-ntfy" name="ntfy_url" autocomplete="off" spellcheck="false" placeholder="https://ntfy.sh/my-topic…">',
          "Push to your phone. Use a private topic, or set a token below.") +
        f("ntfy access token", '<input type="password" id="n-ntfytoken" name="ntfy_token" autocomplete="off" spellcheck="false" placeholder="leave blank to keep…">', "optional; only for protected topics") +
        f("Webhook URL", '<input type="password" id="n-webhook" name="webhook_url" autocomplete="off" spellcheck="false" placeholder="https://example.com/hooks/gitsync…">',
          "POSTs JSON: title, text, color, fields, version") +
        f("Mail server", '<input type="text" id="n-smtphost" name="smtp_host" spellcheck="false" placeholder="smtp.example.com…">', "SMTP host for email alerts") +
        f("Mail port", '<input type="number" id="n-smtpport" name="smtp_port" value="587" min="1" max="65535" inputmode="numeric">', "587 (STARTTLS) or 25") +
        f("Mail username", '<input type="text" id="n-smtpuser" name="smtp_user" autocomplete="off" spellcheck="false" placeholder="optional…">') +
        f("Mail password", '<input type="password" id="n-smtppass" name="smtp_password" autocomplete="off" spellcheck="false" placeholder="leave blank to keep…">', "write-only") +
        f("Mail from", '<input type="text" id="n-smtpfrom" name="smtp_from" spellcheck="false" placeholder="gitsync@example.com…">', "defaults to the username") +
        f("Mail to", '<input type="text" id="n-smtpto" name="smtp_to" spellcheck="false" placeholder="you@example.com…">', "comma-separated is allowed") +
        f("Mail STARTTLS", '<label class="check"><input type="checkbox" id="n-smtptls" name="smtp_tls"> Use STARTTLS</label>', "On for port 587; off for a plain relay") +
        "</div></section>" +

      '<section class="card"><div class="bar"><span class="route-title">Webhook receiver</span>' +
        '<div class="actions">' +
        '<button class="btn" id="wh-rotate">Rotate Secret</button>' +
        '<button class="btn" id="wh-install">Install Service</button>' +
        '<button class="btn danger" id="wh-stop">Stop</button></div></div>' +
        '<div class="mono mt" id="wh-status">—</div>' +
        '<div class="muted mt">Point each platform at ' +
        '<span class="mono">http://&lt;this-box&gt;:8791/hook/&lt;platform&gt;</span>. ' +
        "Push events then trigger an instant sync.</div></section>" +

      '<section class="card" id="scopes" tabindex="-1"><div class="bar"><span class="route-title">Token scopes</span></div>' +
        '<div id="scopes-body" class="mt">' + G.loading() + "</div></section>" +

      '<section class="card"><p class="label">Paths</p><div class="mono" id="paths">—</div>' +
        '<div class="actions mt"><button class="btn sm" id="export-config">Download config (credentials blanked)</button>' +
        '<span class="muted u-fs12">back it up before big changes; re-enter tokens after an import</span></div>' +
        '<div class="field mt"><label for="import-config">Import a config export</label>' +
        '<textarea id="import-config" rows="6" placeholder="paste the JSON from Download config…"></textarea>' +
        '<div class="hint">Credentials already stored here are kept; a platform with no token is reported so you can add one. Your current config is backed up first.</div></div>' +
        '<div class="actions"><button class="btn sm" id="import-config-btn">Import</button>' +
        '<label class="check u-fs125"><input type="checkbox" id="import-replace"> replace instead of merge</label></div>' +
        '<div class="u-hint" id="import-out"></div></section>';

    document.getElementById("save-settings").addEventListener("click", function () { G.busy(this, saveSettings); });
    document.getElementById("notify-save").addEventListener("click", function () { G.busy(this, saveSettings); });
    document.getElementById("install-sched").addEventListener("click", function () { G.busy(this, installSched); });
    document.getElementById("notify-test").addEventListener("click", notifyTest);
    document.getElementById("n-clear-discord").addEventListener("click", function () { G.busy(this, function () { return clearNotify(["discord"]); }); });
    document.getElementById("n-clear-telegram").addEventListener("click", function () { G.busy(this, function () { return clearNotify(["telegram"]); }); });
    document.getElementById("n-clear-ntfy").addEventListener("click", function () { G.busy(this, function () { return clearNotify(["ntfy"]); }); });
    document.getElementById("n-clear-webhook").addEventListener("click", function () { G.busy(this, function () { return clearNotify(["webhook"]); }); });
    document.getElementById("n-clear-smtp").addEventListener("click", function () { G.busy(this, function () { return clearNotify(["smtp"]); }); });
    document.getElementById("s-apptheme").addEventListener("change", function () {
      G.setTheme(this.value);
    });
    document.getElementById("sessions-refresh").addEventListener("click", function () {
      G.busy(this, loadSessions);    });
    // the export is a file download, not JSON: a plain navigation keeps the
    // session cookie and the CSRF header irrelevant for a GET
    document.getElementById("export-config").addEventListener("click", function () {
      var a = this;
      G.busy(a, function () {
        return fetch("api/config/export", { credentials: "same-origin" })
          .then(function (r) {
            if (!r.ok) throw new Error("export failed (" + r.status + ")");
            return r.blob();
          })
          .then(function (b) {
            var u = URL.createObjectURL(b), link = document.createElement("a");
            link.href = u;
            link.download = "gitsync-config.json";
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(u);
            G.toast("config downloaded — every credential was blanked", "ok");
          })
          .catch(function (e) { G.toast(String(e.message || e), "bad"); });
      });
    });
    document.getElementById("import-config-btn").addEventListener("click", function () {
      var btn = this, out = document.getElementById("import-out");
      var text = document.getElementById("import-config").value;
      if (!text.trim()) { G.toast("paste a config export first", "warn"); return; }
      var replacing = document.getElementById("import-replace").checked;
      G.modalConfirm({
        title: replacing ? "Replace entire config?" : "Import config",
        message: replacing
          ? "This replaces the entire config with the pasted export. Existing platforms and routes not in the paste will be removed. Credentials already stored here are kept when matched, and your current config is backed up first. Continue?"
          : "This merges the pasted config into this installation. " +
            "Credentials already stored here are kept, and your current config " +
            "is backed up first. Continue?",
        confirmText: replacing ? "Replace config" : "Import",
        danger: replacing
      }).then(function (ok) {
        if (!ok) return;
        out.textContent = "importing…";
        G.busy(btn, function () {
          return G.api("POST", "/api/config/import", {
            config: text,
            replace: replacing
          }).then(function (r) {
            var s = r.summary || {};
            var bits = ["imported " + (s.platforms || 0) + " platform(s), " +
                        (s.routes || 0) + " route(s)"];
            if ((s.kept_secrets || []).length) {
              bits.push((s.kept_secrets || []).length + " credential(s) kept from this box");
            }
            if ((s.needs_token || []).length) {
              bits.push("needs a token: " + (s.needs_token || []).join(", "));
            }
            out.textContent = bits.join(" · ");
            G.toast("config imported", "ok");
          }).catch(function (e) {
            out.textContent = "";
            G.toast(G.apiError(e), "bad");
            throw e;
          });
        });
      });
    });
    document.getElementById("sessions-revoke-all").addEventListener("click", signOutEverywhere);
    document.getElementById("pw-save").addEventListener("click", function () { G.busy(this, savePassword); });
    document.getElementById("pw-disable").addEventListener("click", disablePassword);
    document.getElementById("wh-rotate").addEventListener("click", function () { wh("rotate"); });
    document.getElementById("wh-install").addEventListener("click", function () { wh("install"); });
    document.getElementById("wh-stop").addEventListener("click", function () { wh("stop"); });

    window.addEventListener("beforeunload", function (e) {
      var dirty = document.getElementById("settings-dirty");
      if (dirty && !dirty.classList.contains("hide")) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    load();
    loadWebhooks();
    loadScopes();
    loadSessions();
  }

  // ---- sessions ----
  // The cookie is an opaque server-side id, so these rows *are* the live
  // logins — signing one out is instant and cannot be undone by the old
  // cookie being replayed.
  function when(ts) {
    if (!ts) return "—";
    try {
      return G.formatDate(new Date(Number(ts) * 1000).toISOString());
    } catch (e) { return "—"; }
  }

  function uaLabel(ua) {
    ua = String(ua || "");
    var os = /Windows/i.test(ua) ? "Windows"
      : /Android/i.test(ua) ? "Android"
      : /iPhone|iPad|iOS/i.test(ua) ? "iOS"
      : /Mac OS X/i.test(ua) ? "macOS"
      : /Linux/i.test(ua) ? "Linux" : "";
    var br = /Edg\//i.test(ua) ? "Edge"
      : /OPR\//i.test(ua) ? "Opera"
      : /Firefox\//i.test(ua) ? "Firefox"
      : /Chrome\//i.test(ua) ? "Chrome"
      : /Safari\//i.test(ua) ? "Safari"
      : /curl\//i.test(ua) ? "curl" : "";
    if (br && os) return br + " on " + os;
    return br || os || (ua ? ua.slice(0, 40) : "unknown client");
  }

  function loadSessions() {
    var host = document.getElementById("sessions-body");
    if (!host) return Promise.resolve();
    return G.api("GET", "/api/sessions").then(function (d) {
      var rows = d.sessions || [];
      if (!rows.length) {
        host.innerHTML = '<div class="muted">No active sessions.</div>';
        return;
      }
      host.innerHTML = rows.map(function (s) {
        var age = s.last_seen ? Math.max(0, Math.floor(Date.now() / 1000 - Number(s.last_seen))) : null;
        return '<div class="row"><span>' + G.esc(uaLabel(s.ua)) +
          '<span class="mono muted u-fs12"> · ' +
          G.esc(s.ip || "unknown ip") + "</span></span>" +
          '<span class="muted u-fs12" title="signed in ' +
          G.esc(when(s.created)) + '">' +
          (age === null ? "—" : G.esc(G.ago(age))) + "</span></div>";
      }).join("");
    }).catch(function (e) {
      host.innerHTML = G.errorBox(e);
    });
  }

  function signOutEverywhere() {
    return G.modalConfirm({
      title: "Sign out everywhere?",
      message: "Every browser and device signed in with a session cookie will be signed out, including this one. The access token keeps working for scripts.",
      confirmText: "Sign out everywhere",
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      return G.api("POST", "/api/sessions/revoke-all", {})
        .then(function (d) {
          G.toast("signed out " + (d.revoked || 0) + " session(s)", "ok");
          setTimeout(function () { location.href = "index.html"; }, 600);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    });
  }

  function load() {
    G.api("GET", "/api/settings").then(function (d) {
      S = d.settings;
      var scheduleOpts = Object.keys(S.schedules || {}).map(function (k) {
        return { v: k, l: S.schedules[k] };
      });
      document.getElementById("settings-form").innerHTML =
        f("Parallel workers", G.select("s-workers", S.workers, [1, 2, 4, 8]), "repos synced in parallel") +
        f("Mirror mode", G.select("s-mode", S.mode, [{ v: "safe", l: "safe (never delete)" }, { v: "full", l: "full (prunes)" }])) +
        f("Mesh conflicts", G.select("s-conflict", S.mesh_conflict, [{ v: "newest", l: "newest wins" }, { v: "skip", l: "skip (report)" }])) +
        f("Schedule", G.select("s-schedule", S.schedule, scheduleOpts), "Install / Update applies a schedule change to the timer") +
        f("Include forks", '<label class="check"><input type="checkbox" id="s-forks" name="include_forks"' + (S.include_forks ? " checked" : "") + "> Mirror forked repos</label>", "Include repositories you have forked") +
        f("Pause between repos", G.select("s-pace", S.pace || 0, [0, 1, 2, 5, 10]), "Seconds — spare laptop heat / disk") +
        f("Keep free disk", G.select("s-minfree", S.min_free_gb === undefined ? 0.5 : S.min_free_gb,
          [{ v: 0, l: "no guard" }, { v: 0.25, l: "250 MB" }, { v: 0.5, l: "500 MB" },
           { v: 1, l: "1 GB" }, { v: 2, l: "2 GB" }, { v: 5, l: "5 GB" }, { v: 10, l: "10 GB" }]),
          "Refuse to start a sync below this much free space on the mirror disk. A full disk corrupts a half-written mirror.") +
        f("Before sync", '<input type="text" id="s-hookpre" spellcheck="false" placeholder="e.g. /usr/local/bin/wake-nas…" value="' +
          G.esc((S.hooks && S.hooks.pre) || "") + '">',
          "Optional command, run before a real sync. No shell: quote arguments as on a command line. A non-zero exit stops the sync.") +
        f("After sync", '<input type="text" id="s-hookpost" spellcheck="false" placeholder="e.g. /usr/local/bin/notify-nas…" value="' +
          G.esc((S.hooks && S.hooks.post) || "") + '">',
          "Optional command after a real sync. Gets GITSYNC_OK, GITSYNC_FAILED, GITSYNC_PARTIAL, GITSYNC_ELAPSED in its environment.") +
        f("Token warning", G.select("s-warn", S.token_warn_days || 30, [7, 14, 30, 60, 90]), "Days before a credential warns") +
        f("TUI theme", G.select("s-theme", S.theme, (S.themes || [])), "Colours the terminal TUI only") +
        f("Trusted proxies",
          '<input type="text" id="s-proxies" name="trusted_proxies" spellcheck="false" placeholder="e.g. 10.0.0.0/8, 192.168.0.0/16" value="' +
          G.esc((S.trusted_proxies || []).join(", ")) + '">',
          "CIDRs allowed to set X-Forwarded-For / X-Forwarded-Proto. Leave empty unless gitsync sits behind nginx or Caddy — without it, throttling sees the proxy address, not the client.") +
        f("Relax protection", '<label class="check danger-check"><input type="checkbox" id="s-relax" name="relax_protection"' + (S.relax_protection ? " checked" : "") + "> Allow force-push over branch protection</label>", "Advanced: allows overwriting protected branches. Off by default.");
      document.getElementById("sched-status").textContent = S.scheduler || "—";
      document.getElementById("n-on").value = (S.notify && S.notify.on) || "failure";
      var N = S.notify || {};
      document.getElementById("n-tgchat").value = N.telegram_chat_id || "";
      document.getElementById("n-ntfy").value = "";
      document.getElementById("n-ntfytoken").value = "";
      document.getElementById("n-webhook").value = "";
      document.getElementById("n-smtphost").value = N.smtp_host || "";
      document.getElementById("n-smtpport").value = N.smtp_port || 587;
      document.getElementById("n-smtpuser").value = N.smtp_user || "";
      document.getElementById("n-smtppass").value = "";
      document.getElementById("n-smtpfrom").value = N.smtp_from || "";
      document.getElementById("n-smtpto").value = N.smtp_to || "";
      document.getElementById("n-smtptls").checked = N.smtp_tls !== false;
      var nstate = document.getElementById("n-state");
      if (N.problem) {
        nstate.textContent = "⚠ " + N.problem;
        nstate.className = "mt l-bad";
      } else if ((N.channels || []).length) {
        nstate.textContent = "Active: " + N.channels.join(", ");
        nstate.className = "mt l-ok";
      } else {
        nstate.textContent = "No channel configured — nothing is sent.";
        nstate.className = "mt muted";
      }
      document.getElementById("paths").innerHTML =
        "config " + G.esc(S.paths.config) + "<br>mirrors " + G.esc(S.paths.mirror) +
        "<br>log " + G.esc(S.paths.log) + "<br>data " + G.esc(S.paths.data);
      renderSignin(S.auth || {});

      var dirtyPill = document.getElementById("settings-dirty");
      var setDirty = function () {
        if (dirtyPill) dirtyPill.classList.remove("hide");
      };
      var onFormDirty = function (e) {
        if (e && e.target && e.target.id === "s-relax" && e.target.checked) return;
        setDirty();
      };

      var relaxEl = document.getElementById("s-relax");
      if (relaxEl) {
        relaxEl.addEventListener("change", function () {
          if (this.checked) {
            var self = this;
            G.modalConfirm({
              title: "Relax branch protection?",
              message: "Advanced setting: this allows force-pushing over branch protection rules on target platforms. Turning this on can overwrite protected branches.",
              confirmText: "Enable relax protection",
              danger: true
            }).then(function (ok) {
              if (ok) setDirty();
              else self.checked = false;
            });
          }
        });
      }

      var formEl = document.getElementById("settings-form");
      if (formEl && !formEl.dataset.wired) {
        formEl.dataset.wired = "1";
        formEl.addEventListener("change", onFormDirty);
        formEl.addEventListener("input", onFormDirty);
      }
      var notifyEl = document.getElementById("notify-card");
      if (notifyEl && !notifyEl.dataset.wired) {
        notifyEl.dataset.wired = "1";
        notifyEl.addEventListener("change", setDirty);
        notifyEl.addEventListener("input", setDirty);
      }
    }).catch(function (e) {
      document.getElementById("settings-form").innerHTML = G.errorBox(e);
    });
  }

  function renderSignin(auth) {
    var el = document.getElementById("pw-state");
    el.innerHTML = auth.password_set
      ? 'Password sign-in is <span class="ok">on</span> for user ' +
        '<span class="mono">' + G.esc(auth.username) + "</span>."
      : 'Password sign-in is <span class="warn">off</span> — you are using ' +
        "the access token. Set a username &amp; password to enable it.";
    if (auth.password_set && auth.username) {
      document.getElementById("pw-user").value = auth.username;
    }
  }

  function saveSettings() {
    if (!S) { G.toast("settings not loaded — retry", "warn"); return Promise.resolve(); }
    var form = document.getElementById("settings-form");
    if (!document.getElementById("s-workers")) {
      G.toast("settings form not ready — reload the page", "warn");
      return Promise.resolve();
    }
    var body = {
      workers: document.getElementById("s-workers").value,
      mode: document.getElementById("s-mode").value,
      mesh_conflict: document.getElementById("s-conflict").value,
      include_forks: document.getElementById("s-forks").checked,
      pace: document.getElementById("s-pace").value,
      token_warn_days: document.getElementById("s-warn").value,
      theme: document.getElementById("s-theme").value,
      trusted_proxies: document.getElementById("s-proxies").value,
      relax_protection: document.getElementById("s-relax").checked,
      min_free_gb: document.getElementById("s-minfree").value,
      hook_pre: document.getElementById("s-hookpre").value.trim(),
      hook_post: document.getElementById("s-hookpost").value.trim(),
      on: document.getElementById("n-on").value
    };
    var dv = document.getElementById("n-discord").value.trim();
    if (dv) body.discord_webhook = dv;
    var tv = document.getElementById("n-tgtoken").value.trim();
    var cv = document.getElementById("n-tgchat").value.trim();
    if (tv) body.telegram_token = tv;
    if (tv || cv !== ((S.notify && S.notify.telegram_chat_id) || "")) {
      body.telegram_chat_id = cv;
    }
    var nv = document.getElementById("n-ntfy").value.trim();
    if (nv) body.ntfy_url = nv;
    var ntv = document.getElementById("n-ntfytoken").value.trim();
    if (ntv) body.ntfy_token = ntv;
    var wv = document.getElementById("n-webhook").value.trim();
    if (wv) body.webhook_url = wv;
    body.smtp_host = document.getElementById("n-smtphost").value.trim();
    body.smtp_port = document.getElementById("n-smtpport").value;
    body.smtp_user = document.getElementById("n-smtpuser").value.trim();
    body.smtp_from = document.getElementById("n-smtpfrom").value.trim();
    body.smtp_to = document.getElementById("n-smtpto").value.trim();
    body.smtp_tls = document.getElementById("n-smtptls").checked;
    var spv = document.getElementById("n-smtppass").value.trim();
    if (spv) body.smtp_password = spv;
    return G.api("PUT", "/api/settings", body).then(function () {
      G.toast("settings saved", "ok");
      // Save does not persist Schedule; show the value that is actually in
      // effect so a changed dropdown is not reported as saved
      var schedSel = document.getElementById("s-schedule");
      if (schedSel) schedSel.value = S.schedule;
      var dirtyPill = document.getElementById("settings-dirty");
      if (dirtyPill) dirtyPill.classList.add("hide");
      document.getElementById("n-discord").value = "";
      document.getElementById("n-tgtoken").value = "";
      document.getElementById("n-ntfy").value = "";
      document.getElementById("n-ntfytoken").value = "";
      document.getElementById("n-webhook").value = "";
      document.getElementById("n-smtppass").value = "";
      G.refreshStatus();
      load();
    }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  function installSched() {
    var sel = document.getElementById("s-schedule");
    var sched = sel ? sel.value : undefined;
    return G.api("POST", "/api/scheduler/install", sched ? { schedule: sched } : {})
      .then(function (d) {
        G.toast(d.status, d.ok ? "ok" : "warn");
        document.getElementById("sched-status").textContent = d.status;
        if (sched) S.schedule = sched;
        var dirtyPill = document.getElementById("settings-dirty");
        if (dirtyPill) dirtyPill.classList.add("hide");
        G.refreshStatus();
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  function clearNotify(what) {
    return G.modalConfirm({
      title: "Remove notification credentials",
      message: "Remove the stored " + what.join(" + ") + " credentials?",
      confirmText: "Remove",
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      return G.api("PUT", "/api/settings", { clear_notify: what })
        .then(function () { G.toast("removed", "ok"); load(); })
        .catch(function (e) { G.toast(G.apiError(e), "bad"); });
    });
  }

  function notifyTest() {
    return G.api("POST", "/api/notify/test").then(function (d) {
      G.toast(d.message, d.ok ? "ok" : "bad");
    }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  function savePassword() {
    var u = document.getElementById("pw-user").value.trim();
    var p = document.getElementById("pw-pass").value;
    var c = document.getElementById("pw-confirm").value;
    if (!u) return G.toast("enter a username", "warn");
    if (p.length < 8) return G.toast("password must be at least 8 characters", "warn");
    if (p !== c) return G.toast("passwords do not match", "warn");
    return G.api("POST", "/api/auth/password", { username: u, password: p })
      .then(function (d) {
        G.toast(d.message || "password set", "ok");
        document.getElementById("pw-pass").value = "";
        document.getElementById("pw-confirm").value = "";
        load();
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  function disablePassword() {
    return G.modalConfirm({
      title: "Disable password sign-in",
      message: "Disable password sign-in? The access token will be the only way in.",
      confirmText: "Disable Password",
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      return G.api("POST", "/api/auth/password", { disable: true })
        .then(function (d) { G.toast(d.message || "disabled", "ok"); load(); })
        .catch(function (e) { G.toast(G.apiError(e), "bad"); });
    });
  }

  function wh(action) {
    return G.api("POST", "/api/webhooks", { action: action }).then(function (d) {
      G.toast(d.note || d.status || action, d.ok ? "ok" : "warn");
      loadWebhooks();
    }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  function loadWebhooks() {
    G.api("GET", "/api/webhooks").then(function (d) {
      var eps = (d.endpoints || []).map(function (e) {
        return "<div>http://&lt;this-box&gt;:8791" + G.esc(e.path) +
          " <span class='muted'>(" + G.esc(e.type) + ")</span></div>";
      }).join("");
      document.getElementById("wh-status").innerHTML =
        "secret: " + (d.secret_set ? '<span class="ok">set</span>' : '<span class="warn">not set</span>') +
        " · receiver: " + (d.active ? '<span class="ok">live</span>' : '<span class="muted">not running</span>') +
        (eps ? '<div class="mt">' + eps + "</div>" : "");
    }).catch(function () {});
  }

  function loadScopes() {
    G.api("GET", "/api/scopes").then(function (d) {
      document.getElementById("scopes-body").innerHTML = (d.scopes || []).map(function (g) {
        var scopes = (g.scopes || []).map(function (s) {
          return '<div class="mono muted">· ' + G.esc(s.scope) + " — " + G.esc(s.why) + "</div>";
        }).join("");
        return '<div class="mb"><strong>' + G.esc(g.title) + "</strong> " +
          '<span class="badge muted">min: ' + G.esc(g.minimum) + "</span>" +
          (g.env ? ' <span class="badge muted">env ' + G.esc(g.env) + "</span>" : "") +
          (g.token_url ? '<div class="muted u-fs12">create at ' + G.esc(g.token_url) + "</div>" : "") +
          scopes + "</div>";
      }).join("");
    }).catch(function (e) {
      document.getElementById("scopes-body").innerHTML = G.errorBox(e);
    });
  }

  G.mount("settings", render);
})();
