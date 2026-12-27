"""Step 5 of the site-shaking plan: freeze two models and the decision rule before new data exist.

  current  LogReg-55 averaged with Reasenberg-Jones, with the soil term. Copied from primary_model.json.
  poisson  Poisson regression on the same 55 features, no soil term, Bangkok offset kept.
           Refitted once on the same final 10-year window as the production model.
Writes output/locked/site_contest.json once. An existing lock is never overwritten.
Score later events with score_site_contest.py. Nothing here reaches the Worker.
"""
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.linear_model import PoissonRegressor
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

import export_primary as ep
import train_site_models as t
import train_watch as w
from elevated_data import DATA, END, GAP
from elevated_design import load
from elevated_fit import TEN, get_ids

HERE = Path(__file__).parent
LOCK = t.p.OUTPUT_DIR / "locked" / "site_contest.json"
# Anything that can change a score. Hashes ignore line endings, so a Windows checkout matches.
CODE = ("score_site_contest.py", "train_site_models.py", "eval_site_alerts.py", "site_hazard.py", "eval_policy_upgrade.py",
        "export_primary.py", "elevated_design.py", "spatial_etas.py", "train_watch.py", "audit_fixed_fp.py", "3_train_export.py", "2_prepare_geo.py")
RULE = dict(
    scoreFrom="2026-12-28T00:00:00Z",
    settleDays=7,
    primary="Expected log loss of P(MMI >= 3), sites within 500 km, nine checkpoints, next 24 h",
    looks=[dict(name="interim", originsBefore="2027-12-28T00:00:00Z", confidence=99),
           dict(name="final", originsBefore="2028-12-28T00:00:00Z", confidence=96)],
    poissonWins="The whole interval of the paired change is below zero and the MMI >= 4 loss is not higher",
    otherwise="Keep the current model",
    reference="Allen et al. (2012) without soil, Bangkok offset kept, scatter included, applied to USGS M>=4 aftershocks",
)


def file_hash(path):
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def content_hash(lock):
    body = {k: v for k, v in lock.items() if k != "sha256"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def dependencies():
    files = [HERE / name for name in CODE] + [t.p.VS30_JSON, t.p.FAULTS_GEOJSON]
    return {path.name: file_hash(path) for path in files}


def main():
    if LOCK.exists():
        raise SystemExit(f"{LOCK} exists. A lock is never replaced; start a new contest under another name.")
    now = datetime.now(timezone.utc)
    if now.isoformat() >= RULE["scoreFrom"]:
        raise SystemExit("Scoring would start in the past. Move scoreFrom first.")
    df, f, series = load()
    x = ep.build_x55(df, f, w.sequences(df, f, min_mag=3.5), np.load(DATA / "elevated_design.npz")["x"])
    counts = t.next_day_counts(series)
    ids = get_ids(f.origin, END-GAP-TEN, END-GAP)
    production = json.loads((t.p.OUTPUT_DIR / "primary_model.json").read_text(encoding="utf-8"))
    assert production["trainCount"] == len(ids), "Both models must share one training window"
    poisson = dict(mean=[], scale=[], weights=[], bias=[], clipZ=8., maxCount=500.)
    for j in range(len(t.M)):
        scale = StandardScaler().fit(x[ids, j])
        fit = PoissonRegressor(alpha=t.POISSON_ALPHA, max_iter=1000).fit(scale.transform(x[ids, j]), counts[ids, j])
        for key, value in (("mean", scale.mean_), ("scale", scale.scale_), ("weights", fit.coef_)):
            poisson[key].append(value.tolist())
        poisson["bias"].append(float(fit.intercept_))
    grid = json.loads(t.p.VS30_JSON.read_text(encoding="utf-8"))
    sites = {**t.e.THAI, **t.e.ASEAN}
    chosen = json.loads((t.p.OUTPUT_DIR / "site_model_report.json").read_text(encoding="utf-8"))["alarmThresholds"]
    lock = dict(
        lockedAt=now.isoformat(timespec="seconds"), rule=RULE,
        training=dict(start=str(f.origin.iloc[ids].min()), end=str(f.origin.iloc[ids].max()), n=len(ids)),
        temporal=production["temporal"], kernel=production["kernel"],
        current=dict({k: production[k] for k in ("weights", "bias", "low", "high")}, threshold=chosen["current"]["threshold"]),
        poisson=dict(poisson, threshold=chosen["best"]["threshold"]),
        sites=[dict(name=n, lat=xy[0], lon=xy[1], soilOffset=float(t.e.site_offset(*xy, grid)), plainOffset=float(o))
               for (n, xy), o in zip(sites.items(), t.offsets_without_soil(sites, grid))],
        dependencies=dependencies())
    lock["sha256"] = content_hash(lock)
    LOCK.parent.mkdir(exist_ok=True)
    with LOCK.open("x", encoding="utf-8") as out:
        out.write(json.dumps(lock, indent=1, allow_nan=False) + "\n")
    print("Locked", LOCK, lock["sha256"])


if __name__ == "__main__":
    with threadpool_limits(limits=4):
        main()
