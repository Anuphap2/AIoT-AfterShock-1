"""Download what measure_quake_alerts.py needs. Read-only, resumable; files go to data/quake_alerts.

  live/      public GET endpoints of the deployed Worker (never /api/sync or /api/iot/status, which write)
  versions/  every published origin of each USGS M>=5 event in one year, superseded ones included
  *.csv/txt  USGS, EMSC and GEOFON catalogues for the same box
"""
import io
import json
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

from pathlib import Path

OUT = Path(__file__).parent / "data" / "quake_alerts"
API = "https://asean-aftershock-api.syncspace-api.workers.dev/api/"
USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query"
EMSC = "https://www.seismicportal.eu/fdsnws/event/1/query"
GEOFON = "https://geofon.gfz.de/fdsnws/event/1/query"
START, END = pd.Timestamp("2025-12-20"), pd.Timestamp("2026-12-27")
BOX = dict(minlatitude=-11, maxlatitude=29, minlongitude=92, maxlongitude=141)
SHORT_BOX = dict(minlat=-11, maxlat=29, minlon=92, maxlon=141)


def get(url, **query):
    for attempt in range(5):
        try:
            reply = requests.get(url, params=query, timeout=60)
            if reply.status_code == 204:
                return ""
            reply.raise_for_status()
            reply.encoding = "utf-8"
            return reply.text
        except requests.RequestException:
            if attempt == 4:
                raise
            time.sleep(2 ** (attempt+1))


def save(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    part.write_text(text, encoding="utf-8")
    part.replace(path)


def catalogue(name, url, box, **extra):
    """Monthly pieces, so no service limit is reached."""
    path = OUT / f"{name}.txt"
    if path.exists():
        return
    frames = []
    for a in pd.date_range(START, END, freq="30D"):
        b = min(a + pd.Timedelta(days=30), END)
        text = get(url, format="text", starttime=a.isoformat(), endtime=b.isoformat(), **box, **extra) if a < b else ""
        if text.strip():
            frames.append(pd.read_csv(io.StringIO(text), sep="|", dtype=str))
    save(path, pd.concat(frames).drop_duplicates("#EventID").to_csv(sep="|", index=False))
    print(name, sum(map(len, frames)), flush=True)


def versions(event):
    path = OUT / "versions" / f"{event}.json"
    if path.exists():
        return
    body = json.loads(get(USGS, format="geojson", eventid=event, includesuperseded="true"))
    keep = ("magnitude", "magnitude-type", "latitude", "longitude", "depth", "eventtime", "review-status")
    origins = [dict(source=o["source"], status=o["status"], updateTime=o["updateTime"], **{k: o["properties"].get(k) for k in keep})
               for o in body["properties"]["products"].get("origin", [])]
    save(path, json.dumps(dict(id=event, time=body["properties"]["time"], mag=body["properties"]["mag"], origins=origins)))


def main():
    for name, query in dict(latency={}, health={}, quakes=dict(hours=720, minMag=2, limit=1000), alerts=dict(limit=100)).items():
        save(OUT / "live" / f"{name}.json", get(API + name, **query))
    save(OUT / "live" / "fetched.json", json.dumps(dict(ms=int(time.time()*1000))))
    with ThreadPoolExecutor(3) as pool:
        jobs = {"usgs": pool.submit(catalogue, "usgs", USGS, BOX, minmagnitude=4),
                "emsc": pool.submit(catalogue, "emsc", EMSC, SHORT_BOX, minmag=4, limit=2000),
                "geofon": pool.submit(catalogue, "geofon", GEOFON, SHORT_BOX, minmag=4)}
        for name, job in jobs.items():
            try:
                job.result()
            except requests.RequestException as error:
                print("FAILED", name, type(error).__name__, str(error)[:150], flush=True)
    usgs = pd.read_csv(OUT / "usgs.txt", sep="|")
    ids = usgs.loc[usgs.Magnitude >= 5, "#EventID"].tolist()
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(versions, ids))
    print("versions", len(ids))


if __name__ == "__main__":
    main()
