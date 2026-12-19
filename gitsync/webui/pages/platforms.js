/* Platforms tab — accounts, credentials, GitHub browser login, token scopes. */
(function () {
  var G = window.Gitsync;
  var TYPES = [
    { v: "github", l: "GitHub" },
    { v: "gitlab", l: "GitLab" },
    { v: "codeberg", l: "Codeberg (codeberg.org)" },
    { v: "forgejo", l: "Forgejo" },
    { v: "gitea", l: "Gitea" },
    { v: "bitbucket", l: "Bitbucket" },
    { v: "generic", l: "Generic Git server" },
    { v: "local", l: "Local folder" }
  ];
  var DEFAULT_URLS = {
    github: "https://github.com",
    gitlab: "https://gitlab.com",
    codeberg: "https://codeberg.org",
    forgejo: "https://codeberg.org",
    gitea: "https://gitea.example.com",
    bitbucket: "https://bitbucket.org"
  };

  function statusBadge(r) {
    if (!r.enabled) return '<span class="badge muted">disabled</span>';
    return r.ok ? '<span class="badge ok">connected</span>'
                : '<span class="badge bad">error</span>';
  }

  function render(host, opts) {
    opts = opts || {};
    var state = { list: [], editing: null, formType: "github", showForm: false };
    var _pollTimer = null;

    var barControls =
      '<button class="btn sm ghost" id="plat-refresh-btn" type="button">' + G.I.refresh + '<span>Refresh</span></button>' +
      '<button class="btn sm ghost" id="plat-scopes-btn" type="button">' + G.I.shield + '<span>Token scopes</span></button>' +
      '<button class="btn sm" id="gh-login-btn" type="button">Sign in with GitHub</button>' +
      '<button class="btn sm" id="add-btn" type="button">' + G.I.plus + '<span>Add platform</span></button>';

    if (opts.actionsHost) {
      opts.actionsHost.innerHTML = barControls;
      host.innerHTML =
        '<div id="form-host"></div>' +
        '<section class="card">' +
          '<div class="card-head">' +
            '<div class="card-head-title"><h2 class="card-title">Configured platforms</h2>' +
            '<span class="muted u-fs12" id="plats-sub">Loading…</span></div>' +
          '</div>' +
          '<div id="plats-table">' + G.loading() + '</div>' +
        '</section>';
    } else {
      host.innerHTML =
        '<div id="form-host"></div>' +
        '<section class="card">' +
          '<div class="card-head">' +
            '<div class="card-head-title"><h2 class="card-title">Configured platforms</h2>' +
            '<span class="muted u-fs12" id="plats-sub">Loading…</span></div>' +
            '<div class="actions">' + barControls + '</div>' +
          '</div>' +
          '<div id="plats-table">' + G.loading() + '</div>' +
        '</section>';
    }

    var actionRoot = opts.actionsHost || host;
    actionRoot.querySelector("#plat-refresh-btn").addEventListener("click", function () {
      G.busy(this, function () { return load(true); });
    });
    actionRoot.querySelector("#plat-scopes-btn").addEventListener("click", showScopesModal);
    actionRoot.querySelector("#add-btn").addEventListener("click", function () {
      state.showForm = true; state.editing = null; state.formType = "github";
      renderForm();
      var n = document.getElementById("f-name"); if (n) n.focus();
    });
    actionRoot.querySelector("#gh-login-btn").addEventListener("click", function () {
      startGitHubLogin("");
    });

    if (location.hash === "#github-login") {
      startGitHubLogin("");
    }

    function load(force) {
      return G.api("GET", "/api/platforms" + (force ? "?refresh=1" : "")).then(function (d) {
        state.list = d.platforms || [];
        var live = state.list.filter(function (r) { return r.enabled && r.ok; }).length;
        var sub = document.getElementById("plats-sub");
        if (sub) {
          sub.textContent = state.list.length + " platform" + (state.list.length === 1 ? "" : "s") +
            " · " + live + " connected" + (d.refreshing ? " · updating…" : "");
        }
        renderTable();
        clearTimeout(_pollTimer);
        if (d.refreshing) {
          _pollTimer = setTimeout(function () {
            var tblCheck = document.getElementById("plats-table");
            if (tblCheck && tblCheck.isConnected) load(false);
          }, 1800);
        }
        if (opts.onCount) opts.onCount(state.list.length);
      }).catch(function (e) {
        var tbl = document.getElementById("plats-table");
        if (tbl) tbl.innerHTML = G.errorBox(e);
      });
    }

    function renderTable() {
      var tbl = document.getElementById("plats-table");
      if (!tbl) return;
      if (!state.list.length) {
        tbl.innerHTML = G.emptyState("No platforms configured",
          "Add a GitHub, GitLab, Forgejo, Gitea, Bitbucket, or local folder platform.", "platforms",
          '<button class="btn primary sm" id="add-btn2" type="button">Add platform</button>');
        tbl.querySelector("#add-btn2").addEventListener("click", function () {
          actionRoot.querySelector("#add-btn").click();
        });
        return;
      }
      var rows = state.list.map(function (r, idx) {
        var extra = r.path || r.url || "";
        var rateHtml = r.rate_limit
          ? '<div class="muted u-fs12 u-mt2">Rate: ' + r.rate_limit.remaining + "/" + r.rate_limit.limit +
              (r.rate_limit.resets_in_mins !== undefined && r.rate_limit.resets_in_mins !== null
                ? " · resets " + r.rate_limit.resets_in_mins + "m" : "") + "</div>"
          : "";
        var errHtml = (!r.ok && r.enabled && r.info)
          ? '<div class="list-row-err">' + G.esc(G.cleanError(r.info)) +
            ' <button type="button" class="linkbtn u-fs12" data-inspect="' + idx + '">Details</button></div>'
          : "";
        return "<tr>" +
          '<td class="td-name"><strong>' + G.esc(r.name) + "</strong>" + errHtml + "</td>" +
          '<td><span class="mono muted nowrap">' + G.esc(r.type) + "</span></td>" +
          "<td>" + statusBadge(r) + "</td>" +
          "<td>" + G.tokenStateBadge(r.token_state) + rateHtml + "</td>" +
          '<td class="mono muted nowrap">' + (r.repo_count === null ? "—" : r.repo_count) + "</td>" +
          '<td class="mono muted td-url" title="' + G.esc(extra) + '">' + G.esc(extra) + "</td>" +
          '<td><div class="actions-nowrap">' +
            (r.type === "github" ? '<button class="btn sm ghost" type="button" data-act="gh-login" data-n="' + G.esc(r.name) + '">GitHub login</button>' : "") +
            '<button class="btn sm ghost" type="button" data-act="test" data-n="' + G.esc(r.name) + '" aria-label="Test ' + G.esc(r.name) + '">Test</button>' +
            '<button class="btn sm ghost" type="button" data-act="edit" data-n="' + G.esc(r.name) + '" aria-label="Edit ' + G.esc(r.name) + '">Edit</button>' +
            '<button class="btn sm ghost" type="button" data-act="toggle" data-n="' + G.esc(r.name) + '" aria-label="' + (r.enabled ? "Disable " : "Enable ") + G.esc(r.name) + '">' +
              (r.enabled ? "Disable" : "Enable") + "</button>" +
            '<button class="btn sm danger" type="button" data-act="del" data-n="' + G.esc(r.name) + '" aria-label="Delete ' + G.esc(r.name) + '">Delete</button>' +
          "</div></td></tr>";
      }).join("");
      tbl.innerHTML =
        '<div class="table-wrap" tabindex="0" role="region" aria-label="Configured platforms">' +
        '<table><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Auth</th><th>Repos</th><th>URL / path</th><th class="th-actions">Actions</th>' +
        "</tr></thead><tbody>" + rows + "</tbody></table></div>";
      tbl.querySelectorAll("button[data-act]").forEach(function (b) {
        b.addEventListener("click", function () { act(b.dataset.act, b.dataset.n, b); });
      });
      tbl.querySelectorAll("button[data-inspect]").forEach(function (b) {
        b.addEventListener("click", function () {
          var r = state.list[parseInt(b.getAttribute("data-inspect"), 10)];
          if (!r) return;
          G.modalConfirm({
            title: r.name + " status details",
            message: r.info || "No details available.",
            confirmText: "Close",
            cancelText: null
          });
        });
      });
    }

    function act(a, name, btn) {
      var r = state.list.filter(function (x) { return x.name === name; })[0];
      if (a === "gh-login") {
        startGitHubLogin(name);
      } else if (a === "test") {
        G.toast("Testing " + name + "…");
        G.busy(btn, function () {
          return G.api("POST", "/api/platforms/" + encodeURIComponent(name) + "/test")
            .then(function (d) { G.toast(name + ": " + d.info, d.ok ? "ok" : "bad"); load(false); })
            .catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      } else if (a === "toggle") {
        G.busy(btn, function () {
          return G.api("POST", "/api/platforms/" + encodeURIComponent(name) + "/toggle")
            .then(function () { load(false); }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
        });
      } else if (a === "edit") {
        state.editing = r; state.formType = r.type; state.showForm = true;
        renderForm();
      } else if (a === "del") {
        G.modalConfirm({
          title: "Remove platform",
          message: "Remove platform '" + name + "'? This cannot be undone.",
          confirmText: "Remove platform",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          G.busy(btn, function () {
            return G.api("DELETE", "/api/platforms/" + encodeURIComponent(name))
              .catch(function (e) {
                if (e.status === 409) {
                  return G.modalConfirm({
                    title: "Platform in use",
                    message: e.error + "\n\nRemove anyway?",
                    confirmText: "Force remove",
                    danger: true
                  }).then(function (forceOk) {
                    if (forceOk) return G.api("DELETE", "/api/platforms/" + encodeURIComponent(name) + "?force=1");
                    throw { cancelled: true };
                  });
                }
                throw e;
              })
              .then(function () { G.toast(name + " removed", "ok"); load(false); })
              .catch(function (e) {
                if (e && e.cancelled) return;
                G.toast(G.apiError(e), "bad");
                load(false);
              });
          });
        });
      }
    }

    function currentValues() {
      var v = {};
      ["f-name", "f-url", "f-urltpl", "f-token", "f-owner", "f-affil",
       "f-nsid", "f-user", "f-path", "f-sshport", "f-sshkey"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) v[id] = el.value;
      });
      return v;
    }

    function renderForm() {
      var fhost = document.getElementById("form-host");
      var editing = state.editing;
      var t = editing ? editing.type : state.formType;
      var isLocal = t === "local";
      var prev = currentValues();
      var val = function (id, fallback) { return (id in prev) ? prev[id] : (fallback || ""); };
      var f = "";
      if (!editing) {
        f += G.field("Name", '<input type="text" id="f-name" name="platform_name" placeholder="e.g. gitlab, backup" value="' +
          G.esc(val("f-name")) + '">');
        f += G.field("Type", G.select("f-type", t, TYPES));
      }
      if (isLocal) {
        f += G.field("Folder path", '<input type="text" id="f-path" name="folder_path" placeholder="~/git-mirrors" value="' +
          G.esc(val("f-path", editing ? editing.path : "")) + '">', "Holds the bare *.git mirrors or working checkouts");
        f += G.field("Folder mode", G.select("f-localmode", (editing && editing.local_mode) || "bare", [
          { v: "bare", l: "Bare mirror backups (recommended)" },
          { v: "working", l: "Working checkouts (Pull / Commit / Push)" }
        ]), "Working mode discovers checked-out folders and lets you pull or commit safely");
        f += G.field("Folder organization", G.select("f-locallayout", (editing && editing.local_layout) || "flat", [
          { v: "flat", l: "Flat (repo.git)" },
          { v: "category", l: "By category (category/repo.git)" },
          { v: "owner", l: "By owner (owner/repo.git)" }
        ]), "Choose how new backups are grouped inside this folder");
      } else {
        if (t === "generic") {
          f += G.field("URL template", '<input type="text" id="f-urltpl" name="url_template" placeholder="https://git.example.com/{owner}/{name}.git" value="' +
            G.esc(val("f-urltpl", editing ? editing.url_template : "")) + '">');
        } else {
          f += G.field("Instance URL", '<input type="url" id="f-url" name="instance_url" inputmode="url" placeholder="' +
            G.esc(DEFAULT_URLS[t] || "https://…") + '" value="' + G.esc(val("f-url", editing ? editing.url : "")) + '">');
        }
        f += G.field("Token", '<input type="password" id="f-token" name="token" autocomplete="new-password" spellcheck="false" placeholder="' +
          (editing ? "Leave blank to keep current" : (t === "github" ? "Blank = use gh CLI" : "API token")) + '">',
          "Write-only: never sent back to the browser");
        f += G.field("Owner", '<input type="text" id="f-owner" name="owner" placeholder="Blank = auto-detect" value="' +
          G.esc(val("f-owner", editing ? editing.owner : "")) + '">', "Username / workspace / namespace");
        if (t === "github") {
          f += G.field("Affiliation", '<input type="text" id="f-affil" name="affiliation" placeholder="owner" value="' +
            G.esc(val("f-affil", editing ? editing.affiliation : "")) + '">', "Add organization_member to mirror org repos");
        }
        if (t === "gitlab") {
          f += G.field("Namespace ID", '<input type="text" id="f-nsid" name="namespace_id" placeholder="Blank = personal namespace" value="' +
            G.esc(val("f-nsid", editing ? editing.ns_id : "")) + '">');
        }
        if (t === "generic") {
          f += G.field("Git user", '<input type="text" id="f-user" name="git_user" placeholder="git" value="' +
            G.esc(val("f-user", editing ? editing.user : "")) + '">');
        }
        f += G.field("Protocol", G.select("f-proto", editing && editing.protocol === "ssh" ? "ssh" : "http", ["http", "ssh"]));
        f += G.field("SSH port", '<input type="number" id="f-sshport" name="ssh_port" min="1" max="65535" inputmode="numeric" value="' +
          G.esc(val("f-sshport", editing && editing.ssh_port ? editing.ssh_port : 22)) + '">', "Only used with SSH");
        f += G.field("SSH private key (optional)", '<input type="text" id="f-sshkey" name="ssh_key" spellcheck="false" placeholder="~/.ssh/id_ed25519" value="' +
          G.esc(val("f-sshkey", editing ? editing.ssh_key : "")) + '">', "Custom key file used when protocol is SSH");
      }
      var addTrigger = actionRoot.querySelector("#add-btn");
      if (addTrigger) addTrigger.classList.add("hide");
      fhost.innerHTML =
        '<section class="card mb"><div class="card-head"><h2 class="card-title">' +
        (editing ? "Edit " + G.esc(editing.name) : "Add platform") + "</h2>" +
        '<button class="btn sm ghost" id="f-cancel" type="button">Cancel</button></div>' +
        '<div class="form-grid">' + f + "</div>" +
        '<div class="card-foot"><span class="muted u-fs12">Credentials are stored mode 0600 on disk and never returned to the browser.</span>' +
        '<button class="btn sm primary" id="f-save" type="button">' + (editing ? "Save platform" : "Add platform") + "</button></div></section>";
      fhost.querySelector("#f-cancel").addEventListener("click", function () {
        state.showForm = false; state.editing = null; fhost.innerHTML = "";
        if (addTrigger) { addTrigger.classList.remove("hide"); addTrigger.focus(); }
      });
      if (!editing) {
        fhost.querySelector("#f-type").addEventListener("change", function (e) {
          state.formType = e.target.value; renderForm();
        });
      }
      fhost.querySelector("#f-save").addEventListener("click", function () { G.busy(this, save); });
    }

    function val(id) { var el = document.getElementById(id); return el ? el.value : ""; }

    function save() {
      var editing = state.editing;
      var t = editing ? editing.type : state.formType;
      var body = {};
      if (!editing) {
        body.name = val("f-name").trim();
        body.type = (t === "codeberg") ? "forgejo" : t;
        if (!body.name) { G.toast("Platform needs a name", "warn"); return Promise.resolve(); }
      }
      if (t === "local") {
        body.path = val("f-path").trim();
        if (!body.path) { G.toast("Local platform needs a folder path", "warn"); return Promise.resolve(); }
        body.local_mode = val("f-localmode") || "bare";
        body.local_layout = val("f-locallayout") || "flat";
      } else {
        if (t === "generic") body.url_template = val("f-urltpl").trim();
        else body.url = val("f-url").trim() || (t === "codeberg" ? DEFAULT_URLS.codeberg : "");
        var tok = val("f-token");
        if (tok) body.token = tok;
        body.owner = val("f-owner").trim();
        if (t === "github") body.affiliation = val("f-affil").trim();
        if (t === "gitlab") body.ns_id = val("f-nsid").trim();
        if (t === "generic") body.user = val("f-user").trim();
        body.protocol = val("f-proto");
        body.ssh_port = val("f-sshport");
        body.ssh_key = val("f-sshkey").trim();
      }
      var req = editing
        ? G.api("PUT", "/api/platforms/" + encodeURIComponent(editing.name), body)
        : G.api("POST", "/api/platforms", body);
      return req.then(function (d) {
        G.toast((editing ? "Saved " : "Added ") + (editing ? editing.name : body.name) +
          (d.test && !d.test.ok ? " — test failed: " + d.test.info : ""),
          d.test && !d.test.ok ? "warn" : "ok");
        state.showForm = false; state.editing = null;
        document.getElementById("form-host").innerHTML = "";
        var addTrigger2 = actionRoot.querySelector("#add-btn");
        if (addTrigger2) addTrigger2.classList.remove("hide");
        load(false);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function showScopesModal() {
      G.api("GET", "/api/scopes").then(function (d) {
        var msg = (d.scopes || []).map(function (g) {
          return g.title + " (min: " + g.minimum + ")" +
            (g.token_url ? "\nCreate at: " + g.token_url : "") + "\n" +
            (g.scopes || []).map(function (s) { return "  • " + s.scope + " — " + s.why; }).join("\n");
        }).join("\n\n");
        G.modalConfirm({
          title: "Required token scopes",
          message: msg || "No scope documentation available.",
          confirmText: "Close",
          cancelText: null,
          wide: true
        });
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    function startGitHubLogin(platName) {
      platName = platName || "github";
      G.toast("Starting GitHub device authorization…");
      G.api("POST", "/api/auth/github/device/start", {}).then(function (d) {
        var flowId = d.flow_id;
        var dlg = document.createElement("dialog");
        dlg.className = "gs-dialog";
        dlg.setAttribute("aria-labelledby", "gh-modal-title");
        dlg.innerHTML =
          '<div class="modal-head"><h2 class="modal-title" id="gh-modal-title">GitHub browser login</h2></div>' +
          '<div class="modal-body">' +
            '<p>Authorize <strong>gitsync</strong> using GitHub Device Flow:</p>' +
            '<div class="u-center u-my16">' +
              '<div class="muted u-fs12 u-mb6">Your one-time code:</div>' +
              '<div class="u-codeblock">' + G.esc(d.user_code) + "</div>" +
            "</div>" +
            '<div class="u-center u-mb16">' +
              '<a class="btn primary" href="' + G.esc(d.verification_uri) + '" target="_blank" rel="noopener noreferrer" autofocus>Open GitHub authorization →</a>' +
            "</div>" +
            '<div id="gh-poll-status" class="muted u-center u-fs13">Waiting for approval in your browser…</div>' +
          "</div>" +
          '<div class="modal-foot"><button class="btn" id="gh-modal-close" type="button">Cancel</button></div>';

        document.body.appendChild(dlg);
        var closed = false;
        dlg.querySelector("#gh-modal-close").addEventListener("click", function () { dlg.close("cancel"); });
        dlg.addEventListener("close", function () { closed = true; dlg.returnValue = ""; dlg.remove(); });
        dlg.showModal();

        var pollInterval = (d.interval || 5) * 1000;
        function poll() {
          if (closed) return;
          G.api("POST", "/api/auth/github/device/poll", { flow_id: flowId, platform_name: platName })
            .then(function (res) {
              if (closed) return;
              if (res.status === "ok") {
                dlg.close("ok");
                G.toast("Connected to GitHub as @" + res.user, "ok");
                load(false);
              } else if (res.status === "pending") {
                setTimeout(poll, pollInterval);
              } else if (res.status === "slow_down") {
                pollInterval = res.interval ? (res.interval * 1000) : (pollInterval + 5000);
                setTimeout(poll, pollInterval);
              } else {
                var ps = dlg.querySelector("#gh-poll-status");
                if (ps) ps.innerHTML = '<span class="bad">Login failed: ' + G.esc(res.error || "error") + "</span>";
              }
            })
            .catch(function (e) {
              if (closed) return;
              var ps = dlg.querySelector("#gh-poll-status");
              if (ps) ps.innerHTML = '<span class="bad">Error: ' + G.esc(G.apiError(e)) + "</span>";
            });
        }
        setTimeout(poll, pollInterval);
      }).catch(function (e) { G.toast(G.apiError(e), "bad"); });
    }

    load(false);
  }

  window.GitsyncPlatformsTab = { render: render };
})();
