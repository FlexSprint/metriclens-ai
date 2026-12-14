import json
import re
from typing import Any

import httpx

from app.config import settings
from app.services.analytics import get_conn, get_dataset_meta

FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM)\b",
    re.IGNORECASE,
)


def validate_readonly_sql(sql: str, expected_table: str) -> str:
    cleaned = sql.strip().rstrip(";").strip()
    if not cleaned:
        raise ValueError("Empty SQL query")
    if ";" in cleaned or "--" in cleaned or "/*" in cleaned:
        raise ValueError("Multi-statement or commented SQL is not permitted")
    if not re.match(r"^\s*SELECT\b", cleaned, re.IGNORECASE):
        raise ValueError("Only read-only SELECT queries are permitted")
    if FORBIDDEN_SQL_RE.search(cleaned):
        raise ValueError("Unsafe SQL keyword detected")
    if expected_table not in cleaned:
        raise ValueError(f"Query must reference table {expected_table}")
    if not re.search(r"\bLIMIT\s+\d+\b", cleaned, re.IGNORECASE):
        cleaned = f"{cleaned} LIMIT 50"
    return cleaned


def _execute_sql(sql: str) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(sql).fetchall()
    return [dict(r) for r in rows]


def _local_nl_to_sql(question: str, meta: dict[str, Any]) -> tuple[str, str]:
    """Deterministic NL-to-SQL engine when Gemini API is disabled or offline."""
    q = question.lower()
    table = meta["table_name"]
    roles = meta["roles"]
    rev = roles["revenue"]
    prof = roles["profit"]
    cat = roles["category"]
    reg = roles["region"]
    dt = roles["date"]
    cols = [c["name"] for c in meta["cleaning_report"]["columns"]]
    prod_col = next((c for c in cols if "product" in c), cat)

    if any(k in q for k in ("month", "trend", "over time", "timeline")) and dt:
        metric = f'ROUND(SUM("{rev}"), 2) AS revenue' if rev else "COUNT(*) AS records"
        sql = (
            f'SELECT SUBSTR("{dt}", 1, 7) AS month, COUNT(*) AS orders, {metric} '
            f'FROM "{table}" WHERE "{dt}" != \'Unknown\' '
            f'GROUP BY SUBSTR("{dt}", 1, 7) ORDER BY month ASC LIMIT 24'
        )
        return sql, "Monthly trend breakdown across your cleaned dataset."

    if any(k in q for k in ("region", "country", "city", "location", "where")) and reg:
        metric = f'ROUND(SUM("{rev}"), 2) AS revenue' if rev else "COUNT(*) AS orders"
        order_by = "revenue DESC" if rev else "orders DESC"
        sql = (
            f'SELECT "{reg}" AS region, COUNT(*) AS orders, {metric} '
            f'FROM "{table}" GROUP BY "{reg}" ORDER BY {order_by} LIMIT 15'
        )
        return sql, "Performance grouped by region."

    if any(k in q for k in ("product", "item", "service", "category", "top", "best", "highest")) and prod_col:
        metric = f'ROUND(SUM("{rev}"), 2) AS revenue' if rev else "COUNT(*) AS orders"
        prof_part = f', ROUND(SUM("{prof}"), 2) AS profit' if prof else ""
        order_by = "revenue DESC" if rev else "orders DESC"
        sql = (
            f'SELECT "{prod_col}" AS segment, COUNT(*) AS orders, {metric}{prof_part} '
            f'FROM "{table}" GROUP BY "{prod_col}" ORDER BY {order_by} LIMIT 10'
        )
        return sql, "Top-performing segments ranked by total revenue."

    if any(k in q for k in ("total", "average", "avg", "summary", "kpi", "profit", "margin", "revenue")):
        parts = ["COUNT(*) AS total_orders"]
        if rev:
            parts.append(f'ROUND(SUM("{rev}"), 2) AS total_revenue')
            parts.append(f'ROUND(AVG("{rev}"), 2) AS avg_order_value')
        if prof:
            parts.append(f'ROUND(SUM("{prof}"), 2) AS total_profit')
        sql = f'SELECT {", ".join(parts)} FROM "{table}" LIMIT 1'
        return sql, "Overall financial and volume summary."

    # Default overview query
    group_col = cat or reg or cols[0]
    metric = f'ROUND(SUM("{rev}"), 2) AS revenue' if rev else "COUNT(*) AS count"
    sql = (
        f'SELECT "{group_col}" AS group_name, COUNT(*) AS records, {metric} '
        f'FROM "{table}" GROUP BY "{group_col}" ORDER BY records DESC LIMIT 10'
    )
    return sql, f"Summary grouped by {group_col}."


async def _gemini_nl_to_sql(question: str, meta: dict[str, Any]) -> tuple[str, str] | None:
    if not (settings.gemini_enabled and (settings.gemini_api_key or "").strip()):
        return None

    schema_desc = ", ".join(f'{c["name"]} ({c["dtype"]})' for c in meta["cleaning_report"]["columns"])
    prompt = (
        f"You are a SQLite data analyst. Table name is \"{meta['table_name']}\". "
        f"Columns: {schema_desc}. "
        "Return strict JSON with keys 'sql' (a single read-only SQLite SELECT query with LIMIT <= 50) "
        "and 'explanation' (1 concise sentence explaining what the query answers).\n"
        f"User question: {question}"
    )

    url = f"{settings.gemini_api_base_url}/models/{settings.gemini_model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
    }
    try:
        async with httpx.AsyncClient(timeout=settings.gemini_timeout_seconds) as client:
            resp = await client.post(url, params={"key": settings.gemini_api_key}, json=payload)
            resp.raise_for_status()
            data = resp.json()
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(raw_text)
        return str(parsed["sql"]), str(parsed.get("explanation", "Generated via Gemini AI."))
    except Exception:
        return None


def _summarize_rows(rows: list[dict[str, Any]], prefix: str) -> str:
    if not rows:
        return f"{prefix} No matching rows were found."
    first = rows[0]
    if len(rows) == 1:
        summary = ", ".join(f"{k}: {v}" for k, v in first.items())
        return f"{prefix} Result — {summary}."
    top_desc = ", ".join(f"{k}={v}" for k, v in list(first.items())[:3])
    return f"{prefix} Returned {len(rows)} rows (top result: {top_desc})."


async def answer_question(dataset_id: int, question: str) -> dict[str, Any] | None:
    meta = get_dataset_meta(dataset_id)
    if not meta:
        return None

    provider = "gemini"
    ai_res = await _gemini_nl_to_sql(question, meta)
    if ai_res is None:
        provider = "local-sql-engine"
        raw_sql, explanation = _local_nl_to_sql(question, meta)
    else:
        raw_sql, explanation = ai_res

    try:
        safe_sql = validate_readonly_sql(raw_sql, meta["table_name"])
        rows = _execute_sql(safe_sql)
    except Exception:
        # Safe fallback if LLM produced invalid SQL
        provider = "local-sql-engine"
        fallback_sql, explanation = _local_nl_to_sql(question, meta)
        safe_sql = validate_readonly_sql(fallback_sql, meta["table_name"])
        rows = _execute_sql(safe_sql)

    return {
        "question": question,
        "answer": _summarize_rows(rows, explanation),
        "sql": safe_sql,
        "provider": provider,
        "rows": rows,
        "columns": list(rows[0].keys()) if rows else [],
    }
