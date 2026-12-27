"""Score the two locked site-shaking models on earthquakes after the lock.

  python score_site_contest.py             score every settled origin since the lock
  python score_site_contest.py --rehearse  run the same path on December 2026, before the lock (not evidence)

Downloads the USGS catalogue for the last two years plus the scored period. Origins count once
48 h have passed plus a week for USGS to revise them. A verdict exists only at the two fixed looks,
each using only origins before its date, so running this often cannot change the outcome.
Scores use the catalogue as it stands today, not what the live feed knew minutes after the event.
Writes output/locked/site_contest_scores.json.
"""
import hashlib
import importlib
import io
import json
import sys
import time

import numpy as np
import pandas as pd
import requests

import export_primary as ep
import lock_site_contest as lk
import spatial_etas as sp
import train_site_models as t
import train_watch as w
from elevated_design import design

p, M = t.p, t.M
geo = importlib.import_module("2_prepare_geo")
USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query"
BOX = dict(minlatitude=-11, maxlatitude=29, minlongitude=92, maxlongitude=141)
OUT = lk.LOCK.with_name("site_contest_scores.json")
WINDOW = pd.Timedelta(hours=48)


def read_lock():
    lock = json.loads(lk.LOCK.read_text(encoding="utf-8"))
    if lk.content_hash(lock) != lock["sha256"]:
        raise SystemExit("The lock file was edited. Restore it from git before scoring.")
    changed = [name for name, value in lk.dependencies().items() if lock["dependencies"].get(name) != value]
    return lock, changed


def fetch(start, end):
    frames = []
    while start < end:
        stop = min(start + pd.Timedelta(days=180), end)
        query = dict(format="csv", starttime=start.strftime("%Y-%m-%dT%H:%M:%S"), endtime=stop.strftime("%Y-%m-%dT%H:%M:%S"),
                     minmagnitude=3.5, orderby="time-asc", **BOX)
        for attempt in range(4):
            try:
                reply = requests.get(USGS, params=query, timeout=60)
                reply.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 3:
                    raise
                time.sleep(2 ** (attempt+1))
        raw = pd.read_csv(io.BytesIO(reply.content))
        if len(raw) >= 20000:
            raise RuntimeError("USGS row limit reached; use shorter chunks")
        frames.append(raw)
        start = stop
    raw = pd.concat(frames, ignore_index=True).drop_duplicates("id")
    raw["time_ms"] = pd.to_datetime(raw.time, utc=True, format="ISO8601").astype("datetime64[ms, UTC]").astype("int64")
    raw["depth"] = raw.depth.fillna(10.).clip(0, 700)
    raw["source"] = "USGS"
    raw = raw.rename(columns={"latitude": "lat", "longitude": "lon"})
    return raw[["id", "source", "time_ms", "mag", "lat", "lon", "depth"]].sort_values("time_ms").reset_index(drop=True)


