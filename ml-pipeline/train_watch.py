"""Seven temporal ETAS + logistic models, time-separated policy selection and replay.

Run after 3_train_export.py. The four existing RFs remain available for comparison.
ETAS is local to each disk. Its conditional rate and direct 24h integral from
observed parents are features, not a simulation of unobserved future generations.
"""
import importlib
import json

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.special import expit
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

p = importlib.import_module("3_train_export")
MINUTES = (5, 15, 30, 60, 360, 720, 1440)
GAP = pd.Timedelta(hours=48)
YEARS = pd.DateOffset(years=2)
LOG_FEATURES = [1, 2, 6, 10, 12, 13]
FEATURES = p.FEATURE_COLUMNS + ["etas_rate_day", "etas_direct_24h"]
MAX_MISS = .05


def sequences(df, origins, min_mag=4.0):
    tree = p.cKDTree(p.latlon_to_unit_xyz(df.lat, df.lon))
    xyz = p.latlon_to_unit_xyz(origins.lat, origins.lon)
    times, mags = df.time_ms.to_numpy(), df.mag.to_numpy()
    series = []
    for i, origin in enumerate(origins.itertuples()):
        radius = p.km_to_chord(p.wells_coppersmith_aftershock_radius(origin.main_mag))
        ids = np.asarray(tree.query_ball_point(xyz[i], radius), dtype=int)
        dt = (times[ids] - origin.time_ms) / 60_000
        ids = np.sort(ids[(dt > 0) & (dt <= 2880) & (mags[ids] >= min_mag)])
        series.append((origin.main_mag, ids, (times[ids] - origin.time_ms) / 60_000, mags[ids]))
    return series


def integral(t, c, decay):
    if abs(decay - 1) < 1e-6:
        return np.log1p(t / c)
    return ((t + c)**(1-decay) - c**(1-decay)) / (1-decay)


def fit_etas(series):
    # Conditional point-process likelihood over [0, 2 days] after each mainshock.
    spans, marks, delays, parents, children = [], [], [], [], []
    n = 0
    for main, _, minutes, mags in series:
        t = np.r_[0., minutes / 1440]
        m = np.r_[main, mags] - 4.
        i, j = np.tril_indices(len(t), -1)
        spans.extend(2 - t)
        marks.extend(m)
        delays.extend(t[i] - t[j])
        parents.extend(m[j])
        children.extend(i - 1 + n)
        n += len(minutes)
    span, mark, dt, parent, child = map(np.asarray, [spans, marks, delays, parents, children])
    if n < 20:
        raise ValueError("Too few observed events for temporal ETAS")

    def nll(theta):
        mu, k, alpha, c, decay = theta
        rate = k * 10**(alpha * parent) * (dt + c)**(-decay)
        intensity = mu + np.bincount(child, weights=rate, minlength=n)
        mass = 2 * mu * len(series) + k * np.sum(10**(alpha*mark) * integral(span, c, decay))
        return mass - np.log(intensity).sum()

    result = minimize(nll, [.015, .01, .8, .03, 1.1], method="L-BFGS-B",
                      bounds=[(1e-6, 1), (1e-6, 1), (.05, 1.5), (.001, .5), (.6, 1.8)])
    if not result.success:
        raise ValueError(result.message)
    return dict(zip(["mu", "k", "alpha", "c", "decay"], result.x, strict=True))


def etas_features(seq, minute, params):
    main, _, t, m = seq
    mask = t <= minute
    ages = (minute - np.r_[0., t[mask]]) / 1440
    scale = params["k"] * 10**(params["alpha"] * (np.r_[main, m[mask]] - 4))
    mu, c, decay = params["mu"], params["c"], params["decay"]
    return [mu + np.sum(scale * (ages + c)**(-decay)),
            mu + np.sum(scale * (integral(ages+1, c, decay) - integral(ages, c, decay)))]


