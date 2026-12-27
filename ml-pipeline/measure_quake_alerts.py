"""How complete, how late and how accurate is the earthquake notification itself?

Run fetch_quake_alerts.py first. Reads files only; writes output/quake_alert_report.json.
  live   what the deployed Worker stored and when, since receipts began on 2026-12-19
  year   what the sources published over one year, using USGS product history
GEOFON is the only catalogue here that the Worker does not read, so it is the independent check.
A USGS event counts as published when the earliest retained origin from USGS itself ("us") appeared;
tsunami-centre origins are left out because some carry a wrong clock. If that is over a day after the
earthquake, the first version was not kept or the event was added late, so its delay is unknown.
"""
import json

import numpy as np
import pandas as pd

import site_hazard as sh

from fetch_quake_alerts import OUT
from pathlib import Path

REPORT = Path(__file__).parent / "output" / "quake_alert_report.json"
MINUTE = 60_000
FRESH_MIN = 30      # MAINSHOCK_FRESH_MS and FRESH_QUAKE_MS in the Worker
MAJOR = 5.5         # MAJOR_MAINSHOCK_MAG
KNOWN_MIN = 24*60
DEDUP = dict(seconds=60, km=50)     # dedup.ts
SAME = dict(seconds=120, km=200)    # generous: is this the same earthquake in another catalogue?


def km(lat1, lon1, lat2, lon2):
    a, b, c, d = (np.radians(np.asarray(v, float)) for v in (lat1, lon1, lat2, lon2))
    h = np.sin((c-a)/2)**2 + np.cos(a)*np.cos(c)*np.sin((d-b)/2)**2
    return 2 * 6371 * np.arcsin(np.sqrt(np.clip(h, 0, 1)))


def match(a, b, seconds, km_max):
    """Index in b of the closest event in time and place for each row of a, or -1."""
    bt = b.ms.to_numpy()
    order = np.argsort(bt)
    out = np.full(len(a), -1)
    for i, (t, lat, lon) in enumerate(zip(a.ms, a.lat, a.lon)):
        lo, hi = np.searchsorted(bt[order], [t-seconds*1000, t+seconds*1000+1])
        near = order[lo:hi]
        if len(near):
            d = km(lat, lon, b.lat.to_numpy()[near], b.lon.to_numpy()[near])
            cost = d/km_max + abs(bt[near]-t)/(seconds*1000)
            cost[d > km_max] = np.inf
            if np.isfinite(cost.min()):
                out[i] = near[cost.argmin()]
    return out


def wilson(k, n, z=1.96):
    if not n:
        return None
    p = k/n
    mid, half = (p + z*z/2/n)/(1+z*z/n), z*np.sqrt(p*(1-p)/n + z*z/4/n/n)/(1+z*z/n)
    return dict(found=int(k), of=int(n), pct=round(100*p, 1), low=round(100*(mid-half), 1), high=round(100*(mid+half), 1))


def spread(values):
    v = np.asarray(values, float)
    return dict(n=len(v), median=round(float(np.median(v)), 2), p90=round(float(np.percentile(v, 90)), 2),
                p95=round(float(np.percentile(v, 95)), 2), max=round(float(v.max()), 2)) if len(v) else dict(n=0)


def catalogue(name):
    raw = pd.read_csv(OUT / f"{name}.txt", sep="|")
    t = pd.to_datetime(raw.Time, utc=True, format="ISO8601").astype("datetime64[ms, UTC]").astype("int64")
    df = pd.DataFrame(dict(id=raw["#EventID"], ms=t, lat=raw.Latitude, lon=raw.Longitude, depth=raw["Depth/km"], mag=raw.Magnitude))
    return df.dropna(subset=["mag"]).sort_values("ms").reset_index(drop=True)


def live_json(name):
    return json.loads((OUT / "live" / f"{name}.json").read_text(encoding="utf-8"))


def completeness(reference, stored, low):
    hit = match(reference, stored, SAME["seconds"], SAME["km"]) >= 0
    return {f"M{m}+": wilson(hit[reference.mag >= m].sum(), (reference.mag >= m).sum()) for m in low}


