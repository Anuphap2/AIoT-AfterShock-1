"""Would BMKG or GEOFON tell the system about an earthquake sooner than EMSC does?

Run fetch_quake_alerts.py and fetch_fast_sources.py first. Writes output/fast_source_report.json.
  notice   official BMKG M>=5 notice; the id is the local time of issue
  first    first BMKG automatic solution with a magnitude, from BMKG's own log
  geofon   time GEOFON created the event. It publishes later, so this is a lower bound
  live     data/quake_alerts/first_seen.jsonl from watch_fast_sources.py, what a client really sees
The first three are the agencies' own clocks; only live proves public availability.
"""
import json
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pandas as pd

import measure_quake_alerts as q
import watch_fast_sources as w
from fetch_fast_sources import FAST

REPORT = Path(__file__).parent / "output" / "fast_source_report.json"
AREAS = {  # lat min, lat max, lon min, lon max
    "worker": (-11, 29, 92, 141),
    "indonesia": (-11, 6, 95, 141),
    "thailandMyanmarLaos": (6, 29, 92, 106),
}


def inside(df, area):
    a, b, c, d = AREAS[area]
    return (df.lat.between(a, b) & df.lon.between(c, d)).to_numpy()


def issued(event_id):
    return w.wib(f"{event_id[6:8]}-{event_id[4:6]}-{event_id[2:4]}", f"{event_id[8:10]}:{event_id[10:12]}:{event_id[12:14]}")


def read_history(text):
    rows = []
    for line in text.splitlines()[1:]:
        c = [v.strip() for v in line.split("|")]
        if len(c) >= 10 and c[7]:
            rows.append(dict(delay=float(c[1]), lat=float(c[2]), lon=float(c[3]), mag=float(c[7]), auto=c[9] == "A"))
    return pd.DataFrame(rows)


def geofon_created():
    ns, rows = {"q": "http://quakeml.org/xmlns/bed/1.2"}, {}
    for path in (FAST / "geofon").glob("*.xml"):
        for e in ET.parse(path).getroot().iter("{%s}event" % ns["q"]):
            made = e.find("q:creationInfo/q:creationTime", ns)
            o, m = e.find("q:origin", ns), e.find("q:magnitude/q:mag/q:value", ns)
            if made is None or o is None or m is None:
                continue
            at = lambda k: o.find(f"q:{k}/q:value", ns).text
            ms = pd.Timestamp(at("time")).tz_localize(None).value / 1e6
            rows[e.get("publicID")] = dict(ms=ms, lat=float(at("latitude")), lon=float(at("longitude")), mag=float(m.text),
                                           delay=(pd.Timestamp(made.text).tz_localize(None).value/1e6 - ms) / q.MINUTE)
    return pd.DataFrame(rows.values()).sort_values("ms").reset_index(drop=True)


def errors(events, truth):
    """Against the agreed later solution. An event with no counterpart may be false."""
    k = q.match(events, truth, q.SAME["seconds"], q.SAME["km"])
    a, b = events[k >= 0].reset_index(drop=True), truth.iloc[k[k >= 0]].reset_index(drop=True)
    diff = a.mag - b.mag
    return dict(confirmed=q.wilson(len(a), len(events)), magnitudeBias=round(float(diff.mean()), 2), magnitude=q.spread(abs(diff)),
                epicentreKm=q.spread(q.km(a.lat, a.lon, b.lat, b.lon)))


def live_pairs():
    if not w.LOG.exists():
        return {}
    seen = pd.DataFrame([json.loads(line) for line in w.LOG.read_text(encoding="utf-8").splitlines()])
    if seen.empty:
        return {}
    seen["delay"] = (seen.seenMs - seen.ms) / q.MINUTE
    seen = seen[seen.delay.between(-1, 120)].sort_values("seenMs")
    report = {"seen": {s: q.spread(g.delay) for s, g in seen.groupby("source")}, "sameEvent": []}
    base = seen[seen.source == "emsc"].reset_index(drop=True)
    for name in ("bmkg_quick", "bmkg_confirmed", "bmkg_warning", "geofon"):
        other = seen[seen.source == name].drop_duplicates("id").reset_index(drop=True)
        k = q.match(base, other, q.SAME["seconds"], q.SAME["km"]) if len(other) else []
        report["sameEvent"] += [dict(source=name, mag=float(base.mag[i]), minutes=round(float(other.delay[j]), 1), emscMinutes=round(float(base.delay[i]), 1))
                                for i, j in enumerate(k) if j >= 0]
    return report