def fit_stage(frames, seqs, train, test):
    params = fit_etas([seqs[i] for i in train])
    models, scores, labels, samples = {}, [], [], []
    for minute in MINUTES:
        frame = frames[minute]
        ids = np.r_[train, test]
        extra = np.asarray([etas_features(seqs[i], minute, params) for i in ids])
        raw = np.column_stack([frame.iloc[ids][p.FEATURE_COLUMNS].to_numpy(float), extra])
        y = frame.y_aftershock_m4_24h.to_numpy(int)[ids]
        x = raw.copy()
        x[:, LOG_FEATURES] = np.log1p(x[:, LOG_FEATURES])
        scale = StandardScaler().fit(x[:len(train)])
        regularization = {'alpha': 2.5} if 'alpha' in LogisticRegression().get_params() else {'C': .4}
        fit = LogisticRegression(**regularization, max_iter=500).fit(scale.transform(x[:len(train)]), y[:len(train)])
        weights = fit.coef_[0] / scale.scale_
        bias = float(fit.intercept_[0] - weights @ scale.mean_)
        prob = expit(x @ weights + bias)
        models[minute] = dict(weights=weights.tolist(), bias=bias)
        scores.append(prob[len(train):])
        labels.append(y[len(train):])
        # Exercise the Worker on a few actual observation histories.
        for idx in [0, int(np.argmax(frame.iloc[train].early_as_count.to_numpy()))]:
            _, _, t, m = seqs[train[idx]]
            samples.append(dict(minute=minute, features=raw[idx, :12].tolist(),
                                parents=[[a, b] for a, b in zip(t, m) if a <= minute],
                                probability=prob[idx]))
    return dict(etas=params, models=models), np.array(scores).T, np.array(labels).T, samples


def opportunities(series, delay=0, checkpoints=MINUTES):
    """Map each unique M4+ proxy to all applicable origins and latest delivered round."""
    ids, origins, rounds, valid = [], [], [], []
    for i, (main, index, t, mags) in enumerate(series):
        later = t[mags > main + .1]
        stop = later[0] if len(later) else 2880
        valid.append(np.asarray(checkpoints) + delay < stop)
        for j, at, mag in zip(index, t, mags):
            if at >= stop and len(later):
                break
            if round(main - mag, 5) <= .1:
                continue
            ids.append(j)
            origins.append(i)
            rounds.append(np.searchsorted(checkpoints, at - delay, side="left") - 1)
    unique, codes = np.unique(ids, return_inverse=True)
    return np.array(origins, int), np.array(rounds, int), codes, len(unique), np.array(valid)


def matrix(truth, prediction):
    return {name: int(mask.sum()) for name, mask in (
        ("tn", ~truth & ~prediction), ("tp", truth & prediction),
        ("fp", ~truth & prediction), ("fn", truth & ~prediction))}


def coverage(opp, flags):
    i, j, codes, n, valid = opp
    hits = (j >= 0) & flags[i, j]
    watched = (flags & valid).any(axis=1)
    positive = np.bincount(i, minlength=len(flags)) > 0
    timely = np.bincount(i[hits], minlength=len(flags)) > 0
    # For positive origins only a watch *before* an event gets credit.
    cm = matrix(positive, timely | (watched & ~positive))
    covered = int(np.count_nonzero(np.bincount(codes[hits])))
    return dict(events=n, covered=covered, missed=n-covered, confusion=cm,
                watched=int(watched.sum()), watchedNoHit=int((watched & ~timely).sum()),
                beforeFirst=n-int(np.count_nonzero(np.bincount(codes[j >= 0]))))


def select_policy(series, scores, labels):
    """Validation only. Search a common rank in the score distribution per round.
    Minimize unnecessary watches, then round-level FP, constrained by both miss rates.
    """
    opp = opportunities(series)
    candidates = []
    for q in np.arange(0, .81, .005):
        low = np.quantile(scores, q, axis=0)
        if q == 0:
            low[:] = 0
        flags = scores >= low
        result = coverage(opp, flags)
        cm = result["confusion"]
        loss = max(result["missed"]/result["events"], cm["fn"]/(cm["tp"]+cm["fn"]))
        objective = (max(0, loss-MAX_MISS), result["watchedNoHit"], int((flags & ~labels).sum()))
        candidates.append((objective, low, result))
    _, low, result = min(candidates, key=lambda row: row[0])
    # A distinct high-confidence indicator. No sound is triggered by either threshold.
    # Alternative optimizes unique-event coverage only, never a substitute for
    # the joint target if missed sequences matter. No test data enters selection.
    def event_objective(row):
        _, _, result = row
        return (max(0, result["missed"]/result["events"]-MAX_MISS), result["watchedNoHit"])
    _, efficient, efficient_result = min(candidates, key=event_objective)
    high = []
    for j, minimum in enumerate(low):
        options = []
        for threshold in np.arange(.5, 1., .01):
            alert = scores[:, j] >= threshold
            tp = int((alert & labels[:, j]).sum())
            fp = int((alert & ~labels[:, j]).sum())
            if tp + fp >= 10 and tp >= .85*(tp + fp):
                options.append((tp, -fp, threshold))
        high.append(max(minimum, max(options)[2] if options else 1.))
    return low, np.array(high), result, efficient, efficient_result


