"""Phase 1 Validation of Shadow Candidate: M4.8-5.2 (+0.05) vs Production Baseline.

Does NOT modify production thresholds or `primary_model.json`.
Checks:
  1. Temporal holdout: evaluates +0.05 (and other deltas) on BOTH validation year
     (2023-12-12..2024-12-12) and held-out test window (2024-12-14..2026-12-14).
  2. Sequence-paired bootstrap 95% CIs (2,000 resamples) for Precision, Recall, FPR,
     and paired differences (Delta FP, Delta Precision, Delta EvMiss), plus exact
     McNemar p-value on negative sequences (FP flip count).
  3. Exact event-level audit of EVERY newly missed child aftershock (162 -> 171):
     mainshock id/mag/depth/place, child mag, minutes after mainshock, alert delay.
  4. Operational alert-time latency delta across all TP sequences (especially M4.8-5.2 & M5.3+).

Writes `ml-pipeline/output/shadow_candidate_report.json`.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids


def _latch(raw: np.ndarray) -> np.ndarray:
    return np.maximum.accumulate(raw, axis=1)


def _eval_seq_and_events(flags: np.ndarray, opp: tuple, n_seq: int) -> dict:
    i_arr, j_arr, codes, n_ev, valid = opp
    hits = (j_arr >= 0) & flags[i_arr, j_arr]
    watched = (flags & valid).any(axis=1)
    positive = np.bincount(i_arr, minlength=n_seq) > 0
    timely = np.bincount(i_arr[hits], minlength=n_seq) > 0
    tp = int((positive & timely).sum())
    fn = int((positive & ~timely).sum())
    fp = int((~positive & watched).sum())
    tn = int((~positive & ~watched).sum())
    covered_mask = np.bincount(codes[hits], minlength=n_ev) > 0
    missed = int(n_ev - covered_mask.sum())
    return dict(
        tp=tp, fp=fp, fn=fn, tn=tn,
        prec=tp / max(1, tp + fp),
        rec=tp / max(1, tp + fn),
        fpr=fp / max(1, fp + tn),
        ev_total=int(n_ev),
        ev_missed=missed,
        ev_miss_rate=missed / max(1, n_ev),
        positive_seq=positive,
        timely_seq=timely,
        watched_seq=watched,
        covered_mask=covered_mask,
    )


def _exact_mcnemar_p(b: int, c: int) -> float:
    """Two-sided exact binomial McNemar p-value for discordant counts (b, c)."""
    n = b + c
    if n == 0:
        return 1.0
    k = min(b, c)
    p = sum(math.comb(n, r) * (0.5 ** n) for r in range(k + 1)) * 2.0
    return float(min(1.0, p))


def _bootstrap_cis(base: dict, cand: dict, n_seq: int, opp: tuple, n_boot: int = 2000, seed: int = 42) -> dict:
    rng = np.random.default_rng(seed)
    pos = base["positive_seq"]
    tb = base["timely_seq"]
    wb = base["watched_seq"]
    tc = cand["timely_seq"]
    wc = cand["watched_seq"]

    # Map each unique event code -> originating sequence(s) for event-level paired bootstrap
    i_arr, j_arr, codes, n_ev, _ = opp
    hits_b = (j_arr >= 0) & base["flags"][i_arr, j_arr]
    hits_c = (j_arr >= 0) & cand["flags"][i_arr, j_arr]
    seq_ev_tot = np.zeros(n_seq, dtype=np.int64)
    seq_ev_miss_b = np.zeros(n_seq, dtype=np.int64)
    seq_ev_miss_c = np.zeros(n_seq, dtype=np.int64)
    # Use sequence-opportunity pairs for fast exact paired difference bootstrap
    for idx_opp in range(len(i_arr)):
        s_idx = int(i_arr[idx_opp])
        seq_ev_tot[s_idx] += 1
        if not hits_b[idx_opp]:
            seq_ev_miss_b[s_idx] += 1
        if not hits_c[idx_opp]:
            seq_ev_miss_c[s_idx] += 1

    b_p, b_r, b_fpr = np.empty(n_boot), np.empty(n_boot), np.empty(n_boot)
    c_p, c_r, c_fpr = np.empty(n_boot), np.empty(n_boot), np.empty(n_boot)
    d_p, d_r, d_fp, d_evm = np.empty(n_boot), np.empty(n_boot), np.empty(n_boot), np.empty(n_boot)

    for k in range(n_boot):
        s = rng.integers(0, n_seq, size=n_seq)
        ps = pos[s]
        tp_b = int((ps & tb[s]).sum())
        fp_b = int((~ps & wb[s]).sum())
        fn_b = int((ps & ~tb[s]).sum())
        tn_b = int((~ps & ~wb[s]).sum())
        tp_c = int((ps & tc[s]).sum())
        fp_c = int((~ps & wc[s]).sum())
        fn_c = int((ps & ~tc[s]).sum())
        tn_c = int((~ps & ~wc[s]).sum())

        b_p[k] = tp_b / max(1, tp_b + fp_b)
        b_r[k] = tp_b / max(1, tp_b + fn_b)
        b_fpr[k] = fp_b / max(1, fp_b + tn_b)
        c_p[k] = tp_c / max(1, tp_c + fp_c)
        c_r[k] = tp_c / max(1, tp_c + fn_c)
        c_fpr[k] = fp_c / max(1, fp_c + tn_c)
        d_p[k] = c_p[k] - b_p[k]
        d_r[k] = c_r[k] - b_r[k]
        d_fp[k] = fp_c - fp_b
        ev_tot_k = max(1, int(seq_ev_tot[s].sum()))
        d_evm[k] = (seq_ev_miss_c[s].sum() - seq_ev_miss_b[s].sum()) / ev_tot_k

    def ci(arr: np.ndarray) -> list[float]:
        return [round(float(np.quantile(arr, 0.025)), 4), round(float(np.quantile(arr, 0.975)), 4)]

    # Discordant negative sequences (FP flips) and positive sequences (TP flips)
    neg = ~pos
    fp_dropped = int((neg & wb & ~wc).sum())
    fp_added = int((neg & ~wb & wc).sum())
    tp_dropped = int((pos & tb & ~tc).sum())
    tp_added = int((pos & ~tb & tc).sum())

    return {
        "nBootstrap": n_boot,
        "baseline95CI": {"precision": ci(b_p), "recall": ci(b_r), "fpr": ci(b_fpr)},
        "candidate95CI": {"precision": ci(c_p), "recall": ci(c_r), "fpr": ci(c_fpr)},
        "pairedDelta95CI": {
            "deltaPrecision": ci(d_p),
            "deltaRecall": ci(d_r),
            "deltaFP": [int(np.quantile(d_fp, 0.025)), int(np.quantile(d_fp, 0.975))],
            "deltaOppMissRate": ci(d_evm),
        },
        "mcnemarNegativeFP": {
            "droppedFP": fp_dropped,
            "addedFP": fp_added,
            "exactPValue": round(_exact_mcnemar_p(fp_dropped, fp_added), 4),
        },
        "mcnemarPositiveTP": {
            "droppedTP": tp_dropped,
            "addedTP": tp_added,
            "exactPValue": round(_exact_mcnemar_p(tp_dropped, tp_added), 4),
        },
    }


def _newly_missed_events(base: dict, cand: dict, opp: tuple, test_series: list, f_test) -> list[dict]:
    i_arr, j_arr, codes, n_ev, _ = opp
    newly_missed_codes = np.where(base["covered_mask"] & ~cand["covered_mask"])[0]
    details = []
    seen_child_idx = set()
    for code in newly_missed_codes:
        match_pos = np.where(codes == code)[0]
        # Pick the primary (earliest-origin) sequence link for clean reporting
        pos_idx = int(match_pos[0])
        seq_i = int(i_arr[pos_idx])
        main_mag, child_indices, t_arr, m_arr = test_series[seq_i]
        # Map code back to child event in dataframe
        # Find exact child index matching unique_id order
        row = f_test.iloc[seq_i]
        base_fire = np.where(base["flags"][seq_i])[0]
        cand_fire = np.where(cand["flags"][seq_i])[0]
        base_min = int(MINUTES[base_fire[0]]) if len(base_fire) else None
        cand_min = int(MINUTES[cand_fire[0]]) if len(cand_fire) else None

        # Locate the specific child event(s) that were hit by base but missed by cand on this sequence
        for mp in match_pos:
            si = int(i_arr[mp])
            rj = int(j_arr[mp])
            hit_b = (rj >= 0) and bool(base["flags"][si, rj])
            hit_c = (rj >= 0) and bool(cand["flags"][si, rj])
            if hit_b and not hit_c:
                mm, cidx, ta, ma = test_series[si]
                # Find the child at round rj
                cand_children = [
                    (int(cidx[k]), float(ta[k]), float(ma[k]))
                    for k in range(len(cidx))
                    if int(np.searchsorted(MINUTES, ta[k], side="left") - 1) == rj and round(mm - ma[k], 5) > 0.1
                ]
                for child_df_idx, dt_min, cmag in cand_children:
                    if child_df_idx in seen_child_idx:
                        continue
                    seen_child_idx.add(child_df_idx)
                    r_main = f_test.iloc[si]
                    bf = np.where(base["flags"][si])[0]
                    cf = np.where(cand["flags"][si])[0]
                    details.append({
                        "uniqueCode": int(code),
                        "mainshockId": str(r_main.event_id),
                        "mainMag": round(float(r_main.main_mag), 2),
                        "mainDepthKm": round(float(r_main.depth_km), 1),
                        "mainPlace": str(r_main.place) if hasattr(r_main, "place") else "",
                        "childMag": round(cmag, 2),
                        "childMinutesAfterMain": round(dt_min, 1),
                        "baselineAlertMin": int(MINUTES[bf[0]]) if len(bf) else None,
                        "candidateAlertMin": int(MINUTES[cf[0]]) if len(cf) else None,
                        "delayMinutes": (int(MINUTES[cf[0]]) - int(MINUTES[bf[0]])) if (len(bf) and len(cf)) else None,
                    })
    details.sort(key=lambda d: (-d["childMag"], d["childMinutesAfterMain"]))
    return details


def _alert_latency_diff(base_flags: np.ndarray, cand_flags: np.ndarray, test_mags: np.ndarray, positive_seq: np.ndarray) -> dict:
    deltas_all = []
    deltas_small = []
    deltas_large = []
    delayed_count = 0
    for i in range(len(test_mags)):
        if not positive_seq[i]:
            continue
        bf = np.where(base_flags[i])[0]
        cf = np.where(cand_flags[i])[0]
        if len(bf) and len(cf):
            dt = int(MINUTES[cf[0]] - MINUTES[bf[0]])
            deltas_all.append(dt)
            if dt > 0:
                delayed_count += 1
            if test_mags[i] < 5.3:
                deltas_small.append(dt)
            else:
                deltas_large.append(dt)
    arr = np.array(deltas_all, dtype=float)
    arr_s = np.array(deltas_small, dtype=float) if deltas_small else np.array([0.0])
    arr_l = np.array(deltas_large, dtype=float) if deltas_large else np.array([0.0])
    return {
        "positiveAlertedByBoth": len(deltas_all),
        "delayedSequences": delayed_count,
        "medianDelayMin": float(np.median(arr)) if len(arr) else 0.0,
        "meanDelayMin": round(float(np.mean(arr)), 1) if len(arr) else 0.0,
        "maxDelayMin": float(np.max(arr)) if len(arr) else 0.0,
        "m48_52_delayedSequences": int((arr_s > 0).sum()),
        "m48_52_meanDelayMin": round(float(np.mean(arr_s)), 1) if len(deltas_small) else 0.0,
        "m53plus_delayedSequences": int((arr_l > 0).sum()),
        "m53plus_maxDelayMin": float(np.max(arr_l)) if len(deltas_large) else 0.0,
    }


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    base_npz = np.load(DATA / "elevated_base_catalog.npz")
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

    val_ids = base_npz["validate_ids"]
    test_ids = base_npz["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    val_scores = np.vstack(lr_batches["validate"])
    test_scores = np.vstack(lr_batches["walk"])
    val_mags = f["main_mag"].to_numpy(np.float64)[val_ids]
    test_mags = f["main_mag"].to_numpy(np.float64)[test_ids]
    f_test = f.iloc[test_ids].reset_index(drop=True)

    _, high_base = ep.select_thresholds(val_series, val_scores, y_all[val_ids])

    def build_cand_flags(scores: np.ndarray, mags_arr: np.ndarray, delta: float) -> np.ndarray:
        raw = np.zeros_like(scores, dtype=bool)
        sm = mags_arr < 5.3
        raw[sm] = scores[sm] >= np.minimum(1.0, high_base + delta)
        raw[~sm] = scores[~sm] >= high_base
        return _latch(raw)

    opp_val = w.opportunities(val_series, delay=0, checkpoints=MINUTES)
    opp_test = w.opportunities(test_series, delay=0, checkpoints=MINUTES)

    val_sweep = []
    for delta in (0.0, 0.03, 0.05, 0.08, 0.10, 0.15):
        fv = build_cand_flags(val_scores, val_mags, delta)
        ft = build_cand_flags(test_scores, test_mags, delta)
        sv = _eval_seq_and_events(fv, opp_val, len(val_ids))
        st = _eval_seq_and_events(ft, opp_test, len(test_ids))
        val_sweep.append({
            "deltaSmall": delta,
            "val": {k: sv[k] for k in ("tp", "fp", "fn", "tn", "ev_missed", "ev_total")} | {"precision": round(sv["prec"], 4), "recall": round(sv["rec"], 4)},
            "test": {k: st[k] for k in ("tp", "fp", "fn", "tn", "ev_missed", "ev_total")} | {"precision": round(st["prec"], 4), "recall": round(st["rec"], 4)},
        })

    base_flags = _latch(test_scores >= high_base)
    cand_flags = build_cand_flags(test_scores, test_mags, 0.05)
    base_res = _eval_seq_and_events(base_flags, opp_test, len(test_ids))
    cand_res = _eval_seq_and_events(cand_flags, opp_test, len(test_ids))
    base_res["flags"] = base_flags
    cand_res["flags"] = cand_flags

    cis = _bootstrap_cis(base_res, cand_res, len(test_ids), opp_test, n_boot=2000, seed=42)
    newly_missed = _newly_missed_events(base_res, cand_res, opp_test, test_series, f_test)
    latency_diff = _alert_latency_diff(base_flags, cand_flags, test_mags, base_res["positive_seq"])

    report = {
        "model": ep.MODEL_NAME,
        "candidate": "M4.8-5.2 (+0.05 offset on val high cutoffs)",
        "validationWindow": "2023-12-12..2024-12-12",
        "testWindow": f"{START.date()}..{END.date()}",
        "nTest": int(len(test_ids)),
        "highBase": [float(v) for v in high_base],
        "temporalHoldoutSweep": val_sweep,
        "bootstrapAndMcNemar": cis,
        "newlyMissedEventsCount": len(newly_missed),
        "newlyMissedEvents": newly_missed,
        "operationalLatencyDelta": latency_diff,
    }

    dest = ep.p.OUTPUT_DIR / "shadow_candidate_report.json"
    dest.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")

    print(f"Wrote {dest} ({dest.stat().st_size:,} bytes)\n")
    print("=== [1] TEMPORAL HOLDOUT SWEEP (val vs test) ===")
    for row in val_sweep:
        v, t = row["val"], row["test"]
        print(
            f"  +{row['deltaSmall']:.2f} | VAL: TP={v['tp']:2d} FP={v['fp']:2d} FN={v['fn']:2d} P={100*v['precision']:5.1f}% EvM={v['ev_missed']:3d} "
            f"| TEST: TP={t['tp']:3d} FP={t['fp']:2d} FN={t['fn']:3d} P={100*t['precision']:5.1f}% EvM={t['ev_missed']:3d}"
        )

    print("\n=== [2] 95% BOOTSTRAP CI (2,000 resamples) & EXACT McNEMAR ===")
    print(f"  Baseline  P={100*base_res['prec']:.1f}% {cis['baseline95CI']['precision']} | R={100*base_res['rec']:.1f}% {cis['baseline95CI']['recall']} | FPR={100*base_res['fpr']:.1f}% {cis['baseline95CI']['fpr']}")
    print(f"  Candidate P={100*cand_res['prec']:.1f}% {cis['candidate95CI']['precision']} | R={100*cand_res['rec']:.1f}% {cis['candidate95CI']['recall']} | FPR={100*cand_res['fpr']:.1f}% {cis['candidate95CI']['fpr']}")
    print(f"  Paired deltaP={cis['pairedDelta95CI']['deltaPrecision']} deltaR={cis['pairedDelta95CI']['deltaRecall']} deltaFP={cis['pairedDelta95CI']['deltaFP']}")
    print(f"  McNemar negative (FP): dropped={cis['mcnemarNegativeFP']['droppedFP']} added={cis['mcnemarNegativeFP']['addedFP']} exact_p={cis['mcnemarNegativeFP']['exactPValue']}")
    print(f"  McNemar positive (TP): dropped={cis['mcnemarPositiveTP']['droppedTP']} added={cis['mcnemarPositiveTP']['addedTP']} exact_p={cis['mcnemarPositiveTP']['exactPValue']}")

    print(f"\n=== [3] EXACT {len(newly_missed)} NEWLY MISSED CHILD AFTERSHOCKS (162 -> 171) ===")
    for e in newly_missed:
        print(
            f"  child M{e['childMag']:.1f} (+{e['childMinutesAfterMain']:6.1f}m) | main {e['mainshockId']} M{e['mainMag']:.1f} d={e['mainDepthKm']}km "
            f"| base={e['baselineAlertMin']}m -> cand={e['candidateAlertMin']}m (delay={e['delayMinutes']}m)"
        )

    print("\n=== [4] OPERATIONAL ALERT-TIME LATENCY DELTA ===")
    print(" ", json.dumps(latency_diff))


if __name__ == "__main__":
    main()