def publication():
    """First and last retained origin of each USGS event."""
    rows = []
    for path in sorted((OUT / "versions").glob("*.json")):
        event = json.loads(path.read_text(encoding="utf-8"))
        got = [o for o in event["origins"] if o["source"] == "us" and o["status"] != "DELETE" and None not in (o["magnitude"], o["latitude"], o["longitude"], o["depth"])]
        got.sort(key=lambda o: o["updateTime"])
        if not got:
            continue
        a, z = got[0], got[-1]
        rows.append(dict(id=event["id"], ms=event["time"], versions=len(got), delay=(a["updateTime"]-event["time"])/MINUTE,
                         lat=float(z["latitude"]), lon=float(z["longitude"]), mag=event["mag"],
                         firstMag=float(a["magnitude"]), shift=float(km(a["latitude"], a["longitude"], z["latitude"], z["longitude"])),
                         depthShift=abs(float(a["depth"])-float(z["depth"]))))
    return pd.DataFrame(rows)


def year_report(usgs, emsc, geofon):
    pub = publication()
    several = pub[(pub.versions > 1) & (pub.delay <= KNOWN_MIN)]
    delays = {}
    for m in (5., 5.5, 6.):
        d = pub[pub.mag >= m]
        known = d[d.delay <= KNOWN_MIN]
        delays[f"M{m}+"] = dict(minutes=spread(known.delay), laterThanFresh=wilson((known.delay > FRESH_MIN).sum(), len(known)),
                                unknown=int(len(d)-len(known)))
    pair = match(usgs, emsc, SAME["seconds"], SAME["km"])
    u, v = usgs[pair >= 0].reset_index(drop=True), emsc.iloc[pair[pair >= 0]].reset_index(drop=True)
    d, dt, big = km(u.lat, u.lon, v.lat, v.lon), abs(u.ms-v.ms)/1000, (u.mag >= 5).to_numpy()
    split = (d > DEDUP["km"]) | (dt > DEDUP["seconds"])
    both = pd.concat([usgs, emsc]).sort_values("ms").reset_index(drop=True)
    major = several[(several.mag >= MAJOR) | (several.firstMag >= MAJOR)]
    hourLater = geofon[geofon.mag >= 5].assign(ms=lambda x: x.ms + 60*MINUTE)
    return dict(
        matchedByChance=wilson((match(hourLater, both, SAME["seconds"], SAME["km"]) >= 0).sum(), len(hourLater)),
        coverageOfGeofon=dict(usgs=completeness(geofon, usgs, (5., 5.5, 6.)), emsc=completeness(geofon, emsc, (5., 5.5, 6.)),
                              either=completeness(geofon, both, (5., 5.5, 6.))),
        usgsFirstPublished=delays,
        eventsWithSeveralVersions=wilson(len(several), len(pub)),
        firstVersusLatest=dict(magnitude=spread(abs(several.firstMag-several.mag)), epicentreKm=spread(several["shift"]), depthKm=spread(several.depthShift)),
        majorThreshold=dict(startedBelow=wilson(((major.firstMag < MAJOR) & (major.mag >= MAJOR)).sum(), (major.mag >= MAJOR).sum()),
                            endedBelow=wilson(((major.firstMag >= MAJOR) & (major.mag < MAJOR)).sum(), (major.firstMag >= MAJOR).sum())),
        usgsVersusEmsc={name: dict(magnitude=spread(abs(u.mag-v.mag)[use]), epicentreKm=spread(d[use]),
                                   notMergedByWorker=wilson(split[use].sum(), use.sum()))
                        for name, use in (("M4+", np.ones(len(u), bool)), ("M5+", big))})


def duplicates(stored):
    """Stored pairs that are one earthquake: different agencies, within 60 s and 200 km."""
    pairs = []
    for i, a in stored.iterrows():
        near = stored[(stored.index > i) & (abs(stored.ms-a.ms) <= 60_000) & (stored.source != a.source)]
        for _, b in near.iterrows():
            d = float(km(a.lat, a.lon, b.lat, b.lon))
            if d <= SAME["km"]:
                pairs.append(dict(ids=[a.id, b.id], mag=[a.mag, b.mag], km=round(d), seconds=round(abs(a.ms-b.ms)/1000, 1)))
    return pairs


def first_receipts(stored, receipts, begin):
    """Minutes until the first of the three sources reached the Worker, for stored M>=4 events."""
    out = []
    for q in stored[(stored.mag >= 4) & (stored.ms >= begin)].itertuples():
        got = receipts[abs(receipts.origin_ms-q.ms) <= 30_000]
        if len(got):
            out.append(dict(mag=q.mag, minutes=round(float(got.delay.min()), 1), source=got.loc[got.delay.idxmin(), "source"]))
    return out


