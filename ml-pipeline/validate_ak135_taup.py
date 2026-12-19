"""Standalone validation of bundled 1D AK135 lookup table against ObsPy TauP (ak135).

Research-only script — DOES NOT modify Production API, ML model, thresholds,
alert logic, firmware, or ml-pipeline/pyproject.toml.

Environment (isolated Python 3.12+ venv; obspy is NOT added to Production CI):
    uv venv --python 3.12 .venv-taup
    uv pip install --python .venv-taup/Scripts/python.exe obspy==1.5.2 numpy==2.5.5 pandas==3.1.2 matplotlib==3.11.2
    .venv-taup/Scripts/python.exe validate_ak135_taup.py

Outputs (under ml-pipeline/output/):
    - ak135_taup_validation_report.json
    - ak135_taup_errors.csv
    - ak135_taup_heatmap_p.png
    - ak135_taup_heatmap_s.png
    - ak135_taup_summary.md

Important limitation:
    Comparing against TauP validates consistency with the 1D reference Earth model (ak135).
    It does NOT prove agreement with measured station travel times in Thailand or ASEAN.
"""
from __future__ import annotations

import json
import math
import platform
import sys
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.colors as mcolors
import numpy as np
import obspy
from obspy.taup import TauPyModel
import pandas as pd

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_travel_time import AK135_LAYERS, EARTH_RADIUS_KM

TABLE_PATH = SCRIPT_DIR / "output" / "travel_time_ak135.json"
OUT_DIR = SCRIPT_DIR / "output"

P_PHASES = ["p", "P", "Pn", "Pg"]
S_PHASES = ["s", "S", "Sn", "Sg"]

# Predefined validation tolerances (in seconds) for combined in-domain (0-6,000 km, 0-700 km)
TOLERANCES = {
    "validated": {
        "mae_sec_max": 0.5,
        "p95_abs_err_sec_max": 1.5,
        "max_abs_err_sec_max": 3.0,
        "max_pos_s_err_sec_max": 2.0,
    },
    "research_required": {
        "mae_sec_max": 2.0,
        "p95_abs_err_sec_max": 5.0,
        "max_abs_err_sec_max": 10.0,
        "max_pos_s_err_sec_max": 5.0,
    },
}

# Match backend-api/src/services/alertEngine.ts & seismic.ts constants
DEFAULT_SITE_IMPACT_LATENCY_SEC = 5.0
FALLBACK_DOWNSTREAM_LATENCY_SEC = 20.0
DEFAULT_SAFETY_MARGIN_SEC = 5.0


def bracket_index(grid: list[float], value: float) -> tuple[int, int, float]:
    """Exact replica of bracketIndex() in backend-api/src/services/seismic.ts."""
    clamped = max(grid[0], min(grid[-1], value))
    lo = 0
    hi = len(grid) - 1
    while hi - lo > 1:
        mid = (lo + hi) >> 1
        if grid[mid] <= clamped:
            lo = mid
        else:
            hi = mid
    span = grid[hi] - grid[lo]
    frac = (clamped - grid[lo]) / span if span > 0 else 0.0
    return lo, hi, frac


def lookup_ak135_ts_replica(
    table: dict[str, Any], epicentral_dist_km: float, depth_km: float
) -> tuple[float, float]:
    """Exact replica of lookupAk135TravelTime() in backend-api/src/services/seismic.ts."""
    dist_grid = table["distGridKm"]
    depth_grid = table["depthGridKm"]
    max_dist = dist_grid[-1]
    d = max(0.0, float(epicentral_dist_km))
    z = max(0.0, float(depth_km))

    zr0, zr1, zf = bracket_index(depth_grid, z)

    def sample_at(mat: list[list[float]], dist_km: float) -> float:
        dc0, dc1, df = bracket_index(dist_grid, dist_km)
        top = mat[zr0][dc0] * (1.0 - df) + mat[zr0][dc1] * df
        bot = mat[zr1][dc0] * (1.0 - df) + mat[zr1][dc1] * df
        return top * (1.0 - zf) + bot * zf

    p_sec = sample_at(table["pSeconds"], d)
    s_sec = sample_at(table["sSeconds"], d)

    if d > max_dist:
        prev_dist = dist_grid[-2]
        extra_km = d - max_dist
        p_slope = (p_sec - sample_at(table["pSeconds"], prev_dist)) / (max_dist - prev_dist)
        s_slope = (s_sec - sample_at(table["sSeconds"], prev_dist)) / (max_dist - prev_dist)
        p_sec += extra_km * p_slope
        s_sec += extra_km * s_slope

    return max(0.0, p_sec), max(p_sec, s_sec)


