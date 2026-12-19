/* Activity workspace — Run History with analytics & outcome chart + Live Log.
   Mounts both "history" and "log" so every link stays seamless. */
(function () {
  var G = window.Gitsync;

  function renderWorkspace(main, initialTab) {
    var curTab = initialTab || "history";

    main.innerHTML =
      G.bar("Activity", "", "", null, false, "act-subtabs", "act-actions") +
      '<div id="act-body" class="stack"></div>';

    function drawTabs() {
      G.subtabs(document.getElementById("act-subtabs"), [
        { id: "history", label: "Run History", icon: "history" },
        { id: "log", label: "Live Log", icon: "log" }
      ], curTab, function (id) {
        curTab = id;
        try { history.replaceState(null, "", id === "log" ? "log.html" : "history.html"); } catch (e) {}
        drawTabs();
        mountTab();
      });
    }

    function mountTab() {
      var body = document.getElementById("act-body");
      body.innerHTML = "";
      if (curTab === "log" && window.GitsyncLogTab) {
        window.GitsyncLogTab.render(body);
      } else {
        renderHistoryTab(body);
      }
    }

    drawTabs();
    mountTab();
  }

  function renderHistoryTab(host) {
    host.innerHTML = '<div id="h-stats"></div><section class="card"><div id="h-host">' + G.loading() + "</div></section>";
    var filterMode = "all";
    var filterRoute = "";

    G.api("GET", "/api/history?n=60").then(function (d) {
      var allRecs = (d.records || []).slice().reverse();
      var stats = d.stats || {};
      var statsHost = host.querySelector("#h-stats");
      var box = host.querySelector("#h-host");

      if (!allRecs.length) {
        statsHost.innerHTML = "";
        box.innerHTML = G.emptyState("No runs recorded yet",
          "Run a sync to record execution history and analytics.", "history",
          '<button class="btn primary" id="h-run" type="button">Run sync now</button>');
        box.querySelector("#h-run").addEventListener("click", function () {
          G.busy(this, function () { return G.startSync({}); });
        });
        return;
      }

      // Analytics strip computed from recorded runs
      var sr = stats.success_rate;
      var srTone = sr === null || sr === undefined ? "" : (sr >= 95 ? "ok" : sr >= 80 ? "warn" : "bad");
      var srTxt = sr === null || sr === undefined ? "—" : (sr + "%");
      var medTxt = (stats.median_sec !== null && stats.median_sec !== undefined) ? (stats.median_sec + "s") : "—";
      var p95Txt = (stats.p95_sec !== null && stats.p95_sec !== undefined) ? ("p95 " + stats.p95_sec + "s") : "no timing data";
      var streak = stats.clean_streak || 0;
      var flaky = stats.flaky_repos || [];

      statsHost.innerHTML =
        '<div class="stat-strip">' +
          '<div class="stat-card">' +
            '<div class="stat-k">Success rate</div>' +
            '<div class="stat-v ' + srTone + '">' + G.esc(srTxt) + '</div>' +
            '<div class="stat-d"><span>' + (stats.clean_runs || 0) + " clean of " + (stats.total_runs || 0) + " runs</span></div>" +
          '</div>' +
          '<div class="stat-card">' +
            '<div class="stat-k">Clean streak</div>' +
            '<div class="stat-v ' + (streak > 0 ? "ok" : "") + '">' + streak + '</div>' +
            '<div class="stat-d"><span>consecutive clean runs</span></div>' +
          '</div>' +
          '<div class="stat-card">' +
            '<div class="stat-k">Median duration</div>' +
            '<div class="stat-v">' + G.esc(medTxt) + '</div>' +
            '<div class="stat-d"><span>' + G.esc(p95Txt) + '</span></div>' +
          '</div>' +
          '<div class="stat-card">' +
            '<div class="stat-k">Issues &amp; pruned</div>' +
            '<div class="stat-v ' + ((stats.failed_runs || 0) + (stats.blocked_runs || 0) ? "bad" : "") + '">' +
              ((stats.failed_runs || 0) + (stats.partial_runs || 0) + (stats.blocked_runs || 0)) + '</div>' +
            '<div class="stat-d"><span>' + (stats.failed_runs || 0) + " failed · " + (stats.total_pruned || 0) + " pruned</span></div>" +
          '</div>' +
        '</div>' +
        (flaky.length
          ? '<div class="banner warn mt"><span class="banner-icon">' + G.I.alert + '</span><div class="banner-body">' +
              '<strong>Needs attention</strong> — recurring failures in recent runs: ' +
              flaky.map(function (f) {
                return '<span class="badge warn">' + G.esc(f.repo) + " (" + f.failures + "×)</span>";
              }).join(" ") +
            '</div></div>'
          : "");

      function renderBody() {
        var recs = allRecs.filter(function (r) {
          if (filterMode === "issues") {
            if (!r.blocked && !(r.failed > 0) && !(r.partial > 0)) return false;
          }
          if (filterRoute) {
            var pr = r.per_route || {};
            var hasRoute = Object.prototype.hasOwnProperty.call(pr, filterRoute) ||
              (r.failures || []).some(function (f) { return f.route === filterRoute; });
            if (!hasRoute) return false;
          }
          return true;
        });

        var pts = d.spark_points || [];
        var validSecs = pts.map(function (p) { return p.elapsed_sec; }).filter(function (v) { return typeof v === "number"; });
        var chartHtml = "";
        if (pts.length) {
          var metaTxt = validSecs.length
            ? ("min " + Math.min.apply(null, validSecs) + "s · max " + Math.max.apply(null, validSecs) + "s · latest " + validSecs[validSecs.length - 1] + "s")
            : (pts.length + " runs");
          chartHtml = '<div class="mb"><div class="spark-head">' +
            '<span class="card-title">Run duration &amp; outcomes (last ' + pts.length + ' runs)</span>' +
            '<span class="mono muted u-fs12">' + G.esc(metaTxt) + '</span>' +
            '</div>' + G.outcomeChart(pts) + '</div>';
        }

        var routesList = stats.routes || [];
        var filterBar =
          '<div class="row mb">' +
            '<div class="filter-pills" role="group" aria-label="Filter runs">' +
              '<button class="pill-btn' + (filterMode === "all" ? " on" : "") + '" type="button" data-hf="all" aria-pressed="' + (filterMode === "all") + '">All runs (' + allRecs.length + ')</button>' +
              '<button class="pill-btn' + (filterMode === "issues" ? " on" : "") + '" type="button" data-hf="issues" aria-pressed="' + (filterMode === "issues") + '">Issues only</button>' +
            '</div>' +
            (routesList.length > 1
              ? '<div class="inline-field"><label for="h-route">Route</label>' +
                  G.select("h-route", filterRoute, [{ v: "", l: "All routes" }].concat(routesList.map(function (rn) { return { v: rn, l: rn }; }))) +
                '</div>'
              : "") +
          '</div>';

        var rows = recs.map(function (r, i) {
          var bad = (r.failed || 0) + (r.partial || 0);
          var fails = (r.failures || []).map(function (f) {
            return '<div class="mono l-bad u-pl14">' +
              G.esc(f.route) + "/" + G.esc(f.repo) + ": " + G.esc(f.error) + "</div>";
          }).join("");
          var okCell;
          if (r.blocked) {
            okCell = '<td class="mono l-bad c-res" title="' + G.esc(r.error || "Blocked") + '">blocked</td>';
          } else if (!r.dry_run && r.skipped && !r.repos && !bad) {
            okCell = '<td class="mono muted c-res" title="Scheduled tick — no route was due">skipped</td>';
          } else if (r.dry_run) {
            var wc = (r.would_change === null || r.would_change === undefined) ? (r.ok || 0) : r.would_change;
            okCell = '<td class="mono c-res" title="Dry run — nothing was pushed">' + wc + " would change</td>";
          } else {
            okCell = '<td class="mono c-res ' + (r.failed ? "l-bad" : r.partial ? "l-warn" : "l-ok") + '">' + (r.ok || 0) + " ok</td>";
          }
          var durTxt = (typeof r.elapsed_sec === "number") ? (r.elapsed_sec + "s") : "—";
          var partCls = r.partial ? "l-warn" : "muted";
          var failCls = r.failed ? "l-bad" : "muted";
          return '<tr class="run-row">' +
            '<td class="mono nowrap c-time">' + G.esc(G.formatDate(r.finished_at)) + "</td>" +
            okCell +
            '<td class="mono c-part ' + partCls + '" data-lbl="Partial">' + (r.partial || 0) + "</td>" +
            '<td class="mono c-fail ' + failCls + '" data-lbl="Failed">' + (r.failed || 0) + "</td>" +
            '<td class="mono muted c-repos" data-lbl="Repos">' + (r.repos || 0) + "</td>" +
            '<td class="mono muted c-dur" data-lbl="Duration">' + G.esc(durTxt) + "</td>" +
            '<td class="c-act"><div class="actions-nowrap">' +
              (i === 0 && r.failed > 0 ? '<button class="btn sm warn btn-retry-one" type="button">Retry</button>' : "") +
              '<button class="btn sm ghost btn-run-report" data-idx="' + i + '" type="button">Report</button>' +
            "</div></td></tr>" +
            (fails ? '<tr class="run-fail-row"><td colspan="7" class="u-pt0">' + fails + "</td></tr>" : "");
        }).join("");

        box.innerHTML = chartHtml + filterBar +
          (recs.length
            ? '<div class="table-wrap" tabindex="0" role="region" aria-label="Recent sync history">' +
              '<table class="resp-cards"><thead><tr><th>Finished</th><th>Result</th><th>Partial</th><th>Failed</th><th>Repos</th><th>Duration</th><th class="th-actions">Details</th>' +
              "</tr></thead><tbody>" + rows + "</tbody></table></div>"
            : '<div class="muted u-py8">No runs match the selected filter.</div>');

        G.enhanceSelects(box);

        box.querySelectorAll("[data-hf]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            filterMode = btn.getAttribute("data-hf");
            renderBody();
          });
        });
        var rSel = box.querySelector("#h-route");
        if (rSel) {
          rSel.addEventListener("change", function () {
            filterRoute = rSel.value;
            renderBody();
          });
        }

        var retryBtn = box.querySelector(".btn-retry-one");
        if (retryBtn) {
          retryBtn.addEventListener("click", function () {
            G.busy(retryBtn, function () {
              return G.startSync({ retry_failed: true }).then(function () {
                G.toast("Retrying failed repositories…", "ok");
              });
            });
          });
        }

        box.querySelectorAll(".btn-run-report").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var idx = parseInt(btn.getAttribute("data-idx"), 10);
            var r = recs[idx];
            if (!r) return;
            var bad = (r.failed || 0) + (r.partial || 0);
            var status = r.blocked ? ("BLOCKED (" + r.blocked + ")")
              : (r.skipped && !r.repos && !bad && !r.dry_run) ? "SKIPPED (no route due)"
              : (r.dry_run ? "DRY RUN" : (bad ? (r.failed ? "FAILED" : "PARTIAL") : "SUCCESS"));
            var detail = "Status: " + status + "\n" +
              "Finished: " + G.formatDate(r.finished_at) + "\n" +
              (r.dry_run
                ? "Would change: " + ((r.would_change === null || r.would_change === undefined) ? (r.ok || 0) : r.would_change) + " of " + (r.repos || 0) + " repos\n"
                : "Results: " + (r.ok || 0) + " OK, " + (r.partial || 0) + " partial, " + (r.failed || 0) + " failed of " + (r.repos || 0) + " repos\n") +
              "Duration: " + (typeof r.elapsed_sec === "number" ? r.elapsed_sec + "s" : "—") + "\n";
            if (r.pruned) detail += "Pruned: " + r.pruned + " repo(s)\n";
            if (r.error) detail += "Note: " + r.error + "\n";
            var prKeys = Object.keys(r.per_route || {});
            if (prKeys.length) {
              detail += "\nPer route:\n";
              prKeys.forEach(function (rn) {
                var x = r.per_route[rn];
                detail += "  • " + rn + ": " + (x.ok || 0) + " ok, " + (x.partial || 0) + " partial, " + (x.failed || 0) + " failed\n";
              });
            }
            detail += "\n";
            if (r.failures && r.failures.length) {
              detail += "Failures (" + r.failures.length + "):\n";
              r.failures.forEach(function (f) {
                detail += "• " + f.route + " / " + f.repo + ": " + f.error + "\n";
              });
            } else if (r.dry_run) {
              detail += "No errors were recorded for this preview.";
            } else if (r.blocked) {
              detail += "Sync did not run because of a safety guard.";
            } else {
              detail += "All repositories synced cleanly with zero errors.";
            }
            G.modalConfirm({
              title: "Run execution report",
              message: detail,
              confirmText: "Close",
              cancelText: null,
              wide: true
            });
          });
        });
      }

      renderBody();
    }).catch(function (e) {
      host.querySelector("#h-host").innerHTML = G.errorBox(e);
    });
  }

  G.mount("history", function (main) { renderWorkspace(main, "history"); });
  G.mount("log", function (main) { renderWorkspace(main, "log"); });
})();
