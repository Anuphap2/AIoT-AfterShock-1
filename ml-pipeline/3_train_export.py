"""
Step 3: Feature Engineering (cKDTree), Regional Parameter Estimation,
Strict Time-Based Back-testing (Statistical RJ89 vs Bayesian RJ89 vs ML),
and m2cgen JavaScript export for Cloudflare Workers (< 150 KB, < 1 ms CPU).
"""

from __future__ import annotations

import json
import math
import shutil
from pathlib import Path
from typing import Any

import m2cgen as m2c
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.spatial import cKDTree
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    brier_score_loss,
    f1_score,
    log_loss,
    mean_absolute_error,
    precision_score,
    recall_score,
    roc_auc_score,
    root_mean_squared_error,
)
from xgboost import XGBClassifier

ROOT_DIR = Path(__file__).parent
DATA_DIR = ROOT_DIR / "data"
OUTPUT_DIR = ROOT_DIR / "output"
PLOTS_DIR = OUTPUT_DIR / "plots"
BACKEND_MODEL_DIR = ROOT_DIR.parent / "backend-api" / "src" / "model"

RAW_CSV = DATA_DIR / "asean_quakes_raw.csv"
FAULTS_GEOJSON = OUTPUT_DIR / "faults.geojson"
VS30_JSON = OUTPUT_DIR / "vs30_grid.json"

EARTH_RADIUS_KM = 6371.0
DAY_MS = 86_400_000.0

# Default generic priors from Reasenberg & Jones (1989) & Page et al. (2016)
DEFAULT_RJ_CRUSTAL = {"a": -1.67, "b": 0.91, "p": 1.08, "c": 0.05, "sigma_a": 0.45}
DEFAULT_RJ_SUBDUCTION = {"a": -2.15, "b": 1.00, "p": 0.81, "c": 0.018, "sigma_a": 0.45}

WINDOWS = (1, 6, 12, 24)
BASE_FEATURES = [
    "main_mag",
    "depth_km",
    "dist_to_fault_km",
    "vs30",
    "is_subduction",
    "bangkok_basin_flag",
    "early_as_count",
    "early_max_as_mag",
    "rj_prior_prob_24h",
    "bayesian_prob_24h",
]


HISTORY = ["previous_m45_count", "previous_m45_max"]
FEATURE_COLUMNS = BASE_FEATURES + HISTORY


def local_history(catalog: pd.DataFrame, events: pd.DataFrame) -> pd.DataFrame:
    """M>=4.5 in a 100 km disk, [origin - 2 calendar years, origin)."""
    previous = catalog.loc[catalog.mag >= 4.5]
    tree = cKDTree(latlon_to_unit_xyz(previous.lat, previous.lon))
    coords = latlon_to_unit_xyz(events.lat, events.lon)
    nearby = tree.query_ball_point(coords, km_to_chord(100.0))
    times = previous.time_ms.to_numpy()
    mags = previous.mag.to_numpy()
    starts = events.origin - pd.DateOffset(years=2)
    start_ms = (starts - pd.Timestamp("1970-01-01", tz="UTC")) // pd.Timedelta("1ms")
    output = []
    for indices, lo, hi in zip(nearby, start_ms, events.time_ms, strict=True):
        t = times[indices]
        values = mags[indices][(lo <= t) & (t < hi)]
        output.append((len(values), values.max(initial=0.0)))
    return pd.DataFrame(output, columns=HISTORY, index=events.index)


def latlon_to_unit_xyz(lat_deg: np.ndarray, lon_deg: np.ndarray) -> np.ndarray:
    lat = np.radians(lat_deg)
    lon = np.radians(lon_deg)
    cos_lat = np.cos(lat)
    return np.column_stack((cos_lat * np.cos(lon), cos_lat * np.sin(lon), np.sin(lat)))


def km_to_chord(km: float) -> float:
    return 2.0 * math.sin(min(math.pi / 2.0, km / (2.0 * EARTH_RADIUS_KM)))


def chord_to_km(chord: np.ndarray) -> np.ndarray:
    return 2.0 * EARTH_RADIUS_KM * np.arcsin(np.clip(chord / 2.0, 0.0, 1.0))


