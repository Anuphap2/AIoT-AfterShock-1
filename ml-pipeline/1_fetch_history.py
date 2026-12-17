"""
Step 1: Fetch 5-10 years of historical ASEAN earthquakes from USGS FDSNWS
and supplement smaller regional events (< M4.0) from EMSC FDSNWS.

Bounding box (ASEAN + Thailand & neighbors):
  Latitude:  -11.0 to 29.0
  Longitude:  92.0 to 141.0
"""

from __future__ import annotations

import io
import json
import math
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from scipy.spatial import cKDTree

DATA_DIR = Path(__file__).parent / "data"
OUTPUT_CSV = DATA_DIR / "asean_quakes_raw.csv"

ASEAN_BBOX = {
    "minlatitude": -11.0,
    "maxlatitude": 29.0,
    "minlongitude": 92.0,
    "maxlongitude": 141.0,
}

USGS_FDSN_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
EMSC_FDSN_URL = "https://www.seismicportal.eu/fdsnws/event/1/query"
EARTH_RADIUS_KM = 6371.0


def latlon_to_unit_xyz(lat_deg: np.ndarray, lon_deg: np.ndarray) -> np.ndarray:
    lat = np.radians(lat_deg)
    lon = np.radians(lon_deg)
    cos_lat = np.cos(lat)
    return np.column_stack((cos_lat * np.cos(lon), cos_lat * np.sin(lon), np.sin(lat)))


def chord_to_km(chord_dist: float) -> float:
    return 2.0 * EARTH_RADIUS_KM * math.asin(min(1.0, chord_dist / 2.0))


def km_to_chord(km: float) -> float:
    return 2.0 * math.sin(min(math.pi / 2.0, km / (2.0 * EARTH_RADIUS_KM)))


