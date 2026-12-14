import io
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.ai_analyst import validate_readonly_sql


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    db_file = tmp_path / "test_metriclens.db"
    monkeypatch.setattr(settings, "database_path", str(db_file))
    monkeypatch.setattr(settings, "gemini_enabled", False)
    monkeypatch.setattr(settings, "gemini_api_key", None)
    return TestClient(app)


def test_health(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_sample_dataset_cleaning_and_report(client: TestClient) -> None:
    created = client.post("/api/datasets/sample")
    assert created.status_code == 201
    data = created.json()
    cr = data["cleaning_report"]
    assert cr["duplicates_removed"] == 10
    assert cr["empty_rows_removed"] == 5
    assert cr["currency_cells_normalized"] > 0
    assert cr["cleaned_rows"] == 164

    report = client.get(f"/api/datasets/{data['id']}/report")
    assert report.status_code == 200
    rep = report.json()
    assert rep["kpis"]["total_revenue"] > 0
    assert rep["kpis"]["total_records"] == 164
    assert len(rep["by_category"]) > 0
    assert len(rep["by_region"]) > 0
    assert len(rep["trend"]) > 0
    assert len(rep["insights"]) >= 3


def test_upload_excel_and_export_csv(client: TestClient) -> None:
    df = pd.DataFrame(
        {
            "Order Date": ["2026-08-01", "2026-08-02", "2026-08-02"],
            "Category": ["Automation", "Analytics", "Analytics"],
            "Revenue ($)": ["$1,200.00", "$800.00", "$800.00"],
        }
    )
    buf = io.BytesIO()
    df.to_excel(buf, index=False)
    buf.seek(0)

    upload = client.post(
        "/api/datasets/upload",
        files={"file": ("sales.xlsx", buf.read(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert upload.status_code == 201
    ds = upload.json()
    assert ds["cleaning_report"]["duplicates_removed"] == 1
    assert ds["row_count"] == 2

    exported = client.get(f"/api/datasets/{ds['id']}/export")
    assert exported.status_code == 200
    assert "text/csv" in exported.headers["content-type"]
    assert "automation" in exported.text.lower()


def test_ai_analyst_question_and_sql_guardrail(client: TestClient) -> None:
    created = client.post("/api/datasets/sample").json()
    ask = client.post(
        f"/api/datasets/{created['id']}/ask",
        json={"question": "What are the top products by revenue?"},
    )
    assert ask.status_code == 200
    body = ask.json()
    assert body["sql"].upper().startswith("SELECT")
    assert len(body["rows"]) > 0
    assert body["provider"] == "local-sql-engine"

    with pytest.raises(ValueError):
        validate_readonly_sql("DROP TABLE ds_1", "ds_1")
    with pytest.raises(ValueError):
        validate_readonly_sql("SELECT * FROM ds_1; DELETE FROM ds_1", "ds_1")


def test_delete_dataset(client: TestClient) -> None:
    created = client.post("/api/datasets/sample").json()
    res = client.delete(f"/api/datasets/{created['id']}")
    assert res.status_code == 204
    assert client.get(f"/api/datasets/{created['id']}").status_code == 404