def wells_coppersmith_aftershock_radius(mag: float) -> float:
    rld = 10.0 ** (-2.44 + 0.59 * mag)
    return max(15.0, 1.5 * rld)


def rj_expected_count(
    mag_main: float,
    mag_min: float,
    t1_days: float,
    t2_days: float,
    a: float,
    b: float,
    p: float,
    c: float,
) -> float:
    if t2_days <= t1_days:
        return 0.0
    k = 10.0 ** (a + b * (mag_main - mag_min))
    if abs(p - 1.0) < 1e-6:
        integral = math.log((t2_days + c) / (t1_days + c))
    else:
        integral = ((t2_days + c) ** (1.0 - p) - (t1_days + c) ** (1.0 - p)) / (1.0 - p)
    return max(0.0, k * integral)


def poisson_at_least_one(expected_n: float) -> float:
    return float(1.0 - math.exp(-max(0.0, expected_n)))


def bayesian_posterior_a(
    mag_main: float,
    mag_cat: float,
    obs_window_days: float,
    n_obs: int,
    prior: dict[str, float],
) -> float:
    """Grid-based Bayesian update for productivity parameter a in [-3.5, 0.0]."""
    grid = np.linspace(-3.5, 0.0, 71)
    mu_a = prior["a"]
    sigma_a = prior.get("sigma_a", 0.45)
    b = prior["b"]
    p = prior["p"]
    c = prior["c"]

    if abs(p - 1.0) < 1e-6:
        time_int = math.log((obs_window_days + c) / c)
    else:
        time_int = ((obs_window_days + c) ** (1.0 - p) - c ** (1.0 - p)) / (1.0 - p)

    lam = (10.0 ** (grid + b * (mag_main - mag_cat))) * max(1e-9, time_int)
    log_like = n_obs * np.log(np.maximum(lam, 1e-12)) - lam
    log_prior = -0.5 * ((grid - mu_a) / sigma_a) ** 2
    log_post = log_like + log_prior
    log_post -= np.max(log_post)
    weights = np.exp(log_post)
    weights /= np.sum(weights)
    return float(np.sum(grid * weights))


def lookup_vs30(vs30_grid: dict[str, Any], lat: float, lon: float) -> tuple[float, int]:
    lat_min = vs30_grid["latMin"]
    lon_min = vs30_grid["lonMin"]
    step = vs30_grid["step"]
    rows = vs30_grid["rows"]
    cols = vs30_grid["cols"]
    r = int(min(rows - 1, max(0, math.floor((lat - lat_min) / step))))
    c = int(min(cols - 1, max(0, math.floor((lon - lon_min) / step))))
    val = float(vs30_grid["values"][r * cols + c])
    bkk = vs30_grid["bangkokBasinBox"]
    in_bkk = int(
        bkk["latMin"] <= lat <= bkk["latMax"] and bkk["lonMin"] <= lon <= bkk["lonMax"]
    )
    return val, in_bkk


def load_fault_vertex_tree(faults_path: Path) -> cKDTree:
    fc = json.loads(faults_path.read_text(encoding="utf-8"))
    pts: list[tuple[float, float]] = []

    def collect(coords: Any) -> None:
        if not coords:
            return
        if isinstance(coords[0], (int, float)):
            pts.append((float(coords[1]), float(coords[0])))
        else:
            for item in coords:
                collect(item)

    for feat in fc.get("features", []):
        geom = feat.get("geometry") or {}
        collect(geom.get("coordinates", []))

    if not pts:
        pts = [(19.75, 99.72)]
    arr = np.array(pts)
    return cKDTree(latlon_to_unit_xyz(arr[:, 0], arr[:, 1]))


def estimate_mc_maxc(mags: np.ndarray) -> float:
    """Maximum Curvature (MAXC) + 0.2 safety correction for catalog completeness."""
    bins = np.arange(1.0, 7.0, 0.1)
    hist, edges = np.histogram(mags, bins=bins)
    peak_idx = int(np.argmax(hist))
    return round(float(edges[peak_idx] + 0.2), 2)


