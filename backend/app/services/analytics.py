import csv
import io
import json
import random
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone
from typing import Any

import pandas as pd

from app.config import settings
from app.services.cleaner import CleaningOutcome, clean_dataframe, load_dataframe


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(settings.database_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS datasets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                filename TEXT NOT NULL,
                table_name TEXT NOT NULL,
                row_count INTEGER NOT NULL,
                cleaning_report_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _detect_role_columns(columns: list[dict[str, Any]]) -> dict[str, str | None]:
    names = [c["name"] for c in columns]
    numeric_cols = [c["name"] for c in columns if c["dtype"] == "number"]
    text_cols = [c["name"] for c in columns if c["dtype"] == "text"]
    date_cols = [c["name"] for c in columns if c["dtype"] == "date"]

    def pick(candidates: list[str], patterns: list[str]) -> str | None:
        for pat in patterns:
            for col in candidates:
                if re.search(pat, col, re.IGNORECASE):
                    return col
        return None

    revenue_col = pick(numeric_cols, [r"revenue", r"sales", r"amount", r"total", r"price", r"value"]) or (
        numeric_cols[0] if numeric_cols else None
    )
    profit_col = pick(numeric_cols, [r"profit", r"margin", r"net"])
    qty_col = pick(numeric_cols, [r"qty", r"quantity", r"units", r"count"])
    date_col = pick(names, [r"order_date", r"date", r"created", r"month"]) or (date_cols[0] if date_cols else None)
    category_col = pick(text_cols, [r"category", r"product", r"service", r"segment", r"item"]) or (
        text_cols[0] if text_cols else None
    )
    region_col = pick(text_cols, [r"region", r"country", r"city", r"channel", r"source", r"territory"]) or (
        text_cols[1] if len(text_cols) > 1 else None
    )
    return {
        "revenue": revenue_col,
        "profit": profit_col,
        "quantity": qty_col,
        "date": date_col,
        "category": category_col,
        "region": region_col,
    }


def save_dataset(name: str, filename: str, outcome: CleaningOutcome) -> dict[str, Any]:
    init_db()
    now = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO datasets (name, filename, table_name, row_count, cleaning_report_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                name,
                filename,
                "pending",
                int(len(outcome.df)),
                json.dumps(outcome.report),
                now,
            ),
        )
        dataset_id = int(cur.lastrowid)
        table_name = f"ds_{dataset_id}"
        conn.execute("UPDATE datasets SET table_name = ? WHERE id = ?", (table_name, dataset_id))
        outcome.df.to_sql(table_name, conn, if_exists="replace", index=False)
        conn.commit()
    return get_dataset_meta(dataset_id)


def ingest_file(file_bytes: bytes, filename: str, display_name: str | None = None) -> dict[str, Any]:
    raw_df = load_dataframe(file_bytes, filename)
    outcome = clean_dataframe(raw_df)
    title = (display_name or filename.rsplit(".", 1)[0]).strip() or "Uploaded Dataset"
    return save_dataset(title, filename, outcome)


def generate_sample_messy_csv() -> bytes:
    """Generate a realistic messy business sales CSV so data cleaning & BI can be demoed in 1 click."""
    rng = random.Random(42)
    products = [
        ("AI Automation Sprint", "Automation", 1450.0, 920.0),
        ("BI Analytics Suite", "Analytics", 890.0, 560.0),
        ("RAG Knowledge Bot", "AI Systems", 1800.0, 1100.0),
        ("Excel Pipeline Rescue", "Data Ops", 320.0, 220.0),
        ("Custom Client Portal", "Web Apps", 2100.0, 1300.0),
    ]
    regions = ["North America", "Europe", "north america ", "UK", "Asia Pacific", None]
    channels = ["Website", "LinkedIn", "Referral", "Outbound"]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Order ID", "Order Date", "Product Name", "Category", "Region", "Channel", "Units", "Revenue ($)", "Profit ($)"])

    start = date(2026, 7, 1)
    saved_rows: list[list[Any]] = []
    for idx in range(1, 165):
        prod, cat, base_rev, base_prof = rng.choice(products)
        units = rng.randint(1, 3)
        rev = round(base_rev * units * rng.uniform(0.9, 1.15), 2)
        prof = round(base_prof * units * rng.uniform(0.88, 1.15), 2)
        dt = start + timedelta(days=rng.randint(0, 150))
        date_str = dt.strftime("%Y-%m-%d") if idx % 4 != 0 else dt.strftime("%m/%d/%Y")
        rev_str = f"${rev:,.2f}" if idx % 3 != 0 else f"{rev:.2f}"
        prof_str = f"${prof:,.2f}"
        reg = rng.choice(regions)
        row = [f"ORD-{1000 + idx}", date_str, prod, cat, reg, rng.choice(channels), units, rev_str, prof_str]
        writer.writerow(row)
        saved_rows.append(row)

    # Inject 10 intentional duplicate rows & 5 blank rows
    for dup in saved_rows[:10]:
        writer.writerow(dup)
    for _ in range(5):
        writer.writerow([None] * 9)

    return buf.getvalue().encode("utf-8")


