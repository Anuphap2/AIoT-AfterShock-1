"""Paired historical audit. Read-only with respect to all models and thresholds.

Run from ml-pipeline with uv run --frozen python audit_fixed_fp.py.
Results describe the previously examined catalog, not prospective performance.
"""
from hashlib import sha256
import json

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

import train_watch as w

p = w.p
REPORT = p.OUTPUT_DIR / "watch_report.json"
REPORT_SHA = "d254223f126fcbebf57cd4d751c32c458744ebf462b163fa6a974afb41574c98"
CATALOG_SHA = "0812300873a320c3dc4ec7259b784bf8014ce3e50d85749276426a894bd72647"
VARIANTS = ("baseline", "history", "depth", "both")
DAY = 86_400_000


def digest(path):
    return sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def spatial_history(df, origins):
    """Two calendar years strictly before origin. Distances in km."""
    xyz = p.latlon_to_unit_xyz(df.lat, df.lon)
    tree = p.cKDTree(xyz)
    centers = p.latlon_to_unit_xyz(origins.lat, origins.lon)
    time, mag, depth = df.time_ms.to_numpy(), df.mag.to_numpy(), df.depth.to_numpy()
    rows = []
    for center, origin in zip(centers, origins.itertuples(), strict=True):
        start = (pd.Timestamp(origin.time_ms, unit="ms", tz="UTC") - w.YEARS).value // 1_000_000
        idx = np.asarray(tree.query_ball_point(center, p.km_to_chord(100)), int)
        idx = idx[(time[idx] >= start) & (time[idx] < origin.time_ms) & (mag[idx] >= 4)]
        days = (origin.time_ms - time[idx]) / DAY
        distances = p.chord_to_km(np.linalg.norm(xyz[idx] - center, axis=1))
        near = distances <= 25
        colocated = near & (np.abs(depth[idx] - origin.depth_km) <= 20)
        counts = [near.sum(), colocated.sum(), (near & (days <= 7)).sum(),
                  (days <= 30).sum(), (mag[idx] < 4.5).sum()]
        rows.append(np.log1p(counts))
    return np.asarray(rows)


def predict(frames, series, train, test, extra, depths):
    """Re-fit the original historical model, never score with the post-test refit."""
    model, base, labels, _ = w.fit_stage(frames, series, train, test)
    scores = {name: np.empty_like(base) for name in VARIANTS}
    scores["baseline"] = base
    ids = np.r_[train, test]
    # Represent non-linearity in depth and common catalog depth values.
    d = depths[ids]
    depth = np.column_stack([d == 10, d == 35, np.log1p(np.maximum(d - 40, 0)),
                             np.log1p(np.maximum(d - 70, 0))])
    history = extra[ids]
    features = {"history": history, "depth": depth, "both": np.c_[history, depth]}
    reg = {"alpha": 2.5} if "alpha" in LogisticRegression().get_params() else {"C": .4}
    for j, minute in enumerate(w.MINUTES):
        f = frames[minute].iloc[ids]
        etas = [w.etas_features(series[i], minute, model["etas"]) for i in ids]
        x = np.column_stack([f[p.FEATURE_COLUMNS].to_numpy(float), etas])
        x[:, w.LOG_FEATURES] = np.log1p(x[:, w.LOG_FEATURES])
        n = len(train)
        y = f.y_aftershock_m4_24h.to_numpy(int)[:n]
        for name, block in features.items():
            raw = np.column_stack([x, block])
            scaled = StandardScaler().fit(raw[:n]).transform(raw)
            fit = LogisticRegression(**reg, max_iter=500).fit(scaled[:n], y)
            scores[name][:, j] = fit.predict_proba(scaled[n:])[:, 1]
    return scores, labels.astype(bool)


def outcomes(opp, flags):
    i, j, _, _, valid = opp
    positive = np.bincount(i, minlength=len(flags)) > 0
    hit = (j >= 0) & flags[i, j]
    timely = np.bincount(i[hit], minlength=len(flags)) > 0
    watched = (flags & valid).any(axis=1)
    return np.where(positive, np.where(timely, "TP", "FN"), np.where(watched, "FP", "TN"))


def event_details(series, df, detail, scores, low):
    """One row per eligible origin/event pair, including misses before the first round."""
    i, j, codes, _, _ = w.opportunities(series)
    # Recover the catalog row of each qualifying child without assuming that
    # overlapping disks correspond to independent events.
    pairs = []
    for main, indices, times, mags in series:
        for idx, dt, mag in zip(indices, times, mags, strict=True):
            if mag > main + .1:
                break
            if round(main - mag, 5) > .1:
                pairs.append((idx, dt))
    children, elapsed = zip(*pairs, strict=True)
    np.testing.assert_array_equal(np.unique(children, return_inverse=True)[1], codes)
    selected = df.iloc[list(children)]
    records = pd.DataFrame(dict(origin_id=detail.event_id.to_numpy()[i],
                                child_id=selected.id.to_numpy(), mag=selected.mag.to_numpy(),
                                child_utc=pd.to_datetime(selected.time_ms.to_numpy(), unit="ms", utc=True),
                                elapsed_minutes=elapsed,
                                latest_round=np.where(j >= 0, np.asarray(w.MINUTES)[j], 0)))
    for name, values in scores.items():
        records[name] = ((j >= 0) & (values[i, j] >= low[j])).astype(int)
    return records


