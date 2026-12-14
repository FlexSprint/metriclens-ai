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

function money(val) {
  if (val === null || val === undefined) return "—";
  return `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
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
  const maxTrend = Math.max(1, ...(report?.trend?.map((t) => t.value) || [1]));
  const maxCat = Math.max(1, ...(report?.by_category?.map((c) => c.value) || [1]));
  const maxReg = Math.max(1, ...(report?.by_region?.map((r) => r.value) || [1]));

  const filteredRows = (preview?.rows || []).filter((row) => {
    if (!tableFilter.trim()) return true;
    const needle = tableFilter.toLowerCase();
    return Object.values(row).some((v) => String(v).toLowerCase().includes(needle));
  });

  return (
    <div className="ml-shell">
      <aside className="ml-sidebar">
        <div className="ml-brand">
          <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <rect x="1" y="1" width="38" height="38" rx="11" fill="#ECFDF5" stroke="#A7F3D0" strokeWidth="1.5" />
            <rect x="9" y="21" width="5" height="10" rx="2" fill="#10B981" />
            <rect x="17.5" y="14" width="5" height="17" rx="2" fill="#059669" />
            <rect x="26" y="9" width="5" height="22" rx="2" fill="#047857" />
          </svg>
          <div>
            <strong>MetricLens AI</strong>
            <span>Reporting &amp; BI Studio</span>
          </div>
        </div>

        <div className="ml-upload-box">
          <label className="btn btn-primary full">
            {busyUpload ? "Processing…" : "+ Upload CSV / Excel"}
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
            className="btn btn-soft full"
            onClick={handleLoadSample}
            disabled={busyUpload}
          >
            Load Sample Messy Sales CSV
          </button>
        </div>

        <div className="ml-ds-section">
          <span className="ml-label">DATASETS ({datasets.length})</span>
          <div className="ml-ds-list">
            {datasets.length === 0 ? (
              <p className="muted small">Upload a spreadsheet or load the sample dataset to start.</p>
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
                    <strong>{ds.name}</strong>
                    <small>{ds.row_count} cleaned rows</small>
                  </button>
                  <button
                    type="button"
                    className="ml-del-btn"
                    title="Delete dataset"
                    onClick={() => handleDelete(ds.id)}
                  >
                    &times;
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      <main className="ml-main">
        <header className="ml-header">
          <div>
            <h1>{report ? report.dataset.name : "Automated Business Reporting"}</h1>
            <p className="muted">
              {report
                ? `Source file: ${report.dataset.filename} · SQL Table: ${report.dataset.table_name}`
                : "Upload messy Excel or CSV files to auto-clean, chart KPIs, and query with AI."}
            </p>
          </div>
          {report ? (
            <div className="ml-header-actions">
              <a
                className="btn btn-ghost"
                href={getExportUrl(report.dataset.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Export Cleaned CSV &darr;
              </a>
            </div>
          ) : null}
        </header>

        {error ? <p className="alert alert--error">{error}</p> : null}

        {loading ? (
          <div className="panel muted">Loading analytics workspace…</div>
        ) : !report ? (
          <section className="panel hero-empty">
            <span className="badge badge--blue">EXCEL &amp; CSV AUTOMATION + AI SQL</span>
            <h2>Turn messy spreadsheets into executive reports in seconds.</h2>
            <p className="muted">
              Click <strong>Load Sample Messy Sales CSV</strong> on the left (164 sales rows with 10 injected duplicates,
              5 blank rows, mixed dates, and currency strings) or upload your own `.csv` / `.xlsx` file.
            </p>
            <button type="button" className="btn btn-primary" onClick={handleLoadSample} disabled={busyUpload}>
              {busyUpload ? "Cleaning Dataset…" : "Try With Sample Sales Data"}
            </button>
          </section>
        ) : (
          <>
            {/* Data Hygiene Banner */}
            <section className="hygiene-strip">
              <div className="hyg-item">
                <span>Raw Rows</span>
                <strong>{cr.raw_rows}</strong>
              </div>
              <div className="hyg-item">
                <span>Cleaned Rows</span>
                <strong className="text-emerald">{cr.cleaned_rows}</strong>
              </div>
              <div className="hyg-item">
                <span>Duplicates Removed</span>
                <strong>{cr.duplicates_removed}</strong>
              </div>
              <div className="hyg-item">
                <span>Empty Rows Dropped</span>
                <strong>{cr.empty_rows_removed}</strong>
              </div>
              <div className="hyg-item">
                <span>Currency Cells Fixed</span>
                <strong>{cr.currency_cells_normalized}</strong>
              </div>
            </section>

            {/* KPI Cards */}
            <section className="kpi-grid">
              <div className="kpi-card">
                <span>Total Revenue</span>
                <strong>{money(kpis.total_revenue)}</strong>
                <small>{kpis.total_units} total units</small>
              </div>
              <div className="kpi-card">
                <span>Cleaned Records</span>
                <strong>{kpis.total_records}</strong>
                <small>Avg {money(kpis.avg_order_value)} / order</small>
              </div>
              <div className="kpi-card">
                <span>{kpis.total_profit !== null ? "Gross Profit" : "Top Category"}</span>
                <strong className="text-emerald">
                  {kpis.total_profit !== null ? money(kpis.total_profit) : kpis.top_category}
                </strong>
                <small>
                  {kpis.margin_pct !== null ? `${kpis.margin_pct}% gross margin` : "Highest revenue share"}
                </small>
              </div>
              <div className="kpi-card">
                <span>Top Region</span>
                <strong className="text-blue">{kpis.top_region}</strong>
                <small>Category leader: {kpis.top_category}</small>
              </div>
            </section>

            {/* Charts Grid */}
            <section className="charts-grid">
              <div className="panel">
                <div className="panel-head">
                  <h2>Monthly Revenue Trend</h2>
                  <span className="badge badge--blue">{report.trend.length} periods</span>
                </div>
                {report.trend.length === 0 ? (
                  <p className="muted">No date column detected for trend charting.</p>
                ) : (
                  <div className="bar-chart">
                    {report.trend.map((pt) => (
                      <div className="bar-col" key={pt.period} title={`${pt.period}: ${money(pt.value)}`}>
                        <span className="bar-label">{pt.period.slice(2)}</span>
                        <div
                          className="bar-fill"
                          style={{ height: `${Math.max(10, (pt.value / maxTrend) * 100)}%` }}
                        />
                        <span className="bar-val">${Math.round(pt.value / 1000)}k</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h2>Revenue by Category &amp; Region</h2>
                </div>
                <div className="split-bars">
                  <div>
                    <span className="ml-label">TOP CATEGORIES</span>
                    {report.by_category.map((c) => (
                      <div className="h-row" key={c.label}>
                        <span>{c.label}</span>
                        <div className="h-track">
                          <div className="h-fill" style={{ width: `${(c.value / maxCat) * 100}%` }} />
                        </div>
                        <strong>{money(c.value)}</strong>
                      </div>
                    ))}
                  </div>
                  <div>
                    <span className="ml-label">TOP REGIONS</span>
                    {report.by_region.map((r) => (
                      <div className="h-row" key={r.label}>
                        <span>{r.label}</span>
                        <div className="h-track">
                          <div className="h-fill green" style={{ width: `${(r.value / maxReg) * 100}%` }} />
                        </div>
                        <strong>{money(r.value)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Executive Insights + AI Analyst */}
            <section className="charts-grid">
              <div className="panel">
                <div className="panel-head">
                  <h2>Automated Executive Summary</h2>
                </div>
                <ul className="insights-list">
                  {report.insights.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="panel ai-panel">
                <div className="panel-head">
                  <h2>AI Data Analyst (Ask Your Data)</h2>
                  <span className="badge badge--green">NL &rarr; SQL</span>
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
                    placeholder="Ask anything: e.g., What are the top products by revenue?"
                    required
                  />
                  <button type="submit" className="btn btn-primary" disabled={asking}>
                    {asking ? "Analyzing…" : "Ask AI"}
                  </button>
                </form>

                {qaHistory.length > 0 ? (
                  <div className="qa-results">
                    {qaHistory.map((qa, i) => (
                      <div className="qa-card" key={i}>
                        <div className="qa-head">
                          <strong>{qa.question}</strong>
                          <span className="badge badge--blue">{qa.provider}</span>
                        </div>
                        <p className="qa-answer">{qa.answer}</p>
                        <pre className="qa-sql">{qa.sql}</pre>
                        {qa.rows.length > 0 ? (
                          <div className="table-wrap small-table">
                            <table>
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
                    ))}
                  </div>
                ) : null}
              </div>
            </section>

            {/* Cleaned Data Explorer */}
            <section className="panel">
              <div className="panel-head">
                <h2>Cleaned Data Explorer ({filteredRows.length} shown)</h2>
                <input
                  className="search-box"
                  type="search"
                  placeholder="Filter rows…"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                />
              </div>
              {preview && filteredRows.length > 0 ? (
                <div className="table-wrap">
                  <table>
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
                <p className="muted">No matching rows.</p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
