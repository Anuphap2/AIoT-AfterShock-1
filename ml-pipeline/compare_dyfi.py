"""Step 2 of the site-shaking plan: is the intensity equation right where people reported?

Residual = reported DYFI intensity - median Allen et al. (2012) MMI with the project's soil term.
Nothing is fitted. Cells exist only where somebody reported, so weak shaking is over-represented
by people who did feel it. The headline therefore uses cells with predicted MMI >= 4 and at least
three reports; lower bins are shown but are biased upwards. Every event counts once, whatever
its number of cells. Writes output/dyfi_comparison.json.
"""
import json

import numpy as np
import pandas as pd

import eval_site_alerts as e
import site_hazard as sh
from fetch_dyfi import OUT as DYFI

MIN_REPORTS = 3
MIN_PREDICTED = 4.
MAX_KM = 800


def center(feature):
    ring = np.array(feature["geometry"]["coordinates"][0], float)
    return ring[:-1].mean(0) if np.array_equal(ring[0], ring[-1]) else ring.mean(0)


def in_grid(lat, lon, grid):
    return (0 <= (lat-grid["latMin"])/grid["step"] < grid["rows"]) and (0 <= (lon-grid["lonMin"])/grid["step"] < grid["cols"])


def cells(grid):
    thai = np.array(list(e.THAI.values()))
    rows = []
    for path in sorted(DYFI.glob("*.json")):
        q = json.loads(path.read_text(encoding="utf-8"))
        for cell in q["cells"]:
            lon, lat = center(cell)
            if not in_grid(lat, lon, grid):
                continue
            dist = float(e.distance(q["lat"], q["lon"], lat, lon))
            r_hyp = float(np.hypot(dist, max(0., q["depth"])))
            rows.append(dict(event=q["id"], time=q["timeMs"], mag=q["mag"], depth=q["depth"], dist=dist, r=r_hyp,
                             cdi=float(cell["properties"]["cdi"]), n=int(cell["properties"]["nresp"]),
                             rock=float(sh.median_mmi(q["mag"], r_hyp)), soil=e.site_offset(lat, lon, grid),
                             thai=bool(e.distance(lat, lon, thai[:, 0], thai[:, 1]).min() <= 50)))
    d = pd.DataFrame(rows)
    d["pred"] = d.rock + d.soil
    d["res"] = d.cdi - d.pred
    d["sigma"] = sh.mmi_sigma(d.r.to_numpy())
    return d


def summary(d, draws=2000, seed=0):
    """Event-weighted bias with a 95% interval from resampling events."""
    if d.empty:
        return dict(events=0, cells=0)
    g = d.groupby("event").res
    means = g.mean().to_numpy()
    out = dict(events=len(means), cells=len(d), bias=round(float(means.mean()), 2))
    if len(means) >= 5:
        pick = np.random.default_rng(seed).integers(0, len(means), (draws, len(means)))
        out["bias95"] = np.percentile(means[pick].mean(1), [2.5, 97.5]).round(2).tolist()
        weight = 1 / d.groupby("event").res.transform("size")
        out["rms"] = round(float(np.sqrt(np.average(d.res**2, weights=weight))), 2)
        out["equationSigma"] = round(float(np.sqrt(np.average(d.sigma**2, weights=weight))), 2)
        out["within1Mmi"] = round(float(np.average(d.res.abs() <= 1, weights=weight)), 3)
    return out


def split(d, column, edges):
    return {f"{a:g}-{b:g}": summary(d[(d[column] >= a) & (d[column] < b)]) for a, b in zip(edges[:-1], edges[1:])}


def soil_check(d, draws=2000, seed=0):
    """Compare cells of the same event, so errors in magnitude or source cancel out.

    Slope of (reported - rock MMI) on the soil term: 1 means the term is right, 0 that it adds nothing."""
    g = d.groupby("event")
    x = d.soil - g.soil.transform("mean")
    y = (d.cdi - d.rock) - (d.cdi - d.rock).groupby(d.event).transform("mean")
    parts = pd.DataFrame(dict(xy=x*y, xx=x*x)).groupby(d.event).sum().to_numpy()
    pick = np.random.default_rng(seed).integers(0, len(parts), (draws, len(parts)))
    total = parts[pick].sum(1)
    return dict(events=int((g.size() > 1).sum()), slope=round(float(parts[:, 0].sum()/parts[:, 1].sum()), 2),
                slope95=np.percentile(total[:, 0]/total[:, 1], [2.5, 97.5]).round(2).tolist())


def main():
    grid = json.loads(e.p.VS30_JSON.read_text(encoding="utf-8"))
    every = cells(grid)
    good = every[(every.n >= MIN_REPORTS) & (every.dist <= MAX_KM)]
    use = good[good.pred >= MIN_PREDICTED]
    late = pd.Timestamp("2019-12-01", tz="UTC").value // 10**6
    no_soil = use.assign(res=use.cdi - use.rock)
    report = dict(
        source="USGS DYFI 10 km cells, M>=4, at least 10 reports, 2016-12-14..2026-12-14",
        events=int(every.event.nunique()), cells=len(every), cellsWith3Reports=len(good),
        headline=summary(use), withoutSoilTerm=summary(no_soil),
        soilWithinEvent=dict(allPredicted=soil_check(good), predicted4=soil_check(use)),
        byPredictedMmi=split(good, "pred", [1, 2, 3, 4, 5, 6, 10]),
        byDistanceKm=split(use, "dist", [0, 25, 50, 100, 200, 800]),
        byDepthKm=split(use, "depth", [0, 35, 70, 150, 700]),
        byMag=split(use, "mag", [4, 5, 6, 7, 9]),
        bySoilTerm=split(use, "soil", [-1, 0, .2, .4, 2]),
        byPeriod=dict(before201912=summary(use[use.time < late]), after201912=summary(use[use.time >= late])),
        minReports={str(n): summary(use[use.n >= n]) for n in (3, 5, 10)},
        nearThaiCities=dict(headline=summary(use[use.thai]), allPredicted=summary(good[good.thai]),
                            maxPredicted=round(float(good[good.thai].pred.max()), 2) if good.thai.any() else None),
    )
    (e.p.OUTPUT_DIR / "dyfi_comparison.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    for k, v in report.items():
        if isinstance(v, dict) and any(isinstance(x, dict) for x in v.values()):
            print(k, *(f"  {a}: {b}" for a, b in v.items()), sep="\n")
        else:
            print(k, v)


if __name__ == "__main__":
    main()