def list_datasets() -> list[dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM datasets ORDER BY id DESC").fetchall()
    return [_row_to_meta(r) for r in rows]


def get_dataset_meta(dataset_id: int) -> dict[str, Any] | None:
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM datasets WHERE id = ?", (dataset_id,)).fetchone()
    return _row_to_meta(row) if row else None


def delete_dataset(dataset_id: int) -> bool:
    meta = get_dataset_meta(dataset_id)
    if not meta:
        return False
    with get_conn() as conn:
        conn.execute(f'DROP TABLE IF EXISTS "{meta["table_name"]}"')
        conn.execute("DELETE FROM datasets WHERE id = ?", (dataset_id,))
        conn.commit()
    return True


def _row_to_meta(row: sqlite3.Row) -> dict[str, Any]:
    report = json.loads(row["cleaning_report_json"])
    return {
        "id": row["id"],
        "name": row["name"],
        "filename": row["filename"],
        "table_name": row["table_name"],
        "row_count": row["row_count"],
        "cleaning_report": report,
        "roles": _detect_role_columns(report.get("columns", [])),
        "created_at": row["created_at"],
    }


def load_cleaned_df(dataset_id: int) -> tuple[dict[str, Any], pd.DataFrame] | None:
    meta = get_dataset_meta(dataset_id)
    if not meta:
        return None
    with get_conn() as conn:
        df = pd.read_sql_query(f'SELECT * FROM "{meta["table_name"]}"', conn)
    return meta, df


def get_dataset_preview(dataset_id: int, limit: int = 50) -> dict[str, Any] | None:
    loaded = load_cleaned_df(dataset_id)
    if not loaded:
        return None
    meta, df = loaded
    preview_df = df.head(limit).fillna("")
    return {
        "dataset": meta,
        "rows": preview_df.to_dict(orient="records"),
        "total_rows": int(len(df)),
    }


def generate_report(dataset_id: int) -> dict[str, Any] | None:
    loaded = load_cleaned_df(dataset_id)
    if not loaded:
        return None
    meta, df = loaded
    roles = meta["roles"]
    rev_col = roles["revenue"]
    prof_col = roles["profit"]
    qty_col = roles["quantity"]
    date_col = roles["date"]
    cat_col = roles["category"]
    reg_col = roles["region"]

    total_rows = int(len(df))
    total_revenue = float(df[rev_col].sum()) if rev_col and rev_col in df else 0.0
    avg_order = float(df[rev_col].mean()) if rev_col and rev_col in df and total_rows > 0 else 0.0
    total_profit = float(df[prof_col].sum()) if prof_col and prof_col in df else None
    margin_pct = (
        round((total_profit / total_revenue) * 100, 1)
        if total_profit is not None and total_revenue > 0
        else None
    )
    total_units = int(df[qty_col].sum()) if qty_col and qty_col in df else total_rows

    # Category breakdown
    by_category: list[dict[str, Any]] = []
    if cat_col and cat_col in df:
        if rev_col and rev_col in df:
            grouped = df.groupby(cat_col)[rev_col].agg(["sum", "count"]).reset_index()
            grouped = grouped.sort_values("sum", ascending=False).head(8)
            by_category = [
                {"label": str(r[cat_col]), "value": round(float(r["sum"]), 2), "count": int(r["count"])}
                for _, r in grouped.iterrows()
            ]
        else:
            counts = df[cat_col].value_counts().head(8)
            by_category = [
                {"label": str(k), "value": int(v), "count": int(v)} for k, v in counts.items()
            ]

    # Region breakdown
    by_region: list[dict[str, Any]] = []
    if reg_col and reg_col in df:
        if rev_col and rev_col in df:
            grouped = df.groupby(reg_col)[rev_col].agg(["sum", "count"]).reset_index()
            grouped = grouped.sort_values("sum", ascending=False).head(8)
            by_region = [
                {"label": str(r[reg_col]), "value": round(float(r["sum"]), 2), "count": int(r["count"])}
                for _, r in grouped.iterrows()
            ]
        else:
            counts = df[reg_col].value_counts().head(8)
            by_region = [
                {"label": str(k), "value": int(v), "count": int(v)} for k, v in counts.items()
            ]

    # Monthly trend
    trend: list[dict[str, Any]] = []
    if date_col and date_col in df:
        temp = df.copy()
        parsed = pd.to_datetime(temp[date_col], errors="coerce")
        temp = temp[parsed.notna()].copy()
        if len(temp) > 0:
            temp["_period"] = parsed[parsed.notna()].dt.to_period("M").astype(str)
            if rev_col and rev_col in temp:
                g = temp.groupby("_period")[rev_col].agg(["sum", "count"]).reset_index().sort_values("_period")
                trend = [
                    {"period": str(r["_period"]), "value": round(float(r["sum"]), 2), "count": int(r["count"])}
                    for _, r in g.tail(12).iterrows()
                ]
            else:
                g = temp.groupby("_period").size().reset_index(name="count").sort_values("_period")
                trend = [
                    {"period": str(r["_period"]), "value": int(r["count"]), "count": int(r["count"])}
                    for _, r in g.tail(12).iterrows()
                ]

    top_category = by_category[0]["label"] if by_category else "N/A"
    top_region = by_region[0]["label"] if by_region else "N/A"

    insights = _build_insights(
        meta=meta,
        total_rows=total_rows,
        total_revenue=total_revenue,
        avg_order=avg_order,
        margin_pct=margin_pct,
        by_category=by_category,
        by_region=by_region,
        trend=trend,
    )

    return {
        "dataset": meta,
        "kpis": {
            "total_records": total_rows,
            "total_units": total_units,
            "total_revenue": round(total_revenue, 2),
            "avg_order_value": round(avg_order, 2),
            "total_profit": round(total_profit, 2) if total_profit is not None else None,
            "margin_pct": margin_pct,
            "top_category": top_category,
            "top_region": top_region,
        },
        "by_category": by_category,
        "by_region": by_region,
        "trend": trend,
        "insights": insights,
    }


def _build_insights(
    *,
    meta: dict[str, Any],
    total_rows: int,
    total_revenue: float,
    avg_order: float,
    margin_pct: float | None,
    by_category: list[dict[str, Any]],
    by_region: list[dict[str, Any]],
    trend: list[dict[str, Any]],
) -> list[str]:
    insights: list[str] = []
    cr = meta["cleaning_report"]
    fixed = cr["duplicates_removed"] + cr["empty_rows_removed"] + cr["missing_values_filled"]
    if fixed > 0:
        insights.append(
            f"Automated data hygiene removed {cr['duplicates_removed']} duplicate rows, "
            f"{cr['empty_rows_removed']} blank rows, and standardized {cr['currency_cells_normalized']} currency entries."
        )
    if by_category and total_revenue > 0:
        share = round((by_category[0]["value"] / total_revenue) * 100, 1)
        insights.append(
            f"Top segment '{by_category[0]['label']}' drives {share}% of total revenue (${by_category[0]['value']:,.2f})."
        )
    if by_region and total_revenue > 0:
        insights.append(
            f"Strongest region is '{by_region[0]['label']}' across {by_region[0]['count']} orders (avg ${avg_order:,.2f}/order)."
        )
    if margin_pct is not None:
        insights.append(f"Overall gross profit margin stands at {margin_pct}% across {total_rows} cleaned records.")
    if len(trend) >= 2:
        prev_v = trend[-2]["value"]
        curr_v = trend[-1]["value"]
        if prev_v > 0:
            delta = round(((curr_v - prev_v) / prev_v) * 100, 1)
            direction = "up" if delta >= 0 else "down"
            insights.append(
                f"Latest period ({trend[-1]['period']}) moved {direction} {abs(delta)}% compared to {trend[-2]['period']}."
            )
    return insights
