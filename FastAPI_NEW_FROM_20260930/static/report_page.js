/*
  Sprint 6 report-page controller (one template, templates/report.html, for every report page)
  - Builds one card per report of the page (list, numbers and titles come from /api/config via common.js)
  - Tag per report: "Supply chain model" (follows SYNC) or "Not affected by SYNC" (isSCconnected empty)
  - Renders first-page results cached by params_panel.js (Run Query)
  - Supports refresh, pagination, rows-per-page, copy to clipboard and XLSX export
  - "i" button per report: description from master_config_reports.info (via /api/config)
  - "SQL" button per report (admins only, see ADMIN_USERS in config.py): the query sent to Databricks
    for the last load of the report, ready to copy into a Databricks SQL editor
  To add or rename a report: edit master_config_report_columns / master_config_reports in Databricks.
*/

(async () => {
  "use strict";

  const UI_VERSION = "sprint6-ui-1";   // must match params_panel.js (cache compatibility)
  const DEFAULT_PAGE_SIZE = 10;
  const PAGE_SIZES = [10, 25, 50, 100];

  const api = window.TraceabilityPhaseB;
  const profile = document.body?.dataset?.reportProfile;   // u | pm | md | cv | fd | q
  const host = document.getElementById("reports");
  const errorNode = document.getElementById("pageError");

  // ---------- helpers ----------
  function fail(msg) {
    if (errorNode) {
      errorNode.className = "status err";
      errorNode.textContent = msg;
    }
    console.error("[report_page]", msg);
  }

  function make(tag, className = "", text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const deepClone = (v) => JSON.parse(JSON.stringify(v));

  function detailMessage(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map((x) => x?.msg || JSON.stringify(x)).join("; ");
    return value ? JSON.stringify(value) : "";
  }

  // "i" button: hover shows the description, click keeps it open (click again or outside to close).
  function makeInfoButton(text) {
    const wrap = make("span", "report-info");
    const button = make("button", "report-info-btn", "i");
    button.type = "button";
    const message = text || "No description available yet.";
    button.setAttribute("aria-label", "About this report");
    button.setAttribute("aria-expanded", "false");
    const pop = make("div", "report-info-pop", message);
    pop.setAttribute("role", "tooltip");
    button.onclick = (e) => {
      e.stopPropagation();
      const open = !wrap.classList.contains("open");
      document.querySelectorAll(".report-info.open").forEach((w) => w.classList.remove("open"));
      wrap.classList.toggle("open", open);
      button.setAttribute("aria-expanded", String(open));
    };
    wrap.append(button, pop);
    return wrap;
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".report-info")) {
      document.querySelectorAll(".report-info.open").forEach((w) => w.classList.remove("open"));
    }
  });

  // "SQL" button (admins only): opens a window with the queries of the last load of the report.
  let sqlModal = null;
  function openSqlModal(title, debug) {
    if (!sqlModal) {
      sqlModal = make("div", "sql-modal");
      sqlModal.setAttribute("role", "dialog");
      sqlModal.setAttribute("aria-modal", "true");
      sqlModal.onclick = (e) => { if (e.target === sqlModal) sqlModal.classList.remove("open"); };
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") sqlModal.classList.remove("open"); });
      document.body.appendChild(sqlModal);
    }

    const box = make("div", "sql-modal-box");
    const head = make("div", "sql-modal-head");
    const close = make("button", "btn-small", "Close");
    close.type = "button";
    close.onclick = () => sqlModal.classList.remove("open");
    head.append(make("h3", "", `${title} - SQL (${debug?.mode || "-"})`), close);
    box.appendChild(head);

    const blocks = [
      ["Supply chain model query (v_chains, once per run)", debug?.supply_chain_sql],
      ["Report query", debug?.sql],
    ].filter(([, sql]) => sql);

    if (!blocks.length) {
      box.appendChild(make("p", "sql-modal-empty", "No query yet. Click Run Query or Refresh to load the report."));
    }
    blocks.forEach(([label, sql]) => {
      const block = make("div", "sql-block");
      const bar = make("div", "sql-block-head");
      const copy = make("button", "btn-small", "Copy SQL");
      copy.type = "button";
      copy.onclick = async () => {
        const ok = await copyText(sql);
        copy.textContent = ok ? "Copied" : "Copy failed";
        setTimeout(() => { copy.textContent = "Copy SQL"; }, 1200);
      };
      bar.append(make("span", "sql-block-title", label), copy);
      block.append(bar, make("pre", "sql-code", sql));
      box.appendChild(block);
    });

    sqlModal.replaceChildren(box);
    sqlModal.classList.add("open");
  }

  function makeSqlButton(title, getDebug) {
    const button = make("button", "report-sql-btn", "SQL");
    button.type = "button";
    button.title = "Show the SQL query of this report (admins only)";
    button.onclick = (e) => { e.stopPropagation(); openSqlModal(title, getDebug()); };
    return button;
  }

  // ---------- init checks ----------
  if (!api) return fail("Init failed: common.js missing.");

  if (!host) return fail("Init failed: #reports not found.");

  await api.ready;   // parameter definitions (SECTIONS) and report configuration are loaded

  // Report lists come from /api/config (common.js); map them to the card format used here.
  const REPORTS = {};
  Object.entries(api.REPORTS_BY_PROFILE || {}).forEach(([key, list]) => {
    REPORTS[key] = list.map((r) => ({ id: r.id, number: r.badge, title: r.label }));
  });

  if (!profile || !REPORTS[profile]) return fail("Init failed: invalid page profile.");
  if (!REPORTS[profile].length) {
    const msg = api.CONFIG.error
      ? `Report configuration unavailable: ${api.CONFIG.error}`
      : "No reports configured for this page yet (master_config_report_columns).";
    host.append(make("div", "status ok", msg));
  }

  const pageName = api.PROFILE_TO_PAGE[profile];
  const runId = api.getRunId(profile);
  const globals = api.getGlobalParams() || {};
  const snapshot = globals.byProfile?.[profile] || null;   // parameters pinned by the last Run Query

  // ---------- parameters ----------
  /*
    Build the request params from the saved snapshot.
    Every field defined in SECTIONS gets a default, so new parameters need no change here:
    multi-value fields -> {values: []}, others -> null.
  */
  const MULTI_TYPES = new Set(["multi", "multiselect", "enum-multi"]);

  function buildParams(saved) {
    const p = saved || {};
    const out = { active_profile: `${profile}_prod` };
    api.SECTIONS.forEach((group) =>
      group.sections.forEach((section) =>
        section.fields.forEach((f) => {
          if (f.key in out) return;
          out[f.key] = MULTI_TYPES.has(f.type) ? p[f.key] || { values: [] } : p[f.key] || null;
        })
      )
    );
    return out;
  }

  const params = buildParams(snapshot);

  // View name, master/slave role and description per report, from /api/config (fail-soft).
  const reportInfo = {};
  (api.CONFIG.reports || []).forEach((r) => { reportInfo[`${r.page}:${r.id}`] = r; });

  const currentRunStillValid = () => Boolean(runId && api.getRunId(profile) === runId);

  // Admins see the SQL button (the backend sends the SQL only to admins anyway).
  const isAdmin = Boolean((await api.about)?.is_admin);

  // ---------- clipboard ----------
  // Tab-separated text pastes cleanly into Excel, e-mails and chat tools.
  function toClipboardText(columns, rows) {
    const clean = (v) => (v == null ? "" : String(v).replace(/[\t\r\n]+/g, " "));
    const lines = [columns.map(clean).join("\t")];
    rows.forEach((row) => lines.push((row || []).map(clean).join("\t")));
    return lines.join("\n");
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for browsers/iframes where the async clipboard API is blocked.
      const area = make("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
      return ok;
    }
  }

  // ---------- collapse / expand ----------
  // The +/- button hides everything below the report title; the choice is kept for the browser session.
  function addCollapse(card, heading, key) {
    const storeKey = `traceability.collapsed.${pageName}.${key}`;
    const button = make("button", "collapse-toggle");
    button.type = "button";

    const apply = (collapsed) => {
      card.classList.toggle("collapsed", collapsed);
      // inline style as well, so collapsing works even if an older stylesheet is cached
      Array.from(card.children).forEach((child) => {
        if (child !== heading) child.style.display = collapsed ? "none" : "";
      });
      button.textContent = collapsed ? "+" : "−";
      button.title = collapsed ? "Expand section" : "Collapse section";
      button.setAttribute("aria-expanded", String(!collapsed));
      card.dispatchEvent(new Event("collapsechange"));
    };

    button.onclick = () => {
      const collapsed = !card.classList.contains("collapsed");
      sessionStorage.setItem(storeKey, collapsed ? "1" : "0");
      apply(collapsed);
    };

    heading.prepend(button);
    apply(sessionStorage.getItem(storeKey) === "1");
  }

  // Static cards (if a template has any)
  document.querySelectorAll(".table-section > .report-card:not(.gp-top)").forEach((card, i) => {
    const heading = card.querySelector(".report-title");
    if (heading) addCollapse(card, heading, `static-${i}`);
  });

  // ---------- one card per report ----------
  REPORTS[profile].forEach((report) => {
    const card = make("section", "report-card");

    // title
    const info = reportInfo[`${pageName}:${report.id}`];
    if (info) card.classList.add(info.is_master ? "report-master" : "report-slave");

    const heading = make("div", "report-title");
    heading.append(
      make("span", "report-badge report-number-badge", report.number),
      make("h2", "", info?.view ? `${report.title} (${info.view})` : report.title)
    );
    if (info) {
      heading.append(make("span", `report-role ${info.is_master ? "master" : "slave"}`, info.is_master ? "Master report" : "Slave report"));
      const sc = make(
        "span",
        `report-sc ${info.sc_affected ? "sc-on" : "sc-off"}`,
        info.sc_affected ? "Supply chain model" : "Not affected by SYNC"
      );
      sc.title = info.sc_affected
        ? "With SYNC on, this report keeps only the batches connected in the supply chain model (v_chains)."
        : "This report always uses the global parameters only (isSCconnected is empty in master_config_reports).";
      heading.append(sc);
    }
    heading.append(makeInfoButton(info?.info));
    if (isAdmin) heading.append(makeSqlButton(report.title, () => cache?.debug));
    card.appendChild(heading);

    // status line
    const status = make("div", "status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    card.appendChild(status);

    // table
    const wrapper = make("div", "table-wrapper");
    const table = make("table");
    const head = make("thead");
    const body = make("tbody");
    table.append(head, body);
    wrapper.appendChild(table);
    card.appendChild(wrapper);

    // controls
    const controls = make("div", "table-controls");
    const left = make("div", "controls-left");
    const count = make("span", "record-count");
    const pageSizeWrap = make("label", "page-size-wrap", "Rows per page:");
    const pageSize = make("select");
    PAGE_SIZES.forEach((n) => pageSize.append(new Option(String(n), String(n))));
    pageSizeWrap.appendChild(pageSize);
    left.append(count, pageSizeWrap);

    const right = make("div", "pagination");
    const btnPrev = make("button", "btn-small", "<- Previous");
    const pageInfo = make("span", "page-info");
    const btnNext = make("button", "btn-small", "Next ->");
    const btnRefresh = make("button", "btn-small", "Refresh");
    const btnCopy = make("button", "btn-small", "Copy");
    const btnExport = make("button", "btn btn-export", "Export XLSX");
    [btnPrev, btnNext, btnRefresh, btnCopy, btnExport].forEach((b) => { b.type = "button"; });
    btnCopy.title = "Copy the rows shown to the clipboard (paste into Excel, e-mail or chat)";

    right.append(btnPrev, pageInfo, btnNext, btnRefresh, btnCopy, btnExport);
    controls.append(left, right);
    card.appendChild(controls);
    host.appendChild(card);
    addCollapse(card, heading, report.id);   // after all children exist, so they can be hidden

    // cached first page prepared by Run Query (ignored if from another run/profile/UI version)
    let cache = api.loadReportCache(report.id, pageName);
    if (cache?.runId !== runId || cache?.profile !== profile || cache?.uiVersion !== UI_VERSION) {
      cache = null;
    }

    let loading = false;

    function setMessage(kind, text) {
      status.className = `status ${kind}`;
      status.textContent = text;
    }

    function persistCache() {
      api.saveReportCache(report.id, cache, pageName);
    }

    function draw() {
      const success = Boolean(cache && !cache.error);
      wrapper.style.display = success && !card.classList.contains("collapsed") ? "" : "none";

      if (success) {
        api.renderTable(head, body, cache.columns || [], cache.rows || []);
        const rowCount = (cache.rows || []).length;
        count.textContent = rowCount
          ? `Showing ${cache.offset + 1}-${cache.offset + rowCount}${cache.hasMore ? "+" : ""}`
          : "Showing 0 records";
        pageInfo.textContent = `Page ${Math.floor(cache.offset / cache.limit) + 1}`;
        pageSize.value = String(cache.limit);
      } else {
        head.replaceChildren();
        body.replaceChildren();
        count.textContent = "";
        pageInfo.textContent = "";
      }

      const enabled = currentRunStillValid();
      btnPrev.disabled = loading || !enabled || !success || cache.offset === 0;
      btnNext.disabled = loading || !enabled || !success || !cache.hasMore;
      btnRefresh.disabled = loading || !enabled;
      pageSize.disabled = loading || !enabled;
      btnCopy.disabled = loading || !success || !(cache.rows || []).length;   // copying needs no live run
      btnExport.disabled = loading || !enabled || !success;
    }

    function showStateMessage() {
      if (!runId || !snapshot) {
        setMessage("ok", "Set parameters above and click Run Query.");
        return;
      }
      if (!currentRunStillValid()) {
        setMessage("err", "A newer run exists. Click Run Query again.");
        return;
      }
      if (!cache) {
        setMessage("ok", "No cached result. Click Refresh.");
        return;
      }
      if (cache.error) {
        setMessage("err", cache.error);
        return;
      }
      if (!(cache.rows || []).length) {
        setMessage("ok", "No records matched.");
        return;
      }

      status.className = "status";
      status.textContent = "";
    }

    // Fetch one page from the backend and cache it (used by refresh, paging and page-size change).
    async function load(offset, limit) {
      if (loading || !currentRunStillValid()) return;
      loading = true;
      draw();

      setMessage("loading", "Loading report...");

      try {
        const data = await api.fetchReport(pageName, report, deepClone(params), runId, limit, offset);
        if (!currentRunStillValid()) throw new Error("A newer run exists. Reload this page.");

        cache = {
          uiVersion: UI_VERSION,
          runId,
          profile,
          offset,
          limit,
        };
        if (data.debug) cache.debug = data.debug;   // admin only: SQL sent to Databricks

        if (!data.success) {
          cache.error = detailMessage(data.error) || "The report could not be generated.";
          cache.missing = Boolean(data.missing);
          cache.cancelled = Boolean(data.cancelled);
        } else {
          cache.columns = data.columns || [];
          cache.rows = data.rows || [];
          cache.hasMore = Boolean(data.has_more);
        }

        persistCache();
        showStateMessage();
      } catch (e) {
        setMessage("err", e.message || String(e));
      } finally {
        loading = false;
        draw();
      }
    }

    // ---------- events ----------
    const currentLimit = () => Number(pageSize.value) || DEFAULT_PAGE_SIZE;

    btnRefresh.onclick = () => load(0, currentLimit());
    pageSize.onchange = () => load(0, currentLimit());

    btnPrev.onclick = () => {
      if (!cache || cache.error) return;
      load(Math.max(0, cache.offset - cache.limit), cache.limit);
    };

    btnNext.onclick = () => {
      if (!cache || cache.error || !cache.hasMore) return;
      load(cache.offset + cache.limit, cache.limit);
    };

    btnCopy.onclick = async () => {
      if (!cache?.rows?.length) return;
      const ok = await copyText(toClipboardText(cache.columns || [], cache.rows || []));
      if (ok) {
        const old = btnCopy.textContent;
        btnCopy.textContent = "Copied";
        setTimeout(() => { btnCopy.textContent = old; }, 1200);
      } else {
        setMessage("err", "Copy failed. Browser blocked clipboard access.");
      }
    };

    btnExport.onclick = async () => {
      if (loading || !currentRunStillValid() || !cache || cache.error) return;
      loading = true;
      draw();

      setMessage("loading", "Preparing XLSX export...");

      try {
        const response = await api.exportReport(pageName, report, deepClone(params), runId);
        if (!response.ok) {
          const errBody = await response.json().catch(() => ({}));
          throw new Error(detailMessage(errBody.detail) || `Export failed (HTTP ${response.status}).`);
        }

        const blob = await response.blob();
        if (!currentRunStillValid()) throw new Error("A newer run exists. Download discarded.");

        const url = URL.createObjectURL(blob);
        const link = make("a");
        link.href = url;
        link.download = `${pageName}_${report.id}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);

        showStateMessage();
      } catch (e) {
        setMessage("err", e.message || String(e));
      } finally {
        loading = false;
        draw();
      }
    };

    card.addEventListener("collapsechange", draw);

    // initial paint
    showStateMessage();
    draw();
  });
})();