"""Step 4 of the site-shaking plan: which aftershock-count model gives the best P(felt here)?

Shaking formula: Allen et al. (2012) without the soil term; Bangkok keeps its full current offset.
Every model is refitted walk-forward (10-year windows, 48 h gap). ETAS parameters end 2019-12-05,
before the first scored origin.
  select  2019-12 .. 2024-12, five folds. The first only feeds calibration; folds 2-5 are scored.
  test    2024-12 .. 2026-12, scored for the chosen model and the current one only.
Rule fixed in advance: lowest expected log loss for MMI >= 4 on folds 2-5. Keep the current model
unless the paired 95% interval of the gain excludes zero.
The reference is the same formula applied to catalogued aftershocks, scatter included. It is not
measured shaking. Writes output/site_model_report.json and nothing for the Worker.
"""
import json
import time

import numpy as np
from scipy.optimize import minimize
from sklearn.linear_model import PoissonRegressor
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

import eval_site_alerts as e
import export_primary as ep
import site_hazard as sh
import train_watch as w
from elevated_data import DATA, GAP, OUT as ELEVATED_OUT, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids

p, M = e.p, e.M
ETAS_COLUMN = 24  # log1p of the expected direct M>=4 count in the disk over the next 24 h
POISSON_ALPHA = .1
DELAY = e.SELECT_DELAY
CURRENT = "current"


def offsets_without_soil(sites, grid):
    return np.array([e.site_offset(*xy, grid) if name == "Bangkok" else 0. for name, xy in sites.items()])


def next_day_counts(series):
    """M>=4 aftershocks in the 24 h after each checkpoint, up to and including a larger event."""
    out = np.zeros((len(series), len(M)))
    for i, (main, _, t, mags) in enumerate(series):
        larger = t[mags > main + .1]
        t = t[t <= (larger[0] if len(larger) else 2880)]
        out[i] = ((t[:, None] > M) & (t[:, None] <= M + 1440)).sum(0)
    return out


def fit_poisson(x, y, x_new):
    scale = StandardScaler().fit(x)
    model = PoissonRegressor(alpha=POISSON_ALPHA, max_iter=1000).fit(scale.transform(x), y)
    return np.minimum(model.predict(np.clip(scale.transform(x_new), -8, 8)), 500.)


def soft_loss(prob, truth):
    q = np.clip(prob, 1e-9, 1-1e-9)
    return -(truth*np.log(q) + (1-truth)*np.log1p(-q))


def fit_calibration(rate, truth):
    """P = 1 - exp(-exp(a + b ln rate)). Two numbers, b kept positive."""
    z = np.log(np.maximum(rate, 1e-12))
    start = np.array([0., 0.])
    loss = lambda v: soft_loss(-np.expm1(-np.exp(np.clip(v[0] + np.exp(v[1])*z, -30, 5))), truth).mean()
    fit = minimize(loss, start, method="Nelder-Mead", options=dict(xatol=1e-4, fatol=1e-9, maxiter=400))
    return float(fit.x[0]), float(np.exp(fit.x[1]))


def calibrated(rate, ab):
    return -np.expm1(-np.exp(np.clip(ab[0] + ab[1]*np.log(np.maximum(rate, 1e-12)), -30, 5)))


