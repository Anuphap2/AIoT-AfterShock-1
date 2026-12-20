"""Diagnostic Suite: Is the aftershock model ceiling caused by Data, Features, or Model Capacity?

Runs strictly out-of-time diagnostics on the exact production `LogReg-55 + Spatial ETAS + b-positive`
feature matrix (`build_x55`, target `y48`):
  0. Exact dataset coverage (years, counts, positive rates for Full Catalog, 10y Train, Val, Test).
  1. Learning Curve (25%, 50%, 75%, 100% of 10-year Train + Full 15-year 2009..2023 Train).
  2. Feature Ablation (Core 5 vs Base 12 vs Base 27 vs Full 55 vs Permutation-pruned on Val).
  3. Model Capacity Test (LogReg-55 vs Shallow LightGBM depth=3 vs Shallow XGBoost depth=3 vs Blend).

Writes `ml-pipeline/output/ceiling_diagnostic_report.json`.
"""
from __future__ import annotations

import json
import warnings

import numpy as np
from lightgbm import LGBMClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, START, VAL
from elevated_design import load
from elevated_fit import TEN, get_ids

warnings.filterwarnings("ignore")

FEATURE_NAMES_55 = [
    # 0..11 Base 12
    "main_mag", "depth_km", "dist_fault_km", "vs30", "is_subduction", "in_bangkok_basin",
    "early_as_count", "early_as_max_mag", "rj_prior_prob24", "rj_bayes_prob24",
    "hist_count_2y", "hist_max_mag_2y",
    # 12..13 Temporal ETAS
    "etas_rate", "etas_direct",
    # 14..17 Depth indicators
    "depth_eq_10", "depth_eq_35", "log_depth_gt40", "log_depth_gt70",
    # 18..22 Near history
    "near_25km_cnt", "near_25km_samedepth", "near_25km_7d", "near_100km_30d", "near_100km_m4_45",
    # 23..26 Spatial ETAS
    "sp_etas_rate", "sp_etas_direct", "sp_etas_centered", "sp_etas_prior_direct",
    # 27..40 Static physics ext (14)
    "log_n40_100km", "gr_ratio", "e_2y", "e_30d", "e_7d", "e_1d",
    "log_n1d_50km", "log_n7d_50km", "log_min_days", "mag_gap", "log_near_samedepth40",
    "is_shallow_25", "mag_depth_int", "e30d_minus_mainE",
    # 41..46 Dynamic early ext (6)
    "e_as_minus_mainE", "log_last_gap", "log_recent_rate", "log_n_m45_as", "log_n_m50_as", "max_as_minus_main",
    # 47..52 Static b-positive (6)
    "bp_100", "bp_30d", "bp_shift_30d", "bp_250", "log_nbp_100", "log_nbp_250",
    # 53..54 Dynamic b-positive (2)
    "bp_early", "bp_shift_early",
]

CORE5_IDX = [0, 1, 24, 47, 6]  # main_mag, depth_km, sp_etas_direct, bp_100, early_as_count
KEY_ROUNDS = [0, 3, 5, 6]      # 1m, 15m, 60m, 360m


def eval_probs(y: np.ndarray, p: np.ndarray) -> dict:
    return {
        "pr_auc": round(float(average_precision_score(y, p)), 4),
        "roc_auc": round(float(roc_auc_score(y, p)), 4),
        "brier": round(float(brier_score_loss(y, p)), 4),
    }


def fit_eval_lr(x_tr: np.ndarray, y_tr: np.ndarray, x_ev: np.ndarray) -> np.ndarray:
    w_raw, b_raw = ep.fit_logreg_folded(x_tr, y_tr)
    return ep.predict_folded(w_raw, b_raw, x_ev)