def is_subduction_event(lat: float, lon: float, depth: float) -> int:
    """Classify subduction vs active shallow crustal regime across ASEAN."""
    if depth > 50.0:
        return 1
    # Sumatra-Java-Banda trench & Philippine trench shallow interface zone
    if lat < 6.0 and (lon < 107.0 or lon > 118.0):
        return 1
    if lon > 123.0 and lat > 4.0:
        return 1
    return 0


def build_sequence_dataset(
    df: pd.DataFrame,
    fault_tree: cKDTree,
    vs30_grid: dict[str, Any],
    mainshock_min_mag: float = 4.8,
    target_aftershock_mag: float = 4.0,
    obs_hours: float = 6.0,
    forecast_hours: float = 24.0,
) -> tuple[pd.DataFrame, np.ndarray]:
    """
    Build leakage-free sequence dataset using cKDTree spatial queries.
    For each candidate mainshock M >= mainshock_min_mag:
      - Observation window: (0, obs_hours] -> early aftershock features
      - Forecast target window: (obs_hours, obs_hours + forecast_hours] -> y_bin & y_count
    Also collects relative aftershock times (days) for empirical Omori-Utsu fitting.
    """
    work = df.sort_values("time_ms").reset_index(drop=True)
    xyz = latlon_to_unit_xyz(work["lat"].to_numpy(), work["lon"].to_numpy())
    tree = cKDTree(xyz)
    times = work["time_ms"].to_numpy()
    mags = work["mag"].to_numpy()
    lats = work["lat"].to_numpy()
    lons = work["lon"].to_numpy()
    depths = work["depth"].to_numpy()

    fault_chords, _ = fault_tree.query(xyz, k=1)
    fault_dists_km = chord_to_km(fault_chords)

    obs_ms = obs_hours * 3_600_000.0
    fc_end_ms = (obs_hours + forecast_hours) * 3_600_000.0
    pre_window_ms = 7.0 * DAY_MS

    rows: list[dict[str, Any]] = []
    omori_dt_days: list[float] = []

    main_indices = np.flatnonzero(mags >= mainshock_min_mag)
    for idx in main_indices:
        m_main = float(mags[idx])
        t_main = int(times[idx])
        r_km = wells_coppersmith_aftershock_radius(m_main)
        neighbors = tree.query_ball_point(xyz[idx], r=km_to_chord(r_km))

        # Skip events that are themselves aftershocks of a strictly larger recent mainshock
        is_prior_larger = False
        for j in neighbors:
            if j == idx:
                continue
            dt = t_main - int(times[j])
            if 0 < dt <= pre_window_ms and float(mags[j]) >= m_main:
                is_prior_larger = True
                break
        if is_prior_larger:
            continue

        early_count = 0
        early_max_mag = 0.0
        target_count = 0

        for j in neighbors:
            if j == idx:
                continue
            dt = int(times[j]) - t_main
            if dt <= 0:
                continue
            mj = float(mags[j])
            if dt <= 7.0 * DAY_MS and mj >= target_aftershock_mag:
                omori_dt_days.append(dt / DAY_MS)
            if dt <= obs_ms and mj >= 3.5:
                early_count += 1
                if mj > early_max_mag:
                    early_max_mag = mj
            elif obs_ms < dt <= fc_end_ms and mj >= target_aftershock_mag:
                target_count += 1

        sub_flag = is_subduction_event(float(lats[idx]), float(lons[idx]), float(depths[idx]))
        prior = DEFAULT_RJ_SUBDUCTION if sub_flag else DEFAULT_RJ_CRUSTAL

        t1_d = obs_hours / 24.0
        t2_d = (obs_hours + forecast_hours) / 24.0
        rj_n = rj_expected_count(
            m_main, target_aftershock_mag, t1_d, t2_d, prior["a"], prior["b"], prior["p"], prior["c"]
        )
        rj_p = poisson_at_least_one(rj_n)

        post_a = bayesian_posterior_a(m_main, 3.5, t1_d, early_count, prior)
        bayes_n = rj_expected_count(
            m_main, target_aftershock_mag, t1_d, t2_d, post_a, prior["b"], prior["p"], prior["c"]
        )
        bayes_p = poisson_at_least_one(bayes_n)

        vs30_val, bkk_flag = lookup_vs30(vs30_grid, float(lats[idx]), float(lons[idx]))
        rows.append(
            {
                "event_id": work.at[idx, "id"],
                "time_ms": t_main,
                "main_mag": m_main,
                "depth_km": float(depths[idx]),
                "dist_to_fault_km": float(fault_dists_km[idx]),
                "vs30": vs30_val,
                "is_subduction": sub_flag,
                "bangkok_basin_flag": bkk_flag,
                "early_as_count": early_count,
                "early_max_as_mag": early_max_mag,
                "rj_prior_prob_24h": rj_p,
                "rj_prior_count_24h": rj_n,
                "bayesian_prob_24h": bayes_p,
                "bayesian_count_24h": bayes_n,
                "y_aftershock_m4_24h": int(target_count >= 1),
                "y_count_24h": target_count,
            }
        )

    return pd.DataFrame(rows).sort_values("time_ms").reset_index(drop=True), np.array(omori_dt_days)


