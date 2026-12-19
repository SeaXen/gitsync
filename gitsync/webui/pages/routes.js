/* Sync & Routes workspace — unifies Routes, Platforms, and Starred Repos.
   Mounts "routes", "platforms", and "stars" so every deep-link works cleanly. */
(function () {
  var G = window.Gitsync;
  var SCHED = ["inherit", "hourly", "6h", "12h", "daily", "weekly", "off"];

  function renderWorkspace(main, initialTab) {
    var curTab = initialTab || "routes";

    main.innerHTML =
      G.bar("Sync & Routes", "", "", null, false, "sr-subtabs", "sr-actions") +
      '<div id="sr-body" class="stack"></div>';

    function drawTabs() {
      G.subtabs(document.getElementById("sr-subtabs"), [
        { id: "routes", label: "Routes", icon: "routes" },
        { id: "platforms", label: "Platforms", icon: "platforms" },
        { id: "stars", label: "Starred Repos", icon: "stars" }
      ], curTab, function (id) {
        curTab = id;
        try {
          var urlMap = { routes: "routes.html", platforms: "platforms.html", stars: "stars.html" };
          history.replaceState(null, "", urlMap[id] || "routes.html");
        } catch (e) {}
        drawTabs();
        mountTab();
      });
    }

    function mountTab() {
      var body = document.getElementById("sr-body");
      var actHost = document.getElementById("sr-actions");
      body.innerHTML = "";
      if (actHost) actHost.innerHTML = "";
      if (curTab === "platforms" && window.GitsyncPlatformsTab) {
        window.GitsyncPlatformsTab.render(body, { actionsHost: actHost });
      } else if (curTab === "stars" && window.GitsyncStarsTab) {
        window.GitsyncStarsTab.render(body, { actionsHost: actHost });
      } else {
        renderRoutesTab(body, actHost);
      }
    }

    drawTabs();
    mountTab();
  }

  function renderRoutesTab(host, actionsHost) {
    var state = { routes: [], platforms: [], showAdd: false };

    if (actionsHost) {
      actionsHost.innerHTML =
        '<span class="muted u-fs12" id="rt-sub">Loading…</span>' +
        '<button class="btn sm" id="add-btn" type="button">' + G.I.plus + '<span>Add route</span></button>';
      host.innerHTML =
        '<div id="add-host"></div>' +
        '<div id="routes-host" class="stack">' + G.loading() + '</div>' +
        '<div id="live-host"></div>';
    } else {
      host.innerHTML =
        '<div class="row">' +
          '<div class="muted u-fs125" id="rt-sub">Loading routes…</div>' +
          '<div class="actions"><button class="btn sm primary" id="add-btn" type="button">' + G.I.plus + '<span>Add route</span></button></div>' +
        '</div>' +
        '<div id="add-host"></div>' +
        '<div id="routes-host" class="stack">' + G.loading() + '</div>' +
        '<div id="live-host"></div>';
    }

    (actionsHost || host).querySelector("#add-btn").addEventListener("click", function () {
      state.showAdd = !state.showAdd;
      renderAdd();
    });

    function chips(r) {
      var mode = r.effective_mode || r.mode || "safe";
      var ap = !!r.effective_auto_prune;
      var modeLabel = (mode === "full" && ap) ? "Full 1:1" : (mode === "full" ? "Branches & tags" : "Safe");
      var sched = String(r.effective_schedule || "off");
      var schedLabel = /^every\s/i.test(sched)
        ? (sched.charAt(0).toUpperCase() + sched.slice(1))
        : ("Schedule: " + sched);
      var parts = [
        r.direction === "mesh" ? "Two-way mesh" : "One-way",
        modeLabel + (r.mode ? "" : " (Settings)"),
        schedLabel
      ];
      var html = '<span class="muted u-fs12">' + G.esc(parts.join(" · ")) + "</span>";
      if (r.sync_lfs) html += '<span class="chip">LFS</span>';
      if (r.sync_meta) html += '<span class="chip">Meta</span>';
      if (r.sync_releases) html += '<span class="chip">Releases</span>';
      if ((r.ref_include && r.ref_include.length) || (r.ref_exclude && r.ref_exclude.length) ||
          (r.tag_include && r.tag_include.length) || (r.tag_exclude && r.tag_exclude.length)) {
        html += '<span class="chip">Ref filter</span>';
      }
      if (r.direction === "mesh" && r.mesh_conflict) {
        html += '<span class="chip">conflict: ' + G.esc(r.mesh_conflict) + "</span>";
      }
      if (r.last_result && r.last_result.status) {
        var st = r.last_result.status;
        var cls = st === "ok" ? "ok" : (st === "partial" ? "warn" : "bad");
        var title = "Last run: " + st + " (" + (r.last_result.ok || 0) + " ok, " + (r.last_result.failed || 0) + " failed)";
        html += '<span class="chip ' + cls + '" title="' + G.esc(title) + '">last: ' + G.esc(st) + "</span>";
      }
      if (!r.enabled) html += '<span class="chip paused">paused</span>';
      return html;
    }

    function flow(r) {
      if (r.direction === "mesh") {
        var peers = [r.source].concat(r.targets).map(function (n) {
          var paused = r.paused_targets.indexOf(n) >= 0;
          return paused
            ? '<span class="chip paused">' + G.esc(n) + " (paused)</span>"
            : '<span class="mono">' + G.esc(n) + "</span>";
        });
        return '<div class="flow">' + peers.join('<span class="muted">⇄</span>') + "</div>";
      }
      var tchips = r.targets.map(function (t) {
        var paused = r.paused_targets.indexOf(t) >= 0;
        return paused
          ? '<span class="chip paused">' + G.esc(t) + " (paused)</span>"
          : '<span class="mono">' + G.esc(t) + "</span>";
      }).join('<span class="muted">,</span>');
      return '<div class="flow"><span class="mono">' + G.esc(r.source) +
        '</span><span class="muted">→</span>' + tchips + "</div>";
    }

    function routeCard(r) {
      var filters = (r.include && r.include.length ? "include: " + r.include.join(", ") : "") +
        (r.exclude && r.exclude.length ? " exclude: " + r.exclude.join(", ") : "") +
        (r.include_file ? " filter file: " + r.include_file : "");
      return '<section class="card" data-route="' + G.esc(r.name) + '">' +
        '<div class="bar">' +
          '<div class="u-row8"><span class="route-title">' + G.esc(r.name) + "</span>" + chips(r) + "</div>" +
          '<div class="actions u-row6">' +
            '<button class="btn sm ghost" type="button" data-a="dry" data-n="' + G.esc(r.name) + '">Dry run</button>' +
            '<button class="btn sm" type="button" data-a="run" data-n="' + G.esc(r.name) + '">' + G.I.play + '<span>Run</span></button>' +
            '<button class="btn sm ghost" type="button" data-a="manage" data-n="' + G.esc(r.name) + '">Targets</button>' +
            '<button class="btn sm ghost" type="button" data-a="edit" data-n="' + G.esc(r.name) + '">Edit</button>' +
            '<button class="btn sm danger" type="button" data-a="del" data-n="' + G.esc(r.name) + '">Delete</button>' +
          "</div>" +
        "</div>" +
        '<div class="route-meta-line">' + flow(r) +
          '<span class="muted u-fs12">Next: ' + G.esc(String(r.next || "").replace(/\.0\s+h\b/, "h")) +
            (filters ? ' · <span class="mono">' + G.esc(filters) + "</span>" : "") + "</span>" +
        "</div>" +
        '<div class="panel-host" data-panel="' + G.esc(r.name) + '"></div>' +
        "</section>";
    }

    function loadPlatforms() {
      G.api("GET", "/api/platforms?probe=0").then(function (d) {
        state.platforms = d.platforms || [];
        if (state.showAdd) renderAdd();
      }).catch(function () {});
    }

    function loadRoutes() {
      G.api("GET", "/api/routes").then(function (d) {
        state.routes = d.routes || [];
        var sub = document.getElementById("rt-sub");
        if (sub) sub.textContent = state.routes.length + " route" + (state.routes.length === 1 ? "" : "s");
        renderRoutes();
      }).catch(function (e) {
        host.querySelector("#routes-host").innerHTML = G.errorBox(e);
      });
    }

    function renderRoutes() {
      var rHost = host.querySelector("#routes-host");
      if (!state.routes.length) {
        rHost.innerHTML = G.emptyState("No routes configured",
          "Connect two platforms first, then add a route between them.", "routes",
          '<button class="btn primary sm" id="add-btn2" type="button">Add route</button>');
        rHost.querySelector("#add-btn2").addEventListener("click", function () {
          var b = document.getElementById("add-btn");
          if (b) b.click();
        });
        return;
      }
      rHost.innerHTML = state.routes.map(routeCard).join("");
      rHost.querySelectorAll("button[data-a]").forEach(function (b) {
        b.addEventListener("click", function () {
          routeAct(b.dataset.a, b.dataset.n, b);
        });
      });
    }

    function closePanels() {
      host.querySelectorAll(".panel-host").forEach(function (p) {
        p.innerHTML = ""; p.dataset.open = "";
      });
    }

    function panelFor(name) {
      var found = null;
      host.querySelectorAll(".panel-host").forEach(function (p) {
        if (p.dataset.panel === name) found = p;
      });
      return found;
    }

    function routeAct(a, name, btn) {
      var r = state.routes.filter(function (x) { return x.name === name; })[0];
      var panel = panelFor(name);
      if (a === "run" || a === "dry") {
        runRoute(name, a === "dry");
      } else if (a === "manage" || a === "edit") {
        var same = panel.dataset.open === a;
        closePanels();
        if (!same) {
          panel.dataset.open = a;
          if (a === "manage") renderManage(panel, r);
          else renderEdit(panel, r);
        }
      } else if (a === "del") {
        G.modalConfirm({
          title: "Remove route",
          message: "Remove route '" + name + "'? Repositories on your platforms and in the mirror hub are not deleted.",
          confirmText: "Remove route",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          G.busy(btn, function () {
            return G.api("DELETE", "/api/routes/" + encodeURIComponent(name))
              .then(function () { G.toast(name + " removed", "ok"); loadRoutes(); })
              .catch(function (e) { G.toast(G.apiError(e), "bad"); });
          });
        });
      }
    }

    function renderManage(panel, r) {
      var rows = ['<div class="row u-py8"><span><strong>' + G.esc(r.name) +
        '</strong> <span class="muted">entire route</span></span>' +
        '<button class="btn sm" type="button" data-t="">' + (r.enabled ? "Pause route" : "Resume route") + "</button></div>"];
      r.targets.forEach(function (t) {
        var paused = r.paused_targets.indexOf(t) >= 0;
        rows.push('<div class="row u-py8"><span class="mono">' + G.esc(t) +
          '</span><button class="btn sm' + (paused ? "" : " warn") + '" type="button" data-t="' + G.esc(t) + '">' +
          (paused ? "Resume" : "Pause") + "</button></div>");
      });
      panel.innerHTML = '<div class="mt u-topline u-pt12"><p class="label">Pause or resume targets</p>' + rows.join("") + "</div>";
      panel.querySelectorAll("button[data-t]").forEach(function (b) {
        b.addEventListener("click", function () {
          var t = b.dataset.t;
          var url = "/api/routes/" + encodeURIComponent(r.name) + "/" +
            (t === "" ? (r.enabled ? "pause" : "resume") : (r.paused_targets.indexOf(t) >= 0 ? "resume" : "pause"));
          G.busy(b, function () {
            return G.api("POST", url, t === "" ? {} : { targets: [t] })
              .then(loadRoutes).catch(function (e) { G.toast(G.apiError(e), "bad"); });
          });
        });
      });
    }

    function renderEdit(panel, r) {
      var origInc = (r.include || []).join(",");
      var origExc = (r.exclude || []).join(",");
      var livePlats = state.platforms.filter(function (p) { return p.enabled && p.name !== r.source; });
      var targetBoxes = livePlats.map(function (p) {
        var checked = (r.targets || []).indexOf(p.name) >= 0;
        return '<label class="check"><input type="checkbox" name="e_targets" value="' +
          G.esc(p.name) + '"' + (checked ? " checked" : "") + "> " + G.esc(p.name) + "</label>";
      }).join("");

      var fileNote = r.include_file
        ? G.field("Selection file", '<input type="text" value="' + G.esc(r.include_file) + '" readonly>',
            "Editing Include globs replaces this selection file")
        : "";
      var modeVal = !r.mode && r.auto_prune === undefined ? "inherit"
        : (r.mode === "full" && (r.auto_prune || (r.auto_prune === undefined && r.effective_auto_prune))) ? "full_prune"
        : (r.mode || (r.auto_prune ? "full_prune" : "inherit"));
      var f = fileNote +
        '<div class="field"><label>Backup targets</label><div class="u-col6">' + (targetBoxes || '<span class="muted">No other platforms</span>') + "</div></div>" +
        '<div class="field"><label for="e-inc">Only sync repos matching</label>' +
          '<input type="text" id="e-inc" name="include" placeholder="Blank = sync all (e.g. app-*, notes)" value="' + G.esc(origInc) + '">' +
          '<div class="hint"><button type="button" class="linkbtn u-fs12" id="e-pick-repos">Pick from source repositories…</button></div></div>' +
        G.field("Skip repos matching", '<input type="text" id="e-exc" name="exclude" placeholder="Comma-separated patterns" value="' +
          G.esc(origExc) + '">') +
        G.field("Sync & delete mode (override)", G.select("e-mode", modeVal, [
          { v: "inherit", l: "Follow Settings (recommended)" },
          { v: "safe", l: "Safe backup (never deletes)" },
          { v: "full", l: "Branches & tags (keeps repos)" },
          { v: "full_prune", l: "Full 1:1 (deletes removed repos too)" }
        ]), "Leave on Follow Settings to manage all routes from Settings") +
        G.field("Schedule (override)", G.select("e-schedule", r.schedule || "inherit", SCHED)) +
        G.field("Parallel workers (override)", G.select("e-workers", r.workers || "inherit", ["inherit", "1", "2", "4", "8"])) +
        (r.direction === "mesh"
          ? G.field("Two-way conflicts", G.select("e-conflict", r.mesh_conflict || "inherit", ["inherit", "newest", "skip"]))
          : "") +
        G.field("Notifications (override)", G.select("e-notify", r.notify_on || "inherit",
          ["inherit", "failure", "success", "always", "never"])) +
        G.field("Forked repos (override)", G.select("e-forks",
          r.include_forks === null || r.include_forks === undefined ? "inherit" : (r.include_forks ? "include" : "skip"),
          ["inherit", "include", "skip"])) +
        '<div class="field"><label>Skip filters</label><div class="u-col6">' +
          '<label class="check"><input type="checkbox" id="e-archived"' + (r.skip_archived === false ? "" : " checked") + "> Skip archived repos</label>" +
          '<label class="check"><input type="checkbox" id="e-empty"' + (r.skip_empty ? " checked" : "") + "> Skip empty repos</label>" +
        "</div></div>" +
        '<div class="field"><label>Allow deleting extra repos on target</label><div class="u-col6">' +
          r.targets.map(function (t) {
            var on = (r.prune_repos || []).indexOf(t) >= 0;
            return '<label class="check"><input type="checkbox" name="prune_repos" value="' +
              G.esc(t) + '"' + (on ? " checked" : "") + "> " + G.esc(t) + "</label>";
          }).join("") +
        '</div><div class="hint">Allows Full 1:1 mode or Compare &amp; Cleanup to delete repos missing from source.</div></div>' +
        '<details class="adv-box"><summary><span>Advanced Git rules (branch/tag filters, LFS, metadata, releases)</span><span class="muted u-fs12">Optional</span></summary>' +
          '<div class="form-grid">' +
            G.field("Include branches (blank = all)", '<input type="text" id="e-refinc" placeholder="e.g. main, release/*" value="' + G.esc((r.ref_include || []).join(",")) + '">') +
            G.field("Exclude branches", '<input type="text" id="e-refexc" placeholder="e.g. wip/*, tmp-*" value="' + G.esc((r.ref_exclude || []).join(",")) + '">') +
            G.field("Include tags (blank = all)", '<input type="text" id="e-taginc" placeholder="e.g. v*" value="' + G.esc((r.tag_include || []).join(",")) + '">') +
            G.field("Exclude tags", '<input type="text" id="e-tagexc" placeholder="e.g. *-rc*" value="' + G.esc((r.tag_exclude || []).join(",")) + '">') +
          '</div>' +
          '<div class="u-row8">' +
            '<label class="check"><input type="checkbox" id="e-lfs"' + (r.sync_lfs ? " checked" : "") + "> Sync Git LFS files</label>" +
            '<label class="check"><input type="checkbox" id="e-subs"' + (r.sync_submodules ? " checked" : "") + "> Log submodule URLs</label>" +
            '<label class="check"><input type="checkbox" id="e-meta"' + (r.sync_meta ? " checked" : "") + "> Sync repo description &amp; visibility</label>" +
            '<label class="check"><input type="checkbox" id="e-rel"' + (r.sync_releases ? " checked" : "") + "> Mirror Releases &amp; assets</label>" +
          '</div>' +
        '</details>';

      panel.innerHTML =
        '<div class="mt u-topline u-pt12">' +
        '<p class="label">Edit route options &amp; filters</p>' +
        '<div id="e-picker-host" class="mb"></div>' +
        '<div class="form-grid">' + f + "</div>" +
        '<div class="actions mt">' +
          '<button class="btn primary" id="e-save" type="button">Save route</button>' +
          '<button class="btn" id="e-clear" type="button">Clear filters</button>' +
        "</div></div>";

      // Visual repo picker right inside route edit!
      panel.querySelector("#e-pick-repos").addEventListener("click", function () {
        var ph = panel.querySelector("#e-picker-host");
        ph.innerHTML = G.loading("Loading repositories from " + r.source + "…");
        G.api("GET", "/api/repos?platform=" + encodeURIComponent(r.source)).then(function (d) {
          var repos = d.repos || [];
          var current = splitList(panel.querySelector("#e-inc").value);
          ph.innerHTML =
            '<div class="card">' +
              '<div class="row mb"><strong>Select repositories to include</strong>' +
              '<button class="btn sm primary" id="e-apply-picks" type="button">Apply to Include field</button></div>' +
              '<div class="u-scroll-list u-col6">' +
              repos.map(function (x) {
                var chk = current.indexOf(x.name) >= 0;
                return '<label class="check"><input type="checkbox" class="ep-box" value="' +
                  G.esc(x.name) + '"' + (chk ? " checked" : "") + '> <span class="mono">' + G.esc(x.name) + "</span></label>";
              }).join("") +
              "</div></div>";
          ph.querySelector("#e-apply-picks").addEventListener("click", function () {
            var picked = Array.prototype.slice.call(ph.querySelectorAll(".ep-box:checked")).map(function (c) { return c.value; });
            panel.querySelector("#e-inc").value = picked.join(",");
            ph.innerHTML = "";
          });
        }).catch(function (e) { ph.innerHTML = G.errorBox(e); });
      });

      panel.querySelector("#e-save").addEventListener("click", function () {
        var tgts = Array.prototype.slice.call(panel.querySelectorAll("input[name=e_targets]:checked")).map(function (c) { return c.value; });
        if (livePlats.length && !tgts.length) {
          G.toast("Keep at least one target checked", "warn");
          return;
        }
        var mv = panel.querySelector("#e-mode").value;
        var body = {
          workers: panel.querySelector("#e-workers").value,
          mode: mv === "full_prune" ? "full" : mv,
          auto_prune: mv === "inherit" ? "inherit" : (mv === "full_prune"),
          schedule: panel.querySelector("#e-schedule").value
        };
        if (tgts.length) body.targets = tgts;
        var inc = panel.querySelector("#e-inc").value;
        var exc = panel.querySelector("#e-exc").value;
        if (inc !== origInc) body.include = splitList(inc);
        if (exc !== origExc) body.exclude = splitList(exc);
        if (r.direction === "mesh") body.mesh_conflict = panel.querySelector("#e-conflict").value;
        body.notify_on = panel.querySelector("#e-notify").value;
        var fk = panel.querySelector("#e-forks").value;
        body.include_forks = fk === "inherit" ? "inherit" : (fk === "include");
        body.skip_archived = panel.querySelector("#e-archived").checked;
        body.skip_empty = panel.querySelector("#e-empty").checked;
        body.ref_include = splitList(panel.querySelector("#e-refinc").value);
        body.ref_exclude = splitList(panel.querySelector("#e-refexc").value);
        body.tag_include = splitList(panel.querySelector("#e-taginc").value);
        body.tag_exclude = splitList(panel.querySelector("#e-tagexc").value);
        body.sync_lfs = panel.querySelector("#e-lfs").checked;
        body.sync_submodules = panel.querySelector("#e-subs").checked;
        body.sync_meta = panel.querySelector("#e-meta").checked;
        body.sync_releases = panel.querySelector("#e-rel").checked;
        body.prune_repos = Array.prototype.slice.call(panel.querySelectorAll("input[name=prune_repos]:checked")).map(function (c) { return c.value; });
        G.busy(this, function () {
          return G.api("PUT", "/api/routes/" + encodeURIComponent(r.name), body)
            .then(function () { G.toast(r.name + " saved", "ok"); loadRoutes(); })
            .catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });

      panel.querySelector("#e-clear").addEventListener("click", function () {
        G.api("PUT", "/api/routes/" + encodeURIComponent(r.name), { clear_filters: true })
          .then(function () { G.toast("Filters cleared", "ok"); loadRoutes(); })
          .catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    }

    function splitList(s) {
      return (s || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    }

    function renderAdd() {
      var aHost = host.querySelector("#add-host");
      if (!state.showAdd) { aHost.innerHTML = ""; return; }
      var live = state.platforms.filter(function (p) { return p.enabled; });
      var names = live.map(function (p) { return p.name; });
      if (names.length < 2) {
        aHost.innerHTML = '<section class="card mb">' +
          G.emptyState("Add at least two enabled platforms",
            "A route connects a source platform and at least one target.", "platforms") + "</section>";
        return;
      }
      var tchecks = names.map(function (n, i) {
        return '<label class="check"><input type="checkbox" class="t-target" name="route_targets" value="' +
          G.esc(n) + '"' + (i > 0 ? " checked" : "") + "> " + G.esc(n) + "</label>";
      }).join("");
      var f = G.field("Route name", '<input type="text" id="a-name" name="route_name" placeholder="e.g. main, gh-to-gl">') +
        G.field("Direction", G.select("a-dir", "one-way", [
          { v: "one-way", l: "One-way (source → targets)" },
          { v: "mesh", l: "Two-way mesh (peers sync both ways)" }
        ])) +
        G.field("Source", G.select("a-src", names[0], names)) +
        '<div class="field"><label>Backup targets</label><div class="u-col6">' + tchecks + "</div></div>" +
        G.field("Sync & delete mode", G.select("a-mode", "inherit", [
          { v: "inherit", l: "Follow Settings (recommended)" },
          { v: "safe", l: "Safe backup (never deletes)" },
          { v: "full", l: "Branches & tags (keeps repos)" },
          { v: "full_prune", l: "Full 1:1 (deletes removed repos too)" }
        ])) +
        G.field("Schedule", G.select("a-sched", "inherit", SCHED)) +
        G.field("Parallel workers", G.select("a-workers", "inherit", ["inherit", "1", "2", "4", "8"])) +
        '<div id="a-conflict-wrap" class="hide">' +
          G.field("Two-way conflicts", G.select("a-conflict", "inherit", ["inherit", "newest", "skip"])) +
        "</div>" +
        '<details class="adv-box"><summary><span>Advanced Git rules (branch/tag filters, LFS, metadata, releases)</span><span class="muted u-fs12">Optional</span></summary>' +
          '<div class="form-grid">' +
            G.field("Include branches", '<input type="text" id="a-refinc" placeholder="e.g. main, release/*">') +
            G.field("Exclude branches", '<input type="text" id="a-refexc" placeholder="e.g. wip/*">') +
            G.field("Include tags", '<input type="text" id="a-taginc" placeholder="e.g. v*">') +
            G.field("Exclude tags", '<input type="text" id="a-tagexc" placeholder="e.g. *-rc*">') +
          '</div>' +
          '<div class="u-row8">' +
            '<label class="check"><input type="checkbox" id="a-lfs"> Sync Git LFS files</label>' +
            '<label class="check"><input type="checkbox" id="a-subs"> Log submodule URLs</label>' +
            '<label class="check"><input type="checkbox" id="a-meta"> Sync repo description &amp; visibility</label>' +
            '<label class="check"><input type="checkbox" id="a-rel"> Mirror Releases &amp; assets</label>' +
          '</div>' +
        '</details>';
      aHost.innerHTML =
        '<section class="card mb"><div class="bar"><span class="route-title">Add route</span>' +
        '<div class="actions"><button class="btn" id="a-cancel" type="button">Cancel</button>' +
        '<button class="btn primary" id="a-save" type="button">Create route</button></div></div>' +
        '<div class="form-grid mt">' + f + "</div></section>";
      var dirSel = aHost.querySelector("#a-dir");
      var conflictWrap = aHost.querySelector("#a-conflict-wrap");
      function syncConflict() {
        if (conflictWrap && dirSel) conflictWrap.classList.toggle("hide", dirSel.value !== "mesh");
      }
      if (dirSel) dirSel.addEventListener("change", syncConflict);
      syncConflict();
      aHost.querySelector("#a-cancel").addEventListener("click", function () {
        state.showAdd = false; aHost.innerHTML = "";
        var ab = (actionsHost || host).querySelector("#add-btn");
        if (ab) ab.focus();
      });
      aHost.querySelector("#a-save").addEventListener("click", function () { G.busy(this, saveAdd); });
    }

    function saveAdd() {
      var name = host.querySelector("#a-name").value.trim();
      var source = host.querySelector("#a-src").value;
      var targets = Array.prototype.slice.call(host.querySelectorAll(".t-target:checked"))
        .map(function (c) { return c.value; })
        .filter(function (t) { return t !== source; });
      if (!name) { G.toast("Route needs a name", "warn"); return Promise.resolve(); }
      if (!targets.length) { G.toast("Pick at least one target different from the source", "warn"); return Promise.resolve(); }
      var mv = host.querySelector("#a-mode").value;
      var body = {
        name: name, source: source, targets: targets,
        direction: host.querySelector("#a-dir").value,
        workers: host.querySelector("#a-workers").value,
        mode: mv === "full_prune" ? "full" : mv,
        auto_prune: mv === "inherit" ? "inherit" : (mv === "full_prune"),
        mesh_conflict: host.querySelector("#a-conflict").value,
        schedule: host.querySelector("#a-sched").value,
        ref_include: splitList((host.querySelector("#a-refinc") || {}).value),
        ref_exclude: splitList((host.querySelector("#a-refexc") || {}).value),
        tag_include: splitList((host.querySelector("#a-taginc") || {}).value),
        tag_exclude: splitList((host.querySelector("#a-tagexc") || {}).value),
        sync_lfs: !!(host.querySelector("#a-lfs") && host.querySelector("#a-lfs").checked),
        sync_submodules: !!(host.querySelector("#a-subs") && host.querySelector("#a-subs").checked),
        sync_meta: !!(host.querySelector("#a-meta") && host.querySelector("#a-meta").checked),
        sync_releases: !!(host.querySelector("#a-rel") && host.querySelector("#a-rel").checked)
      };
      return G.api("POST", "/api/routes", body).then(function () {
        G.toast("Route added: " + name, "ok");
        state.showAdd = false;
        host.querySelector("#add-host").innerHTML = "";
        loadRoutes();
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function runRoute(name, dry) {
      return G.startSync({ route: name, dry_run: dry })
        .then(function (r) { showLive(name, r.job_id, dry); })
        .catch(function (e) {
          if (e.status === 409) G.toast(e.error || "Already running", "warn");
          else G.toast(G.apiError(e), "bad");
        });
    }

    function showLive(name, jobId, dry) {
      var lHost = host.querySelector("#live-host");
      lHost.innerHTML =
        '<section class="card"><div class="bar"><span class="route-title">' +
        (dry ? "Dry run" : "Running") + ": " + G.esc(name) + "</span>" +
        '<span class="muted mono" id="live-pct"></span></div>' +
        '<div class="progress mt"><span id="live-fill" class="u-w0"></span></div>' +
        '<div class="viewer mt" id="live-lines" role="log" aria-live="polite" tabindex="0" aria-label="Route sync output">Running…</div></section>';
      var lines = lHost.querySelector("#live-lines");
      var cleared = false;
      function clearWait() { if (!cleared) { cleared = true; lines.textContent = ""; } }
      G.watchJob("/api/sync/stream?job_id=" + encodeURIComponent(jobId), {
        onProgress: function (p) {
          if (p.total) {
            var pctEl = lHost.querySelector("#live-pct");
            var fillEl = lHost.querySelector("#live-fill");
            if (pctEl) pctEl.textContent = p.done + "/" + p.total + " (" + G.pct(p.done, p.total) + "%)";
            if (fillEl) fillEl.style.width = G.pct(p.done, p.total) + "%";
          }
        },
        onLine: function (line, cls) {
          clearWait();
          var div = document.createElement("div");
          div.className = cls; div.textContent = line;
          lines.appendChild(div); lines.scrollTop = lines.scrollHeight;
        },
        onDone: function (d) {
          clearWait();
          G.toast(name + (d.exit === 0 ? " finished" : " finished (exit " + d.exit + ")"),
            d.exit === 0 ? "ok" : "bad");
          loadRoutes();
        }
      });
      lHost.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    loadPlatforms();
    loadRoutes();
  }

  G.mount("routes", function (main) { renderWorkspace(main, "routes"); });
  G.mount("platforms", function (main) { renderWorkspace(main, "platforms"); });
  G.mount("stars", function (main) { renderWorkspace(main, "stars"); });
})();