class Data:
    """One period: expected rates per model, and the reference with formula scatter."""

    def __init__(self, common, parts):
        df, f, early, series, x, sites, plain, soil, kernel, primary = common
        ids = np.concatenate([v[0] for v in parts])
        self.fold = np.concatenate([np.full(len(v[0]), k) for k, v in enumerate(parts)])
        self.q = q = e.Period(df, f, early, series, ids, np.vstack([v[1] for v in parts]), sites, plain, kernel, primary)
        self.near = q.dist <= 500
        q.counts["etas"] = np.expm1(x[ids, :, ETAS_COLUMN])
        q.counts["poisson"] = np.vstack([v[2] for v in parts])
        now = q.counts["mean_logreg_rj40"]
        q.counts["now_etas"] = .5*(now + q.counts["etas"])
        q.counts["now_poisson"] = .5*(now + q.counts["poisson"])
        soil_share = np.stack([sh.site_shares(q.main[k], q.depth[k], q.dist[k], soil, kernel) for k in range(q.n)])
        self.observed = next_day_counts([series[i] for i in ids])
        self.truth = {k: np.stack([q.any_reach(k, (q.chance_at > m) & (q.chance_at <= m+1440)) for m in M], -1) for k in (3, 4)}
        self.rates = {CURRENT: now[:, None, :, None] * soil_share[:, :, None, :]}
        for name, count in dict(no_soil=now, rj=q.counts["rj_mc40"], etas=q.counts["etas"], poisson=q.counts["poisson"],
                                now_etas=q.counts["now_etas"], now_poisson=q.counts["now_poisson"]).items():
            self.rates[name] = count[:, None, :, None] * q.share[:, :, None, :]

    def loss(self, prob, level, rows):
        """Summed loss and cell count per sequence, sites within 500 km."""
        near = self.near[rows]
        value = soft_loss(prob[rows], self.truth[level][rows]) * near[:, :, None]
        return value.sum((1, 2)), near.sum(1) * len(M)

    def probabilities(self, name, fits=None):
        return {k: calibrated(self.rates[name][..., k-3], fits[k]) if fits else -np.expm1(-self.rates[name][..., k-3]) for k in (3, 4)}

    def fit(self, name, rows):
        near = self.near & rows[:, None]
        return {k: fit_calibration(self.rates[name][..., k-3][near], self.truth[k][near]) for k in (3, 4)}

    def alarms(self, prob4, threshold, delay, sites=None):
        got = self.q.consistent_alarms(prob4 >= threshold, delay, sites)
        area = np.ones(len(self.q.sites), bool) if sites is None else sites
        got["totalMmi4"] = round(float(self.q.any_reach(4, np.ones(len(self.q.chance_at), bool))[:, area].sum()), 1)
        return got


def interval(new, old, cells, draws=4000):
    pick = np.random.default_rng(0).integers(0, len(cells), (draws, len(cells)))
    return np.percentile((new-old)[pick].sum(1) / cells[pick].sum(1) / (old.sum()/cells.sum()) * 100, [2.5, 50, 97.5]).round(1).tolist()


def describe(data, prob, base, rows):
    out = {}
    for k in (3, 4):
        new, cells = data.loss(prob[k], k, rows)
        old, _ = data.loss(base[k], k, rows)
        near = data.near & rows[:, None]
        out[f"mmi{k}"] = dict(logLoss=round(float(new.sum()/cells.sum()), 5), changePct95=interval(new, old, cells),
                              forecastOverReference=round(float(prob[k][near].sum()/data.truth[k][near].sum()), 2))
    return out


def prepare():
    df, f, series = load()
    early = w.sequences(df, f, min_mag=3.5)
    x = np.load(DATA / "elevated_design.npz")["x"]
    x55, y48, y24 = ep.build_x55(df, f, early, x), ep.build_y48(series), next_day_counts(series)
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    sites = {**e.THAI, **e.ASEAN}
    soil = np.array([e.site_offset(*xy, grid) for xy in sites.values()])
    common = (df, f, early, series, x, sites, offsets_without_soil(sites, grid), soil,
              json.loads((ELEVATED_OUT / "context.json").read_text(encoding="utf-8"))["kernel"],
              json.loads((p.OUTPUT_DIR / "primary_model.json").read_text(encoding="utf-8")))
    parts = {"select": [], "test": []}
    for stage, a, b in folds():
        if stage == "fixed":
            continue
        train = get_ids(f.origin, a-GAP-TEN, a-GAP)
        ids = get_ids(f.origin, a, b if stage == "walk" else min(b, START-GAP))
        assert f.origin.iloc[train].max() + GAP < f.origin.iloc[ids].min()
        scores, counts = np.empty((2, len(ids), len(M)))
        for j in range(len(M)):
            scores[:, j] = ep.predict_folded(*ep.fit_logreg_folded(x55[train, j], y48[train, j]), x55[ids, j])
            counts[:, j] = fit_poisson(x55[train, j], y24[train, j], x55[ids, j])
        parts["test" if stage == "walk" else "select"].append((ids, scores, counts))
    return common, parts


