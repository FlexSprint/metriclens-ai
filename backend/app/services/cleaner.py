import io
import re
from dataclasses import dataclass
from typing import Any

import pandas as pd

CURRENCY_RE = re.compile(r"^\s*[\$\u20b9\u20ac\u00a3]?\s*-?\d[\d,]*(?:\.\d+)?\s*$")
DATE_HINT_RE = re.compile(r"(date|time|created|month|day|week)", re.IGNORECASE)


def _to_snake_case(name: str, seen: set[str]) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", str(name).strip().lower()).strip("_")
    if not cleaned:
        cleaned = "col"
    if cleaned[0].isdigit():
        cleaned = f"col_{cleaned}"
    candidate = cleaned
    idx = 2
    while candidate in seen:
        candidate = f"{cleaned}_{idx}"
        idx += 1
    seen.add(candidate)
    return candidate


@dataclass
class CleaningOutcome:
    df: pd.DataFrame
    report: dict[str, Any]


def load_dataframe(file_bytes: bytes, filename: str) -> pd.DataFrame:
    lower = filename.lower()
    if lower.endswith(".csv"):
        return pd.read_csv(io.BytesIO(file_bytes))
    if lower.endswith((".xlsx", ".xls")):
        return pd.read_excel(io.BytesIO(file_bytes))
    raise ValueError("Unsupported file format. Please upload a .csv or .xlsx file.")


def clean_dataframe(raw_df: pd.DataFrame) -> CleaningOutcome:
    """Standardize headers, drop blank/duplicate rows, coerce currency & dates, and log metrics."""
    raw_rows = int(len(raw_df))

    # Drop completely empty columns and rows first
    df = raw_df.dropna(how="all").copy()
    empty_rows_removed = raw_rows - int(len(df))

    # Normalize headers to SQL-safe snake_case
    seen_cols: set[str] = set()
    col_mapping: dict[str, str] = {}
    original_names: dict[str, str] = {}
    for col in df.columns:
        safe = _to_snake_case(str(col), seen_cols)
        col_mapping[col] = safe
        original_names[safe] = str(col)
    df = df.rename(columns=col_mapping)

    nulls_before = {col: int(df[col].isna().sum()) for col in df.columns}
    currency_cells_normalized = 0
    missing_values_filled = 0

    # Strip string whitespace and normalize currency/numeric/date columns
    for col in df.columns:
        if pd.api.types.is_object_dtype(df[col]) or pd.api.types.is_string_dtype(df[col]):
            series = df[col].astype("string").str.strip()
            series = series.replace({"": pd.NA, "nan": pd.NA, "None": pd.NA, "N/A": pd.NA, "#N/A": pd.NA, "#REF!": pd.NA})

            non_null = series.dropna()
            if len(non_null) > 0:
                currency_matches = non_null.str.match(CURRENCY_RE)
                if currency_matches.mean() >= 0.7:
                    stripped = non_null.str.replace(r"[\$\u20b9\u20ac\u00a3,\s]", "", regex=True)
                    numeric_vals = pd.to_numeric(stripped, errors="coerce")
                    if numeric_vals.notna().mean() >= 0.7:
                        currency_cells_normalized += int(
                            non_null.str.contains(r"[\$\u20b9\u20ac\u00a3,]", regex=True).sum()
                        )
                        full_stripped = series.str.replace(r"[\$\u20b9\u20ac\u00a3,\s]", "", regex=True)
                        df[col] = pd.to_numeric(full_stripped, errors="coerce")
                        continue

            if DATE_HINT_RE.search(col) and len(non_null) > 0:
                parsed_dates = pd.to_datetime(series, errors="coerce", format="mixed")
                if parsed_dates.notna().mean() >= 0.6:
                    df[col] = parsed_dates.dt.strftime("%Y-%m-%d")
                    continue

            df[col] = series

    # Deduplicate after standardization
    before_dedup = int(len(df))
    df = df.drop_duplicates().reset_index(drop=True)
    duplicates_removed = before_dedup - int(len(df))

    # Standardize title casing for low-cardinality categorical text & fill nulls cleanly
    for col in df.columns:
        nulls = int(df[col].isna().sum())
        if pd.api.types.is_numeric_dtype(df[col]):
            if nulls > 0:
                df[col] = df[col].fillna(0)
                missing_values_filled += nulls
        elif DATE_HINT_RE.search(col):
            if nulls > 0:
                df[col] = df[col].fillna("Unknown")
                missing_values_filled += nulls
        else:
            if nulls > 0:
                df[col] = df[col].fillna("Unknown")
                missing_values_filled += nulls
            if df[col].nunique(dropna=True) <= 25:
                df[col] = df[col].astype(str).str.strip().str.title()

    cleaned_rows = int(len(df))
    columns_meta = [
        {
            "name": col,
            "original_name": original_names[col],
            "dtype": (
                "number"
                if pd.api.types.is_numeric_dtype(df[col])
                else "date"
                if DATE_HINT_RE.search(col)
                else "text"
            ),
            "nulls_cleaned": nulls_before.get(col, 0),
        }
        for col in df.columns
    ]

    report = {
        "raw_rows": raw_rows,
        "cleaned_rows": cleaned_rows,
        "empty_rows_removed": empty_rows_removed,
        "duplicates_removed": duplicates_removed,
        "currency_cells_normalized": currency_cells_normalized,
        "missing_values_filled": missing_values_filled,
        "column_count": len(df.columns),
        "columns": columns_meta,
    }
    return CleaningOutcome(df=df, report=report)
