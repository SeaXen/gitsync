/* Overview — dedicated onboarding when unconfigured; 4-stat health strip,
   actionable alerts, sites + routes summary, and recent activity when ready. */
(function () {
  var G = window.Gitsync;

  var WIZ = { plats: null, routes: null, hasRunnableRoutes: null, started: false, forceShow: false };
  var TYPES = ["github", "gitlab", "forgejo", "gitea", "bitbucket", "local"];
  var DEFAULT_URLS = {
    github: "https://github.com",
    gitlab: "https://gitlab.com",
    forgejo: "https://codeberg.org",
    gitea: "https://gitea.example.com",
    bitbucket: "https://bitbucket.org"
  };

  var _platTimer = null;
  var lastStatus = null;

  function lineHtml(line, cls) {
    return '<div class="' + cls + '">' + G.esc(line) + "</div>";
  }

  function attachSync(jobId) {
    var card = document.getElementById("sync-card");
    var label = document.getElementById("sync-label");
    var pctEl = document.getElementById("sync-pct");
    var fill = document.getElementById("sync-fill");
    var logTail = document.getElementById("logtail");
    if (card) card.classList.remove("hide");
    G.watchJob("/api/sync/stream?job_id=" + encodeURIComponent(jobId), {
      onProgress: function (p) {
        if (p.total && label) {
          label.textContent = "[" + p.done + "/" + p.total + "] " +
            (p.repo ? p.repo + " " + (p.status || "") : "syncing…");
          var pc = G.pct(p.done, p.total);
          if (pctEl) pctEl.textContent = pc + "%";
          if (fill) fill.style.width = pc + "%";
        }
      },
      onLine: function (line, cls) {
        if (!logTail) return;
        var div = document.createElement("div");
        div.className = cls; div.textContent = line;
        logTail.appendChild(div);
      },
      onDone: function () {
        if (card) card.classList.add("hide");
        refresh();
      }
    });
  }

  // ---- Onboarding (focused view when no runnable routes exist) ----
  function shouldShowOnboarding() {
    if (WIZ.started || WIZ.forceShow) return true;
    try {
      if (sessionStorage.getItem("gs-wizard-off") === "1") return false;
    } catch (e) {}
    if (!WIZ.routes) return false;
    if (!WIZ.routes.length) return true;
    return WIZ.hasRunnableRoutes === false;
  }

  function wizardCheck() {
    var wizHost = document.getElementById("wizard-host");
    var dashBody = document.getElementById("dash-configured");
    if (!wizHost || !dashBody) return;
    if (!WIZ.plats || !WIZ.routes) return;
    var showWiz = shouldShowOnboarding();
    wizHost.classList.toggle("hide", !showWiz);
    dashBody.classList.toggle("hide", showWiz);
    if (!showWiz) {
      wizHost.innerHTML = "";
      return;
    }
    if (!WIZ.started) renderWizard();
  }

  function wizErr(e) { G.toast(G.apiError(e), "bad"); }

  function renderWizard() {
    var host = document.getElementById("wizard-host");
    if (!host) return;
    var live = (WIZ.plats || []).filter(function (p) { return p.enabled; });
    var names = live.map(function (p) { return p.name; });
    var ready = live.length >= 2;
    var hasRoute = (WIZ.routes || []).length > 0;
    var curType = (document.getElementById("wiz-type") || {}).value || "github";

    host.innerHTML =
      '<div class="wiz-wrap">' +
        '<section class="card">' +
          '<div class="bar">' +
            '<div><span class="route-title">Quick mirror a single repository</span>' +
            '<div class="muted sub">Paste any repository URL to mirror it into a local backup folder right away.</div></div>' +
          '</div>' +
          '<div class="form-grid mt">' +
            G.field("Repository URL", '<input type="url" id="qa-url" name="quick_url" placeholder="https://github.com/owner/repo" spellcheck="false">') +
            G.field("Access token (private repos only)", '<input type="password" id="qa-token" name="quick_token" autocomplete="off" spellcheck="false" placeholder="Leave blank for public repos">') +
          '</div>' +
          '<div class="actions">' +
            '<button class="btn primary" id="qa-go" type="button">' + G.I.plus + '<span>Mirror repository</span></button>' +
          '</div>' +
          '<div class="viewer mt hide" id="qa-log" role="log" aria-live="polite" tabindex="0" aria-label="Quick mirror output"></div>' +
        '</section>' +

        '<section class="card" id="wizard-card">' +
          '<div class="bar">' +
            '<div><span class="route-title">Guided multi-platform setup</span>' +
            '<div class="muted sub">Three steps: connect two sites, link them with a route, then run your first sync.</div></div>' +
            '<div class="actions">' +
              '<button class="btn sm ghost" id="wiz-scopes" type="button">' + G.I.shield + '<span>Token scopes</span></button>' +
              '<button class="btn sm ghost" id="wiz-hide" type="button">Skip to overview</button>' +
            '</div>' +
          '</div>' +

          '<div class="wiz-step mt ' + (ready ? "done" : "") + '">' +
            '<div class="wiz-step-head">' +
              '<div><span class="wiz-num">1</span><strong>Connect sites</strong> ' +
                (ready ? '<span class="chip ok">' + names.map(G.esc).join(" · ") + '</span>'
                       : '<span class="muted">(' + live.length + '/2 connected)</span>') +
              '</div>' +
            '</div>' +
            (ready ? "" :
              '<div class="form-grid">' +
                G.field("Platform type", G.select("wiz-type", curType, TYPES)) +
                G.field("Short name", '<input type="text" id="wiz-name" spellcheck="false" placeholder="e.g. github, local-backup">', "Used to identify this site in routes") +
                '<div id="wiz-url-wrap">' +
                  G.field("Instance URL", '<input type="url" id="wiz-url" spellcheck="false" placeholder="https://github.com">') +
                '</div>' +
                '<div id="wiz-tok-wrap">' +
                  G.field("API token", '<input type="password" id="wiz-token" autocomplete="off" spellcheck="false" placeholder="Paste token (or use GitHub browser login)">') +
                '</div>' +
                '<div id="wiz-path-wrap" class="hide">' +
                  G.field("Local backup folder", '<input type="text" id="wiz-path" spellcheck="false" placeholder="/path/to/bare/mirrors">') +
                '</div>' +
              '</div>' +
              '<div class="actions mt">' +
                '<button class="btn primary" id="wiz-add" type="button">Add site</button>' +
                '<button class="btn" id="wiz-gh-login" type="button">Sign in with GitHub (Browser)</button>' +
              '</div>') +
          '</div>' +

          '<div class="wiz-step mt ' + (hasRoute ? "done" : "") + '">' +
            '<div class="wiz-step-head">' +
              '<div><span class="wiz-num">2</span><strong>Create sync route</strong> ' +
                (hasRoute ? '<span class="chip ok">' + G.esc(WIZ.routes[0].name) + '</span>'
                          : '<span class="muted">Choose source and backup target(s)</span>') +
              '</div>' +
            '</div>' +
            (hasRoute ? "" : ready ?
              '<div class="form-grid">' +
                G.field("Source (truth)", G.select("wiz-src", names[0], names)) +
                G.field("Mode", G.select("wiz-mode", "safe", [
                  { v: "safe", l: "Safe — never deletes or force-pushes" },
                  { v: "full", l: "Full mirror — exact copy (prunes old refs)" }
                ])) +
                '<div class="field"><label>Backup targets</label><div class="u-col6">' +
                  names.map(function (n, i) {
                    return '<label class="check"><input type="checkbox" class="wiz-t" value="' +
                      G.esc(n) + '"' + (i === 1 ? " checked" : "") + "> " + G.esc(n) + "</label>";
                  }).join("") +
                '</div></div>' +
              '</div>' +
              '<div class="actions mt"><button class="btn primary" id="wiz-route" type="button">Create route</button></div>'
              : '<div class="muted u-fs125">Connect at least two sites in Step 1 first.</div>') +
          '</div>' +

          '<div class="wiz-step mt">' +
            '<div class="wiz-step-head">' +
              '<div><span class="wiz-num">3</span><strong>Select repos &amp; sync</strong></div>' +
            '</div>' +
            (hasRoute ?
              '<div class="actions">' +
                '<button class="btn" id="wiz-repos" type="button">Pick specific repos</button>' +
                '<button class="btn" id="wiz-preview" type="button">' + G.I.eye + '<span>Preview (dry run)</span></button>' +
                '<button class="btn primary" id="wiz-sync" type="button">' + G.I.sync + '<span>Run first sync</span></button>' +
              '</div>' +
              '<div id="wiz-repo-list" class="stack mt"></div>'
              : '<div class="muted u-fs125">Create a route in Step 2 to unlock preview and sync.</div>') +
            '<div class="viewer mt hide" id="wiz-log" role="log" aria-live="polite" tabindex="0" aria-label="Setup sync output"></div>' +
          '</div>' +
        '</section>' +
      '</div>';

    // Wire Quick Mirror URL
    document.getElementById("qa-go").addEventListener("click", function () {
      var url = (document.getElementById("qa-url").value || "").trim();
      var tok = (document.getElementById("qa-token").value || "").trim();
      if (!url) { G.toast("Paste a repository URL first", "warn"); return; }
      var btn = this;
      G.busy(btn, function () {
        return G.api("POST", "/api/repos/quick-add", { url: url, token: tok, sync_now: true })
          .then(function (r) {
            G.toast("Added " + r.repo + " (" + r.platform + " → " + r.target + ")", "ok");
            var qaLog = document.getElementById("qa-log");
            if (r.job_id && qaLog) {
              WIZ.started = true;
              qaLog.classList.remove("hide");
              qaLog.innerHTML = '<div class="muted"><span class="spinner"></span>Mirroring ' + G.esc(r.repo) + '…</div>';
              G.watchJob("/api/sync/stream?job_id=" + encodeURIComponent(r.job_id), {
                onLine: function (line, cls) {
                  var sp = qaLog.querySelector(".spinner");
                  if (sp && sp.parentElement) sp.parentElement.remove();
                  var div = document.createElement("div");
                  div.className = cls; div.textContent = line;
                  qaLog.appendChild(div); qaLog.scrollTop = qaLog.scrollHeight;
                },
                onDone: function (d) {
                  G.toast(d.exit === 0 ? "Repository mirrored!" : "Mirror finished with warnings", d.exit === 0 ? "ok" : "warn");
                  WIZ.started = false;
                  WIZ.forceShow = false;
                  refresh();
                }
              });
            } else {
              refresh();
            }
          }).catch(wizErr);
      });
    });

    // Dynamic field toggling in Step 1
    var typeSel = document.getElementById("wiz-type");
    function syncWizFields() {
      if (!typeSel) return;
      var t = typeSel.value;
      var isLocal = t === "local";
      var urlW = document.getElementById("wiz-url-wrap");
      var tokW = document.getElementById("wiz-tok-wrap");
      var pathW = document.getElementById("wiz-path-wrap");
      var ghBtn = document.getElementById("wiz-gh-login");
      var nameIn = document.getElementById("wiz-name");
      var urlIn = document.getElementById("wiz-url");
      if (urlW) urlW.classList.toggle("hide", isLocal);
      if (tokW) tokW.classList.toggle("hide", isLocal);
      if (pathW) pathW.classList.toggle("hide", !isLocal);
      if (ghBtn) ghBtn.classList.toggle("hide", t !== "github");
      if (urlIn && !urlIn.value) urlIn.placeholder = DEFAULT_URLS[t] || "https://…";
      if (nameIn && !nameIn.dataset.touched) nameIn.placeholder = t === "local" ? "local-backup" : t;
    }
    if (typeSel) {
      typeSel.addEventListener("change", syncWizFields);
      syncWizFields();
    }
    var wizName = document.getElementById("wiz-name");
    if (wizName) wizName.addEventListener("input", function () { wizName.dataset.touched = "1"; });

    document.getElementById("wiz-hide").addEventListener("click", function () {
      try { sessionStorage.setItem("gs-wizard-off", "1"); } catch (e) {}
      WIZ.forceShow = false;
      wizardCheck();
    });
    document.getElementById("wiz-scopes").addEventListener("click", showScopesDialog);

    var ghLogin = document.getElementById("wiz-gh-login");
    if (ghLogin) ghLogin.addEventListener("click", function () {
      location.href = "platforms.html#github-login";
    });

    var add = document.getElementById("wiz-add");
    if (add) add.addEventListener("click", function () { G.busy(add, wizAdd); });
    var rBtn = document.getElementById("wiz-route");
    if (rBtn) rBtn.addEventListener("click", function () { G.busy(rBtn, wizRoute); });
    var rl = document.getElementById("wiz-repos");
    if (rl) rl.addEventListener("click", function () { G.busy(rl, wizListRepos); });
    var pv = document.getElementById("wiz-preview");
    if (pv) pv.addEventListener("click", function () { G.busy(pv, function () { return wizSync(true); }); });
    var sy = document.getElementById("wiz-sync");
    if (sy) sy.addEventListener("click", function () {
      G.modalConfirm({
        title: "Run first sync",
        message: "Push mirrors to your target site(s). Safe mode never deletes existing repositories or branches.",
        confirmText: "Sync now",
        danger: false
      }).then(function (ok) { if (ok) wizSync(false); });
    });
  }

  function showScopesDialog() {
    G.api("GET", "/api/scopes").then(function (d) {
      var msg = (d.scopes || []).map(function (g) {
        return g.title + " (min: " + g.minimum + ")\n" +
          (g.scopes || []).map(function (s) { return "  • " + s.scope + " — " + s.why; }).join("\n");
      }).join("\n\n");
      G.modalConfirm({
        title: "Required token scopes",
        message: msg || "No scope information available.",
        confirmText: "Close",
        cancelText: null,
        wide: true
      });
    }).catch(wizErr);
  }

  function wizAdd() {
    var t = document.getElementById("wiz-type").value;
    var name = (document.getElementById("wiz-name").value || "").trim() || (t === "local" ? "local-backup" : t);
    var body = { type: t, name: name };
    if (t === "local") {
      body.path = (document.getElementById("wiz-path").value || "").trim();
      if (!body.path) { G.toast("Enter a local folder path", "warn"); return Promise.resolve(); }
    } else {
      var u = (document.getElementById("wiz-url").value || "").trim();
      if (u) body.url = u;
      var tok = (document.getElementById("wiz-token").value || "").trim();
      if (tok) body.token = tok;
    }
    return G.api("POST", "/api/platforms", body).then(function (d) {
      var ok = !(d.test && d.test.ok === false);
      G.toast("Added " + body.name + (ok ? "" : " — check connection: " + ((d.test && d.test.info) || "")),
              ok ? "ok" : "warn");
      return G.api("GET", "/api/platforms");
    }).then(function (d) {
      WIZ.plats = d.platforms || [];
      renderWizard();
    }).catch(wizErr);
  }

  function wizRoute() {
    var src = document.getElementById("wiz-src").value;
    var targets = Array.prototype.slice.call(document.querySelectorAll(".wiz-t:checked"))
      .map(function (c) { return c.value; })
      .filter(function (t) { return t !== src; });
    if (!targets.length) { G.toast("Pick at least one target different from the source", "warn"); return Promise.resolve(); }
    var mode = (document.getElementById("wiz-mode") || {}).value || "safe";
    return G.api("POST", "/api/routes", { name: "main", source: src, targets: targets, mode: mode })
      .then(function () {
        G.toast("Route 'main' created", "ok");
        return G.api("GET", "/api/routes");
      }).then(function (d) {
        WIZ.routes = d.routes || [];
        renderWizard();
      }).catch(wizErr);
  }

  function wizListRepos() {
    var name = WIZ.routes[0].name;
    var host = document.getElementById("wiz-repo-list");
    host.innerHTML = G.loading("Listing repositories…");
    return G.api("GET", "/api/repos?platform=" + encodeURIComponent(WIZ.routes[0].source)).then(function (d) {
      var rows = d.repos || [];
      if (!rows.length) {
        host.innerHTML = '<div class="muted">No repositories found on the source — check your token or folder.</div>';
        return;
      }
      host.innerHTML = '<div class="muted u-fs125">' + rows.length + ' repos — untick any you want to skip:</div>' +
        '<div class="u-col6 u-scroll-list u-mt8">' + rows.map(function (r) {
          return '<label class="check"><input type="checkbox" class="wiz-repo" value="' +
            G.esc(r.name) + '" checked> <span class="mono">' + G.esc(r.name) + "</span>" +
            (r.private ? ' <span class="badge muted">private</span>' : "") + "</label>";
        }).join("") + "</div>" +
        '<div class="actions mt"><button class="btn primary" id="wiz-saverepos" type="button">Save selection &amp; preview</button></div>';
      document.getElementById("wiz-saverepos").addEventListener("click", function () {
        var inc = Array.prototype.slice.call(document.querySelectorAll(".wiz-repo:checked"))
          .map(function (c) { return c.value; });
        if (!inc.length) { G.toast("Select at least one repository", "warn"); return; }
        G.api("PUT", "/api/routes/" + encodeURIComponent(name), { include: inc }).then(function () {
          G.toast(inc.length + " repositories selected", "ok");
          return wizSync(true);
        }).catch(wizErr);
      });
    }).catch(function (e) { host.innerHTML = G.errorBox(e); });
  }

  function wizSync(dry) {
    WIZ.started = true;
    var log = document.getElementById("wiz-log");
    if (log) { log.classList.remove("hide"); log.innerHTML = ""; }
    return G.api("POST", "/api/sync", { dry_run: !!dry, route: WIZ.routes[0].name }).then(function (r) {
      if (log) {
        log.innerHTML = '<div class="muted" id="wiz-log-spin"><span class="spinner"></span>' +
          (dry ? "Previewing…" : "Syncing…") + "</div>";
      }
      function clearSpin() {
        var sp = document.getElementById("wiz-log-spin");
        if (sp) sp.remove();
      }
      G.watchJob("/api/sync/stream?job_id=" + encodeURIComponent(r.job_id), {
        onLine: function (line, cls) {
          if (!log) return;
          clearSpin();
          var div = document.createElement("div");
          div.className = cls; div.textContent = line;
          log.appendChild(div); log.scrollTop = log.scrollHeight;
        },
        onDone: function (d) {
          clearSpin();
          G.toast((dry ? "Preview" : "First sync") +
            (d.exit === 0 ? " finished" : " finished with errors"), d.exit === 0 ? "ok" : "bad");
          if (!dry && d.exit === 0 && log) {
            var doneLine = document.createElement("div");
            doneLine.className = "l-ok";
            doneLine.textContent = "Done — scheduled sync is active. Refreshing overview…";
            log.appendChild(doneLine);
            setTimeout(function () {
              WIZ.started = false;
              WIZ.forceShow = false;
              refresh();
            }, 1200);
          } else {
            refresh();
          }
        },
        onLost: clearSpin
      });
    }).catch(function (e) {
      if (e && e.status === 409) G.toast(e.error || "A sync is already running", "warn");
      else wizErr(e);
    });
  }

  // ---- Configured Overview ----
  function loadPlatforms() {
    return G.api("GET", "/api/platforms").then(function (d) {
      fillPlatforms(d);
      WIZ.plats = d.platforms || [];
      updateDashSub();
      wizardCheck();
      clearTimeout(_platTimer);
      if (d.refreshing) _platTimer = setTimeout(loadPlatforms, 1800);
    }).catch(function (e) {
      var host = document.getElementById("plats-body");
      if (host) host.innerHTML = G.errorBox(e);
    });
  }

  function refresh() {
    G.getStatus().then(function (s) {
      WIZ.hasRunnableRoutes = s.has_runnable_routes;
      fillStatus(s);
      wizardCheck();
    }).catch(function (e) {
      var sub = document.getElementById("dash-sub");
      if (sub) sub.textContent = G.apiError(e);
    });
    loadPlatforms();
    G.api("GET", "/api/history?n=30").then(fillLastRun).catch(function (e) {
      fillLastRun({ error: e });
    });
    G.api("GET", "/api/health").then(fillHealth).catch(function (e) {
      var h = document.getElementById("stat-hub");
      if (h) h.innerHTML = '<div class="stat-k">Mirror hub</div><div class="stat-v muted">—</div><div class="stat-d bad">' + G.esc(G.apiError(e)) + "</div>";
    });
    G.api("GET", "/api/routes").then(function (d) {
      fillRoutes(d);
      WIZ.routes = d.routes || [];
      updateDashSub();
      wizardCheck();
    }).catch(function () {});
    G.api("GET", "/api/log?tail=25").then(fillLog).catch(function (e) {
      fillLog({ error: e });
    });
  }

  function staleBanner(st, s) {
    var host = document.getElementById("stale-banner");
    if (!host) return;
    if (!st || !st.stale || (s && s.has_runnable_routes === false)) {
      host.hidden = true; host.innerHTML = ""; return;
    }
    var needsTimer = s && s.schedule !== "off" && (!s.scheduler || s.scheduler.indexOf("not scheduled") !== -1 || s.scheduler.indexOf("none") !== -1);
    host.hidden = false;
    if (needsTimer) {
      host.innerHTML =
        '<div class="banner warn">' +
          '<span class="banner-icon" aria-hidden="true">' + G.I.alert + '</span>' +
          '<div class="banner-body"><strong>Schedule is set to ' + G.esc(s.schedule) + '</strong>, but no background timer is installed yet.' +
            '<div class="banner-actions">' +
              '<button class="btn primary sm" id="dash-install-timer" type="button">Install timer</button>' +
              '<button class="btn sm" id="stale-sync" type="button">Sync now</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      var it = document.getElementById("dash-install-timer");
      if (it) {
        it.addEventListener("click", function () {
          G.busy(it, function () {
            return G.api("POST", "/api/scheduler/install", s.schedule ? { schedule: s.schedule } : {})
              .then(function (d) {
                G.toast(d.status || "Timer installed", d.ok ? "ok" : "warn");
                G.refreshStatus();
              }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
          });
        });
      }
    } else {
      var every = st.every_hours;
      var what = (st.age_hours === null || st.age_hours === undefined)
        ? "No sync has completed yet."
        : "Last sync was " + G.ago(Math.round(st.age_hours * 3600)) + ".";
      var span = every ? ("Expected every " + every + "h.") : "";
      host.innerHTML =
        '<div class="banner ' + (st.age_hours === null ? "bad" : "warn") + '">' +
          '<span class="banner-icon" aria-hidden="true">' + G.I.alert + '</span>' +
          '<div class="banner-body"><strong>Sync is overdue.</strong> ' + G.esc(what + " " + span) +
            '<div class="banner-actions">' +
              '<button class="btn primary sm" id="stale-sync" type="button">Sync now</button>' +
              '<a class="btn sm" href="settings.html">Check schedule</a>' +
            '</div>' +
          '</div>' +
        '</div>';
    }
    var b = document.getElementById("stale-sync");
    if (b) {
      b.addEventListener("click", function () {
        G.busy(b, function () { return G.startSync({ dry_run: false, force: false }); })
          .catch(function (e) {
            if (e && e.status === 409) G.toast("A sync is already running", "warn");
            else G.toast(G.apiError(e), "bad");
          });
      });
    }
  }

  function cleanSchedLabel(sched) {
    return String(sched || "manual")
      .replace(/,\s*next\s+.*$/i, "")
      .replace(/:\s*active$/i, "")
      .trim();
  }

  function updateDashSub() {
    var sub = document.getElementById("dash-sub");
    if (!sub) return;
    if (lastStatus && lastStatus.paused) {
      sub.textContent = "Background sync is paused.";
      return;
    }
    var bits = [];
    if (WIZ.plats) {
      var live = WIZ.plats.filter(function (p) { return p.enabled && p.ok; }).length;
      bits.push(live + "/" + WIZ.plats.length + " sites online");
    }
    if (WIZ.routes) {
      bits.push(WIZ.routes.length + " route" + (WIZ.routes.length === 1 ? "" : "s"));
    }
    sub.textContent = bits.length ? bits.join(" · ") : "Monitor sites, routes, and recent activity.";
  }

  function fillStatus(s) {
    lastStatus = s;
    staleBanner(s.stale, s);
    updateDashSub();
    var card = document.getElementById("stat-sched");
    if (card) {
      var schedVal = s.paused ? "Paused" : (s.schedule || "off");
      var schedCls = s.paused ? "warn" : "";
      var schedText = cleanSchedLabel(s.scheduler);
      var detail = s.next_run && schedText.indexOf(s.next_run) === -1
        ? (s.next_run + " · " + schedText)
        : (s.next_run || schedText);
      card.innerHTML =
        '<div class="stat-k">Next sync</div>' +
        '<div class="stat-v ' + schedCls + '">' + G.esc(schedVal) + "</div>" +
        '<div class="stat-d"><span title="' + G.esc(detail) + '">' + G.esc(detail) + "</span></div>";
    }
  }

  function fillLastRun(d) {
    var card = document.getElementById("stat-lastrun");
    if (!card) return;
    if (d.error) {
      card.innerHTML = '<div class="stat-k">Last run</div><div class="stat-v bad">Error</div><div class="stat-d">' + G.esc(G.apiError(d.error)) + "</div>";
      return;
    }
    var recs = d.records || [];
    var last = recs[recs.length - 1];
    if (!last) {
      card.innerHTML = '<div class="stat-k">Last run</div><div class="stat-v muted">—</div><div class="stat-d">No runs recorded yet</div>';
      return;
    }
    var bad = (last.failed || 0) + (last.partial || 0);
    var valHtml, detailHtml;
    if (!last.dry_run && last.skipped && !last.repos && !bad) {
      valHtml = '<div class="stat-v muted">Idle</div>';
      detailHtml = "Timer checked · no route due";
    } else if (last.dry_run) {
      var wc = (last.would_change === null || last.would_change === undefined) ? (last.ok || 0) : last.would_change;
      valHtml = '<div class="stat-v">' + wc + " to update</div>";
      detailHtml = "Dry run · " + (last.repos || 0) + " repos in " + (last.elapsed_sec ?? "?") + "s";
    } else {
      valHtml = '<div class="stat-v ' + (bad ? "bad" : "ok") + '">' + (last.ok || 0) + " OK</div>";
      detailHtml = (last.failed || 0) + " failed" +
        (last.partial ? ", " + last.partial + " partial" : "") +
        " of " + (last.repos || 0) + " · " + G.agoIso(last.finished_at);
    }
    var retryBtn = (last.failed && last.failed > 0)
      ? ' <button class="btn sm warn" id="btn-retry-failed" type="button">Retry ' + last.failed + "</button>"
      : "";
    card.innerHTML = '<div class="stat-k">Last run</div>' + valHtml +
      '<div class="stat-d"><span>' + G.esc(detailHtml) + "</span>" + retryBtn + "</div>";
    var btn = document.getElementById("btn-retry-failed");
    if (btn) {
      btn.addEventListener("click", function () {
        G.busy(btn, function () {
          return G.startSync({ retry_failed: true }).then(function () {
            G.toast("Retrying failed repositories…");
          }).catch(function (err) {
            if (err.status !== 409) G.toast(G.apiError(err), "bad");
          });
        });
      });
    }
  }

  function fillHealth(d) {
    var hubCard = document.getElementById("stat-hub");
    var tokCard = document.getElementById("stat-tokens");
    var disk = d.disk || {};
    var diskPct = disk.pct;
    var diskCls = diskPct === null ? "muted" : (diskPct >= 95 ? "bad" : (diskPct >= 85 ? "warn" : ""));
    if (hubCard) {
      var freeTxt = (d.disk_human && d.disk_human.free) ? (" · " + d.disk_human.free + " free") : "";
      hubCard.classList.add("clickable");
      hubCard.setAttribute("role", "button");
      hubCard.setAttribute("tabindex", "0");
      hubCard.title = "Inspect largest mirrors and disk safety floor";
      hubCard.innerHTML =
        '<div class="stat-k">Mirror hub</div>' +
        '<div class="stat-v">' + (disk.mirrors || 0) + ' <span class="muted u-fs13">mirrors</span></div>' +
        '<div class="stat-d"><span>' + G.esc((d.disk_human && d.disk_human.size) || "0B") +
          '</span> · <span class="' + diskCls + '">' +
          G.esc((diskPct === null ? "—" : diskPct + "% used") + freeTxt) + "</span></div>";
      var openHubModal = function () {
        var topM = d.top_mirrors || [];
        var dlg = document.createElement("dialog");
        dlg.className = "gs-dialog wide";
        dlg.setAttribute("aria-labelledby", "hub-modal-t");
        dlg.setAttribute("closedby", "any");
        var floorNote = disk.min_free_gb ? ("Disk guard safety floor: " + disk.min_free_gb + " GB minimum free.") : "Disk guard safety floor: disabled (set in Settings).";
        var bars = topM.length
          ? G.barList(topM.map(function (m) {
              return { label: m.name, value: m.bytes, right: m.human + " · " + m.age_days + "d ago" };
            }))
          : '<div class="muted">No local mirrors cached yet.</div>';
        dlg.innerHTML =
          '<div class="modal-head"><h2 class="modal-title" id="hub-modal-t">Mirror Hub Storage</h2>' +
          '<button class="btn sm icon ghost" id="hub-m-x" type="button" aria-label="Close">' + G.I.x + "</button></div>" +
          '<div class="modal-body">' +
            '<div class="u-mb12"><strong>' + (disk.mirrors || 0) + " mirrors</strong> using <strong>" +
              G.esc((d.disk_human && d.disk_human.size) || "0B") + "</strong>" +
              (d.disk_human && d.disk_human.free ? " · " + G.esc(d.disk_human.free) + " free of " + G.esc(d.disk_human.total || "?") : "") +
            "</div>" +
            '<div class="muted u-fs12 u-mb12">' + G.esc(floorNote) + "</div>" +
            '<p class="label">Largest cached mirrors</p>' + bars +
          "</div>" +
          '<div class="modal-foot"><a class="btn sm" href="tools.html">Open Storage &amp; GC</a>' +
          '<button class="btn sm primary" id="hub-m-ok" type="button">Close</button></div>';
        document.body.appendChild(dlg);
        G.applyBarWidths(dlg);
        dlg.querySelector("#hub-m-x").addEventListener("click", function () { dlg.close(); });
        dlg.querySelector("#hub-m-ok").addEventListener("click", function () { dlg.close(); });
        dlg.addEventListener("close", function () { dlg.remove(); });
        dlg.showModal();
      };
      hubCard.onclick = openHubModal;
      hubCard.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openHubModal(); } };
    }
    if (tokCard) {
      var allToks = d.tokens || [];
      var badToks = allToks.filter(function (t) {
        return t.level === "expired" || t.level === "critical" || t.level === "warning";
      });
      var tokCls = d.token_bad ? "bad" : (badToks.length ? "warn" : "ok");
      var tokDetail = d.token_summary || "checked";
      var expSoon = allToks.filter(function (t) { return typeof t.days_left === "number"; })
        .sort(function (a, b) { return a.days_left - b.days_left; });
      if (badToks.length) {
        tokDetail = badToks.length + " token" + (badToks.length === 1 ? " needs" : "s need") +
          " attention (" + badToks.map(function (t) { return t.platform || t.name; }).filter(Boolean).join(", ") + ")";
      } else if (expSoon.length) {
        tokDetail = expSoon[0].platform + ": " + expSoon[0].days_left + "d left";
      }
      var warnLabel = badToks.length + (badToks.length === 1 ? " warning" : " warnings");
      tokCard.classList.add("clickable");
      tokCard.setAttribute("role", "button");
      tokCard.setAttribute("tabindex", "0");
      tokCard.title = "View per-platform token status & expiry";
      tokCard.innerHTML =
        '<div class="stat-k">Token health</div>' +
        '<div class="stat-v ' + tokCls + '">' + (d.token_bad ? "Needs fix" : (badToks.length ? warnLabel : "Healthy")) + "</div>" +
        '<div class="stat-d"><span title="' + G.esc(tokDetail) + '">' +
          G.esc(tokDetail) + "</span></div>";
      var openTokModal = function () {
        var msg = allToks.length
          ? allToks.map(function (t) {
              var dl = typeof t.days_left === "number" ? (" (" + t.days_left + "d left)") : "";
              return "• " + t.platform + " [" + (t.level || "ok") + "]" + dl + (t.note ? " — " + t.note : "");
            }).join("\n")
          : "All configured sites are healthy (no expiring tokens reported).";
        G.modalConfirm({
          title: "Token health & expiry",
          message: msg,
          confirmText: "Open Platforms",
          cancelText: "Close",
          danger: false
        }).then(function (go) { if (go) location.href = "platforms.html"; });
      };
      tokCard.onclick = openTokModal;
      tokCard.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openTokModal(); } };
    }
  }

  function fillPlatforms(d) {
    var host = document.getElementById("plats-body");
    var lbl = document.getElementById("plats-label");
    if (!host) return;
    var rows = d.platforms || [];
    var live = rows.filter(function (r) { return r.enabled && r.ok; }).length;
    var totalRepos = rows.reduce(function (n, r) { return n + (r.repo_count || 0); }, 0);
    if (lbl) {
      lbl.innerHTML = '<div class="card-head-title"><h2 class="card-title">Sites</h2>' +
        '<span class="muted u-fs12">' + live + "/" + rows.length + " connected · " + totalRepos + ' repos</span></div>' +
        '<div class="card-head-actions"><a href="platforms.html">Manage →</a></div>';
    }
    if (!rows.length) {
      host.innerHTML = G.emptyState("No platforms", "Add a site to start backing up.",
        "platforms", '<a class="btn primary sm" href="platforms.html">Add platform</a>');
      return;
    }
    host.innerHTML = rows.map(function (r, idx) {
      var dot = !r.enabled ? "off" : (r.ok ? "" : "bad");
      var right;
      if (!r.enabled) {
        right = '<span class="muted u-fs12">disabled</span>';
      } else if (r.ok) {
        right = '<span class="mono muted u-fs12">' + (r.repo_count === null ? "?" : r.repo_count + " repos") + "</span>" +
          ' <button type="button" class="linkbtn u-fs12" data-repos="' + G.esc(r.name) +
          '" aria-expanded="false"><span>Browse</span>' + G.I.caretd + "</button>";
      } else {
        right = '<span class="badge bad">error</span>';
      }
      var errLine = (!r.ok && r.enabled && r.info)
        ? '<div class="list-row-err" title="' + G.esc(r.info) + '">' +
            '<span>' + G.esc(G.cleanError(r.info)) + "</span>" +
            '<button type="button" class="linkbtn u-fs12" data-err="' + idx + '">Details</button>' +
          "</div>"
        : "";
      return '<div class="list-row">' +
        '<div class="grow">' +
          '<div class="u-row8"><i class="dot ' + dot + '"></i><strong>' + G.esc(r.name) +
            '</strong> <span class="badge muted">' + G.esc(r.type) + "</span></div>" +
          errLine +
        "</div>" +
        '<div class="u-row8 nowrap">' + right + "</div>" +
        "</div>" +
        '<div class="repo-list" data-repolist="' + G.esc(r.name) + '" hidden></div>';
    }).join("");

    host.querySelectorAll("[data-err]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var r = rows[parseInt(btn.getAttribute("data-err"), 10)];
        if (!r) return;
        G.modalConfirm({
          title: r.name + " connection error",
          message: r.info || "Unknown connection error.",
          confirmText: "Open Platforms",
          cancelText: "Close",
          danger: false
        }).then(function (go) { if (go) location.href = "platforms.html"; });
      });
    });

    host.querySelectorAll("[data-repos]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var name = btn.getAttribute("data-repos");
        var row = btn.closest(".list-row");
        var list = row ? row.nextElementSibling : null;
        if (!list) return;
        if (!list.hidden) {
          list.hidden = true; btn.innerHTML = "<span>Browse</span>" + G.I.caretr; btn.setAttribute("aria-expanded", "false"); return;
        }
        if (list.dataset.loaded) {
          list.hidden = false; btn.innerHTML = "<span>Hide</span>" + G.I.caretd; btn.setAttribute("aria-expanded", "true"); return;
        }
        list.textContent = "loading…";
        list.hidden = false; btn.innerHTML = "<span>Hide</span>" + G.I.caretd; btn.setAttribute("aria-expanded", "true");
        G.api("GET", "/api/repos?platform=" + encodeURIComponent(name)).then(function (res) {
          var repos = (res.repos || []).slice(0, 40);
          list.dataset.loaded = "1";
          if (!repos.length) { list.innerHTML = '<div class="muted">No repositories</div>'; return; }
          list.innerHTML = repos.map(function (x) {
            var state = x.mirrored ? "mirrored" : (res.type === "local" ? "local" : "not mirrored");
            return '<div class="r"><span>' + G.esc(x.name) + '</span><span class="' +
              (x.mirrored ? "ok" : "muted") + '">' + state + "</span></div>";
          }).join("") +
          (res.repos.length > 40 ? '<div class="muted u-mt4"><a href="repos.html">View all ' + res.repos.length + ' in Repositories →</a></div>' : "");
        }).catch(function (e) { list.innerHTML = G.errorBox(e); });
      });
    });
  }

  function fillRoutes(d) {
    var host = document.getElementById("routes-body");
    if (!host) return;
    var rows = d.routes || [];
    if (!rows.length) {
      host.innerHTML = G.emptyState("No routes yet", "Create a route to connect a source and target.",
        "routes", '<a class="btn primary sm" href="routes.html">Create route</a>');
      return;
    }
    host.innerHTML = rows.map(function (r) {
      var mode = r.effective_mode || r.mode || "safe";
      var arrow = r.direction === "mesh" ? "⇄" : "→";
      var lastSt = r.last_result && r.last_result.status;
      var lastChip = lastSt
        ? '<span class="badge ' + (lastSt === "ok" ? "ok" : lastSt === "partial" ? "warn" : "bad") + '">' + G.esc(lastSt) + "</span>"
        : "";
      return '<div class="list-row">' +
        '<div class="u-col4 grow">' +
          '<div class="u-row8">' +
            '<strong>' + G.esc(r.name) + '</strong>' +
            '<span class="mono muted u-fs12">' + G.esc(r.source) + " " + arrow + " " + G.esc(r.targets.join(", ")) + "</span>" +
          "</div>" +
          '<div class="u-row6">' +
            '<span class="badge ' + (mode === "full" ? "warn" : "muted") + '">' + G.esc(mode) + "</span>" +
            '<span class="muted u-fs12">' + G.esc(r.effective_schedule) + "</span>" +
            (!r.enabled ? '<span class="badge warn">paused</span>' : lastChip) +
          "</div>" +
        "</div>" +
        '<div class="actions-nowrap">' +
          '<button class="btn sm ghost" data-r-dry="' + G.esc(r.name) + '" type="button">Dry run</button>' +
          '<button class="btn sm" data-r-run="' + G.esc(r.name) + '" type="button">' + G.I.play + '<span>Run</span></button>' +
        "</div></div>";
    }).join("");

    host.querySelectorAll("[data-r-run], [data-r-dry]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var dry = btn.hasAttribute("data-r-dry");
        var rname = btn.getAttribute(dry ? "data-r-dry" : "data-r-run");
        G.busy(btn, function () {
          return G.startSync({ route: rname, dry_run: dry }).then(function () {
            G.toast((dry ? "Dry run" : "Sync") + " started for " + rname, "ok");
          }).catch(function (e) {
            if (e && e.status === 409) G.toast("A sync is already running", "warn");
          });
        });
      });
    });
  }

  function fillLog(d) {
    var host = document.getElementById("logtail");
    if (!host) return;
    if (d.error) { host.innerHTML = G.errorBox(d.error); return; }
    var lines = (d.lines || []).slice(-18);
    if (!lines.length) {
      host.innerHTML = '<div class="muted">No log lines recorded yet.</div>';
      return;
    }
    host.innerHTML = lines.map(function (l) { return lineHtml(l, G.stateClass(l)); }).join("");
  }

  G.mount("dashboard", function (main) {
    main.innerHTML =
      '<div class="bar ws-bar">' +
        '<div class="ws-left"><h1>Overview</h1><span class="muted u-fs125" id="dash-sub">Connecting…</span></div>' +
        '<div class="actions"><button class="btn sm" id="open-wizard-btn" type="button">' + G.I.plus + '<span>Setup / Quick add</span></button></div>' +
      '</div>' +
      '<div id="stale-banner" hidden></div>' +
      '<section class="card hide" id="sync-card">' +
        '<p class="label">Sync in progress</p>' +
        '<div class="row u-mb8">' +
          '<span class="mono" id="sync-label">Starting…</span>' +
          '<span class="muted" id="sync-pct">0%</span>' +
        '</div>' +
        '<div class="progress"><span id="sync-fill" class="u-w0"></span></div>' +
      '</section>' +
      '<div id="wizard-host" class="hide"></div>' +
      '<div id="dash-configured" class="stack">' +
        '<div class="stat-strip">' +
          '<div class="stat-card" id="stat-lastrun"><div class="stat-k">Last run</div><div class="stat-v muted">—</div><div class="stat-d">Loading…</div></div>' +
          '<div class="stat-card" id="stat-sched"><div class="stat-k">Next sync</div><div class="stat-v muted">—</div><div class="stat-d">Loading…</div></div>' +
          '<div class="stat-card" id="stat-hub"><div class="stat-k">Mirror hub</div><div class="stat-v muted">—</div><div class="stat-d">Loading…</div></div>' +
          '<div class="stat-card" id="stat-tokens"><div class="stat-k">Token health</div><div class="stat-v muted">—</div><div class="stat-d">Loading…</div></div>' +
        '</div>' +
        '<div class="split-2">' +
          '<section class="card" id="plats-card">' +
            '<div class="card-head" id="plats-label"><div class="card-head-title"><h2 class="card-title">Sites</h2></div><div class="card-head-actions"><a href="platforms.html">Manage →</a></div></div>' +
            '<div class="list-rows" id="plats-body">' + G.loading() + '</div>' +
          '</section>' +
          '<section class="card" id="routes-card">' +
            '<div class="card-head"><div class="card-head-title"><h2 class="card-title">Routes</h2></div><div class="card-head-actions"><a href="routes.html">Manage →</a></div></div>' +
            '<div class="list-rows" id="routes-body">' + G.loading() + '</div>' +
          '</section>' +
        '</div>' +
        '<section class="card" id="log-card">' +
          '<div class="card-head"><div class="card-head-title"><h2 class="card-title">Recent activity</h2></div><div class="card-head-actions"><a href="log.html">Full log &amp; history →</a></div></div>' +
          '<div class="viewer log" id="logtail" tabindex="0" role="region" aria-label="Recent log output">' + G.loading() + '</div>' +
        '</section>' +
      '</div>';

    document.getElementById("open-wizard-btn").addEventListener("click", function () {
      WIZ.forceShow = !WIZ.forceShow;
      try { sessionStorage.removeItem("gs-wizard-off"); } catch (e) {}
      wizardCheck();
    });

    refresh();
    G.onSync(function (jobId) { attachSync(jobId); });
    ["routes-card", "log-card"].forEach(function (id) {
      G.collapsible(document.getElementById(id), id);
    });
  });
})();
