/* Maintenance & Recovery tab — Diagnostics, Storage/GC, Hub Restore, Config Backup,
   and System actions using real platform/route dropdowns (no manual name typing). */
(function () {
  var G = window.Gitsync;

  function render(host) {
    var plats = [];
    var routes = [];

    host.innerHTML =
      '<div class="tools-grid">' +
        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Health &amp; Login Checks</h2></div>' +
          '<div class="tools-body">' +
            '<p class="muted u-fs13">Verify config, platform logins, token expiry, disk space, and timer setup.</p>' +
          '</div>' +
          '<div class="card-foot">' +
            '<div class="actions">' +
              '<button class="btn sm" data-run="doctor" type="button">Run health check</button>' +
              '<button class="btn sm" data-run="doctorfix" type="button">Auto-fix issues</button>' +
              '<button class="btn sm" data-run="tokens" type="button">Check tokens</button>' +
              '<button class="btn sm ghost" id="copy-diag-btn" type="button">' + G.I.copy + '<span>Copy diagnostic</span></button>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Compare &amp; Repair Route</h2>' +
            '<a class="u-fs12" href="repos.html#compare">Open Compare matrix →</a></div>' +
          '<div class="tools-body"><div class="tools-fields">' +
            G.field("Route to check", '<select id="m-route" name="route"></select>') +
            '<label class="check"><input type="checkbox" id="m-fix-dry" checked> Preview changes first (Dry run)</label>' +
          '</div></div>' +
          '<div class="card-foot">' +
            '<div class="actions">' +
              '<button class="btn sm" data-run="compare" type="button">Check sync status</button>' +
              '<button class="btn sm" data-run="verify" type="button">Verify integrity</button>' +
              '<button class="btn sm warn" data-run="fix" type="button">Repair out-of-sync</button>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Local Cache Storage</h2></div>' +
          '<div class="tools-body">' +
            '<div class="form-grid">' +
              G.field("Top N largest repos", '<input type="number" id="disk-top" value="10" min="0" inputmode="numeric">') +
              G.field("GC idle age (days)", '<input type="number" id="gc-older" value="0" min="0" inputmode="numeric">') +
            '</div>' +
            '<div class="u-row8">' +
              '<label class="check"><input type="checkbox" id="disk-orphans"> List orphaned mirrors</label>' +
              '<label class="check"><input type="checkbox" id="gc-agg"> Deep pack cleanup</label>' +
            '</div>' +
          '</div>' +
          '<div class="card-foot">' +
            '<div class="actions">' +
              '<button class="btn sm" data-run="disk" type="button">Check disk usage</button>' +
              '<button class="btn sm" data-run="gc" type="button">Clean cache (GC)</button>' +
              '<button class="btn sm danger" data-run="prune_orphans" type="button">Delete orphans</button>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Sync Specific Repos</h2>' +
            '<a class="u-fs12" href="repos.html">Pick in Repositories →</a></div>' +
          '<div class="tools-body"><div class="tools-fields">' +
            G.field("Repository names (comma-separated)", '<input type="text" id="mirror-repos" placeholder="e.g. gitsync,notes">') +
            '<div class="form-grid">' +
              G.field("Source host (optional)", '<select id="mirror-from"></select>') +
              G.field("Target host (optional)", '<select id="mirror-to"></select>') +
            '</div>' +
          '</div></div>' +
          '<div class="card-foot"><div class="actions"><button class="btn sm" data-run="mirror" type="button">Sync selected</button></div></div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">Disaster Restore from Cache</h2></div>' +
          '<div class="tools-body">' +
            '<p class="muted u-fs125">Push local cached mirrors back to a platform if your account or repos were lost. Previews first.</p>' +
            '<div class="tools-fields">' +
              G.field("Restore to platform", '<select id="restore-to"></select>') +
              G.field("Only specific repos (optional)", '<input type="text" id="restore-repos" placeholder="Blank = restore all cached repos">') +
              '<div class="u-row8">' +
                '<label class="check"><input type="checkbox" id="restore-dry"> Preview only</label>' +
                '<label class="check"><input type="checkbox" id="restore-prune"> Delete extras on target</label>' +
                '<label class="check"><input type="checkbox" id="restore-public"> Create as public</label>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="card-foot"><div class="actions"><button class="btn sm warn" data-run="restore" type="button">Preview &amp; restore</button></div></div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-head"><h2 class="card-title">App Updates &amp; Removal</h2></div>' +
          '<div class="tools-body">' +
            '<p class="muted u-fs13">Update gitsync to the newest version or remove the background scheduler and CLI link.</p>' +
          '</div>' +
          '<div class="card-foot">' +
            '<div class="actions">' +
              '<button class="btn sm" data-run="update" type="button">Update gitsync</button>' +
              '<button class="btn sm danger" data-run="uninstall" type="button">Uninstall…</button>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>' +

      '<section class="card hide mt" id="tool-out-card">' +
        '<div class="card-head"><h2 class="card-title" id="tool-out-title">Output</h2>' +
        '<span class="muted mono" id="tool-out-status"></span></div>' +
        '<div class="viewer" id="tool-out" role="region" tabindex="0" aria-label="Tool output"></div>' +
      '</section>' +

      '<section class="card mt">' +
        '<div class="card-head"><h2 class="card-title">Configuration Backup &amp; Restore</h2></div>' +
        '<p class="muted u-fs125">Exports omit credentials so backups stay safe. On import, existing credentials on this host are kept.</p>' +
        '<div class="field mt">' +
          '<label for="import-file">Load exported JSON file</label>' +
          '<input type="file" id="import-file" accept=".json,application/json">' +
        '</div>' +
        '<div class="field">' +
          '<label for="import-config">Or paste exported JSON</label>' +
          '<textarea id="import-config" rows="5" placeholder="Paste exported JSON here…"></textarea>' +
        '</div>' +
        '<div class="card-foot">' +
          '<div class="actions">' +
            '<button class="btn sm" id="import-config-btn" type="button">Import config</button>' +
            '<label class="check u-fs125"><input type="checkbox" id="import-replace"> Replace entire config</label>' +
          '</div>' +
          '<button class="btn sm" id="export-config" type="button">' + G.I.download + '<span>Export JSON</span></button>' +
        '</div>' +
        '<div class="u-hint mt" id="import-out"></div>' +
      '</section>';

    // Populate dropdowns from live config
    Promise.all([
      G.api("GET", "/api/platforms?probe=0").catch(function () { return { platforms: [] }; }),
      G.api("GET", "/api/routes").catch(function () { return { routes: [] }; })
    ]).then(function (res) {
      plats = (res[0].platforms || []).filter(function (p) { return p.enabled; });
      routes = res[1].routes || [];

      var rSel = host.querySelector("#m-route");
      if (rSel) {
        rSel.innerHTML = '<option value="">All routes</option>' + routes.map(function (r) {
          return '<option value="' + G.esc(r.name) + '">' + G.esc(r.name) + " (" + G.esc(r.source) + ")</option>";
        }).join("");
      }
      var pOpts = plats.map(function (p) {
        return '<option value="' + G.esc(p.name) + '">' + G.esc(p.name) + " (" + G.esc(p.type) + ")</option>";
      }).join("");
      var mf = host.querySelector("#mirror-from");
      var mt = host.querySelector("#mirror-to");
      var rt = host.querySelector("#restore-to");
      if (mf) mf.innerHTML = '<option value="">Route default</option>' + pOpts;
      if (mt) mt.innerHTML = '<option value="">All targets</option>' + pOpts;
      if (rt) rt.innerHTML = plats.length
        ? pOpts
        : '<option value="">No enabled platforms</option>';
    });

    host.querySelectorAll("button[data-run]").forEach(function (b) {
      b.addEventListener("click", function () { G.busy(b, function () { return run(b.dataset.run); }); });
    });
    var diagBtn = host.querySelector("#copy-diag-btn");
    if (diagBtn) {
      diagBtn.addEventListener("click", function () {
        G.busy(diagBtn, function () { return G.copyDiagnosticBundle(); });
      });
    }

    // Config export & import
    host.querySelector("#export-config").addEventListener("click", function () {
      var btn = this;
      G.busy(btn, function () {
        return fetch("/api/config/export", {
          credentials: "same-origin",
          headers: { "X-Gitsync-Request": "1" }
        }).then(function (r) {
          if (r.status === 401) { G.showLogin(); throw new Error("unauthorized"); }
          if (!r.ok) throw new Error("Export failed (" + r.status + ")");
          return r.blob();
        }).then(function (b) {
          var u = URL.createObjectURL(b), a = document.createElement("a");
          a.href = u; a.download = "gitsync-config.json";
          document.body.appendChild(a); a.click(); a.remove();
          URL.revokeObjectURL(u);
          G.toast("Config exported (credentials redacted)", "ok");
        }).catch(function (e) { G.toast(String(e.message || e), "bad"); });
      });
    });

    host.querySelector("#import-file").addEventListener("change", function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        host.querySelector("#import-config").value = String(reader.result || "");
      };
      reader.readAsText(file);
    });

    host.querySelector("#import-config-btn").addEventListener("click", function () {
      var btn = this;
      var out = host.querySelector("#import-out");
      var text = host.querySelector("#import-config").value;
      if (!text.trim()) { G.toast("Select a file or paste exported JSON first", "warn"); return; }
      var replacing = host.querySelector("#import-replace").checked;
      G.modalConfirm({
        title: replacing ? "Replace entire config?" : "Import config",
        message: replacing
          ? "Replaces the entire config with the pasted export. Stored credentials on this host are kept when matched."
          : "Merges the pasted config into this installation. Stored credentials are kept.",
        confirmText: replacing ? "Replace config" : "Import",
        danger: replacing
      }).then(function (ok) {
        if (!ok) return;
        out.textContent = "Importing…";
        G.busy(btn, function () {
          return G.api("POST", "/api/config/import", { config: text, replace: replacing })
            .then(function (r) {
              var s = r.summary || {};
              var bits = ["Imported " + (s.platforms || 0) + " platform(s), " + (s.routes || 0) + " route(s)"];
              if ((s.kept_secrets || []).length) bits.push((s.kept_secrets || []).length + " credential(s) kept");
              if ((s.needs_token || []).length) bits.push("needs token: " + (s.needs_token || []).join(", "));
              out.textContent = bits.join(" · ");
              G.toast("Config imported", "ok");
            }).catch(function (e) {
              out.textContent = "";
              G.toast(G.apiError(e), "bad");
            });
        });
      });
    });

    function val(id) { var el = host.querySelector("#" + id); return el ? el.value.trim() : ""; }
    function checked(id) { var el = host.querySelector("#" + id); return el ? el.checked : false; }

    function handleErr(e) {
      if (e && e.status === 409) G.toast(e.error || "Another job is running", "warn");
      else G.toast(G.apiError(e), "bad");
    }

    function run(kind) {
      var body = {}, label = kind;
      if (kind === "doctor") { body = {}; label = "doctor"; }
      else if (kind === "doctorfix") { body = { fix: true }; label = "doctor --fix"; }
      else if (kind === "tokens") { body = {}; label = "tokens"; }
      else if (kind === "compare") { body = { route: val("m-route") }; label = "compare"; }
      else if (kind === "verify") { body = { route: val("m-route") }; label = "verify"; }
      else if (kind === "fix") {
        body = { route: val("m-route") };
        if (checked("m-fix-dry")) { body.dry_run = true; label = "fix --dry-run"; }
      } else if (kind === "disk") {
        body = { top: val("disk-top"), orphans: checked("disk-orphans") }; label = "disk";
      } else if (kind === "prune_orphans") {
        return G.modalConfirm({
          title: "Delete orphaned hub mirrors?",
          message: "Deletes cached hub mirrors whose repositories no longer exist on any enabled route's source. Remote platforms are untouched.",
          confirmText: "Delete orphans",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return G.api("POST", "/api/jobs", { kind: "prune_orphans" })
            .then(function (r) { showOut("prune orphans", r.job_id); }).catch(handleErr);
        });
      } else if (kind === "gc") {
        return G.modalConfirm({
          title: "Reclaim mirror space",
          message: "gc rewrites hub mirrors to reclaim disk space. Safe (reachable commits are kept), but can take several minutes.",
          confirmText: "Run gc",
          danger: false
        }).then(function (ok) {
          if (!ok) return;
          return G.api("POST", "/api/jobs", {
            kind: "gc", older_than: val("gc-older"), aggressive: checked("gc-agg")
          }).then(function (r) { showOut("gc", r.job_id); }).catch(handleErr);
        });
      } else if (kind === "mirror") {
        if (!val("mirror-repos")) { G.toast("Enter at least one repository name", "warn"); return Promise.resolve(); }
        body = { repos: val("mirror-repos"), src: val("mirror-from"), to: val("mirror-to") };
        label = "mirror " + val("mirror-repos");
      } else if (kind === "restore") {
        var to = val("restore-to");
        if (!to) { G.toast("Select a target platform to restore to", "warn"); return Promise.resolve(); }
        var sendRestore = function (dry, done) {
          return G.api("POST", "/api/jobs", {
            kind: "restore", to: to, repos: val("restore-repos"),
            prune: checked("restore-prune"), public: checked("restore-public"), dry_run: dry
          }).then(function (r) {
            showOut("restore → " + to + (dry ? " (preview)" : ""), r.job_id, done);
            return r;
          }).catch(handleErr);
        };
        if (checked("restore-dry")) return sendRestore(true);
        return sendRestore(true, function (d) {
          if (d.exit !== 0) { G.toast("Preview failed — nothing restored", "bad"); return; }
          G.modalConfirm({
            title: "Restore from hub",
            message: "The preview above is what restore will push to " + to + ". Type restore to confirm.",
            prompt: "restore",
            confirmText: "Restore mirrors",
            danger: true
          }).then(function (ok) { if (ok) return sendRestore(false); });
        });
      } else if (kind === "update") {
        return G.modalConfirm({
          title: "Update gitsync",
          message: "Pulls the newest release and reinstalls. Restart the web service afterward to load the updated code.",
          confirmText: "Update",
          danger: false
        }).then(function (ok) {
          if (!ok) return;
          return G.api("POST", "/api/jobs", { kind: "update" })
            .then(function (r) { showOut("update", r.job_id); }).catch(handleErr);
        });
      } else if (kind === "uninstall") {
        return G.modalConfirm({
          title: "Uninstall gitsync",
          message: "Removes the scheduler and CLI command. Config and mirror hub are kept. Type uninstall to confirm.",
          prompt: "uninstall",
          confirmText: "Uninstall",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return G.api("POST", "/api/jobs", { kind: "uninstall" })
            .then(function (r) { showOut("uninstall", r.job_id); }).catch(handleErr);
        });
      }
      body.kind = kind;
      return G.api("POST", "/api/jobs", body)
        .then(function (r) { showOut(label, r.job_id); })
        .catch(handleErr);
    }

    function showOut(label, jobId, done) {
      var card = host.querySelector("#tool-out-card");
      card.classList.remove("hide");
      host.querySelector("#tool-out-title").textContent = label;
      var lines = host.querySelector("#tool-out");
      var status = host.querySelector("#tool-out-status");
      lines.innerHTML = '<div class="muted" id="tool-out-spin"><span class="spinner"></span>Running…</div>';
      status.textContent = "running…";
      function clearSpin() {
        var sp = host.querySelector("#tool-out-spin");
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
        onLost: function () { clearSpin(); status.textContent = "connection lost"; }
      });
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  window.GitsyncToolsTab = { render: render };
})();
