/* Tools — doctor, compare, fix, tokens, disk, gc, restore, mirror.
   Each runs as a streamed job (same engine the CLI uses). */
(function () {
  var G = window.Gitsync;

  function toolCard(id, title, desc, fieldsHtml, runLabel, btnClass) {
    return '<section class="card"><div class="bar"><div>' +
      '<span class="route-title">' + G.esc(title) + "</span>" +
      '<div class="muted sub">' + G.esc(desc) + "</div></div>" +
      '<div class="actions"><button class="btn' + (btnClass ? " " + btnClass : "") + '" data-run="' + id + '">' +
      G.esc(runLabel || "Run") + "</button></div></div>" +
      (fieldsHtml ? '<div class="tools-fields mt" data-fields="' + id + '">' + fieldsHtml + "</div>" : "") +
      "</section>";
  }
  function f(label, inner, hint) { return G.field(label, inner, hint); }

  function render(main) {
    main.innerHTML = G.bar("Tools", "Diagnostics and one-off actions — output streams live.") +
      '<div class="grid">' +
      toolCard("doctor", "Doctor", "Health check: config, platforms, tokens, routes, disk, scheduler.", "") +
      toolCard("doctorfix", "Doctor — auto-repair", "Also remove broken mirror shells so the next sync re-clones.", "", "Run --fix") +
      toolCard("compare", "Compare (drift)", "Check every repo's HEAD matches across a route. Read-only, can be slow.",
        f("Route (blank = all)", '<input type="text" id="compare-route" name="route" placeholder="all…">')) +
      toolCard("verify", "Verify backup", "Compare the hub against every target, branch by branch and tag by tag. Read-only — the one check that answers “is the backup really a backup?”, long before a restore is needed.",
        f("Route (blank = all)", '<input type="text" id="verify-route" name="route" placeholder="all…">')) +
      toolCard("fix", "Fix drift", "Detect divergence and re-sync the mismatched repos.",
        f("Route (blank = all)", '<input type="text" id="fix-route" name="route" placeholder="all…">') +
        '<div class="field"><label>Options</label>' +
        '<label class="check"><input type="checkbox" id="fix-dry" name="fix_dry_run"> dry run (report only)</label></div>') +
      toolCard("tokens", "Token health", "Check every credential for expiry / revocation.", "") +
      toolCard("disk", "Disk usage", "Hub size, per-platform size, free space, orphans.",
        f("Top N", '<input type="number" id="disk-top" name="top" value="10" min="0" inputmode="numeric">') +
        '<div class="field"><label>Options</label><label class="check"><input type="checkbox" id="disk-orphans" name="list_orphans"> list orphans</label></div>') +
      toolCard("gc", "Reclaim space", "reflog-expire + gc mirrors. Safe (reachable commits are kept). Takes the run lock.",
        f("Idle older than (days)", '<input type="number" id="gc-older" name="older_than_days" value="0" min="0" inputmode="numeric">') +
        '<div class="field"><label>Options</label><label class="check"><input type="checkbox" id="gc-agg" name="aggressive"> aggressive</label></div>') +
      toolCard("restore", "Restore from hub", "Push every hub mirror back out — for when the source host is gone.",
        f("To (required)", '<input type="text" id="restore-to" name="restore_to" placeholder="platform…">') +
        f("Only repos", '<input type="text" id="restore-repos" name="restore_repos" placeholder="comma, blank = all…">') +
        '<div class="field"><label>Options</label>' +
        '<label class="check"><input type="checkbox" id="restore-dry" name="restore_dry_run"> dry run</label>' +
        '<label class="check"><input type="checkbox" id="restore-prune" name="restore_prune"> prune (mode=full)</label>' +
        '<label class="check"><input type="checkbox" id="restore-public" name="restore_public"> create public</label></div>') +
      toolCard("mirror", "Mirror repos", "Sync one or more repos now.",
        f("Repos", '<input type="text" id="mirror-repos" name="mirror_repos" placeholder="comma-separated…">') +
        f("From", '<input type="text" id="mirror-from" name="mirror_from" placeholder="route source…">') +
        f("To", '<input type="text" id="mirror-to" name="mirror_to" placeholder="all targets…">')) +
      toolCard("update", "Update gitsync", "Pull the newest release and reinstall. The web UI keeps running the old code until it is restarted.", "") +
      toolCard("uninstall", "Uninstall", "Remove the scheduler and the command. Config and mirrors are kept.", "", "Uninstall…", "danger") +
      "</div>" +
      '<section class="card hide" id="tool-out-card">' +
        '<div class="bar"><span class="route-title" id="tool-out-title">Output</span>' +
        '<span class="muted mono" id="tool-out-status"></span></div>' +
        '<div class="viewer mt" id="tool-out" role="log" aria-live="polite" tabindex="0" aria-label="Tool output"></div>' +
      "</section>";

    main.querySelectorAll("button[data-run]").forEach(function (b) {
      b.addEventListener("click", function () { G.busy(b, function () { return run(b.dataset.run); }); });
    });
  }

  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ""; }
  function checked(id) { var el = document.getElementById(id); return el ? el.checked : false; }

  function run(kind) {
    var body = {}, label = kind;
    function handleErr(e) {
      if (e && e.status === 409) G.toast(e.error || "another job is running", "warn");
      else G.toast(G.apiError(e), "bad");
    }
    if (kind === "doctor") { body = {}; label = "doctor"; }
    else if (kind === "doctorfix") { body = { fix: true }; label = "doctor --fix"; }
    else if (kind === "compare") { body = { route: val("compare-route") }; label = "compare"; }
    else if (kind === "verify") { body = { route: val("verify-route") }; label = "verify"; }
    else if (kind === "fix") {
      body = { route: val("fix-route") };
      if (checked("fix-dry")) { body.dry_run = true; label = "fix --dry-run"; }
    }
    else if (kind === "tokens") { body = {}; label = "tokens"; }
    else if (kind === "disk") { body = { top: val("disk-top"), orphans: checked("disk-orphans") }; label = "disk"; }
    else if (kind === "gc") {
      return G.modalConfirm({
        title: "Reclaim mirror space",
        message: "gc rewrites mirrors to reclaim space. Safe (reachable commits are kept), but can take several minutes. Continue?",
        confirmText: "Run gc",
        danger: false
      }).then(function (ok) {
        if (!ok) return;
        body = { older_than: val("gc-older"), aggressive: checked("gc-agg"), kind: kind };
        return G.api("POST", "/api/jobs", body).then(function (r) {
          showOut("gc", r.job_id);
        }).catch(handleErr);
      });
    } else if (kind === "restore") {
      // Restore is the one tool that can overwrite every target at once, so
      // it now previews first: run the dry-run, stream it, and only then ask
      // for the typed confirmation. The preview is not optional — a checkbox
      // you forget to tick was the only thing standing between a click and a
      // push of ~every mirror.
      if (!val("restore-to")) return G.toast("restore needs a target platform", "warn");
      body = { to: val("restore-to"), repos: val("restore-repos"),
               prune: checked("restore-prune"),
               public: checked("restore-public") };
      var to = val("restore-to");
      var sendRestore = function (dry, done) {
        var b2 = { to: body.to, repos: body.repos, prune: body.prune,
                   public: body.public, dry_run: dry, kind: "restore" };
        var lbl = "restore → " + to + (dry ? " (preview)" : "");
        return G.api("POST", "/api/jobs", b2).then(function (r) {
          showOut(lbl, r.job_id, done);
          return r;
        }).catch(handleErr);
      };
      if (checked("restore-dry")) return sendRestore(true);
      return sendRestore(true, function (d) {
        if (d.exit !== 0) {
          G.toast("preview failed — nothing was restored", "bad");
          return;
        }
        G.modalConfirm({
          title: "Restore from hub",
          message: "The preview above is what restore will push to " + to +
            ". Type restore to confirm; nothing has been changed yet.",
          prompt: "restore",
          confirmText: "Restore mirrors",
          danger: true
        }).then(function (ok) {
          if (ok) return sendRestore(false);
        });
      });
    } else if (kind === "mirror") {
      if (!val("mirror-repos")) return G.toast("mirror needs repo names", "warn");
      body = { repos: val("mirror-repos"), src: val("mirror-from"), to: val("mirror-to") };
      label = "mirror " + val("mirror-repos");
    } else if (kind === "update") {
      return G.modalConfirm({
        title: "Update gitsync",
        message: "This pulls the newest release and reinstalls. The web UI you " +
          "are looking at keeps running the old code until it is restarted " +
          "(systemctl --user restart gitsync-web.service, or the TUI's Update).",
        confirmText: "Update",
        danger: false
      }).then(function (ok) {
        if (!ok) return;
        body = { kind: kind };
        return G.api("POST", "/api/jobs", body).then(function (r) {
          showOut("update", r.job_id);
        }).catch(handleErr);
      });
    } else if (kind === "uninstall") {
      // the scheduler and the command go away; config and mirrors do not.
      // Typed confirmation because the web UI is the thing being removed.
      return G.modalConfirm({
        title: "Uninstall gitsync",
        message: "This removes the scheduler and the gitsync command. Your " +
          "config and mirror hub are kept. This page will stop working. " +
          "Type uninstall to confirm.",
        prompt: "uninstall",
        confirmText: "Uninstall",
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        body = { kind: kind };
        return G.api("POST", "/api/jobs", body).then(function (r) {
          showOut("uninstall", r.job_id);
        }).catch(handleErr);
      });
    }
    body.kind = kind;
    return G.api("POST", "/api/jobs", body).then(function (r) {
      showOut(label, r.job_id);
    }).catch(handleErr);
  }

  function showOut(label, jobId, done) {
    document.getElementById("tool-out-card").classList.remove("hide");
    document.getElementById("tool-out-title").textContent = label;
    var lines = document.getElementById("tool-out");
    var status = document.getElementById("tool-out-status");
    lines.innerHTML = '<div class="muted" id="tool-out-spin"><span class="spinner"></span>running…</div>';
    status.textContent = "running…";
    function clearSpin() {
      var sp = document.getElementById("tool-out-spin");
      if (sp) sp.remove();
    }
    G.watchJob("/api/jobs/" + encodeURIComponent(jobId) + "/stream", {
      onLine: function (line, cls) {
        clearSpin();
        var div = document.createElement("div");
        div.className = cls; div.textContent = line;
        lines.appendChild(div); lines.scrollTop = lines.scrollHeight;
      },
      onDone: function (d) {
        clearSpin();
        status.textContent = "done · exit " + d.exit + " · " + d.elapsed + "s";
        G.toast(label + (d.exit === 0 ? " finished" : " finished (exit " + d.exit + ")"),
          d.exit === 0 ? "ok" : "bad");
        if (done) done(d);
      },
      onLost: function () {
        clearSpin();
        status.textContent = "connection lost";
      }
    });
    document.getElementById("tool-out-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  G.mount("tools", render);
})();