def fit_omori_p_c(dt_days: np.ndarray) -> tuple[float, float]:
    """Maximum-likelihood fit for Modified Omori-Utsu (p, c) on empirical ASEAN dt in (0, 7d]."""
    valid = dt_days[(dt_days > 0.001) & (dt_days <= 7.0)]
    if len(valid) < 50:
        return 1.05, 0.04
    t_max = 7.0

    def neg_log_like(params: np.ndarray) -> float:
        p, c = float(params[0]), float(params[1])
        if not (0.5 <= p <= 1.8 and 0.002 <= c <= 0.5):
            return 1e12
        if abs(p - 1.0) < 1e-5:
            norm = math.log((t_max + c) / c)
        else:
            norm = ((t_max + c) ** (1.0 - p) - c ** (1.0 - p)) / (1.0 - p)
        if norm <= 0:
            return 1e12
        ll = -p * np.sum(np.log(valid + c)) - len(valid) * math.log(norm)
        return float(-ll)

    res = minimize(neg_log_like, x0=np.array([1.05, 0.04]), method="Nelder-Mead")
    if res.success:
        p_hat = float(np.clip(res.x[0], 0.65, 1.45))
        c_hat = float(np.clip(res.x[1], 0.005, 0.25))
        return round(p_hat, 3), round(c_hat, 4)
    return 1.05, 0.04


def evaluate_predictions(
    y_true: np.ndarray,
    y_count: np.ndarray,
    prob_pred: np.ndarray,
    count_pred: np.ndarray | None = None,
    threshold: float = 0.5,
) -> dict[str, Any]:
    prob = np.clip(prob_pred, 1e-5, 1.0 - 1e-5)
    y_hat = (prob >= threshold).astype(int)
    if count_pred is None:
        # Invert Poisson P = 1 - exp(-lambda) -> lambda = -ln(1 - P)
        count_pred = -np.log(np.maximum(1.0 - prob, 1e-4))

    tn = int(np.sum((y_true == 0) & (y_hat == 0)))
    fp = int(np.sum((y_true == 0) & (y_hat == 1)))
    tp = int(np.sum((y_true == 1) & (y_hat == 1)))
    fn = int(np.sum((y_true == 1) & (y_hat == 0)))
    far = float(fp / (fp + tn)) if (fp + tn) > 0 else 0.0

    # Calibration bins
    bins = np.linspace(0.0, 1.0, 6)
    cal_bins = []
    for i in range(len(bins) - 1):
        mask = (prob >= bins[i]) & (prob < bins[i + 1] + (1e-9 if i == len(bins) - 2 else 0.0))
        if np.any(mask):
            cal_bins.append(
                {
                    "bin": f"{bins[i]:.1f}-{bins[i+1]:.1f}",
                    "count": int(np.sum(mask)),
                    "mean_pred": round(float(np.mean(prob[mask])), 4),
                    "obs_rate": round(float(np.mean(y_true[mask])), 4),
                }
            )

    auc = float(roc_auc_score(y_true, prob)) if len(np.unique(y_true)) > 1 else 0.5
    return {
        "threshold": threshold,
        "accuracy": (tp + tn) / len(y_true),
        "no_event_accuracy": (tn + fp) / len(y_true),
        "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
        "brier_score": round(float(brier_score_loss(y_true, prob)), 4),
        "log_loss": round(float(log_loss(y_true, prob, labels=[0, 1])), 4),
        "roc_auc": round(auc, 4),
        "precision": float(precision_score(y_true, y_hat, zero_division=0)),
        "recall": float(recall_score(y_true, y_hat, zero_division=0)),
        "f1": round(float(f1_score(y_true, y_hat, zero_division=0)), 4),
        "false_alarm_rate": round(far, 4),
        "mae_count": round(float(mean_absolute_error(y_count, count_pred)), 4),
        "rmse_count": round(float(root_mean_squared_error(y_count, count_pred)), 4),
        "calibration_bins": cal_bins,
    }