def audit(scores, truth, series, dates, start, low, high, delays, detail):
    opp = {delay: w.opportunities(series, delay) for delay in delays}
    base = outcomes(opp[0], scores["baseline"] >= low)
    years = [np.flatnonzero(dates < start + pd.DateOffset(years=1))]
    years.append(np.setdiff1d(np.arange(len(dates)), years[0]))
    results = {}
    for name, values in scores.items():
        flags = values >= low
        raised = (values >= high) & (high < 1)
        actual = outcomes(opp[0], flags)
        detail[name] = actual
        detail[name + "_rounds"] = ["".join(str(int(b)) for b in row) for row in flags]
        for minute, col in zip(w.MINUTES, values.T, strict=True):
            detail[f"{name}_p_{minute}m"] = col
        report = dict(
            delays={str(k): w.coverage(o, flags) for k, o in opp.items()},
            elevated=w.coverage(opp[0], raised),
            years=[w.coverage(w.opportunities([series[i] for i in ids]), flags[ids]) for ids in years],
            transitions={f"{old}_to_{new}": int(((base == old) & (actual == new)).sum())
                         for old, new in (("FP", "TN"), ("TN", "FP"), ("TP", "FN"), ("FN", "TP"))},
            rounds=[dict(minute=m, watch=w.matrix(truth[:, j], flags[:, j]),
                         elevated=w.matrix(truth[:, j], raised[:, j]),
                         brier=float(np.mean((truth[:, j] - values[:, j])**2)))
                    for j, m in enumerate(w.MINUTES)])
        results[name] = report
    return results


def load_reference():
    if digest(REPORT) != REPORT_SHA or digest(p.RAW_CSV) != CATALOG_SHA:
        raise ValueError("Catalog or reference results changed. Preserve the paired comparison.")
    ref = json.loads(REPORT.read_text())
    low, high = (np.array([r[key] for r in ref["rounds"]]) for key in ("low", "high"))
    model = json.loads((p.OUTPUT_DIR / "watch_model.json").read_text())
    np.testing.assert_array_equal(low, model["low"])
    np.testing.assert_array_equal(high, model["high"])
    np.testing.assert_array_equal(w.MINUTES, model["minutes"])
    df = pd.read_csv(p.RAW_CSV).query("source == 'USGS'").sort_values("time_ms").reset_index(drop=True)
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    tree = p.load_fault_vertex_tree(p.FAULTS_GEOJSON)
    frames = {}
    for minute in w.MINUTES:
        rows, _ = p.build_sequence_dataset(df, tree, grid, obs_hours=minute/60)
        if not frames:
            f = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
            dates = pd.to_datetime(f.time_ms, unit="ms", utc=True)
            history = p.local_history(df, f.assign(origin=dates))
            series = w.sequences(df, f)
        pd.testing.assert_series_equal(rows.event_id, f.event_id)
        frames[minute] = rows.join(history)
    start, end = (pd.Timestamp(ref[k], tz="UTC") for k in ("start", "endExclusive"))
    return ref, low, high, df, frames, f, dates, series, start, end


def main():
    ref, low, high, df, frames, f, dates, series, start, end = load_reference()
    train = np.flatnonzero((dates >= start - w.GAP - w.YEARS) & (dates < start - w.GAP))
    test = np.flatnonzero((dates >= start) & (dates < end))
    scores, truth = predict(frames, series, train, test, spatial_history(df, f), f.depth_km.to_numpy())
    detail = f.iloc[test][["event_id", "main_mag", "depth_km"]].copy()
    detail["origin_utc"] = dates.iloc[test]
    results = audit(scores, truth, [series[i] for i in test], dates.iloc[test], start, low, high,
                    [int(k) for k in ref["delays"]], detail)
    events = event_details([series[i] for i in test], df, detail, scores, low)
    for name in VARIANTS:
        replay = results[name]["delays"]["0"]
        assert events.child_id.nunique() == replay["events"]
        assert events.groupby("child_id")[name].max().sum() == replay["covered"]
        assert events.groupby("origin_id")[name].max().sum() == replay["confusion"]["tp"]
    original = results["baseline"]
    if original["delays"] != ref["delays"] or original["elevated"] != ref["elevated"]:
        raise ValueError("Baseline replay disagrees with original report")
    for row, old in zip(original["rounds"], ref["rounds"], strict=True):
        if row["watch"] != old["watch"] or row["elevated"] != old["elevated"]:
            raise ValueError("Round-level baseline mismatch")
    report = dict(referenceSha256=REPORT_SHA, catalogSha256=CATALOG_SHA,
                  start=ref["start"], endExclusive=ref["endExclusive"], train=len(train), n=len(test),
                  minutes=list(w.MINUTES), low=low.tolist(), high=high.tolist(), results=results)
    (p.OUTPUT_DIR / "fixed_fp.json").write_text(json.dumps(report, allow_nan=False, indent=2)+"\n",
                                               encoding="utf-8")
    events.to_csv(p.OUTPUT_DIR / "fixed_fp_events.csv", index=False, lineterminator="\n")
    detail.to_csv(p.OUTPUT_DIR / "fixed_fp_sequences.csv", index=False, lineterminator="\n")
    for name, row in results.items():
        print(name, row["delays"]["0"], row["transitions"])


if __name__ == "__main__":
    main()
