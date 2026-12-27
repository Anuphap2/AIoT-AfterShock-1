"""Candidate v2 of the aftershock alarm: a corrected question, and a model trained on it.

Today's label counts an aftershock only inside the rupture radius, which is 15 km for every M4.8-5.7
mainshock, and only if it is smaller than the mainshock. Catalogue rings show the excess of M4+ events
continues well past 15 km, and location errors are of the same order. Label v2 is what a reader takes
the warning to mean: another M4+ earthquake, of any size, within 30 km (or the rupture radius if that
is larger) during the 48 h after the mainshock.

Walk-forward over ten test years. Models see only earlier years; alarm levels come only from earlier
out-of-time scores: the most recall that kept precision >= 75%, the precision of the current policy.
Today's alarms (policy V8) are scored on both labels, so the gain from the label and the gain from the
model can be told apart. Offline only: nothing in the backend is written.
"""
import json
import sys
import time

import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from lightgbm import LGBMClassifier
from sklearn.metrics import roc_auc_score

import eval_ten_year_backtest as ten
import export_primary as ep
import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES
from elevated_fit import TEN, get_ids
from eval_policy_upgrade import apply_dynamic_latch, count_sub_events_at_checkpoints

p = ep.p
RADIUS_KM, MIN_PRECISION, DELAY_MIN = 30., .75, 11.
FIRST_YEAR, YEARS, CONFIRM = 11, 10, 3
LEVELS = np.arange(.2, .9, .01)
NEVER = 1e9


def nearby(df, f):
    """Per mainshock: minutes from origin, magnitude and distance of M3.5+ events, two years back to 48 h on."""
    tree = p.cKDTree(p.latlon_to_unit_xyz(df.lat, df.lon))
    centre = p.latlon_to_unit_xyz(f.lat, f.lon)
    times, mags = df.time_ms.to_numpy(float), df.mag.to_numpy()
    out = []
    for i, (t0, mag) in enumerate(zip(f.time_ms, f.main_mag)):
        r = max(RADIUS_KM, p.wells_coppersmith_aftershock_radius(mag))
        k = np.asarray(tree.query_ball_point(centre[i], p.km_to_chord(r)), int)
        t = (times[k] - t0) / 60_000
        keep = (t > -730*1440) & (t <= 2880) & (t != 0) & (mags[k] >= 3.5)
        k, t = k[keep], t[keep]
        order = np.argsort(t)
        out.append((t[order], mags[k][order]))
    return out


def followers(events):
    return [t[(t > 0) & (m >= 4)] for t, m in events]


def labels(times):
    return np.array([[bool((t > minute).any()) for minute in MINUTES] for t in times])


def extra_features(events, main_mag):
    """What is known at each round inside the wider circle. Uses nothing after the round."""
    x = np.zeros((len(events), len(MINUTES), 10))
    for i, (t, m) in enumerate(events):
        past = t < 0
        fixed = [np.log1p((past & (t >= -d*1440)).sum()) for d in (1, 7, 30, 365)]
        fixed.append(m[past & (t >= -7*1440)].max(initial=0))
        for j, minute in enumerate(MINUTES):
            seen = (t > 0) & (t <= minute)
            last = minute - t[seen].max() if seen.any() else minute
            x[i, j] = [*fixed, np.log1p(seen.sum()), np.log1p((seen & (m >= 4)).sum()), np.log1p((seen & (m >= 4.5)).sum()),
                       m[seen].max(initial=0) - main_mag[i], np.log1p(last)]
    return x


def fit_predict(name, x, y, target):
    if name == "logreg":
        return ep.predict_folded(*ep.fit_logreg_folded(x, y), target)
    model = LGBMClassifier(n_estimators=350, learning_rate=.02, num_leaves=7, min_child_samples=40, subsample=.7,
                           subsample_freq=1, colsample_bytree=.4, reg_lambda=10, n_jobs=1, verbose=-1, random_state=7)
    return model.fit(x, y).predict_proba(target)[:, 1]


def first_alarm(flags):
    """Minute of the first alarm, NEVER when there is none."""
    return np.where(flags.any(1), np.asarray(MINUTES)[flags.argmax(1)], NEVER)