def shaking_reach(minutes):
    """How far strong shaking (median MMI >= 4) goes, against when the S wave gets there (4 km/s, shallow quake)."""
    out = {}
    distance = np.arange(5, 3000, 5.)
    for mag in (6., 7., 7.8):
        felt = distance[sh.median_mmi(mag, np.hypot(distance, 10), 0.) >= 4]
        far = float(felt.max()) if len(felt) else 0.
        out[f"M{mag}"] = dict(km=far, sWaveMinutes=round(far/4/60, 1), afterShaking=far/4/60 < minutes)
    return out


def live_report(usgs, emsc, geofon):
    latency, quakes, alerts = live_json("latency"), live_json("quakes"), live_json("alerts")["alerts"]
    begin, end = max(latency["trackingStartBySource"].values()), live_json("fetched")["ms"] - 24*60*MINUTE
    stored = pd.DataFrame([dict(id=q["id"], source=q["source"], ms=q["timeMs"], lat=q["lat"], lon=q["lon"], depth=q["depth"], mag=q["mag"]) for q in quakes["events"]])
    window = lambda df: df[(df.ms >= begin) & (df.ms <= end)].reset_index(drop=True)
    receipts = pd.DataFrame(latency["receipts"])
    receipts["delay"] = receipts.origin_to_receipt_ms / MINUTE
    receipts = receipts[receipts.classification == "live_ingestion"]
    first = first_receipts(stored, receipts, receipts.first_received_ms.min())
    revised = receipts.dropna(subset=["source_updated_ms"])
    ours = (revised.first_received_ms - revised.source_updated_ms)/1000
    table = {}
    both = pd.concat([usgs, emsc]).drop_duplicates("id")
    major = window(both[both.mag >= MAJOR].sort_values("ms"))
    sent = [a for a in alerts if a["alertType"] == "MAINSHOCK_MAJOR"]
    sent_df = pd.DataFrame([dict(ms=a["originMs"], lat=a["lat"], lon=a["lon"], mag=a["mag"], place=a["place"],
                                 delay=(a["createdMs"]-a["originMs"])/MINUTE) for a in sent])
    where = {n: match(sent_df, c, SAME["seconds"], SAME["km"]) for n, c in (("usgs", usgs), ("emsc", emsc), ("geofon", geofon))}
    for i, row in sent_df.iterrows():
        table[f"{pd.to_datetime(row.ms, unit='ms'):%Y-%m-%d %H:%M} {row.place}"] = dict(
            alertMag=row.mag, minutes=round(row.delay, 1), **{n: float(c.mag.iloc[where[n][i]]) if where[n][i] >= 0 else None
                                                            for n, c in (("usgs", usgs), ("emsc", emsc), ("geofon", geofon))})
    missed = major[match(major, sent_df, SAME["seconds"], SAME["km"]) < 0]
    return dict(
        window=[str(pd.to_datetime(v, unit="ms")) for v in (begin, end)],
        storedShareOf={n: completeness(window(c), stored, (4., 4.5, 5.)) for n, c in (("usgs", usgs), ("emsc", emsc), ("geofon", geofon))},
        workerSummary7Days=[{k: s[k] for k in ("source", "sampleCount", "p50Sec", "p95Sec", "maxSec")} for s in latency["summary"]],
        recentReceipts={s: dict(minutes=spread(g.delay), withinFresh=wilson((g.delay <= FRESH_MIN).sum(), len(g))) for s, g in receipts.groupby("source")},
        secondsFromSourceUpdateToReceipt={s: spread(ours[revised.source == s]) for s in revised.source.unique()},
        storedEvents=len(stored), storedTwice=duplicates(stored), firstSourceM4=first,
        strongShakingVersusFastestAlert=shaking_reach(min(row.delay for row in sent_df.itertuples())),
        majorAlerts=table, majorEventsWithoutAlert=[dict(id=r.id, time=str(pd.to_datetime(r.ms, unit="ms")), mag=r.mag) for r in missed.itertuples()])


def main():
    usgs, emsc, geofon = (catalogue(n) for n in ("usgs", "emsc", "geofon"))
    report = dict(method=__doc__, counts={n: len(c) for n, c in (("usgs", usgs), ("emsc", emsc), ("geofon", geofon))},
                  live=live_report(usgs, emsc, geofon), year=year_report(usgs, emsc, geofon))
    REPORT.write_text(json.dumps(report, indent=2, allow_nan=False, default=lambda v: v.item()) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("counts", "live", "year")}, indent=1, default=lambda v: v.item(), ensure_ascii=False))


if __name__ == "__main__":
    main()
