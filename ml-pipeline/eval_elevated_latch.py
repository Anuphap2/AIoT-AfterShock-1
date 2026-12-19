"""Reproducible out-of-time backtest for the 48h ELEVATED latch policy.

Uses the exact same features (build_x55), target (y48: strictly-smaller M>=4
within [0, 48h] after mainshock), 10-year folds, and validation-selected `high`
cutoffs as `export_primary.py` — without retraining or altering `primary_model.json`.

Latch semantics (matches `backend-api/src/services/alertEngine.ts`):
  - When a sequence enters ELEVATED at any eligible checkpoint inside [0, 48h],
    the alert remains ACTIVE until `origin + 48h` (NOT `firstElevated + 48h`),
    keeping exact window alignment with target `y48`.

Writes `ml-pipeline/output/elevated_latch_report.json`.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, OUT as ELEVATED_OUT, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids


def _summarize(flags: np.ndarray, opp: tuple) -> dict:
    cov = w.coverage(opp, flags)
    cm = cov["confusion"]
    tp, fp, fn, tn = cm["tp"], cm["fp"], cm["fn"], cm["tn"]
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    return {
        "confusion": cm,
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "events": int(cov["events"]),
        "covered": int(cov["covered"]),
        "missed": int(cov["missed"]),
        "eventMissRate": round(cov["missed"] / max(1, cov["events"]), 4),
    }


def _mag_breakdown(flags: np.ndarray, test_series: list, test_mags: np.ndarray) -> list[dict]:
    bins = [
        ("M4.8-5.2", 4.8, 5.29),
        ("M5.3-5.5", 5.3, 5.59),
        ("M5.6-6.0", 5.6, 6.09),
        ("M6.1-6.5", 6.1, 6.59),
        ("M6.6+", 6.6, 9.9),
    ]
    rows = []
    for label, lo, hi in bins:
        idx = [i for i, m in enumerate(test_mags) if lo <= m <= hi]
        sub_opp = w.opportunities([test_series[i] for i in idx], delay=0, checkpoints=MINUTES)
        st = _summarize(flags[idx], sub_opp)
        rows.append({"bin": label, "n": len(idx), **st})
    return rows


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    base = np.load(DATA / "elevated_base_catalog.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))

    x_all = ep.build_x55(df, f, early_series, design["x"])
    y_all = ep.build_y48(series)

    lr_batches: dict[str, list[np.ndarray]] = {"validate": [], "fixed": [], "walk": []}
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

    lr = {st: np.vstack(lr_batches[st]) for st in lr_batches}
    val_ids = base["validate_ids"]
    test_ids = base["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    test_mags = f["main_mag"].to_numpy(np.float64)[test_ids]

    _, high = ep.select_thresholds(val_series, lr["validate"], y_all[val_ids])

    primary_report = json.loads((ep.p.OUTPUT_DIR / "primary_report.json").read_text(encoding="utf-8"))
    np.testing.assert_allclose(high, np.array(primary_report["high"]), atol=1e-12)

    out = {
        "model": ep.MODEL_NAME,
        "target": "aftershock_m4_48h_strict",
        "latchWindowSemantics": "origin_plus_48h",
        "start": str(START.date()),
        "endExclusive": str(END.date()),
        "n": int(len(test_ids)),
        "minutes": list(MINUTES),
        "high": [float(v) for v in high],
        "fixed": {},
        "walk": {},
    }

    for mode in ("fixed", "walk"):
        unlatched = lr[mode] >= high
        latched = np.maximum.accumulate(unlatched, axis=1)
        mode_res: dict = {"unlatched": {}, "latched": {}}
        for d in (0, 1, 5, 10, 15):
            opp = w.opportunities(test_series, delay=d, checkpoints=MINUTES)
            mode_res["unlatched"][str(d)] = _summarize(unlatched, opp)
            mode_res["latched"][str(d)] = _summarize(latched, opp)
        mode_res["magnitudeBreakdownUnlatched"] = _mag_breakdown(unlatched, test_series, test_mags)
        mode_res["magnitudeBreakdownLatched"] = _mag_breakdown(latched, test_series, test_mags)
        out[mode] = mode_res

        # Exact parity guard against committed primary_report.json unlatched ELEVATED metrics
        expected = primary_report[mode]["rf"]["elevated"]["confusion"]
        assert mode_res["unlatched"]["0"]["confusion"] == expected, (
            f"{mode} unlatched mismatch: {mode_res['unlatched']['0']['confusion']} != {expected}"
        )

    dest = ep.p.OUTPUT_DIR / "elevated_latch_report.json"
    dest.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    w0u = out["walk"]["unlatched"]["0"]
    w0l = out["walk"]["latched"]["0"]
    print(f"Wrote {dest} ({dest.stat().st_size:,} bytes)")
    print(
        f"Walk d=0 unlatched: TP={w0u['confusion']['tp']} FP={w0u['confusion']['fp']} "
        f"FN={w0u['confusion']['fn']} Prec={100*w0u['precision']:.1f}% EvMiss={w0u['missed']}/{w0u['events']}"
    )
    print(
        f"Walk d=0 latched  : TP={w0l['confusion']['tp']} FP={w0l['confusion']['fp']} "
        f"FN={w0l['confusion']['fn']} Prec={100*w0l['precision']:.1f}% EvMiss={w0l['missed']}/{w0l['events']}"
    )


if __name__ == "__main__":
    main()
