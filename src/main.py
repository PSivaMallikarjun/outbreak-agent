"""FastAPI service for aggregate infectious-disease surveillance screening."""

from __future__ import annotations

import csv
import io
import os
import secrets
from datetime import date
from typing import Literal

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

from . import agent, store

API_KEY = os.getenv("OUTBREAK_API_KEY", "")
ORIGINS = [v.strip() for v in os.getenv("OUTBREAK_CORS_ORIGINS", "http://localhost:5173,http://localhost:8080").split(",") if v.strip()]
MAX_UPLOAD = 15 * 1024 * 1024
app = FastAPI(title="EpiWatch Surveillance API", version="1.0.0", description="Aggregate disease trend screening for public-health review; not diagnosis or outbreak confirmation.")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS or ["*"], allow_methods=["*"], allow_headers=["*"])


def auth(authorization: str | None = Header(default=None)) -> None:
    if API_KEY and not secrets.compare_digest(authorization or "", f"Bearer {API_KEY}"):
        raise HTTPException(status_code=401, detail="A valid bearer token is required")


class Observation(BaseModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    disease: str = Field(min_length=2, max_length=100)
    location: str = Field(min_length=2, max_length=120)
    cases: int = Field(ge=0, le=100_000_000)
    population: int | None = Field(default=None, ge=1, le=10_000_000_000)

    @field_validator("date")
    @classmethod
    def validate_calendar_date(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("date must be a valid calendar date") from exc
        return value


class IngestRequest(BaseModel):
    observations: list[Observation] = Field(min_length=1, max_length=100_000)
    source: str = Field(default="manual", min_length=1, max_length=100)


class ReviewRequest(BaseModel):
    status: Literal["investigating", "dismissed", "resolved"]
    note: str = Field(default="", max_length=1000)


def selected_observations(dataset: str) -> list[dict]:
    rows = store.list_observations()
    uploaded = [r for r in rows if r["source"] != "synthetic-demo"]
    if dataset == "uploaded":
        return uploaded
    if dataset == "demo":
        return [r for r in rows if r["source"] == "synthetic-demo"]
    if dataset == "auto":
        return uploaded or [r for r in rows if r["source"] == "synthetic-demo"]
    return rows


def dashboard(disease: str, location: str, dataset: str) -> dict:
    rows = selected_observations(dataset)
    if not rows:
        raise HTTPException(status_code=404, detail="No observations available for this dataset")
    try:
        result = agent.analyze_series(rows, disease, location)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    reviews = {(r["disease"], r["location"], r["as_of"]): r for r in store.list_reviews()}
    for item in result["alerts"]:
        review = reviews.get((item["disease"], item["location"], result["as_of"]))
        item["review_status"] = review["status"] if review else "open"
        item["review_note"] = review["note"] if review else ""
    return result


@app.on_event("startup")
def initialize():
    if store.count_observations() == 0:
        store.insert_observations(agent.demo_rows())


@app.get("/health/live", tags=["operations"])
def live():
    return {"status": "ok", "service": "epiwatch-surveillance"}


@app.get("/health/ready", tags=["operations"])
def ready():
    try:
        count = store.count_observations()
        return {"status": "ok", "storage": "ready", "observations": count}
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Surveillance storage unavailable") from exc


@app.get("/v1/overview", tags=["surveillance"])
def overview(disease: str = "all", location: str = "all", dataset: Literal["auto", "demo", "uploaded", "all"] = "auto"):
    return dashboard(disease, location, dataset)


@app.get("/v1/catalog", tags=["surveillance"])
def catalog(dataset: Literal["auto", "demo", "uploaded", "all"] = "auto"):
    rows = selected_observations(dataset)
    return {"diseases": sorted({r["disease"] for r in rows}), "locations": sorted({r["location"] for r in rows}), "sources": sorted({r["source"] for r in rows}), "observations": len(rows), "dataset": dataset}


@app.post("/v1/observations", dependencies=[Depends(auth)], tags=["ingestion"])
def ingest(request: IngestRequest):
    source = request.source.strip()
    if source == "synthetic-demo":
        raise HTTPException(status_code=400, detail="The reserved synthetic source cannot be used for uploads")
    rows = [{**item.model_dump(), "source": source} for item in request.observations]
    return {"received": len(rows), "upserted": store.insert_observations(rows), "source": source}


@app.post("/v1/ingest/csv", dependencies=[Depends(auth)], tags=["ingestion"])
async def ingest_csv(file: UploadFile = File(...)):
    payload = await file.read(MAX_UPLOAD + 1)
    if len(payload) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="CSV must be smaller than 15 MB")
    try:
        text = payload.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        required = {"date", "disease", "location", "cases"}
        headers = {str(h or "").strip().lower() for h in (reader.fieldnames or [])}
        if not required.issubset(headers):
            raise ValueError("Required CSV columns: date,disease,location,cases; population is optional")
        normalized = {str(h).strip().lower(): h for h in reader.fieldnames or []}
        rows = []
        for line, raw in enumerate(reader, start=2):
            data = {k: raw.get(v) for k, v in normalized.items()}
            try:
                item = Observation(date=(data.get("date") or "").strip(), disease=(data.get("disease") or "").strip(), location=(data.get("location") or "").strip(), cases=int((data.get("cases") or "").strip()), population=int(data["population"]) if data.get("population", "").strip() else None)
            except Exception as exc:
                raise ValueError(f"Invalid row {line}: {exc}") from exc
            rows.append({**item.model_dump(), "source": "uploaded-csv"})
            if len(rows) > 100_000:
                raise ValueError("CSV cannot exceed 100,000 rows")
        if not rows:
            raise ValueError("CSV contains no data rows")
    except (UnicodeDecodeError, csv.Error, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"filename": file.filename, "received": len(rows), "upserted": store.insert_observations(rows), "source": "uploaded-csv"}


@app.get("/v1/reviews", dependencies=[Depends(auth)], tags=["signals"])
def reviews(limit: int = Query(default=50, ge=1, le=200)):
    return store.list_reviews(limit)


@app.post("/v1/signals/{disease}/{location}/review", dependencies=[Depends(auth)], tags=["signals"])
def review(disease: str, location: str, request: ReviewRequest):
    result = dashboard(disease, location, "auto")
    item = next((v for v in result["locations"] if v["disease"].casefold() == disease.casefold() and v["location"].casefold() == location.casefold()), None)
    if not item:
        raise HTTPException(status_code=404, detail="Signal location not found")
    return store.review_signal(item, result["as_of"], request.status, request.note)


@app.get("/v1/capabilities", tags=["operations"])
def capabilities():
    return {"methods": ["rolling 8-week baseline", "7-day aggregation", "standardized deviation and ratio thresholds"], "input": "aggregated daily counts by disease and location", "csv_upload_max_bytes": MAX_UPLOAD, "individual_level_data": False}