def export_forests(models: dict, path: Path) -> None:
    # Separate scopes keep the m2cgen helper functions private to each forest.
    parts = [f"// Generated by 3_train_export.py (m2cgen). Inputs: {json.dumps(FEATURE_COLUMNS)}"]
    for hours, model in models.items():
        raw = m2c.export_to_javascript(model)
        compact = "\n".join(line.strip() for line in raw.splitlines())
        parts.append(f"function forest{hours}(input) {{\n{compact}\nreturn score(input);\n}}")
    parts.append("""
const forests = new Map([[1,forest1],[6,forest6],[12,forest12],[24,forest24]]);
export function score(input, hours) {
  if (!forests.has(hours) || input.length !== 12 || !input.every(Number.isFinite)) {
    throw new Error('Expected 12 features and a supported observation window');
  }
  return forests.get(hours)(input.map(Math.fround));
}
export function predictAftershockProb(input, hours) {
  return Math.min(0.995, Math.max(0.001, score(input, hours)[1]));
}
""")
    js = "\n".join(parts)
    if len(js.encode()) >= 150_000:
        raise ValueError(f"Model bundle exceeds 150 KB ({len(js)} bytes)")
    path.write_text(js, encoding="utf-8", newline="\n")


def generate_plots(
    metrics: dict[str, dict[str, Any]],
    omori_dt_days: np.ndarray,
    p_fit: float,
    c_fit: float,
) -> None:
    PLOTS_DIR.mkdir(parents=True, exist_ok=True)
    names = list(metrics.keys())
    briers = [metrics[n]["brier_score"] for n in names]
    f1s = [metrics[n]["f1"] for n in names]
    recalls = [metrics[n]["recall"] for n in names]

    # 1. Model Comparison Bar Chart
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    axes[0].bar(names, briers, color=["#64748b", "#0f766e", "#b45309", "#1d4ed8"][: len(names)])
    axes[0].set_title("Brier Score on Time-Split Test Set (Lower = Better)")
    axes[0].set_ylabel("Brier Score")
    axes[0].tick_params(axis="x", rotation=18)

    x = np.arange(len(names))
    axes[1].bar(x - 0.18, recalls, width=0.36, label="Recall", color="#0f766e")
    axes[1].bar(x + 0.18, f1s, width=0.36, label="F1 Score", color="#1d4ed8")
    axes[1].set_xticks(x)
    axes[1].set_xticklabels(names, rotation=18)
    axes[1].set_ylim(0, 1.0)
    axes[1].set_title("Recall & F1 (M >= 4.0 in Next 24h)")
    axes[1].legend()
    fig.tight_layout()
    fig.savefig(PLOTS_DIR / "model_comparison.png", dpi=150)
    plt.close(fig)

    # 2. Calibration Curve
    fig, ax = plt.subplots(figsize=(6, 5))
    ax.plot([0, 1], [0, 1], "k--", label="Perfect Calibration")
    colors = ["#64748b", "#0f766e", "#b45309", "#1d4ed8"]
    for idx, n in enumerate(names):
        bins = metrics[n]["calibration_bins"]
        if bins:
            ax.plot(
                [b["mean_pred"] for b in bins],
                [b["obs_rate"] for b in bins],
                marker="o",
                color=colors[idx % len(colors)],
                label=f"{n} (Brier={metrics[n]['brier_score']:.3f})",
            )
    ax.set_xlabel("Mean Predicted Probability")
    ax.set_ylabel("Observed Frequency")
    ax.set_title("Reliability Diagram (ASEAN Held-Out Test Set)")
    ax.legend()
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(PLOTS_DIR / "calibration_curve.png", dpi=150)
    plt.close(fig)

    # 3. Empirical Omori-Utsu Decay Curve
    valid = omori_dt_days[(omori_dt_days > 0.01) & (omori_dt_days <= 7.0)]
    if len(valid) > 20:
        fig, ax = plt.subplots(figsize=(7, 4.2))
        edges = np.geomspace(0.02, 7.0, 20)
        counts, _ = np.histogram(valid, bins=edges)
        widths = np.diff(edges)
        centers = np.sqrt(edges[:-1] * edges[1:])
        rates = counts / widths
        mask = rates > 0
        ax.loglog(centers[mask], rates[mask], "o", color="#1d4ed8", label="Observed ASEAN Aftershocks")
        scale = rates[mask][0] * ((centers[mask][0] + c_fit) ** p_fit)
        t_line = np.geomspace(0.02, 7.0, 100)
        ax.loglog(
            t_line,
            scale / ((t_line + c_fit) ** p_fit),
            "-",
            color="#c92a2a",
            linewidth=2,
            label=f"Omori-Utsu Fit (p={p_fit:.2f}, c={c_fit:.3f}d)",
        )
        ax.set_xlabel("Time Since Mainshock (Days)")
        ax.set_ylabel("Relative Rate (Events / Day)")
        ax.set_title("ASEAN Empirical Aftershock Temporal Decay")
        ax.legend()
        ax.grid(True, which="both", alpha=0.25)
        fig.tight_layout()
        fig.savefig(PLOTS_DIR / "omori_decay_asean.png", dpi=150)
        plt.close(fig)