def training_vs30(lat, lon):
    """Epicentre Vs30 on the 0.25 degree proxy grid both models were trained with.

    The newer USGS grid would shift this feature. mlInference.ts keeps the old values for the same reason."""
    row, col = (min(top, max(0, int((v-low)//.25))) for v, low, top in ((lat, -11., 159), (lon, 92., 195)))
    return float(geo._geotechnical_vs30_asean(-11 + (row+.5)*.25, 92 + (col+.5)*.25))


def origins(df):
    rows, _ = p.build_sequence_dataset(df, p.load_fault_vertex_tree(p.FAULTS_GEOJSON),
                                       json.loads(p.VS30_JSON.read_text(encoding="utf-8")), obs_hours=5/60)
    f = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
    f["vs30"] = [training_vs30(a, b) for a, b in zip(f.lat, f.lon)]
    f["origin"] = pd.to_datetime(f.time_ms, unit="ms", utc=True)
    return f


def features(df, f, lock):
    series = w.sequences(df, f)
    x27, _ = design(df, f, series, sp.geometry(df, f, series), lock["temporal"], lock["kernel"])
    early = w.sequences(df, f, min_mag=3.5)
    return series, early, x27, ep.build_x55(df, f, early, x27)


def predict(x, lock):
    """Locked weights only: P(aftershock) from the current model, expected 24 h count from Poisson."""
    a, b = lock["current"], lock["poisson"]
    scores = np.column_stack([ep.predict_folded(np.array(a["weights"][j]), a["bias"][j], x[:, j]) for j in range(len(M))])
    counts = np.column_stack([np.exp(np.clip((x[:, j]-b["mean"][j])/b["scale"][j], -b["clipZ"], b["clipZ"]) @ np.array(b["weights"][j])
                                     + b["bias"][j]) for j in range(len(M))])
    return scores, np.minimum(counts, b["maxCount"])


def score(df, f, lock):
    series, early, x27, x55 = features(df, f, lock)
    sites = {s["name"]: (s["lat"], s["lon"]) for s in lock["sites"]}
    plain, soil = (np.array([s[k] for s in lock["sites"]]) for k in ("plainOffset", "soilOffset"))
    common = (df, f, early, series, x27, sites, plain, soil, lock["kernel"], lock["current"])
    return t.Data(common, [(np.arange(len(f)), *predict(x55, lock))])


def losses(data):
    """Per sequence: summed loss per level for both models, and the number of scored cells."""
    rows, out = np.ones(data.q.n, bool), {}
    for name in ("current", "poisson"):
        prob = data.probabilities(name)
        for k in (3, 4):
            out[name, k], cells = data.loss(prob[k], k, rows)
    return out, cells


def change(loss, cells, level, use, confidence, draws=10000):
    """Percent change of the Poisson loss against the current one, resampling sequences."""
    old, new, n = loss["current", level][use], loss["poisson", level][use], cells[use]
    if len(n) < 2 or old.sum() <= 0:
        return None
    pick = np.random.default_rng(0).integers(0, len(n), (draws, len(n)))
    below = old[pick].sum(1)
    ratio = 100 * ((new-old)[pick].sum(1)[below > 0] / below[below > 0])
    tail = (100-confidence) / 2
    return dict(point=round(float(100*(new-old).sum()/old.sum()), 2), low=round(float(np.percentile(ratio, tail)), 2),
                high=round(float(np.percentile(ratio, 100-tail)), 2))


def verdicts(loss, cells, origin, rule, now):
    """Fixed looks only. The first look that Poisson wins ends the contest."""
    out = []
    for look in rule["looks"]:
        before = pd.Timestamp(look["originsBefore"])
        row = dict(look, opens=str(before + WINDOW + pd.Timedelta(days=rule["settleDays"])))
        if now < pd.Timestamp(row["opens"]):
            out.append(dict(row, verdict="waiting"))
            continue
        use = np.asarray(origin < before)
        main, guard = change(loss, cells, 3, use, look["confidence"]), change(loss, cells, 4, use, look["confidence"])
        won = main is not None and guard is not None and main["high"] < 0 and guard["point"] <= 0
        last = look is rule["looks"][-1]
        out.append(dict(row, sequences=int(use.sum()), mmi3=main, mmi4=guard,
                        verdict="poisson wins" if won else "keep current" if last else "continue"))
        if won:
            break
    return out


def main():
    rehearse = "--rehearse" in sys.argv[1:]
    lock, changed = read_lock()
    rule, now = lock["rule"], pd.Timestamp.now(tz="UTC")
    start = pd.Timestamp("2026-12-01", tz="UTC") if rehearse else pd.Timestamp(rule["scoreFrom"])
    settled = now - WINDOW - (pd.Timedelta(0) if rehearse else pd.Timedelta(days=rule["settleDays"]))
    if changed:
        print("WARNING, files changed since the lock:", ", ".join(changed))
    if settled <= start:
        print(f"Nothing to score yet. First origins settle after {start + WINDOW + pd.Timedelta(days=rule['settleDays'])}.")
        return
    df = fetch(start - pd.DateOffset(years=2) - pd.Timedelta(days=10), now)
    f = origins(df)
    f = f[(f.origin >= start) & (f.origin < settled)].reset_index(drop=True)
    if f.empty:
        print("No M>=4.8 mainshock has settled yet.")
        return
    data = score(df, f, lock)
    loss, cells = losses(data)
    thai = np.array([s in t.e.THAI for s in data.q.sites])
    old, new = data.probabilities("current")[4], data.probabilities("poisson")[4]
    every = np.ones(len(f), bool)
    report = dict(
        scoredAt=str(now), lock=lock["sha256"], filesChangedSinceLock=changed, sequences=len(f),
        firstOrigin=str(f.origin.min()), lastOrigin=str(f.origin.max()),
        catalogueSha256=hashlib.sha256(df.to_csv(index=False).encode()).hexdigest(),
        progressNotAVerdict={f"mmi{k}": dict(change95=change(loss, cells, k, every, 95), reference=round(float(data.truth[k][data.near].sum()), 1),
                                            **{n: round(float(data.probabilities(n)[k][data.near].sum()), 1) for n in ("current", "poisson")})
                             for k in (3, 4)},
        alarms={area: dict(v8=data.q.consistent_alarms(data.q.v8, t.DELAY, chosen),
                           current=data.alarms(old, lock["current"]["threshold"], t.DELAY, chosen),
                           poisson=data.alarms(new, lock["poisson"]["threshold"], t.DELAY, chosen))
                for area, chosen in (("asean", None), ("thailand", thai))},
        looks=verdicts(loss, cells, f.origin, rule, now))
    if rehearse:
        report = dict(REHEARSAL="Events before the lock. Not evidence, not saved.", **report)
    else:
        OUT.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
