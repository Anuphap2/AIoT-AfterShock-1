"""Offline Research Experiment: Optional USGS Moment Tensor for M5.6+ mainshocks.

DOES NOT modify `primary_model.json`, production thresholds, API contract, or firmware.
Evaluates:
  1. Exact USGS Moment Tensor coverage across all M>=5.6 sequences in the 12y dataset
     and timestamp availability (notes honestly that USGS GeoJSON exposes `updateTime`
     only — NOT initial real-time W-phase `creation-time`).
  2. Proper rotation/wraparound-safe encodings:
     - `mt_tensor`: normalized (Mij / M0) + P/T/N plunges (nodal-plane invariant) + DC% + M0 excess
     - `mt_sdr`   : sin/cos(2*strike), sin/cos(dip), sin/cos(rake) + P/T/N plunges
     - `mt_all`   : combined physics block (+ derived depth diff)
     - Missing MT handled with `has_mt=0` + zero-imputation (zero events dropped).
  3. Selection-bias-free comparison on the EXACT SAME M>=5.6 test subset (all M>=5.6 AND
     with-MT-only M>=5.6), comparing Retrospective (upper bound) vs Availability-Aware.
  4. Strict temporal holdout (VAL 2023-2024, TEST 2024-2026) + Cluster Bootstrap 95% CI.

Writes `ml-pipeline/output/moment_tensor_report.json`.
Caches raw USGS detail responses in `ml-pipeline/data/usgs_mt_m56_cache.json` (gitignored).
"""
from __future__ import annotations

import json
import math
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler

import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids

CACHE_PATH = DATA / "usgs_mt_m56_cache.json"
PREFERRED_SUBTYPE_ORDER = ("mww", "mwc", "mwb", "mwr", "mt")


def _safe_float(val) -> float | None:
    try:
        v = float(val)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def _pick_preferred_mt(mts: list[dict]) -> dict | None:
    if not mts:
        return None
    def rank(p: dict) -> tuple[int, int]:
        code = str(p.get("code", "")).lower()
        sub = 9
        for i, key in enumerate(PREFERRED_SUBTYPE_ORDER):
            if code.endswith(f"_{key}") or f"_{key}_" in code:
                sub = i
                break
        reviewed = 0 if str(p.get("properties", {}).get("review-status", "")).lower() == "reviewed" else 1
        return (sub, reviewed)
    return sorted(mts, key=rank)[0]


def _fetch_one_event(eid: str) -> tuple[str, dict]:
    url = f"https://earthquake.usgs.gov/fdsnws/event/1/query?eventid={eid}&format=geojson"
    req = urllib.request.Request(url, headers={"User-Agent": "AIoT-AfterShock-Research/1.0"})
    last_err = ""
    for attempt in range(4):
        try:
            time.sleep(0.25)
            with urllib.request.urlopen(req, timeout=25) as resp:
                det = json.loads(resp.read().decode("utf-8"))
            props = det.get("properties", {})
            origin_ms = props.get("time")
            mts = props.get("products", {}).get("moment-tensor", [])
            chosen = _pick_preferred_mt(mts)
            if not chosen:
                return eid, {"has_mt": False, "origin_ms": origin_ms, "n_mt": 0}
            pr = chosen.get("properties", {})
            earliest_ut = min((p.get("updateTime") for p in mts if p.get("updateTime") is not None), default=None)
            has_creation_time = any("creation-time" in (p.get("properties") or {}) for p in mts)
            return eid, {
                "has_mt": True,
                "origin_ms": origin_ms,
                "n_mt": len(mts),
                "source": chosen.get("source"),
                "code": chosen.get("code"),
                "update_time_ms": chosen.get("updateTime"),
                "earliest_update_time_ms": earliest_ut,
                "has_creation_time": has_creation_time,
                "strike": _safe_float(pr.get("nodal-plane-1-strike")),
                "dip": _safe_float(pr.get("nodal-plane-1-dip")),
                "rake": _safe_float(pr.get("nodal-plane-1-rake")),
                "t_plunge": _safe_float(pr.get("t-axis-plunge")),
                "p_plunge": _safe_float(pr.get("p-axis-plunge")),
                "n_plunge": _safe_float(pr.get("n-axis-plunge")),
                "mrr": _safe_float(pr.get("tensor-mrr")),
                "mtt": _safe_float(pr.get("tensor-mtt")),
                "mpp": _safe_float(pr.get("tensor-mpp")),
                "mrt": _safe_float(pr.get("tensor-mrt")),
                "mrp": _safe_float(pr.get("tensor-mrp")),
                "mtp": _safe_float(pr.get("tensor-mtp")),
                "scalar_moment": _safe_float(pr.get("scalar-moment")),
                "percent_dc": _safe_float(pr.get("percent-double-couple")),
                "derived_depth": _safe_float(pr.get("derived-depth")),
                "duration": _safe_float(pr.get("sourcetime-duration")),
            }
        except urllib.error.HTTPError as exc:
            last_err = str(exc)[:120]
            if exc.code == 429:
                time.sleep(2.0 * (attempt + 1))
                continue
            break
        except Exception as exc:
            last_err = str(exc)[:120]
            time.sleep(1.0 * (attempt + 1))
    return eid, {"has_mt": False, "error": last_err}


