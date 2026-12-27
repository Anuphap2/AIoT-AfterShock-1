"""Choose and test the "will it reach us?" aftershock alert.

Everything is selected on Dec 2019 - Dec 2024 (walk-forward, 10-year training windows) over all
ASEAN sites. Dec 2024 - Dec 2026 is opened once with the frozen choice. That later period was
already used when V8 was picked, so the clean confirmation is the live shadow log.

Reference shaking is the median Allen et al. (2012) MMI of catalogued M>=4 aftershocks,
not instrument or felt-report data. Units: one alarm per site and sequence; one felt event per
site and aftershock.

The forecast includes the equation's scatter and the median reference does not, so forecast and
reference totals differ even for a perfect forecast. "Consistent" figures give each catalogued
aftershock the same scatter as the forecast. They still are not measured shaking.

The Worker file site_alert.json is only written with --write-worker.
"""
import json
import sys
import time

import numpy as np
from threadpoolctl import threadpool_limits

import eval_policy_upgrade as policy
import export_primary as ep
import site_hazard as sh
import train_watch as w
from elevated_data import DATA, GAP, MINUTES, OUT as ELEVATED_OUT, START
from elevated_design import load
from elevated_fit import TEN, folds, get_ids

p = ep.p
M = np.array(MINUTES)
DELAYS = (0, 3, 8, 15)
SELECT_DELAY = 8  # median receipt delay measured in production (489 s)
MIN_EVENTS_KEPT = .90  # silent watch must precede at least this share of MMI>=3 events

THAI = {
    "Bangkok": (13.7563, 100.5018), "Chiang Mai": (18.7883, 98.9853), "Chiang Rai": (19.9105, 99.8406),
    "Mae Hong Son": (19.302, 97.9654), "Lampang": (18.2888, 99.4908), "Phayao": (19.1665, 99.9019),
    "Nan": (18.7756, 100.773), "Phrae": (18.1446, 100.1403), "Uttaradit": (17.62, 100.0993),
    "Tak": (16.884, 99.1259), "Mae Sot": (16.7131, 98.5747), "Phitsanulok": (16.8211, 100.2659),
    "Kanchanaburi": (14.0228, 99.5328), "Nakhon Sawan": (15.7047, 100.1372), "Loei": (17.486, 101.7223),
    "Udon Thani": (17.4138, 102.7872), "Khon Kaen": (16.4322, 102.8236), "Nakhon Ratchasima": (14.9799, 102.0977),
    "Ubon Ratchathani": (15.2448, 104.8473), "Rayong": (12.6814, 101.2816), "Prachuap": (11.8126, 99.7957),
    "Ranong": (9.9529, 98.6085), "Phuket": (7.8804, 98.3923), "Krabi": (8.0863, 98.9063),
    "Hat Yai": (7.0086, 100.4747),
}
ASEAN = {
    "Mandalay": (21.9588, 96.0891), "Naypyidaw": (19.7633, 96.0785), "Yangon": (16.8409, 96.1735),
    "Sittwe": (20.1528, 92.8677), "Myitkyina": (25.3833, 97.4), "Vientiane": (17.9757, 102.6331),
    "Luang Prabang": (19.8833, 102.1347), "Hanoi": (21.0278, 105.8342), "Dien Bien": (21.386, 103.023),
    "Ho Chi Minh": (10.8231, 106.6297), "Phnom Penh": (11.5564, 104.9282), "Kuala Lumpur": (3.139, 101.6869),
    "Penang": (5.4141, 100.3288), "Singapore": (1.3521, 103.8198), "Kota Kinabalu": (5.9804, 116.0735),
    "Manila": (14.5995, 120.9842), "Baguio": (16.4023, 120.596), "Laoag": (18.1978, 120.5936),
    "Legazpi": (13.1391, 123.7438), "Cebu": (10.3157, 123.8854), "Tacloban": (11.2433, 125.0039),
    "Surigao": (9.7571, 125.5138), "Davao": (7.1907, 125.4553), "General Santos": (6.1164, 125.1716),
    "Banda Aceh": (5.5483, 95.3238), "Medan": (3.5952, 98.6722), "Padang": (-.9471, 100.4172),
    "Bengkulu": (-3.8004, 102.2655), "Jakarta": (-6.2088, 106.8456), "Yogyakarta": (-7.7956, 110.3695),
    "Mataram": (-8.5833, 116.1167), "Kupang": (-10.1772, 123.607), "Palu": (-.9003, 119.878),
    "Manado": (1.4748, 124.8421), "Ternate": (.7906, 127.3842), "Ambon": (-3.6954, 128.1814),
    "Sorong": (-.8762, 131.2558),
}


