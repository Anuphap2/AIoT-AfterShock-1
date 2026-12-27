"""Download USGS "Did You Feel It?" 10 km cells for felt M>=4 events around ASEAN.

One JSON per event goes to data/dyfi/. Files already there are skipped, so a stopped run resumes.
Only cells people reported from exist: a missing cell means unknown, not "no shaking".
"""
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

import requests

OUT = Path(__file__).parent / "data" / "dyfi"
API = "https://earthquake.usgs.gov/fdsnws/event/1/query"
AREA = dict(minlatitude=-12, maxlatitude=29, minlongitude=90, maxlongitude=142)
QUERY = dict(format="geojson", starttime="2016-12-14", endtime="2026-12-14", minmagnitude=4, minfelt=10, **AREA)
CELLS = "dyfi_geo_10km.geojson"


def get(url, **params):
    if urlparse(url).scheme != "https" or urlparse(url).hostname != "earthquake.usgs.gov":
        raise ValueError(f"Unexpected host: {url}")
    for attempt in range(4):
        try:
            reply = requests.get(url, params=params, timeout=60)
            if reply.status_code != 429 and reply.status_code < 500:
                reply.raise_for_status()
                return reply.json()
        except (requests.ConnectionError, requests.Timeout):
            pass
        time.sleep(2 ** (attempt + 1))
    raise RuntimeError(f"No answer from {url}")


def fetch(feature):
    event_id = feature["id"]
    if not event_id.isalnum():
        raise ValueError(f"Unexpected event id: {event_id!r}")
    path = OUT / f"{event_id}.json"
    if path.exists():
        return "cached"
    detail = get(API, format="geojson", eventid=event_id)
    products = detail["properties"]["products"].get("dyfi", [])
    content = {k.split("/")[-1]: v for k, v in products[0]["contents"].items()} if products else {}
    if CELLS not in content:
        return "no cells"
    lon, lat, depth = feature["geometry"]["coordinates"]
    q = feature["properties"]
    record = dict(id=event_id, timeMs=q["time"], mag=q["mag"], lat=lat, lon=lon, depth=depth, felt=q["felt"],
                  place=q["place"], cells=get(content[CELLS]["url"])["features"])
    part = path.with_suffix(".part")
    part.write_text(json.dumps(record), encoding="utf-8")
    part.replace(path)
    return "new"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    events = get(API, **QUERY)["features"]
    print(len(events), "events", flush=True)

    def attempt(feature):
        try:
            return fetch(feature)
        except Exception as error:
            print(feature["id"], error, flush=True)
            return "failed"

    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(attempt, events))
    print({r: results.count(r) for r in sorted(set(results))})
    print(round(sum(p.stat().st_size for p in OUT.glob("*.json")) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
