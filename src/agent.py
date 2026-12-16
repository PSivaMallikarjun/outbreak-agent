"""Transparent population-level outbreak signal detection."""

from __future__ import annotations

import numpy as np
import pandas as pd


def demo_rows(days: int = 140) -> list[dict]:
    """Deterministic synthetic counts for product exploration, never real surveillance."""
    end = pd.Timestamp.now(tz="UTC").normalize().tz_localize(None)
    rng = np.random.default_rng(20261216)
    rows: list[dict] = []
    places = [("North District", 1.0), ("Riverside", .78), ("East Valley", .60), ("Lake County", .42), ("Pine Ridge", .29), ("Central Ward", .90)]
    for illness, base in (("Influenza-like illness", 28), ("Gastroenteritis", 17), ("Dengue-like illness", 12)):
        for location, scale in places:
            for offset in range(days):
                day = end - pd.Timedelta(days=days - offset - 1)
                weekly = 1 + .18 * np.sin((offset / 7) * 2 * np.pi)
                seasonal = 1 + .12 * np.sin(offset / 17 + scale)
                bump = 1.0
                if illness == "Influenza-like illness" and location == "North District" and offset >= days - 17:
                    bump = 2.1 + .45 * (offset - (days - 17)) / 17
                if illness == "Dengue-like illness" and location == "Riverside" and days - 12 <= offset < days - 4:
                    bump = 1.9
                count = int(max(0, rng.poisson(base * scale * weekly * seasonal * bump)))
                rows.append({"date": day.date().isoformat(), "disease": illness, "location": location, "cases": count, "population": 100_000, "source": "synthetic-demo"})
    return rows


def analyze_series(rows: list[dict], disease: str = "all", location: str = "all") -> dict:
    frame = pd.DataFrame(rows)
    if frame.empty:
        raise ValueError("No surveillance observations are available")
    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=["date"])
    if disease.lower() != "all":
        frame = frame[frame.disease.str.casefold() == disease.casefold()]
    if location.lower() != "all":
        frame = frame[frame.location.str.casefold() == location.casefold()]
    if frame.empty:
        raise ValueError("No observations match the requested filters")
    latest = frame.date.max().normalize()
    all_dates = pd.date_range(end=latest, periods=84, freq="D")
    daily = frame.groupby(["date", "disease", "location"], as_index=False).agg(cases=("cases", "sum"), population=("population", "max"), source=("source", "first"))
    daily["date"] = pd.to_datetime(daily.date).dt.normalize()
    items = []
    for (illness, place), group in daily.groupby(["disease", "location"]):
        series = group.set_index("date").cases.reindex(all_dates, fill_value=0).astype(float)
        current = float(series.iloc[-7:].sum())
        history = series.iloc[-63:-7]
        weekly = history.rolling(7).sum().dropna()
        baseline = float(weekly.mean()) if len(weekly) else 0.0
        spread = float(weekly.std(ddof=0)) if len(weekly) else 0.0
        prior_coverage = int((group.date < latest - pd.Timedelta(days=6)).sum())
        z_score = (current - baseline) / max(spread, np.sqrt(max(baseline, 1.0)))
        ratio = current / max(baseline, 1.0)
        if prior_coverage < 56:
            level = "Insufficient data"
        elif z_score >= 3.0 and ratio >= 2.0:
            level = "High"
        elif z_score >= 2.0 and ratio >= 1.5:
            level = "Elevated"
        else:
            level = "Watch" if ratio >= 1.25 else "Expected"
        pop_values = group.population.dropna()
        population = int(pop_values.iloc[-1]) if len(pop_values) else None
        items.append({"disease": illness, "location": place, "current_7d": int(current), "baseline_7d": round(baseline, 1), "change_pct": round((ratio - 1) * 100, 1), "z_score": round(float(z_score), 2), "level": level, "prior_coverage_days": prior_coverage, "population": population, "rate_per_100k": round(current / population * 100_000, 1) if population else None})
    items.sort(key=lambda item: ({"High": 0, "Elevated": 1, "Watch": 2, "Expected": 3, "Insufficient data": 4}[item["level"]], -item["z_score"]))
    filtered = daily[daily.date >= latest - pd.Timedelta(days=83)]
    total = filtered.groupby("date").cases.sum().reindex(all_dates, fill_value=0)
    output_series = []
    for day, value in total.items():
        previous = daily[daily.date < day].groupby("date").cases.sum().reindex(pd.date_range(end=day - pd.Timedelta(days=1), periods=56, freq="D"), fill_value=0)
        prior_week = previous.rolling(7).sum().dropna()
        expected = float(prior_week.mean()) if len(prior_week) else 0
        output_series.append({"date": day.date().isoformat(), "cases": int(value), "expected": round(expected, 1)})
    alerts = [item for item in items if item["level"] in ("High", "Elevated")]
    sources = sorted(set(frame.source.fillna("unknown").astype(str)))
    return {"as_of": latest.date().isoformat(), "filters": {"disease": disease, "location": location}, "source": "synthetic-demo" if sources == ["synthetic-demo"] else "uploaded surveillance data", "sources": sources, "summary": {"cases_7d": int(sum(i["current_7d"] for i in items)), "active_signals": len(alerts), "locations_monitored": int(daily.location.nunique()), "diseases_tracked": int(daily.disease.nunique()), "data_days": int(filtered.date.nunique())}, "series": output_series, "locations": items, "alerts": alerts, "method": "7-day observed counts compared with rolling prior 8-week baseline; thresholds are screening signals, not outbreak confirmation.", "disclaimer": "Population-level screening support only. Signals require review by qualified public-health staff and local epidemiological context; this tool is not for diagnosis or individual medical decisions."}
