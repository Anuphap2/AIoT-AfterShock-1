"""Generate compact 1D AK135 first-arrival P/S travel-time lookup table.

Uses exact spherical-earth ray tracing (tau-p / Snell's law with Earth flattening)
on the published AK135 velocity model (Kennett, Engdahl & Buland 1995, GJI 122:108-124)
from 0 to 6,000 km epicentral distance (~54°) and 0 to 700 km focal depth
(using AK135 radial velocity layers down to 2,200 km for turning rays).

Exports a compact JSON table (< 25 KB) for O(1) bilinear lookup in Cloudflare Workers
with zero runtime dependencies.
"""
from __future__ import annotations

import json
from pathlib import Path
import numpy as np

EARTH_RADIUS_KM = 6371.0

# Published AK135 radial knots (depth_km, vp_km_s, vs_km_s).
# Discontinuities are represented as repeated depths (above, below).
AK135_LAYERS: list[tuple[float, float, float]] = [
    (0.0, 5.8000, 3.4600),
    (20.0, 5.8000, 3.4600),
    (20.0, 6.5000, 3.8500),
    (35.0, 6.5000, 3.8500),
    (35.0, 8.0400, 4.4800),
    (77.5, 8.0450, 4.4900),
    (120.0, 8.0505, 4.5000),
    (165.0, 8.1750, 4.5090),
    (210.0, 8.3007, 4.5184),
    (260.0, 8.4822, 4.6094),
    (310.0, 8.6650, 4.6964),
    (360.0, 8.8476, 4.7832),
    (410.0, 9.0302, 4.8702),
    (410.0, 9.3601, 5.0806),
    (460.0, 9.5280, 5.1864),
    (510.0, 9.6962, 5.2922),
    (560.0, 9.8640, 5.3989),
    (610.0, 10.0320, 5.5047),
    (660.0, 10.2000, 5.6104),
    (660.0, 10.7909, 5.9607),
    (710.0, 10.9222, 6.0898),
    (760.0, 11.0558, 6.2095),
    (809.5, 11.1353, 6.2426),
    (859.0, 11.2221, 6.2798),
    (908.5, 11.3068, 6.3160),
    (958.0, 11.3896, 6.3512),
    (1007.5, 11.4705, 6.3854),
    (1200.0, 11.7340, 6.5050),
    (1400.0, 11.9950, 6.6200),
    (1600.0, 12.2480, 6.7300),
    (1800.0, 12.5000, 6.8350),
    (2000.0, 12.7420, 6.9350),
    (2200.0, 12.9770, 7.0300),
]

DIST_GRID_KM: list[float] = (
    list(range(0, 100, 20))
    + list(range(100, 300, 25))
    + list(range(300, 1000, 50))
    + list(range(1000, 2600, 100))
    + list(range(2600, 6001, 200))
)
DEPTH_GRID_KM: list[float] = [0, 5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 250, 300, 350, 400, 500, 600, 700]


def _refine_model(phase_idx: int, step_km: float = 2.0) -> tuple[np.ndarray, np.ndarray]:
    """Subdivide AK135 layers into thin homogeneous spherical shells (midpoint radius)."""
    r_top_list = []
    r_bot_list = []
    vel_list = []
    for i in range(len(AK135_LAYERS) - 1):
        d1 = AK135_LAYERS[i][0]
        d2 = AK135_LAYERS[i + 1][0]
        v1 = AK135_LAYERS[i][phase_idx]
        v2 = AK135_LAYERS[i + 1][phase_idx]
        if d2 <= d1:
            continue
        n = max(1, int(np.ceil((d2 - d1) / step_km)))
        edges = np.linspace(d1, d2, n + 1)
        for k in range(n):
            dm = 0.5 * (edges[k] + edges[k + 1])
            vm = v1 + (v2 - v1) * ((dm - d1) / (d2 - d1))
            r_top_list.append(EARTH_RADIUS_KM - edges[k])
            r_bot_list.append(EARTH_RADIUS_KM - edges[k + 1])
            vel_list.append(vm)
    return np.column_stack([r_top_list, r_bot_list]), np.array(vel_list, dtype=np.float64)


