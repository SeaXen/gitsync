/* Repositories — unified repo browser, hub snapshots (ZIP), Quick-Add URL,
   comfortable/compact view, site commit comparison matrix, verify/fix & prune. */
(function () {
  var G = window.Gitsync;
  var state = {
    tab: "browse",
    platform: "",
    platforms: [],
    repos: [],
    sel: {},
    q: "",
    statusFilter: "all",
    sort: "name",
    compact: false,
    to: "",
    cmp: null,
    cmpQ: "",
    cmpRoute: "",
    cmpMap: {},
    cmpRoutes: []
  };

  try { state.compact = localStorage.getItem("gs:repo-view") === "compact"; } catch (e) {}

  function render(main) {
    main.innerHTML =
      G.bar("Repositories", "",
        '<button class="btn sm primary" id="r-quick-toggle" type="button">' + G.I.plus + '<span>Add by URL</span></button>',
        null, false, "r-subtabs") +

      '<section class="card hide" id="r-quick-panel">' +
        '<div class="bar"><div><span class="route-title">Mirror a repository by URL</span>' +
        '<div class="muted sub">Paste any HTTPS link from GitHub, GitLab, Codeberg, or a self-hosted forge.</div></div>' +
        '<button class="btn sm ghost" id="r-quick-close" type="button">Close</button></div>' +
        '<div class="form-grid-3 mt">' +
          G.field("Repository URL", '<input type="url" id="rq-url" placeholder="https://github.com/owner/repo" spellcheck="false">') +
          G.field("Backup target", '<select id="rq-target"></select>', "Uses a local backup folder if left on default") +
          G.field("Token (private repos only)", '<input type="password" id="rq-token" autocomplete="off" spellcheck="false" placeholder="Optional">') +
        '</div>' +
        '<div class="actions">' +
          '<button class="btn sm primary" id="rq-submit" type="button">' + G.I.sync + '<span>Mirror now</span></button>' +
        '</div>' +
      '</section>' +

      '<div id="r-pane-browse" class="stack">' +
        '<section class="card">' +
          '<div class="repo-toolbar">' +
            '<div class="u-min200">' + G.field("Platform", '<select id="r-plat" name="platform"></select>') + '</div>' +
            '<div class="grow u-min180">' + G.field("Search", '<input type="search" id="r-q" name="filter" autocomplete="off" placeholder="Search repositories">') + '</div>' +
            '<div class="u-min150">' + G.field("Sort", G.select("r-sort", state.sort, [
              { v: "name", l: "Name (A–Z)" },
              { v: "mirrored", l: "Mirrored first" },
              { v: "commit", l: "Recent commit" },
              { v: "private", l: "Private first" }
            ])) + '</div>' +
            '<div class="field"><label>View</label>' +
              '<div class="segmented" role="group" aria-label="List density">' +
                '<button type="button" id="r-view-comf"' + (state.compact ? "" : ' class="on"') + '>Comfortable</button>' +
                '<button type="button" id="r-view-comp"' + (state.compact ? ' class="on"' : "") + '>Compact</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="row toolbar-sep mb">' +
            '<div class="u-row8">' +
              '<div class="filter-pills" role="group" aria-label="Mirror status filter">' +
                '<button type="button" class="pill-btn on" data-sf="all">All</button>' +
                '<button type="button" class="pill-btn" data-sf="mirrored">Mirrored</button>' +
                '<button type="button" class="pill-btn" data-sf="unmirrored">Not mirrored</button>' +
              '</div>' +
              '<label class="check"><input type="checkbox" id="r-forks" name="include_forks"> Include forks</label>' +
            '</div>' +
            '<div class="actions">' +
              '<button class="btn sm" id="r-all" type="button">Select all</button>' +
              '<button class="btn sm" id="r-none" type="button">Clear</button>' +
              '<button class="btn sm" id="r-refresh-list" type="button">' + G.I.refresh + '<span>Refresh</span></button>' +
            '</div>' +
          '</div>' +
          '<div id="r-list" class="toolbar-sep">' + G.loading("Listing repositories…") + '</div>' +
        '</section>' +
        '<section class="card hide" id="r-actions">' +
          '<div class="bar">' +
            '<div><span class="route-title"><span id="r-count">0</span> selected</span>' +
            '<div class="muted sub">Sync selected repositories now or attach them as a route filter.</div></div>' +
            '<div class="actions">' +
              '<div class="u-min150"><select id="r-to" name="target" aria-label="Target platform"></select></div>' +
              '<button class="btn" id="r-local" type="button">Local only</button>' +
              '<button class="btn primary" id="r-sync" type="button">Sync selected</button>' +
              '<button class="btn" id="r-save" type="button">Attach to route</button>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>' +

      '<div id="r-pane-compare" class="stack hide">' +
        '<section class="card" id="r-cmp">' +
          '<div class="repo-toolbar">' +
            '<div id="r-cmp-route-wrap" class="u-min200">' +
              G.field("Route", '<select id="r-cmp-route" name="route"></select>') + '</div>' +
            '<div class="grow u-min180">' +
              G.field("Filter repository", '<input type="search" id="r-cmp-q" name="cmp_filter" autocomplete="off" placeholder="Search matrix">') + '</div>' +
            '<div class="actions">' +
              '<button class="btn sm" id="r-cmp-again" type="button">' + G.I.refresh + '<span>Check sync status</span></button>' +
              '<button class="btn sm" id="r-verify-btn" type="button">' + G.I.shield + '<span>Verify integrity</span></button>' +
              '<button class="btn sm warn" id="r-fix-btn" type="button">Repair out-of-sync</button>' +
            '</div>' +
          '</div>' +
          '<p class="muted u-fs12 u-mt2 mb">Checks if target commits match your source, repairs out-of-sync repos, and lets you remove extra repos on targets.</p>' +
          '<div id="r-cmp-body" class="toolbar-sep">' + G.loading("Checking commit status across sites…") + '</div>' +
        '</section>' +
      '</div>' +

      '<div id="r-live"></div>';

    renderSubtabs();
    wireEvents();
    loadInitialData();
  }

  function renderSubtabs() {
    G.subtabs(document.getElementById("r-subtabs"), [
      { id: "browse", label: "Browse & Manage", icon: "repos", count: state.repos.length || null },
      { id: "compare", label: "Compare & Cleanup", icon: "routes" }
    ], state.tab, function (id) {
      state.tab = id;
      renderSubtabs();
      document.getElementById("r-pane-browse").classList.toggle("hide", id !== "browse");
      document.getElementById("r-pane-compare").classList.toggle("hide", id !== "compare");
      if (id === "compare" && !state.cmp) autoCompare();
    });
  }

  function wireEvents() {
    var qp = document.getElementById("r-quick-panel");
    document.getElementById("r-quick-toggle").addEventListener("click", function () {
      qp.classList.toggle("hide");
      if (!qp.classList.contains("hide")) {
        var u = document.getElementById("rq-url");
        if (u) u.focus();
      }
    });
    document.getElementById("r-quick-close").addEventListener("click", function () {
      qp.classList.add("hide");
    });
    document.getElementById("rq-submit").addEventListener("click", function () {
      var url = (document.getElementById("rq-url").value || "").trim();
      var target = document.getElementById("rq-target").value;
      var token = (document.getElementById("rq-token").value || "").trim();
      if (!url) { G.toast("Paste a repository URL first", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/quick-add", { url: url, target: target, token: token, sync_now: true })
          .then(function (r) {
            G.toast("Added " + r.repo + " (" + r.platform + " → " + r.target + ")", "ok");
            qp.classList.add("hide");
            document.getElementById("rq-url").value = "";
            document.getElementById("rq-token").value = "";
            if (r.job_id) showLive(r.repo, r.job_id, loadRepos);
            loadInitialData();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    document.getElementById("r-q").addEventListener("input", function (e) {
      state.q = e.target.value.toLowerCase();
      renderList(); updateActions();
    });
    document.getElementById("r-sort").addEventListener("change", function (e) {
      state.sort = e.target.value;
      renderList();
    });
    document.querySelectorAll("[data-sf]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.statusFilter = b.getAttribute("data-sf");
        document.querySelectorAll("[data-sf]").forEach(function (x) {
          x.classList.toggle("on", x === b);
        });
        renderList();
      });
    });

    var comfBtn = document.getElementById("r-view-comf");
    var compBtn = document.getElementById("r-view-comp");
    function setDensity(compact) {
      state.compact = compact;
      try { localStorage.setItem("gs:repo-view", compact ? "compact" : "comfortable"); } catch (e) {}
      comfBtn.classList.toggle("on", !compact);
      compBtn.classList.toggle("on", compact);
      renderList();
    }
    comfBtn.addEventListener("click", function () { setDensity(false); });
    compBtn.addEventListener("click", function () { setDensity(true); });

    document.getElementById("r-forks").addEventListener("change", function () { loadRepos(false); });
    document.getElementById("r-refresh-list").addEventListener("click", function () {
      G.busy(this, function () { return loadRepos(true); });
    });
    document.getElementById("r-all").addEventListener("click", function () {
      filtered().forEach(function (r) { state.sel[r.name] = true; });
      renderList(); updateActions();
    });
    document.getElementById("r-none").addEventListener("click", function () {
      state.sel = {}; renderList(); updateActions();
    });
    document.getElementById("r-sync").addEventListener("click", function () {
      G.busy(this, function () { return doSync(null); });
    });
    document.getElementById("r-local").addEventListener("click", function () {
      var local = state.platforms.filter(function (p) { return p.type === "local" && p.enabled; })[0];
      if (!local) return G.toast("No local-folder platform configured", "warn");
      doSync(local.name);
    });
    document.getElementById("r-save").addEventListener("click", saveSelection);

    document.getElementById("r-cmp-again").addEventListener("click", function () { runCompare(this); });
    document.getElementById("r-verify-btn").addEventListener("click", function () { runJob("verify", this); });
    document.getElementById("r-fix-btn").addEventListener("click", function () {
      var route = state.cmpRoute;
      G.modalConfirm({
        title: "Fix mismatched repositories",
        message: "Re-sync mismatched repositories" + (route ? " on route '" + route + "'" : "") + "?",
        confirmText: "Fix drift",
        danger: false
      }).then(function (ok) {
        if (ok) runJob("fix", null);
      });
    });
    document.getElementById("r-cmp-q").addEventListener("input", function (e) {
      state.cmpQ = e.target.value.toLowerCase();
      if (state.cmp) renderMatrix();
    });
  }

  function loadInitialData() {
    G.api("GET", "/api/platforms?probe=0").then(function (d) {
      state.platforms = d.platforms || [];
      var enabled = state.platforms.filter(function (p) { return p.enabled; });
      var platSel = document.getElementById("r-plat");
      platSel.innerHTML = state.platforms.map(function (p) {
        return '<option value="' + G.esc(p.name) + '"' + (p.enabled ? "" : " disabled") + ">" +
          G.esc(p.name) + " (" + G.esc(p.type) + ")</option>";
      }).join("");
      if (!state.platform || !enabled.some(function (p) { return p.name === state.platform; })) {
        state.platform = enabled[0] ? enabled[0].name : "";
      }
      platSel.value = state.platform;
      platSel.onchange = function () {
        state.platform = platSel.value;
        state.sel = {};
        loadRepos(false);
      };

      var toSel = document.getElementById("r-to");
      toSel.innerHTML = '<option value="">All targets</option>' + enabled.map(function (p) {
        return '<option value="' + G.esc(p.name) + '">' + G.esc(p.name) + "</option>";
      }).join("");
      toSel.onchange = function () { state.to = toSel.value; };

      var rqTarget = document.getElementById("rq-target");
      if (rqTarget) {
        rqTarget.innerHTML = '<option value="">Local backup (default)</option>' + enabled.map(function (p) {
          return '<option value="' + G.esc(p.name) + '">' + G.esc(p.name) + " (" + G.esc(p.type) + ")</option>";
        }).join("");
      }
      loadRepos(false);
    }).catch(function (e) {
      document.getElementById("r-list").innerHTML = G.errorBox(e);
    });
    autoCompare();
  }

  function loadRepos(force) {
    var host0 = document.getElementById("r-list");
    if (!state.platform) {
      state.repos = [];
      host0.innerHTML = G.emptyState("No enabled platforms",
        "Add or enable a platform in Sync & Routes, or use Add by URL above.", "repos",
        '<a class="btn primary sm" href="platforms.html">Manage platforms</a>');
      updateActions();
      renderSubtabs();
      return Promise.resolve();
    }
    host0.innerHTML = G.loading("Listing repositories…");
    var q = "?platform=" + encodeURIComponent(state.platform) +
      (document.getElementById("r-forks").checked ? "&forks=1" : "") +
      (force ? "&refresh=1" : "");
    return G.api("GET", "/api/repos" + q).then(function (d) {
      state.repos = d.repos || [];
      renderSubtabs();
      renderList();
      updateActions();
    }).catch(function (e) {
      host0.innerHTML = G.errorBox(e);
    });
  }

  function filtered() {
    var rows = state.repos.filter(function (r) {
      if (state.q && r.name.toLowerCase().indexOf(state.q) === -1) return false;
      if (state.statusFilter === "mirrored" && !r.mirrored) return false;
      if (state.statusFilter === "unmirrored" && r.mirrored) return false;
      return true;
    });
    rows.sort(function (a, b) {
      if (state.sort === "mirrored") {
        if (a.mirrored !== b.mirrored) return a.mirrored ? -1 : 1;
      } else if (state.sort === "commit") {
        var ta = a.last_commit_at || "";
        var tb = b.last_commit_at || "";
        if (ta !== tb) return tb.localeCompare(ta);
      } else if (state.sort === "private") {
        if (a.private !== b.private) return a.private ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    return rows;
  }

  function renderList() {
    var host = document.getElementById("r-list");
    var rows = filtered();
    if (!rows.length) {
      host.innerHTML = G.emptyState(
        state.q || state.statusFilter !== "all" ? "No matching repositories" : "No repositories",
        state.q || state.statusFilter !== "all" ? "Clear the search or status filter to see all." : "This platform has no repositories yet.",
        "repos",
        (state.q || state.statusFilter !== "all")
          ? '<button class="btn sm" id="r-clearq" type="button">Clear filters</button>'
          : '<a class="btn sm" href="platforms.html">Check platform</a>');
      var cq = document.getElementById("r-clearq");
      if (cq) cq.addEventListener("click", function () {
        document.getElementById("r-q").value = "";
        state.q = ""; state.statusFilter = "all";
        document.querySelectorAll("[data-sf]").forEach(function (x) {
          x.classList.toggle("on", x.getAttribute("data-sf") === "all");
        });
        renderList();
      });
      return;
    }

    host.innerHTML = '<div class="repo-rows' + (state.compact ? " compact" : "") + '">' +
      rows.map(function (r) {
        var on = !!state.sel[r.name];
        var vis = '<span class="badge muted">' + (r.private ? "private" : "public") + "</span>";
        var fork = r.fork ? ' <span class="badge muted">fork</span>' : "";
        var arch = r.archived ? ' <span class="badge warn">archived</span>' : "";
        var mir = r.mirrored
          ? '<span class="badge ok">mirrored</span>'
          : '<span class="badge muted">not mirrored</span>';
        var commitInfo = r.last_commit
          ? '<span class="sha-pill">' + G.esc(r.last_commit) + '</span>' +
            (r.last_commit_at ? '<span>' + G.esc(G.agoIso(r.last_commit_at)) + "</span>" : "")
          : "";
        var branchInfo = r.default_branch ? '<span class="mono">' + G.esc(r.default_branch) + "</span>" : "";
        var zipBtn = r.mirrored
          ? '<a class="btn sm" href="/api/repos/archive?platform=' + encodeURIComponent(state.platform) +
            "&repo=" + encodeURIComponent(r.name) + '" title="Download ZIP snapshot from mirror hub" aria-label="Download ZIP for ' + G.esc(r.name) + '">' +
            G.I.download + (state.compact ? "" : "<span>ZIP</span>") + "</a>"
          : "";
        return '<div class="repo-row">' +
          '<input type="checkbox" name="selected_repo" aria-label="Select ' + G.esc(r.name) + '" data-repo="' + G.esc(r.name) + '"' + (on ? " checked" : "") + ">" +
          '<div class="repo-main">' +
            '<span class="repo-name">' + G.esc(r.name) + "</span>" + vis + fork + arch +
          "</div>" +
          '<div class="repo-meta">' + mir + branchInfo + commitInfo + "</div>" +
          '<div class="repo-row-actions">' +
            zipBtn +
            '<button type="button" class="btn sm" data-sync-one="' + G.esc(r.name) + '">Sync</button>' +
          "</div>" +
        "</div>";
      }).join("") + "</div>";

    host.querySelectorAll("input[data-repo]").forEach(function (c) {
      c.addEventListener("change", function () {
        if (c.checked) state.sel[c.dataset.repo] = true;
        else delete state.sel[c.dataset.repo];
        updateActions();
      });
    });
    host.querySelectorAll("[data-sync-one]").forEach(function (b) {
      b.addEventListener("click", function () {
        var rname = b.getAttribute("data-sync-one");
        G.busy(b, function () {
          return G.startSync({ repos: rname, to: state.to || undefined })
            .then(function (r) { showLive(rname, r.job_id, function () { loadRepos(false); }); })
            .catch(function (e) {
              if (e.status === 409) G.toast(e.error || "Another sync is running", "warn");
              else G.toast(G.apiError(e), "bad");
            });
        });
      });
    });
  }

  function selectedNames() { return Object.keys(state.sel); }

  function updateActions() {
    var n = selectedNames().length;
    document.getElementById("r-count").textContent = n;
    document.getElementById("r-actions").classList.toggle("hide", !n);
  }

  function doSync(to) {
    var names = selectedNames();
    if (!names.length) return Promise.resolve();
    return G.startSync({ repos: names.join(","), to: to || state.to || undefined })
      .then(function (r) { showLive(names.length + " repo(s)", r.job_id, function () { loadRepos(false); }); })
      .catch(function (e) {
        if (e.status === 409) G.toast(e.error || "Already running", "warn");
        else G.toast(G.apiError(e), "bad");
      });
  }

  function saveSelection() {
    var names = selectedNames();
    if (!names.length) return G.toast("Select repositories first", "warn");
    G.api("POST", "/api/repos/selection-file", { platform: state.platform, repos: names })
      .then(function (d) {
        G.toast(names.length + " repositories attached to route(s): " + (d.routes || []).join(", "), "ok");
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
  }

  // ---- Compare & Cleanup ----
  function runCompare(btn, opts) {
    opts = opts || {};
    var body = document.getElementById("r-cmp-body");
    if (!state.cmp) {
      body.innerHTML = G.loading("Comparing commits across every site…") +
        '<div class="viewer mt" id="r-cmp-lines" role="log" aria-live="polite" tabindex="0" aria-label="Comparison output"></div>';
    }
    var lines = document.getElementById("r-cmp-lines");
    if (lines) lines.textContent = "Starting comparison…";
    var req = { kind: "compare" };
    if (state.cmpRoute) req.route = state.cmpRoute;
    G.busy(btn, function () {
      return G.api("POST", "/api/jobs", req).then(function (r) {
        var parsed = [];
        G.watchJob("/api/jobs/" + encodeURIComponent(r.job_id) + "/stream", {
          onLine: function (line) {
            try {
              var d = JSON.parse(line);
              if (d && d.repos && d.route) parsed.push(d);
            } catch (e) {}
            if (!lines) return;
            var div = document.createElement("div");
            div.className = G.stateClass(line);
            div.textContent = line.length > 350 ? line.slice(0, 350) + "…" : line;
            lines.appendChild(div);
            lines.scrollTop = lines.scrollHeight;
          },
          onDone: function (d) {
            var data = parsed.filter(function (m) { return m.route === state.cmpRoute; })[0] || parsed[0];
            if (!data) {
              if (!state.cmp) {
                body.innerHTML = G.errorBox("Comparison produced no data (exit " + (d.exit ?? "?") + ")");
              }
              return;
            }
            state.cmpMap[data.route] = data;
            state.cmp = data;
            renderMatrix();
          }
        });
      }).catch(function (e) {
        if (e.status === 409) G.toast(e.error || "Another job is running", "warn");
        else if (!opts.silent) G.toast(G.apiError(e), "bad");
        if (!state.cmp) body.innerHTML = G.errorBox(e);
      });
    });
  }

  function runJob(kind, btn) {
    var req = { kind: kind };
    if (state.cmpRoute) req.route = state.cmpRoute;
    return G.busy(btn, function () {
      return G.api("POST", "/api/jobs", req).then(function (r) {
        showLive(kind + (state.cmpRoute ? " (" + state.cmpRoute + ")" : ""), r.job_id, function () {
          if (kind === "fix") runCompare(null, { silent: true });
        }, true);
      }).catch(function (e) {
        if (e.status === 409) G.toast(e.error || "Another job is running", "warn");
        else G.toast(G.apiError(e), "bad");
      });
    });
  }

  function autoCompare() {
    G.api("GET", "/api/routes").then(function (rd) {
      state.cmpRoutes = rd.routes || [];
      var sel = document.getElementById("r-cmp-route");
      var wrap = document.getElementById("r-cmp-route-wrap");
      if (!sel) return;
      if (!state.cmpRoutes.length) {
        if (wrap) wrap.classList.add("hide");
        document.getElementById("r-cmp-body").innerHTML = G.emptyState("No routes configured",
          "Create a route first to compare commits across sites.", "routes",
          '<a class="btn primary sm" href="routes.html">Create route</a>');
        return;
      }
      if (wrap) wrap.classList.remove("hide");
      sel.innerHTML = state.cmpRoutes.map(function (r) {
        return '<option value="' + G.esc(r.name) + '">' + G.esc(r.name) + " (" + G.esc(r.source) + ")</option>";
      }).join("");
      if (!state.cmpRoute) state.cmpRoute = state.cmpRoutes[0].name;
      sel.value = state.cmpRoute;
      sel.onchange = function () {
        state.cmpRoute = sel.value;
        state.cmp = state.cmpMap[state.cmpRoute] || null;
        if (state.cmp) renderMatrix();
        else runCompare(null);
      };

      G.api("GET", "/api/compare").then(function (d) {
        (d.routes || []).forEach(function (m) { state.cmpMap[m.route] = m; });
        var mine = state.cmpMap[state.cmpRoute] || (d.routes || [])[0] || null;
        if (d.cached && mine) {
          state.cmp = mine;
          renderMatrix();
        }
        if (!d.cached || d.age_sec > 280 || !state.cmpMap[state.cmpRoute]) {
          runCompare(null, { silent: true });
        }
      }).catch(function () { runCompare(null, { silent: true }); });
    }).catch(function () {});
  }

  function cell(sha, src, err) {
    if (err) {
      return '<td><span class="cell-status warn" title="' + G.esc(err) + '">' +
        G.I.alert + "<span>unreachable</span></span></td>";
    }
    if (!sha) {
      return '<td><span class="cell-status bad" title="Missing on this target">' +
        G.I.x + "<span>missing</span></span></td>";
    }
    var short = sha.slice(0, 8);
    if (sha === src) {
      return '<td><span class="cell-status ok mono" title="' + G.esc(sha) + '">' +
        G.I.check + "<span>" + short + "</span></span></td>";
    }
    var tip = src ? (sha + " (source has " + src.slice(0, 8) + ")") : sha;
    return '<td><span class="cell-status warn mono" title="' + G.esc(tip) + '">' +
      G.I.refresh + "<span>" + short + "</span></span></td>";
  }

  function renderMatrix() {
    var body = document.getElementById("r-cmp-body");
    var d = state.cmp;
    if (!d) return;
    var q = state.cmpQ;
    var rows = d.repos.filter(function (r) {
      return !q || r.name.toLowerCase().indexOf(q) >= 0;
    });
    var tgts = d.targets || [];
    var ok = rows.filter(function (r) {
      return r.src && !Object.keys(r.errors || {}).length && tgts.every(function (t) { return r.targets[t] === r.src; });
    }).length;
    var unknown = rows.filter(function (r) { return Object.keys(r.errors || {}).length > 0; }).length;
    var extraBits = Object.keys(d.extra || {}).map(function (t) {
      return '<span class="chip warn">' + G.esc(t) + " +" + d.extra[t].length + " extra</span>";
    }).join("");
    var head = '<div class="inline mb">' +
      '<span class="chip">source ' + G.esc(d.source) + "</span>" +
      '<span class="chip ' + (d.problems ? "warn" : "ok") + '">' + rows.length + " repos · " + ok + " in sync · " + (rows.length - ok - unknown) + " off</span>" +
      (unknown ? '<span class="chip warn">' + unknown + " unreachable</span>" : "") +
      extraBits +
      "</div>";
    if (!rows.length) {
      body.innerHTML = head + G.emptyState("No matching repositories", "Clear the filter to see all.", "repos");
      return;
    }
    var table =
      '<div class="table-wrap" tabindex="0" role="region" aria-label="Repository commit comparison">' +
      '<table><thead><tr><th>Repository</th><th>' + G.esc(d.source) + " (source)</th>" +
      tgts.map(function (t) { return "<th>" + G.esc(t) + "</th>"; }).join("") +
      "</tr></thead><tbody>" +
      rows.map(function (r) {
        var errs = r.errors || {};
        return '<tr><td class="mono">' + G.esc(r.name) + "</td>" +
          '<td class="mono ' + (errs.__src__ ? "warn" : "") + '" title="' + G.esc(errs.__src__ || "") + '">' +
          (r.src ? r.src.slice(0, 8) : (errs.__src__ ? "unreachable" : "—")) + "</td>" +
          tgts.map(function (t) { return cell(r.targets[t], r.src, errs[t]); }).join("") +
          "</tr>";
      }).join("") + "</tbody></table></div>";
    var extra = Object.keys(d.extra || {}).map(function (t) {
      return '<div class="mt"><strong>' + G.esc(t) + "</strong> has " + d.extra[t].length +
        ' extra repository(s) not on ' + G.esc(d.source) + ':<div class="mono muted u-fs12 u-mt4">' +
        G.esc(d.extra[t].join(", ")) + "</div></div>";
    }).join("");
    body.innerHTML = head + table + extra + pruneBox(d);
    wirePrune();
  }

  function pruneBox(d) {
    var extra = d.extra || {};
    var total = Object.keys(extra).reduce(function (a, t) { return a + extra[t].length; }, 0);
    if (!total) return "";
    var allowed = (d.prune_repos || []);
    if (!allowed.length) {
      return '<p class="muted u-fs125 u-mt14">To delete extra target repositories during sync, select <strong>Full 1:1</strong> in <a href="settings.html">Settings</a> (or enable target cleanup in <a href="routes.html">Sync &amp; Routes</a>).</p>';
    }
    var groups = Object.keys(extra).map(function (t) {
      return '<div class="mt"><div class="row"><span><strong>' + G.esc(t) +
        "</strong> — " + extra[t].length + " extra</span>" +
        '<div class="actions"><button class="linkbtn u-fs12" data-pick="all" data-target="' + G.esc(t) + '">Select all</button>' +
        '<button class="linkbtn u-fs12" data-pick="none" data-target="' + G.esc(t) + '">None</button></div></div>' +
        '<div class="u-col6 u-mt4">' + extra[t].map(function (n) {
          return '<label class="check"><input type="checkbox" name="r-pick" data-target="' + G.esc(t) + '" value="' + G.esc(n) + '"> ' + G.esc(n) + "</label>";
        }).join("") + "</div></div>";
    }).join("");
    return '<div class="mt u-topline u-pt12">' + groups +
      '<div class="row mt"><span><strong id="r-pick-n">0</strong> of ' + total + " selected · targets: " + G.esc(allowed.join(", ")) + "</span>" +
      '<div class="actions"><button class="btn sm" id="r-pick-clear" type="button">Clear</button>' +
      '<button class="btn sm danger" id="r-prune" type="button" disabled>Delete selected…</button></div></div></div>';
  }

  function picks() {
    return Array.prototype.slice.call(document.querySelectorAll('input[name="r-pick"]:checked'));
  }

  function wirePrune() {
    var boxes = Array.prototype.slice.call(document.querySelectorAll('input[name="r-pick"]'));
    var btn = document.getElementById("r-prune");
    var count = document.getElementById("r-pick-n");
    function sync() {
      var n = picks().length;
      if (count) count.textContent = n;
      if (btn) btn.disabled = n === 0;
    }
    boxes.forEach(function (b) { b.addEventListener("change", sync); });
    document.querySelectorAll("[data-pick]").forEach(function (b) {
      b.addEventListener("click", function () {
        var t = b.getAttribute("data-target");
        var on = b.getAttribute("data-pick") === "all";
        boxes.forEach(function (x) { if (x.getAttribute("data-target") === t) x.checked = on; });
        sync();
      });
    });
    var clear = document.getElementById("r-pick-clear");
    if (clear) clear.addEventListener("click", function () {
      boxes.forEach(function (x) { x.checked = false; }); sync();
    });
    if (btn) btn.addEventListener("click", doPrune);
    sync();
  }

  function doPrune() {
    var d = state.cmp;
    var sel = picks().map(function (b) { return b.getAttribute("data-target") + ":" + b.value; });
    if (!sel.length) return G.toast("Tick at least one repository", "warn");
    var n = sel.length;
    G.modalConfirm({
      title: "Delete " + n + " repository(s)?",
      message: "Route " + d.route + " — these exist on a target but not on " + d.source + ":\n\n" +
        sel.join("\n") + "\n\nThis permanently deletes them (code, issues, wiki, stars).",
      confirmText: "Continue",
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      return G.modalConfirm({
        title: "Confirm permanent deletion",
        message: "Type “" + d.route + "” to delete " + n + " repository(s).",
        confirmText: "Delete permanently",
        danger: true,
        prompt: d.route
      });
    }).then(function (typed) {
      if (!typed) return;
      return G.api("POST", "/api/jobs", { kind: "prune", route: d.route, only: sel })
        .then(function (r) {
          showLive("Delete " + n + " repo(s)", r.job_id, function () {
            state.cmp = null; runCompare(null);
          }, true);
        }).catch(function (e) {
          if (e.status === 409) G.toast(e.error || "Another job is running", "warn");
          else G.toast(G.apiError(e), "bad");
        });
    });
  }

  function showLive(label, jobId, onFinished, isJobEndpoint) {
    var host = document.getElementById("r-live");
    host.innerHTML =
      '<section class="card"><div class="bar"><span class="route-title">' + G.esc(label) + "</span>" +
      '<span class="muted mono" id="rl-pct">running…</span></div>' +
      '<div class="progress mt"><span id="rl-fill" class="u-w0"></span></div>' +
      '<div class="viewer mt" id="rl-lines" role="log" aria-live="polite" tabindex="0" aria-label="Job output">Running…</div></section>';
    var lines = document.getElementById("rl-lines");
    var cleared = false;
    function clearWait() { if (!cleared) { cleared = true; lines.textContent = ""; } }
    var url = isJobEndpoint
      ? ("/api/jobs/" + encodeURIComponent(jobId) + "/stream")
      : ("/api/sync/stream?job_id=" + encodeURIComponent(jobId));
    G.watchJob(url, {
      onProgress: function (p) {
        if (p.total) {
          document.getElementById("rl-pct").textContent = p.done + "/" + p.total;
          document.getElementById("rl-fill").style.width = G.pct(p.done, p.total) + "%";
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
        var pctEl = document.getElementById("rl-pct");
        if (pctEl) pctEl.textContent = d.exit === 0 ? "done" : "exit " + d.exit;
        G.toast(label + (d.exit === 0 ? " finished" : " finished (exit " + d.exit + ")"),
                d.exit === 0 ? "ok" : "bad");
        if (onFinished) onFinished(d);
      }
    });
    host.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  G.mount("repos", render);
})();
