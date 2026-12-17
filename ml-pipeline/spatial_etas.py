"""Spatial extension of the local temporal ETAS in train_watch.

Use a planar isotropic q=2 triggering density with squared scale D exp(gamma*(M-4)).
Estimate D and gamma conditional on times, observed parents and disk membership.
Distances in km, time in days. These are direct contributions from known parents.
"""
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.optimize import minimize

import train_watch as w

p = w.p


def disk_mass(radius, offset, scale2):
    """Integral of s² / (pi * (r²+s²)²) over a disk with an offset center."""
    denominator = np.sqrt((scale2 + (radius + offset)**2) * (scale2 + (radius - offset)**2))
    return .5 * (1 + (radius**2 - offset**2 - scale2) / denominator)


@dataclass
class Geometry:
    radius: float
    positions: np.ndarray  # origin first, then M4+ children in time order
    prior: np.ndarray  # columns: days relative to origin, magnitude, offset km


def geometry(df, origins, series):
    xyz = p.latlon_to_unit_xyz(df.lat, df.lon)
    centers = p.latlon_to_unit_xyz(origins.lat, origins.lon)
    tree = p.cKDTree(xyz)
    times, mags = df.time_ms.to_numpy(), df.mag.to_numpy()
    out = []
    for center, event, (main, indices, _, _) in zip(centers, origins.itertuples(), series, strict=True):
        start = (pd.Timestamp(event.time_ms, unit="ms", tz="UTC") - w.YEARS).value // 1_000_000
        rows = np.asarray(tree.query_ball_point(center, p.km_to_chord(100)), int)
        rows = rows[(times[rows] >= start) & (times[rows] < event.time_ms) & (mags[rows] >= 4)]
        distances = p.chord_to_km(np.linalg.norm(xyz[rows] - center, axis=1))
        prior = np.column_stack([(times[rows] - event.time_ms) / 86_400_000, mags[rows], distances])
        out.append(Geometry(p.wells_coppersmith_aftershock_radius(main),
                            np.vstack([center, xyz[indices]]), prior))
    return out


def fit(series, locations, train, temporal):
    """Conditional spatial likelihood. Only completed training sequences enter."""
    pairs = []
    count = 0
    for k in train:
        main, _, minutes, mags = series[k]
        if not len(minutes):
            continue
        g = locations[k]
        times = np.r_[0., minutes / 1440]
        children, parents = np.tril_indices(len(times), -1)
        valid = times[children] > times[parents]
        i, j = children[valid], parents[valid]
        distance = p.chord_to_km(np.linalg.norm(g.positions[i] - g.positions[j], axis=1))
        offset = p.chord_to_km(np.linalg.norm(g.positions[j] - g.positions[0], axis=1))
        pairs.append(np.column_stack([count + i - 1, times[i] - times[j],
                                      np.r_[main, mags][j] - 4, distance, offset,
                                      np.full(len(j), g.radius)]))
        count += len(minutes)
    code, lag, mark, distance, offset, radius = np.vstack(pairs).T
    code = code.astype(int)
    weight = temporal["k"] * 10**(temporal["alpha"] * mark) * (lag + temporal["c"])**(-temporal["decay"])
    area = np.pi * radius[np.unique(code, return_index=True)[1]]**2

    def nll(theta):
        scale2 = np.exp(theta[0] + theta[1] * mark)
        density = scale2 / (np.pi * (distance**2 + scale2)**2)
        numer = temporal["mu"] / area + np.bincount(code, weight * density, minlength=count)
        denom = temporal["mu"] + np.bincount(code, weight * disk_mass(radius, offset, scale2),
                                              minlength=count)
        return np.sum(np.log(denom) - np.log(numer))

    result = minimize(nll, [np.log(25.), 1.], method="L-BFGS-B",
                      bounds=[(np.log(.25), np.log(2500.)), (0., 3.)])
    if not result.success:
        raise ValueError(result.message)
    return dict(D=float(np.exp(result.x[0])), gamma=float(result.x[1]))


def features(seq, loc, temporal, spatial, checkpoints=w.MINUTES):
    """At each checkpoint mask all later parents before summing their contributions."""
    main, _, minutes, mags = seq
    offsets = p.chord_to_km(np.linalg.norm(loc.positions - loc.positions[0], axis=1))
    prior = loc.prior
    times = np.r_[prior[:, 0], 0., minutes / 1440]
    marks = np.r_[prior[:, 1], main, mags] - 4
    scale2 = spatial["D"] * np.exp(spatial["gamma"] * marks)
    distances = np.r_[prior[:, 2], offsets]
    mass = disk_mass(loc.radius, distances, scale2)
    weights = temporal["k"] * 10**(temporal["alpha"] * marks)
    ages = np.array(checkpoints)[:, None] / 1440 - times
    weights = weights * (ages >= 0)
    ages = np.maximum(ages, 0.)
    c, decay = temporal["c"], temporal["decay"]
    rate = weights * (ages + c)**(-decay)
    direct = weights * (w.integral(ages + 1, c, decay) - w.integral(ages, c, decay))
    centered = scale2 / (np.pi * (distances**2 + scale2)**2)
    columns = [temporal["mu"] + rate @ mass, temporal["mu"] + direct @ mass,
               rate @ centered, direct[:, :len(prior)] @ mass[:len(prior)]]
    return np.log1p(np.column_stack(columns))
