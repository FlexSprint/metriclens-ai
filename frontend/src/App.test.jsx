import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import * as api from "./api";

vi.mock("./api", () => ({
  API_BASE: "http://127.0.0.1:8001",
  fetchDatasets: vi.fn(),
  loadSampleDataset: vi.fn(),
  uploadDatasetFile: vi.fn(),
  fetchReport: vi.fn(),
  fetchPreview: vi.fn(),
  askAnalyst: vi.fn(),
  removeDataset: vi.fn(),
  getExportUrl: vi.fn(() => "http://127.0.0.1:8001/api/datasets/1/export"),
}));

const sampleMeta = {
  id: 1,
  name: "2026 Multi-Region Sales (Cleaned)",
  filename: "sample.csv",
  table_name: "ds_1",
  row_count: 164,
  cleaning_report: {
    raw_rows: 179,
    cleaned_rows: 164,
    empty_rows_removed: 5,
    duplicates_removed: 10,
    currency_cells_normalized: 210,
    missing_values_filled: 12,
    columns: [{ name: "product_name", dtype: "text" }],
  },
};

const sampleReport = {
  dataset: sampleMeta,
  kpis: {
    total_records: 164,
    total_units: 310,
    total_revenue: 192450,
    avg_order_value: 1173.48,
    total_profit: 118200,
    margin_pct: 61.4,
    top_category: "AI Systems",
    top_region: "North America",
  },
  by_category: [{ label: "AI Systems", value: 78000, count: 40 }],
  by_region: [{ label: "North America", value: 92000, count: 65 }],
  trend: [{ period: "2026-08", value: 45000, count: 35 }],
  insights: ["Top segment 'AI Systems' drives 40.5% of total revenue."],
};

describe("MetricLens AI App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows empty onboarding state when no datasets exist", async () => {
    api.fetchDatasets.mockResolvedValue([]);
    render(<App />);
    expect(await screen.findByText(/Turn messy spreadsheets into executive reports/i)).toBeInTheDocument();
  });

  it("renders KPIs, cleaning metrics, and runs AI SQL Q&A", async () => {
    api.fetchDatasets.mockResolvedValue([sampleMeta]);
    api.fetchReport.mockResolvedValue(sampleReport);
    api.fetchPreview.mockResolvedValue({ dataset: sampleMeta, rows: [{ product_name: "RAG Bot" }], total_rows: 164 });
    api.askAnalyst.mockResolvedValue({
      question: "What are the top products by revenue?",
      answer: "Returned 1 row.",
      sql: 'SELECT "product_name", SUM("revenue") FROM "ds_1" LIMIT 10',
      provider: "local-sql-engine",
      rows: [{ product_name: "RAG Bot", revenue: 78000 }],
      columns: ["product_name", "revenue"],
    });

    render(<App />);
    expect(await screen.findByText("$192,450")).toBeInTheDocument();
    expect(screen.getByText(/61.4% gross margin/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "What are the top products by revenue?" }));
    await waitFor(() => expect(api.askAnalyst).toHaveBeenCalledWith(1, "What are the top products by revenue?"));
    expect(await screen.findByText(/SELECT "product_name"/i)).toBeInTheDocument();
  });
});
