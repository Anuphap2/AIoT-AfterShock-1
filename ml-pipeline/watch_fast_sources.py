"""Log when each open feed first shows an earthquake: python watch_fast_sources.py [minutes]

Polls public files only and appends to data/quake_alerts/first_seen.jsonl. Nothing is sent to the Worker.
Events already listed at the first poll of a source are its baseline and are never timed.
GEOFON asks for at most one request a minute; the BMKG files are small and served uncached.
"""
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

from fetch_quake_alerts import EMSC, GEOFON, OUT, SHORT_BOX

LOG = OUT / "first_seen.jsonl"
BMKG = "https://bmkg-content-inatews.storage.googleapis.com/"


def stamp(text):
    return int(pd.Timestamp(re.sub(r"\s+", " ", text.strip().replace("/", "-")), tz="UTC").value // 10**6)


def wib(day, clock):
    return int(pd.to_datetime(f"{day} {clock.replace(' WIB', '')}", format="%d-%m-%y %H:%M:%S").value // 10**6) - 7*3_600_000


def parse_quick(text):
    for f in json.loads(text)["features"]:
        p, (lon, lat, *_) = f["properties"], f["geometry"]["coordinates"]
        yield dict(id=p["id"], ms=stamp(p["time"]), lat=float(lat), lon=float(lon), mag=float(p["mag"]), status=p["status"])


def parse_confirmed(text):
    for g in ET.fromstring(text).iter("gempa"):
        v = {c.tag: (c.text or "").strip() for c in g}
        yield dict(id=v["eventid"], ms=stamp(v["waktu"]), lat=float(v["lintang"]), lon=float(v["bujur"]), mag=float(v["mag"]), status=v["status"])


def parse_warning(text):
    """Official M>=5 notices. The event id is the local time at which the notice was issued."""
    for info in re.findall(r"<info>.*?</info>", text, re.S):
        v = {k: re.search(f"<{k}>(.*?)</{k}>", info, re.S) for k in ("date", "time", "coordinates", "magnitude", "eventid", "subject")}
        if any(m is None for m in v.values()):
            continue
        v = {k: m.group(1).strip() for k, m in v.items()}
        lon, lat = map(float, v["coordinates"].split(","))
        yield dict(id=v["eventid"], ms=wib(v["date"], v["time"]), lat=lat, lon=lon, mag=float(v["magnitude"]), status=v["subject"])


def parse_fdsn(text):
    for line in text.splitlines()[1:]:
        c = line.split("|")
        if len(c) > 10 and c[10]:
            yield dict(id=c[0], ms=stamp(c[1].replace("T", " ").rstrip("Z")), lat=float(c[2]), lon=float(c[3]), mag=float(c[10]), status="")


SOURCES = dict(
    bmkg_quick=(BMKG + "lastQL.json", {}, 15, parse_quick),
    bmkg_confirmed=(BMKG + "live30event.xml", {}, 30, parse_confirmed),
    bmkg_warning=(BMKG + "last30event.xml", {}, 30, parse_warning),
    geofon=(GEOFON, dict(format="text", limit=20, **SHORT_BOX), 65, parse_fdsn),
    emsc=(EMSC, dict(format="text", limit=60, minmag=2, **SHORT_BOX), 60, parse_fdsn))


def watch(name, until):
    url, query, every, parse = SOURCES[name]
    seen, modified, failures, polls = None, None, 0, 0
    session = requests.Session()
    while time.time() < until:
        begin = time.time()
        try:
            reply = session.get(url, params=query, timeout=20, headers={"If-Modified-Since": modified} if modified else {})
            now = int(time.time()*1000)
            if reply.status_code not in (204, 304):
                reply.raise_for_status()
                modified = reply.headers.get("Last-Modified")
                events = list(parse(reply.text))
                fresh = [e for e in events if seen is not None and e["id"] not in seen]
                seen = (seen or set()) | {e["id"] for e in events}
                with LOG.open("a", encoding="utf-8") as out:
                    for e in fresh:
                        out.write(json.dumps(dict(source=name, seenMs=now, **e)) + "\n")
                        print(name, e["id"], e["mag"], round((now-e["ms"])/60_000, 1), "min", flush=True)
            polls += 1
        except Exception as error:  # one bad reply must not end a long watch
            failures += 1
            print(name, "failed:", type(error).__name__, str(error)[:100], flush=True)
        time.sleep(max(1, every - (time.time()-begin)))
    print(name, "polls", polls, "failures", failures, flush=True)


def main():
    until = time.time() + 60 * float(sys.argv[1] if len(sys.argv) > 1 else 60)
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(len(SOURCES)) as pool:
        list(pool.map(lambda name: watch(name, until), SOURCES))


if __name__ == "__main__":
    main()
