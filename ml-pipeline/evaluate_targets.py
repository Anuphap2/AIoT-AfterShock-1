"""Offline evaluation only. Never writes model files or changes alert thresholds.

Run with uv run python evaluate_targets.py. Use one preceding validation year
to choose rules, then replay the same two-year period as 3_train_export.py.
"""
import importlib
import json
import math

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

p = importlib.import_module("3_train_export")
GAP = pd.Timedelta(hours=48)
YEARS = pd.DateOffset(years=2)
EARLY = (5 / 60, 15 / 60, 30 / 60)


def probabilities(frame, start, stop):
    train = (frame.origin >= start - GAP - YEARS) & (frame.origin < start - GAP)
    test = (frame.origin >= start) & (frame.origin < stop)
    x = frame[p.FEATURE_COLUMNS].to_numpy(dtype=float)
    y = frame.y_aftershock_m4_24h.to_numpy(dtype=int)
    rf = p.forest().fit(x[train], y[train])
    score = np.clip(rf.predict_proba(x[test])[:, 1], .001, .995)
    bayes = frame.bayesian_prob_24h.to_numpy()[test]
    hybrid = np.clip(.6 * bayes + .4 * score, .001, .995)
    # A small comparison model with log-scaled counts and distances.
    z = x.copy()
    z[:, [1, 2, 6, 10]] = np.log1p(x[:, [1, 2, 6, 10]])
    glm = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500))
    glm.fit(z[train], y[train])
    return y[test], {"Hybrid": hybrid, "RF": score, "Logistic": glm.predict_proba(z[test])[:, 1]}


def rules(y, scores):
    """Select on validation only. Ties favor the higher threshold."""
    candidates = []
    for name, values in scores.items():
        for threshold in np.arange(1, 1001) / 1000:
            pred = values >= threshold
            tp = np.sum(pred & (y == 1))
            fp = np.sum(pred & (y == 0))
            candidates.append(dict(model=name, threshold=float(threshold),
                                   accuracy=np.mean(y == pred), recall=tp / y.sum(),
                                   f1=2 * tp / (np.sum(pred) + y.sum()), fp=fp))
    selected = {}
    for metric in ("accuracy", "f1"):
        row = max(candidates, key=lambda r: (r[metric], r["threshold"]))
        selected[metric] = (row["model"], row["threshold"])
    row = min((r for r in candidates if r["recall"] >= .95),
              key=lambda r: (r["fp"], -r["recall"], -r["threshold"]))
    selected["recall95"] = (row["model"], row["threshold"])
    return selected


def calibration(y, values):
    # Five fixed, equally wide probability intervals, matching the app.
    bins = []
    for i in range(5):
        mask = np.minimum((values * 5).astype(int), 4) == i
        if not mask.any():
            continue
        predicted, actual = values[mask].mean(), y[mask].mean()
        bins.append(dict(lower=i / 5, n=int(mask.sum()), predicted=predicted,
                         actual=actual, gap=abs(predicted - actual)))
    return dict(brier=brier_score_loss(y, values), bins=bins,
                ece=sum(b["gap"] * b["n"] for b in bins) / len(y),
                max_gap=max(b["gap"] for b in bins))


def evaluate(y, values, threshold):
    positive = values >= threshold
    tp = int(np.sum(positive & (y == 1)))
    fp = int(np.sum(positive & (y == 0)))
    fn = int(y.sum()) - tp
    tn = len(y) - tp - fp - fn
    return dict(accuracy=(tp + tn) / len(y), recall=tp / (tp + fn),
                precision=tp / (tp + fp) if tp + fp else None,
                tp=tp, fp=fp, fn=fn, tn=tn)


