/*
  Sprint 6 - Technical documentation page (templates/documentation.html).
  Fills the live sections from the data that common.js already loads:
  - #docReports  : pages and reports from /api/config (api.CONFIG.reports)
  - #docParams   : global parameters from /api/params/definitions (api.SECTIONS)
  - #docWarnings : warnings of both configuration reads
  Read-only: this page never runs report queries.
*/
(async () => {
  "use strict";

  const api = window.TraceabilityPhaseB;

  function el(tag, cls = "", text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function code(text) {
    return el("code", "", text);
  }

  // rows: array of arrays; a cell can be a string or a DOM node
  function table(headers, rows) {
    const t = el("table");
    const head = el("tr");
    headers.forEach((h) => head.append(el("th", "", h)));
    t.append(head);
    rows.forEach((cells) => {
      const tr = el("tr");
      cells.forEach((c) => {
        const td = el("td");
        if (c instanceof Node) td.append(c);
        else td.textContent = c == null ? "" : String(c);
        tr.append(td);
      });
      t.append(tr);
    });
    return t;
  }

  function yesNo(value, yes = "Yes", no = "No") {
    return el("span", value ? "yes" : "no", value ? yes : no);
  }

  function fill(id, ...nodes) {
    const host = document.getElementById(id);
    if (host) host.replaceChildren(...nodes);
  }

  if (!api) {
    ["docReports", "docParams", "docWarnings"].forEach((id) => fill(id, el("p", "note", "common.js is missing: live sections unavailable.")));
    return;
  }

  await api.ready;   // definitions + report configuration (never rejects)

  // ---------- 5. Pages and reports ----------
  function renderReports() {
    if (api.CONFIG.error) {
      return fill("docReports", el("p", "note", `Report configuration unavailable: ${api.CONFIG.error}`));
    }
    const reports = api.CONFIG.reports || [];
    if (!reports.length) return fill("docReports", el("p", "note", "No reports configured."));

    const nodes = [];

    // Overview: one row per report, pages in menu order
    const known = new Set(api.PAGES.map((p) => p.page));
    const pageOrder = [...api.PAGES.map((p) => p.page), ...new Set(reports.map((r) => r.page).filter((p) => !known.has(p)))];
    const label = (page) => api.PAGES.find((p) => p.page === page)?.label || `${page} (not in the menu)`;
    const sorted = [...reports].sort((a, b) =>
      pageOrder.indexOf(a.page) - pageOrder.indexOf(b.page) || (a.order ?? 999) - (b.order ?? 999));

    nodes.push(table(
      ["Page", "No.", "Report", "View", "Role", "Supply chain (SYNC)", "SC column"],
      sorted.map((r) => [
        label(r.page),
        r.badge || r.section,
        r.title,
        code(r.view),
        r.is_master ? "Master" : "Slave",
        yesNo(r.sc_affected, "Affected", "Not affected"),
        r.sc_column ? code(r.sc_column) : "-",
      ])
    ));

    // Details: columns of each report (collapsed by default)
    sorted.forEach((r) => {
      const box = el("details");
      box.append(el("summary", "", `${label(r.page)} - ${r.badge || r.section} ${r.title} (${r.view}) - columns`));
      if (r.info) box.append(el("p", "", r.info));
      box.append(table(
        ["FieldID", "Column", "Name", "DataType", "Show", "Filters (ParameterID / max)", "Follows (MasterTableColumn)", "SC"],
        (r.columns || []).map((c) => [
          c.field_id,
          code(c.column),
          c.name,
          c.datatype,
          yesNo(c.show),
          [c.parameter_id, c.parameter_id_max].filter(Boolean).join(" / ") || "-",
          c.master_link || "-",
          c.sc ? yesNo(true) : "",
        ])
      ));
      nodes.push(box);
    });

    fill("docReports", ...nodes);
  }

  // ---------- 7. Global parameters ----------
  const TYPE_LABELS = {
    select: "Dropdown (one value)",
    multiselect: "Dropdown (several values)",
    "enum-multi": "Fixed values",
    multi: "Free text (several values)",
    date: "Date",
    time: "Time",
  };

  // The parameter ID is visible in the options URL (dropdowns) or in `row` (date/time fields).
  function parameterId(f) {
    const fromSource = /\/api\/params\/options\/([^/?]+)/.exec(f.source || "");
    if (fromSource) return decodeURIComponent(fromSource[1]);
    if (f.row && /^[a-z]+-p\d+$/.test(f.row)) return f.row;
    return "-";
  }

  function renderParams() {
    const nodes = [];
    if (api.definitionState.error) {
      nodes.push(el("p", "note", `Parameter configuration unavailable, built-in definitions shown: ${api.definitionState.error}`));
    }
    const order = Object.fromEntries(api.PAGES.map((p, i) => [p.id, i]));
    const groups = [...api.SECTIONS].sort((a, b) => (order[a.profile] ?? 99) - (order[b.profile] ?? 99));
    if (!groups.length) nodes.push(el("p", "note", "No parameters configured."));

    groups.forEach((g) => {
      const page = api.PAGES.find((p) => p.id === g.profile);
      nodes.push(el("h3", "", `${page ? page.label : g.title} (prefix ${g.profile}-)`));
      const rows = [];
      g.sections.forEach((s) => (s.fields || []).forEach((f) => {
        const extra = [];
        if (f.allowed?.length) extra.push(`Values: ${f.allowed.join(", ")}`);
        if (f.dependsOn) extra.push(`Narrowed by plant (${f.dependsOn})`);
        if (f.linked) extra.push(`🔗 ${f.linked}`);
        rows.push([s.title, parameterId(f), f.label, TYPE_LABELS[f.type] || f.type, code(f.key), extra.join("; ") || "-"]);
      }));
      nodes.push(table(["Pill (Section)", "ID", "Label", "Type", "Field key", "Notes"], rows));
    });

    fill("docParams", ...nodes);
  }

  // ---------- 15. Configuration warnings ----------
  function renderWarnings() {
    const lists = [
      ["master_config_report_columns / master_config_reports", api.CONFIG.warnings || [], api.CONFIG.error],
      ["master_config_global_param", api.definitionState.warnings || [], api.definitionState.error],
    ];
    const nodes = [];
    lists.forEach(([title, warnings, error]) => {
      nodes.push(el("h3", "", title));
      if (error) nodes.push(el("p", "note", `Could not be read: ${error}`));
      if (!warnings.length && !error) {
        nodes.push(el("p", "yes", "No warnings."));
        return;
      }
      const ul = el("ul");
      warnings.forEach((w) => ul.append(el("li", "", w)));
      if (warnings.length) nodes.push(ul);
    });
    const version = api.CONFIG.version ? `App version: ${api.CONFIG.version}. ` : "";
    nodes.push(el("p", "", `${version}Generated ${new Date().toLocaleString()}.`));
    fill("docWarnings", ...nodes);
  }

  [renderReports, renderParams, renderWarnings].forEach((render) => {
    try {
      render();
    } catch (e) {
      console.error("[documentation]", e);
    }
  });
})();