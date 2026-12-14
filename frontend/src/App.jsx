import { useCallback, useEffect, useState } from "react";
import {
  askAnalyst,
  fetchDatasets,
  fetchPreview,
  fetchReport,
  getExportUrl,
  loadSampleDataset,
  removeDataset,
  uploadDatasetFile,
} from "./api";

const STARTER_QUESTIONS = [
  "What are the top products by revenue?",
  "Show monthly revenue trend",
  "Which region performed best?",
  "What is total revenue, orders, and profit?",
];

const ICONS = {
  upload: "M12 16V4M6 10l6-6 6 6M4 20h16",
  download: "M12 4v12M6 10l6 6 6-6M4 20h16",
  table: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M3 15h18M9 3v18",
  close: "M6 6l12 12M18 6 6 18",
  sparkle: "M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z",
  revenue: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  orders: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0",
  profit: "M3 17l6-6 4 4 8-8M14 7h7v7",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20",
  insight: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5",
  check: "M20 6 9 17l-5-5",
};

function Icon({ name, size = 18, strokeWidth = 2 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function money(val) {
  if (val === null || val === undefined) return "—";
  return `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function compactMoney(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

function niceMax(value) {
  if (value <= 0) return 4;
  const rough = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude >= rough) * magnitude;
  return step * 4;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function periodLabel(period) {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  return match ? MONTHS[Number(match[2]) - 1] ?? period : period;
}

function Sparkline({ values }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const points = values
    .map((v, i) => {
      const x = (i * 96) / (values.length - 1);
      const y = 28 - ((v - min) / (max - min || 1)) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="sparkline" width="88" height="30" viewBox="0 0 96 32" fill="none" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <i style={{ height: 7 }} />
      <i style={{ height: 12 }} />
      <i style={{ height: 17 }} />
    </span>
  );
}

export default function App() {
  const [datasets, setDatasets] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [report, setReport] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyUpload, setBusyUpload] = useState(false);
  const [error, setError] = useState("");

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState([]);
  const [tableFilter, setTableFilter] = useState("");

  const loadWorkspace = useCallback(async (preferredId = null) => {
    setLoading(true);
    setError("");
    try {
      const list = await fetchDatasets();
      setDatasets(list);
      const targetId = preferredId ?? (list[0]?.id || null);
      setActiveId(targetId);
      if (targetId) {
        const [rep, prev] = await Promise.all([
          fetchReport(targetId),
          fetchPreview(targetId, 40),
        ]);
        setReport(rep);
        setPreview(prev);
      } else {
        setReport(null);
        setPreview(null);
      }
    } catch (err) {
      setError(err.message || "Failed to load analytics workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  async function handleSelectDataset(id) {
    setActiveId(id);
    setQaHistory([]);
    setError("");
    try {
      const [rep, prev] = await Promise.all([fetchReport(id), fetchPreview(id, 40)]);
      setReport(rep);
      setPreview(prev);
    } catch (err) {
      setError(err.message || "Could not switch dataset.");
    }
  }

  async function handleLoadSample() {
    setBusyUpload(true);
    setError("");
    try {
      const created = await loadSampleDataset();
      setQaHistory([]);
      await loadWorkspace(created.id);
    } catch (err) {
      setError(err.message || "Could not load sample dataset.");
    } finally {
      setBusyUpload(false);
    }
  }

  async function handleFileUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusyUpload(true);
    setError("");
    try {
      const created = await uploadDatasetFile(file);
      setQaHistory([]);
      await loadWorkspace(created.id);
    } catch (err) {
      setError(err.message || "Upload failed.");
    } finally {
      setBusyUpload(false);
      event.target.value = "";
    }
  }

  async function handleDelete(id) {
    try {
      await removeDataset(id);
      setQaHistory([]);
      await loadWorkspace(null);
    } catch (err) {
      setError(err.message || "Delete failed.");
    }
  }

  async function submitQuestion(text) {
    const q = (text ?? question).trim();
    if (!q || !activeId) return;
    setAsking(true);
    setError("");
    try {
      const answer = await askAnalyst(activeId, q);
      setQaHistory((prev) => [answer, ...prev]);
      if (!text) setQuestion("");
    } catch (err) {
      setError(err.message || "Could not run AI analysis.");
    } finally {
      setAsking(false);
    }
  }

  const cr = report?.dataset?.cleaning_report;
  const kpis = report?.kpis;
  const trend = report?.trend || [];
  const trendValues = trend.map((t) => t.value);
  const chartMax = niceMax(Math.max(0, ...trendValues));
  const peakValue = Math.max(0, ...trendValues);
  const maxCat = Math.max(1, ...(report?.by_category?.map((c) => c.value) || [1]));
  const maxReg = Math.max(1, ...(report?.by_region?.map((r) => r.value) || [1]));
  const totalRegion = (report?.by_region || []).reduce((sum, r) => sum + r.value, 0) || 1;
  const totalCategory = (report?.by_category || []).reduce((sum, c) => sum + c.value, 0) || 1;

  const filteredRows = (preview?.rows || []).filter((row) => {
    if (!tableFilter.trim()) return true;
    const needle = tableFilter.toLowerCase();
    return Object.values(row).some((v) => String(v).toLowerCase().includes(needle));
  });

  const hygieneSteps = cr
    ? [
        { label: "Raw rows read", value: cr.raw_rows, tone: "neutral" },
        { label: "Duplicates removed", value: cr.duplicates_removed, tone: "warn" },
        { label: "Empty rows dropped", value: cr.empty_rows_removed, tone: "warn" },
        { label: "Currency cells fixed", value: cr.currency_cells_normalized, tone: "info" },
        { label: "Clean rows saved", value: cr.cleaned_rows, tone: "done" },
      ]
    : [];

  return (
    <div className="ml-shell">
      <aside className="ml-sidebar">
        <div className="ml-brand">
          <BrandMark />
          <div>
            <strong>MetricLens AI</strong>
            <span>Reporting studio</span>
          </div>
        </div>

        <label className={`ml-dropzone${busyUpload ? " is-busy" : ""}`}>
          <span className="ml-dropzone__icon">
            <Icon name="upload" />
          </span>
          <span className="ml-dropzone__title">
            {busyUpload ? "Processing…" : "Upload spreadsheet"}
          </span>
          <span className="ml-dropzone__hint">CSV, XLSX or XLS</span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileUpload}
            disabled={busyUpload}
            hidden
          />
        </label>
        <button
          type="button"
          className="btn btn-sidebar"
          onClick={handleLoadSample}
          disabled={busyUpload}
        >
          Load sample sales data
        </button>

        <div className="ml-ds-section">
          <span className="ml-label">Datasets ({datasets.length})</span>
          <div className="ml-ds-list">
            {datasets.length === 0 ? (
              <p className="ml-ds-empty">Upload a spreadsheet or load the sample data to start.</p>
            ) : (
              datasets.map((ds) => (
                <div
                  key={ds.id}
                  className={`ml-ds-item${ds.id === activeId ? " active" : ""}`}
                >
                  <button
                    type="button"
                    className="ml-ds-btn"
                    onClick={() => handleSelectDataset(ds.id)}
                  >
                    <Icon name="table" />
                    <span>
                      <strong>{ds.name}</strong>
                      <small>{ds.row_count} cleaned rows</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ml-del-btn"
                    title="Delete dataset"
                    aria-label={`Delete ${ds.name}`}
                    onClick={() => handleDelete(ds.id)}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <p className="ml-sidebar__foot">Data stays in your local SQL workspace.</p>
      </aside>

      <div className="ml-main">
        <header className="ml-topbar">
          <div className="ml-crumbs">
            Datasets <span>/</span> <b>{report ? report.dataset.name : "Overview"}</b>
          </div>
          {report ? (
            <a
              className="btn btn-outline"
              href={getExportUrl(report.dataset.id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="download" size={16} />
              Export cleaned CSV
            </a>
          ) : null}
        </header>

        <main className="ml-content">
          {error ? <p className="alert alert--error">{error}</p> : null}

          {loading ? (
            <div className="card ml-loading">
              <span className="spinner" aria-hidden="true" />
              Loading analytics workspace…
            </div>
          ) : !report ? (
            <section className="ml-hero ml-hero--empty">
              <div className="ml-hero__grid" aria-hidden="true" />
              <div className="ml-hero__glow" aria-hidden="true" />
              <div className="ml-hero__body">
                <span className="pill pill--dark">Excel &amp; CSV automation + AI SQL</span>
                <h1>Turn messy spreadsheets into executive reports in seconds.</h1>
                <p>
                  Load the sample sales file (164 rows with injected duplicates, blank rows, mixed dates and
                  currency strings) or upload your own <code>.csv</code> / <code>.xlsx</code> file. MetricLens
                  cleans it, stores it as a SQL table and builds the report for you.
                </p>
                <div className="ml-hero__actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg"
                    onClick={handleLoadSample}
                    disabled={busyUpload}
                  >
                    {busyUpload ? "Cleaning dataset…" : "Try with sample sales data"}
                  </button>
                  <label className="btn btn-ghost-dark btn-lg">
                    <Icon name="upload" size={16} />
                    Upload a file
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleFileUpload}
                      disabled={busyUpload}
                      hidden
                    />
                  </label>
                </div>
              </div>
            </section>
          ) : (
            <>
              <section className="ml-hero">
                <div className="ml-hero__grid" aria-hidden="true" />
                <div className="ml-hero__glow" aria-hidden="true" />
                <div className="ml-hero__body">
                  <div className="ml-hero__chips">
                    <span className="pill pill--teal">
                      <Icon name="check" size={12} strokeWidth={3} />
                      Cleaned automatically
                    </span>
                    <span className="pill pill--dark mono">
                      {report.dataset.filename} → {report.dataset.table_name}
                    </span>
                  </div>
                  <h1>{report.dataset.name}</h1>
                  <p>
                    Generated from {cr.raw_rows} raw spreadsheet rows · {cr.cleaned_rows} clean rows stored in SQL
                  </p>
                </div>
                <div className="ml-steps">
                  {hygieneSteps.map((step, idx) => (
                    <div className="ml-step" key={step.label}>
                      <span className={`ml-step__label ml-step--${step.tone}`}>
                        <i>{idx + 1}</i>
                        {step.label}
                      </span>
                      <strong>{step.value}</strong>
                    </div>
                  ))}
                </div>
              </section>

              <section className="kpi-grid">
                <div className="card kpi-card">
                  <div className="kpi-card__top">
                    <span className="icon-tile icon-tile--teal"><Icon name="revenue" /></span>
                    <Sparkline values={trendValues} />
                  </div>
                  <span className="kpi-card__label">Total revenue</span>
                  <strong>{money(kpis.total_revenue)}</strong>
                  <small>{kpis.total_units} total units</small>
                </div>
                <div className="card kpi-card">
                  <div className="kpi-card__top">
                    <span className="icon-tile icon-tile--blue"><Icon name="orders" /></span>
                  </div>
                  <span className="kpi-card__label">Cleaned records</span>
                  <strong>{kpis.total_records}</strong>
                  <small>Avg {money(kpis.avg_order_value)} / order</small>
                </div>
                <div className="card kpi-card">
                  <div className="kpi-card__top">
                    <span className="icon-tile icon-tile--green"><Icon name="profit" /></span>
                  </div>
                  <span className="kpi-card__label">
                    {kpis.total_profit !== null ? "Gross profit" : "Top category"}
                  </span>
                  <strong>
                    {kpis.total_profit !== null ? money(kpis.total_profit) : kpis.top_category}
                  </strong>
                  <small>
                    {kpis.margin_pct !== null ? `${kpis.margin_pct}% gross margin` : "Highest revenue share"}
                  </small>
                </div>
                <div className="card kpi-card">
                  <div className="kpi-card__top">
                    <span className="icon-tile icon-tile--violet"><Icon name="globe" /></span>
                  </div>
                  <span className="kpi-card__label">Top region</span>
                  <strong>{kpis.top_region}</strong>
                  <small>Category leader: {kpis.top_category}</small>
                </div>
              </section>

              <section className="row row--charts">
                <div className="card panel">
                  <div className="panel-head">
                    <div>
                      <h2>Revenue trend</h2>
                      <p>Monthly revenue across {trend.length} period{trend.length === 1 ? "" : "s"}</p>
                    </div>
                    <div className="panel-head__stat">
                      <strong>{compactMoney(peakValue)}</strong>
                      <span>best period</span>
                    </div>
                  </div>
                  {trend.length === 0 ? (
                    <p className="muted">No date column detected for trend charting.</p>
                  ) : (
                    <div className="chart">
                      <div className="chart__axis" aria-hidden="true">
                        {[1, 0.75, 0.5, 0.25, 0].map((f) => (
                          <span key={f}>{compactMoney(chartMax * f)}</span>
                        ))}
                      </div>
                      <div className="chart__body">
                        <div className="chart__plot">
                          {trend.map((pt) => (
                            <div
                              className="chart__col"
                              key={pt.period}
                              title={`${pt.period}: ${money(pt.value)}`}
                            >
                              <span className="chart__value">{compactMoney(pt.value)}</span>
                              <div
                                className={`chart__bar${pt.value === peakValue ? " is-peak" : ""}`}
                                style={{ height: `${Math.max(2, (pt.value / chartMax) * 100)}%` }}
                              />
                            </div>
                          ))}
                        </div>
                        <div className="chart__labels">
                          {trend.map((pt) => (
                            <span key={pt.period}>{periodLabel(pt.period)}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="card panel">
                  <div className="panel-head">
                    <div>
                      <h2>Category &amp; region mix</h2>
                      <p>Share of total revenue</p>
                    </div>
                  </div>
                  <div className="mix">
                    <span className="ml-label ml-label--dark">Top categories</span>
                    {report.by_category.map((c) => (
                      <div className="h-row" key={c.label}>
                        <div className="h-row__top">
                          <span>{c.label}</span>
                          <span>
                            <b>{money(c.value)}</b>
                            <em>{Math.round((c.value / totalCategory) * 100)}%</em>
                          </span>
                        </div>
                        <div className="h-track">
                          <div className="h-fill" style={{ width: `${(c.value / maxCat) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                    <span className="ml-label ml-label--dark ml-label--spaced">Top regions</span>
                    {report.by_region.map((r) => (
                      <div className="h-row" key={r.label}>
                        <div className="h-row__top">
                          <span>{r.label}</span>
                          <span>
                            <b>{money(r.value)}</b>
                            <em>{Math.round((r.value / totalRegion) * 100)}%</em>
                          </span>
                        </div>
                        <div className="h-track">
                          <div className="h-fill h-fill--alt" style={{ width: `${(r.value / maxReg) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section className="row row--ai">
                <div className="card panel ai-panel">
                  <div className="panel-head">
                    <div className="panel-head__title">
                      <span className="icon-tile icon-tile--teal-strong"><Icon name="sparkle" /></span>
                      <div>
                        <h2>AI data analyst</h2>
                        <p>Ask in plain English. Runs read-only SQL on this dataset.</p>
                      </div>
                    </div>
                    <span className="pill pill--teal-soft">NL → SQL</span>
                  </div>
                  <div className="starter-chips">
                    {STARTER_QUESTIONS.map((sq) => (
                      <button
                        type="button"
                        key={sq}
                        className="chip"
                        onClick={() => submitQuestion(sq)}
                        disabled={asking}
                      >
                        {sq}
                      </button>
                    ))}
                  </div>

                  {qaHistory.length > 0 ? (
                    <div className="qa-results">
                      {qaHistory.map((qa, i) => (
                        <div className="qa-thread" key={i}>
                          <div className="qa-question">{qa.question}</div>
                          <div className="qa-card">
                            <div className="qa-answer">
                              <p>{qa.answer}</p>
                              <span className="pill pill--neutral">{qa.provider}</span>
                            </div>
                            <pre className="qa-sql">{qa.sql}</pre>
                            {qa.rows.length > 0 ? (
                              <div className="table-wrap">
                                <table className="data-table data-table--compact">
                                  <thead>
                                    <tr>
                                      {qa.columns.map((col) => (
                                        <th key={col}>{col}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {qa.rows.slice(0, 6).map((r, rIdx) => (
                                      <tr key={rIdx}>
                                        {qa.columns.map((col) => (
                                          <td key={col}>{String(r[col] ?? "")}</td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="qa-empty">
                      Pick a starter question or type your own. You’ll see the answer, the SQL that produced it and
                      the result rows.
                    </div>
                  )}

                  <form
                    className="ask-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitQuestion();
                    }}
                  >
                    <input
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask anything about this dataset…"
                      aria-label="Ask a question about this dataset"
                      required
                    />
                    <button type="submit" className="btn btn-primary" disabled={asking}>
                      {asking ? "Analyzing…" : "Ask AI"}
                    </button>
                  </form>
                </div>

                <div className="card panel">
                  <div className="panel-head">
                    <div>
                      <h2>Executive summary</h2>
                      <p>Written automatically from the cleaned data</p>
                    </div>
                  </div>
                  <ul className="insights-list">
                    {report.insights.map((item, idx) => (
                      <li key={idx}>
                        <span className="icon-tile icon-tile--sm icon-tile--amber">
                          <Icon name="insight" size={16} />
                        </span>
                        <p>{item}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>

              <section className="card panel panel--flush">
                <div className="panel-head panel-head--padded">
                  <div>
                    <h2>Cleaned data explorer</h2>
                    <p>{filteredRows.length} rows shown · first 15 displayed</p>
                  </div>
                  <label className="search-box">
                    <Icon name="search" size={16} />
                    <input
                      type="search"
                      placeholder="Filter rows…"
                      aria-label="Filter rows"
                      value={tableFilter}
                      onChange={(e) => setTableFilter(e.target.value)}
                    />
                  </label>
                </div>
                {preview && filteredRows.length > 0 ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {Object.keys(filteredRows[0]).map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRows.slice(0, 15).map((row, idx) => (
                          <tr key={idx}>
                            {Object.keys(filteredRows[0]).map((col) => (
                              <td key={col}>{String(row[col])}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted panel-empty">No matching rows.</p>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
