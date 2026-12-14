# MetricLens AI — AI-Powered Business Reporting & Analytics

**Turn messy Excel and CSV spreadsheets into cleaned SQL tables, interactive KPI dashboards, and plain-English AI insights.**

## Problem
Small businesses waste hours every week manually fixing duplicate rows, inconsistent dates, and broken currency strings in Excel before they can even see revenue trends or regional performance.

## Solution
MetricLens AI automates the entire pipeline:
1. **Upload CSV / Excel (`.csv`, `.xlsx`, `.xls`)** — or click **Load Sample Messy Sales CSV** for an instant demo.
2. **Automated Data Hygiene (Pandas)** — Drops blank/duplicate rows, normalizes SQL-safe headers, strips currency formatting (`$1,240.00` → `1240.0`), standardizes dates (`YYYY-MM-DD`), and records a Before → After cleaning report.
3. **Queryable SQL Storage (SQLite)** — Stores every cleaned dataset into its own SQL table (`ds_<id>`) with 1-click cleaned CSV export.
4. **Executive Dashboard & Charts (React + Vite)** — Computes Revenue, Orders, AOV, Gross Margin, Monthly Trends, Category & Region breakdowns, and automated executive insights.
5. **AI Data Analyst (`POST /api/datasets/{id}/ask`)** — Translates natural-language questions into validated read-only `SELECT` SQL queries via Gemini API (with a built-in deterministic SQL analyst engine when Gemini is disabled locally).

## Running Locally

### Backend (FastAPI — Port 8001)
```powershell
cd D:\OProject\business-reporting-analytics\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8001 --reload
```

### Frontend (React + Vite — Port 5174)
```powershell
cd D:\OProject\business-reporting-analytics\frontend
npm install
npm run dev
```

Open **`http://localhost:5174/`**.

## Testing
```powershell
cd D:\OProject\business-reporting-analytics\backend
.\.venv\Scripts\python.exe -m pytest

cd ..\frontend
npm test
npm run build
```
