"""SQLite storage for aggregate surveillance observations and reviewed signals."""

from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.getenv("OUTBREAK_DB_PATH", str(ROOT / "data" / "outbreak.sqlite3")))


def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript("""
      CREATE TABLE IF NOT EXISTS observations (
        date TEXT NOT NULL, disease TEXT NOT NULL, location TEXT NOT NULL,
        cases INTEGER NOT NULL CHECK(cases >= 0), population INTEGER,
        source TEXT NOT NULL, ingested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(date,disease,location,source)
      );
      CREATE INDEX IF NOT EXISTS idx_obs_date ON observations(date);
      CREATE TABLE IF NOT EXISTS signal_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT, disease TEXT NOT NULL, location TEXT NOT NULL,
        as_of TEXT NOT NULL, level TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
        note TEXT NOT NULL DEFAULT '', payload TEXT NOT NULL,
        UNIQUE(disease,location,as_of)
      );
    """)
    return con


def count_observations() -> int:
    with connect() as con:
        return int(con.execute("SELECT COUNT(*) FROM observations").fetchone()[0])


def list_observations() -> list[dict]:
    with connect() as con:
        return [dict(row) for row in con.execute("SELECT date,disease,location,cases,population,source FROM observations ORDER BY date")]


def insert_observations(rows: list[dict]) -> int:
    with connect() as con:
        before = con.total_changes
        con.executemany("INSERT INTO observations(date,disease,location,cases,population,source) VALUES(?,?,?,?,?,?) ON CONFLICT(date,disease,location,source) DO UPDATE SET cases=excluded.cases,population=excluded.population", [(r["date"], r["disease"], r["location"], r["cases"], r.get("population"), r["source"]) for r in rows])
        return con.total_changes - before


def review_signal(item: dict, as_of: str, status: str, note: str) -> dict:
    with connect() as con:
        con.execute("INSERT INTO signal_reviews(disease,location,as_of,level,status,note,payload) VALUES(?,?,?,?,?,?,?) ON CONFLICT(disease,location,as_of) DO UPDATE SET status=excluded.status,note=excluded.note,payload=excluded.payload", (item["disease"], item["location"], as_of, item["level"], status, note, json.dumps(item)))
        row = con.execute("SELECT * FROM signal_reviews WHERE disease=? AND location=? AND as_of=?", (item["disease"], item["location"], as_of)).fetchone()
        return dict(row)


def list_reviews(limit: int = 100) -> list[dict]:
    with connect() as con:
        return [dict(r) for r in con.execute("SELECT * FROM signal_reviews ORDER BY id DESC LIMIT ?", (limit,))]
