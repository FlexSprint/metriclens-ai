# MetricLens AI

**Upload a messy Excel or CSV export, get a clean live dashboard and plain-English answers about your numbers.**

Teams lose hours every week fixing duplicate rows, broken dates and currency strings in spreadsheets before they can even see their revenue. MetricLens AI cleans the file automatically, stores it as a queryable table, and turns it into a KPI dashboard you can ask questions in plain English.

**▶ Try it live: https://metriclens-ai.onrender.com** (click **Load Sample Messy Sales CSV** for an instant demo)

Built by [FlexSprint](https://flexsprint-agency.onrender.com), an AI automation and web studio. Want this for your business? [Book a free 15-minute audit](https://flexsprint-agency.onrender.com/#contact).

> The demo runs on a free hosting tier, so the first visit after a quiet spell can take up to a minute to wake up.

## Screenshots

<!-- Add PNGs to docs/screenshots/ and uncomment:
| Dashboard | Ask in plain English |
|---|---|
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Ask a question](docs/screenshots/02-ask.png) |

| Cleaning report (before / after) |
|---|
| ![Cleaning report](docs/screenshots/03-cleaning.png) |
-->

## What it does

1. **Upload CSV or Excel** (`.csv`, `.xlsx`, `.xls`), or load the built-in messy sample.
2. **Automatic cleanup:** drops blank and duplicate rows, normalises headers, strips currency formatting (`$1,240.00` → `1240.0`), standardises dates, and shows a before/after cleaning report.
3. **Queryable storage:** every cleaned dataset becomes its own SQL table, with one-click clean CSV export.
4. **Executive dashboard:** revenue, orders, average order value, gross margin, monthly trends, category and region breakdowns, and automated insights.
5. **Ask in plain English:** questions are translated into validated, read-only `SELECT` queries (Gemini API, with a built-in deterministic analyst when AI is disabled).

## Tech stack

| Component | Technology |
|---|---|
| Frontend | React + Vite |
| Backend | Python + FastAPI, Pandas |
| Storage | SQLite |
| AI | Gemini API, with a deterministic fallback |
| Testing | pytest, Vitest |
| Hosting | Render (single Docker image serving API + frontend) |

## Running Locally

### Backend (FastAPI — Port 8001)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8001 --reload
```

### Frontend (React + Vite — Port 5174)
```powershell
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5174/`**.

## Testing
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest

cd ..\frontend
npm test
npm run build
```
