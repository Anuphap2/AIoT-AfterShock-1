"""Offline two-year replay. Fit experimental forests in memory, never export.

The historical CSV is a retrospective catalog, not a log of feed arrivals.
The test interval is half-open in UTC. Reserve the following 48 hours for labels.
"""

import importlib
import json

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import brier_score_loss, confusion_matrix, roc_auc_score

pipeline = importlib.import_module("3_train_export")
START = pd.Timestamp("2024-12-14", tz="UTC")
END = START + pd.DateOffset(years=2)
BUFFER = pd.Timedelta(hours=48)
WINDOWS = pipeline.WINDOWS
TARGET = "y_aftershock_m4_24h"


def predict(x, y, train, test, seed=42):
    model = RandomForestClassifier(
        n_estimators=28, max_depth=4, min_samples_leaf=8, random_state=seed
    )
    model.fit(x.loc[train], y.loc[train])
    return model.predict_proba(x.loc[test])[:, 1]


def report(label, y, p):
    tn, fp, fn, tp = confusion_matrix(y, p >= 0.50, labels=[0, 1]).ravel()
    print(f"{label:24} {y.sum():4d} {brier_score_loss(y, p):.5f} "
          f"{roc_auc_score(y, p):.4f} {tp:4d} {fp:4d} {fn:4d} {tn:4d}")


def paired_delta(y, candidate, reference, blocks):
    """Paired Brier difference, resampling the 24 calendar-month blocks."""
    diff = (candidate - y) ** 2 - (reference - y) ** 2
    sums = np.bincount(blocks, weights=diff, minlength=24)
    sizes = np.bincount(blocks, minlength=24)
    draw = np.random.default_rng(42).integers(0, 24, size=(5000, 24))
    sample = sums[draw].sum(axis=1) / sizes[draw].sum(axis=1)
    lo, hi = np.quantile(sample, [0.025, 0.975])
    print(f"  delta Brier {diff.mean():+.5f}  95% block interval [{lo:+.5f}, {hi:+.5f}]")


def seed_check(frames, history, train, recent, before, test):
    """Sensitivity to random forests' sampling, not independent replications."""
    x = frames[6][pipeline.BASE_FEATURES]
    y = frames[6][TARGET]
    fixed = frames[24][TARGET]
    rows = []
    for seed in range(42, 52):
        def score(features, target, mask):
            p = predict(features, target, mask, test, seed)
            return brier_score_loss(target.loc[test], p)

        row = {
            "6h": score(x, y, train),
            "6h_local": score(x.join(history), y, train),
            "6h_recent": score(x, y, recent),
            "6h_all": score(x, y, before),
        }
        for hour in WINDOWS:
            row[f"day2_{hour}h"] = score(frames[hour][pipeline.BASE_FEATURES], fixed, train)
        rows.append(row)
    scores = pd.DataFrame(rows)
    print("Brier sensitivity across seeds 42..51")
    print(scores.agg(["mean", "min", "max"]).T.round(5))
    for a, b in [("6h_local", "6h"), ("6h_recent", "6h_all"),
                 ("day2_12h", "day2_6h"), ("day2_24h", "day2_6h")]:
        print(a, "lower than", b, int((scores[a] < scores[b]).sum()), "of", len(scores))


def main():
    if not pipeline.RAW_CSV.exists():
        raise SystemExit(f"Historical catalog required at {pipeline.RAW_CSV}")
    catalog = pd.read_csv(pipeline.RAW_CSV)
    catalog = catalog.loc[catalog.source == "USGS"].copy()
    dates = pd.to_datetime(catalog.time_ms, unit="ms", utc=True)
    if dates.max() < END + BUFFER:
        raise ValueError("Catalog ends before the last target window closes.")
    grid = json.loads(pipeline.VS30_JSON.read_text(encoding="utf-8"))
    tree = pipeline.load_fault_vertex_tree(pipeline.FAULTS_GEOJSON)
    frames = {}
    for hours in WINDOWS:
        frame, _ = pipeline.build_sequence_dataset(catalog, tree, grid, obs_hours=hours)
        frames[hours] = frame.set_index("event_id")
        if not frames[hours].index.is_unique:
            raise ValueError("Duplicate sequence IDs in catalog.")
    events = frames[24].join(catalog.set_index("id")[["lat", "lon"]])
    for frame in frames.values():
        pd.testing.assert_series_equal(frame.time_ms, events.time_ms)
    events["origin"] = pd.to_datetime(events.time_ms, unit="ms", utc=True)
    history = pipeline.local_history(catalog, events)
    # Warm up the spatial history, then purge event labels near the split.
    before = events.origin + BUFFER < START
    train = before & (events.origin - pd.DateOffset(years=2) >= dates.min())
    recent = train & (events.origin >= START - pd.DateOffset(years=2))
    test = (START <= events.origin) & (events.origin < END)
    bounds = [START + pd.DateOffset(months=i) for i in range(25)]
    blocks = pd.cut(events.origin.loc[test], bounds, right=False, labels=False).to_numpy()
    print("Test [start, end)", START, END, "n", test.sum())
    print("Train n (matched, recent two years, all)", train.sum(), recent.sum(), before.sum())
    print("Test M>=6, M>=7", (events.main_mag[test] >= 6).sum(), (events.main_mag[test] >= 7).sum())
    print("scenario                 pos  Brier   AUC      TP   FP   FN   TN")
    for fixed in (False, True):
        print("Target: (24h, 48h]" if fixed else "Target: next 24h from each issue time")
        predictions = {}
        for hours, frame in frames.items():
            y = frames[24 if fixed else hours][TARGET]
            actual = y.loc[test].to_numpy()
            x = frame[pipeline.BASE_FEATURES]
            base = predict(x, y, train, test)
            predictions[hours] = base
            enriched = predict(x.join(history), y, train, test)
            report(f"{hours}h RF", actual, base)
            report(f"{hours}h RF + 2y local", actual, enriched)
            paired_delta(actual, enriched, base, blocks)
            if hours == 6 and not fixed:
                report("6h RF recent train", actual, predict(x, y, recent, test))
                report("6h RF all train", actual, predict(x, y, before, test))
                report("6h Bayesian", actual, frame.bayesian_prob_24h.loc[test].to_numpy())
        if fixed:
            for hours in (1, 12, 24):
                print(f"  {hours}h vs 6h on the SAME target")
                paired_delta(actual, predictions[hours], predictions[6], blocks)
    seed_check(frames, history, train, recent, before, test)


if __name__ == "__main__":
    main()
