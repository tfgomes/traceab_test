/*
  Sprint 6 shared frontend runtime.
  - PAGES: the report pages, in menu order (Pulp ... Quality) + Technical documentation (last tab).
    The menu is built from this list. Each page has a profile = prefix of its parameter IDs (u, pm, md, cv, fd, q).
  - Reports of each page: loaded from /api/config (master_config_report_columns + master_config_reports);
    REPORTS_* below are only a fallback if the configuration cannot be read.
  - Global parameter definitions: loaded from the backend (master_config_global_param);
    DEFAULT_SECTIONS below is only a fallback if that table cannot be read.
  - Shared parameters and SYNC / ASYNC mode persisted in session storage
    (SYNC = supply chain model in the backend; ASYNC = global parameters only)
  - Reusable helpers for report pages
  To add a report or change a title: edit the config tables in Databricks (no code change).
  To add a page: add it to PAGES here and to REPORT_PAGES in main.py.
*/

const PARAMS_KEY = "traceability.globalParams";
const RUNS_KEY = "traceability.runsByProfile";
const CACHE_PREFIX = "traceability.report.";
const LAST_RUN_KEY = "traceability.lastRunAt";
const SYNC_KEY = "traceability.sync";   // "1" = SYNC (supply chain model), otherwise ASYNC

const PAGE_CONVERTING = "converting";
const PAGE_PAPERMAKING = "papermaking";
const PAGE_FINISHED = "finisheddeliveries";

// Fallback list (the real one comes from master_config_global_param.PossibleValues)
const MATERIAL_TYPES = ["HALB", "ROH", "ZFIN", "ZADN", "ZVERP", "ZCRP"];

// Menu order = page position in master_config_reports. id = parameter ID prefix (profile).
const PAGES = [
  { id: "u", page: "pulp", label: "Pulp" },
  { id: "pm", page: PAGE_PAPERMAKING, label: "Papermaking" },
  { id: "md", page: "mrdeliveries", label: "MR deliveries" },
  { id: "cv", page: PAGE_CONVERTING, label: "Converting" },
  { id: "fd", page: PAGE_FINISHED, label: "Finished goods deliveries" },
  { id: "q", page: "quality", label: "Quality" },
];
const DOCUMENTATION_PAGE = { page: "documentation", label: "Technical documentation" };

const PROFILE_TABS = PAGES.map((p) => ({ id: p.id, label: p.label, title: `${p.label} parameters` }));
const PROFILE_TO_PAGE = Object.fromEntries(PAGES.map((p) => [p.id, p.page]));
const PAGE_TO_PROFILE = Object.fromEntries(PAGES.map((p) => [p.page, p.id]));

