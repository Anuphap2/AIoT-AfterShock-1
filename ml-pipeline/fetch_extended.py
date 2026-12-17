"""Supplement the frozen study with pre-2019 USGS records only."""
import importlib
import io
import time

import pandas as pd
import requests

fetch = importlib.import_module("1_fetch_history")
OUT = fetch.DATA_DIR / "extended_raw_usgs.csv"


def load_year(year):
    params = dict(format="csv", starttime=f"{year}-01-01", endtime=f"{year+1}-01-01",
                  minmagnitude=3.5, orderby="time-asc", **fetch.ASEAN_BBOX)
    for attempt in range(4):
        try:
            response = requests.get(fetch.USGS_FDSN_URL, params=params, timeout=45)
            response.raise_for_status()
            raw = pd.read_csv(io.BytesIO(response.content))
            t = pd.to_datetime(raw.time, utc=True, format="ISO8601")
            raw["time_ms"] = t.astype("datetime64[ms, UTC]").astype("int64")
            raw = raw[t.dt.year == year].copy()
            if len(raw) >= 20000 or raw.empty:
                raise ValueError(f"Unexpected volume for {year}")
            raw["depth"] = raw.depth.fillna(10.).clip(0, 700)
            raw["source"] = "USGS"
            print(year, len(raw), flush=True)
            return raw.rename(columns={"latitude": "lat", "longitude": "lon", "magType": "mag_type"})[
                ["id", "time_ms", "mag", "mag_type", "lat", "lon", "depth", "source"]]
        except requests.RequestException:
            if attempt == 3:
                raise
            time.sleep(2**attempt)


if __name__ == "__main__":
    catalog = pd.concat([load_year(y) for y in range(2007, 2019)], ignore_index=True)
    if catalog.id.duplicated().any() or catalog.isna().any().any():
        raise ValueError("Duplicate ID or missing catalog field")
    catalog.to_csv(OUT, index=False, lineterminator="\n")
    print("Total", len(catalog))