def fetch_usgs_history(start_year: int = 2019, min_mag: float = 3.5) -> pd.DataFrame:
    """Fetch USGS ASEAN catalog in 6-month windows to stay under 20,000-row API cap."""
    frames: list[pd.DataFrame] = []
    # Cap endtime at real-world UTC now (never pass future dates beyond server clock)
    now_utc = datetime.now(timezone.utc)
    cursor = datetime(start_year, 1, 1, tzinfo=timezone.utc)

    print(f"[USGS] Fetching ASEAN catalog from {cursor.date()} (M >= {min_mag})...")
    while cursor < now_utc:
        next_cursor = min(cursor + timedelta(days=182), now_utc)
        params: dict[str, str | float] = {
            "format": "csv",
            "starttime": cursor.strftime("%Y-%m-%dT%H:%M:%S"),
            "minmagnitude": min_mag,
            "orderby": "time-asc",
            **ASEAN_BBOX,
        }
        # Only attach endtime if strictly in the past relative to cursor+182d
        if next_cursor < now_utc:
            params["endtime"] = next_cursor.strftime("%Y-%m-%dT%H:%M:%S")

        for attempt in range(3):
            try:
                resp = requests.get(USGS_FDSN_URL, params=params, timeout=45)
                if resp.status_code == 204 or not resp.text.strip():
                    break
                if resp.status_code == 400 and "endtime" in params:
                    # Handle clock ahead of USGS server clock
                    params.pop("endtime", None)
                    continue
                resp.raise_for_status()
                df = pd.read_csv(io.StringIO(resp.text))
                if not df.empty:
                    frames.append(df)
                    print(
                        f"  chunk {cursor.date()} -> {next_cursor.date()}: {len(df):,} events"
                    )
                break
            except requests.RequestException as exc:
                if attempt == 2:
                    print(f"  [WARN] USGS chunk {cursor.date()} failed: {exc}")
                time.sleep(1.5 * (attempt + 1))

        if "endtime" not in params:
            break
        cursor = next_cursor

    if not frames:
        return pd.DataFrame()

    raw = pd.concat(frames, ignore_index=True)
    raw = raw.drop_duplicates(subset=["id"])
    parsed_time = pd.to_datetime(raw["time"], utc=True, errors="coerce")
    epoch = pd.Timestamp("1970-01-01", tz="UTC")
    time_ms = ((parsed_time - epoch) // pd.Timedelta("1ms")).astype("Int64")
    df_out = pd.DataFrame(
        {
            "id": raw["id"].astype(str),
            "source": "USGS",
            "mag": pd.to_numeric(raw["mag"], errors="coerce"),
            "mag_type": raw["magType"].fillna("unknown").astype(str),
            "lat": pd.to_numeric(raw["latitude"], errors="coerce"),
            "lon": pd.to_numeric(raw["longitude"], errors="coerce"),
            "depth": pd.to_numeric(raw["depth"], errors="coerce").fillna(10.0).clip(lower=0.0),
            "place": raw["place"].fillna("ASEAN Region").astype(str),
            "time_ms": time_ms,
        }
    )
    df_out = df_out.dropna(subset=["mag", "lat", "lon", "time_ms"]).copy()
    df_out["time_ms"] = df_out["time_ms"].astype("int64")
    return df_out


def fetch_emsc_supplement(limit: int = 3000, min_mag: float = 2.0) -> pd.DataFrame:
    """Fetch recent regional EMSC events to supplement sub-M4.0 detections."""
    params = {
        "format": "json",
        "limit": limit,
        "minlat": ASEAN_BBOX["minlatitude"],
        "maxlat": ASEAN_BBOX["maxlatitude"],
        "minlon": ASEAN_BBOX["minlongitude"],
        "maxlon": ASEAN_BBOX["maxlongitude"],
        "minmag": min_mag,
    }
    print(f"[EMSC] Fetching supplemental regional events (M >= {min_mag}, limit={limit})...")
    try:
        resp = requests.get(EMSC_FDSN_URL, params=params, timeout=45)
        if resp.status_code == 204 or not resp.text.strip():
            return pd.DataFrame()
        resp.raise_for_status()
        payload = resp.json()
    except (requests.RequestException, json.JSONDecodeError) as exc:
        print(f"  [WARN] EMSC fetch failed (continuing with USGS only): {exc}")
        return pd.DataFrame()

    rows = []
    for feat in payload.get("features", []):
        props = feat.get("properties", {})
        geom = feat.get("geometry", {})
        coords = geom.get("coordinates", [])
        if len(coords) < 2:
            continue
        t_str = props.get("time")
        if not t_str:
            continue
        ts = pd.to_datetime(t_str, utc=True, errors="coerce")
        if pd.isna(ts):
            continue
        ts_ms = int((ts - pd.Timestamp("1970-01-01", tz="UTC")) // pd.Timedelta("1ms"))
        depth = abs(float(props.get("depth", coords[2] if len(coords) > 2 else 10.0)))
        rows.append(
            {
                "id": f"emsc_{feat.get('id', props.get('unid', ''))}",
                "source": "EMSC",
                "mag": float(props.get("mag", np.nan)),
                "mag_type": str(props.get("magtype") or "unknown"),
                "lat": float(coords[1]),
                "lon": float(coords[0]),
                "depth": max(0.0, depth),
                "place": str(props.get("flynn_region") or "ASEAN Region"),
                "time_ms": ts_ms,
            }
        )

    df = pd.DataFrame(rows)
    if not df.empty:
        df = df.dropna(subset=["mag", "lat", "lon", "time_ms"])
        print(f"  EMSC fetched: {len(df):,} events")
    return df


def deduplicate_catalog(
    df: pd.DataFrame, max_time_diff_ms: int = 60_000, max_dist_km: float = 50.0
) -> pd.DataFrame:
    """
    Deduplicate multi-agency events: |dt| <= 60s AND Haversine <= 50 km.
    Priority: USGS > EMSC. Uses cKDTree for fast spatial candidate search.
    """
    if df.empty:
        return df

    priority = {"USGS": 0, "TMD": 1, "EMSC": 2}
    work = df.copy()
    work["_prio"] = work["source"].map(lambda s: priority.get(s, 9))
    work = work.sort_values(["_prio", "time_ms"]).reset_index(drop=True)

    xyz = latlon_to_unit_xyz(work["lat"].to_numpy(), work["lon"].to_numpy())
    tree = cKDTree(xyz)
    chord_r = km_to_chord(max_dist_km)
    times = work["time_ms"].to_numpy()
    sources = work["source"].to_numpy()

    keep = np.ones(len(work), dtype=bool)
    merged_sources: list[list[str]] = [[s] for s in sources]

    for i in range(len(work)):
        if not keep[i]:
            continue
        neighbors = tree.query_ball_point(xyz[i], r=chord_r)
        for j in neighbors:
            if j <= i or not keep[j]:
                continue
            if abs(int(times[j]) - int(times[i])) <= max_time_diff_ms:
                keep[j] = False
                if sources[j] not in merged_sources[i]:
                    merged_sources[i].append(sources[j])

    result = work.loc[keep].drop(columns=["_prio"]).copy()
    result["merged_sources"] = [
        json.dumps(merged_sources[idx]) for idx in np.flatnonzero(keep)
    ]
    result = result.sort_values("time_ms").reset_index(drop=True)
    return result


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    usgs_df = fetch_usgs_history(start_year=2019, min_mag=3.5)
    emsc_df = fetch_emsc_supplement(limit=3000, min_mag=2.0)

    combined = pd.concat([usgs_df, emsc_df], ignore_index=True)
    if combined.empty:
        raise RuntimeError("No earthquake records retrieved from USGS or EMSC.")

    before = len(combined)
    deduped = deduplicate_catalog(combined)
    after = len(deduped)
    deduped.to_csv(OUTPUT_CSV, index=False)

    min_dt = pd.to_datetime(deduped["time_ms"].min(), unit="ms", utc=True)
    max_dt = pd.to_datetime(deduped["time_ms"].max(), unit="ms", utc=True)
    print(
        f"[DONE] Saved {after:,} deduplicated events (removed {before - after:,} duplicates) "
        f"spanning {min_dt.date()} to {max_dt.date()} -> {OUTPUT_CSV}"
    )


if __name__ == "__main__":
    main()
