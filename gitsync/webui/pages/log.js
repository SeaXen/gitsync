/* Live Log tab — tail size, substring & severity filter, auto-refresh, download. */
(function () {
  var G = window.Gitsync;

  function render(host) {
    var timer = null;
    var levelFilter = "all";

    host.innerHTML =
      '<section class="card">' +
        '<div class="repo-toolbar">' +
          '<div class="u-min140">' +
            G.field("Tail lines", G.select("l-tail", "400", [200, 400, 1000, 3000])) + "</div>" +
          '<div class="grow u-min180">' +
            G.field("Search log", '<input type="search" id="l-q" name="filter" autocomplete="off" placeholder="Filter substring">') + "</div>" +
          '<div class="u-min140">' +
            G.field("Severity", G.select("l-level", "all", [
              { v: "all", l: "All lines" },
              { v: "bad", l: "Errors only" },
              { v: "warn", l: "Warnings & errors" }
            ])) + "</div>" +
          '<label class="check"><input type="checkbox" id="l-auto" name="auto_refresh"> Auto-refresh (3s)</label>' +
          '<button class="btn sm" id="l-refresh" type="button">' + G.I.refresh + '<span>Refresh</span></button>' +
          '<a class="btn sm" href="/api/log/download">' + G.I.download + '<span>Download log</span></a>' +
        "</div>" +
        '<div class="toolbar-sep">' +
          '<div class="muted mb u-fs125" id="l-meta" role="status" aria-live="polite"></div>' +
          '<div class="viewer" id="l-lines" role="region" tabindex="0" aria-label="Log output">' +
            G.loading() + "</div>" +
        "</div>" +
      "</section>";

    host.querySelector("#l-refresh").addEventListener("click", load);
    host.querySelector("#l-tail").addEventListener("change", load);
    host.querySelector("#l-level").addEventListener("change", function (e) {
      levelFilter = e.target.value;
      load();
    });
    var qEl = host.querySelector("#l-q");
    var deb;
    qEl.addEventListener("input", function () {
      clearTimeout(deb); deb = setTimeout(load, 260);
    });
    host.querySelector("#l-auto").addEventListener("change", function (e) {
      clearInterval(timer);
      if (e.target.checked) timer = setInterval(load, 3000);
    });

    function nearBottom(el) {
      return el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }

    function load() {
      var tailEl = host.querySelector("#l-tail");
      if (!tailEl || !tailEl.isConnected) { clearInterval(timer); return; }
      var tail = tailEl.value;
      var q = host.querySelector("#l-q").value.trim();
      var viewer = host.querySelector("#l-lines");
      var stick = nearBottom(viewer);
      G.api("GET", "/api/log?tail=" + tail + "&q=" + encodeURIComponent(q))
        .then(function (d) {
          var lines = d.lines || [];
          if (levelFilter === "bad") {
            lines = lines.filter(function (l) { return G.stateClass(l) === "l-bad"; });
          } else if (levelFilter === "warn") {
            lines = lines.filter(function (l) {
              var c = G.stateClass(l);
              return c === "l-bad" || c === "l-warn";
            });
          }
          host.querySelector("#l-meta").textContent =
            lines.length + " shown" + (q || levelFilter !== "all" ? " (filtered)" : "") + " of " + d.total + " total lines";
          if (!lines.length) {
            viewer.innerHTML = '<div class="muted">' +
              (q || levelFilter !== "all" ? "No matching log lines." : "No log lines recorded yet.") + "</div>";
            return;
          }
          viewer.innerHTML = lines.map(function (l) {
            return '<div class="' + G.stateClass(l) + '">' + G.esc(l) + "</div>";
          }).join("");
          if (stick) viewer.scrollTop = viewer.scrollHeight;
        }).catch(function (e) {
          viewer.innerHTML = G.errorBox(e);
        });
    }

    load();
  }

  window.GitsyncLogTab = { render: render };
})();