def _exact_flat_integral(depths: np.ndarray, vels: np.ndarray, p: float) -> tuple[np.ndarray, np.ndarray]:
    """Compute per-layer (dx, dt) in flattened Earth coordinates for horizontal slowness p (s/km).

    Exact Earth-flattening transformation:
      z = -R * ln(r / R)
      v_f = v * (R / r)
    Each thin layer is treated as constant slowness u = 1 / v_f(mid).
    """
    dz = np.diff(depths)
    u = 1.0 / vels
    sq = np.maximum(0.0, u * u - p * p)
    valid = u > p
    eta = np.sqrt(sq)
    dx = np.zeros_like(dz)
    dt = np.zeros_like(dz)
    dx[valid] = dz[valid] * p / eta[valid]
    dt[valid] = dz[valid] * (u[valid] ** 2) / eta[valid]
    return dx, dt


def compute_first_arrival_curve(
    radii: np.ndarray,
    vels: np.ndarray,
    source_depth_km: float,
    dist_grid_km: np.ndarray,
    n_p: int = 12000,
) -> np.ndarray:
    """Compute exact first-arrival travel time t(delta) at surface for a given source depth."""
    r_top = radii[:, 0]
    r_bot = radii[:, 1]
    d_top = EARTH_RADIUS_KM - r_top
    d_bot = EARTH_RADIUS_KM - r_bot

    # Earth-flattening coordinates: z = -R ln(r/R), v_f = v * R / r
    z_top = -EARTH_RADIUS_KM * np.log(r_top / EARTH_RADIUS_KM)
    z_bot = -EARTH_RADIUS_KM * np.log(r_bot / EARTH_RADIUS_KM)
    dz = z_bot - z_top
    r_mid = 0.5 * (r_top + r_bot)
    vf = vels * (EARTH_RADIUS_KM / r_mid)
    u = 1.0 / vf

    # Find layer index containing source_depth_km (prefer deeper layer if exact knot)
    src_mask = d_bot > source_depth_km
    src_idx = int(np.argmax(src_mask))
    z_src = -EARTH_RADIUS_KM * np.log((EARTH_RADIUS_KM - source_depth_km) / EARTH_RADIUS_KM)

    # Split weights for the source layer (upward fraction & downward fraction)
    dz_above = dz.copy()
    dz_above[src_idx:] = 0.0
    dz_above[src_idx] = max(0.0, z_src - z_top[src_idx])

    dz_below = dz.copy()
    dz_below[:src_idx] = 0.0
    dz_below[src_idx] = max(0.0, z_bot[src_idx] - z_src)

    # Sample horizontal slowness densely across all velocities from deep mantle up to source layer
    u_src_max = float(np.max(u[: src_idx + 1]))
    u_min = float(np.min(u)) * 1.0001
    # Include extra points right around velocity discontinuities for crisp head waves (Pn/Sn)
    p_base = np.linspace(u_min, u_src_max * 0.99995, n_p)
    p_extra = []
    for k in range(len(u)):
        if u[k] <= u_src_max:
            p_extra.append(u[k] * (1.0 - 1e-6))
            p_extra.append(u[k] * (1.0 - 1e-4))
    p_all = np.unique(np.concatenate([p_base, np.array(p_extra, dtype=np.float64)]))

    best_t = np.full(len(dist_grid_km), np.inf, dtype=np.float64)

    # 1) Direct / upgoing rays (leaving source upward to surface; p starts at 0 for vertical ray)
    u_up = u[: src_idx + 1]
    dz_up = dz_above[: src_idx + 1]
    keep = dz_up > 0
    u_up, dz_up = u_up[keep], dz_up[keep]
    if len(u_up) > 0:
        p_up_max = float(np.min(u_up))
        p_up = np.concatenate([
            np.linspace(0.0, p_up_max * 0.995, 4000),
            p_up_max * (1.0 - np.geomspace(5e-3, 1e-7, 1500)),
        ])
    else:
        p_up = np.empty(0)
    if len(p_up) > 0:
        # Vectorized in chunks to stay memory-light
        x_up_list, t_up_list = [], []
        for start in range(0, len(p_up), 800):
            pc = p_up[start : start + 800][:, None]
            eta = np.sqrt(np.maximum(1e-18, u_up[None, :] ** 2 - pc ** 2))
            x_up_list.append(np.sum(dz_up[None, :] * pc / eta, axis=1))
            t_up_list.append(np.sum(dz_up[None, :] * (u_up[None, :] ** 2) / eta, axis=1))
        x_up = np.concatenate(x_up_list)
        t_up = np.concatenate(t_up_list)
        order = np.argsort(x_up)
        x_up, t_up = x_up[order], t_up[order]
        # Interpolate strictly inside coverage [0, max(x_up)]
        in_range = (dist_grid_km >= x_up[0]) & (dist_grid_km <= x_up[-1])
        best_t[in_range] = np.minimum(best_t[in_range], np.interp(dist_grid_km[in_range], x_up, t_up))

    # 2) Downgoing / diving rays (turn at every layer below source where p -> u_turn)
    u_all_above_src = u[: src_idx + 1]
    p_down_max = float(np.min(u_all_above_src[dz_above[: src_idx + 1] > 0])) if np.any(dz_above[: src_idx + 1] > 0) else u_src_max
    p_down = p_all[p_all < p_down_max * 0.999999]

    if len(p_down) > 0:
        # Compute upward leg from source to surface once (zero for surface source)
        if len(u_up) > 0:
            x_src_list, t_src_list = [], []
            for start in range(0, len(p_down), 800):
                pc = p_down[start : start + 800][:, None]
                eta = np.sqrt(np.maximum(1e-18, u_up[None, :] ** 2 - pc ** 2))
                x_src_list.append(np.sum(dz_up[None, :] * pc / eta, axis=1))
                t_src_list.append(np.sum(dz_up[None, :] * (u_up[None, :] ** 2) / eta, axis=1))
            x_src = np.concatenate(x_src_list)
            t_src = np.concatenate(t_src_list)
        else:
            x_src = np.zeros(len(p_down), dtype=np.float64)
            t_src = np.zeros(len(p_down), dtype=np.float64)

        # For each slowness p, ray penetrates downward from source until first layer with u <= p
        u_sub = u[src_idx:]
        dz_sub = dz_below[src_idx:]
        valid_sub = dz_sub > 0
        u_sub, dz_sub = u_sub[valid_sub], dz_sub[valid_sub]

        # Cumsum trick: compute mask where ray penetrates
        x_turn_list, t_turn_list = [], []
        for start in range(0, len(p_down), 800):
            pc = p_down[start : start + 800]
            # First index where u_sub <= pc (turning point)
            below_turn = u_sub[None, :] <= pc[:, None]
            has_turn = np.any(below_turn, axis=1)
            turn_idx = np.argmax(below_turn, axis=1)
            idx_grid = np.arange(len(u_sub))[None, :]
            penetrate = (idx_grid < turn_idx[:, None]) & has_turn[:, None]
            diff = np.maximum(0.0, u_sub[None, :] ** 2 - pc[:, None] ** 2)
            eta = np.where(penetrate, np.sqrt(np.maximum(1e-18, diff)), 1.0)
            dx = np.where(penetrate, dz_sub[None, :] * pc[:, None] / eta, 0.0)
            dt = np.where(penetrate, dz_sub[None, :] * (u_sub[None, :] ** 2) / eta, 0.0)
            x_turn_list.append(np.where(has_turn, 2.0 * np.sum(dx, axis=1), np.nan))
            t_turn_list.append(np.where(has_turn, 2.0 * np.sum(dt, axis=1), np.nan))

        x_tot = x_src + np.concatenate(x_turn_list)
        t_tot = t_src + np.concatenate(t_turn_list)
        ok = np.isfinite(x_tot) & np.isfinite(t_tot)
        x_tot, t_tot, p_ok = x_tot[ok], t_tot[ok], p_down[ok]

        # First-arrival envelope: for each target distance, check all diving branches
        # AND head-wave tangents (e.g. Pn/Sn refracting along Moho or 410/660)
        for i, d_target in enumerate(dist_grid_km):
            # Linear interpolation across consecutive monotonic segments crossing d_target
            diff_x = x_tot - d_target
            cross = np.flatnonzero((diff_x[:-1] <= 0) & (diff_x[1:] >= 0) | (diff_x[:-1] >= 0) & (diff_x[1:] <= 0))
            for idx in cross:
                x0, x1 = x_tot[idx], x_tot[idx + 1]
                if abs(x1 - x0) < 1e-9:
                    best_t[i] = min(best_t[i], t_tot[idx], t_tot[idx + 1])
                else:
                    w = (d_target - x0) / (x1 - x0)
                    # Only treat as same branch if jump is reasonable
                    if abs(x1 - x0) < 250.0:
                        best_t[i] = min(best_t[i], t_tot[idx] + w * (t_tot[idx + 1] - t_tot[idx]))

        # Head-wave (critically refracted) arrivals along velocity jumps below source:
        # T_head(Delta) = t_tau(p_c) + p_c * Delta, valid for Delta >= x_crit(p_c).
        for k in range(src_idx + 1, len(u)):
            if u[k] < u[k - 1] and u[k] < p_down_max:
                pc = u[k]
                # Rays must reach interface k without turning earlier
                if np.any(u_sub[: max(0, k - src_idx)] < pc):
                    continue
                if len(u_up) > 0 and np.any(u_up <= pc):
                    continue
                if len(u_up) > 0:
                    eta_up = np.sqrt(u_up ** 2 - pc ** 2)
                    x_leg_up = float(np.sum(dz_up * pc / eta_up))
                    t_leg_up = float(np.sum(dz_up * (u_up ** 2) / eta_up))
                else:
                    x_leg_up = 0.0
                    t_leg_up = 0.0
                u_dn = u[src_idx:k]
                dz_dn = dz_below[src_idx:k]
                mask_dn = dz_dn > 0
                eta_dn = np.sqrt(u_dn[mask_dn] ** 2 - pc ** 2)
                x_leg_dn = float(np.sum(dz_dn[mask_dn] * pc / eta_dn))
                t_leg_dn = float(np.sum(dz_dn[mask_dn] * (u_dn[mask_dn] ** 2) / eta_dn))
                x_crit = x_leg_up + 2.0 * x_leg_dn
                t_crit = t_leg_up + 2.0 * t_leg_dn
                for i, d_target in enumerate(dist_grid_km):
                    if d_target >= x_crit:
                        best_t[i] = min(best_t[i], t_crit + pc * (d_target - x_crit))

    # Direct crustal ray along constant-velocity surface layer for depth = 0 km
    if source_depth_km == 0.0:
        best_t = np.minimum(best_t, dist_grid_km / vels[0])

    # Zero epicentral distance exact vertical time
    if dist_grid_km[0] == 0:
        best_t[0] = float(np.sum(dz_up * u_up)) if len(u_up) else 0.0

    # Enforce physical non-decreasing travel time with distance
    for i in range(1, len(best_t)):
        if not np.isfinite(best_t[i]):
            best_t[i] = best_t[i - 1]
    return np.round(best_t, 2)


