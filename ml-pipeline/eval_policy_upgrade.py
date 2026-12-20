"""Reproducible out-of-time backtest for the 4-step Policy Upgrade:
  1. Validation-selected T_high targeting Precision >= 0.80 (and 0.75 / 0.70 comparison)
  2. Safety Net: mag >= 5.8 and depth < 40 km -> ELEVATED (48h latch)
  3. Two-Stage Update on WATCH zone:
     - Upgrade WATCH -> ELEVATED (24h dynamic latch) when subEventsCount >= 2
     - Auto-clear WATCH -> NORMAL after 3h (checkpoint >= 360m or exact T+180m) when subEventsCount == 0
  4. Detailed audit of all 48 Baseline ELEVATED False Positives on the 1,120-event test set.

Writes `ml-pipeline/output/policy_upgrade_report.json`.
Zero changes to `primary_model.json` or production files.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids


def select_high_for_prec(
    val_scores: np.ndarray,
    val_labels: np.ndarray,
    low: np.ndarray,
    min_prec: float,
    min_prob: float = ep.ELEVATED_MIN_PROB,
    min_support: int = 10,
) -> np.ndarray:
    """Select per-checkpoint T_high strictly on validation set to achieve Precision >= min_prec."""
    high = []
    for j, minimum in enumerate(low):
        opts = []
        for th in np.arange(min_prob, 1.0, 0.01):
            a = val_scores[:, j] >= th
            tp = int((a & val_labels[:, j]).sum())
            fp = int((a & ~val_labels[:, j]).sum())
            if tp + fp >= min_support and tp >= min_prec * (tp + fp):
                opts.append((tp, -fp, float(th)))
        high.append(max(float(minimum), max(opts)[2] if opts else 1.0))
    return np.array(high, dtype=float)


def count_sub_events_at_checkpoints(sub_series: list, checkpoints: tuple[int, ...]) -> np.ndarray:
    """Return matrix [n_seq, n_cp] of sub-events observed strictly in (0, cp_min]."""
    n_seq = len(sub_series)
    n_cp = len(checkpoints)
    counts = np.zeros((n_seq, n_cp), dtype=np.int32)
    for i, (_main, _cidx, t_arr, _m_arr) in enumerate(sub_series):
        if len(t_arr) == 0:
            continue
        for j, m in enumerate(checkpoints):
            counts[i, j] = int(np.sum((t_arr > 0) & (t_arr <= m)))
    return counts


def apply_dynamic_latch(
    trigger_48h: np.ndarray,
    trigger_24h: np.ndarray,
    checkpoints: tuple[int, ...],
) -> np.ndarray:
    """Compute active ELEVATED boolean matrix [n_seq, n_cp] under dynamic latch:
      - trigger_48h at checkpoint j keeps ELEVATED active until origin + 48h (all remaining cps)
      - trigger_24h at checkpoint j keeps ELEVATED active until min(origin + 48h, cp[j] + 24h)
    """
    n_seq, n_cp = trigger_48h.shape
    active = np.zeros((n_seq, n_cp), dtype=bool)
    cp_arr = np.array(checkpoints, dtype=np.int32)
    for i in range(n_seq):
        latch_until = -1
        for j in range(n_cp):
            now_m = int(cp_arr[j])
            if trigger_48h[i, j]:
                latch_until = max(latch_until, 48 * 60)
            elif trigger_24h[i, j]:
                latch_until = max(latch_until, min(48 * 60, now_m + 24 * 60))
            if now_m <= latch_until:
                active[i, j] = True
    return active


def apply_watch_with_autoclear(
    scores: np.ndarray,
    low: np.ndarray,
    elevated_active: np.ndarray,
    sub_counts: np.ndarray,
    checkpoints: tuple[int, ...],
    autoclear_min: int | None = None,
) -> np.ndarray:
    """Compute active WATCH-or-higher flags for coverage evaluation.
    If autoclear_min is set (e.g. 180 or 360), sequences in WATCH (not ELEVATED)
    with sub_counts == 0 at cp >= autoclear_min drop to MONITOR/NORMAL.
    """
    watch_raw = (scores >= low) | elevated_active
    if autoclear_min is None:
        return watch_raw
    out = watch_raw.copy()
    for j, m in enumerate(checkpoints):
        if m >= autoclear_min:
            quiet_watch = out[:, j] & ~elevated_active[:, j] & (sub_counts[:, j] == 0)
            out[quiet_watch, j] = False
    return out


def summarize(flags: np.ndarray, opp: tuple) -> dict:
    cov = w.coverage(opp, flags)
    cm = cov["confusion"]
    tp, fp, fn, tn = cm["tp"], cm["fp"], cm["fn"], cm["tn"]
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    return {
        "tp": int(tp),
        "fp": int(fp),
        "fn": int(fn),
        "tn": int(tn),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "events": int(cov["events"]),
        "covered": int(cov["covered"]),
        "missed": int(cov["missed"]),
        "eventMissRate": round(cov["missed"] / max(1, cov["events"]), 4),
    }


def mag_breakdown(flags: np.ndarray, test_series: list, test_mags: np.ndarray) -> list[dict]:
    bins = [
        ("M4.8-5.2", 4.8, 5.29),
        ("M5.3-5.7", 5.3, 5.79),
        ("M5.8-6.0", 5.8, 6.09),
        ("M6.1-6.5", 6.1, 6.59),
        ("M6.6+", 6.6, 9.9),
    ]
    rows = []
    for label, lo, hi in bins:
        idx = [i for i, m in enumerate(test_mags) if lo <= m <= hi]
        sub_opp = w.opportunities([test_series[i] for i in idx], delay=0, checkpoints=MINUTES)
        st = summarize(flags[idx], sub_opp)
        rows.append({"bin": label, "n": len(idx), **st})
    return rows


def audit_baseline_fps(
    base_flags: np.ndarray,
    scores: np.ndarray,
    high: np.ndarray,
    opp: tuple,
    f_test,
    sub_counts_35: np.ndarray,
    sub_counts_40: np.ndarray,
) -> dict:
    i_arr, _j_arr, _codes, _n_ev, valid = opp
    n_seq = len(f_test)
    positive = np.bincount(i_arr, minlength=n_seq) > 0
    watched = (base_flags & valid).any(axis=1)
    fp_idx = np.where(~positive & watched)[0]

    by_mag = {"M4.8-5.2": 0, "M5.3-5.7": 0, "M5.8-6.0": 0, "M6.1+": 0}
    by_depth = {"<20km": 0, "20-40km": 0, "40-70km": 0, ">=70km": 0}
    by_first_cp: dict[str, int] = {}
    zero_sub_35_at_60m = 0
    zero_sub_35_at_360m = 0
    zero_sub_40_at_360m = 0
    cases = []

    idx_60 = MINUTES.index(60)
    idx_360 = MINUTES.index(360)

    for i in fp_idx:
        row = f_test.iloc[i]
        mag = float(row.main_mag)
        dep = float(row.depth_km)
        if mag < 5.3:
            by_mag["M4.8-5.2"] += 1
        elif mag < 5.8:
            by_mag["M5.3-5.7"] += 1
        elif mag < 6.1:
            by_mag["M5.8-6.0"] += 1
        else:
            by_mag["M6.1+"] += 1

        if dep < 20:
            by_depth["<20km"] += 1
        elif dep < 40:
            by_depth["20-40km"] += 1
        elif dep < 70:
            by_depth["40-70km"] += 1
        else:
            by_depth[">=70km"] += 1

        fired = np.where(base_flags[i])[0]
        first_min = int(MINUTES[fired[0]])
        by_first_cp[str(first_min)] = by_first_cp.get(str(first_min), 0) + 1

        s35_60 = int(sub_counts_35[i, idx_60])
        s35_360 = int(sub_counts_35[i, idx_360])
        s40_360 = int(sub_counts_40[i, idx_360])
        if s35_60 == 0:
            zero_sub_35_at_60m += 1
        if s35_360 == 0:
            zero_sub_35_at_360m += 1
        if s40_360 == 0:
            zero_sub_40_at_360m += 1

        margin = float(np.max(scores[i] - high))
        cases.append({
            "eventId": str(row.event_id),
            "mag": round(mag, 2),
            "depthKm": round(dep, 1),
            "firstFiredMin": first_min,
            "maxProb": round(float(np.max(scores[i])), 4),
            "maxMarginOverHigh": round(margin, 4),
            "subM35At60m": s35_60,
            "subM35At360m": s35_360,
            "subM40At360m": s40_360,
        })

    cases.sort(key=lambda c: (-c["mag"], -c["maxProb"]))
    return {
        "totalFP": int(len(fp_idx)),
        "byMag": by_mag,
        "byDepth": by_depth,
        "byFirstCheckpointMin": by_first_cp,
        "zeroSubM35At60m": zero_sub_35_at_60m,
        "zeroSubM35At360m": zero_sub_35_at_360m,
        "zeroSubM40At360m": zero_sub_40_at_360m,
        "topCases": cases[:15],
    }


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    base = np.load(DATA / "elevated_base_catalog.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))

    x_all = ep.build_x55(df, f, early_series, design["x"])
    y_all = ep.build_y48(series)

    lr_batches: dict[str, list[np.ndarray]] = {"validate": [], "walk": []}
    for stage, a, b in folds():
        if stage not in lr_batches:
            continue
        tr = get_ids(f.origin, a - GAP - TEN, a - GAP)
        te = get_ids(f.origin, a, b)
        pred = np.empty((len(te), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            w_raw, b_raw = ep.fit_logreg_folded(x_all[tr, j], y_all[tr, j])
            pred[:, j] = ep.predict_folded(w_raw, b_raw, x_all[te, j])
        lr_batches[stage].append(pred)

    val_scores = np.vstack(lr_batches["validate"])
    test_scores = np.vstack(lr_batches["walk"])

    val_ids = base["validate_ids"]
    test_ids = base["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    val_early = [early_series[i] for i in val_ids]
    test_early = [early_series[i] for i in test_ids]

    f_val = f.iloc[val_ids].reset_index(drop=True)
    f_test = f.iloc[test_ids].reset_index(drop=True)

    val_mags = f_val["main_mag"].to_numpy(np.float64)
    val_depths = f_val["depth_km"].to_numpy(np.float64)
    test_mags = f_test["main_mag"].to_numpy(np.float64)
    test_depths = f_test["depth_km"].to_numpy(np.float64)

    val_sub35 = count_sub_events_at_checkpoints(val_early, MINUTES)
    test_sub35 = count_sub_events_at_checkpoints(test_early, MINUTES)
    test_sub40 = count_sub_events_at_checkpoints(test_series, MINUTES)

    low, high_70 = ep.select_thresholds(val_series, val_scores, y_all[val_ids])
    high_75 = select_high_for_prec(val_scores, y_all[val_ids], low, min_prec=0.75)
    high_80 = select_high_for_prec(val_scores, y_all[val_ids], low, min_prec=0.80)
    high_85 = select_high_for_prec(val_scores, y_all[val_ids], low, min_prec=0.85)

    # Parity check against committed elevated_latch_report.json
    val_opp = w.opportunities(val_series, delay=0, checkpoints=MINUTES)
    test_opp = w.opportunities(test_series, delay=0, checkpoints=MINUTES)

    b0_test_flags = np.maximum.accumulate(test_scores >= high_70, axis=1)
    b0_test_summary = summarize(b0_test_flags, test_opp)
    committed = json.loads((ep.p.OUTPUT_DIR / "elevated_latch_report.json").read_text(encoding="utf-8"))
    committed_cm = committed["walk"]["latched"]["0"]["confusion"]
    assert (b0_test_summary["tp"], b0_test_summary["fp"], b0_test_summary["fn"]) == (
        committed_cm["tp"], committed_cm["fp"], committed_cm["fn"]
    ), f"Baseline mismatch: {b0_test_summary} != {committed_cm}"

    fp_audit = audit_baseline_fps(b0_test_flags, test_scores, high_70, test_opp, f_test, test_sub35, test_sub40)

    def eval_variant(
        name: str,
        high_vec: np.ndarray,
        safety_mag: float | None = None,
        safety_depth: float | None = None,
        two_stage_min_sub: int | None = None,
        two_stage_max_mag: float | None = None,
        suppress_small_single: bool = False,
        watch_autoclear_min: int | None = None,
    ) -> dict:
        res = {"name": name, "high": [round(float(v), 4) for v in high_vec]}
        for split_name, scores, mags, depths, sub35, opp, ser in (
            ("val", val_scores, val_mags, val_depths, val_sub35, val_opp, val_series),
            ("test", test_scores, test_mags, test_depths, test_sub35, test_opp, test_series),
        ):
            n_seq, n_cp = scores.shape
            safety = np.zeros((n_seq, n_cp), dtype=bool)
            if safety_mag is not None and safety_depth is not None:
                safety_mask = (mags >= safety_mag) & (depths < safety_depth)
                safety[safety_mask, :] = True

            prob_high = scores >= high_vec
            if suppress_small_single:
                # Require at least 1 sub-event (M>=3.5) for M4.8-5.2 to trigger ELEVATED
                small_mask = mags < 5.3
                prob_high[small_mask, :] &= (sub35[small_mask, :] >= 1)

            trigger_48h = safety | prob_high

            trigger_24h = np.zeros((n_seq, n_cp), dtype=bool)
            if two_stage_min_sub is not None:
                in_watch = (scores >= low) & ~trigger_48h
                sub_ok = sub35 >= two_stage_min_sub
                if two_stage_max_mag is not None:
                    sub_ok &= (mags[:, None] <= two_stage_max_mag)
                trigger_24h = in_watch & sub_ok

            elev_flags = apply_dynamic_latch(trigger_48h, trigger_24h, MINUTES)
            watch_flags = apply_watch_with_autoclear(
                scores, low, elev_flags, sub35, MINUTES, autoclear_min=watch_autoclear_min
            )
            elev_sum = summarize(elev_flags, opp)
            watch_sum = summarize(watch_flags, opp)
            # Active WATCH checkpoints fraction (measures noise/banner duration)
            watch_only_cp_rate = round(float(np.mean(watch_flags & ~elev_flags)), 4)

            entry = {
                "elevated": elev_sum,
                "watch": {**watch_sum, "watchOnlyCpRate": watch_only_cp_rate},
            }
            if split_name == "test":
                entry["elevatedByMag"] = mag_breakdown(elev_flags, ser, mags)
            res[split_name] = entry
        return res

    variants = [
        eval_variant("B0_baseline_p70", high_70),
        eval_variant("V1_prec80_only", high_80),
        eval_variant("V2_prec80_safety_m58_d40", high_80, safety_mag=5.8, safety_depth=40.0),
        eval_variant("V3_prec80_safety_m58_d40_twostage2", high_80, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2),
        eval_variant("V4_prec80_safety_m60_d40_twostage2", high_80, safety_mag=6.0, safety_depth=40.0, two_stage_min_sub=2),
        eval_variant("V5_prec75_safety_m58_d40_twostage2", high_75, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2),
        eval_variant("V6_prec75_safety_m60_d40_twostage2", high_75, safety_mag=6.0, safety_depth=40.0, two_stage_min_sub=2),
        eval_variant("V7_base_p70_safety_m58_d40_twostage2", high_70, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2),
        eval_variant("V8_base_p70_small_req1sub_safety_m58_d40", high_70, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2, suppress_small_single=True),
        eval_variant("V9_prec80_safety_m58_d40_twostage2_autoclear6h", high_80, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2, watch_autoclear_min=360),
        eval_variant("V10_prec85_safety_m58_d40_twostage2", high_85, safety_mag=5.8, safety_depth=40.0, two_stage_min_sub=2),
    ]

    # Detailed delay & yearly verification for B0 (baseline) vs V8 (selected policy)
    def build_v8_flags(scores: np.ndarray, mags: np.ndarray, depths: np.ndarray, sub35: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        n_seq, n_cp = scores.shape
        safety = np.zeros((n_seq, n_cp), dtype=bool)
        safety[(mags >= 5.8) & (depths < 40.0), :] = True
        prob_high = scores >= high_70
        small_mask = mags < 5.3
        prob_high[small_mask, :] &= (sub35[small_mask, :] >= 1)
        trigger_48h = safety | prob_high
        trigger_24h = (scores >= low) & ~trigger_48h & (sub35 >= 2)
        elev = apply_dynamic_latch(trigger_48h, trigger_24h, MINUTES)
        watch = (scores >= low) | elev
        return elev, watch

    v8_test_elev, _ = build_v8_flags(test_scores, test_mags, test_depths, test_sub35)
    delay_comparison = {}
    for d in (0, 1, 5, 10, 15):
        opp_d = w.opportunities(test_series, delay=d, checkpoints=MINUTES)
        delay_comparison[str(d)] = {
            "baseline": summarize(b0_test_flags, opp_d),
            "upgraded_V8": summarize(v8_test_elev, opp_d),
        }

    yr_split = f_test["origin"] >= (START + ep.p.pd.DateOffset(years=1))
    yearly_comparison = {}
    for yr_label, mask in (("year1_2025", (~yr_split).to_numpy()), ("year2_2026", yr_split.to_numpy())):
        idx_yr = np.where(mask)[0]
        opp_yr = w.opportunities([test_series[i] for i in idx_yr], delay=0, checkpoints=MINUTES)
        yearly_comparison[yr_label] = {
            "n": int(len(idx_yr)),
            "baseline": summarize(b0_test_flags[idx_yr], opp_yr),
            "upgraded_V8": summarize(v8_test_elev[idx_yr], opp_yr),
        }

    report = {
        "model": ep.MODEL_NAME,
        "validationWindow": "2023-12-12..2024-12-12",
        "testWindow": f"{START.date()}..{END.date()}",
        "nVal": int(len(val_ids)),
        "nTest": int(len(test_ids)),
        "minutes": list(MINUTES),
        "low": [round(float(v), 5) for v in low],
        "highByMinPrec": {
            "0.70": [round(float(v), 4) for v in high_70],
            "0.75": [round(float(v), 4) for v in high_75],
            "0.80": [round(float(v), 4) for v in high_80],
            "0.85": [round(float(v), 4) for v in high_85],
        },
        "baseline48FPAudit": fp_audit,
        "variants": variants,
        "selectedPolicy": {
            "id": "V8_base_p70_small_req1sub_safety_m58_d40",
            "rules": {
                "safetyNet": "mag >= 5.8 and depthKm < 40 -> ELEVATED (48h latch)",
                "highProbLarge": "mag >= 5.3 and prob >= T_high -> ELEVATED (48h latch)",
                "highProbSmallGate": "mag < 5.3 and prob >= T_high and subEventsM35 >= 1 -> ELEVATED (48h latch)",
                "twoStageUpgrade": "prob >= T_low and subEventsM35 >= 2 -> ELEVATED (24h dynamic latch, capped at origin+48h)",
                "watchZone": "prob >= T_low -> WATCH (silent, 6h latch; advisory if quiet >= 3h)",
            },
            "delayComparison": delay_comparison,
            "yearlyComparison": yearly_comparison,
        },
    }

    dest = ep.p.OUTPUT_DIR / "policy_upgrade_report.json"
    dest.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")

    print(f"Wrote {dest}")
    print("\n=== 48 Baseline ELEVATED FP Audit (Test n=1120) ===")
    print(json.dumps({k: v for k, v in fp_audit.items() if k != "topCases"}, indent=2))
    print("\n=== Variant Comparison (ELEVATED) ===")
    print(f"{'Variant':<46} | {'Val P/R (TP/FP)':<18} | {'Test P / R / F1':<21} | {'TP/FP/FN':<13} | {'EvMiss':<9} | {'WatchOnlyCP'}")
    print("-" * 126)
    for v in variants:
        ve = v["val"]["elevated"]
        te = v["test"]["elevated"]
        tw = v["test"]["watch"]
        print(
            f"{v['name']:<46} | "
            f"{100*ve['precision']:4.1f}%/{100*ve['recall']:4.1f}% ({ve['tp']:2d}/{ve['fp']:2d}) | "
            f"{100*te['precision']:4.1f}% / {100*te['recall']:4.1f}% / {100*te['f1']:4.1f}% | "
            f"{te['tp']:3d}/{te['fp']:2d}/{te['fn']:3d}   | "
            f"{te['missed']:3d}/{te['events']:4d} | "
            f"{100*tw['watchOnlyCpRate']:5.1f}% (W-Rec {100*tw['recall']:4.1f}%)"
        )


if __name__ == "__main__":
    main()