def main() -> None:
    df, f, series = load()
    early_series = w.sequences(df, f, min_mag=3.5)
    design = np.load(DATA / "elevated_design.npz")
    base = np.load(DATA / "elevated_base_catalog.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))

    x_all = ep.build_x55(df, f, early_series, design["x"])
    y_all = ep.build_y48(series)

    # Exact splits matching export_primary.py
    val_ids = base["validate_ids"]
    test_ids = base["walk_ids"]
    val_start = f.origin.iloc[val_ids].min()
    tr10_ids = get_ids(f.origin, VAL - GAP - TEN, VAL - GAP)
    tr_full_ids = get_ids(f.origin, f.origin.min(), VAL - GAP)
    # For test audit (trained on 10y strictly before START - GAP)
    tr10_for_test_ids = get_ids(f.origin, START - GAP - TEN, START - GAP)

    dataset_summary = {
        "totalOriginsInFile": int(len(f)),
        "totalOriginDateRange": [str(f.origin.min().date()), str(f.origin.max().date())],
        "train10yForVal": {
            "n": int(len(tr10_ids)),
            "range": [str(f.origin.iloc[tr10_ids].min().date()), str(f.origin.iloc[tr10_ids].max().date())],
            "posAt1m": int(y_all[tr10_ids, 0].sum()),
            "posRateAt1m": round(float(y_all[tr10_ids, 0].mean()), 4),
        },
        "trainFull15yForVal": {
            "n": int(len(tr_full_ids)),
            "range": [str(f.origin.iloc[tr_full_ids].min().date()), str(f.origin.iloc[tr_full_ids].max().date())],
            "posAt1m": int(y_all[tr_full_ids, 0].sum()),
            "posRateAt1m": round(float(y_all[tr_full_ids, 0].mean()), 4),
        },
        "validation": {
            "n": int(len(val_ids)),
            "range": [str(val_start.date()), str(f.origin.iloc[val_ids].max().date())],
            "posAt1m": int(y_all[val_ids, 0].sum()),
            "posRateAt1m": round(float(y_all[val_ids, 0].mean()), 4),
        },
        "train10yForTest": {
            "n": int(len(tr10_for_test_ids)),
            "range": [str(f.origin.iloc[tr10_for_test_ids].min().date()), str(f.origin.iloc[tr10_for_test_ids].max().date())],
            "posAt1m": int(y_all[tr10_for_test_ids, 0].sum()),
            "posRateAt1m": round(float(y_all[tr10_for_test_ids, 0].mean()), 4),
        },
        "test2y": {
            "n": int(len(test_ids)),
            "range": [str(f.origin.iloc[test_ids].min().date()), str(f.origin.iloc[test_ids].max().date())],
            "posAt1m": int(y_all[test_ids, 0].sum()),
            "posRateAt1m": round(float(y_all[test_ids, 0].mean()), 4),
        },
    }

    print("=== 0. Dataset Summary ===")
    print(json.dumps(dataset_summary, indent=2))

    # 1. Learning Curve (chronological most-recent slices of 10y train + full 15y)
    # Using most-recent slices (e.g. latest 2.5y, 5y, 7.5y, 10y, 15y) keeps distribution closest to Val!
    print("\n=== 1. Learning Curve (Mean PR-AUC across 9 rounds & at 1m / 60m) ===")
    lc_rows = []
    slices = [
        ("25% (~2.5y)", tr10_ids[int(len(tr10_ids) * 0.75):]),
        ("50% (~5.0y)", tr10_ids[int(len(tr10_ids) * 0.50):]),
        ("75% (~7.5y)", tr10_ids[int(len(tr10_ids) * 0.25):]),
        ("100% (10y)", tr10_ids),
        ("Full (~15y, 2009+)", tr_full_ids),
    ]
    for label, idx in slices:
        tr_aps, va_aps, va_briers = [], [], []
        by_round = {}
        for j in range(len(MINUTES)):
            w_raw, b_raw = ep.fit_logreg_folded(x_all[idx, j], y_all[idx, j])
            p_tr = ep.predict_folded(w_raw, b_raw, x_all[idx, j])
            p_va = ep.predict_folded(w_raw, b_raw, x_all[val_ids, j])
            tr_ap = float(average_precision_score(y_all[idx, j], p_tr))
            va_ap = float(average_precision_score(y_all[val_ids, j], p_va))
            va_br = float(brier_score_loss(y_all[val_ids, j], p_va))
            tr_aps.append(tr_ap)
            va_aps.append(va_ap)
            va_briers.append(va_br)
            if j in KEY_ROUNDS:
                by_round[f"{MINUTES[j]}m"] = {"tr_ap": round(tr_ap, 4), "va_ap": round(va_ap, 4)}
        row = {
            "slice": label,
            "nTrain": int(len(idx)),
            "pos1m": int(y_all[idx, 0].sum()),
            "meanTrainPR": round(float(np.mean(tr_aps)), 4),
            "meanValPR": round(float(np.mean(va_aps)), 4),
            "gap": round(float(np.mean(tr_aps) - np.mean(va_aps)), 4),
            "meanValBrier": round(float(np.mean(va_briers)), 4),
            "keyRounds": by_round,
        }
        lc_rows.append(row)
        print(
            f"{label:<20} (n={len(idx):4d}, pos1m={row['pos1m']:4d}) | "
            f"Mean Train PR: {row['meanTrainPR']:.4f} | Mean Val PR: {row['meanValPR']:.4f} "
            f"(gap {row['gap']:+.4f}) | 1m Val: {by_round['1m']['va_ap']:.4f} | 60m Val: {by_round['60m']['va_ap']:.4f}"
        )

    # 2. Feature Ablation Test (Core 5 vs Base 12 vs Base 27 vs Full 55 vs Permutation-pruned)
    print("\n=== 2. Feature Ablation Test (Val & Held-Out Test Mean PR-AUC across 9 rounds) ===")
    ablation_sets = {
        "Top5_Core": CORE5_IDX,
        "Base12": list(range(12)),
        "Base27_SpatialETAS": list(range(27)),
        "Full55_Production": list(range(55)),
    }

    # Compute permutation importance on Val (at 1m and 60m averaged) using fitted LogReg-55
    from sklearn.linear_model import LogisticRegression as SkLR
    perm_scores = np.zeros(55, dtype=np.float64)
    for j in (0, 3, 5, 6):
        sc = StandardScaler().fit(x_all[tr10_ids, j])
        clf = SkLR(C=1.0 / ep.LR_ALPHA, max_iter=5000, solver="lbfgs")
        clf.fit(sc.transform(x_all[tr10_ids, j]), y_all[tr10_ids, j])
        pi = permutation_importance(
            clf, sc.transform(x_all[val_ids, j]), y_all[val_ids, j],
            scoring="average_precision", n_repeats=15, random_state=42 + j
        )
        perm_scores += pi.importances_mean / 4.0

    perm_ranked = sorted(
        [(FEATURE_NAMES_55[k], round(float(perm_scores[k]), 5), k) for k in range(55)],
        key=lambda t: -t[1],
    )
    pos_perm_idx = [k for _name, score, k in perm_ranked if score > 0.0]
    top20_idx = [k for _name, _score, k in perm_ranked[:20]]
    ablation_sets[f"PermGt0 ({len(pos_perm_idx)} feats)"] = pos_perm_idx
    ablation_sets["Top20_Perm"] = top20_idx

    ablation_results = []
    for name, cols in ablation_sets.items():
        va_aps, va_brs, te_aps, te_brs = [], [], [], []
        va_1m, va_60m, te_1m, te_60m = 0.0, 0.0, 0.0, 0.0
        for j in range(len(MINUTES)):
            p_va = fit_eval_lr(x_all[tr10_ids, j][:, cols], y_all[tr10_ids, j], x_all[val_ids, j][:, cols])
            p_te = fit_eval_lr(x_all[tr10_for_test_ids, j][:, cols], y_all[tr10_for_test_ids, j], x_all[test_ids, j][:, cols])
            va_ap = float(average_precision_score(y_all[val_ids, j], p_va))
            te_ap = float(average_precision_score(y_all[test_ids, j], p_te))
            va_aps.append(va_ap)
            va_brs.append(float(brier_score_loss(y_all[val_ids, j], p_va)))
            te_aps.append(te_ap)
            te_brs.append(float(brier_score_loss(y_all[test_ids, j], p_te)))
            if j == 0:
                va_1m, te_1m = va_ap, te_ap
            if j == 5:
                va_60m, te_60m = va_ap, te_ap
        entry = {
            "subset": name,
            "nFeatures": len(cols),
            "valMeanPR": round(float(np.mean(va_aps)), 4),
            "valMeanBrier": round(float(np.mean(va_brs)), 4),
            "val1mPR": round(va_1m, 4),
            "val60mPR": round(va_60m, 4),
            "testMeanPR": round(float(np.mean(te_aps)), 4),
            "testMeanBrier": round(float(np.mean(te_brs)), 4),
            "test1mPR": round(te_1m, 4),
            "test60mPR": round(te_60m, 4),
        }
        ablation_results.append(entry)
        print(
            f"{name:<24} (k={len(cols):2d}) | "
            f"Val Mean PR: {entry['valMeanPR']:.4f} (Brier {entry['valMeanBrier']:.4f}) | "
            f"Test Mean PR: {entry['testMeanPR']:.4f} (Brier {entry['testMeanBrier']:.4f}) | "
            f"Test 1m/60m: {te_1m:.4f}/{te_60m:.4f}"
        )

    # 3. Model Capacity Test (LogReg-55 vs Shallow LGBM depth=3 vs XGB depth=3 vs Blend)
    print("\n=== 3. Model Capacity Test (Same 55 Features, Out-of-Time Val & Held-Out Test) ===")
    models_out: dict[str, dict] = {}
    val_preds: dict[str, np.ndarray] = {}
    test_preds: dict[str, np.ndarray] = {}

    for mname in ("LogReg55", "LGBM_d3_n40", "LGBM_d3_n80_reg", "XGB_d3_n60"):
        vp = np.empty((len(val_ids), len(MINUTES)), dtype=np.float64)
        tp = np.empty((len(test_ids), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            if mname == "LogReg55":
                vp[:, j] = fit_eval_lr(x_all[tr10_ids, j], y_all[tr10_ids, j], x_all[val_ids, j])
                tp[:, j] = fit_eval_lr(x_all[tr10_for_test_ids, j], y_all[tr10_for_test_ids, j], x_all[test_ids, j])
            elif mname == "LGBM_d3_n40":
                for src_ids, dst_ids, arr in ((tr10_ids, val_ids, vp), (tr10_for_test_ids, test_ids, tp)):
                    clf = LGBMClassifier(
                        max_depth=3, num_leaves=7, n_estimators=40,
                        min_child_samples=50, learning_rate=0.05,
                        random_state=42, verbosity=-1, n_jobs=1,
                    )
                    clf.fit(x_all[src_ids, j], y_all[src_ids, j])
                    arr[:, j] = clf.predict_proba(x_all[dst_ids, j])[:, 1]
            elif mname == "LGBM_d3_n80_reg":
                for src_ids, dst_ids, arr in ((tr10_ids, val_ids, vp), (tr10_for_test_ids, test_ids, tp)):
                    clf = LGBMClassifier(
                        max_depth=3, num_leaves=7, n_estimators=80,
                        min_child_samples=60, learning_rate=0.04,
                        subsample=0.8, colsample_bytree=0.8, reg_lambda=5.0,
                        random_state=42, verbosity=-1, n_jobs=1,
                    )
                    clf.fit(x_all[src_ids, j], y_all[src_ids, j])
                    arr[:, j] = clf.predict_proba(x_all[dst_ids, j])[:, 1]
            elif mname == "XGB_d3_n60":
                for src_ids, dst_ids, arr in ((tr10_ids, val_ids, vp), (tr10_for_test_ids, test_ids, tp)):
                    clf = XGBClassifier(
                        max_depth=3, n_estimators=60, learning_rate=0.05,
                        min_child_weight=20, subsample=0.8, colsample_bytree=0.8,
                        reg_lambda=5.0, eval_metric="logloss",
                        random_state=42, n_jobs=1,
                    )
                    clf.fit(x_all[src_ids, j], y_all[src_ids, j])
                    arr[:, j] = clf.predict_proba(x_all[dst_ids, j])[:, 1]
        val_preds[mname] = vp
        test_preds[mname] = tp

    # Add 50/50 blend of LogReg55 + LGBM_d3_n80_reg
    val_preds["Blend_LR_LGBM"] = 0.5 * val_preds["LogReg55"] + 0.5 * val_preds["LGBM_d3_n80_reg"]
    test_preds["Blend_LR_LGBM"] = 0.5 * test_preds["LogReg55"] + 0.5 * test_preds["LGBM_d3_n80_reg"]

    for mname in val_preds:
        vp, tp = val_preds[mname], test_preds[mname]
        va_aps = [float(average_precision_score(y_all[val_ids, j], vp[:, j])) for j in range(len(MINUTES))]
        va_rocs = [float(roc_auc_score(y_all[val_ids, j], vp[:, j])) for j in range(len(MINUTES))]
        va_brs = [float(brier_score_loss(y_all[val_ids, j], vp[:, j])) for j in range(len(MINUTES))]
        te_aps = [float(average_precision_score(y_all[test_ids, j], tp[:, j])) for j in range(len(MINUTES))]
        te_rocs = [float(roc_auc_score(y_all[test_ids, j], tp[:, j])) for j in range(len(MINUTES))]
        te_brs = [float(brier_score_loss(y_all[test_ids, j], tp[:, j])) for j in range(len(MINUTES))]
        rec = {
            "valMeanPR": round(float(np.mean(va_aps)), 4),
            "valMeanROC": round(float(np.mean(va_rocs)), 4),
            "valMeanBrier": round(float(np.mean(va_brs)), 4),
            "val1mPR": round(va_aps[0], 4),
            "val60mPR": round(va_aps[5], 4),
            "testMeanPR": round(float(np.mean(te_aps)), 4),
            "testMeanROC": round(float(np.mean(te_rocs)), 4),
            "testMeanBrier": round(float(np.mean(te_brs)), 4),
            "test1mPR": round(te_aps[0], 4),
            "test60mPR": round(te_aps[5], 4),
            "testPooledPR": round(float(average_precision_score(y_all[test_ids].ravel(), tp.ravel())), 4),
            "testPooledROC": round(float(roc_auc_score(y_all[test_ids].ravel(), tp.ravel())), 4),
        }
        models_out[mname] = rec
        print(
            f"{mname:<18} | Val Mean PR: {rec['valMeanPR']:.4f} (Brier {rec['valMeanBrier']:.4f}) | "
            f"Test Mean PR: {rec['testMeanPR']:.4f} (Pooled {rec['testPooledPR']:.4f}, Brier {rec['testMeanBrier']:.4f})"
        )

    report = {
        "datasetSummary": dataset_summary,
        "learningCurve": lc_rows,
        "featureAblation": ablation_results,
        "top15PermutationFeatures": [{"feature": n, "valPermPR": s} for n, s, _ in perm_ranked[:15]],
        "bottom10PermutationFeatures": [{"feature": n, "valPermPR": s} for n, s, _ in perm_ranked[-10:]],
        "modelCapacity": models_out,
    }
    dest = ep.p.OUTPUT_DIR / "ceiling_diagnostic_report.json"
    dest.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"\nWrote {dest}")


if __name__ == "__main__":
    main()