def distance(lat, lon, lats, lons):
    a, b, y, x = map(np.radians, (lat, lon, lats, lons))
    h = np.sin((y-a)/2)**2 + np.cos(a)*np.cos(y)*np.sin((x-b)/2)**2
    return 12742 * np.arcsin(np.minimum(1, np.sqrt(h)))


def site_offset(lat, lon, grid):
    """Same soil and Bangkok-basin terms as lookupVs30AndBasin in the Worker."""
    row = min(grid["rows"]-1, max(0, int((lat-grid["latMin"])//grid["step"])))
    col = min(grid["cols"]-1, max(0, int((lon-grid["lonMin"])//grid["step"])))
    vs30 = grid["values"][row*grid["cols"]+col]
    amp = round(float(np.clip(.72*np.log10(600/max(150, vs30)), -.25, .65)), 2)
    box = grid["bangkokBasinBox"]
    inside = box["latMin"] <= lat <= box["latMax"] and box["lonMin"] <= lon <= box["lonMax"]
    return amp + (box["mmiOffset"] if inside else 0)


def forecast_counts(f, early, ids, scores):
    """Candidate expected M>=4 counts in the next 24 h, per origin and checkpoint."""
    names = ("rj_mc35", "rj_mc40", "rj_mc45", "logreg", "max_logreg_rj40", "mean_logreg_rj40")
    out = {n: np.empty((len(ids), len(M))) for n in names}
    for k, i in enumerate(ids):
        main, _, t, mags = early[i]
        q = p.DEFAULT_RJ_SUBDUCTION if f.is_subduction.iloc[i] else p.DEFAULT_RJ_CRUSTAL
        omori = lambda a, b: p.rj_expected_count(main, 4, a, b, q["a"], q["b"], q["p"], q["c"])
        for j, minute in enumerate(M):
            day = minute / 1440
            for mc, name in ((3.5, names[0]), (4., names[1]), (4.5, names[2])):
                n = int(((t <= minute) & (mags >= mc)).sum())
                a = p.bayesian_posterior_a(main, mc, day, n, q)
                out[name][k, j] = p.rj_expected_count(main, 4, day, day+1, a, q["b"], q["p"], q["c"])
            # p48 covers what is left of origin+48 h; Omori decay gives the share in the next 24 h.
            out["logreg"][k, j] = -np.log1p(-min(.999, scores[k, j])) * omori(day, day+1) / omori(day, 2)
    out[names[4]] = np.maximum(out["logreg"], out["rj_mc40"])
    out[names[5]] = .5 * (out["logreg"] + out["rj_mc40"])
    return out


class Period:
    """One evaluation period with everything needed to replay alarms at every site."""

    def __init__(self, df, f, early, series, ids, scores, sites, offsets, kernel, primary):
        self.sites, self.ids, self.n = sites, ids, len(ids)
        self.years = (f.origin.iloc[ids].max() - f.origin.iloc[ids].min()).days / 365.25
        self.counts = forecast_counts(f, early, ids, scores)
        lat, lon, depth, mag = (df[c].to_numpy() for c in ("lat", "lon", "depth", "mag"))
        where = np.array(list(sites.values()))
        main, zs = f.main_mag.to_numpy()[ids], f.depth_km.to_numpy()[ids]
        self.main_mmi = np.empty((self.n, len(sites)))
        self.dist = np.empty_like(self.main_mmi)
        self.share = np.empty((self.n, len(sites), 2))
        self.stop = np.full(self.n, 2880.)
        rows, chances = [], []
        for k, i in enumerate(ids):
            self.dist[k] = distance(f.lat.iloc[i], f.lon.iloc[i], where[:, 0], where[:, 1])
            self.main_mmi[k] = sh.median_mmi(main[k], np.hypot(self.dist[k], zs[k]), offsets)
            self.share[k] = sh.site_shares(main[k], zs[k], self.dist[k], offsets, kernel)
            _, index, t, mags = series[i]
            bigger = t[mags > main[k] + .1]
            if len(bigger):
                self.stop[k] = bigger[0]
            for e, at in zip(index, t):
                if at > self.stop[k]:
                    break
                r_hyp = np.hypot(distance(lat[e], lon[e], where[:, 0], where[:, 1]), depth[e])
                mmi = sh.median_mmi(mag[e], r_hyp, offsets)
                chances.append((k, at, sh.upper_tail((np.array([[3.], [4.]]) - mmi) / sh.mmi_sigma(r_hyp))))
                rows += [(k, s, e, at, mmi[s]) for s in np.flatnonzero(mmi >= 3)]
        self.events = np.array(rows).reshape(-1, 5)
        # One row per aftershock: sequence, minute, and P(MMI >= 3 or 4) at every site.
        self.chance_seq = np.array([c[0] for c in chances], int)
        self.chance_at = np.array([c[1] for c in chances], float)
        self.chance = np.array([c[2] for c in chances]).reshape(-1, 2, len(sites))
        sub = policy.count_sub_events_at_checkpoints([early[i] for i in ids], MINUTES)
        low, high = np.array(primary["low"]), np.array(primary["high"])
        safe = np.repeat(((main >= 5.8) & (zs < 40))[:, None], len(M), 1)
        likely = scores >= high
        likely[main < 5.3] &= sub[main < 5.3] >= 1
        v8 = policy.apply_dynamic_latch(safe | likely, (scores >= low) & ~(safe | likely) & (sub >= 2), MINUTES)
        near = (self.dist <= 300) | (self.main_mmi >= 3)
        self.raw_v8, self.main, self.depth = v8, main, zs
        self.v8 = v8[:, None, :] & near[:, :, None]

    def probability(self, name, level):
        return sh.probability(self.counts[name][:, None, :], self.share[:, :, level, None])

    def first(self, flags, delay):
        """Minute at which each site first hears about each sequence, inf if never."""
        ready = M + delay
        valid = flags & (ready < self.stop[:, None])[:, None, :]
        return np.where(valid.any(-1), ready[valid.argmax(-1)], np.inf)

    def score(self, flags, delay, sites=None):
        chosen = np.ones(len(self.sites), bool) if sites is None else sites
        first = self.first(flags, delay)
        k, s, e = (self.events[:, c].astype(int) for c in range(3))
        at, mmi = self.events[:, 3], self.events[:, 4]
        after = at > first[k, s]
        out = dict(alarms=int(np.isfinite(first[:, chosen]).sum()))
        out["alarmsPerSiteYear"] = round(float(out["alarms"] / chosen.sum() / self.years), 3)
        # Sites share earthquakes, so this is the real sample size behind the felt counts.
        out["feltSequences"] = len(np.unique(k[chosen[s]]))
        for level in (3, 4):
            use = chosen[s] & (mmi >= level)
            hit = np.zeros(first.shape, bool)
            hit[k[use & after], s[use & after]] = True
            out[f"alarmsFollowedByMmi{level}"] = int(hit.sum())
            key = s.astype(np.int64) * 10**7 + e
            events = np.unique(key[use])
            out[f"eventsMmi{level}"] = len(events)
            out[f"missedMmi{level}"] = len(events) - len(np.unique(key[use & after]))
        return out

    def any_reach(self, level, use):
        """P(at least one selected aftershock reaches the level), per sequence and site.

        `use` selects aftershocks, with shape (aftershocks,) or (aftershocks, sites)."""
        use = np.broadcast_to(np.asarray(use).reshape(len(self.chance_at), -1), (len(self.chance_at), len(self.sites)))
        quiet = np.zeros((self.n, len(self.sites)))
        np.add.at(quiet, self.chance_seq, np.log1p(-np.minimum(self.chance[:, level-3], 1-1e-12)) * use)
        return -np.expm1(quiet)

    def consistent_alarms(self, flags, delay, sites=None):
        """Alarms and the number expected to be followed by MMI >= 3 or 4, scatter included."""
        chosen = np.ones(len(self.sites), bool) if sites is None else sites
        first = self.first(flags, delay)
        after = self.chance_at[:, None] > first[self.chance_seq]
        told = np.isfinite(first) & chosen
        return dict(alarms=int(told.sum()), **{f"expectedFollowedMmi{k}": round(float(self.any_reach(k, after)[told].sum()), 1)
                                               for k in (3, 4)})

    def consistent_calibration(self, name, level, sites=None):
        """Expected proper scores when the reference carries the same scatter as the forecast."""
        near = (self.dist <= 500) & (True if sites is None else sites)
        prob = np.clip(self.probability(name, level - 3)[near], 1e-9, 1-1e-9)
        truth = np.stack([self.any_reach(level, (self.chance_at > m) & (self.chance_at <= m + 1440))[near] for m in M], -1)
        return dict(predicted=float(prob.sum()), expected=float(truth.sum()),
                    brier=float(np.mean(prob**2 * (1-truth) + (1-prob)**2 * truth)),
                    logLoss=float(-np.mean(truth*np.log(prob) + (1-truth)*np.log1p(-prob))))

    def calibration(self, name, level):
        """Checkpoint-level proper scores against a felt event in the next 24 h."""
        prob = self.probability(name, level - 3)
        truth = np.zeros(prob.shape, bool)
        k, s, at, mmi = self.events[:, 0].astype(int), self.events[:, 1].astype(int), self.events[:, 3], self.events[:, 4]
        use = mmi >= level
        for j, minute in enumerate(M):
            z = use & (at > minute) & (at <= minute + 1440)
            truth[k[z], s[z], j] = True
        near = self.dist <= 500
        q, y = np.clip(prob[near], 1e-9, 1-1e-9), truth[near]
        return dict(predicted=float(q.sum()), observed=int(y.sum()), brier=float(np.mean((q-y)**2)),
                    logLoss=float(-np.mean(np.where(y, np.log(q), np.log1p(-q)))))


def pareto(period, name, level, delay):
    prob = period.probability(name, level - 3)
    grid = np.unique(np.round(np.geomspace(.0005, .6, 90), 4))
    return [(float(t), period.score(prob >= t, delay)) for t in grid]


def bootstrap(period, new, old, delay, sites, seed=0, draws=1000):
    """Resample sequences, because sites share the same earthquake."""
    a, b = (np.isfinite(period.first(x, delay))[:, sites].sum(1) for x in (new, old))
    pick = np.random.default_rng(seed).integers(0, period.n, (draws, period.n))
    ratio = a[pick].sum(1) / np.maximum(1, b[pick].sum(1))
    return np.percentile(ratio, [2.5, 97.5]).round(3).tolist()


def timely_precision(period, series, delay):
    """Share of V8 sequence alarms followed by a strictly smaller M>=4 within origin+48 h.

    Counting stops at a larger event, which starts a new sequence."""
    main = np.array([series[i][0] for i in period.ids])
    fires = period.raw_v8 & ((M + delay)[None, :] < period.stop[:, None])
    alarm = np.flatnonzero(fires.any(1))
    hit = 0
    for k in alarm:
        _, _, t, mags = series[period.ids[k]]
        at = M[fires[k].argmax()] + delay
        hit += bool(np.any((t > at) & (t <= 2880) & (t < period.stop[k]) & (mags >= 4) & (mags < main[k] - .1)))
    return dict(alarms=len(alarm), followed=hit, precision=round(hit/len(alarm), 4))


def parity_samples(period, sites, offsets, kernel):
    """Inputs and outputs that the Worker must reproduce to 1e-6."""
    rows = []
    for k in np.linspace(0, period.n-1, 12).astype(int):
        for s in np.argsort(period.dist[k])[[0, 3, 30]]:
            rows.append(dict(mag=float(period.main[k]), depth=float(period.depth[k]), dist=float(period.dist[k, s]),
                             offset=float(offsets[s]), shares=period.share[k, s].tolist()))
    counts = []
    for sub in (False, True):
        q = p.DEFAULT_RJ_SUBDUCTION if sub else p.DEFAULT_RJ_CRUSTAL
        for minute, p48, n in ((1, .1, 0), (60, .45, 2), (1440, .8, 9)):
            counts.append(dict(mag=5.7, subduction=sub, minute=minute, p48=p48, n=n,
                               expected=expected_count(5.7, minute, p48, n, q)))
    return dict(shares=rows, counts=counts)


def expected_count(main, minute, p48, n, q):
    """The selected count model, written out once for the Worker (mean_logreg_rj40)."""
    day = minute / 1440
    omori = lambda a, b, prod: p.rj_expected_count(main, 4, a, b, prod, q["b"], q["p"], q["c"])
    a = p.bayesian_posterior_a(main, 4., day, n, q)
    return .5 * (-np.log1p(-min(.999, p48)) * omori(day, day+1, q["a"]) / omori(day, 2, q["a"]) + omori(day, day+1, a))


def main():
    began = time.time()
    df, f, series = load()
    early = w.sequences(df, f, min_mag=3.5)
    x = ep.build_x55(df, f, early, np.load(DATA / "elevated_design.npz")["x"])
    y = ep.build_y48(series)
    batches = {"select": [], "test": []}
    for stage, a, b in folds():
        if stage == "fixed":
            continue
        train = get_ids(f.origin, a-GAP-TEN, a-GAP)
        ids = get_ids(f.origin, a, b if stage == "walk" else min(b, START-GAP))
        scores = np.empty((len(ids), len(M)))
        for j in range(len(M)):
            scores[:, j] = ep.predict_folded(*ep.fit_logreg_folded(x[train, j], y[train, j]), x[ids, j])
        batches["test" if stage == "walk" else "select"].append((ids, scores))
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    kernel = json.loads((ELEVATED_OUT / "context.json").read_text(encoding="utf-8"))["kernel"]
    primary = json.loads((p.OUTPUT_DIR / "primary_model.json").read_text(encoding="utf-8"))
    sites = {**THAI, **ASEAN}
    offsets = np.array([site_offset(*xy, grid) for xy in sites.values()])
    thai = np.array([name in THAI for name in sites])

    def period(key):
        ids = np.concatenate([i for i, _ in batches[key]])
        return Period(df, f, early, series, ids, np.vstack([s for _, s in batches[key]]),
                      sites, offsets, kernel, primary)

    select = period("select")
    calibration = {n: {str(k): select.calibration(n, k) for k in (3, 4)} for n in select.counts}
    # Proper score first, thresholds second.
    model = min(calibration, key=lambda n: calibration[n]["4"]["logLoss"])
    base = select.score(select.v8, SELECT_DELAY)
    sound_front = pareto(select, model, 4, SELECT_DELAY)
    ok = [(t, r) for t, r in sound_front if r["missedMmi4"] <= base["missedMmi4"]]
    t_sound = min(ok, key=lambda v: (v[1]["alarms"], v[1]["missedMmi4"]))[0] if ok else None
    watch_front = pareto(select, model, 3, SELECT_DELAY)
    reachable = select.score(np.ones_like(select.v8), SELECT_DELAY)
    limit = reachable["missedMmi3"] + (1-MIN_EVENTS_KEPT) * (reachable["eventsMmi3"]-reachable["missedMmi3"])
    t_watch = max(t for t, r in watch_front if r["missedMmi3"] <= limit)
    if t_sound is None:
        raise SystemExit("No threshold matches V8 coverage before Dec 2024; keep V8.")

    test = period("test")

    def compare(q):
        new = q.probability(model, 1) >= t_sound
        watch = (q.probability(model, 0) >= t_watch) | new
        rows = {}
        for area, chosen in (("asean", np.ones(len(sites), bool)), ("thailand", thai)):
            rows[area] = dict(alarmRatio95=bootstrap(q, new, q.v8, SELECT_DELAY, chosen), delays={
                str(d): dict(v8=q.score(q.v8, d, chosen), site=q.score(new, d, chosen), watch=q.score(watch, d, chosen))
                for d in DELAYS}, consistent={str(d): dict(v8=q.consistent_alarms(q.v8, d, chosen),
                                                           site=q.consistent_alarms(new, d, chosen)) for d in DELAYS})
        return rows

    report = dict(
        reference="Modelled median MMI (Allen et al. 2012) of catalogued M>=4 aftershocks; not measured shaking",
        selection=dict(n=select.n, years=round(select.years, 2), delayMinutes=SELECT_DELAY, calibration=calibration,
                       bestReachable=reachable, soundFrontier=[dict(threshold=t, **r) for t, r in sound_front], result=compare(select)),
        chosen=dict(countModel=model, soundP4=t_sound, watchP3=t_watch, bValue=sh.B_VALUE, magMax=sh.MAG_MAX),
        test=dict(n=test.n, years=round(test.years, 2), calibration={str(k): test.calibration(model, k) for k in (3, 4)},
                  consistentCalibration={area: {str(k): test.consistent_calibration(model, k, chosen) for k in (3, 4)}
                                         for area, chosen in (("asean", None), ("thailand", thai))},
                  result=compare(test)),
        sites=dict(thailand=len(THAI), asean=len(ASEAN)),
    )
    (p.OUTPUT_DIR / "site_alert_report.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    if model != "mean_logreg_rj40":
        raise SystemExit("Count model changed: update expected_count() and siteHazard.ts together.")
    timely = timely_precision(test, series, 0)
    (p.OUTPUT_DIR / "site_hazard_samples.json").write_text(
        json.dumps(parity_samples(test, sites, offsets, kernel), allow_nan=False)+"\n", encoding="utf-8")
    brief = {area: dict(alarmRatio95=r["alarmRatio95"], v8=r["delays"][str(SELECT_DELAY)]["v8"],
                        site=r["delays"][str(SELECT_DELAY)]["site"]) for area, r in report["test"]["result"].items()}
    worker = dict(soundP4=t_sound, watchP3=t_watch, delayMinutes=SELECT_DELAY,
                  sites=[dict(name=n, lat=a, lon=b, region="th" if n in THAI else "asean") for n, (a, b) in sites.items()],
                  v8Timely=timely, testPeriod=dict(n=test.n, years=round(test.years, 2)), test=brief)
    if "--write-worker" in sys.argv[1:]:
        (p.BACKEND_MODEL_DIR / "site_alert.json").write_text(json.dumps(worker, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    print("timely", timely)
    for n, c in calibration.items():
        print(n, {k: {a: round(b, 5) for a, b in v.items()} for k, v in c.items()})
    print("reachable", reachable)
    print("chosen", report["chosen"], "test calibration", report["test"]["calibration"])
    for name, rows in (("SELECT", report["selection"]["result"]), ("TEST", report["test"]["result"])):
        for area, r in rows.items():
            print(name, area, "alarm ratio 95%", r["alarmRatio95"])
            for d in ("0", "8", "15"):
                for kind, v in r["delays"][d].items():
                    print("  delay", d, kind, v)
    print("seconds", round(time.time()-began, 1))


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        main()
