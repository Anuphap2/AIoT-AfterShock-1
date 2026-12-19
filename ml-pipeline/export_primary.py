"""Export 10-year 9-round LogReg-55 + Spatial ETAS + b-positive primary model.

Upgrades the primary model from 27-feature Random Forest (123 KB) to 55-feature
regularized Logistic Regression (~5 KB folded linear weights + biases) incorporating:
  - Base 27 features (12 core + 2 temporal ETAS + 4 depth + 5 near-history + 4 Spatial ETAS)
  - 14 static physics features (Gutenberg-Richter ratio, 2y/30d/7d/1d seismic energy,
    50km 1d/7d cluster counts, recency, mag gap, shallow flag, mag-depth interaction)
  - 6 dynamic early-aftershock features (energy ratio, last-gap, recent rate, M4.5+/M5+, max-main)
  - 8 van der Elst (2021) b-positive & Gulia-Wiemer (2019) b-shift features (100km, 30d, 250km, early)

Training target: strictly-smaller M>=4 aftershock inside remaining 48h window (`y48`)
without zeroing out sequences that later escalate.
Thresholds are chosen strictly on validation year (2023-12-12..2024-12-12).
"""
import json

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import BallTree
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, OUT as ELEVATED_OUT, START, p
from elevated_design import load
from elevated_fit import TEN, folds, get_ids

LOG10E = float(np.log10(np.e))
MODEL_NAME = "LogReg-55 + Spatial ETAS + b-positive"
DELAYS = (0, 1, 5, 10, 15, 30, 60)
LR_ALPHA = 5.0
ELEVATED_MIN_PREC = 0.70
ELEVATED_MIN_PROB = 0.25


def b_positive(mags: np.ndarray, dmc: float = 0.2, min_n: int = 5, prior: float = 1.0) -> tuple[float, int]:
    """van der Elst (2021) b-positive estimator with 0.1-bin discrete correction."""
    if len(mags) < 2:
        return prior, 0
    dm = np.diff(mags)
    pos = dm[dm >= dmc - 1e-9]
    n = len(pos)
    if n < min_n:
        return prior, n
    denom = float(np.mean(pos) - (dmc - 0.05))
    if denom <= 0.05:
        return prior, n
    return float(np.clip(LOG10E / denom, 0.3, 2.5)), n


def build_y48(series) -> np.ndarray:
    """Strictly-smaller M>=4 aftershock inside remaining 48h window after each checkpoint.

    Does NOT zero out sequences that later escalate so energetic foreshock/cluster
    sequences are never mislabeled as quiet during training.
    """
    y = np.zeros((len(series), len(MINUTES)), dtype=bool)
    for i, (main, _, t, mags) in enumerate(series):
        keep = (t > 0) & (t <= 2880.0) & (mags >= 4.0) & (mags < main - 0.1)
        if np.any(keep):
            t_as = t[keep]
            for j, minute in enumerate(MINUTES):
                y[i, j] = np.any(t_as > minute)
    return y