// ---------- built-in fallback parameter definitions (used only if the table is unavailable) ----------
const DEFAULT_SECTIONS = [
  {
    profile: "pm",
    badge: "PM",
    title: "Papermaking Parameters",
    sections: [
      {
        key: "pm_production",
        title: "Paper machine production",
        fields: [
          { key: "plant_code_name", label: "Plant", type: "select", required: true, source: "/api/params/plants" },
          { key: "pm_line", label: "PM Production line", type: "multiselect", required: true, source: "/api/params/pm-lines", dependsOn: "plant_code_name" },
          { key: "pm_material_id", label: "PM Produced Material ID", type: "multi" },
          { key: "pm_order_number", label: "PM Order number", type: "multi" },
          { key: "pm_reel_batch_id", label: "PM Produced Batch ID", type: "multi" },
          { key: "pm_produced_sscc", label: "PM Produced SSCC", type: "multi" },
          { key: "pm_prod_date_from", label: "PM Production Date FROM", type: "date", row: "pm_from" },
          { key: "pm_prod_time_from", label: "PM Production Time FROM", type: "time", row: "pm_from" },
          { key: "pm_prod_date_to", label: "PM Production Date TO", type: "date", row: "pm_to" },
          { key: "pm_prod_time_to", label: "PM Production Time TO", type: "time", row: "pm_to" },
        ],
      },
      {
        key: "cmb_production",
        title: "Combiner production",
        fields: [
          { key: "cmb_plant_code_name", label: "Plant", type: "select", required: true, source: "/api/params/plants" },
          { key: "cmb_line", label: "Combiner Production Line", type: "multiselect", required: true, source: "/api/params/cmb-lines", dependsOn: "cmb_plant_code_name" },
          { key: "cmb_material_id", label: "Combiner Produced Material ID", type: "multi" },
          { key: "cmb_order_number", label: "Combiner Order Number", type: "multi" },
          { key: "cmb_reel_batch_id", label: "Combiner Produced Batch ID", type: "multi" },
          { key: "cmb_produced_sscc", label: "Combiner Produced SSCC", type: "multi" },
          { key: "cmb_prod_date_from", label: "CMB Production Date FROM", type: "date", row: "cmb_from" },
          { key: "cmb_prod_time_from", label: "CMB Production Time FROM", type: "time", row: "cmb_from" },
          { key: "cmb_prod_date_to", label: "CMB Production Date TO", type: "date", row: "cmb_to" },
          { key: "cmb_prod_time_to", label: "CMB Production Time TO", type: "time", row: "cmb_to" },
        ],
      },
    ],
  },
  {
    profile: "cv",
    badge: "CV",
    title: "Converting Parameters",
    sections: [
      {
        key: "raw_consumption",
        title: "Raw material consumptions",
        fields: [
          { key: "plant_code_name", label: "Plant", type: "select", required: true, source: "/api/params/plants" },
          { key: "converting_production_line", label: "Production Line", type: "multiselect", required: true, source: "/api/params/cv-lines", dependsOn: "plant_code_name" },
          { key: "consumed_material_type_id", label: "Consumed Material Type", type: "enum-multi", allowed: MATERIAL_TYPES },
          { key: "consumed_material_id", label: "Consumed Material ID", type: "multi" },
          { key: "consumed_batch_id", label: "Consumed Batch ID", type: "multi" },
          { key: "consumed_date_from", label: "Consumption Date FROM", type: "date", row: "cons_from" },
          { key: "consumed_time_from", label: "Consumption Time FROM", type: "time", row: "cons_from" },
          { key: "consumed_date_to", label: "Consumption Date TO", type: "date", row: "cons_to" },
          { key: "consumed_time_to", label: "Consumption Time TO", type: "time", row: "cons_to" },
          { key: "consumed_sscc", label: "Consumed SSCC", type: "multi" },
        ],
      },
      {
        key: "fg_production",
        title: "Finished good production",
        fields: [
          { key: "zfin_material_id", label: "Produced Material ID", type: "multi" },
          { key: "zfin_order", label: "Order Number", type: "multi" },
          { key: "production_date_from", label: "Production Date FROM", type: "date", row: "prod_from" },
          { key: "production_time_from", label: "Production Time FROM", type: "time", row: "prod_from" },
          { key: "production_date_to", label: "Production Date TO", type: "date", row: "prod_to" },
          { key: "production_time_to", label: "Production Time TO", type: "time", row: "prod_to" },
          { key: "zfin_sscc", label: "Produced SSCC", type: "multi" },
          { key: "zfin_batch_id", label: "Produced Batch", type: "multi" },
        ],
      },
    ],
  },
];

// Live definitions: starts as the fallback and is replaced IN PLACE by loadDefinitions().
// Always wait for `ready` before reading SECTIONS.
const SECTIONS = JSON.parse(JSON.stringify(DEFAULT_SECTIONS));
const definitionState = { source: "default", warnings: [], error: null };

async function loadDefinitions() {
  try {
    const response = await fetch("/api/params/definitions");
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `HTTP ${response.status}`);
    if (!Array.isArray(data.profiles) || !data.profiles.length) throw new Error("No parameter definitions returned.");

    SECTIONS.length = 0;
    SECTIONS.push(...data.profiles);
    definitionState.source = "table";
    definitionState.warnings = data.warnings || [];
    definitionState.warnings.forEach((w) => console.warn("[params config]", w));
  } catch (e) {
    definitionState.error = e.message || String(e);   // keep the built-in fallback
    console.warn("[params config] using built-in definitions:", definitionState.error);
  }
}

// Report configuration (/api/config): reports of every page, titles, master/slave, supply chain flag.
const CONFIG = { reports: [], warnings: [], error: null };

async function loadConfig() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `HTTP ${response.status}`);
    CONFIG.reports = data.reports || [];
    CONFIG.warnings = data.warnings || [];
    CONFIG.version = data.version;
    CONFIG.warnings.forEach((w) => console.warn("[report config]", w));

    // Replace the fallback lists IN PLACE, sorted by report number (u-1, u-2, ...).
    PAGES.forEach((p) => {
      const list = CONFIG.reports
        .filter((r) => r.page === p.page)
        .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.section).localeCompare(String(b.section)))
        .map((r) => ({ id: r.id, badge: r.badge || String(r.section).toUpperCase(), label: r.title }));
      if (!REPORTS_BY_PROFILE[p.id]) REPORTS_BY_PROFILE[p.id] = [];
      if (list.length || CONFIG.reports.length) REPORTS_BY_PROFILE[p.id].splice(0, Infinity, ...list);
    });
  } catch (e) {
    CONFIG.error = e.message || String(e);
    console.warn("[report config] using built-in report lists:", CONFIG.error);
  }
}

