/*
  Sprint 6 global-parameters panel (shared by every report page).
  - Fields, labels, pills, order, asterisks and fixed values come from SECTIONS, which common.js
    loads from master_config_global_param (fallback: built-in defaults). Nothing is hard-coded here.
  - No left rail: ONE bar of pink section pills for all pages, in page order
    (Pulp, Papermaking, MR deliveries, Converting, Finished goods deliveries, Quality).
    Only ONE section is visible at a time; the default is the first section of the current page.
  - Linked parameters (same field key in two pages, e.g. Converting Produced Batch ID = Finished goods
    deliveries Batch ID) share one value: editing one updates the other (see LINKED_PARAMETERS in params.py).
  - One shared draft in sessionStorage -> same selection on every page
  - SYNC switch in the toolbar: ON = SYNC (supply chain model), OFF = ASYNC (global parameters only).
    ASYNC by default and after Clear All. The UP / DOWN buttons of Sprint 4 are gone.
    Admins also get a "SQL" button next to it (SYNC on): the supply chain model query of the last run.
  - Every "-- Select --" dropdown has a search box (type to filter long lists).
  - Run / Stop / Clear, last-run timestamp
  - "Pending changes" marker + hint when parameters or mode differ from the last run
  - Mandatory parameters are validated PER REPORT by the backend (master_config_report_columns).
*/
(() => {
  "use strict";

  const api = window.TraceabilityPhaseB;
  const DRAFT_KEY = "traceability.draft";   // live (unsaved) form values
  const UI_KEY = "traceability.ui";         // which tab/section is open, panel hidden
  const SIG_KEY = "traceability.lastSig";   // signature (params + mode) of the last run
  const UI_VERSION = "sprint6-ui-1";        // must match report_page.js
  const PAGE_SIZE = 10;
  const MULTI_TYPES = new Set(["multi", "multiselect", "enum-multi"]);
  const PLACEHOLDER_TEXT = "-- Select --";   // same text on every dropdown

  // Shown whenever parameters or mode changed since the last run (queries are never run automatically)
  const PENDING_MESSAGE = "Changes pending. Click Run Query to refresh the reports.";
  const PENDING_SHORT = "Run Query to update";

  // Text shown next to the SYNC switch
  const MODE_HINTS = {
    async: "ASYNC - global parameters only",
    sync: "SYNC - supply chain model",
  };

  // ---------- small helpers ----------
  const readJson = (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } };
  const writeJson = (k, v) => sessionStorage.setItem(k, JSON.stringify(v));
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const isEmpty = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);
  function el(tag, cls = "", text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // ---------- state ----------
  const draft = readJson(DRAFT_KEY, {});
  const ui = readJson(UI_KEY, {});
  ui.active = ui.active || {};          // per page: { profile, section: { pm: key, cv: key } }
  const controls = new Map();           // field key -> [control]  (same key can appear in 2 sections)
  let FIELDS = [];                      // unique fields by key; filled in mount() once definitions are loaded
  let onChange = () => {};              // set by mount(); called after any parameter change

  // Unique fields by key (e.g. plant appears in both profiles).
  function collectFields() {
    FIELDS = [];
    api.SECTIONS.forEach((g) => g.sections.forEach((s) => s.fields.forEach((f) => {
      if (!FIELDS.some((x) => x.key === f.key)) FIELDS.push(f);
    })));
  }

  // Single entry point for every change: store, persist, refresh all views of the key,
  // and reload dependent option lists (e.g. production lines depend on their section's plant).
  function commit(key, value) {
    draft[key] = value;
    writeJson(DRAFT_KEY, draft);
    (controls.get(key) || []).forEach((c) => c.refresh());
    FIELDS.filter((f) => f.dependsOn === key)
      .forEach((f) => (controls.get(f.key) || []).forEach((c) => c.reload && c.reload()));
    onChange();
  }
  function register(key, ctl) {
    if (!controls.has(key)) controls.set(key, []);
    controls.get(key).push(ctl);
  }

  // Options come from the backend. The backend always reads the plant from `plant_code_name`,
  // whichever plant field (PM or Combiner) this dropdown depends on.
  async function loadOptions(f) {
    let url = f.source;
    if (f.dependsOn && draft[f.dependsOn]) url += `?plant_code_name=${encodeURIComponent(draft[f.dependsOn])}`;
    try {
      const data = await (await fetch(url)).json();
      return { values: data.values || [], error: data.error || null };
    } catch (e) {
      return { values: [], error: String(e) };
    }
  }

  // ---------- field builders (each returns a DOM node and registers a control) ----------
  const MAX_RENDERED_OPTIONS = 200;   // long lists (thousands of values): type to narrow

  // Searchable dropdown used by every "-- Select --" field:
  // - single = true : "select" (one value, e.g. Plant)
  // - single = false: "multiselect" (backend options) and "enum-multi" (fixed options), with checkboxes
  // Typing in the search box filters the list (contains, case-insensitive); Enter picks the first match.
  function buildDropdown(f, single = false) {
    const wrap = el("div", "dropdown-control");
    const det = el("details", "line-dropdown");
    const sum = el("summary");
    const label = el("span");
    const panel = el("div", "line-panel");
    const search = el("input", "dropdown-search");
    search.type = "search";
    search.placeholder = "Type to search...";
    search.autocomplete = "off";
    const list = el("div", "line-options");
    const err = el("div", "dropdown-error");
    sum.append(label);
    panel.append(search, list);
    det.append(sum, panel);
    wrap.append(det, err);

    let options = [];
    const selected = () => {
      const v = draft[f.key];
      if (single) return v ? [v] : [];
      return Array.isArray(v) ? v : [];
    };
    const matches = () => {
      const q = search.value.trim().toLowerCase();
      const all = single && selected().length && !options.includes(selected()[0]) ? [...selected(), ...options] : options;
      return q ? all.filter((o) => String(o).toLowerCase().includes(q)) : all;
    };

    function pick(o) {
      if (single) {
        commit(f.key, o);
        det.open = false;
        return;
      }
      const s = new Set(selected());
      s.has(o) ? s.delete(o) : s.add(o);
      commit(f.key, [...s]);
    }

    function renderList() {
      list.replaceChildren();
      if (!options.length && !selected().length) {
        list.append(el("div", "dropdown-note", "No options available"));
        return;
      }
      const found = matches();
      if (single && !search.value.trim()) {
        const clear = el("div", "line-option single" + (selected().length ? "" : " selected"), PLACEHOLDER_TEXT);
        clear.onclick = () => pick("");
        list.append(clear);
      }
      if (!found.length) {
        list.append(el("div", "dropdown-note", `No match for "${search.value.trim()}"`));
        return;
      }
      const chosen = selected();
      found.slice(0, MAX_RENDERED_OPTIONS).forEach((o) => {
        if (single) {
          const row = el("div", "line-option single" + (chosen.includes(o) ? " selected" : ""), o);
          row.onclick = () => pick(o);
          list.append(row);
          return;
        }
        const row = el("label", "line-option");
        const cb = el("input");
        cb.type = "checkbox";
        cb.checked = chosen.includes(o);
        cb.onchange = () => pick(o);
        row.append(cb, document.createTextNode(o));
        list.append(row);
      });
      if (found.length > MAX_RENDERED_OPTIONS) {
        list.append(el("div", "dropdown-note",
          `Showing ${MAX_RENDERED_OPTIONS} of ${found.length} - type to narrow the list`));
      }
    }

    search.oninput = renderList;
    search.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const first = matches()[0];
        if (first !== undefined) {
          pick(first);
          if (!single) { search.value = ""; renderList(); }
        }
      } else if (e.key === "Escape") {
        det.open = false;
        sum.focus();
      }
    };
    det.ontoggle = () => {
      if (det.open) {
        search.value = "";
        renderList();
        search.focus();
      }
    };

    const ctl = {
      refresh() {
        const chosen = selected();
        label.textContent = chosen.length ? chosen.join(", ") : PLACEHOLDER_TEXT;
        sum.title = chosen.join(", ");
        renderList();
      },
      async reload() {
        if (f.type === "enum-multi") {
          options = [...new Set(f.allowed || [])];      // de-duplicated fixed list
        } else {
          const res = await loadOptions(f);
          options = [...new Set(res.values)];
          err.textContent = res.error || "";
          // drop selections that no longer exist (e.g. plant changed)
          if (!single && !res.error && options.length) {
            const kept = selected().filter((v) => options.includes(v));
            if (kept.length !== selected().length) { commit(f.key, kept); return; }
          }
        }
        ctl.refresh();
      },
    };
    register(f.key, ctl);
    ctl.reload();
    return wrap;
  }

  // Free-text multi value (chips). Split on comma / space / semicolon / newline.
  function buildChips(f) {
    const box = el("div", "chip-box");
    const input = el("input");
    input.placeholder = "Type and press Enter";
    box.append(input);

    const add = () => {
      const cur = draft[f.key] || [];
      const next = [...new Set([...cur, ...input.value.split(/[\s,;]+/).filter(Boolean)])];
      input.value = "";
      if (next.length !== cur.length) commit(f.key, next);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
      else if (e.key === "Backspace" && !input.value && (draft[f.key] || []).length) {
        commit(f.key, draft[f.key].slice(0, -1));
      }
    };
    input.onblur = add;
    input.onpaste = () => setTimeout(add, 0);

    const ctl = {
      refresh() {
        box.querySelectorAll(".chip").forEach((c) => c.remove());
        (draft[f.key] || []).forEach((v) => {
          const chip = el("span", "chip", v);
          const x = el("button", "chip-x", "×");
          x.type = "button";
          x.onclick = () => commit(f.key, draft[f.key].filter((i) => i !== v));
          chip.append(x);
          box.insertBefore(chip, input);
        });
      },
    };
    register(f.key, ctl);
    ctl.refresh();
    return box;
  }

  function buildInput(f) {            // date / time
    const input = el("input");
    input.type = f.type;
    input.onchange = () => commit(f.key, input.value);
    register(f.key, { refresh() { input.value = draft[f.key] || ""; } });
    input.value = draft[f.key] || "";
    return input;
  }

  function buildControl(f) {
    if (f.type === "select") return buildDropdown(f, true);
    if (f.type === "multiselect" || f.type === "enum-multi") return buildDropdown(f);
    if (f.type === "multi") return buildChips(f);
    return buildInput(f);
  }

  function buildCell(f) {
    const cell = el("div", "param-cell");
    const label = el("label", "param-label", f.label);
    if (f.required) {
      const star = el("span", "required-star", "*");
      star.title = "Mandatory for some reports";
      label.append(star);
    }
    if (f.linked) {
      const link = el("span", "linked-mark", "\u{1F517}");
      link.title = `${f.linked} (same value on both pages)`;
      label.append(link);
      cell.classList.add("param-linked");
    }
    const ctl = el("div", "param-ctl");
    ctl.append(buildControl(f));
    cell.append(label, ctl);
    return cell;
  }

  // ---------- one section body (title is shown by the section pill) ----------
  function renderSectionBody(section) {
    const body = el("div", "gp-section");
    if (section.placeholder) {
      body.append(el("p", "section-description", section.description || "Reserved."));
      return body;
    }
    const grid = el("div", "param-grid");
    const rows = new Map();                         // fields sharing `row` are shown side by side
    let lastGroup = null;                           // "PM" / "CMB": extra space when the group changes
    section.fields.forEach((f) => {
      if (f.row) {
        if (!rows.has(f.row)) {
          const row = el("div", "datetime-row");
          const group = String(f.label).split(" ")[0];
          if (lastGroup !== null && group !== lastGroup) row.classList.add("row-group-start");
          lastGroup = group;
          rows.set(f.row, row);
        }
        rows.get(f.row).append(buildCell(f));
      } else {
        grid.append(buildCell(f));
      }
    });
    body.append(grid);
    if (rows.size) {
      const wrap = el("div", "datetime-rows");
      rows.forEach((r) => wrap.append(r));
      body.append(wrap);
    }
    return body;
  }

  // ---------- panel: one bar of section pills (all pages, in page order) ----------
  function renderPanel(host, pageProfile) {
    host.replaceChildren();

    // Remembered choice per page; default = first section of this page's parameters.
    const state = ui.active[pageProfile] || (ui.active[pageProfile] = {});
    const save = () => writeJson(UI_KEY, ui);

    const layout = el("div", "gp-layout gp-pills-only");
    const bar = el("div", "section-pills section-pills-all");
    const content = el("div", "profile-content");
    layout.append(bar, content);
    host.append(layout);

    const order = Object.fromEntries(api.PROFILE_TABS.map((t, i) => [t.id, i]));
    const groups = [...api.SECTIONS].sort((a, b) => (order[a.profile] ?? 99) - (order[b.profile] ?? 99));

    const pills = [];   // { key, profile, btn, body }
    groups.forEach((group) => {
      const page = api.PROFILE_TABS.find((t) => t.id === group.profile);
      const pageLabel = page ? page.label : group.title.replace(/ Parameters$/, "");
      // One section per page (normal case): only one pill, named once. Several sections: the page name
      // is shown once in front of its section pills.
      const single = group.sections.length === 1;
      const box = el("div", single ? "pill-group single" : "pill-group");
      if (group.profile === pageProfile) box.classList.add("current-page");
      if (!single) box.append(el("span", "pill-group-label", pageLabel));
      group.sections.forEach((section) => {
        const text = single ? pageLabel : section.title;
        const btn = el("button", "section-pill", text);
        btn.type = "button";
        btn.title = text === section.title ? `${pageLabel} parameters` : `${pageLabel} - ${section.title}`;
        const body = renderSectionBody(section);
        box.append(btn);
        content.append(body);
        pills.push({ key: section.key, profile: group.profile, btn, body, placeholder: section.placeholder });
      });
      bar.append(box);
    });

    // Reset a stale choice (e.g. the config table renamed or removed that section)
    if (!pills.some((p) => p.key === state.section)) {
      const first = pills.find((p) => p.profile === pageProfile && !p.placeholder)
        || pills.find((p) => !p.placeholder) || pills[0];
      state.section = first?.key;
    }

    function show() {
      pills.forEach((p) => {
        const active = p.key === state.section;
        p.btn.classList.toggle("active", active);
        p.body.hidden = !active;
      });
      save();
    }
    pills.forEach((p) => { p.btn.onclick = () => { state.section = p.key; show(); }; });
    show();

    // Hide/Show the whole panel (button lives next to the "Global Parameters" title).
    const title = document.querySelector(".gp-card-title");
    if (title && !title.querySelector(".collapse-btn")) {
      const btn = el("button", "collapse-btn");
      btn.type = "button";
      const apply = () => { host.hidden = Boolean(ui.panelHidden); btn.textContent = ui.panelHidden ? "Show" : "Hide"; };
      btn.onclick = () => { ui.panelHidden = !ui.panelHidden; save(); apply(); };
      title.append(btn);
      apply();
    }

    // close open dropdowns on outside click
    document.addEventListener("click", (e) => {
      document.querySelectorAll("details.line-dropdown[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
    });
  }

  // ---------- SYNC toolbar: [SYNC (ON/OFF switch)] [hint + pending reminder] ----------
  function toolbarHost() {
    let host = document.getElementById("syncToolbar");
    if (!host) {
      const nav = document.querySelector(".page-nav-wrap");
      if (!nav) return null;
      host = el("div", "sync-toolbar");
      host.id = "syncToolbar";
      nav.append(host);
    }
    return host;
  }

  // ---------- admin: supply chain model query window ----------
  let scModal = null;

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const area = el("textarea");
      area.value = text;
      document.body.append(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
      return ok;
    }
  }

  function codeBlock(title, text) {
    const block = el("div", "sql-block");
    const bar = el("div", "sql-block-head");
    const copy = el("button", "btn-small", "Copy");
    copy.type = "button";
    copy.onclick = async () => {
      const ok = await copyText(text);
      copy.textContent = ok ? "Copied" : "Copy failed";
      setTimeout(() => { copy.textContent = "Copy"; }, 1200);
    };
    bar.append(el("span", "sql-block-title", title), copy);
    block.append(bar, el("pre", "sql-code", text));
    return block;
  }

  // Global parameters of the last run that have a value, as "Label = value" lines.
  function runArguments() {
    const saved = api.getGlobalParams();
    if (!saved) return "";
    const lines = [];
    FIELDS.forEach((f) => {
      const raw = saved[f.key];
      const value = raw && typeof raw === "object" && "values" in raw ? raw.values : raw;
      if (isEmpty(value)) return;
      lines.push(`${f.label} (${f.key}) = ${Array.isArray(value) ? value.join(", ") : value}`);
    });
    return lines.join("\n");
  }

  async function openSupplyChainSql(profile) {
    if (!scModal) {
      scModal = el("div", "sql-modal");
      scModal.setAttribute("role", "dialog");
      scModal.setAttribute("aria-modal", "true");
      scModal.onclick = (e) => { if (e.target === scModal) scModal.classList.remove("open"); };
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") scModal.classList.remove("open"); });
      document.body.append(scModal);
    }

    const box = el("div", "sql-modal-box");
    const head = el("div", "sql-modal-head");
    const close = el("button", "btn-small", "Close");
    close.type = "button";
    close.onclick = () => scModal.classList.remove("open");
    head.append(el("h3", "", "SYNC - supply chain model query (v_chains)"), close);
    box.append(head);
    const body = el("div");
    body.append(el("p", "sql-modal-empty", "Loading..."));
    box.append(body);
    scModal.replaceChildren(box);
    scModal.classList.add("open");

    const message = (text) => body.replaceChildren(el("p", "sql-modal-empty", text));
    const runId = api.getRunId(profile);
    if (!runId) return message("No run yet. Switch SYNC on and click Run Query.");
    if (!api.getGlobalParams()?.sync) {
      return message("The last run was ASYNC (global parameters only): the supply chain model was not used. Switch SYNC on and click Run Query.");
    }

    let data;
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/supply-chain`, { cache: "no-store" });
      data = await res.json().catch(() => ({}));
      if (!res.ok) return message(data.detail || `Could not load the query (HTTP ${res.status}).`);
    } catch (e) {
      return message(`Could not load the query: ${e.message || e}`);
    }

    body.replaceChildren();
    if (!data.executed) {
      body.append(el("p", "sql-modal-empty", "The supply chain model has not run yet for this run. Click Run Query."));
    }

    const summary = [];
    if (data.seeds?.length) {
      summary.push("Seeds (typed batch IDs, or master reports with a user filter when no batch ID is typed):");
      data.seeds.forEach((s) => summary.push(
        s.view === "global parameter"
          ? `  - ${s.title} (${s.section}) = ${s.column}`
          : `  - ${s.title} [${s.section}] ${s.view}.${s.column}`
      ));
    }
    if (data.connected_batches != null) summary.push(`Connected batches returned: ${data.connected_batches}`);
    if (data.error) summary.push(`Error: ${data.error}`);
    if (summary.length) body.append(el("pre", "sql-code sql-summary", summary.join("\n")));

    const args = runArguments();
    body.append(codeBlock("Arguments passed (global parameters of the last run)", args || "(none)"));
    if (data.sql) body.append(codeBlock("Supply chain model query (values written in)", data.sql));
    if (data.sample?.length) {
      body.append(codeBlock(
        `Connected batches (first ${data.sample.length} of ${data.connected_batches})`,
        data.sample.join(", ")
      ));
    }
  }

  function renderToolbar(host, onModeChange, profile) {
    let admin = false;
    const draw = () => {
      const sync = api.getSync();
      host.replaceChildren();   // only the children are rebuilt, so the host's "has-pending" class survives

      // Switch shows the CURRENT state (blue/right = SYNC, grey/left = ASYNC)
      host.append(el("span", "sync-title", "SYNC"));
      const sw = el("button", `sync-switch ${sync ? "on" : "off"}`);
      sw.type = "button";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-checked", String(sync));
      sw.title = sync ? "SYNC is ON - click to switch to ASYNC" : "ASYNC - click to switch SYNC ON";
      sw.append(el("span", "sync-switch-text", sync ? "ON" : "OFF"), el("span", "sync-knob"));
      sw.onclick = () => { api.setSync(!sync); draw(); onModeChange(); };
      host.append(sw);

      const info = el("div", "sync-info");
      info.append(
        el("span", "sync-hint", MODE_HINTS[sync ? "sync" : "async"]),
        el("span", "sync-pending", PENDING_SHORT)
      );
      host.append(info);

      // Admins only: the supply chain model query of the last run, with its arguments
      if (admin && sync) {
        const sqlBtn = el("button", "report-sql-btn", "SQL");
        sqlBtn.type = "button";
        sqlBtn.title = "Show the supply chain model query of the last run (admins only)";
        sqlBtn.onclick = () => openSupplyChainSql(profile);
        host.append(sqlBtn);
      }
    };
    draw();
    api.about.then((a) => { admin = Boolean(a && a.is_admin); if (admin) draw(); });
  }

  // ---------- run / stop / clear ----------
  const toFlat = () => {
    const out = {};
    FIELDS.forEach((f) => {
      const v = draft[f.key];
      out[f.key] = MULTI_TYPES.has(f.type) ? { values: v || [] } : (isEmpty(v) ? null : v);
    });
    return out;
  };

  // Signature of what a run would use (parameters + mode); compared with the last run's signature.
  const currentSignature = () => JSON.stringify({ params: toFlat(), sync: api.getSync() });

  // report_page.js reads api.getGlobalParams().byProfile[profile]; every profile gets the same values.
  function snapshotFor() {
    const flat = toFlat();
    const byProfile = {};
    api.PROFILE_TABS.forEach((t) => { byProfile[t.id] = { ...clone(flat), active_profile: `${t.id}_prod` }; });
    return { ...flat, byProfile, sync: api.getSync() };   // the run keeps this mode for paging/export
  }

  async function mount(options) {
    // The URL decides the page (common.js sets data-report-profile), whatever the template passes in.
    const profile = document.body.dataset.reportProfile || options.profile;
    const page = api.PROFILE_TO_PAGE[profile] || options.page;
    // Visible feedback while the definitions load (the first load can take a while if the warehouse was idle)
    const panelHost = document.getElementById("sections");
    if (panelHost) panelHost.textContent = "Loading parameters...";

    await api.ready;          // parameter definitions (table or fallback) are loaded
    collectFields();

    const $ = (id) => document.getElementById(id);
    const runBtn = $("runBtn"), stopBtn = $("stopBtn"), clearBtn = $("clearBtn");
    const statusNode = $("runStatus");
    const toolbar = toolbarHost();
    const status = (kind, msg) => api.setStatus("runStatus", kind, msg);
    const paintLastRun = () => { $("lastRunLabel").textContent = api.formatRunTimestamp(api.getLastRunAt()); };
    let currentRun = null, stopped = false, busy = false;

    const setBusy = (b) => { busy = b; runBtn.disabled = b; clearBtn.disabled = b; stopBtn.disabled = !b; };

    // Amber glow + dot on Run Query and a hint in the panel when parameters changed since the last run.
    // Nothing runs automatically: queries are expensive, so the user decides when to refresh.
    const refreshPending = () => {
      const last = sessionStorage.getItem(SIG_KEY);
      const pending = last !== null && last !== currentSignature();
      runBtn.classList.toggle("pending", pending);
      runBtn.textContent = pending ? "Run Query •" : "Run Query";
      runBtn.title = pending ? "Parameters or mode changed since the last run" : "";
      if (toolbar) toolbar.classList.toggle("has-pending", pending);
      if (pending) status("ok", PENDING_MESSAGE);
      else if (statusNode.textContent === PENDING_MESSAGE) { statusNode.className = "status"; statusNode.textContent = ""; }
    };
    onChange = refreshPending;

    if (toolbar) renderToolbar(toolbar, () => onChange(), profile);
    renderPanel($("sections"), profile);
    paintLastRun();
    refreshPending();

    // Tell the user when the config table could not be read and the built-in definitions are used
    if (api.definitionState.error && !statusNode.textContent) {
      status("ok", `Using built-in parameter definitions (config table unavailable): ${api.definitionState.error}`);
    }

    // Version badge comes from the backend (APP_VERSION) so it never gets stale.
    fetch("/api/version").then((r) => r.json()).then((v) => {
      const badge = $("appVersion");
      if (badge && v.version) { badge.textContent = `Version: ${v.version}`; badge.title = `${v.environment} · schema ${v.schema}`; }
    }).catch(() => {});

    runBtn.onclick = async () => {
      if (busy) return;

      // NOTE: no mandatory-field check here. The backend validates the Mandatory flags of each
      // report (master_config_report_columns) and returns a clear message per report card.
      stopped = false;
      setBusy(true);
      status("loading", api.getSync() ? "Running (SYNC: supply chain model + reports)..." : "Running (ASYNC: global parameters)...");
      try {
        const previous = api.getRunId(profile);
        if (previous) api.stopRun(previous).catch(() => {});
        currentRun = await api.startRun();
        api.setRunId(profile, currentRun);
        api.clearReportCaches(page);
        const saved = snapshotFor();
        api.saveGlobalParams(saved);

        // Pre-load page 1 of every report of this page in parallel; report_page.js renders from cache.
        // A report that exceeds the backend time limit comes back as an error message on its own card.
        const reports = api.REPORTS_BY_PROFILE[profile] || [];
        const params = saved.byProfile[profile];
        const results = await Promise.all(reports.map((r) => api.fetchReport(page, r, clone(params), currentRun, PAGE_SIZE, 0)));
        if (stopped) { api.clearReportCaches(page); setBusy(false); return status("err", "Run stopped."); }

        results.forEach((d, i) => {
          const cache = { uiVersion: UI_VERSION, runId: currentRun, profile, offset: 0, limit: PAGE_SIZE };
          if (d.debug) cache.debug = d.debug;   // admin only: SQL sent to Databricks
          if (d.success) Object.assign(cache, { columns: d.columns || [], rows: d.rows || [], hasMore: Boolean(d.has_more) });
          else Object.assign(cache, { error: typeof d.error === "string" ? d.error : "The report could not be generated.", missing: Boolean(d.missing), timeout: Boolean(d.timeout) });
          api.saveReportCache(reports[i].id, cache, page);
        });
        api.setLastRunAt(new Date().toISOString());
        sessionStorage.setItem(SIG_KEY, currentSignature());   // clears the pending marker
        location.reload();                            // report_page.js redraws from cache
      } catch (e) {
        setBusy(false);
        status("err", e.message || String(e));
      }
    };

    stopBtn.onclick = async () => {
      stopped = true;
      try { await api.stopRun(currentRun); } catch (e) { status("err", e.message || String(e)); }
    };

    clearBtn.onclick = () => {
      sessionStorage.removeItem(DRAFT_KEY);
      sessionStorage.removeItem(SIG_KEY);
      api.clearGlobalParams();                        // also clears runs, report caches and last run
      location.reload();
    };
  }

  window.TraceabilityParamsPanel = { mount };
})();