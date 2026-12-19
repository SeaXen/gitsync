/* Starred repos tab — read stars from one account, filter, and copy to others. */
(function () {
  var G = window.Gitsync;

  function render(host) {
    var state = { source: "", platforms: [], stars: [], q: "" };
    var reqSeq = 0;

    host.innerHTML =
      '<section class="card">' +
        '<div class="repo-toolbar">' +
          '<div class="u-min220">' +
            G.field("Read stars from", '<select id="s-src" name="star_source"></select>') + "</div>" +
          '<div class="grow u-min180">' +
            G.field("Filter stars", '<input type="search" id="s-q" name="star_filter" autocomplete="off" placeholder="Filter starred repositories">') + "</div>" +
          '<button class="btn sm" id="s-reload" type="button">' + G.I.refresh + '<span>Re-read</span></button>' +
        "</div>" +
        '<div id="s-list" class="toolbar-sep">' + G.loading("Reading starred repositories…") + "</div>" +
      "</section>" +
      '<section class="card hide mt" id="s-copycard">' +
        '<div class="card-head"><h2 class="card-title">Copy stars to</h2>' +
        '<div class="actions">' +
          '<label class="check"><input type="checkbox" id="s-dry" name="dry_run"> Dry run</label>' +
          '<button class="btn sm primary" id="s-copy" type="button">Copy stars</button>' +
        "</div></div>" +
        '<div id="s-targets"></div>' +
        '<div class="viewer mt hide" id="s-out" role="log" aria-live="polite" tabindex="0" aria-label="Star copy output"></div>' +
      "</section>";

    G.api("GET", "/api/platforms?probe=0").then(function (d) {
      state.platforms = (d.platforms || []).filter(function (p) { return p.enabled && p.type !== "local"; });
      var sel = host.querySelector("#s-src");
      sel.innerHTML = state.platforms.map(function (p) {
        return '<option value="' + G.esc(p.name) + '">' + G.esc(p.name) + " (" + G.esc(p.type) + ")</option>";
      }).join("");
      state.source = state.platforms.length ? state.platforms[0].name : "";
      renderTargets();
      loadStars(false);
      sel.addEventListener("change", function () {
        state.source = sel.value;
        state.stars = [];
        renderTargets();
        loadStars(false);
      });
    }).catch(function (e) {
      host.querySelector("#s-list").innerHTML = G.errorBox(e);
    });

    host.querySelector("#s-q").addEventListener("input", function (e) {
      state.q = e.target.value.toLowerCase();
      renderStars();
    });
    host.querySelector("#s-reload").addEventListener("click", function () { loadStars(true); });
    host.querySelector("#s-copy").addEventListener("click", function () { G.busy(this, copy); });

    function renderTargets() {
      var tHost = host.querySelector("#s-targets");
      var others = state.platforms.filter(function (p) { return p.name !== state.source; });
      if (!others.length) {
        tHost.innerHTML = '<div class="muted">No other enabled accounts configured.</div>';
        return;
      }
      tHost.innerHTML = '<div class="u-col6">' + others.map(function (p) {
        return '<label class="check"><input type="checkbox" class="s-t" name="star_targets" value="' +
          G.esc(p.name) + '"> ' + G.esc(p.name) + ' <span class="badge muted">' + G.esc(p.type) + "</span></label>";
      }).join("") + "</div>";
    }

    function loadStars(force) {
      var listEl = host.querySelector("#s-list");
      var copyCard = host.querySelector("#s-copycard");
      if (!state.source) {
        state.stars = [];
        listEl.innerHTML = G.emptyState("Pick a platform", "Choose an account above to read its starred repos.", "stars");
        copyCard.classList.add("hide");
        return;
      }
      listEl.innerHTML = G.loading("Reading stars…");
      var mySeq = ++reqSeq;
      G.api("GET", "/api/stars?platform=" + encodeURIComponent(state.source) + (force ? "&refresh=1" : ""))
        .then(function (d) {
          if (mySeq !== reqSeq) return;
          state.stars = d.stars || [];
          renderStars();
        }).catch(function (e) {
          if (mySeq !== reqSeq) return;
          listEl.innerHTML = G.errorBox(e);
          copyCard.classList.add("hide");
        });
    }

    function renderStars() {
      var listEl = host.querySelector("#s-list");
      var copyCard = host.querySelector("#s-copycard");
      copyCard.classList.toggle("hide", !state.stars.length);
      if (!state.stars.length) {
        listEl.innerHTML = G.emptyState("No starred repositories",
          "Or this platform does not expose stars.", "stars",
          '<a class="btn sm" href="repos.html">Browse repositories →</a>');
        return;
      }
      var shown = state.stars.filter(function (s) {
        return !state.q || s.name.toLowerCase().indexOf(state.q) >= 0;
      });
      listEl.innerHTML = '<p class="label">' + shown.length + " of " + state.stars.length + " starred</p>" +
        '<div class="u-scroll-list">' +
        (shown.length
          ? shown.map(function (s) { return '<div class="mono u-py2">' + G.esc(s.name) + "</div>"; }).join("")
          : '<div class="muted">No matching starred repositories.</div>') +
        "</div>";
    }

    function copy() {
      var targets = Array.prototype.slice.call(host.querySelectorAll(".s-t:checked")).map(function (c) {
        return c.value;
      });
      if (!targets.length) { G.toast("Pick at least one target account", "warn"); return Promise.resolve(); }
      var out = host.querySelector("#s-out");
      out.classList.remove("hide");
      out.textContent = "Copying stars…";
      var repos = state.q
        ? state.stars.filter(function (s) { return s.name.toLowerCase().indexOf(state.q) >= 0; }).map(function (s) { return s.name; })
        : null;
      return G.api("POST", "/api/stars/copy", {
        source: state.source, targets: targets,
        dry_run: host.querySelector("#s-dry").checked,
        repos: repos
      }).then(function (d) {
        var s = d.summary;
        out.innerHTML = (d.log || []).map(function (l) {
          return '<div class="' + G.stateClass(l) + '">' + G.esc(l) + "</div>";
        }).join("") +
        '<div class="l-head mt">' + s.starred + " starred, " + s.already +
        " already, " + s.missing + " missing on target, " + s.failed + " failed</div>";
        G.toast("Stars: " + s.starred + " new, " + s.missing + " not on target",
          s.failed ? "warn" : "ok");
      }).catch(function (e) { out.innerHTML = G.errorBox(e); });
    }
  }

  window.GitsyncStarsTab = { render: render };
})();
