"""Step 3 of the site-shaking plan: three intensity formulas judged on later felt reports.

  current   Allen et al. (2012) plus the project's soil term
  no_soil   the same without the soil term
  no_soil_far  no_soil plus g * ln(r/50 km) beyond 50 km, where the published equation already bends

g is the only fitted number. It uses events before 2019-12-01 and compares cells within each
event, because the average offset drifted between periods and must not leak into the distance term.
Later events decide. All formulas are scored on the same cells: rock MMI >= 4, three or more reports.
No cell carries the Bangkok basin term, so nothing here speaks for or against it.
Writes output/formula_comparison.json. The Worker is untouched.
"""
import json
from math import erf

import numpy as np
import pandas as pd

import compare_dyfi as c

SPLIT = pd.Timestamp("2019-12-01", tz="UTC").value // 10**6
NAMES = ("current", "no_soil", "no_soil_far")


def far(r):
    return np.log(np.maximum(r, 50.) / 50.)


def fit_far(d):
    """Within-event slope of (reported - rock) on ln(r/50), every event weighted equally."""
    group = d.groupby("event")
    x, y = far(d.r), d.cdi - d.rock
    x, y = x - x.groupby(d.event).transform("mean"), y - y.groupby(d.event).transform("mean")
    weight = 1 / group.r.transform("size")
    return float((weight*x*y).sum() / (weight*x*x).sum())


def fit_far_plain(d):
    """The gentler alternative: least squares through zero, so event offsets are not removed."""
    weight = 1 / d.groupby("event").r.transform("size")
    return float((weight*far(d.r)*(d.cdi-d.rock)).sum() / (weight*far(d.r)**2).sum())


def predictions(d, g):
    return dict(current=d.rock + d.soil, no_soil=d.rock, no_soil_far=d.rock + g*far(d.r))


def exceed(pred, sigma, level):
    z = (level - np.asarray(pred)) / np.asarray(sigma) / np.sqrt(2)
    return .5 * (1 - np.vectorize(erf)(z))


def score(d, g, draws=4000):
    """Event-weighted scores, and paired 95% intervals from resampling events."""
    event = d.event.to_numpy()
    codes, names = pd.factorize(event)
    mean = lambda v: np.bincount(codes, np.asarray(v, float)) / np.bincount(codes)
    pick = np.random.default_rng(0).integers(0, len(names), (draws, len(names)))
    square, out = {}, dict(events=len(names), cells=len(d))
    for name, pred in predictions(d, g).items():
        error = d.cdi - pred
        square[name] = mean(error**2)
        out[name] = dict(bias=round(float(mean(error).mean()), 3), rms=round(float(np.sqrt(square[name].mean())), 3),
                         mae=round(float(mean(error.abs()).mean()), 3), within1=round(float(mean(error.abs() <= 1).mean()), 3),
                         **{f"brierMmi{k}": round(float(mean((exceed(pred, d.sigma, k) - (d.cdi >= k))**2).mean()), 4) for k in (4, 5)})
    out["mseChange95"] = {f"{a} - {b}": np.percentile((square[a]-square[b])[pick].mean(1), [2.5, 50, 97.5]).round(3).tolist()
                          for a, b in (("no_soil", "current"), ("no_soil_far", "current"), ("no_soil_far", "no_soil"))}
    return out


def main():
    grid = json.loads(c.e.p.VS30_JSON.read_text(encoding="utf-8"))
    d = c.cells(grid)
    d = d[(d.n >= c.MIN_REPORTS) & (d.dist <= c.MAX_KM)]
    use = d[d.rock >= c.MIN_PREDICTED]
    early, late = use[use.time < SPLIT], use[use.time >= SPLIT]
    g = fit_far(early)
    events = early.event.unique()
    rng = np.random.default_rng(1)
    groups = dict(list(early.groupby("event")))
    boot = [fit_far(pd.concat([groups[x].assign(event=i) for i, x in enumerate(rng.choice(events, len(events)))])) for _ in range(300)]
    halfway = np.median(late.time)
    plain = fit_far_plain(early)
    report = dict(
        plainFit=dict(g=round(plain, 3), **score(late, plain)),
        soilOnAllEvents=score(use, 0.)["mseChange95"]["no_soil - current"],
        farTerm=dict(g=round(g, 3), g95=np.percentile(boot, [2.5, 97.5]).round(3).tolist(), events=len(events), gOnLaterEvents=round(fit_far(late), 3)),
        fitPeriod=score(early, g), decision=score(late, g),
        checks=dict(
            cellsChosenByCurrent=score(d[(d.pred >= 4) & (d.time >= SPLIT)], g),
            atLeast10Reports=score(late[late.n >= 10], g),
            withoutM7=score(late[late.mag < 7], g),
            shallow=score(late[late.depth < 35], g),
            laterFirstHalf=score(late[late.time < halfway], g), laterSecondHalf=score(late[late.time >= halfway], g)),
        byDistanceKm={f"{a}-{b}": score(late[(late.dist >= a) & (late.dist < b)], g) for a, b in ((0, 50), (50, 100), (100, 200), (200, 800))},
        maxSoilTerm=round(float(late.soil.max()), 2),
        thaiSites={name: c.e.site_offset(*xy, grid) for name, xy in c.e.THAI.items()},
    )
    (c.e.p.OUTPUT_DIR / "formula_comparison.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    print("far", report["farTerm"], "max soil", report["maxSoilTerm"], "\nthai", report["thaiSites"])
    print("soil removed, all events:", report["soilOnAllEvents"], "plain g:", report["plainFit"]["g"])
    rows = dict(PLAIN=report["plainFit"], fit=report["fitPeriod"], DECISION=report["decision"], **report["checks"], **report["byDistanceKm"])
    for key, r in rows.items():
        print(f"\n{key}: {r['events']} events, {r['cells']} cells", *(f"  {n:12} {r[n]}" for n in NAMES), f"  {r['mseChange95']}", sep="\n")


if __name__ == "__main__":
    main()