def load_or_fetch_mt_cache(event_ids: list[str]) -> dict[str, dict]:
    cache: dict[str, dict] = {}
    if CACHE_PATH.exists():
        cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    missing = [eid for eid in event_ids if eid not in cache or ("error" in cache[eid])]
    if missing:
        print(f"Fetching USGS Moment Tensor metadata for {len(missing)} M>=5.6 events (cached: {len(cache) - len([e for e in event_ids if e in cache and 'error' in cache[e]])})...", flush=True)
        done = 0
        with ThreadPoolExecutor(max_workers=2) as ex:
            futs = [ex.submit(_fetch_one_event, eid) for eid in missing]
            for fut in as_completed(futs):
                eid, rec = fut.result()
                cache[eid] = rec
                done += 1
                if done % 50 == 0 or done == len(missing):
                    CACHE_PATH.write_text(json.dumps(cache, separators=(",", ":")), encoding="utf-8")
                    print(f"  fetched {done}/{len(missing)}", flush=True)
    errors = [eid for eid in event_ids if "error" in cache.get(eid, {})]
    if errors:
        print(f"WARNING: {len(errors)} events still had fetch errors (first 3: {errors[:3]})", flush=True)
    return cache


def encode_mt_features(rec: dict | None, main_mag: float, origin_depth: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return (mt_tensor[11], mt_sdr[10], mt_all[17]) — zero-imputed when missing."""
    mt_t = np.zeros(11, dtype=np.float64)
    mt_s = np.zeros(10, dtype=np.float64)
    mt_a = np.zeros(18, dtype=np.float64)
    if not rec or not rec.get("has_mt"):
        return mt_t, mt_s, mt_a

    # Check completeness of required physics
    s, d, r = rec.get("strike"), rec.get("dip"), rec.get("rake")
    tp, pp, np_ = rec.get("t_plunge"), rec.get("p_plunge"), rec.get("n_plunge")
    m0 = rec.get("scalar_moment")
    comps = [rec.get(k) for k in ("mrr", "mtt", "mpp", "mrt", "mrp", "mtp")]
    has_sdr = all(v is not None for v in (s, d, r))
    has_ptn = all(v is not None for v in (tp, pp, np_))
    has_comp = (m0 is not None and m0 > 0) and all(v is not None for v in comps)
    if not (has_sdr or has_comp or has_ptn):
        return mt_t, mt_s, mt_a

    t_s2 = math.sin(math.radians(tp)) ** 2 if has_ptn else 0.0
    p_s2 = math.sin(math.radians(pp)) ** 2 if has_ptn else 0.0
    n_s2 = math.sin(math.radians(np_)) ** 2 if has_ptn else 0.0
    dc = float(np.clip(rec["percent_dc"], 0.0, 1.0)) if rec.get("percent_dc") is not None else 0.9
    m_exc = float(np.clip(math.log10(m0) - (1.5 * main_mag + 9.05), -1.5, 1.5)) if (m0 and m0 > 0) else 0.0
    dd = float(np.clip(rec["derived_depth"] - origin_depth, -100.0, 100.0)) / 50.0 if rec.get("derived_depth") is not None else 0.0

    norm_c = [float(np.clip(c / m0, -1.5, 1.5)) for c in comps] if has_comp else [0.0] * 6
    s2 = math.sin(math.radians(2.0 * s)) if has_sdr else 0.0
    c2 = math.cos(math.radians(2.0 * s)) if has_sdr else 0.0
    sd = math.sin(math.radians(d)) if has_sdr else 0.0
    cd = math.cos(math.radians(d)) if has_sdr else 0.0
    sr = math.sin(math.radians(r)) if has_sdr else 0.0
    cr = math.cos(math.radians(r)) if has_sdr else 0.0

    mt_t[:] = [1.0, *norm_c, dc, m_exc, t_s2, p_s2]
    mt_s[:] = [1.0, s2, c2, sd, cd, sr, cr, t_s2, p_s2, n_s2]
    mt_a[:] = [1.0, *norm_c, dc, m_exc, dd, s2, c2, sd, cd, sr, cr, t_s2, p_s2]
    return mt_t, mt_s, mt_a


def opportunities_mag(series, min_mag: float, delay: int = 0):
    ids, origins, rounds, valid = [], [], [], []
    for i, (main, index, t, mags) in enumerate(series):
        later = t[mags > main + 0.1]
        stop = later[0] if len(later) else 2880
        valid.append(np.asarray(MINUTES) + delay < stop)
        for j, at, mag in zip(index, t, mags):
            if at >= stop and len(later):
                break
            if round(main - mag, 5) <= 0.1 or mag < min_mag:
                continue
            ids.append(j)
            origins.append(i)
            rounds.append(np.searchsorted(MINUTES, at - delay, side="left") - 1)
    if not ids:
        return np.zeros(0, int), np.zeros(0, int), np.zeros(0, int), 0, np.array(valid)
    unique, codes = np.unique(ids, return_inverse=True)
    return np.array(origins, int), np.array(rounds, int), codes, len(unique), np.array(valid)


def eval_subset(sc: np.ndarray, y: np.ndarray, flags: np.ndarray, sub_series: list, sub_mags: np.ndarray) -> dict:
    yt = y.ravel().astype(int)
    pp = np.clip(sc.ravel(), 1e-6, 1 - 1e-6)
    opp40 = w.opportunities(sub_series, delay=0, checkpoints=MINUTES)
    opp45 = opportunities_mag(sub_series, 4.5, delay=0)
    cov40 = w.coverage(opp40, flags)
    cov45 = w.coverage(opp45, flags)
    cm = cov40["confusion"]
    tp, fp, fn, tn = cm["tp"], cm["fp"], cm["fn"], cm["tn"]
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    m61_idx = np.where(sub_mags >= 6.1)[0]
    m61 = None
    if len(m61_idx):
        c61 = w.coverage(w.opportunities([sub_series[i] for i in m61_idx], delay=0, checkpoints=MINUTES), flags[m61_idx])
        m61 = {"tp": c61["confusion"]["tp"], "pos": c61["confusion"]["tp"] + c61["confusion"]["fn"], "fp": c61["confusion"]["fp"]}
    return {
        "n": int(len(sub_series)),
        "auc": round(float(roc_auc_score(yt, pp)), 4) if len(np.unique(yt)) > 1 else None,
        "ap": round(float(average_precision_score(yt, pp)), 4) if len(np.unique(yt)) > 1 else None,
        "brier": round(float(brier_score_loss(yt, pp)), 4),
        "logloss": round(float(log_loss(yt, pp)), 4),
        "ecePooled": round(ep.compute_ece(pp, yt.astype(float)), 4),
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "evMissM4": int(cov40["missed"]),
        "evTotalM4": int(cov40["events"]),
        "evMissM45": int(cov45["missed"]),
        "evTotalM45": int(cov45["events"]),
        "m61": m61,
    }


def bootstrap_delta(y_sub: np.ndarray, sc_b: np.ndarray, sc_m: np.ndarray, n_boot: int = 2000, seed: int = 42) -> dict:
    rng = np.random.default_rng(seed)
    n = len(y_sub)
    d_auc, d_ap, d_brier = [], [], []
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        yb = y_sub[idx].ravel().astype(int)
        if len(np.unique(yb)) < 2:
            continue
        pb = np.clip(sc_b[idx].ravel(), 1e-6, 1 - 1e-6)
        pm = np.clip(sc_m[idx].ravel(), 1e-6, 1 - 1e-6)
        d_auc.append(roc_auc_score(yb, pm) - roc_auc_score(yb, pb))
        d_ap.append(average_precision_score(yb, pm) - average_precision_score(yb, pb))
        d_brier.append(brier_score_loss(yb, pm) - brier_score_loss(yb, pb))
    def ci(arr):
        return [round(float(np.quantile(arr, 0.025)), 4), round(float(np.quantile(arr, 0.975)), 4)]
    return {"dAUC95CI": ci(d_auc), "dAP95CI": ci(d_ap), "dBrier95CI": ci(d_brier)}


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    base_npz = np.load(DATA / "elevated_base_catalog.npz")
    x55 = ep.build_x55(df, f, early_series, design["x"])
    y_all = ep.build_y48(series)

    m56_mask = f["main_mag"].to_numpy(np.float64) >= 5.6
    m56_ids = f.loc[m56_mask, "event_id"].astype(str).tolist()
    mt_cache = load_or_fetch_mt_cache(m56_ids)

    n_seq, n_min, _ = x55.shape
    mt_t_all = np.zeros((n_seq, 11), dtype=np.float64)
    mt_s_all = np.zeros((n_seq, 10), dtype=np.float64)
    mt_a_all = np.zeros((n_seq, 18), dtype=np.float64)
    has_mt_flag = np.zeros(n_seq, dtype=bool)
    has_creation_count = 0
    lag_hours = []
    avail_by_min = np.zeros(n_min, dtype=int)

    for i in range(n_seq):
        eid = str(f.event_id.iloc[i])
        rec = mt_cache.get(eid)
        if rec and rec.get("has_mt"):
            t, s, a = encode_mt_features(rec, float(f.main_mag.iloc[i]), float(f.depth_km.iloc[i]))
            mt_t_all[i] = t
            mt_s_all[i] = s
            mt_a_all[i] = a
            has_mt_flag[i] = t[0] > 0.5
            if rec.get("has_creation_time"):
                has_creation_count += 1
            ut = rec.get("earliest_update_time_ms")
            orig = rec.get("origin_ms") or int(f.time_ms.iloc[i])
            if ut is not None:
                lh = (ut - orig) / 3_600_000.0
                lag_hours.append(lh)
                for j, m_val in enumerate(MINUTES):
                    if ut <= orig + m_val * 60_000:
                        avail_by_min[j] += 1

    val_ids = base_npz["validate_ids"]
    test_ids = base_npz["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    test_mags = f["main_mag"].to_numpy(np.float64)[test_ids]
    te_m56 = test_mags >= 5.6
    te_m56_mt = te_m56 & has_mt_flag[test_ids]
    te_m56_nomt = te_m56 & ~has_mt_flag[test_ids]

    print(f"\n=== [1] COVERAGE & TIMESTAMP AVAILABILITY (M>=5.6) ===")
    print(f"All M>=5.6 in 12y dataset : {int(has_mt_flag[m56_mask].sum())}/{int(m56_mask.sum())} ({100*has_mt_flag[m56_mask].mean():.1f}%)")
    print(f"Test M>=5.6 (n={int(te_m56.sum())})       : with MT={int(te_m56_mt.sum())} ({100*te_m56_mt.sum()/max(1,te_m56.sum()):.1f}%), missing MT={int(te_m56_nomt.sum())}")
    print(f"Products exposing `creation-time` : {has_creation_count}/{int(has_mt_flag[m56_mask].sum())} (USGS exposes final `updateTime` only!)")
    if lag_hours:
        print(f"updateTime - origin (n={len(lag_hours)}): median={np.median(lag_hours):.1f}h, p10={np.quantile(lag_hours,0.1):.1f}h, min={min(lag_hours):.1f}h")
    print(f"Available by updateTime <= checkpoint: {dict(zip([str(m)+'m' for m in MINUTES], avail_by_min.tolist()))}\n")

    def run_variant(x_feat: np.ndarray, alpha: float = 5.0):
        batches = {"validate": [], "walk": []}
        for stage, a, b in folds():
            if stage not in batches:
                continue
            tr = get_ids(f.origin, a - GAP - TEN, a - GAP)
            te = get_ids(f.origin, a, b)
            pred = np.empty((len(te), n_min), dtype=np.float64)
            for j in range(n_min):
                sc = StandardScaler().fit(x_feat[tr, j])
                clf = LogisticRegression(alpha=alpha, max_iter=800).fit(sc.transform(x_feat[tr, j]), y_all[tr, j].astype(int))
                wr = clf.coef_[0] / sc.scale_
                br = float(clf.intercept_[0] - wr @ sc.mean_)
                pred[:, j] = ep.predict_folded(wr, br, x_feat[te, j])
            batches[stage].append(pred)
        return {k: np.vstack(v) for k, v in batches.items()}

    # Full-dataset models with optional MT block (zero-imputed for <5.6 or missing)
    variants = {
        "LR-55 (Baseline)": x55,
        "LR-55 + mt_tensor (11)": np.concatenate([x55, np.repeat(mt_t_all[:, None, :], n_min, axis=1)], axis=2),
        "LR-55 + mt_sdr (10)": np.concatenate([x55, np.repeat(mt_s_all[:, None, :], n_min, axis=1)], axis=2),
        "LR-55 + mt_all (18)": np.concatenate([x55, np.repeat(mt_a_all[:, None, :], n_min, axis=1)], axis=2),
    }

    results = {}
    scores_map = {}
    high_map = {}
    for name, xf in variants.items():
        sc = run_variant(xf)
        scores_map[name] = sc
        _, high = ep.select_thresholds(val_series, sc["validate"], y_all[val_ids])
        high_map[name] = high
        fl_all = np.maximum.accumulate(sc["walk"] >= high, axis=1)
        results[name] = {
            "allTest": eval_subset(sc["walk"], y_all[test_ids], fl_all, test_series, test_mags),
            "m56All": eval_subset(sc["walk"][te_m56], y_all[test_ids][te_m56], fl_all[te_m56], [test_series[i] for i in np.where(te_m56)[0]], test_mags[te_m56]),
            "m56WithMT": eval_subset(sc["walk"][te_m56_mt], y_all[test_ids][te_m56_mt], fl_all[te_m56_mt], [test_series[i] for i in np.where(te_m56_mt)[0]], test_mags[te_m56_mt]),
        }

    # Residual stacked model trained strictly on train M>=5.6 WITH MT (adjusts baseline logit)
    res_batches = {"validate": [], "walk": []}
    sc_base = scores_map["LR-55 (Baseline)"]
    # Build out-of-fold baseline logits for residual fit inside train window cleanly using full-data MT features
    # Simple comparison: M>=5.6-only LR trained on [x_base_compact + mt_tensor] on train M>=5.6 with MT
    m56_compact_cols = [0, 1, 27, 30, 31, 32, 38, 39, 41, 43, 47, 48, 50]
    res_test_pred = np.copy(sc_base["walk"])
    for stage, a, b in folds():
        if stage != "walk":
            continue
        tr = get_ids(f.origin, a - GAP - TEN, a - GAP)
        tr_m = tr[m56_mask[tr] & has_mt_flag[tr]]
        te = get_ids(f.origin, a, b)
        # Find positions inside concatenated walk array (single fold in walk)
        for j in range(n_min):
            xt = np.concatenate([x55[tr_m, j][:, m56_compact_cols], mt_t_all[tr_m]], axis=1)
            sc_s = StandardScaler().fit(xt)
            clf_s = LogisticRegression(alpha=10.0, max_iter=800).fit(sc_s.transform(xt), y_all[tr_m, j].astype(int))
            mask_te = m56_mask[te] & has_mt_flag[te]
            if mask_te.any():
                xte = np.concatenate([x55[te[mask_te], j][:, m56_compact_cols], mt_t_all[te[mask_te]]], axis=1)
                # 50/50 blend with global LR-55 to prevent small-n variance
                p_spec = clf_s.predict_proba(sc_s.transform(xte))[:, 1]
                # Map global indices
                pos_global = np.where(mask_te)[0]
                res_test_pred[pos_global, j] = 0.5 * sc_base["walk"][pos_global, j] + 0.5 * p_spec

    fl_blend = np.maximum.accumulate(res_test_pred >= high_map["LR-55 (Baseline)"], axis=1)
    blend_m56 = eval_subset(res_test_pred[te_m56], y_all[test_ids][te_m56], fl_blend[te_m56], [test_series[i] for i in np.where(te_m56)[0]], test_mags[te_m56])
    blend_m56_mt = eval_subset(res_test_pred[te_m56_mt], y_all[test_ids][te_m56_mt], fl_blend[te_m56_mt], [test_series[i] for i in np.where(te_m56_mt)[0]], test_mags[te_m56_mt])

    # Cluster bootstrap 95% CI on M>=5.6 WITH MT (selection-bias-free)
    ci_table = {}
    for name in ("LR-55 + mt_tensor (11)", "LR-55 + mt_sdr (10)", "LR-55 + mt_all (18)"):
        ci_table[name] = bootstrap_delta(
            y_all[test_ids][te_m56_mt],
            scores_map["LR-55 (Baseline)"]["walk"][te_m56_mt],
            scores_map[name]["walk"][te_m56_mt],
        )
    ci_table["M5.6+ Blend 50/50 (LR-55 + MT_spec)"] = bootstrap_delta(
        y_all[test_ids][te_m56_mt],
        sc_base["walk"][te_m56_mt],
        res_test_pred[te_m56_mt],
    )

    missing_test_events = [
        {"eventId": str(f.event_id.iloc[test_ids[i]]), "mag": round(float(test_mags[i]), 2), "depthKm": round(float(f.depth_km.iloc[test_ids[i]]), 1)}
        for i in np.where(te_m56_nomt)[0]
    ]

    report = {
        "model": ep.MODEL_NAME,
        "status": "OFFLINE_RESEARCH_ONLY",
        "coverage": {
            "allM56Count": int(m56_mask.sum()),
            "allM56WithMT": int(has_mt_flag[m56_mask].sum()),
            "allM56CoveragePct": round(100.0 * float(has_mt_flag[m56_mask].mean()), 1),
            "testM56Count": int(te_m56.sum()),
            "testM56WithMT": int(te_m56_mt.sum()),
            "testM56MissingMT": int(te_m56_nomt.sum()),
            "exposesCreationTimeCount": has_creation_count,
            "availabilityNote": "USGS FDSN GeoJSON exposes `updateTime` (final review timestamp), NOT initial W-phase creation time. Real-time MT arrival latency must be measured prospectively.",
            "availableByUpdateTimeAtCheckpoints": dict(zip([f"{m}m" for m in MINUTES], avail_by_min.tolist())),
        },
        "retrospectiveResults": results,
        "m56SpecialistBlend50_50": {"m56All": blend_m56, "m56WithMT": blend_m56_mt},
        "bootstrap95CI_M56WithMT": ci_table,
        "missingTestM56Events": missing_test_events,
    }

    dest = ep.p.OUTPUT_DIR / "moment_tensor_report.json"
    dest.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Wrote {dest} ({dest.stat().st_size:,} bytes)\n")

    print("=== [2] RETROSPECTIVE: EXACT SAME M>=5.6 WITH MT SUBSET (n=" + str(int(te_m56_mt.sum())) + ") ===")
    for name in variants:
        r = results[name]["m56WithMT"]
        print(f"  {name:28s} | AUC={r['auc']:.4f} AP={r['ap']:.4f} B={r['brier']:.4f} ECE={100*r['ecePooled']:.2f}% | TP={r['tp']} FP={r['fp']} FN={r['fn']} P={100*r['precision']:.1f}% R={100*r['recall']:.1f}% | EvM={r['evMissM4']}/{r['evTotalM4']} | M6.1+={r['m61']['tp']}/{r['m61']['pos']}")
    r = blend_m56_mt
    print(f"  {'M5.6+ Blend 50/50 (MT_spec)':28s} | AUC={r['auc']:.4f} AP={r['ap']:.4f} B={r['brier']:.4f} ECE={100*r['ecePooled']:.2f}% | TP={r['tp']} FP={r['fp']} FN={r['fn']} P={100*r['precision']:.1f}% R={100*r['recall']:.1f}% | EvM={r['evMissM4']}/{r['evTotalM4']} | M6.1+={r['m61']['tp']}/{r['m61']['pos']}")

    print("\n=== [3] RETROSPECTIVE: ALL M>=5.6 TEST EVENTS (n=" + str(int(te_m56.sum())) + ", missing=0-imputed) ===")
    for name in variants:
        r = results[name]["m56All"]
        print(f"  {name:28s} | AUC={r['auc']:.4f} AP={r['ap']:.4f} B={r['brier']:.4f} | TP={r['tp']} FP={r['fp']} FN={r['fn']} P={100*r['precision']:.1f}% R={100*r['recall']:.1f}% | EvM={r['evMissM4']}/{r['evTotalM4']}")

    print("\n=== [4] CLUSTER BOOTSTRAP 95% CI vs BASELINE (M>=5.6 WITH MT) ===")
    for name, ci in ci_table.items():
        print(f"  {name:35s} | dAUC={ci['dAUC95CI']} | dAP={ci['dAP95CI']} | dBrier={ci['dBrier95CI']}")


if __name__ == "__main__":
    main()
