# EpiWatch — Outbreak Intelligence

EpiWatch is a full-stack, population-level disease-surveillance screening workspace. It summarizes daily aggregate counts, compares the latest 7-day window with a rolling historical baseline, and routes elevated statistical signals into a human review queue.

**This is not an outbreak-confirmation system, diagnostic tool, or source of individual medical advice.** Signals require qualified public-health review, data-quality checks, and local epidemiological context.

## Features

- React + Vite dashboard with case trends, expected baseline, disease/location filters, signal queue, location summaries, coverage indicator, and CSV ingestion.
- FastAPI service with health/readiness endpoints, OpenAPI docs, optional bearer-key auth for ingestion/review, and a configurable SQLite store.
- CSV upload validates required columns and row limits, keeps uploads separate from synthetic demo rows, and becomes the active dataset automatically.
- Detection baseline: daily counts aggregated to 7-day totals, compared to historical 7-day windows across the preceding eight weeks; standardized deviation and relative increase thresholds produce **screening levels**, not epidemiological conclusions.
- Insufficient historical coverage is explicitly labeled rather than escalated. Missing dates are currently treated as zero reported cases, so reporting completeness must be assessed.
- Deterministic synthetic sample data makes local exploration possible without implying that demo counts are real.

## Run locally

Requires Python 3.10+ and Node.js 20+.

### API

From the repository root:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn src.main:app --reload --host 127.0.0.1 --port 8000
```

The API docs are at `http://localhost:8000/docs`. Health endpoints are `GET /health/live` and `GET /health/ready`.

### Dashboard

In another terminal:

```powershell
cd web
npm install
npm run dev
```

Open the printed Vite URL (normally `http://localhost:5173`). The default API URL is `http://localhost:8000`; use workspace settings or `VITE_API_URL` to change it.

## CSV ingestion

Upload from **Data intake** or use `POST /v1/ingest/csv` as multipart form field `file`. CSV columns are case-insensitive and must include:

```csv
date,disease,location,cases,population
2026-12-10,Influenza-like illness,North District,42,100000
```

`date` must be ISO `YYYY-MM-DD`; `cases` is a non-negative aggregate count; `population` is optional. Maximum upload size is 15 MB / 100,000 rows. Do not upload names, contact details, identifiers, or person-level clinical records. The tool treats absent dates as zero reports; ensure that is appropriate for the source's reporting cadence.

`POST /v1/observations` is also available for JSON ingestion. Once non-demo data exists, `dataset=auto` uses uploaded observations only; it never blends uploaded rows with demo rows. Set the dashboard source explicitly using API query parameter `dataset=demo|uploaded|all` when needed.

## API surface

- `GET /health/live`, `GET /health/ready`
- `GET /v1/overview?disease=all&location=all&dataset=auto`
- `GET /v1/catalog?dataset=auto`
- `POST /v1/ingest/csv` and `POST /v1/observations`
- `POST /v1/signals/{disease}/{location}/review`
- `GET /v1/reviews`, `GET /v1/capabilities`

## Configuration

The API reads environment variables directly. Copy `.env.example` as needed; the service does not automatically load `.env` outside Docker Compose.

| Variable | Purpose |
| --- | --- |
| `OUTBREAK_API_KEY` | Optional bearer key for uploads and signal reviews. |
| `OUTBREAK_CORS_ORIGINS` | Comma-separated browser origins. Configure narrowly in deployment. |
| `OUTBREAK_DB_PATH` | SQLite database path; default `data/outbreak.sqlite3`. Persist/back up this file. |
| `VITE_API_URL` | API base URL baked into the frontend bundle. |

Health, catalog, and overview routes are public by default. Put the application behind an identity-aware gateway and network controls for deployment; do not treat the optional API key as user identity or authorization by role.

## Container

Run `docker compose up --build`; the dashboard is served on port 8080 and API on port 8000. Persist the `outbreak-data` volume. Set `.env` from `.env.example` before startup. The frontend build uses `http://localhost:8000` as the browser API URL by default; customize `VITE_API_URL` at build time for other hosting topologies.

## Production deployment considerations

This repo is a development-ready reference implementation, **not certified public-health infrastructure**. Before real operational use, add authentication/authorization and audit trails, TLS and secret management, managed durable storage/backups, upload malware/content controls and retention policy, provider-specific data validation and provenance, observability/incident procedures, dependency lock/review, and formal validation with epidemiologists. The sample's heuristic thresholds are not calibrated to any disease, location, season, or reporting system. Do not use it as the sole basis for public communication, resource allocation, or intervention decisions.