def audit_velocity_knots(taup_model: TauPyModel) -> list[dict[str, Any]]:
    """Compare AK135_LAYERS in build_travel_time.py against TauP's bundled ak135 model."""
    vm = taup_model.model.s_mod.v_mod
    rows: list[dict[str, Any]] = []
    for i, (d, vp, vs) in enumerate(AK135_LAYERS):
        is_lower = i > 0 and AK135_LAYERS[i - 1][0] == d
        is_upper = i < len(AK135_LAYERS) - 1 and AK135_LAYERS[i + 1][0] == d
        found = None
        for lyr in vm.layers:
            if is_lower and abs(lyr["top_depth"] - d) < 1e-4:
                found = (float(lyr["top_p_velocity"]), float(lyr["top_s_velocity"]), "discontinuity_below")
                break
            if is_upper and abs(lyr["bot_depth"] - d) < 1e-4:
                found = (float(lyr["bot_p_velocity"]), float(lyr["bot_s_velocity"]), "discontinuity_above")
                break
            if not is_lower and not is_upper:
                if abs(lyr["top_depth"] - d) < 1e-4:
                    found = (float(lyr["top_p_velocity"]), float(lyr["top_s_velocity"]), "knot_top")
                    break
                if lyr["top_depth"] <= d <= lyr["bot_depth"]:
                    span = max(1e-9, float(lyr["bot_depth"] - lyr["top_depth"]))
                    t = (d - float(lyr["top_depth"])) / span
                    tvp = float(lyr["top_p_velocity"] + t * (lyr["bot_p_velocity"] - lyr["top_p_velocity"]))
                    tvs = float(lyr["top_s_velocity"] + t * (lyr["bot_s_velocity"] - lyr["top_s_velocity"]))
                    found = (tvp, tvs, "layer_interp")
                    break
        if found is None:
            continue
        tvp, tvs, match_type = found
        rows.append(
            {
                "depth_km": float(d),
                "match_type": match_type,
                "local_vp": round(vp, 4),
                "taup_vp": round(tvp, 4),
                "dvp_km_s": round(vp - tvp, 4),
                "local_vs": round(vs, 4),
                "taup_vs": round(tvs, 4),
                "dvs_km_s": round(vs - tvs, 4),
            }
        )
    return rows


def first_arrival(
    taup_model: TauPyModel, depth_km: float, dist_deg: float, phases: list[str]
) -> tuple[float | None, str | None]:
    arrivals = taup_model.get_travel_times(
        source_depth_in_km=depth_km,
        distance_in_degree=dist_deg,
        phase_list=phases,
    )
    if not arrivals:
        return None, None
    arrivals_sorted = sorted(arrivals, key=lambda a: a.time)
    return float(arrivals_sorted[0].time), str(arrivals_sorted[0].name)


def build_off_grid_axes(dist_grid: list[float], depth_grid: list[float]) -> tuple[list[float], list[float]]:
    """Construct off-grid test points strictly distinct from on-grid knots, targeting critical zones."""
    dist_set = {float(x) for x in dist_grid}
    depth_set = {float(x) for x in depth_grid}

    # Distance midpoints between every consecutive pair + extra points in Moho/crossover & triplication zones
    off_d: set[float] = set()
    for a, b in zip(dist_grid[:-1], dist_grid[1:]):
        off_d.add(round(0.5 * (a + b), 2))
    for extra in [
        10.0, 30.0, 50.0, 70.0, 90.0, 110.0, 130.0, 160.0, 185.0, 210.0, 235.0,
        1450.0, 1550.0, 1650.0, 1750.0, 1850.0, 1950.0, 2050.0, 2150.0, 2250.0,
        2350.0, 2450.0, 2550.0, 2700.0,
    ]:
        if extra not in dist_set:
            off_d.add(extra)

    # Depth midpoints between every consecutive pair + discontinuity probes near 20, 35, 410, 660 km
    off_z: set[float] = set()
    for a, b in zip(depth_grid[:-1], depth_grid[1:]):
        off_z.add(round(0.5 * (a + b), 2))
    for extra in [19.0, 21.0, 34.0, 36.0, 390.0, 410.0, 420.0, 640.0, 660.0, 670.0]:
        if extra not in depth_set:
            off_z.add(extra)

    return sorted(off_d), sorted(off_z)


def compute_metrics(errors: np.ndarray) -> dict[str, Any]:
    """errors = table_sec - taup_sec."""
    if len(errors) == 0:
        return {"count": 0}
    abs_e = np.abs(errors)
    return {
        "count": int(len(errors)),
        "mae_sec": round(float(np.mean(abs_e)), 4),
        "rmse_sec": round(float(np.sqrt(np.mean(errors ** 2))), 4),
        "median_abs_err_sec": round(float(np.median(abs_e)), 4),
        "p95_abs_err_sec": round(float(np.percentile(abs_e, 95)), 4),
        "max_abs_err_sec": round(float(np.max(abs_e)), 4),
        "bias_mean_sec": round(float(np.mean(errors)), 4),
        "min_signed_err_sec": round(float(np.min(errors)), 4),
        "max_signed_err_sec": round(float(np.max(errors)), 4),
        "pos_gt_1s": int(np.sum(errors > 1.0)),
        "pos_gt_2s": int(np.sum(errors > 2.0)),
        "pos_gt_5s": int(np.sum(errors > 5.0)),
        "neg_lt_minus_1s": int(np.sum(errors < -1.0)),
        "neg_lt_minus_2s": int(np.sum(errors < -2.0)),
        "neg_lt_minus_5s": int(np.sum(errors < -5.0)),
    }