const ready = Promise.all([loadDefinitions(), loadConfig()]);   // never rejects

// App/user information (/api/about): footer text and admin flag (SQL button). Never rejects.
const about = fetch("/api/about", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : {}))
  .catch(() => ({}));

// Report lists: single source of truth for report cards
// (id = backend report id, badge = number shown in the circle: P = papermaking, C = converting).
const REPORTS_CONVERTING = [
  { id: "summary", badge: "C1", label: "Material consumption summary" },
  { id: "details", badge: "C2", label: "Material consumption batches and handling units" },
  { id: "orders", badge: "C3", label: "Production Orders and Batches" },
  { id: "pallets", badge: "C4", label: "Produced Handling Units" },
];

const REPORTS_PAPERMAKING = [
  { id: "pm_report_1", badge: "P1", label: "Raw material consumption" },
  { id: "pm_report_3", badge: "P2", label: "Paper machine production order summary" },
  { id: "pm_report_4", badge: "P3", label: "Paper machine production batch details" },
  { id: "cmb_summary", badge: "P4", label: "Combiner production order summary" },
  { id: "cmb_report_2", badge: "P5", label: "Combiner production batch details" },
];

const REPORTS_FINISHED = [
  { id: "fd1", badge: "FD-1", label: "Delivery summary" },
  { id: "fd2", badge: "FD-2", label: "Handling units deliveries" },
];

const REPORTS_BY_PROFILE = {
  u: [],
  pm: REPORTS_PAPERMAKING,
  md: [],
  cv: REPORTS_CONVERTING,
  fd: REPORTS_FINISHED,
  q: [],
};

