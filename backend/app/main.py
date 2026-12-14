import io
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.config import settings
from app.services.ai_analyst import answer_question
from app.services.analytics import (
    delete_dataset,
    generate_report,
    generate_sample_messy_csv,
    get_dataset_preview,
    ingest_file,
    init_db,
    list_datasets,
    load_cleaned_df,
)

init_db()

app = FastAPI(title=settings.app_name, version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@app.get("/api/health")
def health() -> dict[str, str | bool]:
    return {
        "status": "ok",
        "app": settings.app_name,
        "gemini_enabled": bool(settings.gemini_enabled and settings.gemini_api_key),
    }


@app.get("/api/datasets")
def get_datasets() -> list[dict]:
    return list_datasets()


@app.post("/api/datasets/sample", status_code=status.HTTP_201_CREATED)
def load_sample_dataset() -> dict:
    sample_bytes = generate_sample_messy_csv()
    return ingest_file(
        sample_bytes,
        "sample_messy_sales_2026.csv",
        display_name="2026 Multi-Region Sales (Cleaned)",
    )


@app.post("/api/datasets/upload", status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
) -> dict:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    try:
        return ingest_file(content, file.filename or "upload.csv", display_name=name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not parse file: {exc}") from exc


@app.get("/api/datasets/{dataset_id}")
def read_dataset(dataset_id: int, limit: int = 50) -> dict:
    preview = get_dataset_preview(dataset_id, limit=min(max(limit, 1), 200))
    if not preview:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return preview


@app.get("/api/datasets/{dataset_id}/report")
def read_report(dataset_id: int) -> dict:
    report = generate_report(dataset_id)
    if not report:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return report


@app.get("/api/datasets/{dataset_id}/export")
def export_cleaned_csv(dataset_id: int) -> StreamingResponse:
    loaded = load_cleaned_df(dataset_id)
    if not loaded:
        raise HTTPException(status_code=404, detail="Dataset not found")
    meta, df = loaded
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    buf.seek(0)
    safe_name = f"cleaned_{meta['id']}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


@app.post("/api/datasets/{dataset_id}/ask")
async def ask_dataset(dataset_id: int, payload: AskRequest) -> dict:
    result = await answer_question(dataset_id, payload.question)
    if not result:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return result


@app.delete("/api/datasets/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_dataset(dataset_id: int) -> None:
    if not delete_dataset(dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found")


_frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _frontend_dist.is_dir():
    _assets_dir = _frontend_dist / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (_frontend_dist / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(_frontend_dist.resolve()):
            return FileResponse(str(candidate))
        return FileResponse(str(_frontend_dist / "index.html"))
