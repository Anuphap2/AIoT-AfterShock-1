"""Download the published timelines of BMKG and GEOFON for compare_fast_sources.py. Read-only, resumable.

  fast/bmkg_*         current BMKG lists: all located events of a week, confirmed ones, official M>=5 notices
  fast/history/*.txt  BMKG's own step-by-step solution log of each confirmed event
  fast/geofon/*.xml   GEOFON M>=4.5 for a year, with the time each event was created
"""
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

from fetch_quake_alerts import END, GEOFON, OUT, SHORT_BOX, START, get, save
from watch_fast_sources import BMKG, parse_confirmed

FAST = OUT / "fast"


def history(event):
    path = FAST / "history" / f"{event}.txt"
    if path.exists():
        return True
    reply = requests.get(f"{BMKG}history.{event}.txt", timeout=30)
    if reply.status_code in (403, 404):  # the bucket answers 403 for a file it does not have
        return False
    reply.raise_for_status()
    save(path, reply.text)
    return True


def geofon(a):
    path = FAST / "geofon" / f"{a:%Y%m%d}.xml"
    if not path.exists():
        b = min(a + pd.Timedelta(days=30), END)
        save(path, get(GEOFON, format="xml", minmag=4.5, starttime=a.isoformat(), endtime=b.isoformat(), **SHORT_BOX))
        time.sleep(1)


def main():
    for name in ("gempaQL.json", "live30event.xml", "last30event.xml"):
        save(FAST / f"bmkg_{name}", get(BMKG + name))
    ids = [e["id"] for e in parse_confirmed((FAST / "bmkg_live30event.xml").read_text(encoding="utf-8"))]
    with ThreadPoolExecutor(6) as pool:
        months = pool.submit(lambda: [geofon(a) for a in pd.date_range(START, END, freq="30D") if a < END])
        found = list(pool.map(history, ids))
        months.result()
    print("BMKG histories", sum(found), "of", len(ids))


if __name__ == "__main__":
    main()