function readJson(key, fallback) {
  try {
    const v = JSON.parse(sessionStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  sessionStorage.setItem(key, JSON.stringify(value));
}

function getGlobalParams() { return readJson(PARAMS_KEY, null); }
function saveGlobalParams(params) { writeJson(PARAMS_KEY, params || {}); }
function clearGlobalParams() {
  sessionStorage.removeItem(PARAMS_KEY);
  clearAllRuns();
  clearReportCaches();
  clearLastRunAt();
  clearSync();
}

function getRunsByProfile() { return readJson(RUNS_KEY, {}); }
function getRunId(profile = null) {
  if (!profile) return null;
  return getRunsByProfile()[profile] || null;
}
function setRunId(profile, runId) {
  const runs = getRunsByProfile();
  runs[profile] = runId;
  writeJson(RUNS_KEY, runs);
}
function clearRunId(profile) {
  const runs = getRunsByProfile();
  delete runs[profile];
  writeJson(RUNS_KEY, runs);
}
function clearAllRuns() { sessionStorage.removeItem(RUNS_KEY); }

function getPageKey(pageName) { return `${CACHE_PREFIX}${pageName}.`; }
function clearReportCaches(pageName = null) {
  const prefix = pageName ? getPageKey(pageName) : CACHE_PREFIX;
  Object.keys(sessionStorage).filter(k => k.startsWith(prefix)).forEach(k => sessionStorage.removeItem(k));
}
function loadReportCache(reportId, pageName) { return readJson(getPageKey(pageName) + reportId, null); }
function saveReportCache(reportId, value, pageName) { writeJson(getPageKey(pageName) + reportId, value); }

sessionStorage.removeItem("traceability.mode");   // left over from Sprint 4 (SYNC + UP/DOWN toolbar)

// Mode chosen in the toolbar (ASYNC by default). A run uses the mode saved with its parameters,
// so paging/export keep the run's mode even if the switch was changed afterwards.
function getSync() { return sessionStorage.getItem(SYNC_KEY) === "1"; }
function setSync(on) { sessionStorage.setItem(SYNC_KEY, on ? "1" : "0"); }
function clearSync() { sessionStorage.removeItem(SYNC_KEY); }
function runSync() { return Boolean(getGlobalParams()?.sync); }

function setLastRunAt(valueIso) {
  if (!valueIso) return;
  sessionStorage.setItem(LAST_RUN_KEY, valueIso);
}
function getLastRunAt() { return sessionStorage.getItem(LAST_RUN_KEY) || null; }
function clearLastRunAt() { sessionStorage.removeItem(LAST_RUN_KEY); }

function formatRunTimestamp(iso) {
  if (!iso) return "Last run: -";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return `Last run: ${iso}`;
  return `Last run: ${d.toLocaleString()}`;
}

async function startRun() {
  const response = await fetch("/api/converting/runs", { method: "POST" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || `Could not start run (HTTP ${response.status}).`);
  return data.run_id;
}
async function stopRun(runId) {
  if (!runId) return null;
  const response = await fetch(`/api/converting/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Cancellation failed.");
  return data;
}
async function fetchReport(pageName, report, params, runId, limit, offset) {
  const base = `/api/${pageName}`;
  try {
    const response = await fetch(`${base}/${report.id}/data`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        run_id: runId,
        params,
        limit,
        offset,
        sync: runSync(),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return { success: false, error: data.detail || `HTTP ${response.status}` };
    return data;
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
async function exportReport(pageName, report, params, runId) {
  const base = `/api/${pageName}`;
  return fetch(`${base}/export/${report.id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      run_id: runId,
      params,
      limit: 10,
      offset: 0,
      sync: runSync(),
    }),
  });
}

function setStatus(id, kind, message) {
  const node = document.getElementById(id);
  if (!node) return;
  node.className = `status ${kind}`;
  node.textContent = message;
}
function renderTable(head, body, columns, rows) {
  head.replaceChildren();
  body.replaceChildren();

  const tr = document.createElement("tr");
  columns.forEach(col => {
    const th = document.createElement("th");
    th.textContent = col;
    tr.appendChild(th);
  });
  head.appendChild(tr);

  if (!rows.length) {
    const r = document.createElement("tr");
    const c = document.createElement("td");
    c.colSpan = Math.max(1, columns.length);
    c.textContent = "No records found";
    r.appendChild(c);
    body.appendChild(r);
    return;
  }

  rows.forEach(values => {
    const r = document.createElement("tr");
    values.forEach(v => {
      const c = document.createElement("td");
      c.textContent = v == null ? "" : String(v);
      r.appendChild(c);
    });
    body.appendChild(r);
  });
}

window.TraceabilityPhaseB = {
  PAGE_CONVERTING,
  PAGE_PAPERMAKING,
  PAGE_FINISHED,
  PAGES,
  DOCUMENTATION_PAGE,
  PROFILE_TABS,
  PROFILE_TO_PAGE,
  PAGE_TO_PROFILE,
  SECTIONS,
  CONFIG,
  REPORTS_CONVERTING,
  REPORTS_PAPERMAKING,
  REPORTS_FINISHED,
  REPORTS_BY_PROFILE,
  MATERIAL_TYPES,

  ready,
  about,
  definitionState,

  getGlobalParams,
  saveGlobalParams,
  clearGlobalParams,

  getRunId,
  setRunId,
  clearRunId,
  clearAllRuns,

  clearReportCaches,
  loadReportCache,
  saveReportCache,

  setLastRunAt,
  getLastRunAt,
  clearLastRunAt,
  formatRunTimestamp,

  getSync,
  setSync,

  startRun,
  stopRun,
  fetchReport,
  exportReport,

  setStatus,
  renderTable,
};

// ---------- menu + page identity follow the URL (one template serves every report page) ----------
(function fixPageIdentity() {
  if (!document.body) return;
  const slug = location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  const page = PAGES.find((p) => p.page === slug) || (slug === DOCUMENTATION_PAGE.page ? DOCUMENTATION_PAGE : null);

  const nav = document.querySelector(".page-nav");
  if (nav) {
    nav.replaceChildren(...[...PAGES, DOCUMENTATION_PAGE].map((p) => {
      const a = document.createElement("a");
      a.href = `/${p.page}`;
      a.textContent = p.label;
      if (p === DOCUMENTATION_PAGE) a.className = "nav-doc";
      if (p.page === slug) { a.classList.add("active"); a.setAttribute("aria-current", "page"); }
      return a;
    }));
  }
  if (!page) return;

  if (page.id) document.body.dataset.reportProfile = page.id;
  document.title = `Traceability APP - DEV - ${page.label}`;
  const subtitle = document.querySelector("header p");
  if (subtitle) subtitle.textContent = page.label;
})();
function renderFooter() {
  const host = document.querySelector("header");
  if (!host || document.getElementById("appInfo")) return;

  const box = document.createElement("div");
  box.id = "appInfo";
  box.className = "app-info";
  host.appendChild(box);

  about
    .then((a) => {
      if (!a.version) throw new Error("about unavailable");
      const lines = [
        [`${a.app || "Traceability APP"} · ${a.year || new Date().getFullYear()}`, "app-info-title"],
        [`created by ${a.created_by}`, ""],
        [`version: ${a.version}`, ""],
        [`USER ID: ${a.user_id}`, ""],
      ];
      box.replaceChildren(...lines.map(([text, cls]) => {
        const line = document.createElement("div");
        if (cls) line.className = cls;
        line.textContent = text;
        return line;
      }));
      document.getElementById("appVersion")?.remove();   // version is now part of the info block
    })
    .catch(() => { box.textContent = `Traceability APP ${new Date().getFullYear()}`; });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderFooter);
else renderFooter();