def choose(data):
    """Score every model on folds 2-5; calibration for fold k uses folds before k only."""
    scored = data.fold >= 1
    base = data.probabilities(CURRENT)
    table, probs = {}, {CURRENT: base}
    for name in data.rates:
        if name != CURRENT:
            probs[name] = data.probabilities(name)
        moved = {k: np.zeros(data.truth[k].shape) for k in (3, 4)}
        for k in range(1, data.fold.max()+1):
            new = data.probabilities(name, data.fit(name, data.fold < k))
            for level in (3, 4):
                moved[level][data.fold == k] = new[level][data.fold == k]
        probs[f"{name}+cal"] = moved
    for name, prob in probs.items():
        table[name] = describe(data, prob, base, scored)
    best = min(table, key=lambda n: table[n]["mmi4"]["logLoss"])
    better = best != CURRENT and table[best]["mmi4"]["changePct95"][2] < 0
    return table, best, better, probs


def main():
    began = time.time()
    common, parts = prepare()
    data = Data(common, parts["select"])
    scored = data.fold >= 1
    perfect = data.observed[:, None, :, None] * data.q.share[:, :, None, :]
    near = data.near
    diagnosis = dict(
        countForecastOverObserved={n: round(float(data.q.counts[n].sum()/data.observed.sum()), 2)
                                   for n in ("mean_logreg_rj40", "logreg", "rj_mc40", "etas", "poisson")},
        observedCount=int(data.observed.sum()),
        withTrueCounts={f"mmi{k}": round(float(-np.expm1(-perfect[..., k-3])[near].sum()/data.truth[k][near].sum()), 2) for k in (3, 4)})
    print("diagnosis", diagnosis, flush=True)
    table, best, better, probs = choose(data)
    for name, row in table.items():
        print(f"{name:16} MMI4 {row['mmi4']}  MMI3 {row['mmi3']}")
    print("best", best, "clear gain", better, flush=True)

    # Same expected catch as today on folds 2-5, then as few alarms as possible.
    today = json.loads((p.OUTPUT_DIR / "site_alert_report.json").read_text(encoding="utf-8"))["chosen"]["soundP4"]
    gate = scored[:, None, None]
    base = data.alarms(probs[CURRENT][4] * gate, today, DELAY)
    options = [(t, data.alarms(probs[best][4] * gate, t, DELAY)) for t in np.unique(np.round(np.geomspace(.005, .5, 80), 4))]
    enough = [(float(t), r) for t, r in options if r["expectedFollowedMmi4"] >= base["expectedFollowedMmi4"]]
    threshold = max(enough)[0]
    selection = dict(current=dict(threshold=today, **base), best=dict(threshold=threshold, **dict(enough)[threshold]))
    print("alarms on select", selection, flush=True)

    test = Data(common, parts["test"])
    name, cal = best.removesuffix("+cal"), best.endswith("+cal")
    fits = data.fit(name, np.ones(data.q.n, bool)) if cal else None
    everything = np.ones(test.q.n, bool)
    old, new = test.probabilities(CURRENT), test.probabilities(name, fits)
    thai = np.array([s in e.THAI for s in test.q.sites])
    result = dict(
        current=describe(test, old, old, everything), best=describe(test, new, old, everything),
        alarms={area: {str(d): dict(v8=dict(test.q.consistent_alarms(test.q.v8, d, chosen)),
                                   current=test.alarms(old[4], today, d, chosen), best=test.alarms(new[4], threshold, d, chosen))
                       for d in (0, DELAY, 15)} for area, chosen in (("asean", None), ("thailand", thai))})
    report = dict(reference=__doc__.split("\n\n")[1].strip(), diagnosis=diagnosis, selection=table, best=best, clearGain=better,
                  calibration={str(k): v for k, v in fits.items()} if fits else None, alarmThresholds=selection,
                  testNote="This period was already used to pick V8; the shadow log is the clean confirmation.", test=result)
    (p.OUTPUT_DIR / "site_model_report.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    print("TEST", json.dumps(result, indent=1))
    print("calibration", fits, "seconds", round(time.time()-began, 1))


if __name__ == "__main__":
    with threadpool_limits(limits=4):
        main()
