"""Strictly Out-of-Time 10-Year Walk-Forward Back-test (2016-12-14 to 2026-12-14).

Uses the exact 55-feature matrix (`build_x55`), target `y48`, and `Policy V8` rules.
For each annual test fold [a, b) across 10 years:
  - Validation year [val_a, val_b) = [a - 48h - 1y, a - 48h) selects `low` and `high`
    thresholds strictly out-of-time (using a model trained strictly before val_a - 48h).
  - Test year [a, b) is scored by a model trained strictly on up to 10 years before a - 48h
    (starting from 2009-01-03, giving 7-10 years of strictly past training data per fold).

ETAS parameters are refit here on sequences that end before the first validation year.
The shared `elevated_design.npz` uses ETAS fitted through 2019-12, which overlaps the first
test folds, so its six ETAS columns are replaced in memory. The file and the production
model are left untouched.

The V8 rules themselves were designed on 2023-12..2026-12 data, so the last folds are not
an independent test of the policy. Writes `ml-pipeline/output/ten_year_backtest_report.json`.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

import export_primary as ep
import spatial_etas as sp
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES
from elevated_design import load
from elevated_fit import TEN, get_ids
from eval_policy_upgrade import apply_dynamic_latch, count_sub_events_at_checkpoints, mag_breakdown, summarize


TEMPORAL_COLS = slice(12, 14)
SPATIAL_COLS = slice(23, 27)


def etas_cutoff(ten_start: pd.Timestamp) -> pd.Timestamp:
    """Origins before this have complete 48h windows before the first validation year."""
    return ten_start - GAP - pd.DateOffset(years=1) - GAP


def fit_etas_before(df, f, series, cutoff: pd.Timestamp):
    """Fit temporal and spatial ETAS only on origins strictly before `cutoff`."""
    train = np.flatnonzero(f.origin < cutoff)
    temporal = w.fit_etas([series[i] for i in train])
    locations = sp.geometry(df, f, series)
    return temporal, sp.fit(series, locations, train, temporal), locations, train


def replace_etas(x: np.ndarray, series, locations, temporal: dict, kernel: dict) -> np.ndarray:
    """Copy the 27-column design with its ETAS columns recomputed, scaled as in elevated_design."""
    out = x.copy()
    for i, seq in enumerate(series):
        out[i, :, TEMPORAL_COLS] = np.log1p(
            np.array([w.etas_features(seq, minute, temporal) for minute in MINUTES])
        )
        out[i, :, SPATIAL_COLS] = sp.features(seq, locations[i], temporal, kernel, MINUTES)
    return out


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))

    ten_start = END - pd.DateOffset(years=10)
    cutoff = etas_cutoff(ten_start)
    temporal, kernel, locations, etas_train = fit_etas_before(df, f, series, cutoff)
    print(f"ETAS fit on {len(etas_train)} sequences before {cutoff.date()}", flush=True)
    x_27 = replace_etas(design["x"], series, locations, temporal, kernel)
    x_all = ep.build_x55(df, f, early_series, x_27)
    y_all = ep.build_y48(series)
    place_map = df.set_index("id")["place"].to_dict()

    origin_min = f.origin.min()

    all_te_ids: list[np.ndarray] = []
    all_scores: list[np.ndarray] = []
    all_base_elev: list[np.ndarray] = []
    all_v8_elev: list[np.ndarray] = []
    all_v8_watch: list[np.ndarray] = []
    all_v8_rule: list[list[str]] = []
    yearly_rows = []

    for yr_idx in range(10):
        a = ten_start + pd.DateOffset(years=yr_idx)
        b = ten_start + pd.DateOffset(years=yr_idx + 1)
        val_b = a - GAP
        val_a = val_b - pd.DateOffset(years=1)

        # Train validation-scoring model strictly before val_a - GAP
        tr_val_start = max(origin_min, val_a - GAP - TEN)
        tr_val_ids = get_ids(f.origin, tr_val_start, val_a - GAP)
        val_ids = get_ids(f.origin, val_a, val_b)

        val_scores = np.empty((len(val_ids), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            w_raw, b_raw = ep.fit_logreg_folded(x_all[tr_val_ids, j], y_all[tr_val_ids, j])
            val_scores[:, j] = ep.predict_folded(w_raw, b_raw, x_all[val_ids, j])

        low_y, high_y = ep.select_thresholds([series[i] for i in val_ids], val_scores, y_all[val_ids])

        # Train test-scoring model strictly before a - GAP
        tr_te_start = max(origin_min, a - GAP - TEN)
        tr_te_ids = get_ids(f.origin, tr_te_start, a - GAP)
        te_ids = get_ids(f.origin, a, b)

        te_scores = np.empty((len(te_ids), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            w_raw, b_raw = ep.fit_logreg_folded(x_all[tr_te_ids, j], y_all[tr_te_ids, j])
            te_scores[:, j] = ep.predict_folded(w_raw, b_raw, x_all[te_ids, j])

        te_series = [series[i] for i in te_ids]
        te_early = [early_series[i] for i in te_ids]
        te_sub35 = count_sub_events_at_checkpoints(te_early, MINUTES)
        te_mags = f["main_mag"].to_numpy(np.float64)[te_ids]
        te_depths = f["depth_km"].to_numpy(np.float64)[te_ids]

        # Baseline (48h latch)
        base_elev = np.maximum.accumulate(te_scores >= high_y, axis=1)

        # Policy V8
        safety = np.zeros_like(te_scores, dtype=bool)
        safety[(te_mags >= 5.8) & (te_depths < 40.0), :] = True
        prob_high = te_scores >= high_y
        prob_high[te_mags < 5.3, :] &= (te_sub35[te_mags < 5.3, :] >= 1)
        trig48 = safety | prob_high
        trig24 = (te_scores >= low_y) & ~trig48 & (te_sub35 >= 2)
        v8_elev = apply_dynamic_latch(trig48, trig24, MINUTES)
        v8_watch = (te_scores >= low_y) | v8_elev

        rules_y = []
        for k in range(len(te_ids)):
            if safety[k, 0]:
                rules_y.append("safety")
            elif np.any(prob_high[k]):
                rules_y.append("ml_high")
            elif np.any(trig24[k]):
                rules_y.append("two_stage")
            elif np.any(v8_watch[k]):
                rules_y.append("watch")
            else:
                rules_y.append("normal")

        opp_y = w.opportunities(te_series, delay=0, checkpoints=MINUTES)
        st_base = summarize(base_elev, opp_y)
        st_v8 = summarize(v8_elev, opp_y)
        st_watch = summarize(v8_watch, opp_y)

        yr_label = f"{b.year}"
        yearly_rows.append({
            "year": yr_label,
            "start": str(a.date()),
            "endExclusive": str(b.date()),
            "n": int(len(te_ids)),
            "trainN": int(len(tr_te_ids)),
            "baseline": st_base,
            "policyV8": st_v8,
            "watch": st_watch,
        })
        print(
            f"Year {yr_label} (n={len(te_ids):3d}, tr={len(tr_te_ids):4d}) | "
            f"Base P/R: {100*st_base['precision']:4.1f}%/{100*st_base['recall']:4.1f}% (FP={st_base['fp']:2d}) | "
            f"V8 P/R: {100*st_v8['precision']:4.1f}%/{100*st_v8['recall']:4.1f}% (TP={st_v8['tp']:2d}, FP={st_v8['fp']:2d}) | "
            f"W-Rec: {100*st_watch['recall']:4.1f}%",
            flush=True,
        )

        all_te_ids.append(te_ids)
        all_scores.append(te_scores)
        all_base_elev.append(base_elev)
        all_v8_elev.append(v8_elev)
        all_v8_watch.append(v8_watch)
        all_v8_rule.append(rules_y)

    cat_ids = np.concatenate(all_te_ids)
    cat_scores = np.vstack(all_scores)
    cat_base = np.vstack(all_base_elev)
    cat_v8 = np.vstack(all_v8_elev)
    cat_watch = np.vstack(all_v8_watch)
    cat_rules = [r for sub in all_v8_rule for r in sub]

    cat_series = [series[i] for i in cat_ids]
    cat_mags = f["main_mag"].to_numpy(np.float64)[cat_ids]
    cat_depths = f["depth_km"].to_numpy(np.float64)[cat_ids]
    cat_opp = w.opportunities(cat_series, delay=0, checkpoints=MINUTES)

    sum_base_10y = summarize(cat_base, cat_opp)
    sum_v8_10y = summarize(cat_v8, cat_opp)
    sum_watch_10y = summarize(cat_watch, cat_opp)
    mag_10y = mag_breakdown(cat_v8, cat_series, cat_mags)
    mag_base_10y = mag_breakdown(cat_base, cat_series, cat_mags)

    # Also compute pooled ECE across the 10-year test window
    y_10y = y_all[cat_ids]
    ece_10y = ep.compute_ece(cat_scores.ravel(), y_10y.ravel().astype(float))

    # Extract top notable real cases across the full 10 years
    notable = []
    for k, idx_f in enumerate(cat_ids):
        mm, _cidx, ta, ma = cat_series[k]
        n_child = int(np.sum((ta > 0) & (ta <= 2880) & (np.round(mm - ma, 5) > 0.1)))
        mag = float(cat_mags[k])
        dep = float(cat_depths[k])
        ev_id = str(f.iloc[idx_f].event_id)
        pl = str(place_map.get(ev_id, ""))
        ef = np.where(cat_v8[k])[0]
        if mag >= 6.8 or (any(t in pl.lower() for t in ("myanmar", "burma", "thailand", "laos", "andaman")) and (mag >= 5.8 or n_child >= 5)):
            notable.append({
                "id": ev_id,
                "date": str(f.iloc[idx_f].origin.date()),
                "mag": round(mag, 1),
                "depthKm": int(round(dep)),
                "place": pl,
                "actualAftershocksM4": n_child,
                "maxProbPct": round(float(np.max(cat_scores[k]) * 100), 1),
                "firstElevMin": int(MINUTES[ef[0]]) if len(ef) else None,
                "elevatedFired": bool(len(ef) > 0),
                "rule": cat_rules[k],
            })
    notable.sort(key=lambda r: (-r["mag"], -r["actualAftershocksM4"]))

    report = {
        "model": ep.MODEL_NAME,
        "policy": "V8_base_p70_small_req1sub_safety_m58_d40",
        "start": str(ten_start.date()),
        "endExclusive": str(END.date()),
        "years": 10,
        "n": int(len(cat_ids)),
        "etas": {
            "trainStart": str(f.origin.iloc[etas_train].min().date()),
            "trainEndExclusive": str(cutoff.date()),
            "trainN": int(len(etas_train)),
            "temporal": {k: float(v) for k, v in temporal.items()},
            "kernel": kernel,
        },
        "ecePooled": round(ece_10y, 4),
        "baseline10y": sum_base_10y,
        "policyV8_10y": sum_v8_10y,
        "watch10y": sum_watch_10y,
        "byMagV8_10y": mag_10y,
        "byMagBaseline_10y": mag_base_10y,
        "yearly": yearly_rows,
        "notableCases": notable[:30],
    }

    dest = ep.p.OUTPUT_DIR / "ten_year_backtest_report.json"
    dest.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")

    print("\n=== 10-YEAR OUT-OF-TIME SUMMARY (2016-12-14 .. 2026-12-14) ===")
    print(f"Total Mainshocks: {len(cat_ids):,} | Pooled ECE: {100*ece_10y:.2f}%")
    print(f"Baseline 10y : TP={sum_base_10y['tp']:3d} FP={sum_base_10y['fp']:3d} FN={sum_base_10y['fn']:3d} | Prec={100*sum_base_10y['precision']:.1f}% | Rec={100*sum_base_10y['recall']:.1f}% | F1={100*sum_base_10y['f1']:.1f}%")
    print(f"Policy V8 10y: TP={sum_v8_10y['tp']:3d} FP={sum_v8_10y['fp']:3d} FN={sum_v8_10y['fn']:3d} | Prec={100*sum_v8_10y['precision']:.1f}% | Rec={100*sum_v8_10y['recall']:.1f}% | F1={100*sum_v8_10y['f1']:.1f}%")
    print(f"WATCH 10y    : TP={sum_watch_10y['tp']:3d} FP={sum_watch_10y['fp']:3d} FN={sum_watch_10y['fn']:3d} | Rec={100*sum_watch_10y['recall']:.1f}% | EvMiss={sum_watch_10y['missed']}/{sum_watch_10y['events']}")
    print("\n=== 10-YEAR MAGNITUDE BREAKDOWN (Policy V8) ===")
    for b in mag_10y:
        print(f"  {b['bin']:<10} n={b['n']:4d} | Caught={b['tp']:3d}/{b['tp']+b['fn']:3d} ({100*b['recall']:5.1f}%) | Prec={100*b['precision']:5.1f}% | FP={b['fp']:2d}")


if __name__ == "__main__":
    main()