def dist_band(d: float) -> str:
    if d <= 100:
        return "0-100 km"
    if d <= 300:
        return "100-300 km"
    if d <= 1000:
        return "300-1000 km"
    if d <= 2600:
        return "1000-2600 km"
    if d <= 6000:
        return "2600-6000 km"
    return ">6000 km (extrap)"


def depth_band(z: float) -> str:
    if z <= 35:
        return "0-35 km (crust)"
    if z <= 200:
        return "35-200 km (upper mantle)"
    if z <= 410:
        return "200-410 km (above 410)"
    if z <= 660:
        return "410-660 km (transition zone)"
    if z <= 700:
        return "660-700 km (below 660)"
    return ">700 km (clamped)"


def blind_zone_flag(p_sec: float, s_sec: float, latency_sec: float) -> bool:
    """Exact replica of blindZone in backend-api/src/services/seismic.ts:581."""
    return s_sec <= latency_sec + p_sec * 0.25


def classify_verdict(p_in: dict[str, Any], s_in: dict[str, Any], missing_count: int) -> tuple[str, list[str]]:
    reasons: list[str] = []
    if missing_count > 0:
        return "NOT VALIDATED", [f"{missing_count} in-domain grid points missing TauP reference arrival"]

    def check(tol_key: str) -> list[str]:
        t = TOLERANCES[tol_key]
        fails = []
        for label, m in (("P", p_in), ("S", s_in)):
            if m["mae_sec"] > t["mae_sec_max"]:
                fails.append(f"{label} MAE {m['mae_sec']:.3f}s > {t['mae_sec_max']}s")
            if m["p95_abs_err_sec"] > t["p95_abs_err_sec_max"]:
                fails.append(f"{label} P95 |err| {m['p95_abs_err_sec']:.3f}s > {t['p95_abs_err_sec_max']}s")
            if m["max_abs_err_sec"] > t["max_abs_err_sec_max"]:
                fails.append(f"{label} Max |err| {m['max_abs_err_sec']:.3f}s > {t['max_abs_err_sec_max']}s")
        if s_in["max_signed_err_sec"] > t["max_pos_s_err_sec_max"]:
            fails.append(
                f"S max positive (optimistic/late) error {s_in['max_signed_err_sec']:+.3f}s > +{t['max_pos_s_err_sec_max']}s"
            )
        return fails

    v_fails = check("validated")
    if not v_fails:
        return "VALIDATED", ["All P and S in-domain metrics meet predefined VALIDATED tolerances."]
    rr_fails = check("research_required")
    if not rr_fails:
        return "RESEARCH REQUIRED", v_fails
    return "NOT VALIDATED", rr_fails