def export_context(catalog: pd.DataFrame, fault_tree: cKDTree) -> None:
    # Seed the rolling live catalog. A 60-day margin covers recent past origins.
    end = int(catalog.time_ms.max()) + 1
    start = end - 791 * int(DAY_MS)
    cells = {}
    for q in catalog.loc[(catalog.mag >= 4.0) & (catalog.time_ms >= start)].itertuples():
        key = f"{math.floor(q.lat)},{math.floor(q.lon)}"
        cells.setdefault(key, []).append([q.time_ms, q.lat, q.lon, q.mag, q.depth])

    # Implicit balanced 3D tree, searched by chord distance in the Worker.
    def balance(points, axis=0):
        if not len(points):
            return []
        points = points[points[:, axis].argsort()]
        mid = len(points) // 2
        nxt = (axis + 1) % 3
        return (balance(points[:mid], nxt) + [points[mid].round(10).tolist()]
                + balance(points[mid+1:], nxt))

    data = {"startMs": start, "endMs": end, "cells": cells, "faultXYZ": balance(fault_tree.data)}
    (BACKEND_MODEL_DIR / "context.json").write_text(
        json.dumps(data, separators=(",", ":")), encoding="utf-8"
    )


def forest():
    return RandomForestClassifier(
        n_estimators=28, max_depth=4, min_samples_leaf=8, random_state=42
    )


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    BACKEND_MODEL_DIR.mkdir(parents=True, exist_ok=True)
    raw = pd.read_csv(RAW_CSV)
    df = raw.loc[raw.source == "USGS"].copy()
    grid = json.loads(VS30_JSON.read_text(encoding="utf-8"))
    tree = load_fault_vertex_tree(FAULTS_GEOJSON)
    dates = pd.to_datetime(df.time_ms, unit="ms", utc=True)
    # Backtest on two complete years, then refit on the latest two mature years.
    years = pd.DateOffset(years=2)
    gap = pd.Timedelta(hours=48)
    end = (dates.max() - gap).floor("D")
    split = end - years
    if split - 2 * years - gap < dates.min():
        raise ValueError("Need two years of history, two for training and two for testing")
    models, metrics, samples = {}, {}, {}
    for hour in WINDOWS:
        rows, dt = build_sequence_dataset(df, tree, grid, obs_hours=hour)
        frame = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
        frame["origin"] = pd.to_datetime(frame.time_ms, unit="ms", utc=True)
        if hour == 1:
            reference = frame.event_id
            history = local_history(df, frame)
        pd.testing.assert_series_equal(reference, frame.event_id)
        x = frame.join(history)[FEATURE_COLUMNS].to_numpy(dtype=float)
        y = frame.y_aftershock_m4_24h.to_numpy(dtype=int)
        train = ((frame.origin >= split - gap - years) & (frame.origin < split - gap)).to_numpy()
        test = ((frame.origin >= split) & (frame.origin < end)).to_numpy()
        if min(train.sum(), test.sum()) < 40:
            raise ValueError("Insufficient training or test data")
        sub = frame.loc[test]
        counts = sub.y_count_24h.to_numpy()
        rf = forest().fit(x[train], y[train])
        xgb = XGBClassifier(n_estimators=24, max_depth=3, learning_rate=0.07,
                            subsample=0.85, colsample_bytree=0.85, random_state=42)
        xgb.fit(x[train], y[train])
        pred = np.clip(rf.predict_proba(x[test])[:, 1], 0.001, 0.995)
        bayes = sub.bayesian_prob_24h.to_numpy()
        hybrid = np.clip(0.6 * bayes + 0.4 * pred, 0.001, 0.995)
        metrics[hour] = {
            "RJ89_Baseline": evaluate_predictions(y[test], counts, sub.rj_prior_prob_24h.to_numpy(),
                                                  sub.rj_prior_count_24h.to_numpy()),
            "Bayesian_RJ89": evaluate_predictions(y[test], counts, bayes, sub.bayesian_count_24h.to_numpy()),
            "RandomForest": evaluate_predictions(y[test], counts, pred),
            "XGBoost": evaluate_predictions(y[test], counts, xgb.predict_proba(x[test])[:, 1]),
            "Hybrid": evaluate_predictions(y[test], counts, hybrid),
        }
        models[hour] = forest().fit(x[test], y[test])
        example = x[test][::50]
        samples[hour] = {"inputs": example.tolist(), "scores": np.clip(
            models[hour].predict_proba(example)[:, 1], 0.001, 0.995).tolist()}
        print(hour, "h", {k: v["brier_score"] for k, v in metrics[hour].items()})

    def span(mask):
        return [str(frame.origin.loc[mask].min().date()), str(frame.origin.loc[mask].max().date())]

    summary = dict(totalCatalogEvents=len(df), totalSequences=int(train.sum()+test.sum()),
                   trainCount=int(train.sum()), testCount=int(test.sum()), valCount=0,
                   trainDateRange=span(train), testDateRange=span(test))
    params = dict(selectedModel="RandomForest", featureOrder=FEATURE_COLUMNS,
                  observationWindows=list(WINDOWS), historyYears=2, minHistoryMag=4.5,
                  historyRadiusKm=100, mcEstimated=estimate_mc_maxc(df.mag.to_numpy()),
                  regimes=dict(crustal=DEFAULT_RJ_CRUSTAL, subduction=DEFAULT_RJ_SUBDUCTION),
                  trainingSummary={**summary, "trainCount": int(test.sum()), "trainDateRange": span(test),
                                   "testCount": 0, "testDateRange": [], "totalSequences": int(test.sum())},
                  bangkokBasin=grid["bangkokBasinBox"])
    report = dict(selectedModel="RandomForest", dataset=summary, models=metrics[6], byHour=metrics,
                  splitMethod="ฝึก 2 ปี เว้น 48 ชม. ทดสอบ 2 ปี แล้วฝึกรุ่นใช้งานใหม่จากช่วง 2 ปีล่าสุด",
                  targetDefinition="เหตุ M≥4 อย่างน้อย 1 ครั้งใน 24 ชม. ถัดจากรอบประเมิน หลังเหตุหลัก M≥4.8")
    export_forests(models, OUTPUT_DIR / "aftershock_model.js")
    for name, obj in [("modelParams", params), ("backtest_metrics", report), ("parity", samples)]:
        (OUTPUT_DIR / f"{name}.json").write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")
    export_context(df, tree)
    for name in ("aftershock_model.js", "modelParams.json", "vs30_grid.json", "backtest_metrics.json"):
        shutil.copy2(OUTPUT_DIR / name, BACKEND_MODEL_DIR / name)
    generate_plots(metrics[6], dt, *fit_omori_p_c(dt))


if __name__ == "__main__":
    main()
