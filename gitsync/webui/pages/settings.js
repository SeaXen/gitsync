/* Settings & Maintenance workspace — tabbed General & Schedule, Notifications,
   Security & Access, and Maintenance & Recovery (mounts "settings" and "tools"). */
(function () {
  var G = window.Gitsync;

  function f(label, inner, hint) { return G.field(label, inner, hint); }

  function renderWorkspace(main, initialTab) {
    var curTab = initialTab || "general";
    var S = null;

    main.innerHTML =
      G.bar("Settings", "", "", null, false, "set-subtabs", "set-actions") +
      '<div id="set-body" class="stack"></div>';

    function drawTabs() {
      G.subtabs(document.getElementById("set-subtabs"), [
        { id: "general", label: "General & Schedule", icon: "settings" },
        { id: "notifications", label: "Notifications", icon: "info" },
        { id: "security", label: "Security & Access", icon: "shield" },
        { id: "maintenance", label: "Maintenance", icon: "tools" }
      ], curTab, function (id) {
        if (id === curTab) return;
        var dirty = document.getElementById("settings-dirty");
        var switchTab = function () {
          curTab = id;
          if (history.replaceState) {
            var hash = id === "general" ? "" : "#" + id;
            history.replaceState(null, "", (location.pathname || "settings.html") + hash);
          }
          drawTabs();
          mountTab();
        };
        if (curTab === "general" && dirty && !dirty.classList.contains("hide")) {
          G.modalConfirm({
            title: "Discard unsaved changes?",
            message: "You have unsaved changes in General & Schedule. Switch tabs and discard them?",
            confirmText: "Discard",
            danger: true
          }).then(function (ok) { if (ok) switchTab(); });
          return;
        }
        switchTab();
      });
    }

    function mountTab() {
      var body = document.getElementById("set-body");
      body.innerHTML = "";
      if (curTab === "maintenance" && window.GitsyncToolsTab) {
        window.GitsyncToolsTab.render(body);
      } else if (curTab === "notifications") {
        renderNotifications(body);
      } else if (curTab === "security") {
        renderSecurity(body);
      } else {
        renderGeneral(body);
      }
    }

    // ---- Tab 1: General & Schedule ----
    function renderGeneral(host) {
      host.innerHTML =
        '<section class="card">' +
          '<div class="card-head">' +
            '<div><h2 class="card-title">Sync options &amp; schedule ' +
              '<span class="chip warn hide u-fs11" id="settings-dirty">Unsaved changes</span></h2>' +
              '<div class="muted u-fs12 u-mt2" id="sched-status">Loading…</div></div>' +
            '<div class="actions">' +
              '<button class="btn sm" id="install-sched" type="button">Reinstall timer</button>' +
              '<button class="btn sm primary" id="save-settings" type="button">Save &amp; apply</button>' +
            '</div>' +
          '</div>' +
          '<div class="form-grid-3" id="settings-form">' + G.loading() + '</div>' +
        '</section>' +
        '<div class="split-2">' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Appearance</h2></div>' +
            f("Web UI theme",
              G.select("s-apptheme", G.theme(), [
                { v: "auto", l: "Auto — follow system" },
                { v: "light", l: "Light" },
                { v: "dark", l: "Dark" }
              ]),
              "Saved in this browser only") +
          '</section>' +
          '<section class="card"><div class="card-head"><h2 class="card-title">Data paths</h2></div>' +
            '<dl class="kv" id="paths"><dt>status</dt><dd>Loading…</dd></dl>' +
          '</section>' +
        '</div>';

      host.querySelector("#s-apptheme").addEventListener("change", function () {
        G.setTheme(this.value);
      });
      host.querySelector("#save-settings").addEventListener("click", function () {
        G.busy(this, function () { return saveGeneral(host); });
      });
      host.querySelector("#install-sched").addEventListener("click", function () {
        G.busy(this, function () { return installSched(host); });
      });
      loadGeneral(host);
    }

    function loadGeneral(host) {
      return Promise.all([
        G.api("GET", "/api/settings"),
        G.api("GET", "/api/routes").catch(function () { return { routes: [] }; })
      ]).then(function (res) {
        var d = res[0], routes = (res[1] && res[1].routes) || [];
        S = d.settings;
        var curModeVal = (S.mode === "full" && S.auto_prune) ? "full_prune" : (S.mode || "safe");
        var overrides = routes.filter(function (r) {
          return r.mode || r.schedule || r.workers || r.mesh_conflict || r.auto_prune !== null && r.auto_prune !== undefined || r.include_forks !== null && r.include_forks !== undefined;
        }).map(function (r) { return r.name; });
        var scheduleOpts = Object.keys(S.schedules || {}).map(function (k) {
          return { v: k, l: S.schedules[k] };
        });
        var formEl = host.querySelector("#settings-form");
        if (!formEl) return;
        formEl.innerHTML =
          '<div class="form-section-title">Schedule &amp; sync behavior</div>' +
          f("Schedule", G.select("s-schedule", S.schedule, scheduleOpts),
            "How often automatic background sync runs") +
          f("Sync & delete mode", G.select("s-mode", curModeVal, [
            { v: "safe", l: "Safe backup (never deletes)" },
            { v: "full", l: "Branches & tags (keeps whole repos)" },
            { v: "full_prune", l: "Full 1:1 (deletes removed repos too)" }
          ]), curModeVal === "full_prune" ? "Auto-deletes repos missing from source on targets" : "Controls what gets overwritten or deleted on targets") +
          f("Two-way conflicts", G.select("s-conflict", S.mesh_conflict, [
            { v: "skip", l: "Skip & report (safe)" },
            { v: "newest", l: "Newest commit wins" }
          ]), "Only applies when using a two-way mesh route") +
          f("Parallel workers", G.select("s-workers", S.workers, [1, 2, 4, 8]), "How many repos sync at the same time") +
          f("Delay between repos (sec)", G.select("s-pace", S.pace || 0, [0, 1, 2, 5, 10]),
            "Pause between repos to reduce disk, network, or CPU load") +
          f("Minimum free disk", G.select("s-minfree", S.min_free_gb === undefined ? 0.5 : S.min_free_gb,
            [{ v: 0, l: "No guard" }, { v: 0.25, l: "250 MB" }, { v: 0.5, l: "500 MB" },
             { v: 1, l: "1 GB" }, { v: 2, l: "2 GB" }, { v: 5, l: "5 GB" }, { v: 10, l: "10 GB" }]),
            "Stops sync before filling your disk") +
          '<div class="form-section-title">Tokens, security &amp; TUI</div>' +
          f("Token expiry warning", G.select("s-warn", S.token_warn_days || 30, [7, 14, 30, 60, 90]), "Warn this many days before a token expires") +
          f("TUI theme", G.select("s-theme", S.theme, (S.themes || [])), "Color theme for terminal TUI") +
          f("Trusted proxies", '<input type="text" id="s-proxies" name="trusted_proxies" spellcheck="false" placeholder="10.0.0.0/8, 192.168.0.0/16" value="' +
            G.esc((S.trusted_proxies || []).join(", ")) + '">', "CIDRs trusted when running behind a reverse proxy") +
          '<div class="form-section-title">Hooks &amp; route scope</div>' +
          f("Before sync command", '<input type="text" id="s-hookpre" spellcheck="false" readonly placeholder="Configured in config.json" value="' +
            G.esc((S.hooks && S.hooks.pre) || "") + '">', "Read-only in Web UI for security — edit config.json or use CLI") +
          f("After sync command", '<input type="text" id="s-hookpost" spellcheck="false" readonly placeholder="Configured in config.json" value="' +
            G.esc((S.hooks && S.hooks.post) || "") + '">', "Read-only in Web UI for security — runs with GITSYNC_OK / FAILED / ELAPSED") +
          '<div class="field"><label>Scope &amp; route control</label><div class="check-group">' +
            '<label class="check"><input type="checkbox" id="s-apply-routes"' + (routes.length ? " checked" : "") + "> Apply these settings to all existing routes</label>" +
            '<label class="check"><input type="checkbox" id="s-forks" name="include_forks"' + (S.include_forks ? " checked" : "") + "> Mirror forked repositories (include forks)</label>" +
            '<label class="check danger-check"><input type="checkbox" id="s-relax" name="relax_protection"' + (S.relax_protection ? " checked" : "") + "> Allow force-push over branch protection</label>" +
          '</div>' + (overrides.length ? '<div class="inline-warn">Overridden in route: ' + G.esc(overrides.join(", ")) + " (saving with Apply replaces those)</div>" : "") + "</div>";

        var cleanSched = String(S.scheduler || "—").replace(/,\s*next\s+.*$/i, "").replace(/\btimer:\s*/i, "").trim();
        host.querySelector("#sched-status").textContent = "Timer: " + cleanSched +
          (S.next_run && cleanSched.indexOf(S.next_run) === -1 ? " · next " + S.next_run : "");
        host.querySelector("#paths").innerHTML =
          "<dt>config</dt><dd>" + G.esc(S.paths.config) + "</dd>" +
          "<dt>mirrors</dt><dd>" + G.esc(S.paths.mirror) + "</dd>" +
          "<dt>log</dt><dd>" + G.esc(S.paths.log) + "</dd>" +
          "<dt>data</dt><dd>" + G.esc(S.paths.data) + "</dd>";

        var dirtyPill = host.querySelector("#settings-dirty");
        function setDirty() { if (dirtyPill) dirtyPill.classList.remove("hide"); }
        formEl.dataset.prevMode = curModeVal;
        formEl.dataset.otherDirty = "";
        if (!formEl.dataset.wired) {
          formEl.dataset.wired = "1";
          formEl.addEventListener("change", function (e) {
            if (e && e.target && (e.target.id === "s-relax" || e.target.id === "s-mode")) return;
            formEl.dataset.otherDirty = "1";
            setDirty();
          });
          formEl.addEventListener("input", function (e) {
            if (e && e.target && e.target.id === "s-relax") return;
            formEl.dataset.otherDirty = "1";
            setDirty();
          });
        }

        var modeEl = host.querySelector("#s-mode");
        if (modeEl) {
          modeEl.addEventListener("change", function () {
            if (this.value !== "full_prune") {
              formEl.dataset.prevMode = this.value;
              formEl.dataset.otherDirty = "1";
              setDirty();
              return;
            }
            var self = this;
            var fallback = formEl.dataset.prevMode || "safe";
            G.modalConfirm({
              title: "Enable Full 1:1 auto-delete?",
              message: "When you delete a repository from your source account, subsequent syncs will automatically delete it from one-way backup targets too (keeps source forks safe, and refuses if the source looks empty).",
              confirmText: "Enable Full 1:1",
              danger: true
            }).then(function (ok) {
              if (ok) { formEl.dataset.prevMode = "full_prune"; formEl.dataset.otherDirty = "1"; setDirty(); }
              else self.value = fallback;
            });
          });
        }

        var relaxEl = host.querySelector("#s-relax");
        if (relaxEl) {
          relaxEl.addEventListener("change", function () {
            if (!this.checked) {
              if (S && S.relax_protection) setDirty();
              else if (!formEl.dataset.otherDirty && dirtyPill) dirtyPill.classList.add("hide");
              return;
            }
            var self = this;
            G.modalConfirm({
              title: "Allow overwriting protected branches?",
              message: "Advanced setting: allows force-pushing over branch protection rules on targets.",
              confirmText: "Enable",
              danger: true
            }).then(function (ok) {
              if (ok) setDirty();
              else self.checked = false;
            });
          });
        }
      }).catch(function (e) {
        var fEl = host.querySelector("#settings-form");
        if (fEl) fEl.innerHTML = G.errorBox(e);
      });
    }

    function saveGeneral(host) {
      if (!S) return Promise.resolve();
      var newSched = host.querySelector("#s-schedule").value;
      var schedChanged = newSched !== S.schedule;
      var modeSel = host.querySelector("#s-mode").value;
      var realMode = modeSel === "full_prune" ? "full" : modeSel;
      var autoPrune = modeSel === "full_prune";
      var body = {
        schedule: newSched,
        workers: host.querySelector("#s-workers").value,
        mode: realMode,
        auto_prune: autoPrune,
        apply_to_routes: host.querySelector("#s-apply-routes") ? host.querySelector("#s-apply-routes").checked : false,
        mesh_conflict: host.querySelector("#s-conflict").value,
        include_forks: host.querySelector("#s-forks").checked,
        pace: host.querySelector("#s-pace").value,
        token_warn_days: host.querySelector("#s-warn").value,
        theme: host.querySelector("#s-theme").value,
        trusted_proxies: host.querySelector("#s-proxies").value,
        relax_protection: host.querySelector("#s-relax").checked,
        min_free_gb: host.querySelector("#s-minfree").value
      };
      var hp = host.querySelector("#s-hookpre"), hq = host.querySelector("#s-hookpost");
      if (hp && hp.value.trim() !== ((S.hooks && S.hooks.pre) || "").trim()) body.hook_pre = hp.value.trim();
      if (hq && hq.value.trim() !== ((S.hooks && S.hooks.post) || "").trim()) body.hook_post = hq.value.trim();
      return G.api("PUT", "/api/settings", body).then(function () {
        if (schedChanged) {
          return G.api("POST", "/api/scheduler/install", { schedule: newSched });
        }
        return null;
      }).then(function (schedRes) {
        var msg = schedRes ? ("Settings saved · " + schedRes.status) : "Settings saved";
        G.toast(msg, schedRes && !schedRes.ok ? "warn" : "ok");
        var dirtyPill = host.querySelector("#settings-dirty");
        if (dirtyPill) dirtyPill.classList.add("hide");
        G.refreshStatus();
        return loadGeneral(host);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function installSched(host) {
      var sel = host.querySelector("#s-schedule");
      var sched = sel ? sel.value : undefined;
      return G.api("POST", "/api/scheduler/install", sched ? { schedule: sched } : {})
        .then(function (d) {
          G.toast(d.status, d.ok ? "ok" : "warn");
          if (sched && S) S.schedule = sched;
          var dirtyPill = host.querySelector("#settings-dirty");
          if (dirtyPill) dirtyPill.classList.add("hide");
          G.refreshStatus();
          return loadGeneral(host);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    // ---- Tab 2: Notifications ----
    function renderNotifications(host) {
      host.innerHTML =
        '<section class="card" id="notify-card">' +
          '<div class="card-head">' +
            '<div><h2 class="card-title">Notification channels ' +
            '<span class="muted u-fs12" id="n-state">Loading…</span></h2></div>' +
            '<div class="actions">' +
              '<div class="inline-field" title="Routes can override this in Sync & Routes → Edit">' +
                '<label for="n-on">Trigger</label>' +
                G.select("n-on", "failure", ["failure", "success", "always", "never"]) +
              '</div>' +
              '<button class="btn sm" id="notify-test" type="button">Send test</button>' +
              '<button class="btn sm primary" id="notify-save" type="button">Save notifications</button>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<div class="split-2">' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Discord</h2><span id="n-b-discord"></span></div>' +
            f("Discord webhook URL", '<input type="password" id="n-discord" autocomplete="off" spellcheck="false" placeholder="Leave blank to keep stored URL">') +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Slack</h2><span id="n-b-slack"></span></div>' +
            f("Slack webhook URL", '<input type="password" id="n-slack" autocomplete="off" spellcheck="false" placeholder="https://hooks.slack.com/services/...">') +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Telegram</h2><span id="n-b-telegram"></span></div>' +
            '<div class="form-grid">' +
              f("Bot token", '<input type="password" id="n-tgtoken" autocomplete="off" spellcheck="false" placeholder="Leave blank to keep stored token">') +
              f("Chat ID", '<input type="text" id="n-tgchat" placeholder="Required with token">') +
            '</div>' +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">ntfy Push</h2><span id="n-b-ntfy"></span></div>' +
            '<div class="form-grid">' +
              f("Topic URL", '<input type="password" id="n-ntfy" autocomplete="off" spellcheck="false" placeholder="https://ntfy.sh/my-topic">') +
              f("Access token (optional)", '<input type="password" id="n-ntfytoken" autocomplete="off" spellcheck="false" placeholder="For protected topics">') +
            '</div>' +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Generic Webhook</h2><span id="n-b-webhook"></span></div>' +
            f("Webhook URL", '<input type="password" id="n-webhook" autocomplete="off" spellcheck="false" placeholder="https://example.com/hooks/gitsync">') +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2 class="card-title">Filter notifications (optional)</h2></div>' +
            '<div class="form-grid">' +
              '<div class="field"><label>Events (blank = all)</label><div class="check-group">' +
                '<label class="check"><input type="checkbox" class="n-ev" value="updated"> Updated</label>' +
                '<label class="check"><input type="checkbox" class="n-ev" value="diverged"> Diverged</label>' +
                '<label class="check"><input type="checkbox" class="n-ev" value="error"> Error</label>' +
              '</div></div>' +
              f("Repositories (optional)", '<input type="text" id="n-repos" spellcheck="false" placeholder="e.g. gitsync,notes">', "Comma-separated repo names (blank = all)") +
            '</div>' +
          '</section>' +
        '</div>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Email (SMTP)</h2><span id="n-b-smtp"></span></div>' +
          '<div class="form-grid-3">' +
            f("SMTP host", '<input type="text" id="n-smtphost" spellcheck="false" placeholder="smtp.example.com">') +
            f("Port", '<input type="number" id="n-smtpport" value="587" min="1" max="65535" inputmode="numeric">') +
            f("Username", '<input type="text" id="n-smtpuser" autocomplete="off" spellcheck="false">') +
            f("Password", '<input type="password" id="n-smtppass" autocomplete="off" spellcheck="false" placeholder="Leave blank to keep">') +
            f("From", '<input type="text" id="n-smtpfrom" spellcheck="false" placeholder="gitsync@example.com">') +
            f("To", '<input type="text" id="n-smtpto" spellcheck="false" placeholder="you@example.com">') +
          '</div>' +
          '<label class="check"><input type="checkbox" id="n-smtptls"> Use STARTTLS</label>' +
        '</section>';

      host.querySelector("#notify-save").addEventListener("click", function () {
        G.busy(this, function () { return saveNotify(host); });
      });
      host.querySelector("#notify-test").addEventListener("click", function () {
        G.busy(this, function () {
          return G.api("POST", "/api/notify/test").then(function (d) {
            G.toast(d.message, d.ok ? "ok" : "bad");
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });
      loadNotify(host);
    }

    function channelStatus(el, active, key) {
      if (!el) return;
      el.innerHTML = active
        ? '<span class="badge ok">configured</span> <button type="button" class="btn sm danger" data-clear-ch="' + key + '">Clear</button>'
        : '<span class="badge muted">not set</span>';
    }

    function loadNotify(host) {
      return G.api("GET", "/api/settings").then(function (d) {
        S = d.settings;
        var N = S.notify || {};
        host.querySelector("#n-on").value = N.on || "failure";
        host.querySelector("#n-tgchat").value = N.telegram_chat_id || "";
        host.querySelector("#n-smtphost").value = N.smtp_host || "";
        host.querySelector("#n-smtpport").value = N.smtp_port || 587;
        host.querySelector("#n-smtpuser").value = N.smtp_user || "";
        host.querySelector("#n-smtpfrom").value = N.smtp_from || "";
        host.querySelector("#n-smtpto").value = N.smtp_to || "";
        host.querySelector("#n-smtptls").checked = N.smtp_tls !== false;
        ["#n-discord", "#n-slack", "#n-tgtoken", "#n-ntfy", "#n-ntfytoken", "#n-webhook", "#n-smtppass"].forEach(function (sel) {
          var el = host.querySelector(sel); if (el) el.value = "";
        });
        var evSet = {};
        (N.events || []).forEach(function (e) { evSet[e] = true; });
        host.querySelectorAll(".n-ev").forEach(function (c) { c.checked = !!evSet[c.value]; });
        var nr = host.querySelector("#n-repos");
        if (nr) nr.value = (N.repos || []).join(", ");

        var st = host.querySelector("#n-state");
        if (N.problem) { st.textContent = "· " + N.problem; st.className = "u-fs12 bad"; }
        else if ((N.channels || []).length) { st.textContent = "· Active: " + N.channels.join(", "); st.className = "u-fs12 ok"; }
        else { st.textContent = "· No channel set"; st.className = "muted u-fs12"; }

        channelStatus(host.querySelector("#n-b-discord"), N.discord_set, "discord");
        channelStatus(host.querySelector("#n-b-slack"), N.slack_set, "slack");
        channelStatus(host.querySelector("#n-b-telegram"), N.telegram_set, "telegram");
        channelStatus(host.querySelector("#n-b-ntfy"), N.ntfy_set, "ntfy");
        channelStatus(host.querySelector("#n-b-webhook"), N.webhook_set, "webhook");
        channelStatus(host.querySelector("#n-b-smtp"), N.smtp_set, "smtp");

        host.querySelectorAll("[data-clear-ch]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var ch = btn.getAttribute("data-clear-ch");
            G.modalConfirm({
              title: "Clear " + ch + " credentials",
              message: "Remove stored " + ch + " notification settings?",
              confirmText: "Remove",
              danger: true
            }).then(function (ok) {
              if (!ok) return;
              G.api("PUT", "/api/settings", { clear_notify: [ch] })
                .then(function () { G.toast(ch + " cleared", "ok"); loadNotify(host); })
                .catch(function (e) { G.toast(G.apiError(e), "bad"); });
            });
          });
        });
      }).catch(function (e) {
        var st = host.querySelector("#n-state");
        if (st) { st.textContent = "· Failed to load: " + G.apiError(e); st.className = "u-fs12 bad"; }
        G.toast(G.apiError(e), "bad");
      });
    }

    function saveNotify(host) {
      if (!S) return Promise.resolve();
      var body = {
        on: host.querySelector("#n-on").value,
        smtp_host: host.querySelector("#n-smtphost").value.trim(),
        smtp_port: host.querySelector("#n-smtpport").value,
        smtp_user: host.querySelector("#n-smtpuser").value.trim(),
        smtp_from: host.querySelector("#n-smtpfrom").value.trim(),
        smtp_to: host.querySelector("#n-smtpto").value.trim(),
        smtp_tls: host.querySelector("#n-smtptls").checked
      };
      var dv = host.querySelector("#n-discord").value.trim();
      if (dv) body.discord_webhook = dv;
      var sv = host.querySelector("#n-slack").value.trim();
      if (sv) body.slack_webhook = sv;
      body.notify_events = Array.prototype.slice.call(host.querySelectorAll(".n-ev:checked")).map(function (c) { return c.value; });
      body.notify_repos = host.querySelector("#n-repos").value.trim();
      var tv = host.querySelector("#n-tgtoken").value.trim();
      var cv = host.querySelector("#n-tgchat").value.trim();
      if (tv) body.telegram_token = tv;
      if (tv || cv !== ((S.notify && S.notify.telegram_chat_id) || "")) body.telegram_chat_id = cv;
      var nv = host.querySelector("#n-ntfy").value.trim();
      if (nv) body.ntfy_url = nv;
      var ntv = host.querySelector("#n-ntfytoken").value.trim();
      if (ntv) body.ntfy_token = ntv;
      var wv = host.querySelector("#n-webhook").value.trim();
      if (wv) body.webhook_url = wv;
      var spv = host.querySelector("#n-smtppass").value.trim();
      if (spv) body.smtp_password = spv;

      return G.api("PUT", "/api/settings", body).then(function () {
        G.toast("Notifications saved", "ok");
        return loadNotify(host);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    // ---- Tab 3: Security & Access ----
    function renderSecurity(host) {
      host.innerHTML =
        '<section class="card">' +
          '<div class="card-head">' +
            '<div><h2 class="card-title">Password sign-in ' +
            '<span class="muted u-fs12" id="pw-state">Loading…</span></h2></div>' +
            '<div class="actions">' +
              '<button class="btn sm danger" id="pw-disable" type="button">Disable password</button>' +
              '<button class="btn sm primary" id="pw-save" type="button">Set password</button>' +
            '</div>' +
          '</div>' +
          '<div class="form-grid-3">' +
            f("Username", '<input type="text" id="pw-user" name="username" autocomplete="username" spellcheck="false" placeholder="admin">') +
            f("New password", '<input type="password" id="pw-pass" name="new_password" autocomplete="new-password" spellcheck="false" placeholder="At least 8 characters">') +
            f("Confirm password", '<input type="password" id="pw-confirm" name="confirm_password" autocomplete="new-password" spellcheck="false" placeholder="Repeat password">') +
          '</div>' +
        '</section>' +

        '<div class="split-2">' +
          '<section class="card">' +
            '<div class="card-head">' +
              '<h2 class="card-title">Active browser sessions</h2>' +
              '<div class="actions">' +
                '<button class="btn sm" id="sessions-refresh" type="button">' + G.I.refresh + '<span>Refresh</span></button>' +
                '<button class="btn sm danger" id="sessions-revoke-all" type="button">Sign out everywhere</button>' +
              '</div>' +
            '</div>' +
            '<div id="sessions-body" class="stack">' + G.loading() + '</div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-head">' +
              '<h2 class="card-title">Webhook receiver</h2>' +
              '<div class="actions">' +
                '<button class="btn sm" id="wh-rotate" type="button">Rotate secret</button>' +
                '<button class="btn sm" id="wh-install" type="button">Install service</button>' +
                '<button class="btn sm danger" id="wh-stop" type="button">Stop</button>' +
              '</div>' +
            '</div>' +
            '<div class="mono u-fs125" id="wh-status">—</div>' +
          '</section>' +
        '</div>' +

        '<section class="card" id="scopes" tabindex="-1">' +
          '<div class="card-head"><h2 class="card-title">Required token scopes</h2></div>' +
          '<div id="scopes-body">' + G.loading() + '</div>' +
        '</section>';

      host.querySelector("#pw-save").addEventListener("click", function () { G.busy(this, function () { return savePassword(host); }); });
      host.querySelector("#pw-disable").addEventListener("click", function () { disablePassword(host); });
      host.querySelector("#sessions-refresh").addEventListener("click", function () { G.busy(this, function () { return loadSessions(host); }); });
      host.querySelector("#sessions-revoke-all").addEventListener("click", signOutEverywhere);
      host.querySelector("#wh-rotate").addEventListener("click", function () {
        var btn = this;
        G.modalConfirm({
          title: "Rotate webhook secret?",
          message: "Existing forge webhooks using the old secret will fail verification until updated.",
          confirmText: "Rotate secret",
          danger: true
        }).then(function (ok) { if (ok) G.busy(btn, function () { return wh(host, "rotate"); }); });
      });
      host.querySelector("#wh-install").addEventListener("click", function () {
        var btn = this;
        G.busy(btn, function () { return wh(host, "install"); });
      });
      host.querySelector("#wh-stop").addEventListener("click", function () {
        var btn = this;
        G.modalConfirm({
          title: "Stop webhook receiver?",
          message: "Incoming push webhooks will not trigger syncs until the service is started again.",
          confirmText: "Stop receiver",
          danger: true
        }).then(function (ok) { if (ok) G.busy(btn, function () { return wh(host, "stop"); }); });
      });

      G.api("GET", "/api/settings").then(function (d) {
        var auth = (d.settings || {}).auth || {};
        var el = host.querySelector("#pw-state");
        el.innerHTML = auth.password_set
          ? 'Enabled for user <span class="mono">' + G.esc(auth.username) + "</span>"
          : "Disabled — signing in with access token.";
        if (auth.password_set && auth.username) host.querySelector("#pw-user").value = auth.username;
      }).catch(function () {});

      loadSessions(host);
      loadWebhooks(host);
      loadScopes(host);
    }

    function uaLabel(ua) {
      ua = String(ua || "");
      var os = /Windows/i.test(ua) ? "Windows" : /Android/i.test(ua) ? "Android"
        : /iPhone|iPad|iOS/i.test(ua) ? "iOS" : /Mac OS X/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "";
      var br = /Edg\//i.test(ua) ? "Edge" : /OPR\//i.test(ua) ? "Opera"
        : /Firefox\//i.test(ua) ? "Firefox" : /Chrome\//i.test(ua) ? "Chrome"
        : /Safari\//i.test(ua) ? "Safari" : /curl\//i.test(ua) ? "curl" : "";
      return (br && os) ? (br + " on " + os) : (br || os || (ua ? ua.slice(0, 40) : "Unknown client"));
    }

    function loadSessions(host) {
      var box = host.querySelector("#sessions-body");
      if (!box) return Promise.resolve();
      return G.api("GET", "/api/sessions").then(function (d) {
        var rows = d.sessions || [];
        if (!rows.length) { box.innerHTML = '<div class="muted">No active sessions.</div>'; return; }
        box.innerHTML = '<div class="list-rows">' + rows.map(function (s) {
          var age = s.last_seen ? Math.max(0, Math.floor(Date.now() / 1000 - Number(s.last_seen))) : null;
          return '<div class="row list-row"><span>' + G.esc(uaLabel(s.ua)) +
            ' <span class="mono muted u-fs12">· ' + G.esc(s.ip || "unknown IP") + "</span></span>" +
            '<span class="muted u-fs12">' + (age === null ? "—" : G.esc(G.ago(age))) + "</span></div>";
        }).join("") + "</div>";
      }).catch(function (e) { box.innerHTML = G.errorBox(e); });
    }

    function signOutEverywhere() {
      G.modalConfirm({
        title: "Sign out everywhere?",
        message: "Every browser session will be signed out, including this one. Your CLI/API access token remains valid.",
        confirmText: "Sign out everywhere",
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        G.api("POST", "/api/sessions/revoke-all", {}).then(function (d) {
          G.toast("Signed out " + (d.revoked || 0) + " session(s)", "ok");
          setTimeout(function () { location.href = "index.html"; }, 500);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    }

    function savePassword(host) {
      var u = host.querySelector("#pw-user").value.trim();
      var p = host.querySelector("#pw-pass").value;
      var c = host.querySelector("#pw-confirm").value;
      if (!u) { G.toast("Enter a username", "warn"); return Promise.resolve(); }
      if (p.length < 8) { G.toast("Password must be at least 8 characters", "warn"); return Promise.resolve(); }
      if (p !== c) { G.toast("Passwords do not match", "warn"); return Promise.resolve(); }
      return G.api("POST", "/api/auth/password", { username: u, password: p }).then(function (d) {
        G.toast(d.message || "Password updated", "ok");
        host.querySelector("#pw-pass").value = "";
        host.querySelector("#pw-confirm").value = "";
        renderSecurity(host);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function disablePassword(host) {
      G.modalConfirm({
        title: "Disable password sign-in?",
        message: "Your access token will become the only way to sign in.",
        confirmText: "Disable password",
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        G.api("POST", "/api/auth/password", { disable: true }).then(function (d) {
          G.toast(d.message || "Password disabled", "ok");
          renderSecurity(host);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    }

    function wh(host, action) {
      return G.api("POST", "/api/webhooks", { action: action }).then(function (d) {
        G.toast(d.note || d.status || action, d.ok ? "ok" : "warn");
        return loadWebhooks(host);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function loadWebhooks(host) {
      return G.api("GET", "/api/webhooks").then(function (d) {
        var eps = (d.endpoints || []).map(function (e) {
          return "<div>http://&lt;this-host&gt;:" + (d.port || 8791) + G.esc(e.path) +
            ' <span class="muted">(' + G.esc(e.type) + ")</span></div>";
        }).join("");
        var ws = host.querySelector("#wh-status");
        if (ws) {
          ws.innerHTML =
            "Secret: " + (d.secret_set ? '<span class="ok">set</span>' : '<span class="warn">not set</span>') +
            " · Service: " + (d.active ? '<span class="ok">live</span>' : '<span class="muted">stopped</span>') +
            (eps ? '<div class="mt">' + eps + "</div>" : "");
        }
      }).catch(function (e) {
        var ws = host.querySelector("#wh-status");
        if (ws) ws.textContent = "Failed to load webhook status: " + G.apiError(e);
        G.toast(G.apiError(e), "bad");
      });
    }

    function loadScopes(host) {
      G.api("GET", "/api/scopes").then(function (d) {
        var sb = host.querySelector("#scopes-body");
        if (!sb) return;
        sb.innerHTML = (d.scopes || []).map(function (g) {
          var scopes = (g.scopes || []).map(function (s) {
            return '<div class="mono muted u-fs12">· ' + G.esc(s.scope) + " — " + G.esc(s.why) + "</div>";
          }).join("");
          return '<div class="mb"><strong>' + G.esc(g.title) + "</strong> " +
            '<span class="badge muted">min: ' + G.esc(g.minimum) + "</span>" +
            (g.env ? ' <span class="badge muted">' + G.esc(g.env) + "</span>" : "") +
            (g.token_url ? '<div class="muted u-fs12">' + G.esc(g.token_url) + "</div>" : "") +
            scopes + "</div>";
        }).join("");
      }).catch(function (e) {
        var sb = host.querySelector("#scopes-body");
        if (sb) sb.innerHTML = G.errorBox(e);
      });
    }

    window.addEventListener("beforeunload", function (e) {
      var dirty = document.getElementById("settings-dirty");
      if (dirty && !dirty.classList.contains("hide")) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    drawTabs();
    mountTab();
  }

  G.mount("settings", function (main) {
    var h = location.hash;
    var tab = (h === "#scopes" || h === "#security") ? "security"
      : (h === "#notifications" ? "notifications"
      : (h === "#maintenance" ? "maintenance" : "general"));
    renderWorkspace(main, tab);
  });
  G.mount("tools", function (main) { renderWorkspace(main, "maintenance"); });
})();