def _history_start_ms(origin_ts: pd.Timestamp) -> int:
    """Exact 2 UTC calendar years ago (Feb 29 -> Feb 28), matching Worker historyStart()."""
    return int((origin_ts - pd.DateOffset(years=2)).value // 1_000_000)


def build_x55(df: pd.DataFrame, f: pd.DataFrame, early_series, x_27: np.ndarray) -> np.ndarray:
    """Build exact 55-column feature tensor matching backend-api/src/services/watch.ts."""
    n_seq, n_min, _ = x_27.shape
    times_ms = df["time_ms"].to_numpy(np.int64)
    lats = df["lat"].to_numpy(np.float64)
    lons = df["lon"].to_numpy(np.float64)
    mags = df["mag"].to_numpy(np.float64)
    depths = (df["depth"] if "depth" in df.columns else df["depth_km"]).to_numpy(np.float64)
    cat_xyz = p.latlon_to_unit_xyz(lats, lons)

    tree = BallTree(np.radians(np.column_stack([lats, lons])), metric="haversine")
    ev_coords = np.radians(f[["lat", "lon"]].to_numpy(np.float64))
    nbrs_250 = tree.query_radius(ev_coords, r=250.0 / 6371.0)
    ev_times = f["time_ms"].to_numpy(np.int64)
    ev_mags = f["main_mag"].to_numpy(np.float64)
    ev_depths = f["depth_km"].to_numpy(np.float64)
    ev_xyz = p.latlon_to_unit_xyz(f["lat"].to_numpy(np.float64), f["lon"].to_numpy(np.float64))

    static_ext = np.zeros((n_seq, 14), dtype=np.float64)
    static_bp = np.zeros((n_seq, 6), dtype=np.float64)

    for i in range(n_seq):
        t0 = int(ev_times[i])
        t_start = _history_start_ms(f["origin"].iloc[i])
        idx_250 = nbrs_250[i]
        mask_250 = (times_ms[idx_250] >= t_start) & (times_ms[idx_250] < t0) & (mags[idx_250] >= 4.0)
        pidx2 = idx_250[mask_250]
        if len(pidx2) > 0:
            # Sort chronologically (tie-break by distance for deterministic parity)
            dists2 = p.chord_to_km(np.linalg.norm(cat_xyz[pidx2] - ev_xyz[i], axis=1))
            in_250 = dists2 <= 250.0
            pidx2 = pidx2[in_250]
            dists2 = dists2[in_250]
            order2 = np.argsort(times_ms[pidx2], kind="mergesort")
            pidx2 = pidx2[order2]
            dists2 = dists2[order2]
        else:
            dists2 = np.empty(0, dtype=np.float64)

        in_100 = dists2 <= 100.0
        pidx = pidx2[in_100]
        pdist = dists2[in_100]
        pdt = (t0 - times_ms[pidx]) / 86_400_000.0 if len(pidx) else np.empty(0)
        pm = mags[pidx] if len(pidx) else np.empty(0)
        pd_dep = depths[pidx] if len(pidx) else np.empty(0)

        n40 = len(pm)
        n45 = int(np.sum(pm >= 4.5))
        gr_ratio = (n45 + 1.0) / (n40 + 2.0)
        energy = 10.0 ** (1.5 * pm + 4.8) if n40 else np.empty(0)
        e_2y = float(np.log10(np.sum(energy) + 1.0)) if n40 else 0.0
        e_30d = float(np.log10(np.sum(energy[pdt <= 30.0]) + 1.0)) if n40 else 0.0
        e_7d = float(np.log10(np.sum(energy[pdt <= 7.0]) + 1.0)) if n40 else 0.0
        e_1d = float(np.log10(np.sum(energy[pdt <= 1.0]) + 1.0)) if n40 else 0.0
        n_1d_50 = int(np.sum((pdt <= 1.0) & (pdist <= 50.0)))
        n_7d_50 = int(np.sum((pdt <= 7.0) & (pdist <= 50.0)))
        min_days = float(np.min(pdt)) if n40 else 730.0
        max_pm = float(np.max(pm)) if n40 else 0.0
        mag_gap = float(ev_mags[i] - max_pm) if n40 else float(ev_mags[i] - 3.5)
        near_same_depth = int(np.sum((pdist <= 40.0) & (np.abs(pd_dep - ev_depths[i]) <= 25.0)))
        is_shallow = 1.0 if ev_depths[i] <= 25.0 else 0.0
        mag_depth_int = float(ev_mags[i] - 0.015 * min(ev_depths[i], 200.0))
        main_e = float(1.5 * ev_mags[i] + 4.8)
        static_ext[i] = [
            np.log1p(n40), gr_ratio, e_2y, e_30d, e_7d, e_1d,
            np.log1p(n_1d_50), np.log1p(n_7d_50), np.log1p(min_days),
            mag_gap, np.log1p(near_same_depth), is_shallow, mag_depth_int, e_30d - main_e,
        ]

        bp_100, n_bp_100 = b_positive(pm, dmc=0.2, min_n=5, prior=1.0)
        bp_30d, _ = b_positive(pm[pdt <= 30.0], dmc=0.2, min_n=4, prior=bp_100)
        bp_250, n_bp_250 = b_positive(mags[pidx2] if len(pidx2) else np.empty(0), dmc=0.2, min_n=5, prior=1.0)
        static_bp[i] = [
            bp_100, bp_30d, bp_30d - bp_100, bp_250,
            np.log1p(n_bp_100), np.log1p(n_bp_250),
        ]

    dyn_ext = np.zeros((n_seq, n_min, 6), dtype=np.float64)
    dyn_bp = np.zeros((n_seq, n_min, 2), dtype=np.float64)
    for i, (main, _, t_arr, m_arr) in enumerate(early_series):
        main_e = float(1.5 * main + 4.8)
        for j, minute in enumerate(MINUTES):
            seen = (t_arr > 0) & (t_arr <= minute)
            if not np.any(seen):
                dyn_bp[i, j] = [static_bp[i, 0], 0.0]
                continue
            ts = t_arr[seen]
            ms = m_arr[seen]
            e_as = float(np.log10(np.sum(10.0 ** (1.5 * ms + 4.8)) + 1.0))
            last_gap = float(minute - np.max(ts))
            rate_recent = float(np.sum(ts >= minute * 0.5)) / max(1.0, minute * 0.5)
            dyn_ext[i, j] = [
                e_as - main_e, np.log1p(last_gap), np.log1p(rate_recent * 60.0),
                np.log1p(int(np.sum(ms >= 4.5))), np.log1p(int(np.sum(ms >= 5.0))), float(np.max(ms)) - main,
            ]
            bp_as, _ = b_positive(ms[np.argsort(ts, kind="mergesort")], dmc=0.2, min_n=3, prior=static_bp[i, 0])
            dyn_bp[i, j] = [bp_as, bp_as - static_bp[i, 0]]

    x_55 = np.concatenate(
        [x_27, np.repeat(static_ext[:, None, :], n_min, axis=1), dyn_ext,
         np.repeat(static_bp[:, None, :], n_min, axis=1), dyn_bp],
        axis=2,
    )
    assert x_55.shape[2] == 55 and np.isfinite(x_55).all()
    return x_55


def fit_logreg_folded(x_tr: np.ndarray, y_tr: np.ndarray) -> tuple[np.ndarray, float]:
    scaler = StandardScaler().fit(x_tr)
    clf = LogisticRegression(alpha=LR_ALPHA, max_iter=800).fit(scaler.transform(x_tr), y_tr.astype(int))
    w_raw = clf.coef_[0] / scaler.scale_
    b_raw = float(clf.intercept_[0] - w_raw @ scaler.mean_)
    return w_raw, b_raw


def predict_folded(w_raw: np.ndarray, b_raw: float, x: np.ndarray) -> np.ndarray:
    z = np.clip(x @ w_raw + b_raw, -40.0, 40.0)
    return 1.0 / (1.0 + np.exp(-z))


def select_thresholds(val_series, val_scores: np.ndarray, val_labels: np.ndarray):
    opp = w.opportunities(val_series, delay=0, checkpoints=MINUTES)
    cands = []
    for q in np.arange(0, 0.90, 0.005):
        cut = np.quantile(val_scores, q, axis=0)
        if q == 0:
            cut[:] = 0.0
        flags = val_scores >= cut
        res = w.coverage(opp, flags)
        cm = res["confusion"]
        loss = max(res["missed"] / res["events"], cm["fn"] / (cm["tp"] + cm["fn"]))
        obj = (max(0.0, loss - w.MAX_MISS), res["watchedNoHit"], int((flags & ~val_labels).sum()))
        cands.append((obj, cut))
    low = min(cands, key=lambda r: r[0])[1]

    high = []
    for j, minimum in enumerate(low):
        opts = []
        for th in np.arange(ELEVATED_MIN_PROB, 1.0, 0.01):
            a = val_scores[:, j] >= th
            tp = int((a & val_labels[:, j]).sum())
            fp = int((a & ~val_labels[:, j]).sum())
            if tp + fp >= 10 and tp >= ELEVATED_MIN_PREC * (tp + fp):
                opts.append((tp, -fp, float(th)))
        high.append(max(float(minimum), max(opts)[2] if opts else 1.0))
    return low, np.array(high, dtype=float)


def compute_ece(prob: np.ndarray, truth: np.ndarray) -> float:
    edges = (0.0, 0.2, 0.4, 0.6, 0.8, 1.01)
    ece = 0.0
    n = len(truth)
    for lo, hi in zip(edges[:-1], edges[1:]):
        mask = (prob >= lo) & (prob < hi)
        if mask.any():
            ece += (int(mask.sum()) / n) * abs(float(prob[mask].mean()) - float(truth[mask].mean()))
    return float(ece)


def evaluate_model(scores: np.ndarray, truth: np.ndarray, test_series, low: np.ndarray, high: np.ndarray):
    delays = {}
    for d in DELAYS:
        opp = w.opportunities(test_series, delay=d, checkpoints=MINUTES)
        delays[str(d)] = w.coverage(opp, scores >= low)
    opp0 = w.opportunities(test_series, delay=0, checkpoints=MINUTES)
    elevated = w.coverage(opp0, scores >= high)
    rounds = []
    for j, minute in enumerate(MINUTES):
        y = truth[:, j].astype(bool)
        s = scores[:, j]
        rounds.append(dict(
            minute=int(minute),
            watch=w.matrix(y, s >= low[j]),
            elevated=w.matrix(y, s >= high[j]),
            brier=float(np.mean((s - y.astype(float)) ** 2)),
            ece=compute_ece(s, y.astype(float)),
        ))
    return dict(delays=delays, elevated=elevated, rounds=rounds)


def main():
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    ctx = json.loads((ELEVATED_OUT / "context.json").read_text(encoding="utf-8"))
    design = np.load(DATA / "elevated_design.npz")
    base = np.load(DATA / "elevated_base_catalog.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))

    print("Building 55-feature matrix (with van der Elst 2021 b-positive)...", flush=True)
    x_all = build_x55(df, f, early_series, design["x"])
    y_all = build_y48(series)

    lr_batches = {"validate": [], "fixed": [], "walk": []}
    lr_ids = {"validate": [], "fixed": [], "walk": []}
    for stage, a, b in folds():
        if stage not in lr_batches:
            continue
        tr = get_ids(f.origin, a - GAP - TEN, a - GAP)
        te = get_ids(f.origin, a, b)
        assert f.origin.iloc[tr].max() + GAP < f.origin.iloc[te].min()
        pred = np.empty((len(te), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            w_raw, b_raw = fit_logreg_folded(x_all[tr, j], y_all[tr, j])
            pred[:, j] = predict_folded(w_raw, b_raw, x_all[te, j])
        lr_batches[stage].append(pred)
        lr_ids[stage].append(te)

    lr_scores = {st: np.vstack(lr_batches[st]) for st in lr_batches}
    for st in lr_ids:
        np.testing.assert_array_equal(np.concatenate(lr_ids[st]), base[f"{st}_ids"])

    val_ids = base["validate_ids"]
    test_ids = base["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    truth = y_all[test_ids]

    low, high = select_thresholds(val_series, lr_scores["validate"], y_all[val_ids])
    print("Selected low :", [round(float(v), 5) for v in low])
    print("Selected high:", [round(float(v), 5) for v in high])

    report = dict(
        start=str(START.date()),
        endExclusive=str(END.date()),
        n=int(len(test_ids)),
        model=MODEL_NAME,
        target="aftershock_m4_48h_strict",
        minutes=list(MINUTES),
        low=low.tolist(),
        high=high.tolist(),
        trainingYears=10,
        featureCount=55,
        lrAlpha=LR_ALPHA,
        fixed={},
        walk={},
    )
    for mode in ("fixed", "walk"):
        for key, scores in (
            ("rf", lr_scores[mode]),  # backwards-compatible slot for WatchResults
            ("xgb", base[mode][:, :, 0]),
            ("lgb", base[mode][:, :, 2]),
        ):
            report[mode][key] = evaluate_model(scores, truth, test_series, low, high)
            d0 = report[mode][key]["delays"]["0"]
            d5 = report[mode][key]["delays"]["5"]
            cm0, cm5 = d0["confusion"], d5["confusion"]
            cme = report[mode][key]["elevated"]["confusion"]
            ep = cme["tp"] / max(1, cme["tp"] + cme["fp"])
            mean_ece = float(np.mean([r["ece"] for r in report[mode][key]["rounds"]]))
            print(
                f"{mode:5s} {key:3s} | W0 FN={cm0['fn']}/238 ({100*cm0['fn']/238:.2f}%) FP={cm0['fp']} "
                f"W5 FN={cm5['fn']}/238 ({100*cm5['fn']/238:.2f}%) | "
                f"EL TP={cme['tp']} FP={cme['fp']} P={100*ep:.1f}% EvM={report[mode][key]['elevated']['missed']} | "
                f"ECE={100*mean_ece:.2f}%"
            )

    # Production refit on latest 10 complete years [END - GAP - 10y, END - GAP)
    refit_ids = get_ids(f.origin, END - GAP - TEN, END - GAP)
    weights_list, biases_list = [], []
    for j in range(len(MINUTES)):
        w_raw, b_raw = fit_logreg_folded(x_all[refit_ids, j], y_all[refit_ids, j])
        weights_list.append(w_raw.tolist())
        biases_list.append(float(b_raw))

    # Build 55-event x 9-round parity fixtures for backend Vitest
    raw = pd.read_csv(p.RAW_CSV)
    frozen_usgs = raw.loc[raw.source == "USGS"].sort_values("time_ms").reset_index(drop=True)
    recent = test_ids[-55:]
    catalog_xyz = p.latlon_to_unit_xyz(df.lat, df.lon)
    observations = w.sequences(df, f.iloc[recent], min_mag=3.5)
    examples = []
    for orig_i, (_, indices, t, mags) in zip(recent, observations, strict=True):
        row = f.iloc[orig_i]
        main_xyz = p.latlon_to_unit_xyz(np.array([row.lat]), np.array([row.lon]))[0]
        distances = p.chord_to_km(np.linalg.norm(catalog_xyz[indices] - main_xyz, axis=1))
        preds = []
        for j, minute in enumerate(MINUTES):
            seen = t <= minute
            count = int(seen.sum())
            max_mag = float(mags[seen].max(initial=0.0))
            w_arr = np.array(weights_list[j], dtype=np.float64)
            prob = float(predict_folded(w_arr, biases_list[j], x_all[orig_i:orig_i + 1, j])[0])
            preds.append([count, max_mag, prob])
        examples.append(dict(
            id=str(row.event_id),
            timeMs=int(row.time_ms),
            mag=float(row.main_mag),
            lat=float(row.lat),
            lon=float(row.lon),
            depth=float(row.depth_km),
            parents=list(zip(t.tolist(), mags.tolist(), distances.tolist(), strict=True)),
            predictions=preds,
        ))

    model = dict(
        model=MODEL_NAME,
        target="aftershock_m4_48h_strict",
        featureCount=55,
        start=str(f.origin.iloc[refit_ids].min().date()),
        endExclusive=str((END - GAP).date()),
        trainCount=int(len(refit_ids)),
        minutes=list(MINUTES),
        low=low.tolist(),
        high=high.tolist(),
        temporal=ctx["temporal"],
        kernel=ctx["kernel"],
        logs=w.LOG_FEATURES,
        weights=weights_list,
        bias=biases_list,
    )

    assets = {"primary_model.json": model, "primary_report.json": report}
    for name, value in assets.items():
        data = json.dumps(value, separators=(",", ":"), allow_nan=False)
        if name == "primary_model.json" and len(data) >= 150_000:
            raise ValueError(f"Model size {len(data)} exceeds 150,000-byte budget")
        print(f"Exported {name}: {len(data):,} bytes")
        for dest in (p.OUTPUT_DIR, p.BACKEND_MODEL_DIR):
            (dest / name).write_text(data, encoding="utf-8")

    p.export_context(frozen_usgs, p.load_fault_vertex_tree(p.FAULTS_GEOJSON))
    (p.OUTPUT_DIR / "primary_samples.json").write_text(
        json.dumps(examples, allow_nan=False), encoding="utf-8"
    )
    print(f"Wrote primary_samples.json ({len(examples)} events x {len(MINUTES)} rounds)")


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        main()
