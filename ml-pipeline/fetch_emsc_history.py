"""Download the EMSC catalogue (M>=3) for the ASEAN box, 2009 onwards, one file per quarter.

EMSC merges regional networks such as BMKG, so it lists many small events USGS does not.
Existing files are kept, so an interrupted run can be repeated. Raw files are not committed.
"""
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

OUT = Path(__file__).parent / "data" / "emsc_history"
URL = "https://www.seismicportal.eu/fdsnws/event/1/query"
BOX = dict(minlat=-13, maxlat=31, minlon=88, maxlon=144)
LIMIT = 20000


def quarter(start):
    path = OUT / f"{start:%Y%m}.txt"
    if path.exists():
        return start, "kept"
    end = min(start + pd.DateOffset(months=3), pd.Timestamp("2026-12-17"))
    query = dict(BOX, format="text", minmag=3, limit=LIMIT, start=f"{start:%Y-%m-%d}", end=f"{end:%Y-%m-%d}")
    for attempt in range(4):
        try:
            r = requests.get(URL, params=query, timeout=60)
            if r.status_code == 200:
                rows = r.text.count("\n")
                assert rows < LIMIT - 5, "quarter reached the row limit"
                path.write_text(r.text, encoding="utf-8")
                return start, rows
        except requests.RequestException:
            pass
        time.sleep(3 * (attempt + 1))
    return start, "failed"


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        for start, rows in pool.map(quarter, pd.date_range("2009-01-01", "2026-12-01", freq="3MS")):
            print(f"{start:%Y-%m}", rows, flush=True)
