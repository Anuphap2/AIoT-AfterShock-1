"""Standalone descriptive retrospective analysis of Aftershock Migration (2009-2026).

Research-only script — READ-ONLY against Production code. Does NOT modify seismic.ts,
alertEngine.ts, ML features/models, thresholds, or firmware.

Controls included:
  - Unbiased sequence selection (ALL mainshocks meeting N>=5 in Wells-Coppersmith zone, 0-48h / 0-72h).
  - Exact temporal split parity with elevated_data.py (TRAIN < 2023-12-12, VAL 2023-12-12..2024-12-12, TEST 2024-12-14..2026-12-14).
  - Time-order permutation null model (B=200 shuffles per sequence holding spatial points fixed).
  - Short-term completeness sensitivity (M>=4.0 vs M>=4.5).
  - Fixed placeholder depth exclusion (10.0, 33.0, 35.0 km).
  - Tectonic regime (crustal vs subduction), magnitude bin, and catalog-era breakdown.

Outputs (under ml-pipeline/output/):
  - aftershock_migration_report.json
  - aftershock_migration_sequences.csv
  - aftershock_migration_summary.md
  - aftershock_migration_plots.png
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from scipy.stats import spearmanr

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import elevated_data as ed

OUT_DIR = SCRIPT_DIR / "output"
FIXED_DEPTHS = {10.0, 33.0, 35.0}
WINDOW_HOURS = 72.0
PRIMARY_HOURS = 48.0
MIN_EVENTS = 5
N_PERM = 200
RNG = np.random.default_rng(42)

TIME_BINS_H = [
    ("0-1h", 0.0, 1.0),
    ("1-6h", 1.0, 6.0),
    ("6-24h", 6.0, 24.0),
    ("24-48h", 24.0, 48.0),
    ("48-72h", 48.0, 72.0),
]


def latlon_to_xy_km(lat: np.ndarray, lon: np.ndarray, ref_lat: float, ref_lon: float) -> tuple[np.ndarray, np.ndarray]:
    """Local equirectangular projection (east x, north y) in km relative to mainshock."""
    cos_lat = math.cos(math.radians(ref_lat))
    km_per_deg = math.pi * 6371.0 / 180.0
    dx = (lon - ref_lon) * km_per_deg * cos_lat
    dy = (lat - ref_lat) * km_per_deg
    return dx, dy


def assign_split(ts: pd.Timestamp) -> str:
    if ts >= ed.START and ts < ed.END:
        return "TEST"
    if ts >= ed.VAL and ts < ed.START - ed.GAP:
        return "VAL"
    if ts < ed.VAL:
        return "TRAIN"
    return "GAP"


def assign_era(year: int) -> str:
    if year <= 2012:
        return "2009-2012"
    if year <= 2018:
        return "2013-2018"
    return "2019-2026"


def mag_bin(m: float) -> str:
    if m < 6.0:
        return "M4.8-5.9"
    if m < 7.0:
        return "M6.0-6.9"
    return "M7.0+"


def safe_spearman(x: np.ndarray, y: np.ndarray) -> float:
    if len(x) < 3 or np.std(x) < 1e-12 or np.std(y) < 1e-12:
        return float("nan")
    r = spearmanr(x, y).statistic
    return float(r) if np.isfinite(r) else float("nan")


def linear_slope(x: np.ndarray, y: np.ndarray) -> float:
    if len(x) < 3 or np.std(x) < 1e-12:
        return float("nan")
    vx = np.var(x)
    if vx < 1e-12:
        return float("nan")
    return float(np.cov(x, y, ddof=0)[0, 1] / vx)


def analyze_sequence(
    origin: Any,
    ev_dt_h: np.ndarray,
    ev_dx: np.ndarray,
    ev_dy: np.ndarray,
    ev_r: np.ndarray,
    ev_depth: np.ndarray,
    ev_mag: np.ndarray,
    r_wc: float,
    min_mag: float,
    max_hours: float,
    run_perm: bool = True,
) -> tuple[dict[str, Any] | None, pd.DataFrame | None]:
    mask = (ev_dt_h > 0.0) & (ev_dt_h <= max_hours) & (ev_mag >= min_mag)
    n = int(np.sum(mask))
    if n < MIN_EVENTS:
        return None, None

    dt_h = ev_dt_h[mask]
    dx = ev_dx[mask]
    dy = ev_dy[mask]
    r = ev_r[mask]
    depth = ev_depth[mask]
    mag = ev_mag[mask]

    order = np.argsort(dt_h)
    dt_h, dx, dy, r, depth, mag = dt_h[order], dx[order], dy[order], r[order], depth[order], mag[order]
    log_t = np.log10(dt_h * 60.0 + 1.0)  # log10(minutes + 1)

    rho_radial = safe_spearman(log_t, r)
    slope_r_per_dec = linear_slope(log_t, r)
    slope_rnorm_per_dec = slope_r_per_dec / r_wc if np.isfinite(slope_r_per_dec) and r_wc > 0 else float("nan")

    # Early vs late half centroid drift (vector migration)
    half = n // 2
    cx0, cy0 = float(np.mean(dx[:half])), float(np.mean(dy[:half]))
    cx1, cy1 = float(np.mean(dx[half:])), float(np.mean(dy[half:]))
    drift_dx, drift_dy = cx1 - cx0, cy1 - cy0
    drift_km = float(math.hypot(drift_dx, drift_dy))
    drift_az_deg = float((math.degrees(math.atan2(drift_dx, drift_dy)) + 360.0) % 360.0)

    # Inter-event steps & straightness index
    steps = np.hypot(np.diff(dx), np.diff(dy))
    step_median = float(np.median(steps)) if len(steps) else float("nan")
    path_len = float(np.sum(steps))
    net_disp = float(math.hypot(dx[-1] - dx[0], dy[-1] - dy[0]))
    straightness = net_disp / path_len if path_len > 1e-6 else float("nan")

    # Depth migration (all vs strictly non-fixed placeholder depths)
    rho_depth_all = safe_spearman(log_t, depth)
    main_fixed = float(origin.depth_km) in FIXED_DEPTHS
    non_fixed_mask = np.array([float(z) not in FIXED_DEPTHS for z in depth], dtype=bool)
    n_non_fixed = int(np.sum(non_fixed_mask))
    if not main_fixed and n_non_fixed >= MIN_EVENTS:
        rho_depth_clean = safe_spearman(log_t[non_fixed_mask], depth[non_fixed_mask])
        slope_depth_clean = linear_slope(log_t[non_fixed_mask], depth[non_fixed_mask])
    else:
        rho_depth_clean = float("nan")
        slope_depth_clean = float("nan")

    # Permutation null model (shuffle time order while keeping exact spatial coordinates fixed)
    p_radial_out = float("nan")
    p_radial_two = float("nan")
    p_drift = float("nan")
    null_rho_mean = float("nan")
    null_drift_mean = float("nan")
    null_depth_clean_mean = float("nan")
    p_depth_clean_two = float("nan")
    if run_perm:
        null_rhos = np.empty(N_PERM, dtype=float)
        null_drifts = np.empty(N_PERM, dtype=float)
        null_depths = np.full(N_PERM, np.nan, dtype=float)
        idx_arr = np.arange(n)
        for b in range(N_PERM):
            perm = RNG.permutation(idx_arr)
            rp = r[perm]
            dxp = dx[perm]
            dyp = dy[perm]
            null_rhos[b] = safe_spearman(log_t, rp)
            null_drifts[b] = math.hypot(
                float(np.mean(dxp[half:]) - np.mean(dxp[:half])),
                float(np.mean(dyp[half:]) - np.mean(dyp[:half])),
            )
            if np.isfinite(rho_depth_clean):
                dp = depth[non_fixed_mask]
                tp = log_t[non_fixed_mask]
                null_depths[b] = safe_spearman(tp, RNG.permutation(dp))

        valid_r = null_rhos[np.isfinite(null_rhos)]
        if len(valid_r) and np.isfinite(rho_radial):
            null_rho_mean = float(np.mean(valid_r))
            p_radial_out = float((np.sum(valid_r >= rho_radial) + 1) / (len(valid_r) + 1))
            p_radial_two = float((np.sum(np.abs(valid_r) >= abs(rho_radial)) + 1) / (len(valid_r) + 1))
        null_drift_mean = float(np.mean(null_drifts))
        p_drift = float((np.sum(null_drifts >= drift_km) + 1) / (N_PERM + 1))

        valid_d = null_depths[np.isfinite(null_depths)]
        if len(valid_d) and np.isfinite(rho_depth_clean):
            null_depth_clean_mean = float(np.mean(valid_d))
            p_depth_clean_two = float((np.sum(np.abs(valid_d) >= abs(rho_depth_clean)) + 1) / (len(valid_d) + 1))

    ts = pd.Timestamp(origin.origin)
    rec = {
        "event_id": str(origin.event_id),
        "origin_utc": ts.isoformat(),
        "year": int(ts.year),
        "era": assign_era(int(ts.year)),
        "split": assign_split(ts),
        "regime": "subduction" if int(origin.is_subduction) == 1 else "crustal",
        "main_mag": float(origin.main_mag),
        "mag_bin": mag_bin(float(origin.main_mag)),
        "main_depth_km": float(origin.depth_km),
        "main_depth_fixed": bool(main_fixed),
        "r_wc_km": round(float(r_wc), 2),
        "n_events": n,
        "n_non_fixed_depth": n_non_fixed,
        "fixed_depth_frac": round(1.0 - n_non_fixed / n, 4),
        "r_median_km": round(float(np.median(r)), 3),
        "r_mean_km": round(float(np.mean(r)), 3),
        "r_norm_median": round(float(np.median(r) / r_wc), 4),
        "rho_radial_logt": round(rho_radial, 4) if np.isfinite(rho_radial) else None,
        "slope_r_km_per_decade": round(slope_r_per_dec, 3) if np.isfinite(slope_r_per_dec) else None,
        "slope_rnorm_per_decade": round(slope_rnorm_per_dec, 4) if np.isfinite(slope_rnorm_per_dec) else None,
        "drift_km": round(drift_km, 3),
        "drift_norm": round(drift_km / r_wc, 4),
        "drift_az_deg": round(drift_az_deg, 1),
        "straightness": round(straightness, 4) if np.isfinite(straightness) else None,
        "step_median_km": round(step_median, 3) if np.isfinite(step_median) else None,
        "rho_depth_all": round(rho_depth_all, 4) if np.isfinite(rho_depth_all) else None,
        "rho_depth_clean": round(rho_depth_clean, 4) if np.isfinite(rho_depth_clean) else None,
        "slope_depth_clean_km_per_dec": round(slope_depth_clean, 3) if np.isfinite(slope_depth_clean) else None,
        "null_rho_radial_mean": round(null_rho_mean, 4) if np.isfinite(null_rho_mean) else None,
        "p_radial_outward": round(p_radial_out, 4) if np.isfinite(p_radial_out) else None,
        "p_radial_two_sided": round(p_radial_two, 4) if np.isfinite(p_radial_two) else None,
        "null_drift_km_mean": round(null_drift_mean, 3) if np.isfinite(null_drift_mean) else None,
        "p_drift_gt_null": round(p_drift, 4) if np.isfinite(p_drift) else None,
        "null_rho_depth_clean_mean": round(null_depth_clean_mean, 4) if np.isfinite(null_depth_clean_mean) else None,
        "p_depth_clean_two_sided": round(p_depth_clean_two, 4) if np.isfinite(p_depth_clean_two) else None,
    }

    ev_df = pd.DataFrame(
        {
            "event_id": str(origin.event_id),
            "split": rec["split"],
            "regime": rec["regime"],
            "dt_h": dt_h,
            "r_km": r,
            "r_norm": r / r_wc,
            "depth_km": depth,
            "non_fixed_depth": non_fixed_mask,
            "mag": mag,
        }
    )
    return rec, ev_df


def summarize_group(df: pd.DataFrame) -> dict[str, Any]:
    if len(df) == 0:
        return {"n_sequences": 0}
    rhos = df["rho_radial_logt"].dropna().to_numpy(dtype=float)
    slopes = df["slope_r_km_per_decade"].dropna().to_numpy(dtype=float)
    drifts = df["drift_km"].dropna().to_numpy(dtype=float)
    null_drifts = df["null_drift_km_mean"].dropna().to_numpy(dtype=float)
    p_rad_out = df["p_radial_outward"].dropna().to_numpy(dtype=float)
    p_rad_two = df["p_radial_two_sided"].dropna().to_numpy(dtype=float)
    p_dr = df["p_drift_gt_null"].dropna().to_numpy(dtype=float)
    d_clean = df["rho_depth_clean"].dropna().to_numpy(dtype=float)
    p_d_clean = df["p_depth_clean_two_sided"].dropna().to_numpy(dtype=float)

    # Sequence-level bootstrap 95% CI for median rho_radial and mean (drift - null_drift)
    ci_rho = [None, None]
    if len(rhos) >= 5:
        boots = [np.median(RNG.choice(rhos, size=len(rhos), replace=True)) for _ in range(1000)]
        ci_rho = [round(float(np.percentile(boots, 2.5)), 4), round(float(np.percentile(boots, 97.5)), 4)]

    excess_drift = drifts - null_drifts if len(drifts) == len(null_drifts) else np.array([])
    ci_excess_drift = [None, None]
    if len(excess_drift) >= 5:
        boots = [np.mean(RNG.choice(excess_drift, size=len(excess_drift), replace=True)) for _ in range(1000)]
        ci_excess_drift = [round(float(np.percentile(boots, 2.5)), 3), round(float(np.percentile(boots, 97.5)), 3)]

    ci_depth = [None, None]
    if len(d_clean) >= 5:
        boots = [np.median(RNG.choice(d_clean, size=len(d_clean), replace=True)) for _ in range(1000)]
        ci_depth = [round(float(np.percentile(boots, 2.5)), 4), round(float(np.percentile(boots, 97.5)), 4)]

    return {
        "n_sequences": int(len(df)),
        "median_n_events": round(float(df["n_events"].median()), 1),
        "median_rho_radial": round(float(np.median(rhos)), 4) if len(rhos) else None,
        "mean_rho_radial": round(float(np.mean(rhos)), 4) if len(rhos) else None,
        "ci95_median_rho_radial": ci_rho,
        "frac_rho_radial_pos": round(float(np.mean(rhos > 0)), 4) if len(rhos) else None,
        "median_slope_r_km_per_dec": round(float(np.median(slopes)), 3) if len(slopes) else None,
        "frac_sig_outward_p05": round(float(np.mean(p_rad_out < 0.05)), 4) if len(p_rad_out) else None,
        "frac_sig_two_sided_p05": round(float(np.mean(p_rad_two < 0.05)), 4) if len(p_rad_two) else None,
        "mean_drift_km": round(float(np.mean(drifts)), 3) if len(drifts) else None,
        "mean_null_drift_km": round(float(np.mean(null_drifts)), 3) if len(null_drifts) else None,
        "mean_excess_drift_km": round(float(np.mean(excess_drift)), 3) if len(excess_drift) else None,
        "ci95_mean_excess_drift_km": ci_excess_drift,
        "frac_sig_drift_p05": round(float(np.mean(p_dr < 0.05)), 4) if len(p_dr) else None,
        "n_depth_clean_seqs": int(len(d_clean)),
        "median_rho_depth_clean": round(float(np.median(d_clean)), 4) if len(d_clean) else None,
        "ci95_median_rho_depth_clean": ci_depth,
        "frac_sig_depth_clean_p05": round(float(np.mean(p_d_clean < 0.05)), 4) if len(p_d_clean) else None,
    }


def make_plots(
    seq_df: pd.DataFrame,
    ev_all: pd.DataFrame,
    seq_m45: pd.DataFrame,
    out_path: Path,
) -> None:
    fig, axes = plt.subplots(2, 2, figsize=(13.5, 9.2), dpi=160)
    fig.subplots_adjust(hspace=0.36, wspace=0.26)

    # Panel 1: Normalized distance r/R_wc across time bins (median + IQR) for M>=4.0 vs M>=4.5
    ax = axes[0, 0]
    labels, med40, q25_40, q75_40, ns40 = [], [], [], [], []
    med45, ns45 = [], []
    for lbl, t0, t1 in TIME_BINS_H:
        sub40 = ev_all[(ev_all["dt_h"] > t0) & (ev_all["dt_h"] <= t1)]["r_norm"].to_numpy()
        sub45 = ev_all[(ev_all["dt_h"] > t0) & (ev_all["dt_h"] <= t1) & (ev_all["mag"] >= 4.5)]["r_norm"].to_numpy()
        labels.append(f"{lbl}\n(n={len(sub40)})")
        med40.append(float(np.median(sub40)) if len(sub40) else np.nan)
        q25_40.append(float(np.percentile(sub40, 25)) if len(sub40) else np.nan)
        q75_40.append(float(np.percentile(sub40, 75)) if len(sub40) else np.nan)
        ns40.append(len(sub40))
        med45.append(float(np.median(sub45)) if len(sub45) else np.nan)
        ns45.append(len(sub45))
    x = np.arange(len(labels))
    ax.fill_between(x, q25_40, q75_40, alpha=0.20, color="#2563eb", label="M≥4.0 IQR (25–75%)")
    ax.plot(x, med40, "o-", color="#1d4ed8", linewidth=2, label="M≥4.0 median")
    ax.plot(x, med45, "s--", color="#d97706", linewidth=1.8, label="M≥4.5 median (completeness check)")
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=8)
    ax.set_ylabel("Normalized distance r / R_wc", fontsize=9)
    ax.set_xlabel("Time after Mainshock (hours)", fontsize=9)
    ax.set_title(f"Radial Distance Profile vs Time (0–72h, {len(seq_df)} seqs, N≥5)", fontsize=10, fontweight="bold")
    ax.legend(fontsize=8)
    ax.grid(alpha=0.25)

    # Panel 2: Spearman rho_radial distribution (M>=4.0 vs M>=4.5)
    ax = axes[0, 1]
    bins = np.linspace(-1.0, 1.0, 25)
    r40 = seq_df["rho_radial_logt"].dropna().to_numpy()
    r45 = seq_m45["rho_radial_logt"].dropna().to_numpy()
    ax.hist(r40, bins=bins, alpha=0.60, color="#1d4ed8", density=True, label=f"M≥4.0 (n={len(r40)} seqs, med={np.median(r40):+.3f})")
    ax.hist(r45, bins=bins, alpha=0.45, color="#d97706", density=True, label=f"M≥4.5 (n={len(r45)} seqs, med={np.median(r45):+.3f})")
    ax.axvline(0.0, color="black", linestyle="--", linewidth=1.0, label="Null center (0)")
    ax.set_xlabel("Spearman ρ(log₁₀(minutes+1), distance km)", fontsize=9)
    ax.set_ylabel("Density", fontsize=9)
    ax.set_title("Within-Sequence Radial Migration Correlation\n(+ = outward, − = inward)", fontsize=10, fontweight="bold")
    ax.legend(fontsize=8)
    ax.grid(alpha=0.25)

    # Panel 3: Observed vs Permutation Null Centroid Drift (early 50% vs late 50%)
    ax = axes[1, 0]
    obs_d = seq_df["drift_km"].to_numpy()
    null_d = seq_df["null_drift_km_mean"].to_numpy()
    lim = float(np.percentile(np.concatenate([obs_d, null_d]), 98))
    ax.scatter(null_d, obs_d, s=16, alpha=0.45, color="#0f766e", edgecolors="none")
    ax.plot([0, lim], [0, lim], "k--", linewidth=1.0, label="Observed = Null (no drift)")
    ax.set_xlim(0, lim)
    ax.set_ylim(0, lim)
    ax.set_xlabel("Null expected centroid drift (km, B=200 shuffles)", fontsize=9)
    ax.set_ylabel("Observed centroid drift (km)", fontsize=9)
    excess = float(np.mean(obs_d - null_d))
    ax.set_title(f"Early-Half vs Late-Half Centroid Drift\nMean excess over null = {excess:+.2f} km", fontsize=10, fontweight="bold")
    ax.legend(fontsize=8)
    ax.grid(alpha=0.25)

    # Panel 4: Temporal Split & Regime Comparison (median rho_radial with 95% bootstrap CI)
    ax = axes[1, 1]
    groups = [
        ("TRAIN\n2009–23", seq_df[seq_df["split"] == "TRAIN"]),
        ("VAL\n2023–24", seq_df[seq_df["split"] == "VAL"]),
        ("TEST\n2024–26", seq_df[seq_df["split"] == "TEST"]),
        ("Crustal", seq_df[seq_df["regime"] == "crustal"]),
        ("Subduction", seq_df[seq_df["regime"] == "subduction"]),
        ("M≥4.5\nAll", seq_m45),
    ]
    g_names, g_meds, g_lo, g_hi = [], [], [], []
    for nm, gdf in groups:
        vals = gdf["rho_radial_logt"].dropna().to_numpy(dtype=float)
        if len(vals) < 5:
            continue
        med = float(np.median(vals))
        boots = [np.median(RNG.choice(vals, size=len(vals), replace=True)) for _ in range(1000)]
        g_names.append(f"{nm}\n(n={len(vals)})")
        g_meds.append(med)
        g_lo.append(med - float(np.percentile(boots, 2.5)))
        g_hi.append(float(np.percentile(boots, 97.5)) - med)
    gx = np.arange(len(g_names))
    ax.errorbar(gx, g_meds, yerr=[g_lo, g_hi], fmt="o", capsize=4, color="#1d4ed8", ecolor="#64748b", markersize=6)
    ax.axhline(0.0, color="black", linestyle="--", linewidth=1.0)
    ax.set_xticks(gx)
    ax.set_xticklabels(g_names, fontsize=8)
    ax.set_ylabel("Median Spearman ρ_radial (95% CI)", fontsize=9)
    ax.set_title("Reproducibility Across Splits, Regimes & Completeness", fontsize=10, fontweight="bold")
    ax.grid(alpha=0.25)

    fig.suptitle(
        "ASEAN Aftershock Migration — Descriptive Retrospective Analysis (2009–2026, USGS Catalog)\n"
        "Research Only · Does NOT prove fault-rupture propagation · No Production ML changes",
        fontsize=11.5,
        fontweight="bold",
        y=0.985,
    )
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    df_cat = ed.catalog()
    origins = pd.read_csv(ed.CACHE)
    origins["origin"] = pd.to_datetime(origins["origin"], utc=True)

    # Catalog quality summary
    dt_cat = pd.to_datetime(df_cat["time_ms"], unit="ms", utc=True)
    cat_quality = {
        "totalEvents": int(len(df_cat)),
        "source": str(df_cat["source"].unique().tolist()),
        "dateStartUtc": str(dt_cat.min()),
        "dateEndUtc": str(dt_cat.max()),
        "m40Count": int((df_cat["mag"] >= 4.0).sum()),
        "m45Count": int((df_cat["mag"] >= 4.5).sum()),
        "fixedDepth10Pct": round(float((df_cat["depth"] == 10.0).mean() * 100), 2),
        "fixedDepth33Pct": round(float((df_cat["depth"] == 33.0).mean() * 100), 2),
        "fixedDepth35Pct": round(float((df_cat["depth"] == 35.0).mean() * 100), 2),
        "hasPerEventLocationErrorColumns": bool(
            any(c in df_cat.columns for c in ("horizontalError", "depthError"))
        ),
        "fixedDepth35PctByEra": {
            era: round(float((df_cat[mask]["depth"] == 35.0).mean() * 100), 2)
            for era, mask in [
                ("2007-2012", dt_cat.dt.year <= 2012),
                ("2013-2018", (dt_cat.dt.year >= 2013) & (dt_cat.dt.year <= 2018)),
                ("2019-2026", dt_cat.dt.year >= 2019),
            ]
        },
        "fixedDepth10PctByEra": {
            era: round(float((df_cat[mask]["depth"] == 10.0).mean() * 100), 2)
            for era, mask in [
                ("2007-2012", dt_cat.dt.year <= 2012),
                ("2013-2018", (dt_cat.dt.year >= 2013) & (dt_cat.dt.year <= 2018)),
                ("2019-2026", dt_cat.dt.year >= 2019),
            ]
        },
    }

    tree = cKDTree(ed.p.latlon_to_unit_xyz(df_cat["lat"].to_numpy(), df_cat["lon"].to_numpy()))
    orig_xyz = ed.p.latlon_to_unit_xyz(origins["lat"].to_numpy(), origins["lon"].to_numpy())
    cat_time = df_cat["time_ms"].to_numpy()
    cat_lat = df_cat["lat"].to_numpy()
    cat_lon = df_cat["lon"].to_numpy()
    cat_depth = df_cat["depth"].to_numpy()
    cat_mag = df_cat["mag"].to_numpy()

    seq_rows_48_m40: list[dict[str, Any]] = []
    seq_rows_72_m40: list[dict[str, Any]] = []
    seq_rows_48_m45: list[dict[str, Any]] = []
    ev_frames_72: list[pd.DataFrame] = []

    print(f"Scanning {len(origins)} mainshock origins across {len(df_cat)} USGS events...")
    for i, origin in enumerate(origins.itertuples()):
        r_wc = float(ed.p.wells_coppersmith_aftershock_radius(float(origin.main_mag)))
        chord = ed.p.km_to_chord(r_wc)
        ids = np.asarray(tree.query_ball_point(orig_xyz[i], chord), dtype=int)
        if len(ids) < MIN_EVENTS:
            continue
        dt_h = (cat_time[ids] - float(origin.time_ms)) / 3_600_000.0
        pre_mask = (dt_h > 0.0) & (dt_h <= WINDOW_HOURS) & (cat_mag[ids] >= 4.0)
        if int(np.sum(pre_mask)) < MIN_EVENTS:
            continue
        sub_ids = ids[pre_mask]
        dt_sub = dt_h[pre_mask]
        dx, dy = latlon_to_xy_km(cat_lat[sub_ids], cat_lon[sub_ids], float(origin.lat), float(origin.lon))
        r = np.hypot(dx, dy)
        dep = cat_depth[sub_ids]
        mg = cat_mag[sub_ids]

        rec48, _ = analyze_sequence(origin, dt_sub, dx, dy, r, dep, mg, r_wc, 4.0, PRIMARY_HOURS, run_perm=True)
        if rec48:
            seq_rows_48_m40.append(rec48)
        rec72, ev72 = analyze_sequence(origin, dt_sub, dx, dy, r, dep, mg, r_wc, 4.0, WINDOW_HOURS, run_perm=True)
        if rec72 and ev72 is not None:
            seq_rows_72_m40.append(rec72)
            ev_frames_72.append(ev72)
        rec45, _ = analyze_sequence(origin, dt_sub, dx, dy, r, dep, mg, r_wc, 4.5, PRIMARY_HOURS, run_perm=True)
        if rec45:
            seq_rows_48_m45.append(rec45)

    df48 = pd.DataFrame(seq_rows_48_m40)
    df72 = pd.DataFrame(seq_rows_72_m40)
    df45 = pd.DataFrame(seq_rows_48_m45)
    ev_all = pd.concat(ev_frames_72, ignore_index=True)

    df48.to_csv(OUT_DIR / "aftershock_migration_sequences.csv", index=False)

    # Time-bin profile (0-72h)
    time_bin_stats = {}
    for lbl, t0, t1 in TIME_BINS_H:
        sub40 = ev_all[(ev_all["dt_h"] > t0) & (ev_all["dt_h"] <= t1)]
        sub45 = sub40[sub40["mag"] >= 4.5]
        time_bin_stats[lbl] = {
            "m40_n_events": int(len(sub40)),
            "m40_median_r_km": round(float(sub40["r_km"].median()), 2) if len(sub40) else None,
            "m40_mean_r_km": round(float(sub40["r_km"].mean()), 2) if len(sub40) else None,
            "m40_median_r_norm": round(float(sub40["r_norm"].median()), 4) if len(sub40) else None,
            "m45_n_events": int(len(sub45)),
            "m45_median_r_km": round(float(sub45["r_km"].median()), 2) if len(sub45) else None,
            "m45_median_r_norm": round(float(sub45["r_norm"].median()), 4) if len(sub45) else None,
        }

    # Subgroups on primary 48h M>=4.0 dataset
    by_split = {s: summarize_group(df48[df48["split"] == s]) for s in ("TRAIN", "VAL", "TEST")}
    by_regime = {r: summarize_group(df48[df48["regime"] == r]) for r in ("crustal", "subduction")}
    by_mag = {b: summarize_group(df48[df48["mag_bin"] == b]) for b in ("M4.8-5.9", "M6.0-6.9", "M7.0+")}
    by_era = {e: summarize_group(df48[df48["era"] == e]) for e in ("2009-2012", "2013-2018", "2019-2026")}

    primary_all = summarize_group(df48)
    primary_n10 = summarize_group(df48[df48["n_events"] >= 10])
    sens_72h = summarize_group(df72)
    sens_m45 = summarize_group(df45)
    sens_m45_n10 = summarize_group(df45[df45["n_events"] >= 10])

    # Evidence-based classification (no overclaiming!)
    rad_ci = primary_all["ci95_median_rho_radial"]
    m45_ci = sens_m45["ci95_median_rho_radial"]
    drift_ci = primary_all["ci95_mean_excess_drift_km"]
    if rad_ci[0] is not None and rad_ci[0] > 0 and m45_ci[0] is not None and m45_ci[0] > 0:
        radial_finding = "DETECTED_BEYOND_COMPLETENESS_CHECK"
    elif rad_ci[0] is not None and rad_ci[0] > 0:
        radial_finding = "DETECTED_AT_M40_ONLY_POSSIBLY_COMPLETENESS_SENSITIVE"
    else:
        radial_finding = "NO_CONSISTENT_RADIAL_MIGRATION"

    report = {
        "task": "Aftershock Migration — Descriptive Retrospective Analysis",
        "status": "RESEARCH_ONLY_NO_PRODUCTION_CHANGES",
        "catalogQuality": cat_quality,
        "methodology": {
            "primaryWindowHours": PRIMARY_HOURS,
            "extendedWindowHours": WINDOW_HOURS,
            "minEventsPerSequence": MIN_EVENTS,
            "spatialZone": "Wells-Coppersmith (1994) aftershock zone radius R_wc = max(15, 1.5 * 10^(-2.44 + 0.59 * M)) km",
            "permutationNullRuns": N_PERM,
            "fixedDepthsExcluded": sorted(FIXED_DEPTHS),
            "temporalSplits": {
                "TRAIN": "< 2023-12-12",
                "VAL": "2023-12-12 .. 2024-12-12",
                "TEST": "2024-12-14 .. 2026-12-14",
            },
        },
        "summary": {
            "primary_48h_m40": primary_all,
            "primary_48h_m40_n10plus": primary_n10,
            "sensitivity_72h_m40": sens_72h,
            "sensitivity_48h_m45": sens_m45,
            "sensitivity_48h_m45_n10plus": sens_m45_n10,
        },
        "timeBinProfile_72h": time_bin_stats,
        "bySplit_48h_m40": by_split,
        "byRegime_48h_m40": by_regime,
        "byMagBin_48h_m40": by_mag,
        "byEra_48h_m40": by_era,
        "radialFindingCode": radial_finding,
        "limitations": [
            "No per-event horizontalError or depthError columns exist in the local USGS CSV; apparent migration can include location-uncertainty scatter.",
            "USGS fixed placeholder depth 35.0 km dropped sharply starting 2013 (15-38% in 2007-2012 vs 3-6% in 2013-2018); 10.0 km default remains ~11-29%.",
            "Outward radial drift in M>=4.0 catalogs can be partly caused by short-term aftershock incompleteness (STAI) immediately after the mainshock coda.",
            "Wells-Coppersmith circular disk selection can include overlapping neighboring seismicity in subduction clusters.",
            "Descriptive migration does NOT prove fault-rupture propagation or predictiveness for ML forecasting.",
        ],
    }

    (OUT_DIR / "aftershock_migration_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    make_plots(df48, ev_all, df45, OUT_DIR / "aftershock_migration_plots.png")

    # Markdown summary
    md = [
        "# Aftershock Migration — Descriptive Retrospective Analysis (2009–2026)",
        "",
        "- **Status:** `RESEARCH_ONLY_NO_PRODUCTION_CHANGES` (no ML, alert, or Production edits)",
        f"- **Catalog:** USGS (`{cat_quality['totalEvents']:,}` events, `{cat_quality['dateStartUtc'][:10]}` to `{cat_quality['dateEndUtc'][:10]}`)",
        f"- **Primary finding code:** **`{radial_finding}`**",
        f"- **Null model:** `B={N_PERM}` time-order permutations per sequence (expected false positive rate at `p<0.05` = `5.0%`)",
        "",
        "## Primary & Sensitivity Summary",
        "",
        "| Dataset | Sequences | Med N | Med `ρ_radial` [95% CI] | Sig Outward (`p<0.05`) | Excess Drift (km) [95% CI] | Sig Drift (`p<0.05`) | Clean Depth Seq | Med `ρ_depth` [95% CI] |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for label, s in [
        ("Primary `48h, M≥4.0`", primary_all),
        ("High-count `48h, M≥4.0, N≥10`", primary_n10),
        ("Window `72h, M≥4.0`", sens_72h),
        ("Completeness `48h, M≥4.5`", sens_m45),
        ("Completeness `48h, M≥4.5, N≥10`", sens_m45_n10),
    ]:
        md.append(
            f"| {label} | {s['n_sequences']} | {s['median_n_events']} | `{s['median_rho_radial']:+.4f}` {s['ci95_median_rho_radial']} | {s['frac_sig_outward_p05']*100:.1f}% | `{s['mean_excess_drift_km']:+.2f}` {s['ci95_mean_excess_drift_km']} | {s['frac_sig_drift_p05']*100:.1f}% | {s['n_depth_clean_seqs']} | `{s['median_rho_depth_clean']:+.4f}` {s['ci95_median_rho_depth_clean']} |"
        )
    md += [
        "",
        "## Data Quality Flags",
        "",
        f"- Fixed `depth = 35.0 km`: `2007–2012 = {cat_quality['fixedDepth35PctByEra']['2007-2012']}%`, `2013–2018 = {cat_quality['fixedDepth35PctByEra']['2013-2018']}%`, `2019–2026 = {cat_quality['fixedDepth35PctByEra']['2019-2026']}%`",
        f"- Fixed `depth = 10.0 km`: `2007–2012 = {cat_quality['fixedDepth10PctByEra']['2007-2012']}%`, `2013–2018 = {cat_quality['fixedDepth10PctByEra']['2013-2018']}%`, `2019–2026 = {cat_quality['fixedDepth10PctByEra']['2019-2026']}%`",
        f"- Per-event `horizontalError` / `depthError` columns present: **`{cat_quality['hasPerEventLocationErrorColumns']}`**",
    ]
    (OUT_DIR / "aftershock_migration_summary.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print(f"\nDONE! Radial finding: {radial_finding}")
    print(f"  Primary 48h M>=4.0: n={primary_all['n_sequences']} seqs | med rho_radial={primary_all['median_rho_radial']:+.4f} {primary_all['ci95_median_rho_radial']} | sig_out={primary_all['frac_sig_outward_p05']*100:.1f}% | excess_drift={primary_all['mean_excess_drift_km']:+.2f}km {primary_all['ci95_mean_excess_drift_km']} | sig_drift={primary_all['frac_sig_drift_p05']*100:.1f}%")
    print(f"  Sens    48h M>=4.5: n={sens_m45['n_sequences']} seqs | med rho_radial={sens_m45['median_rho_radial']:+.4f} {sens_m45['ci95_median_rho_radial']} | sig_out={sens_m45['frac_sig_outward_p05']*100:.1f}% | excess_drift={sens_m45['mean_excess_drift_km']:+.2f}km {sens_m45['ci95_mean_excess_drift_km']} | sig_drift={sens_m45['frac_sig_drift_p05']*100:.1f}%")
    print(f"  Clean depth (M>=4.0): n={primary_all['n_depth_clean_seqs']} | med rho_depth={primary_all['median_rho_depth_clean']:+.4f} {primary_all['ci95_median_rho_depth_clean']} | sig_2s={primary_all['frac_sig_depth_clean_p05']*100:.1f}%")


if __name__ == "__main__":
    main()