def matrix(first, times, ids, delay=0.):
    """Sequence-level counts. A hit needs an event after the alarm; late alarms are misses."""
    tp = fp = fn = tn = 0
    for i in ids:
        fired = first[i] < NEVER
        if len(times[i]):
            hit = fired and bool((times[i] > first[i] + delay).any())
            tp, fn = tp + hit, fn + (not hit)
        else:
            fp, tn = fp + fired, tn + (not fired)
    return dict(tp=int(tp), fp=int(fp), fn=int(fn), tn=int(tn))


def rates(m):
    tp, fp, fn, tn = (m[k] for k in ("tp", "fp", "fn", "tn"))
    mcc = (tp*tn - fp*fn) / max(1., np.sqrt(float(tp+fp)*(tp+fn)*(tn+fp)*(tn+fn)))
    return dict(m, precision=round(tp/max(1, tp+fp), 3), recall=round(tp/max(1, tp+fn), 3),
                f1=round(2*tp/max(1, 2*tp+fp+fn), 3), mcc=round(mcc, 3))


def add(a, b):
    return {k: a.get(k, 0) + b[k] for k in b}


def choose(scores, times, ids, goal, precision=MIN_PRECISION):
    """Level with the best F1, or with the most hits among those that kept `precision`."""
    best = None
    for level in LEVELS:
        r = rates(matrix(first_alarm(scores >= level), times, ids))
        key = r["f1"] if goal == "f1" else (r["tp"] if r["precision"] >= precision else r["precision"] - 1)
        if best is None or key > best[0]:
            best = (key, float(level))
    return best[1]


def policy_v8(f, scores, sub, low, high):
    mag, depth = f.main_mag.to_numpy(), f.depth_km.to_numpy()
    likely = scores >= high
    likely[mag < 5.3] &= sub[mag < 5.3] >= 1
    now = ((mag >= 5.8) & (depth < 40))[:, None] | likely
    return apply_dynamic_latch(now, (scores >= low) & ~now & (sub >= 2), MINUTES)


def dataset():
    df, f, series = ten.load()
    early = w.sequences(df, f, min_mag=3.5)
    saved = np.load(DATA / "elevated_design.npz")
    np.testing.assert_array_equal(saved["ids"], f.event_id.to_numpy(str))
    temporal, kernel, places, _ = ten.fit_etas_before(df, f, series, ten.etas_cutoff(END - pd.DateOffset(years=YEARS)))
    x = ep.build_x55(df, f, early, ten.replace_etas(saved["x"], series, places, temporal, kernel))
    return df, f, series, early, x