def main():
    raw = pd.read_csv(p.RAW_CSV)
    df = raw.loc[raw.source == "USGS"].sort_values("time_ms").reset_index(drop=True)
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    tree = p.load_fault_vertex_tree(p.FAULTS_GEOJSON)
    dates = pd.to_datetime(df.time_ms, unit="ms", utc=True)
    end = (dates.max() - GAP).floor("D")
    split = end - YEARS
    val_start = split - GAP - pd.DateOffset(years=1)
    if val_start - GAP - 2*YEARS < dates.min():
        raise ValueError("Not enough history")
    frames = {}
    for minute in MINUTES:
        rows, _ = p.build_sequence_dataset(df, tree, grid, obs_hours=minute/60)
        if minute == 5:
            f = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
            origin = pd.to_datetime(f.time_ms, unit="ms", utc=True)
            history = p.local_history(df, f.assign(origin=origin))
            seqs = sequences(df, f)
        pd.testing.assert_series_equal(rows.event_id, f.event_id)
        frames[minute] = rows.join(history)

    def indices(start, stop):
        return np.flatnonzero((origin >= start) & (origin < stop))

    val = indices(val_start, split-GAP)
    train = indices(split-GAP-YEARS, split-GAP)
    test = indices(split, end)
    _, v, vy, _ = fit_stage(frames, seqs, indices(val_start-GAP-YEARS, val_start-GAP), val)
    low, high, validation, efficient, efficient_validation = select_policy([seqs[i] for i in val], v, vy.astype(bool))
    _, scores, labels, _ = fit_stage(frames, seqs, train, test)
    series = [seqs[i] for i in test]
    watch, elevated = scores >= low, (scores >= high) & (high < 1)
    report = dict(start=str(split.date()), endExclusive=str(end.date()), n=len(test), validationN=len(val),
                  validation=validation, rounds=[], delays={}, elevated=coverage(opportunities(series), elevated),
                  always=coverage(opportunities(series), np.ones_like(watch)),
                  validationAlways=coverage(opportunities([seqs[i] for i in val]), np.ones_like(v, dtype=bool)),
                  efficientValidation=efficient_validation,
                  efficient=coverage(opportunities(series), scores >= efficient))
    for delay in (0, 1, 5, 10, 15, 30, 60):
        report["delays"][delay] = coverage(opportunities(series, delay), watch)
    for j, minute in enumerate(MINUTES):
        truth = labels[:, j].astype(bool)
        report["rounds"].append(dict(minute=minute, low=low[j], high=high[j], efficient=efficient[j],
            watch=matrix(truth, watch[:, j]), elevated=matrix(truth, elevated[:, j]),
            brier=float(np.mean((truth - scores[:, j])**2))))
    model, _, _, samples = fit_stage(frames, seqs, test, np.array([], int))
    model.update(minutes=list(MINUTES), features=FEATURES, logFeatures=LOG_FEATURES,
                 low=low.tolist(), high=high.tolist())
    for name, data in [("watch_model", model), ("watch_report", report), ("watch_samples", samples)]:
        text = json.dumps(data, allow_nan=False, indent=2)
        (p.OUTPUT_DIR / f"{name}.json").write_text(text, encoding="utf-8")
        if name != "watch_samples":
            (p.BACKEND_MODEL_DIR / f"{name}.json").write_text(text, encoding="utf-8")
    print("Validation", validation, "Efficient validation", efficient_validation)
    print("Alternative", report["efficient"])
    print("Evaluation", report["delays"][0], "Elevated", report["elevated"])
    print("With delay", report["delays"][5])
    print("ETAS", model["etas"])


if __name__ == "__main__":
    main()