def main():
    usgs, emsc = q.catalogue("usgs"), q.catalogue("emsc")
    stored = pd.DataFrame([dict(id=e["id"], ms=e["timeMs"], lat=e["lat"], lon=e["lon"], mag=e["mag"]) for e in q.live_json("quakes")["events"]])
    truth = pd.concat([usgs, emsc, stored]).sort_values("ms", kind="stable").reset_index(drop=True)

    notice = pd.DataFrame(w.parse_warning((FAST / "bmkg_last30event.xml").read_text(encoding="utf-8"))).sort_values("ms").reset_index(drop=True)
    notice["delay"] = [(issued(i)-ms)/q.MINUTE for i, ms in zip(notice.id, notice.ms)]
    strong = usgs[(usgs.mag >= 5) & (usgs.ms >= notice.ms.min()-1000)].reset_index(drop=True)
    got = q.match(strong, notice, q.SAME["seconds"], q.SAME["km"]) >= 0

    confirmed = pd.DataFrame(w.parse_confirmed((FAST / "bmkg_live30event.xml").read_text(encoding="utf-8")))
    first, final = [], confirmed.set_index("id").mag
    for e in confirmed.itertuples():
        log = read_history((FAST / "history" / f"{e.id}.txt").read_text(encoding="utf-8"))
        if len(log):
            first.append(dict(log.iloc[0], id=e.id, ms=e.ms, final=final[e.id]))
    first = pd.DataFrame(first)
    felt = first[(first.final >= 4) & inside(first, "worker")].reset_index(drop=True)
    alone = felt[(felt.ms >= stored.ms.min()) & (q.match(felt, stored, q.SAME["seconds"], q.SAME["km"]) < 0)]

    receipts = pd.DataFrame(q.live_json("latency")["receipts"])
    receipts = receipts[receipts.classification == "live_ingestion"]
    paired = []
    for e in first.itertuples():
        near = receipts[abs(receipts.origin_ms-e.ms) <= 15_000]
        if len(near):
            paired.append(dict(id=e.id, mag=float(e.final), bmkgFirst=round(e.delay, 1), ours=round(float(near.origin_to_receipt_ms.min()/q.MINUTE), 1)))
    alerts = []
    for a in q.live_json("alerts")["alerts"]:
        k = q.match(pd.DataFrame([dict(ms=a["originMs"], lat=a["lat"], lon=a["lon"])]), notice, q.SAME["seconds"], q.SAME["km"])[0]
        if a["alertType"] == "MAINSHOCK_MAJOR":
            alerts.append(dict(time=str(pd.to_datetime(a["originMs"], unit="ms")), ours=round((a["createdMs"]-a["originMs"])/q.MINUTE, 1), ourMag=a["mag"],
                               bmkg=round(float(notice.delay[k]), 1) if k >= 0 else None, bmkgMag=float(notice.mag[k]) if k >= 0 else None))

    geofon = geofon_created()
    geofon = geofon[(geofon.mag >= 5) & geofon.delay.between(0, q.KNOWN_MIN)].reset_index(drop=True)
    recent = emsc[(emsc.mag >= 4) & (emsc.ms >= confirmed.ms.min())].reset_index(drop=True)
    seen = q.match(recent, confirmed, q.SAME["seconds"], q.SAME["km"]) >= 0
    report = dict(
        method=__doc__,
        notice=dict(period=[str(pd.to_datetime(v, unit="ms")) for v in (notice.ms.min(), notice.ms.max())], minutes=q.spread(notice.delay),
                    errors=errors(notice, truth), coverageOfUsgsM5={k: q.wilson(got[m].sum(), m.sum()) for k, m in
                    dict(indonesia=inside(strong, "indonesia"), elsewhere=~inside(strong, "indonesia"), thailandMyanmarLaos=inside(strong, "thailandMyanmarLaos")).items()},
                    ourAlerts=alerts),
        first=dict(all=q.spread(first.delay), m4=q.spread(felt.delay), automatic=q.wilson(first.auto.sum(), len(first)), errorsM4=errors(felt, truth),
                   m4NotInOurDatabase=[dict(id=e.id, time=str(pd.to_datetime(e.ms, unit="ms")), mag=float(e.final), lat=e.lat, lon=e.lon) for e in alone.itertuples()],
                   coverageOfEmscM4={k: q.wilson(seen[m].sum(), m.sum()) for k, m in
                                     dict(indonesia=inside(recent, "indonesia"), elsewhere=~inside(recent, "indonesia"), thailandMyanmarLaos=inside(recent, "thailandMyanmarLaos")).items()},
                   sameEventAsOurReceipts=dict(n=len(paired), bmkg=q.spread([p["bmkgFirst"] for p in paired]), ours=q.spread([p["ours"] for p in paired]),
                                               bmkgSooner=q.wilson(sum(p["bmkgFirst"] < p["ours"] for p in paired), len(paired)))),
        geofon={k: q.spread(geofon.delay[m]) for k, m in dict(all=np.ones(len(geofon), bool), thailandMyanmarLaos=inside(geofon, "thailandMyanmarLaos")).items()},
        live=live_pairs())
    REPORT.write_text(json.dumps(report, indent=2, allow_nan=False, default=lambda v: v.item()) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "method"}, indent=1, default=lambda v: v.item()))


if __name__ == "__main__":
    main()