def main():
    began = time.time()
    df, f, series, early, x = dataset()
    events = nearby(df, f)
    times = dict(v2=followers(events))
    y = dict(v1=ep.build_y48(series), v2=labels(times["v2"]))
    wide = np.concatenate([x, extra_features(events, f.main_mag.to_numpy())], 2)
    starts = [END - pd.DateOffset(years=k) for k in range(FIRST_YEAR, 0, -1)]
    year = np.full(len(f), -1)
    for k, a in enumerate(starts):
        year[get_ids(f.origin, a, a + pd.DateOffset(years=1))] = k
    plans = {"current model": ("logreg", x, "v1", True), "v2 logreg": ("logreg", wide, "v2", False),
             "v2 trees, old inputs": ("trees", x, "v2", False), "v2 trees": ("trees", wide, "v2", False)}

    def job(name, k, j):
        kind, z, label, last_ten = plans[name]
        a = starts[k]
        begin = max(f.origin.min(), a - GAP - TEN) if last_ten else f.origin.min()
        train, test = get_ids(f.origin, begin, a - GAP), np.flatnonzero(year == k)
        return name, j, test, fit_predict(kind, z[train, j], y[label][train, j].astype(int), z[test, j])

    scores = {name: np.zeros((len(f), len(MINUTES))) for name in plans}
    for name, j, test, s in Parallel(6)(delayed(job)(n, k, j) for n in plans for k in range(len(starts)) for j in range(len(MINUTES))):
        scores[name][test, j] = s
    v2 = scores["v2 blend"] = (scores["v2 logreg"] + scores["v2 trees"]) / 2
    sub = count_sub_events_at_checkpoints(early, MINUTES)
    total, chosen, official = {}, {}, {}
    v8_first = np.full(len(f), NEVER)

    def record(name, k, first, label, ids):
        for part in ("all", "last3" if k > YEARS - CONFIRM else "first7"):
            for delay in (0., DELAY_MIN):
                key = (name, label, part, delay)
                total[key] = add(total.get(key, {}), matrix(first, times[label], ids, delay))
        for low, high in ((4.8, 5.3), (5.3, 5.8), (5.8, 10)):
            pick = ids[(f.main_mag.to_numpy()[ids] >= low-.001) & (f.main_mag.to_numpy()[ids] < high-.001)]
            key = (name, label, f"M{low}", 0.)
            total[key] = add(total.get(key, {}), matrix(first, times[label], pick))

    for k in range(1, YEARS+1):
        test = np.flatnonzero(year == k)
        past = np.flatnonzero((year >= 0) & (year < k) & (f.origin < starts[k] - GAP).to_numpy())
        # Exactly the validation year and model of eval_ten_year_backtest.
        val_a = starts[k] - GAP - pd.DateOffset(years=1)
        recent = get_ids(f.origin, val_a, starts[k] - GAP)
        train = get_ids(f.origin, max(f.origin.min(), val_a - GAP - TEN), val_a - GAP)
        held = np.column_stack([fit_predict("logreg", x[train, j], y["v1"][train, j], x[recent, j]) for j in range(len(MINUTES))])
        s = scores["current model"]
        low, high = ep.select_thresholds([series[i] for i in recent], held, y["v1"][recent])
        first = first_alarm(policy_v8(f, s, sub, low, high))
        flags = policy_v8(f, s, sub, low, high)
        official = add(official, w.coverage(w.opportunities([series[i] for i in test], 0, MINUTES), flags[test])["confusion"])
        record("today (V8)", k, first, "v2", test)
        v8_first[test] = first[test]
        for name in ("v2 logreg", "v2 trees, old inputs", "v2 trees", "v2 blend"):
            for goal in ("p75", "f1"):
                level = choose(scores[name], times["v2"], past, goal)
                chosen.setdefault(f"{name} {goal}", []).append(round(level, 2))
                record(f"{name} {goal}", k, first_alarm(scores[name] >= level), "v2", test)
        record("rule: M5.3+ always", k, np.where(f.main_mag >= 5.299, 1., NEVER), "v2", test)
    tested = year >= 1
    quality = {name: dict(auc=round(roc_auc_score(y["v2"][tested, 0], s[tested, 0]), 3),
                          ece=round(ep.compute_ece(s[tested].ravel(), y["v2"][tested].ravel().astype(float)), 4))
               for name, s in scores.items()}
    published = json.loads((p.OUTPUT_DIR / "ten_year_backtest_report.json").read_text(encoding="utf-8"))["policyV8_10y"]
    assert all(official[k] == published[k] for k in official), (official, published)
    ids = np.flatnonzero(tested)
    # Hindsight levels, used only to compare the two models at equal numbers of false alarms.
    same_fp = {}
    for name in ("current model", "v2 logreg", "v2 trees"):
        curve = [matrix(first_alarm(scores[name] >= level), times["v2"], ids) for level in np.arange(.1, .99, .01)]
        same_fp[name] = {str(limit): max(m["tp"] for m in curve if m["fp"] <= limit) for limit in (100, 233)}
    chance = float(np.mean([((t >= -12*1440) & (t < -10*1440) & (m >= 4)).any() for t, m in (events[i] for i in ids)]))
    report = dict(todayOwnLabel=rates(official), hitsAtEqualFalseAlarms=same_fp, positiveRate=round(float(np.mean([len(times["v2"][i]) > 0 for i in ids])), 3),
                  chanceRate10DaysBefore=round(chance, 3), testYears=YEARS, n=int(tested.sum()), radiusKm=RADIUS_KM, minPrecision=MIN_PRECISION, quality=quality, levels=chosen,
                  rows=[dict(name=n, label=l, part=q, delayMin=d, **rates(m)) for (n, l, q, d), m in total.items()])
    (p.OUTPUT_DIR / "matrix_v2_report.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    print({k: v for k, v in report.items() if k not in ("rows", "levels")})
    for r in report["rows"]:
        if r["part"] in ("all", "last3") and r["name"] in ("today (V8)", "v2 logreg p75", "v2 logreg f1"):
            print(f"{r['name']:26} {r['label']} {r['part']:6} +{r['delayMin']:.0f}m TP {r['tp']:4} FP {r['fp']:4} FN {r['fn']:4} TN {r['tn']:4} P {r['precision']:.3f} R {r['recall']:.3f} F1 {r['f1']:.3f} MCC {r['mcc']:.3f}")
    print(chosen, round(time.time()-began), "s")


if __name__ == "__main__":
    sys.exit(main())
