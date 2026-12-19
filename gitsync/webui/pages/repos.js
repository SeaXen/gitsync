/* Repositories — unified repo browser, Git Workbench (Files, Branches & Tags,
   Commits & Diffs, Settings, Bundles/LFS/Working-Dir), Quick-Add & Create,
   comfortable/compact view, site commit comparison & conflict resolver. */
(function () {
  var G = window.Gitsync;
  var state = {
    tab: "browse",
    platform: "",
    platforms: [],
    repos: [],
    sel: {},
    q: "",
    category: "all",
    categories: [],
    statusFilter: "all",
    sort: "name",
    compact: false,
    to: "",
    cmp: null,
    cmpQ: "",
    cmpRoute: "",
    cmpMap: {},
    cmpRoutes: [],
    wb: null
  };

  try { state.compact = localStorage.getItem("gs:repo-view") === "compact"; } catch (e) {}

  function renderDiffHtml(diffText) {
    if (!diffText) return '<div class="muted u-fs125">No textual differences.</div>';
    var lines = String(diffText).split("\n");
    return '<div class="diff-view">' + lines.map(function (ln) {
      var cls = "diff-line";
      if (ln.indexOf("+++") === 0 || ln.indexOf("---") === 0 || ln.indexOf("diff --git") === 0 || ln.indexOf("index ") === 0) {
        cls += " d-meta";
      } else if (ln.indexOf("@@") === 0) {
        cls += " d-hunk";
      } else if (ln.charAt(0) === "+") {
        cls += " d-add";
      } else if (ln.charAt(0) === "-") {
        cls += " d-del";
      }
      return '<div class="' + cls + '">' + G.esc(ln || " ") + "</div>";
    }).join("") + "</div>";
  }

  function render(main) {
    main.innerHTML =
      G.bar("Repositories", "",
        '<button class="btn sm" id="r-quick-toggle" type="button">' + G.I.plus + '<span>Add by URL</span></button>' +
        '<button class="btn sm primary" id="r-create-toggle" type="button">' + G.I.plus + '<span>New repository</span></button>',
        null, false, "r-subtabs") +

      '<section class="card hide" id="r-create-panel">' +
        '<div class="card-head"><div><h2 class="card-title">Create a new repository</h2>' +
        '<div class="muted u-fs12">Creates the repository on one or more connected platforms at once.</div></div>' +
        '<button class="btn sm ghost" id="r-create-close" type="button">Close</button></div>' +
        '<div class="form-grid-3">' +
          G.field("Repository name", '<input type="text" id="rc-name" placeholder="e.g. my-project" spellcheck="false">', "Letters, numbers, ., _, -") +
          G.field("Visibility", G.select("rc-priv", "1", [
            { v: "1", l: "Private — only you" },
            { v: "0", l: "Public — anyone can view" }
          ])) +
          G.field("Default branch", '<input type="text" id="rc-branch" value="main" spellcheck="false">') +
        '</div>' +
        '<div class="form-grid">' +
          G.field("Description (optional)", '<input type="text" id="rc-desc" placeholder="Short summary of this repository">') +
          '<div class="field"><label>Create on platforms</label><div id="rc-plats" class="check-group"></div></div>' +
        '</div>' +
        '<div class="card-foot">' +
          '<label class="check"><input type="checkbox" id="rc-init" checked> Initialize with README.md (recommended)</label>' +
          '<button class="btn sm primary" id="rc-submit" type="button">' + G.I.plus + '<span>Create repository</span></button>' +
        '</div>' +
      '</section>' +

      '<section class="card hide" id="r-quick-panel">' +
        '<div class="card-head"><div><h2 class="card-title">Mirror a repository by URL</h2>' +
        '<div class="muted u-fs12">Paste any HTTPS link from GitHub, GitLab, Codeberg, or a self-hosted forge.</div></div>' +
        '<button class="btn sm ghost" id="r-quick-close" type="button">Close</button></div>' +
        '<div class="form-grid">' +
          G.field("Repository URL", '<input type="url" id="rq-url" placeholder="https://github.com/owner/repo" spellcheck="false">') +
          G.field("Category (optional)", '<input type="text" id="rq-cat" list="rq-cat-list" placeholder="e.g. Work, Games, Homelab">' +
            '<datalist id="rq-cat-list"></datalist>') +
          G.field("Backup target", '<select id="rq-target"></select>', "Uses a local backup folder if left on default") +
          G.field("Token (private repos only)", '<input type="password" id="rq-token" autocomplete="off" spellcheck="false" placeholder="Optional">') +
        '</div>' +
        '<div id="rq-branches-wrap" class="mb hide"></div>' +
        '<div class="card-foot">' +
          '<button class="btn sm" id="rq-probe" type="button">Check branches (optional)</button>' +
          '<button class="btn sm primary" id="rq-submit" type="button">' + G.I.sync + '<span>Mirror now</span></button>' +
        '</div>' +
      '</section>' +

      '<div id="r-pane-browse" class="stack">' +
        '<div id="r-workbench" class="stack hide"></div>' +
        '<div id="r-browse-main" class="stack">' +
          '<section class="card">' +
            '<div class="mobile-filters-toggle mb">' +
              '<button type="button" class="btn sm" id="r-filters-toggle" aria-expanded="false" aria-controls="r-filters-body">' +
                G.I.search + '<span>Filters &amp; sort</span></button>' +
            '</div>' +
            '<div id="r-filters-body" class="mobile-filters-body is-collapsed">' +
            '<div class="repo-toolbar">' +
              '<div class="u-min200">' + G.field("Platform", '<select id="r-plat" name="platform"></select>') + '</div>' +
              '<div class="grow u-min180">' + G.field("Search", '<input type="search" id="r-q" name="filter" autocomplete="off" placeholder="Search repositories">') + '</div>' +
              '<div class="u-min150">' + G.field("Category", '<select id="r-cat" name="category"><option value="all">All categories</option></select>') + '</div>' +
              '<div class="u-min150">' + G.field("Sort", G.select("r-sort", state.sort, [
                { v: "name", l: "Name (A–Z)" },
                { v: "mirrored", l: "Mirrored first" },
                { v: "commit", l: "Recent commit" },
                { v: "private", l: "Private first" }
              ])) + '</div>' +
              '<div class="field"><label>View</label>' +
                '<div class="segmented" role="group" aria-label="List density">' +
                  '<button type="button" id="r-view-comf" aria-pressed="' + (state.compact ? "false" : "true") + '"' + (state.compact ? "" : ' class="on"') + '>Comfortable</button>' +
                  '<button type="button" id="r-view-comp" aria-pressed="' + (state.compact ? "true" : "false") + '"' + (state.compact ? ' class="on"' : "") + '>Compact</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="row toolbar-sep mb">' +
              '<div class="u-row8">' +
                '<div class="filter-pills" role="group" aria-label="Mirror status filter">' +
                  '<button type="button" class="pill-btn on" data-sf="all" aria-pressed="true">All</button>' +
                  '<button type="button" class="pill-btn" data-sf="mirrored" aria-pressed="false">Mirrored</button>' +
                  '<button type="button" class="pill-btn" data-sf="unmirrored" aria-pressed="false">Not mirrored</button>' +
                '</div>' +
                '<label class="check"><input type="checkbox" id="r-forks" name="include_forks"> Include forks</label>' +
              '</div>' +
              '<div class="actions">' +
                '<button class="btn sm" id="r-all" type="button">Select all</button>' +
                '<button class="btn sm" id="r-none" type="button">Clear</button>' +
                '<button class="btn sm" id="r-refresh-list" type="button">' + G.I.refresh + '<span>Refresh</span></button>' +
              '</div>' +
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
          '<p class="muted u-fs12 u-mt2 mb">Click any mismatched cell to inspect the diff and resolve conflicts, or clean up extra target repositories below.</p>' +
          '<div id="r-verify-report" class="mb hide"></div>' +
          '<div id="r-cmp-body" class="toolbar-sep">' + G.loading("Checking commit status across sites…") + '</div>' +
        '</section>' +
      '</div>' +

      '<div id="r-live"></div>';

    if (location.hash === "#compare") {
      state.tab = "compare";
      document.getElementById("r-pane-browse").classList.add("hide");
      document.getElementById("r-pane-compare").classList.remove("hide");
    }
    renderSubtabs();
    wireEvents();
    loadInitialData();
    if (state.tab === "compare") autoCompare();
  }

  function renderSubtabs() {
    G.subtabs(document.getElementById("r-subtabs"), [
      { id: "browse", label: "Browse & Manage", icon: "repos", count: state.repos.length || null },
      { id: "compare", label: "Compare & Cleanup", icon: "routes" }
    ], state.tab, function (id) {
      state.tab = id;
      if (history.replaceState) {
        history.replaceState(null, "", (location.pathname || "repos.html") + (id === "compare" ? "#compare" : ""));
      }
      renderSubtabs();
      document.getElementById("r-pane-browse").classList.toggle("hide", id !== "browse");
      document.getElementById("r-pane-compare").classList.toggle("hide", id !== "compare");
      if (id === "compare" && !state.cmp) autoCompare();
    });
  }

  function wireEvents() {
    var ftBtn = document.getElementById("r-filters-toggle");
    var ftBody = document.getElementById("r-filters-body");
    if (ftBtn && ftBody) {
      ftBtn.addEventListener("click", function () {
        var collapsed = ftBody.classList.toggle("is-collapsed");
        ftBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      });
    }
    var qp = document.getElementById("r-quick-panel");
    var cp = document.getElementById("r-create-panel");
    document.getElementById("r-quick-toggle").addEventListener("click", function () {
      cp.classList.add("hide");
      qp.classList.toggle("hide");
      if (!qp.classList.contains("hide")) {
        var u = document.getElementById("rq-url");
        if (u) u.focus();
      }
    });
    document.getElementById("r-quick-close").addEventListener("click", function () {
      qp.classList.add("hide");
    });

    document.getElementById("r-create-toggle").addEventListener("click", function () {
      qp.classList.add("hide");
      cp.classList.toggle("hide");
      if (!cp.classList.contains("hide")) {
        renderCreatePlatforms();
        var n = document.getElementById("rc-name");
        if (n) n.focus();
      }
    });
    document.getElementById("r-create-close").addEventListener("click", function () {
      cp.classList.add("hide");
    });
    document.getElementById("rc-submit").addEventListener("click", function () {
      var name = (document.getElementById("rc-name").value || "").trim();
      var priv = document.getElementById("rc-priv").value === "1";
      var branch = (document.getElementById("rc-branch").value || "main").trim() || "main";
      var desc = (document.getElementById("rc-desc").value || "").trim();
      var init = document.getElementById("rc-init").checked;
      var plats = Array.prototype.slice.call(document.querySelectorAll(".rc-plat:checked")).map(function (c) { return c.value; });
      if (!name) { G.toast("Enter a repository name", "warn"); return; }
      if (!plats.length) { G.toast("Select at least one platform", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/create", {
          name: name, private: priv, default_branch: branch,
          description: desc, auto_init: init, platforms: plats
        }).then(function (d) {
          var okList = (d.created || []).map(function (x) { return x.platform; });
          G.toast("Created " + name + " on " + okList.join(", "),
            (d.errors && d.errors.length) ? "warn" : "ok");
          cp.classList.add("hide");
          document.getElementById("rc-name").value = "";
          document.getElementById("rc-desc").value = "";
          loadRepos(true);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    document.getElementById("rq-probe").addEventListener("click", function () {
      var url = (document.getElementById("rq-url").value || "").trim();
      var token = (document.getElementById("rq-token").value || "").trim();
      var bw = document.getElementById("rq-branches-wrap");
      if (!url) { G.toast("Paste a repository URL first", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/branches-probe", { url: url, token: token })
          .then(function (res) {
            var list = res.branches || [];
            if (!list.length) {
              bw.classList.remove("hide");
              bw.innerHTML = '<div class="muted u-fs12">No remote branches found yet (empty repository).</div>';
              return;
            }
            bw.classList.remove("hide");
            bw.innerHTML =
              '<div class="field"><label>Choose branches to track (optional — leave all unchecked for every branch)</label>' +
              '<div class="check-group">' +
              list.slice(0, 30).map(function (b) {
                var chk = b.name === res.default_branch ? " checked" : "";
                return '<label class="check"><input type="checkbox" class="rq-br" value="' + G.esc(b.name) + '"' + chk + "> " +
                  '<span class="mono">' + G.esc(b.name) + "</span></label>";
              }).join("") +
              "</div></div>";
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    document.getElementById("rq-submit").addEventListener("click", function () {
      var url = (document.getElementById("rq-url").value || "").trim();
      var target = document.getElementById("rq-target").value;
      var token = (document.getElementById("rq-token").value || "").trim();
      var cat = (document.getElementById("rq-cat").value || "").trim();
      var branches = Array.prototype.slice.call(document.querySelectorAll(".rq-br:checked")).map(function (c) { return c.value; });
      if (!url) { G.toast("Paste a repository URL first", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/quick-add", {
          url: url, target: target, token: token, category: cat,
          branches: branches, sync_now: true
        })
          .then(function (r) {
            G.toast("Added " + r.repo + " (" + r.platform + " → " + r.target + ")", "ok");
            qp.classList.add("hide");
            document.getElementById("rq-url").value = "";
            document.getElementById("rq-token").value = "";
            document.getElementById("rq-cat").value = "";
            var bw = document.getElementById("rq-branches-wrap");
            if (bw) { bw.classList.add("hide"); bw.innerHTML = ""; }
            if (r.job_id) showLive(r.repo, r.job_id, loadRepos);
            loadInitialData();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    document.getElementById("r-q").addEventListener("input", function (e) {
      state.q = e.target.value.toLowerCase();
      renderList(); updateActions();
    });
    document.getElementById("r-cat").addEventListener("change", function (e) {
      state.category = e.target.value || "all";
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
          var on = x === b;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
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
      comfBtn.setAttribute("aria-pressed", !compact ? "true" : "false");
      compBtn.classList.toggle("on", compact);
      compBtn.setAttribute("aria-pressed", compact ? "true" : "false");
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
      G.busy(this, function () { return doSync(local.name); });
    });
    document.getElementById("r-save").addEventListener("click", function () {
      G.busy(this, saveSelection);
    });

    document.getElementById("r-cmp-again").addEventListener("click", function () { runCompare(this); });
    document.getElementById("r-verify-btn").addEventListener("click", function () { runVerify(this); });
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

  function renderCreatePlatforms() {
    var box = document.getElementById("rc-plats");
    if (!box) return;
    var enabled = state.platforms.filter(function (p) { return p.enabled && p.type !== "generic"; });
    if (!enabled.length) {
      box.innerHTML = '<span class="muted u-fs12">No enabled platforms</span>';
      return;
    }
    box.innerHTML = enabled.map(function (p) {
      var chk = p.name === state.platform ? " checked" : "";
      return '<label class="check"><input type="checkbox" class="rc-plat" value="' + G.esc(p.name) + '"' + chk + "> " +
        G.esc(p.name) + ' <span class="badge muted">' + G.esc(p.type) + "</span></label>";
    }).join("");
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
        closeWorkbench();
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
      renderCreatePlatforms();
      loadRepos(false);
    }).catch(function (e) {
      document.getElementById("r-list").innerHTML = G.errorBox(e);
    });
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
      state.categories = d.categories || [];
      var catSel = document.getElementById("r-cat");
      if (catSel) {
        catSel.innerHTML = '<option value="all">All categories</option>' +
          state.categories.map(function (c) {
            return '<option value="' + G.esc(c) + '">' + G.esc(c) + "</option>";
          }).join("");
        if (state.category !== "all" && state.categories.indexOf(state.category) === -1) state.category = "all";
        catSel.value = state.category;
      }
      var dl = document.getElementById("rq-cat-list");
      if (dl) {
        dl.innerHTML = state.categories.map(function (c) { return '<option value="' + G.esc(c) + '">'; }).join("");
      }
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
      if (state.category !== "all" && (r.category || "") !== state.category) return false;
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
    var allBtn = document.getElementById("r-all");
    var noneBtn = document.getElementById("r-none");
    if (allBtn) allBtn.disabled = !rows.length;
    if (noneBtn) noneBtn.disabled = !selectedNames().length && !rows.length;
    if (!rows.length) {
      host.innerHTML = G.emptyState(
        state.q || state.category !== "all" || state.statusFilter !== "all" ? "No matching repositories" : "No repositories",
        state.q || state.category !== "all" || state.statusFilter !== "all" ? "Clear the search or status filter to see all." : "This platform has no repositories yet.",
        "repos",
        (state.q || state.category !== "all" || state.statusFilter !== "all")
          ? '<button class="btn sm" id="r-clearq" type="button">Clear filters</button>'
          : '<a class="btn sm" href="platforms.html">Check platform</a>');
      var cq = document.getElementById("r-clearq");
      if (cq) cq.addEventListener("click", function () {
        document.getElementById("r-q").value = "";
        state.q = ""; state.category = "all"; state.statusFilter = "all";
        var cs = document.getElementById("r-cat"); if (cs) cs.value = "all";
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
        var catBadge = r.category ? ' <span class="badge">' + G.esc(r.category) + "</span>" : "";
        var pauseBadge = r.paused ? ' <span class="badge warn">paused</span>' : "";
        var fork = r.fork ? ' <span class="badge muted">fork</span>' : "";
        var arch = r.archived ? ' <span class="badge warn">archived</span>' : "";
        var workBadge = r.working ? ' <span class="badge ' + (r.dirty ? "warn" : "muted") + '">' + (r.dirty ? "working (dirty)" : "working") + "</span>" : "";
        var mir = r.mirrored
          ? '<span class="badge ok">mirrored</span>'
          : (r.local_ready ? '<span class="badge ok">local</span>' : '<span class="badge muted">not mirrored</span>');
        var commitInfo = r.last_commit
          ? '<span class="sha-pill">' + G.esc(r.last_commit) + '</span>' +
            (r.last_commit_at ? '<span>' + G.esc(G.agoIso(r.last_commit_at)) + "</span>" : "")
          : "";
        var branchInfo = r.default_branch ? '<span class="mono">' + G.esc(r.default_branch) + "</span>" : "";
        var canDownload = !!(r.mirrored || r.local_ready);
        var zipBtn = canDownload
          ? '<a class="btn sm" href="/api/repos/archive?platform=' + encodeURIComponent(state.platform) +
            "&repo=" + encodeURIComponent(r.name) + '" title="Download ZIP snapshot" aria-label="Download ZIP for ' + G.esc(r.name) + '">' +
            G.I.download + (state.compact ? "" : "<span>ZIP</span>") + "</a>"
          : "";
        return '<div class="repo-row">' +
          '<input type="checkbox" name="selected_repo" aria-label="Select ' + G.esc(r.name) + '" data-repo="' + G.esc(r.name) + '"' + (on ? " checked" : "") + ">" +
          '<div class="repo-main">' +
            '<button type="button" class="linkbtn repo-name" data-open-wb="' + G.esc(r.name) + '">' + G.esc(r.name) + "</button>" +
            vis + catBadge + pauseBadge + fork + arch + workBadge +
          "</div>" +
          '<div class="repo-meta">' + mir + branchInfo + commitInfo + "</div>" +
          '<div class="repo-row-actions">' +
            '<button type="button" class="btn sm" data-pause-one="' + G.esc(r.name) + '" data-paused="' + (r.paused ? "1" : "0") + '" title="' + (r.paused ? "Resume scheduled sync" : "Pause scheduled sync for this repo") + '">' +
              (r.paused ? "Resume" : "Pause") + "</button>" +
            '<button type="button" class="btn sm" data-open-wb="' + G.esc(r.name) + '" aria-label="Open Git workbench for ' + G.esc(r.name) + '">' + G.I.code + (state.compact ? "" : "<span>Git</span>") + "</button>" +
            zipBtn +
            '<button type="button" class="btn sm" data-sync-one="' + G.esc(r.name) + '">Sync</button>' +
          "</div>" +
        "</div>";
      }).join("") + "</div>";

    host.querySelectorAll("[data-pause-one]").forEach(function (b) {
      b.addEventListener("click", function () {
        var rname = b.getAttribute("data-pause-one");
        var nextPaused = b.getAttribute("data-paused") !== "1";
        G.busy(b, function () {
          return G.api("POST", "/api/repos/repo-meta", { repo: rname, paused: nextPaused })
            .then(function () {
              G.toast((nextPaused ? "Paused " : "Resumed ") + rname, "ok");
              loadRepos(false);
            }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });
    });

    host.querySelectorAll("input[data-repo]").forEach(function (c) {
      c.addEventListener("change", function () {
        if (c.checked) state.sel[c.dataset.repo] = true;
        else delete state.sel[c.dataset.repo];
        updateActions();
      });
    });
    host.querySelectorAll("[data-open-wb]").forEach(function (b) {
      b.addEventListener("click", function () {
        openWorkbench(b.getAttribute("data-open-wb"));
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

  // ---- Repository Git Workbench ----
  function setWorkbenchChrome(open) {
    ["r-create-toggle", "r-quick-toggle", "r-subtabs", "r-create-panel", "r-quick-panel"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (open) el.classList.add("hide");
      else if (id === "r-create-toggle" || id === "r-quick-toggle" || id === "r-subtabs") {
        el.classList.remove("hide");
      }
    });
  }

  function closeWorkbench() {
    state.wb = null;
    var wb = document.getElementById("r-workbench");
    var main = document.getElementById("r-browse-main");
    if (wb) { wb.classList.add("hide"); wb.innerHTML = ""; }
    if (main) main.classList.remove("hide");
    setWorkbenchChrome(false);
  }

  function openWorkbench(repoName, tab) {
    state.wb = {
      platform: state.platform,
      repo: repoName,
      tab: tab || "files",
      ref: "",
      path: "",
      info: null
    };
    setWorkbenchChrome(true);
    document.getElementById("r-browse-main").classList.add("hide");
    var wb = document.getElementById("r-workbench");
    wb.classList.remove("hide");
    wb.innerHTML = '<section class="card">' + G.loading("Loading Git details for " + repoName + "…") + "</section>";
    refreshWorkbench();
  }

  function refreshWorkbench() {
    if (!state.wb) return Promise.resolve();
    var w = state.wb;
    return G.api("GET", "/api/repos/inspect?platform=" + encodeURIComponent(w.platform) +
      "&repo=" + encodeURIComponent(w.repo))
      .then(function (d) {
        if (!state.wb || state.wb.repo !== w.repo) return;
        w.info = d;
        if (!w.ref) w.ref = d.default_branch || (d.branches[0] && d.branches[0].name) || "HEAD";
        renderWorkbenchShell();
      })
      .catch(function (e) {
        var wb = document.getElementById("r-workbench");
        if (wb) wb.innerHTML = '<section class="card"><div class="card-head"><button class="btn sm" id="wb-back-err" type="button">← Back</button></div>' + G.errorBox(e) + "</section>";
        var bk = document.getElementById("wb-back-err");
        if (bk) bk.addEventListener("click", closeWorkbench);
      });
  }

  function renderWorkbenchShell() {
    var wb = document.getElementById("r-workbench");
    var w = state.wb;
    var d = w.info;
    var r = d.repo || {};
    var badges = '<span class="badge muted">' + G.esc(w.platform) + "</span>" +
      '<span class="badge muted">' + (r.private ? "private" : "public") + "</span>" +
      (d.mirrored ? '<span class="badge ok">hub ready</span>' : '<span class="badge warn">not mirrored</span>') +
      (d.lfs ? '<span class="badge">LFS</span>' : "") +
      (d.submodules ? '<span class="badge">Submodules</span>' : "");

    wb.innerHTML =
      '<section class="card">' +
        '<div class="wb-head">' +
          '<div class="wb-crumb">' +
            '<button class="btn sm" id="wb-back" type="button">← Back</button>' +
            '<span class="wb-title">' + G.esc(w.repo) + "</span>" +
            badges +
          "</div>" +
          '<div class="actions">' +
            '<button class="btn sm" id="wb-refresh" type="button">' + G.I.refresh + '<span>Reload</span></button>' +
            '<button class="btn sm primary" id="wb-sync" type="button">' + G.I.sync + '<span>Sync repo</span></button>' +
          "</div>" +
        "</div>" +
        '<div class="wb-tabs-row"><div id="wb-tabs"></div></div>' +
      "</section>" +
      '<div id="wb-body" class="stack"></div>';

    document.getElementById("wb-back").addEventListener("click", closeWorkbench);
    document.getElementById("wb-refresh").addEventListener("click", function () {
      G.busy(this, function () { return refreshWorkbench(); });
    });
    document.getElementById("wb-sync").addEventListener("click", function () {
      G.busy(this, function () {
        return G.startSync({ repos: w.repo })
          .then(function (job) {
            showLive(w.repo, job.job_id, function () { refreshWorkbench(); loadRepos(false); });
          });
      });
    });

    function drawWbTabs() {
      G.subtabs(document.getElementById("wb-tabs"), [
        { id: "files", label: "Files & Download", icon: "folder" },
        { id: "refs", label: "Branches & Tags", icon: "branch", count: (d.branches.length + d.tags.length) || null },
        { id: "commits", label: "Commits & Compare", icon: "code" },
        { id: "settings", label: "Settings & Info", icon: "settings" },
        { id: "tools", label: "Tools & Local", icon: "tools" }
      ], w.tab, function (id) {
        w.tab = id;
        drawWbTabs();
        mountWbTab();
      });
    }
    drawWbTabs();
    mountWbTab();
  }

  function refOptionsList(d) {
    var opts = [];
    (d.branches || []).forEach(function (b) {
      opts.push({ v: b.name, l: "branch: " + b.name + (b.is_head ? " (default)" : "") });
    });
    (d.tags || []).forEach(function (t) {
      opts.push({ v: t.name, l: "tag: " + t.name });
    });
    if (!opts.length) opts.push({ v: "HEAD", l: "HEAD" });
    return opts;
  }

  function mountWbTab() {
    var body = document.getElementById("wb-body");
    var w = state.wb;
    if (!body || !w) return;
    if (w.tab === "files") renderWbFiles(body, w);
    else if (w.tab === "refs") renderWbRefs(body, w);
    else if (w.tab === "commits") renderWbCommits(body, w);
    else if (w.tab === "settings") renderWbSettings(body, w);
    else renderWbTools(body, w);
  }

  function renderWbFiles(body, w) {
    var d = w.info;
    if (!d.mirrored) {
      body.innerHTML = '<section class="card">' +
        G.emptyState("Not mirrored locally yet",
          "Sync this repository once to browse its files, branches, commits, and download snapshots.", "repos",
          '<button class="btn primary sm" id="wb-sync-now" type="button">Sync now</button>') + "</section>";
      body.querySelector("#wb-sync-now").addEventListener("click", function () {
        document.getElementById("wb-sync").click();
      });
      return;
    }
    var opts = refOptionsList(d);
    body.innerHTML =
      '<section class="card">' +
        '<div class="repo-toolbar">' +
          '<div class="u-min220">' + G.field("Branch or tag", G.select("wb-ref", w.ref, opts)) + "</div>" +
          '<div class="grow"></div>' +
          '<div class="actions">' +
            '<a class="btn sm" id="wb-dl-zip" href="#">' + G.I.download + '<span>Download ZIP</span></a>' +
            '<a class="btn sm" id="wb-dl-tgz" href="#">' + G.I.download + '<span>.tar.gz</span></a>' +
            '<a class="btn sm" href="/api/repos/bundle?platform=' + encodeURIComponent(w.platform) + "&repo=" + encodeURIComponent(w.repo) + '">' +
              G.I.download + '<span>Full .bundle</span></a>' +
          "</div>" +
        "</div>" +
        '<div class="toolbar-sep">' +
          '<div class="tree-path mb" id="wb-path"></div>' +
          '<div id="wb-tree" class="table-wrap">' + G.loading("Loading files…") + "</div>" +
          '<div id="wb-blob" class="mt hide"></div>' +
        "</div>" +
      "</section>";

    var refSel = body.querySelector("#wb-ref");
    function updateLinks() {
      var ref = refSel.value || "HEAD";
      w.ref = ref;
      var q = "platform=" + encodeURIComponent(w.platform) + "&repo=" + encodeURIComponent(w.repo) + "&ref=" + encodeURIComponent(ref);
      body.querySelector("#wb-dl-zip").href = "/api/repos/archive?" + q + "&format=zip";
      body.querySelector("#wb-dl-tgz").href = "/api/repos/archive?" + q + "&format=tar.gz";
    }
    refSel.addEventListener("change", function () {
      w.path = "";
      updateLinks();
      loadTree();
    });
    updateLinks();

    function drawCrumb() {
      var host = body.querySelector("#wb-path");
      var parts = (w.path || "").split("/").filter(Boolean);
      var html = '<button type="button" class="linkbtn" data-dir="">' + G.esc(w.repo) + "</button>";
      var acc = "";
      parts.forEach(function (p) {
        acc = acc ? (acc + "/" + p) : p;
        html += '<span>/</span><button type="button" class="linkbtn" data-dir="' + G.esc(acc) + '">' + G.esc(p) + "</button>";
      });
      host.innerHTML = html;
      host.querySelectorAll("[data-dir]").forEach(function (b) {
        b.addEventListener("click", function () {
          w.path = b.getAttribute("data-dir");
          loadTree();
        });
      });
    }

    function loadTree() {
      drawCrumb();
      var treeHost = body.querySelector("#wb-tree");
      var blobHost = body.querySelector("#wb-blob");
      blobHost.classList.add("hide");
      treeHost.innerHTML = G.loading("Loading files…");
      G.api("GET", "/api/repos/tree?platform=" + encodeURIComponent(w.platform) +
        "&repo=" + encodeURIComponent(w.repo) + "&ref=" + encodeURIComponent(w.ref) +
        "&path=" + encodeURIComponent(w.path || ""))
        .then(function (res) {
          var entries = res.entries || [];
          if (!entries.length) {
            treeHost.innerHTML = G.emptyState("Empty directory", "No files at this ref.", "folder");
            return;
          }
          var upRow = "";
          if (w.path) {
            var parent = w.path.indexOf("/") >= 0 ? w.path.slice(0, w.path.lastIndexOf("/")) : "";
            upRow = '<div class="tree-row"><button type="button" class="linkbtn tree-name is-dir" data-open-dir="' + G.esc(parent) + '">' +
              G.I.folder + "<span>..</span></button><span></span></div>";
          }
          treeHost.innerHTML = upRow + entries.map(function (e) {
            var isDir = e.type === "tree";
            var sz = e.size !== null ? G.bytes(e.size) : (isDir ? "folder" : "");
            var btn = isDir
              ? '<button type="button" class="linkbtn tree-name is-dir" data-open-dir="' + G.esc(e.path) + '">' + G.I.folder + "<span>" + G.esc(e.name) + "</span></button>"
              : '<button type="button" class="linkbtn tree-name" data-open-file="' + G.esc(e.path) + '">' + G.I.file + "<span>" + G.esc(e.name) + "</span></button>";
            return '<div class="tree-row">' + btn + '<span class="mono muted u-fs12">' + G.esc(sz) + "</span></div>";
          }).join("");

          treeHost.querySelectorAll("[data-open-dir]").forEach(function (b) {
            b.addEventListener("click", function () { w.path = b.getAttribute("data-open-dir"); loadTree(); });
          });
          treeHost.querySelectorAll("[data-open-file]").forEach(function (b) {
            b.addEventListener("click", function () { openFile(b.getAttribute("data-open-file")); });
          });
        })
        .catch(function (e) { treeHost.innerHTML = G.errorBox(e); });
    }

    function openFile(fpath) {
      var blobHost = body.querySelector("#wb-blob");
      blobHost.classList.remove("hide");
      blobHost.innerHTML = G.loading("Reading " + fpath + "…");
      G.api("GET", "/api/repos/blob?platform=" + encodeURIComponent(w.platform) +
        "&repo=" + encodeURIComponent(w.repo) + "&ref=" + encodeURIComponent(w.ref) +
        "&path=" + encodeURIComponent(fpath))
        .then(function (res) {
          blobHost.innerHTML =
            '<div class="card-head"><div class="card-head-title"><strong class="mono">' + G.esc(res.path) + "</strong>" +
            '<span class="muted u-fs12">' + G.esc(G.bytes(res.size)) + (res.truncated ? " (preview truncated)" : "") + "</span></div>" +
            '<button class="btn sm ghost" id="wb-blob-close" type="button">Close</button></div>' +
            (res.binary
              ? '<div class="muted u-fs13">Binary file — download ZIP or .tar.gz above to inspect locally.</div>'
              : '<pre class="code-view">' + G.esc(res.content) + "</pre>");
          blobHost.querySelector("#wb-blob-close").addEventListener("click", function () {
            blobHost.classList.add("hide");
          });
        }).catch(function (e) { blobHost.innerHTML = G.errorBox(e); });
    }

    loadTree();
  }

  function wbActionToast(res, okMsg) {
    var results = (res && res.results) || [];
    var bad = results.filter(function (x) { return !x.ok; });
    if (bad.length) {
      var detail = bad.map(function (x) { return x.platform + ": " + (x.message || "failed"); }).join("; ");
      G.toast(detail, bad.length === results.length && !res.ok ? "bad" : "warn");
      return false;
    }
    G.toast(okMsg, "ok");
    return true;
  }

  function renderWbRefs(body, w) {
    var d = w.info;
    if (!d.mirrored) {
      body.innerHTML = '<section class="card">' +
        G.emptyState("Not mirrored locally yet", "Sync this repository first to manage branches and tags.", "branch") + "</section>";
      return;
    }
    var opts = refOptionsList(d);
    var branchRows = d.branches.length ? d.branches.map(function (b) {
      return '<div class="list-row">' +
        '<div class="u-col4 grow">' +
          '<div class="u-row8">' +
            '<span class="mono"><strong>' + G.esc(b.name) + "</strong></span>" +
            (b.is_head ? '<span class="badge ok">default</span>' : "") +
            '<span class="sha-pill">' + G.esc(b.short) + "</span>" +
          "</div>" +
          '<div class="muted u-fs12">' + G.esc(b.subject || "") + (b.date ? " · " + G.esc(G.agoIso(b.date)) : "") + "</div>" +
        "</div>" +
        '<div class="actions-nowrap">' +
          (!b.is_head ? '<button class="btn sm" data-br-act="set_default" data-br="' + G.esc(b.name) + '" type="button">Set default</button>' : "") +
          '<button class="btn sm" data-br-act="push" data-br="' + G.esc(b.name) + '" type="button">Push</button>' +
          (!b.is_head ? '<button class="btn sm danger" data-br-act="delete" data-br="' + G.esc(b.name) + '" type="button">Delete</button>' : "") +
        "</div>" +
      "</div>";
    }).join("") : '<div class="muted u-fs13">No branches yet.</div>';

    var tagRows = d.tags.length ? d.tags.map(function (t) {
      return '<div class="list-row">' +
        '<div class="u-col4 grow">' +
          '<div class="u-row8">' +
            '<span class="mono"><strong>' + G.esc(t.name) + "</strong></span>" +
            (t.annotated ? '<span class="badge muted">annotated</span>' : "") +
            '<span class="sha-pill">' + G.esc(t.short) + "</span>" +
          "</div>" +
          '<div class="muted u-fs12">' + G.esc(t.subject || "") + (t.date ? " · " + G.esc(G.agoIso(t.date)) : "") + "</div>" +
        "</div>" +
        '<div class="actions-nowrap">' +
          '<button class="btn sm" data-tg-act="push" data-tg="' + G.esc(t.name) + '" type="button">Push</button>' +
          '<button class="btn sm danger" data-tg-act="delete" data-tg="' + G.esc(t.name) + '" type="button">Delete</button>' +
        "</div>" +
      "</div>";
    }).join("") : '<div class="muted u-fs13">No tags yet. Create a version tag (like v1.0.0) below.</div>';

    body.innerHTML =
      '<div class="split-2">' +
        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Branches (' + d.branches.length + ')</h2></div>' +
          '<div class="list-rows mb">' + branchRows + "</div>" +
          '<div class="toolbar-sep">' +
            '<div class="form-grid">' +
              G.field("New branch name", '<input type="text" id="wb-new-br" placeholder="e.g. feature/ui" spellcheck="false">') +
              G.field("Create from", G.select("wb-br-from", w.ref, opts)) +
            "</div>" +
            '<div class="row">' +
              '<label class="check"><input type="checkbox" id="wb-br-push" checked> Push to platform</label>' +
              '<button class="btn sm primary" id="wb-br-create" type="button">Create branch</button>' +
            "</div>" +
          "</div>" +
        "</section>" +
        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Tags &amp; Releases (' + d.tags.length + ')</h2></div>' +
          '<div class="list-rows mb">' + tagRows + "</div>" +
          '<div class="toolbar-sep">' +
            '<div class="form-grid">' +
              G.field("New tag name", '<input type="text" id="wb-new-tg" placeholder="e.g. v1.0.0" spellcheck="false">') +
              G.field("Create on branch/ref", G.select("wb-tg-from", w.ref, opts)) +
            "</div>" +
            G.field("Release note (optional)", '<input type="text" id="wb-tg-msg" placeholder="Leave blank for lightweight tag">') +
            '<div class="row">' +
              '<label class="check"><input type="checkbox" id="wb-tg-push" checked> Push tag to platform</label>' +
              '<button class="btn sm primary" id="wb-tg-create" type="button">Create tag</button>' +
            "</div>" +
          "</div>" +
        "</section>" +
      "</div>";

    body.querySelector("#wb-br-create").addEventListener("click", function () {
      var br = (body.querySelector("#wb-new-br").value || "").trim();
      var from = body.querySelector("#wb-br-from").value;
      var push = body.querySelector("#wb-br-push").checked;
      if (!br) { G.toast("Enter a branch name", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/branch", {
          platform: w.platform, repo: w.repo, action: "create", branch: br, from: from, push: push
        }).then(function (res) {
          wbActionToast(res, "Branch '" + br + "' created");
          refreshWorkbench();
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    body.querySelector("#wb-tg-create").addEventListener("click", function () {
      var tg = (body.querySelector("#wb-new-tg").value || "").trim();
      var target = body.querySelector("#wb-tg-from").value;
      var msg = (body.querySelector("#wb-tg-msg").value || "").trim();
      var push = body.querySelector("#wb-tg-push").checked;
      if (!tg) { G.toast("Enter a tag name", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/tag", {
          platform: w.platform, repo: w.repo, action: "create", tag: tg, target: target, message: msg, push: push
        }).then(function (res) {
          wbActionToast(res, "Tag '" + tg + "' created");
          refreshWorkbench();
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    body.querySelectorAll("[data-br-act]").forEach(function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-br-act");
        var br = b.getAttribute("data-br");
        var run = function () {
          return G.api("POST", "/api/repos/branch", {
            platform: w.platform, repo: w.repo, action: act, branch: br, push: true
          }).then(function (res) {
            wbActionToast(res, "Branch " + br + ": " + act);
            refreshWorkbench();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        };
        if (act === "delete") {
          G.modalConfirm({
            title: "Delete branch '" + br + "'?",
            message: "Deletes branch '" + br + "' from the local hub and pushes the deletion to " + w.platform + ".",
            confirmText: "Delete branch",
            danger: true
          }).then(function (ok) { if (ok) G.busy(b, run); });
        } else {
          G.busy(b, run);
        }
      });
    });

    body.querySelectorAll("[data-tg-act]").forEach(function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-tg-act");
        var tg = b.getAttribute("data-tg");
        var run = function () {
          return G.api("POST", "/api/repos/tag", {
            platform: w.platform, repo: w.repo, action: act, tag: tg, push: true
          }).then(function (res) {
            wbActionToast(res, "Tag " + tg + ": " + act);
            refreshWorkbench();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        };
        if (act === "delete") {
          G.modalConfirm({
            title: "Delete tag '" + tg + "'?",
            message: "Deletes tag '" + tg + "' from the local hub and pushes the deletion to " + w.platform + ".",
            confirmText: "Delete tag",
            danger: true
          }).then(function (ok) { if (ok) G.busy(b, run); });
        } else {
          G.busy(b, run);
        }
      });
    });
  }

  function renderWbCommits(body, w) {
    var d = w.info;
    if (!d.mirrored) {
      body.innerHTML = '<section class="card">' +
        G.emptyState("Not mirrored locally yet", "Sync this repository first to inspect commit history and diffs.", "code") + "</section>";
      return;
    }
    var opts = refOptionsList(d);
    var headDef = (d.branches[1] && d.branches[1].name) || w.ref;
    body.innerHTML =
      '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">Compare branches or tags</h2></div>' +
        '<div class="repo-toolbar">' +
          '<div class="u-min200">' + G.field("Base (older)", G.select("wb-cmp-base", w.ref, opts)) + "</div>" +
          '<div class="u-min200">' + G.field("Compare (newer)", G.select("wb-cmp-head", headDef, opts)) + "</div>" +
          '<button class="btn sm primary" id="wb-cmp-go" type="button">Compare changes</button>' +
        "</div>" +
        '<div id="wb-diff-out"></div>' +
      "</section>" +
      '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">Recent commits on ' + G.esc(w.ref) + '</h2>' +
        '<span class="muted u-fs12">Click any commit to inspect its diff</span></div>' +
        '<div id="wb-commits-host">' + G.loading("Loading commits…") + "</div>" +
      "</section>";

    body.querySelector("#wb-cmp-go").addEventListener("click", function () {
      var base = body.querySelector("#wb-cmp-base").value;
      var head = body.querySelector("#wb-cmp-head").value;
      var out = body.querySelector("#wb-diff-out");
      out.innerHTML = G.loading("Computing diff…");
      G.api("GET", "/api/repos/diff?platform=" + encodeURIComponent(w.platform) +
        "&repo=" + encodeURIComponent(w.repo) + "&base=" + encodeURIComponent(base) +
        "&head=" + encodeURIComponent(head))
        .then(function (res) {
          out.innerHTML = '<div class="toolbar-sep">' +
            '<div class="u-row8 mb"><span class="badge ok">' + res.ahead + ' ahead</span>' +
            '<span class="badge muted">' + res.behind + " behind</span>" +
            '<span class="muted u-fs12">' + res.files.length + " file(s) changed</span></div>" +
            renderDiffHtml(res.diff) + "</div>";
        }).catch(function (e) { out.innerHTML = G.errorBox(e); });
    });

    G.api("GET", "/api/repos/commits?platform=" + encodeURIComponent(w.platform) +
      "&repo=" + encodeURIComponent(w.repo) + "&ref=" + encodeURIComponent(w.ref) + "&limit=30")
      .then(function (res) {
        var host = body.querySelector("#wb-commits-host");
        var list = res.commits || [];
        if (!list.length) {
          host.innerHTML = G.emptyState("No commits yet", "This branch has no commits.", "code");
          return;
        }
        host.innerHTML = '<div class="commit-list">' + list.map(function (c) {
          return '<button type="button" class="commit-row" data-sha="' + G.esc(c.sha) + '">' +
            '<div class="grow">' +
              '<div class="commit-subj">' + G.esc(c.subject) + "</div>" +
              '<div class="commit-meta">' + G.esc(c.author) + " · " + G.esc(G.agoIso(c.date)) + "</div>" +
            "</div>" +
            '<span class="sha-pill">' + G.esc(c.short) + "</span>" +
          "</button>";
        }).join("") + "</div>";

        host.querySelectorAll("[data-sha]").forEach(function (b) {
          b.addEventListener("click", function () {
            var sha = b.getAttribute("data-sha");
            var out = body.querySelector("#wb-diff-out");
            out.innerHTML = G.loading("Loading commit " + sha.slice(0, 8) + "…");
            G.api("GET", "/api/repos/commit?platform=" + encodeURIComponent(w.platform) +
              "&repo=" + encodeURIComponent(w.repo) + "&sha=" + encodeURIComponent(sha))
              .then(function (cd) {
                out.innerHTML = '<div class="toolbar-sep">' +
                  '<div class="card-head"><div class="card-head-title"><strong>' + G.esc(cd.subject) + "</strong>" +
                  '<span class="sha-pill">' + G.esc(cd.short) + "</span></div>" +
                  '<span class="muted u-fs12">' + G.esc(cd.author) + " · " + G.esc(G.formatDate(cd.date)) + "</span></div>" +
                  (cd.body ? '<p class="muted u-fs125 mb">' + G.esc(cd.body) + "</p>" : "") +
                  renderDiffHtml(cd.diff) + "</div>";
                out.scrollIntoView({ behavior: "smooth", block: "nearest" });
              }).catch(function (e) { out.innerHTML = G.errorBox(e); });
          });
        });
      }).catch(function (e) { body.querySelector("#wb-commits-host").innerHTML = G.errorBox(e); });
  }

  function renderWbSettings(body, w) {
    var d = w.info;
    var r = d.repo || {};
    var enabledPlats = state.platforms.filter(function (p) { return p.enabled && p.type !== "generic"; });
    var platChecks = enabledPlats.map(function (p) {
      return '<label class="check"><input type="checkbox" class="wb-meta-p" value="' + G.esc(p.name) + '"' +
        (p.name === w.platform ? " checked" : "") + "> " + G.esc(p.name) + "</label>";
    }).join("");
    var branchOpts = (d.branches || []).length
      ? d.branches.map(function (b) { return b.name; })
      : [d.default_branch || "main"];

    body.innerHTML =
      '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">Category &amp; Sync schedule</h2></div>' +
        '<div class="form-grid">' +
          G.field("Category (optional)", '<input type="text" id="wb-local-cat" list="rq-cat-list" value="' + G.esc(d.category || "") + '" placeholder="e.g. Work, Games, Homelab">', "Organizes repos in the browser and category-mode backup folders") +
          '<div class="field"><label>Scheduled sync</label><label class="check"><input type="checkbox" id="wb-local-pause"' + (d.paused ? ' checked' : '') + '> Pause automatic sync for this repository</label></div>' +
        "</div>" +
        '<div class="card-foot"><span></span><button class="btn sm primary" id="wb-local-meta-save" type="button">Save organization</button></div>' +
      "</section>" +
      '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">Repository metadata &amp; visibility</h2></div>' +
        '<div class="form-grid">' +
          G.field("Description", '<input type="text" id="wb-desc" value="' + G.esc(r.description || "") + '" placeholder="Describe this project">') +
          G.field("Visibility", G.select("wb-priv", r.private ? "1" : "0", [
            { v: "1", l: "Private — only you" },
            { v: "0", l: "Public — anyone can view" }
          ])) +
          G.field("Default branch", G.select("wb-defbr", d.default_branch || branchOpts[0], branchOpts)) +
          '<div class="field"><label>Apply changes to</label><div class="check-group">' + platChecks + "</div></div>" +
        "</div>" +
        '<div class="card-foot">' +
          '<label class="check"><input type="checkbox" id="wb-arch"' + (r.archived ? " checked" : "") + "> Archive repository (read-only)</label>" +
          '<button class="btn sm primary" id="wb-meta-save" type="button">Save settings</button>' +
        "</div>" +
      "</section>" +
      '<section class="card danger-zone">' +
        '<div class="card-head"><h2 class="card-title">Danger zone — Delete repository</h2></div>' +
        '<p class="muted u-fs125">Permanently deletes <strong>' + G.esc(w.repo) + '</strong> from the platform(s) checked below. Asks for typed confirmation before deleting anything.</p>' +
        '<div class="field mb"><label>Delete from platforms</label><div class="check-group">' +
          enabledPlats.map(function (p) {
            return '<label class="check"><input type="checkbox" class="wb-del-p" value="' + G.esc(p.name) + '"' +
              (p.name === w.platform ? " checked" : "") + "> " + G.esc(p.name) + "</label>";
          }).join("") +
        '</div></div>' +
        '<div class="card-foot">' +
          '<label class="check"><input type="checkbox" id="wb-del-hub"> Also remove local hub mirror cache</label>' +
          '<button class="btn sm danger" id="wb-del-btn" type="button">Delete repository…</button>' +
        "</div>" +
      "</section>";

    body.querySelector("#wb-local-meta-save").addEventListener("click", function () {
      G.busy(this, function () {
        return G.api("POST", "/api/repos/repo-meta", {
          repo: w.repo,
          category: body.querySelector("#wb-local-cat").value.trim(),
          paused: body.querySelector("#wb-local-pause").checked
        }).then(function () {
          G.toast("Saved organization settings", "ok");
          refreshWorkbench();
          loadRepos(false);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    body.querySelector("#wb-meta-save").addEventListener("click", function () {
      var targets = Array.prototype.slice.call(body.querySelectorAll(".wb-meta-p:checked")).map(function (c) { return c.value; });
      if (!targets.length) { G.toast("Select at least one platform", "warn"); return; }
      G.busy(this, function () {
        return G.api("POST", "/api/repos/meta", {
          platform: w.platform,
          repo: w.repo,
          targets: targets,
          description: body.querySelector("#wb-desc").value,
          private: body.querySelector("#wb-priv").value === "1",
          archived: body.querySelector("#wb-arch").checked,
          default_branch: body.querySelector("#wb-defbr").value
        }).then(function (res) {
          var bad = (res.results || []).filter(function (x) { return !x.ok; });
          if (bad.length) G.toast(bad.map(function (x) { return x.platform + ": " + x.message; }).join("; "), "warn");
          else G.toast("Repository settings updated", "ok");
          refreshWorkbench();
          loadRepos(true);
        }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    body.querySelector("#wb-del-btn").addEventListener("click", function () {
      var delBtn = this;
      var targets = Array.prototype.slice.call(body.querySelectorAll(".wb-del-p:checked")).map(function (c) { return c.value; });
      var delHub = body.querySelector("#wb-del-hub").checked;
      if (!targets.length && !delHub) { G.toast("Check a platform or local hub cache first", "warn"); return; }
      G.modalConfirm({
        title: "Delete '" + w.repo + "' permanently?",
        message: "Type “" + w.repo + "” to delete this repository on: " +
          targets.concat(delHub ? ["local-hub"] : []).join(", "),
        prompt: w.repo,
        confirmText: "Delete permanently",
        danger: true
      }).then(function (typed) {
        if (!typed) return;
        G.busy(delBtn, function () {
          return G.api("POST", "/api/repos/delete", {
            platform: w.platform, repo: w.repo, targets: targets, delete_hub: delHub
          }).then(function (res) {
            if (wbActionToast(res, "Repository deleted")) {
              closeWorkbench();
              loadRepos(true);
            } else {
              refreshWorkbench();
              loadRepos(true);
            }
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });
    });
  }

  function renderWbTools(body, w) {
    var d = w.info;
    var ws = d.working_status;
    var workingCard = ws ? (
      '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">Local working folder</h2>' +
        '<span class="badge ' + (ws.dirty ? "warn" : "ok") + '">' + (ws.dirty ? ws.changed_count + " modified" : "clean") + "</span></div>" +
        '<div class="muted u-fs12 mb mono">' + G.esc(ws.path) + " · branch " + G.esc(ws.branch) + "</div>" +
        (ws.changes && ws.changes.length
          ? '<pre class="code-view mb">' + G.esc(ws.changes.join("\n")) + "</pre>"
          : "") +
        G.field("Commit message (to save & push local changes)", '<input type="text" id="wb-wk-msg" placeholder="e.g. Update notes">') +
        '<div class="card-foot">' +
          '<div class="actions">' +
            '<button class="btn sm" id="wb-wk-pull" type="button">Pull latest (safe)</button>' +
            '<button class="btn sm warn" id="wb-wk-repair" type="button">Repair diverged (.bak)</button>' +
          "</div>" +
          '<button class="btn sm primary" id="wb-wk-push" type="button">Commit &amp; push</button>' +
        "</div>" +
      "</section>"
    ) : "";

    body.innerHTML =
      '<div class="grid">' +
        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Mirror health &amp; Git LFS</h2></div>' +
          '<p class="muted u-fs13">Verify every git object with fsck, shrink mirror disk usage, or sync Git LFS large files.</p>' +
          '<div class="card-foot">' +
            '<div class="actions">' +
              '<button class="btn sm" data-m="fsck" type="button">Check integrity (fsck)</button>' +
              '<button class="btn sm" data-m="gc" type="button">Optimize (gc)</button>' +
              '<button class="btn sm" data-m="lfs" type="button">Sync LFS</button>' +
              '<button class="btn sm danger" data-m="reclone" type="button">Reset cache</button>' +
            "</div>" +
          "</div>" +
        "</section>" +
        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Offline Git Bundle (.bundle)</h2></div>' +
          '<p class="muted u-fs13">Export or restore a complete offline backup including all branches, tags, and commit history.</p>' +
          '<div class="field"><label for="wb-bundle-file">Restore from .bundle file</label>' +
            '<input type="file" id="wb-bundle-file" accept=".bundle"></div>' +
          '<div class="card-foot">' +
            '<a class="btn sm" href="/api/repos/bundle?platform=' + encodeURIComponent(w.platform) + "&repo=" + encodeURIComponent(w.repo) + '">' +
              G.I.download + '<span>Export .bundle</span></a>' +
            '<button class="btn sm primary" id="wb-bundle-up" type="button">Import .bundle</button>' +
          "</div>" +
        "</section>" +
        workingCard +
      "</div>" +
      '<section class="card hide" id="wb-tool-out-card">' +
        '<div class="card-head"><h2 class="card-title">Tool output</h2></div>' +
        '<pre class="code-view" id="wb-tool-out"></pre>' +
      "</section>";

    function showResult(text) {
      var c = body.querySelector("#wb-tool-out-card");
      var o = body.querySelector("#wb-tool-out");
      c.classList.remove("hide");
      o.textContent = text;
    }

    body.querySelectorAll("[data-m]").forEach(function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-m");
        var run = function () {
          return G.busy(b, function () {
            return G.api("POST", "/api/repos/maint", {
              platform: w.platform, repo: w.repo, action: act
            }).then(function (res) {
              if (act === "fsck") {
                showResult(res.output);
                G.toast(res.ok ? "Integrity check passed" : "Integrity issues found", res.ok ? "ok" : "bad");
              } else if (act === "gc") {
                showResult("Before: " + res.before + "\nReclaimed: " + res.reclaimed);
                G.toast("Reclaimed " + res.reclaimed, "ok");
              } else if (act === "reclone") {
                G.toast(res.message, "ok");
                refreshWorkbench();
              } else {
                showResult(JSON.stringify(res.results || res, null, 2));
                G.toast("LFS sync completed", "ok");
              }
            }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
          });
        };
        if (act === "reclone") {
          G.modalConfirm({
            title: "Reset local mirror cache?",
            message: "Deletes the local hub mirror for '" + w.repo + "' and re-fetches it cleanly from " + w.platform + " on next sync.",
            confirmText: "Reset cache",
            danger: true
          }).then(function (ok) { if (ok) run(); });
        } else {
          run();
        }
      });
    });

    body.querySelector("#wb-bundle-up").addEventListener("click", function () {
      var fin = body.querySelector("#wb-bundle-file");
      var file = fin && fin.files && fin.files[0];
      if (!file) { G.toast("Choose a .bundle file first", "warn"); return; }
      G.busy(this, function () {
        return fetch("/api/repos/bundle?platform=" + encodeURIComponent(w.platform) +
          "&repo=" + encodeURIComponent(w.repo), {
          method: "POST",
          credentials: "same-origin",
          headers: { "X-Gitsync-Request": "1", "Content-Type": "application/octet-stream" },
          body: file
        }).then(function (r) {
          if (r.status === 401) { G.showLogin(); throw new Error("Session expired — please sign in again"); }
          return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || r.statusText); return d; });
        })
          .then(function (res) {
            G.toast("Imported " + res.refs + " ref(s) from bundle", "ok");
            refreshWorkbench();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
      });
    });

    if (ws) {
      body.querySelector("#wb-wk-pull").addEventListener("click", function () {
        G.busy(this, function () {
          return G.api("POST", "/api/repos/maint", {
            platform: w.platform, repo: w.repo, action: "working_pull"
          }).then(function (res) {
            showResult(res.output);
            G.toast("Pulled latest changes", "ok");
            refreshWorkbench();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });
      body.querySelector("#wb-wk-repair").addEventListener("click", function () {
        G.modalConfirm({
          title: "Repair local working checkout?",
          message: "Moves the current folder to a timestamped .bak backup and clones a clean copy from origin. Automatically restores the backup if the clone fails.",
          confirmText: "Backup & repair",
          danger: false
        }).then(function (ok) {
          if (!ok) return;
          G.busy(body.querySelector("#wb-wk-repair"), function () {
            return G.api("POST", "/api/repos/maint", {
              platform: w.platform, repo: w.repo, action: "repair", backup: true
            }).then(function (res) {
              showResult(res.output);
              G.toast("Checkout repaired safely", "ok");
              refreshWorkbench();
            }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
          });
        });
      });
      body.querySelector("#wb-wk-push").addEventListener("click", function () {
        var msg = (body.querySelector("#wb-wk-msg").value || "").trim();
        if (!msg) { G.toast("Enter a commit message first", "warn"); return; }
        G.busy(this, function () {
          return G.api("POST", "/api/repos/maint", {
            platform: w.platform, repo: w.repo, action: "working_commit_push", message: msg, push: true
          }).then(function (res) {
            showResult(res.output);
            G.toast("Committed & pushed", "ok");
            refreshWorkbench();
          }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      });
    }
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
    if (!names.length) { G.toast("Select repositories first", "warn"); return Promise.resolve(); }
    return G.api("POST", "/api/repos/selection-file", { platform: state.platform, repos: names })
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

  function runVerify(btn) {
    var rep = document.getElementById("r-verify-report");
    rep.classList.remove("hide");
    rep.innerHTML = G.loading("Verifying all branches and tags against mirror hub…");
    G.busy(btn, function () {
      return G.api("GET", "/api/verify/report" + (state.cmpRoute ? "?route=" + encodeURIComponent(state.cmpRoute) : ""))
        .then(function (d) {
          var rows = d.rows || [];
          if (!rows.length) {
            rep.innerHTML = G.emptyState("Nothing to verify", "No active repositories on this route.", "shield");
            return;
          }
          rep.innerHTML =
            '<div class="card-head"><h3 class="card-title">Ref verification report</h3>' +
            '<button class="btn sm ghost" id="r-verify-close" type="button">Hide</button></div>' +
            '<div class="table-wrap"><table><thead><tr><th>Route</th><th>Repo</th><th>Target</th><th>Status</th><th>Missing</th><th>Differing</th></tr></thead><tbody>' +
            rows.map(function (r) {
              var cls = r.state === "in-sync" ? "ok" : (r.state === "drift" || r.state === "unreachable" ? "bad" : "muted");
              return "<tr><td>" + G.esc(r.route) + '</td><td class="mono">' + G.esc(r.repo) + "</td>" +
                "<td>" + G.esc(r.target) + '</td><td><span class="badge ' + cls + '">' + G.esc(r.state) + "</span></td>" +
                '<td class="mono u-fs12">' + G.esc((r.missing || []).join(", ") || "—") + "</td>" +
                '<td class="mono u-fs12">' + G.esc((r.differ || []).join(", ") || "—") + "</td></tr>";
            }).join("") + "</tbody></table></div>";
          rep.querySelector("#r-verify-close").addEventListener("click", function () { rep.classList.add("hide"); });
        }).catch(function (e) { rep.innerHTML = G.errorBox(e); });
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

  function cell(repoName, tgtName, sha, src, err) {
    if (err) {
      return '<td><span class="cell-status warn" title="' + G.esc(err) + '">' +
        G.I.alert + "<span>unreachable</span></span></td>";
    }
    if (!sha) {
      return '<td><button type="button" class="cell-btn cell-status bad" data-res-repo="' + G.esc(repoName) +
        '" data-res-tgt="' + G.esc(tgtName) + '" data-res-sha="" title="Missing on this target — click to push">' +
        G.I.x + "<span>missing</span></button></td>";
    }
    var short = sha.slice(0, 8);
    if (sha === src) {
      return '<td><span class="cell-status ok mono" title="' + G.esc(sha) + '">' +
        G.I.check + "<span>" + short + "</span></span></td>";
    }
    var tip = src ? (sha + " (source has " + src.slice(0, 8) + ") — click to inspect & resolve") : sha;
    return '<td><button type="button" class="cell-btn cell-status warn mono" data-res-repo="' + G.esc(repoName) +
      '" data-res-tgt="' + G.esc(tgtName) + '" data-res-sha="' + G.esc(sha) +
      '" data-res-srcsha="' + G.esc(src || "") + '" title="' + G.esc(tip) + '">' +
      G.I.refresh + "<span>" + short + "</span></button></td>";
  }

  function openConflictModal(d, repoName, tgtName, tgtSha, srcSha) {
    var dlg = document.createElement("dialog");
    dlg.className = "gs-dialog wide";
    dlg.setAttribute("aria-labelledby", "gs-res-title");
    dlg.innerHTML =
      '<div class="modal-head">' +
        '<h2 class="modal-title" id="gs-res-title">Inspect &amp; resolve: ' + G.esc(repoName) + "</h2>" +
        '<button class="btn sm icon ghost" id="gs-res-x" type="button" aria-label="Close">' + G.I.x + "</button>" +
      "</div>" +
      '<div class="modal-body" id="gs-res-body">' +
        '<div class="u-row8 mb">' +
          '<span class="badge muted">' + G.esc(d.source) + ": " + G.esc((srcSha || "none").slice(0, 8)) + "</span>" +
          '<span class="badge warn">' + G.esc(tgtName) + ": " + G.esc((tgtSha || "missing").slice(0, 8)) + "</span>" +
        "</div>" +
        '<div id="gs-res-diff">' + (tgtSha && srcSha ? G.loading("Loading commit diff…") : '<div class="muted">Target is missing this repository or commit. Push from ' + G.esc(d.source) + " to align.</div>") + "</div>" +
      "</div>" +
      '<div class="modal-foot">' +
        '<button class="btn" id="gs-res-cancel" type="button">Cancel</button>' +
        (tgtSha ? '<button class="btn warn" id="gs-res-keep-tgt" type="button">Keep ' + G.esc(tgtName) + "</button>" : "") +
        '<button class="btn primary" id="gs-res-keep-src" type="button">Push ' + G.esc(d.source) + " → " + G.esc(tgtName) + "</button>" +
      "</div>";
    document.body.appendChild(dlg);
    dlg.querySelector("#gs-res-x").addEventListener("click", function () { dlg.close(); });
    dlg.querySelector("#gs-res-cancel").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("close", function () { dlg.remove(); });
    dlg.showModal();

    if (tgtSha && srcSha) {
      G.api("GET", "/api/repos/diff?platform=" + encodeURIComponent(d.source) +
        "&repo=" + encodeURIComponent(repoName) + "&base=" + encodeURIComponent(srcSha) +
        "&head=" + encodeURIComponent(tgtSha) + "&fetch_platform=" + encodeURIComponent(tgtName))
        .then(function (res) {
          var box = dlg.querySelector("#gs-res-diff");
          if (box) box.innerHTML = '<div class="muted u-fs12 mb">' + res.ahead + " commit(s) different · " + res.files.length + " file(s)</div>" + renderDiffHtml(res.diff);
        }).catch(function (e) {
          var box = dlg.querySelector("#gs-res-diff");
          if (box) box.innerHTML = '<div class="muted u-fs125">Could not compute live diff (' + G.esc(G.apiError(e)) + "). You can still pick which side wins below.</div>";
        });
    }

    function resolveWith(winner, targets) {
      return G.api("POST", "/api/repos/resolve-conflict", {
        route: d.route, repo: repoName, winner: winner, targets: targets || []
      }).then(function (res) {
        if (res.ok) {
          G.toast("Synced " + repoName + " from " + winner, "ok");
          dlg.close();
          runCompare(null, { silent: true });
        } else {
          G.toast((res.status === "partial" ? "Partial: " : "Failed: ") + (res.detail || res.status || "sync failed"),
                  res.status === "partial" ? "warn" : "bad");
          if (res.status === "partial") {
            dlg.close();
            runCompare(null, { silent: true });
          }
        }
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    dlg.querySelector("#gs-res-keep-src").addEventListener("click", function () {
      G.busy(this, function () { return resolveWith(d.source, [tgtName]); });
    });
    var keepTgt = dlg.querySelector("#gs-res-keep-tgt");
    if (keepTgt) {
      keepTgt.addEventListener("click", function () {
        G.busy(this, function () { return resolveWith(tgtName, null); });
      });
    }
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
          tgts.map(function (t) { return cell(r.name, t, r.targets[t], r.src, errs[t]); }).join("") +
          "</tr>";
      }).join("") + "</tbody></table></div>";
    var extra = Object.keys(d.extra || {}).map(function (t) {
      return '<div class="mt"><strong>' + G.esc(t) + "</strong> has " + d.extra[t].length +
        ' extra repository(s) not on ' + G.esc(d.source) + ':<div class="mono muted u-fs12 u-mt4">' +
        G.esc(d.extra[t].join(", ")) + "</div></div>";
    }).join("");
    body.innerHTML = head + table + extra + pruneBox(d);
    body.querySelectorAll("[data-res-repo]").forEach(function (b) {
      b.addEventListener("click", function () {
        openConflictModal(d, b.getAttribute("data-res-repo"), b.getAttribute("data-res-tgt"),
          b.getAttribute("data-res-sha"), b.getAttribute("data-res-srcsha"));
      });
    });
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
    var allowedKeys = Object.keys(extra).filter(function (t) { return allowed.indexOf(t) !== -1; });
    if (!allowedKeys.length) return "";
    var totalAllowed = allowedKeys.reduce(function (a, t) { return a + extra[t].length; }, 0);
    var groups = allowedKeys.map(function (t) {
      return '<div class="mt"><div class="row"><span><strong>' + G.esc(t) +
        "</strong> — " + extra[t].length + " extra</span>" +
        '<div class="actions"><button class="linkbtn u-fs12" data-pick="all" data-target="' + G.esc(t) + '">Select all</button>' +
        '<button class="linkbtn u-fs12" data-pick="none" data-target="' + G.esc(t) + '">None</button></div></div>' +
        '<div class="u-col6 u-mt4">' + extra[t].map(function (n) {
          return '<label class="check"><input type="checkbox" name="r-pick" data-target="' + G.esc(t) + '" value="' + G.esc(n) + '"> ' + G.esc(n) + "</label>";
        }).join("") + "</div></div>";
    }).join("");
    return '<div class="mt u-topline u-pt12">' + groups +
      '<div class="row mt"><span><strong id="r-pick-n">0</strong> of ' + totalAllowed + " selected · targets: " + G.esc(allowed.join(", ")) + "</span>" +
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
          var pctEl = document.getElementById("rl-pct");
          var fillEl = document.getElementById("rl-fill");
          if (pctEl) pctEl.textContent = p.done + "/" + p.total;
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