def event_coverage(df, origins, flags, hours, delay_minutes=0):
    """Count each smaller catalog event once. Replace a forecast at the next issue.
    A larger shock retires the current origin. This is a retrospective spatial
    proxy for sequence membership, not an agency-reviewed causal classification.
    """
    delay = delay_minutes / 60
    positive_origins = set()
    targets = df.loc[df.mag >= 4].sort_values("time_ms").reset_index(drop=True)
    tree = p.cKDTree(p.latlon_to_unit_xyz(targets.lat, targets.lon))
    coords = p.latlon_to_unit_xyz(origins.lat, origins.lon)
    found = {label: set() for label in flags}
    all_events, eligible, large, early = set(), set(), set(), set()
    watched = {k: set() for k in flags}
    matched = {k: set() for k in flags}
    for i, origin in enumerate(origins.itertuples()):
        radius = p.km_to_chord(p.wells_coppersmith_aftershock_radius(origin.main_mag))
        retired = 48
        for j in sorted(tree.query_ball_point(coords[i], radius)):
            dt = (int(targets.at[j, "time_ms"]) - origin.time_ms) / 3_600_000
            if dt <= 0 or dt > 48:
                continue
            mag = targets.at[j, "mag"]
            if mag > origin.main_mag + 0.1:
                retired = dt
                break
            if round(origin.main_mag - mag, 5) <= 0.1:
                continue
            event_id = targets.at[j, "id"]
            all_events.add(event_id)
            positive_origins.add(i)
            if mag >= 5:
                large.add(event_id)
            hour = max((h for h in hours if h + delay < dt), default=None)
            if hour is None:
                early.add(event_id)
                continue
            eligible.add(event_id)
            for label, by_hour in flags.items():
                if by_hour[hour][i]:
                    found[label].add(event_id)
                    matched[label].add(i)
        for label, by_hour in flags.items():
            if any(by_hour[h][i] for h in hours if h + delay < retired):
                watched[label].add(i)
    return {
        "positive_origins": len(positive_origins),
        "unique_m4": len(all_events), "before_any_checkpoint": len(all_events - eligible),
        "eligible": len(eligible), "unique_m5": len(large),
        "mandalay_m67_before_checkpoint": "us7000pn9z" in (early - eligible),
        "coverage": {label: dict(hits=len(events), hits_m5=len(events & large),
                                positive_origins_covered=len(matched[label]),
                                origins_watched=len(watched[label]),
                                origins_watched_no_hit=len(watched[label] - matched[label]),
                                missed=len(all_events - events), share=len(events)/len(all_events),
                                eligible_share=len(events)/len(eligible) if eligible else None)
                     for label, events in found.items()},
    }


def main():
    raw = pd.read_csv(p.RAW_CSV)
    df = raw.loc[raw.source == "USGS"]
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    tree = p.load_fault_vertex_tree(p.FAULTS_GEOJSON)
    dates = pd.to_datetime(df.time_ms, unit="ms", utc=True)
    end = (dates.max() - GAP).floor("D")
    split = end - YEARS
    val_start = split - GAP - pd.DateOffset(years=1)
    if val_start - GAP - 2 * YEARS < dates.min():
        raise ValueError("Insufficient catalog for historical features")
    print("Validation UTC [start,end)", val_start, split - GAP)
    print("Evaluation UTC [start,end)", split, end)
    results, flags = {}, {}
    for h in (*p.WINDOWS, *EARLY):
        rows, _ = p.build_sequence_dataset(df, tree, grid, obs_hours=h)
        f = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
        f["origin"] = pd.to_datetime(f.time_ms, unit="ms", utc=True)
        frame = f.join(p.local_history(df, f))
        y_val, val = probabilities(frame, val_start, split - GAP)
        selected = rules(y_val, val)
        selected.update(Hybrid=("Hybrid", .5), RF=("RF", .5))
        best = min(val, key=lambda name: brier_score_loss(y_val, val[name]))
        y, test = probabilities(frame, split, end)
        origins = frame.loc[(frame.origin >= split) & (frame.origin < end)]
        if h == 1:
            reference = origins.event_id
        pd.testing.assert_series_equal(reference, origins.event_id)
        print(f"\n+{h}h: validation {len(y_val)}, evaluation {len(y)}, positives {y.sum()}")
        report = {"validation_n": len(y_val), "n": len(y), "best_validation_brier": best,
                  "allowed_errors": math.floor(.05 * len(y)), "rules": {}, "calibration": {}}
        for label, (name, threshold) in selected.items():
            flags.setdefault(label, {})[h] = test[name] >= threshold
            r = evaluate(y, test[name], threshold)
            report["rules"][label] = {"model": name, "threshold": threshold, **r}
            print(label, name, f"{threshold:.1%}", r)
        for name, values in test.items():
            c = calibration(y, values)
            report["calibration"][name] = c
            print(name, "Brier %.4f, ECE %.2f pp, max %.2f pp" %
                  (c["brier"], c["ece"] * 100, c["max_gap"] * 100))
        results[h] = report
    results["event_coverage"] = event_coverage(df, origins, flags, p.WINDOWS)
    results["experimental_coverage"] = event_coverage(df, origins, flags, (*EARLY, *p.WINDOWS))
    results["delivery_delay_minutes"] = {
        delay: event_coverage(df, origins, {"recall95": flags["recall95"]},
                              (*EARLY, *p.WINDOWS), delay)
        for delay in (5, 10, 15, 30, 60)
    }
    results["dates_utc_exclusive_end"] = {
        "validation": [str(val_start), str(split - GAP)], "evaluation": [str(split), str(end)]
    }
    print(json.dumps(results["event_coverage"], indent=2))
    print(json.dumps(results["experimental_coverage"], indent=2))
    (p.OUTPUT_DIR / "target_evaluation.json").write_text(
        json.dumps(results, indent=2, allow_nan=False), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