def main() -> None:
    dist_arr = np.array(DIST_GRID_KM, dtype=np.float64)
    p_radii, p_vels = _refine_model(phase_idx=1, step_km=2.0)
    s_radii, s_vels = _refine_model(phase_idx=2, step_km=2.0)

    p_table: list[list[float]] = []
    s_table: list[list[float]] = []
    for depth in DEPTH_GRID_KM:
        pt = compute_first_arrival_curve(p_radii, p_vels, float(depth), dist_arr)
        st = compute_first_arrival_curve(s_radii, s_vels, float(depth), dist_arr)
        p_table.append(pt.tolist())
        s_table.append(st.tolist())

    payload = {
        "model": "AK135-1D (Kennett, Engdahl & Buland 1995)",
        "distGridKm": DIST_GRID_KM,
        "depthGridKm": DEPTH_GRID_KM,
        "pSeconds": p_table,
        "sSeconds": s_table,
    }
    raw = json.dumps(payload, separators=(",", ":"))
    out_dir = Path(__file__).parent / "output"
    backend_dir = Path(__file__).parent.parent / "backend-api" / "src" / "model"
    out_dir.mkdir(parents=True, exist_ok=True)
    for dest in (out_dir, backend_dir):
        (dest / "travel_time_ak135.json").write_text(raw, encoding="utf-8")

    print(f"Wrote travel_time_ak135.json: {len(raw):,} bytes")
    di = DEPTH_GRID_KM.index(10)
    for d in (0, 20, 60, 100, 150, 200, 300, 500, 800, 1000, 1500, 2000):
        xi = DIST_GRID_KM.index(d)
        hyp = float(np.hypot(d, 10.0))
        old_p = hyp / 6.0
        old_s = hyp / 3.5
        print(
            f"  d=10km dist={d:4d}km | AK135 P={p_table[di][xi]:6.2f}s S={s_table[di][xi]:6.2f}s "
            f"| Const(6.0/3.5) P={old_p:6.2f}s S={old_s:6.2f}s"
        )


if __name__ == "__main__":
    main()
