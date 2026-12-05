/* Activity workspace — unifies Run History and Live Log.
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
    host.innerHTML = '<section class="card"><div id="h-host">' + G.loading() + "</div></section>";
    G.api("GET", "/api/history?n=60").then(function (d) {
      var recs = (d.records || []).slice().reverse();
      var box = host.querySelector("#h-host");
      if (!recs.length) {
        box.innerHTML = G.emptyState("No runs recorded yet",
          "Run a sync to record execution history.", "history",
          '<button class="btn primary" id="h-run" type="button">Run sync now</button>');
        box.querySelector("#h-run").addEventListener("click", function () {
          G.busy(this, function () { return G.startSync({}); });
        });
        return;
      }
      var sparkHtml = "";
      if (d.spark && d.spark.length) {
        var lo = Math.min.apply(null, d.spark), hi = Math.max.apply(null, d.spark);
        var last = d.spark[d.spark.length - 1];
        sparkHtml = '<div class="mb"><div class="spark-head">' +
          '<span class="card-title">Duration trend (last ' + d.spark.length + ' runs)</span>' +
          '<span class="mono muted u-fs12">min ' + lo + 's · max ' + hi + 's · latest ' + last + 's</span>' +
          '</div>' + G.svgSpark(d.spark) + '</div>';
      }
      var rows = recs.map(function (r, i) {
        var bad = (r.failed || 0) + (r.partial || 0);
        var fails = (r.failures || []).map(function (f) {
          return '<div class="mono l-bad u-pl14">' +
            G.esc(f.route) + "/" + G.esc(f.repo) + ": " + G.esc(f.error) + "</div>";
        }).join("");
        var okCell;
        if (!r.dry_run && r.skipped && !r.repos && !bad) {
          okCell = '<td class="mono muted" title="Scheduled tick — no route was due">skipped</td>';
        } else if (r.dry_run) {
          var wc = (r.would_change === null || r.would_change === undefined) ? (r.ok || 0) : r.would_change;
          okCell = '<td class="mono" title="Dry run — nothing was pushed">' + wc + " would change</td>";
        } else {
          okCell = '<td class="mono ' + (bad ? "l-bad" : "l-ok") + '">' + (r.ok || 0) + " ok</td>";
        }
        return '<tr><td class="mono">' + G.esc(G.formatDate(r.finished_at)) + "</td>" +
          okCell +
          '<td class="mono">' + (r.partial || 0) + "</td>" +
          '<td class="mono ' + (r.failed ? "l-bad" : "") + '">' + (r.failed || 0) + "</td>" +
          '<td class="mono muted">' + (r.repos || 0) + "</td>" +
          '<td class="mono muted">' + (r.elapsed_sec ?? "?") + "s</td>" +
          '<td><div class="actions-nowrap">' +
            (i === 0 && r.failed > 0 ? '<button class="btn sm warn btn-retry-one" type="button">Retry</button>' : "") +
            '<button class="btn sm ghost btn-run-report" data-idx="' + i + '" type="button">Report</button>' +
          "</div></td></tr>" +
          (fails ? '<tr><td colspan="7" class="u-pt0">' + fails + "</td></tr>" : "");
      }).join("");

      box.innerHTML = sparkHtml +
        '<div class="table-wrap" tabindex="0" role="region" aria-label="Recent sync history">' +
        '<table><thead><tr><th>Finished</th><th>Result</th><th>Partial</th><th>Failed</th><th>Repos</th><th>Duration</th><th></th>' +
        "</tr></thead><tbody>" + rows + "</tbody></table></div>";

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
          var status = (r.skipped && !r.repos && !bad && !r.dry_run)
            ? "SKIPPED (no route due)" : (r.dry_run ? "DRY RUN" :
              (bad ? (r.failed ? "FAILED" : "PARTIAL") : "SUCCESS"));
          var detail = "Status: " + status + "\n" +
            "Finished: " + G.formatDate(r.finished_at) + "\n" +
            (r.dry_run
              ? "Would change: " + ((r.would_change === null || r.would_change === undefined) ? (r.ok || 0) : r.would_change) + " of " + (r.repos || 0) + " repos\n"
              : "Results: " + (r.ok || 0) + " OK, " + (r.partial || 0) + " partial, " + (r.failed || 0) + " failed of " + (r.repos || 0) + " repos\n") +
            "Duration: " + (r.elapsed_sec ?? "?") + "s\n\n";
          if (r.failures && r.failures.length) {
            detail += "Failures (" + r.failures.length + "):\n";
            r.failures.forEach(function (f) {
              detail += "• " + f.route + " / " + f.repo + ": " + f.error + "\n";
            });
          } else if (r.dry_run) {
            detail += "No errors were recorded for this preview.";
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
    }).catch(function (e) {
      host.querySelector("#h-host").innerHTML = G.errorBox(e);
    });
  }

  G.mount("history", function (main) { renderWorkspace(main, "history"); });
  G.mount("log", function (main) { renderWorkspace(main, "log"); });
})();