def plot_phase_heatmap(
    df_in: pd.DataFrame,
    phase: str,
    out_path: Path,
    dist_grid: list[float],
    depth_grid: list[float],
) -> None:
    """Create 3-panel diagnostic figure: signed error heatmap, abs error heatmap, error vs distance + hist."""
    err_col = f"{phase}_err_sec"
    sub = df_in[df_in["eval_set"] == "on_grid"].copy()
    piv_signed = sub.pivot(index="depth_km", columns="dist_km", values=err_col).reindex(
        index=depth_grid, columns=dist_grid
    )
    piv_abs = piv_signed.abs()

    fig = plt.figure(figsize=(14, 9.5), dpi=160)
    gs = fig.add_gridspec(2, 2, height_ratios=[1.25, 1.0], hspace=0.38, wspace=0.25)

    # Panel 1: Signed error heatmap (on-grid)
    ax1 = fig.add_subplot(gs[0, 0])
    vmax = max(1.0, float(np.nanpercentile(np.abs(piv_signed.values), 99)))
    norm = mcolors.TwoSlopeNorm(vmin=-vmax, vcenter=0.0, vmax=vmax)
    im1 = ax1.imshow(
        piv_signed.values,
        aspect="auto",
        origin="upper",
        cmap="RdBu_r",
        norm=norm,
        extent=[0, len(dist_grid) - 1, len(depth_grid) - 1, 0],
    )
    xt = np.linspace(0, len(dist_grid) - 1, 10, dtype=int)
    ax1.set_xticks(xt)
    ax1.set_xticklabels([f"{int(dist_grid[i])}" for i in xt], fontsize=8)
    yt = list(range(0, len(depth_grid), 2))
    ax1.set_yticks(yt)
    ax1.set_yticklabels([f"{int(depth_grid[i])}" for i in yt], fontsize=8)
    ax1.set_xlabel("Epicentral Distance (km)", fontsize=9)
    ax1.set_ylabel("Focal Depth (km)", fontsize=9)
    ax1.set_title(f"{phase.upper()}-wave Signed Error (Table − TauP, On-Grid)\nRed (+) = Table predicts LATER (unsafe for PRE_ARRIVAL)", fontsize=10, fontweight="bold")
    cbar1 = fig.colorbar(im1, ax=ax1, shrink=0.9)
    cbar1.set_label("Error (s)", fontsize=8)

    # Panel 2: Absolute error heatmap (off-grid interpolation + on-grid max view)
    ax2 = fig.add_subplot(gs[0, 1])
    amax = max(1.0, float(np.nanpercentile(piv_abs.values, 99)))
    im2 = ax2.imshow(
        piv_abs.values,
        aspect="auto",
        origin="upper",
        cmap="viridis",
        vmin=0.0,
        vmax=amax,
        extent=[0, len(dist_grid) - 1, len(depth_grid) - 1, 0],
    )
    ax2.set_xticks(xt)
    ax2.set_xticklabels([f"{int(dist_grid[i])}" for i in xt], fontsize=8)
    ax2.set_yticks(yt)
    ax2.set_yticklabels([f"{int(depth_grid[i])}" for i in yt], fontsize=8)
    ax2.set_xlabel("Epicentral Distance (km)", fontsize=9)
    ax2.set_ylabel("Focal Depth (km)", fontsize=9)
    ax2.set_title(f"{phase.upper()}-wave |Error| (|Table − TauP|, On-Grid)\nMax |err| = {float(np.nanmax(piv_abs.values)):.2f} s", fontsize=10, fontweight="bold")
    cbar2 = fig.colorbar(im2, ax=ax2, shrink=0.9)
    cbar2.set_label("|Error| (s)", fontsize=8)

    # Panel 3: Signed error vs distance for representative depths (on-grid + off-grid overlay)
    ax3 = fig.add_subplot(gs[1, 0])
    rep_depths = [10, 35, 100, 300, 500, 700]
    for z in rep_depths:
        dz = sub[sub["depth_km"] == z].sort_values("dist_km")
        ax3.plot(dz["dist_km"], dz[err_col], linewidth=1.3, label=f"z={z} km")
    off_sub = df_in[df_in["eval_set"] == "off_grid_interp"]
    ax3.scatter(off_sub["dist_km"], off_sub[err_col], s=3, alpha=0.18, color="#444444", label="off-grid interp", zorder=0)
    ax3.axhline(0.0, color="black", linewidth=0.8, linestyle="--")
    ax3.set_xlabel("Epicentral Distance (km)", fontsize=9)
    ax3.set_ylabel("Table − TauP (s)", fontsize=9)
    ax3.set_title(f"{phase.upper()}-wave Error Profile vs Distance", fontsize=10, fontweight="bold")
    ax3.legend(fontsize=7.5, ncol=2, loc="best")
    ax3.grid(alpha=0.25)

    # Panel 4: Error distribution histogram (on-grid vs off-grid)
    ax4 = fig.add_subplot(gs[1, 1])
    on_err = df_in[df_in["eval_set"] == "on_grid"][err_col].dropna().to_numpy()
    off_err = df_in[df_in["eval_set"] == "off_grid_interp"][err_col].dropna().to_numpy()
    lo = float(min(np.min(on_err), np.min(off_err)))
    hi = float(max(np.max(on_err), np.max(off_err)))
    bins = np.linspace(lo, hi, 45)
    ax4.hist(on_err, bins=bins, alpha=0.65, label=f"On-grid (n={len(on_err)})", density=True)
    ax4.hist(off_err, bins=bins, alpha=0.45, label=f"Off-grid interp (n={len(off_err)})", density=True)
    ax4.axvline(0.0, color="black", linewidth=0.8, linestyle="--")
    ax4.set_xlabel("Table − TauP (s)", fontsize=9)
    ax4.set_ylabel("Density", fontsize=9)
    ax4.set_title(
        f"{phase.upper()}-wave Error Distribution\n"
        f"Combined MAE={np.mean(np.abs(df_in[err_col].dropna())):.3f}s, "
        f"P95={np.percentile(np.abs(df_in[err_col].dropna()), 95):.3f}s",
        fontsize=10,
        fontweight="bold",
    )
    ax4.legend(fontsize=8)
    ax4.grid(alpha=0.25)

    fig.suptitle(
        f"AK135 Lookup Table vs ObsPy TauP (ak135, v{obspy.__version__}) — {phase.upper()}-wave Validation\n"
        "Reference model consistency check ONLY (not measured Thailand/ASEAN station arrivals)",
        fontsize=11.5,
        fontweight="bold",
        y=0.985,
    )
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    table = json.loads(TABLE_PATH.read_text(encoding="utf-8"))
    dist_grid: list[float] = [float(x) for x in table["distGridKm"]]
    depth_grid: list[float] = [float(x) for x in table["depthGridKm"]]

    taup_model = TauPyModel(model="ak135")
    radius_km = float(taup_model.model.s_mod.v_mod.radius_of_planet)
    km_per_deg = math.pi * radius_km / 180.0

    # 1. Velocity model knot audit
    knot_audit = audit_velocity_knots(taup_model)
    knot_diffs_gt_1e3 = [r for r in knot_audit if abs(r["dvp_km_s"]) > 1e-3 or abs(r["dvs_km_s"]) > 1e-3]

    # 2. Build evaluation grids
    off_dists, off_depths = build_off_grid_axes(dist_grid, depth_grid)
    eval_points: list[tuple[str, float, float]] = []
    for z in depth_grid:
        for d in dist_grid:
            eval_points.append(("on_grid", z, d))
    for z in off_depths:
        for d in off_dists:
            eval_points.append(("off_grid_interp", z, d))
    # Extrapolation beyond 6,000 km
    for z in (10.0, 50.0, 200.0, 500.0):
        for d in (6200.0, 6500.0, 7000.0, 7500.0, 8000.0):
            eval_points.append(("extrap_dist_gt_6000", z, d))
    # Depth clamping beyond 700 km
    for z in (710.0, 725.0, 750.0):
        for d in (100.0, 500.0, 1500.0, 3000.0, 6000.0):
            eval_points.append(("clamp_depth_gt_700", z, d))

    print(f"Evaluating {len(eval_points)} points against ObsPy TauP ak135 (v{obspy.__version__})...")
    records: list[dict[str, Any]] = []
    missing_in_domain = 0

    for idx, (eval_set, z, d_km) in enumerate(eval_points, start=1):
        deg = d_km / km_per_deg
        tbl_p, tbl_s = lookup_ak135_ts_replica(table, d_km, z)
        taup_p, p_phase = first_arrival(taup_model, z, deg, P_PHASES)
        taup_s, s_phase = first_arrival(taup_model, z, deg, S_PHASES)

        if eval_set in ("on_grid", "off_grid_interp") and (taup_p is None or taup_s is None):
            missing_in_domain += 1

        p_err = round(tbl_p - taup_p, 4) if taup_p is not None else None
        s_err = round(tbl_s - taup_s, 4) if taup_s is not None else None

        bz_tbl_20 = blind_zone_flag(tbl_p, tbl_s, FALLBACK_DOWNSTREAM_LATENCY_SEC)
        bz_taup_20 = blind_zone_flag(taup_p, taup_s, FALLBACK_DOWNSTREAM_LATENCY_SEC) if (taup_p is not None and taup_s is not None) else None
        bz_tbl_5 = blind_zone_flag(tbl_p, tbl_s, DEFAULT_SITE_IMPACT_LATENCY_SEC)
        bz_taup_5 = blind_zone_flag(taup_p, taup_s, DEFAULT_SITE_IMPACT_LATENCY_SEC) if (taup_p is not None and taup_s is not None) else None

        records.append(
            {
                "eval_set": eval_set,
                "depth_km": z,
                "dist_km": d_km,
                "dist_deg": round(deg, 4),
                "dist_band": dist_band(d_km),
                "depth_band": depth_band(z),
                "table_p_sec": round(tbl_p, 4),
                "taup_p_sec": round(taup_p, 4) if taup_p is not None else None,
                "p_phase": p_phase,
                "p_err_sec": p_err,
                "table_s_sec": round(tbl_s, 4),
                "taup_s_sec": round(taup_s, 4) if taup_s is not None else None,
                "s_phase": s_phase,
                "s_err_sec": s_err,
                "blind_zone_20s_table": bz_tbl_20,
                "blind_zone_20s_taup": bz_taup_20,
                "blind_zone_20s_flip": (bz_tbl_20 != bz_taup_20) if bz_taup_20 is not None else None,
                "blind_zone_5s_table": bz_tbl_5,
                "blind_zone_5s_taup": bz_taup_5,
                "blind_zone_5s_flip": (bz_tbl_5 != bz_taup_5) if bz_taup_5 is not None else None,
            }
        )
        if idx % 500 == 0:
            print(f"  ...{idx}/{len(eval_points)}")

    df = pd.DataFrame(records)
    csv_path = OUT_DIR / "ak135_taup_errors.csv"
    df.to_csv(csv_path, index=False)

    # 3. Verify no ttall phase arrives earlier than P_PHASES on a check grid
    ttall_faster: list[dict[str, Any]] = []
    for z in (0.0, 10.0, 20.0, 35.0, 100.0, 300.0, 410.0, 660.0, 700.0):
        for d_km in (0.0, 20.0, 100.0, 200.0, 500.0, 1500.0, 2500.0, 4000.0, 6000.0):
            deg = d_km / km_per_deg
            all_arr = sorted(
                taup_model.get_travel_times(source_depth_in_km=z, distance_in_degree=deg, phase_list=["ttall"]),
                key=lambda a: a.time,
            )
            p_t, p_nm = first_arrival(taup_model, z, deg, P_PHASES)
            if all_arr and p_t is not None and all_arr[0].time < p_t - 1e-3:
                ttall_faster.append(
                    {"depth_km": z, "dist_km": d_km, "ttall_phase": all_arr[0].name, "ttall_sec": round(all_arr[0].time, 4), "p_phase": p_nm, "p_sec": round(p_t, 4)}
                )

    df_in = df[df["eval_set"].isin(["on_grid", "off_grid_interp"])].copy()

    def stats_for(sub_df: pd.DataFrame) -> dict[str, Any]:
        return {
            "P": compute_metrics(sub_df["p_err_sec"].dropna().to_numpy(dtype=float)),
            "S": compute_metrics(sub_df["s_err_sec"].dropna().to_numpy(dtype=float)),
        }

    by_set = {
        "on_grid": stats_for(df[df["eval_set"] == "on_grid"]),
        "off_grid_interp": stats_for(df[df["eval_set"] == "off_grid_interp"]),
        "combined_in_domain": stats_for(df_in),
        "extrap_dist_gt_6000": stats_for(df[df["eval_set"] == "extrap_dist_gt_6000"]),
        "clamp_depth_gt_700": stats_for(df[df["eval_set"] == "clamp_depth_gt_700"]),
    }

    by_phase_p = {
        str(ph): compute_metrics(grp["p_err_sec"].dropna().to_numpy(dtype=float))
        for ph, grp in df_in.groupby("p_phase", dropna=True)
    }
    by_phase_s = {
        str(ph): compute_metrics(grp["s_err_sec"].dropna().to_numpy(dtype=float))
        for ph, grp in df_in.groupby("s_phase", dropna=True)
    }

    dist_order = ["0-100 km", "100-300 km", "300-1000 km", "1000-2600 km", "2600-6000 km"]
    by_dist_band = {
        b: stats_for(df_in[df_in["dist_band"] == b])
        for b in dist_order
        if (df_in["dist_band"] == b).any()
    }

    depth_order = [
        "0-35 km (crust)",
        "35-200 km (upper mantle)",
        "200-410 km (above 410)",
        "410-660 km (transition zone)",
        "660-700 km (below 660)",
    ]
    by_depth_band = {
        b: stats_for(df_in[df_in["depth_band"] == b])
        for b in depth_order
        if (df_in["depth_band"] == b).any()
    }

    # 4. Worst discrepancies & safety impact
    top_p_abs = (
        df_in.assign(abs_err=df_in["p_err_sec"].abs())
        .sort_values("abs_err", ascending=False)
        .head(15)[["eval_set", "depth_km", "dist_km", "p_phase", "table_p_sec", "taup_p_sec", "p_err_sec"]]
        .to_dict(orient="records")
    )
    top_s_abs = (
        df_in.assign(abs_err=df_in["s_err_sec"].abs())
        .sort_values("abs_err", ascending=False)
        .head(15)[["eval_set", "depth_km", "dist_km", "s_phase", "table_s_sec", "taup_s_sec", "s_err_sec"]]
        .to_dict(orient="records")
    )
    top_s_late = (
        df_in.sort_values("s_err_sec", ascending=False)
        .head(15)[["eval_set", "depth_km", "dist_km", "s_phase", "table_s_sec", "taup_s_sec", "s_err_sec"]]
        .to_dict(orient="records")
    )

    # Check exact blindZone flips & PRE_ARRIVAL boundary risk
    # Gate rule: PRE_ARRIVAL iff !blindZone && (sWaveSec - elapsed) > (20 + 5) = 25s
    # If elapsed = taup_s - 25.0s, TauP says POST_ARRIVAL (0s margin), while Table says PRE_ARRIVAL whenever s_err_sec > 0.
    bz20_flips = df_in[df_in["blind_zone_20s_flip"] == True]
    bz5_flips = df_in[df_in["blind_zone_5s_flip"] == True]
    # Unsafe optimistic flip subset: table says NOT blindZone, TauP says blindZone
    bz20_false_clear = df_in[(df_in["blind_zone_20s_table"] == False) & (df_in["blind_zone_20s_taup"] == True)]
    bz5_false_clear = df_in[(df_in["blind_zone_5s_table"] == False) & (df_in["blind_zone_5s_taup"] == True)]

    verdict, verdict_reasons = classify_verdict(
        by_set["combined_in_domain"]["P"],
        by_set["combined_in_domain"]["S"],
        missing_in_domain,
    )

    report = {
        "task": "AK135 vs TauP Travel-Time Validation",
        "status": "RESEARCH_ONLY_NO_PRODUCTION_CHANGES",
        "reference": {
            "library": "obspy.taup.TauPyModel",
            "obspyVersion": obspy.__version__,
            "pythonVersion": platform.python_version(),
            "numpyVersion": np.__version__,
            "pandasVersion": pd.__version__,
            "matplotlibVersion": matplotlib.__version__,
            "earthModel": "ak135",
            "earthRadiusKm": radius_km,
            "localModelRadiusKm": EARTH_RADIUS_KM,
            "kmPerDegree": round(km_per_deg, 6),
            "pPhaseList": P_PHASES,
            "sPhaseList": S_PHASES,
            "ttallFasterThanPListCount": len(ttall_faster),
            "ttallFasterExamples": ttall_faster[:10],
            "errorSignConvention": "error_sec = ak135_table_sec - taup_sec (POSITIVE = table predicts wave LATER than TauP = unsafe/optimistic for PRE_ARRIVAL gate)",
        },
        "targetTable": {
            "path": str(TABLE_PATH.relative_to(SCRIPT_DIR.parent)),
            "modelLabel": table["model"],
            "distRangeKm": [dist_grid[0], dist_grid[-1]],
            "distCount": len(dist_grid),
            "depthRangeKm": [depth_grid[0], depth_grid[-1]],
            "depthCount": len(depth_grid),
            "interpolation": "bilinear on (depthGridKm, distGridKm) with depth clamped to [0, 700] km and linear extrapolation beyond 6,000 km using last slope segment (5,800-6,000 km)",
        },
        "evaluationCounts": {
            "on_grid": int((df["eval_set"] == "on_grid").sum()),
            "off_grid_interp": int((df["eval_set"] == "off_grid_interp").sum()),
            "combined_in_domain": int(len(df_in)),
            "extrap_dist_gt_6000": int((df["eval_set"] == "extrap_dist_gt_6000").sum()),
            "clamp_depth_gt_700": int((df["eval_set"] == "clamp_depth_gt_700").sum()),
            "missingInDomainTauP": missing_in_domain,
        },
        "velocityKnotAudit": {
            "totalKnotsChecked": len(knot_audit),
            "knotsWithDiffGt1e3KmS": len(knot_diffs_gt_1e3),
            "significantDiffs": knot_diffs_gt_1e3,
        },
        "tolerances": TOLERANCES,
        "verdict": verdict,
        "verdictReasons": verdict_reasons,
        "metricsBySet": by_set,
        "metricsByPhase": {"P": by_phase_p, "S": by_phase_s},
        "metricsByDistanceBand": by_dist_band,
        "metricsByDepthBand": by_depth_band,
        "safetyImpact": {
            "blindZoneLatency20s": {
                "totalFlips": int(len(bz20_flips)),
                "tableNotBlindButTaupBlind": int(len(bz20_false_clear)),
                "examples": bz20_flips[["eval_set", "depth_km", "dist_km", "table_p_sec", "taup_p_sec", "table_s_sec", "taup_s_sec", "s_err_sec", "blind_zone_20s_table", "blind_zone_20s_taup"]].head(10).to_dict(orient="records"),
            },
            "blindZoneLatency5s": {
                "totalFlips": int(len(bz5_flips)),
                "tableNotBlindButTaupBlind": int(len(bz5_false_clear)),
                "examples": bz5_flips[["eval_set", "depth_km", "dist_km", "table_p_sec", "taup_p_sec", "table_s_sec", "taup_s_sec", "s_err_sec", "blind_zone_5s_table", "blind_zone_5s_taup"]].head(10).to_dict(orient="records"),
            },
            "sWaveLateRiskInDomain": {
                "sErrGt0Count": int((df_in["s_err_sec"] > 0).sum()),
                "sErrGt1sCount": int((df_in["s_err_sec"] > 1.0).sum()),
                "sErrGt2sCount": int((df_in["s_err_sec"] > 2.0).sum()),
                "sErrGt5sCount": int((df_in["s_err_sec"] > 5.0).sum()),
                "maxLateSerrSec": round(float(df_in["s_err_sec"].max()), 4),
            },
            "note": "If an alert is evaluated at the exact TauP POST_ARRIVAL boundary (remaining_S_taup = downstreamLatency + 5s), any point with s_err_sec > 0 causes the current table to overestimate remaining S-wave time by s_err_sec and classify PRE_ARRIVAL optimistically.",
        },
        "topDiscrepancies": {
            "pMaxAbs": top_p_abs,
            "sMaxAbs": top_s_abs,
            "sMostLateUnsafe": top_s_late,
        },
        "limitations": [
            "TauP validation measures consistency with the 1D AK135 reference Earth model, NOT measured station arrivals in Thailand or ASEAN.",
            "3D crustal thickness, slab geometry, Moho variations, and basin sediments (e.g., Bangkok soft clay) are absent from 1D AK135.",
            "Linear extrapolation beyond 6,000 km and depth clamping above 700 km are approximate and outside the lookup table domain.",
            "Live catalog polling latency (~minutes) remains far larger than these 1D travel-time residuals.",
        ],
    }

    report_path = OUT_DIR / "ak135_taup_validation_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    # 5. Generate heatmaps
    plot_phase_heatmap(df_in, "p", OUT_DIR / "ak135_taup_heatmap_p.png", dist_grid, depth_grid)
    plot_phase_heatmap(df_in, "s", OUT_DIR / "ak135_taup_heatmap_s.png", dist_grid, depth_grid)

    # 6. Write concise markdown summary
    p_all = by_set["combined_in_domain"]["P"]
    s_all = by_set["combined_in_domain"]["S"]
    md_lines = [
        "# AK135 vs TauP Travel-Time Validation Summary",
        "",
        f"- **Verdict:** **`{verdict}`**",
        f"- **Reference:** `obspy.taup.TauPyModel(model='ak135')` (`obspy=={obspy.__version__}`, Python `{platform.python_version()}`, radius `{radius_km} km`)",
        f"- **Target table:** `ml-pipeline/output/travel_time_ak135.json` (`0–6,000 km`, depth `0–700 km`, bilinear interpolation)",
        f"- **Error convention:** `error = table_sec − taup_sec` (**positive `+`** = table predicts wave **later** than TauP = unsafe direction for `PRE_ARRIVAL`)",
        "- **Scope note:** Model-to-model validation only; does **not** prove measured travel times in Thailand/ASEAN.",
        "",
        "## In-Domain Summary (`0–6,000 km`, `0–700 km`)",
        "",
        "| Set | Phase | N | MAE (s) | RMSE (s) | Median \\|err\\| (s) | P95 \\|err\\| (s) | Max \\|err\\| (s) | Bias Mean (s) | Max Late `+` (s) |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for sname in ("on_grid", "off_grid_interp", "combined_in_domain", "extrap_dist_gt_6000", "clamp_depth_gt_700"):
        for ph in ("P", "S"):
            m = by_set[sname][ph]
            md_lines.append(
                f"| `{sname}` | `{ph}` | {m['count']} | {m['mae_sec']:.3f} | {m['rmse_sec']:.3f} | {m['median_abs_err_sec']:.3f} | {m['p95_abs_err_sec']:.3f} | {m['max_abs_err_sec']:.3f} | {m['bias_mean_sec']:+.3f} | {m['max_signed_err_sec']:+.3f} |"
            )
    md_lines += [
        "",
        "## Verdict Reasons",
        "",
        *[f"- {r}" for r in verdict_reasons],
        "",
        "## Velocity Knot Audit (`build_travel_time.py` vs TauP `ak135`)",
        "",
        f"- Knots checked: `{len(knot_audit)}` | Knots with `|Δv| > 0.001 km/s`: **`{len(knot_diffs_gt_1e3)}`**",
        "",
        "## Safety Impact (`PRE_ARRIVAL / POST_ARRIVAL / Blind Zone`)",
        "",
        f"- `blindZone` flips (`latency=20s`): **`{len(bz20_flips)}`** (table says NOT blind while TauP says blind: **`{len(bz20_false_clear)}`**)",
        f"- `blindZone` flips (`latency=5s`): **`{len(bz5_flips)}`** (table says NOT blind while TauP says blind: **`{len(bz5_false_clear)}`**)",
        f"- In-domain S-wave late (`table > taup`): `>1s`: `{report['safetyImpact']['sWaveLateRiskInDomain']['sErrGt1sCount']}`, `>2s`: `{report['safetyImpact']['sWaveLateRiskInDomain']['sErrGt2sCount']}`, `>5s`: `{report['safetyImpact']['sWaveLateRiskInDomain']['sErrGt5sCount']}`, max late: **`{report['safetyImpact']['sWaveLateRiskInDomain']['maxLateSerrSec']:+.3f} s`**",
        "",
        "## Artifacts",
        "",
        "- `ml-pipeline/validate_ak135_taup.py`",
        "- `ml-pipeline/output/ak135_taup_validation_report.json`",
        "- `ml-pipeline/output/ak135_taup_errors.csv`",
        "- `ml-pipeline/output/ak135_taup_heatmap_p.png`",
        "- `ml-pipeline/output/ak135_taup_heatmap_s.png`",
    ]
    (OUT_DIR / "ak135_taup_summary.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    print(f"\nDONE! Verdict: {verdict}")
    print(f"  Combined P: MAE={p_all['mae_sec']:.3f}s RMSE={p_all['rmse_sec']:.3f}s P95={p_all['p95_abs_err_sec']:.3f}s Max={p_all['max_abs_err_sec']:.3f}s MaxLate={p_all['max_signed_err_sec']:+.3f}s")
    print(f"  Combined S: MAE={s_all['mae_sec']:.3f}s RMSE={s_all['rmse_sec']:.3f}s P95={s_all['p95_abs_err_sec']:.3f}s Max={s_all['max_abs_err_sec']:.3f}s MaxLate={s_all['max_signed_err_sec']:+.3f}s")
    print(f"  Velocity knots |dv|>0.001 km/s: {len(knot_diffs_gt_1e3)}")
    print(f"  blindZone flips: latency20={len(bz20_flips)} (false-clear={len(bz20_false_clear)}), latency5={len(bz5_flips)} (false-clear={len(bz5_false_clear)})")
    print(f"  Reports written to {OUT_DIR}")


if __name__ == "__main__":
    main()
