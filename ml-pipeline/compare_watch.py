"""Fixed-cutoff retrospective comparison. No live model or API files are written."""
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

import audit_fixed_fp as audit
import spatial_etas as spatial
import train_watch as w

OUT = Path(__file__).parent / "output" / "comparison"
KINDS = ("logistic", "xgb", "lgb")
NAMES = ("baseline", "depth", "spatial", *KINDS, *("regional_" + k for k in KINDS),
         "mean", "rf_compact", "rf_full")
RF_PARAMS = dict(n_estimators=300, min_samples_leaf=5, max_features="sqrt", random_state=42)
PARAMS = dict(n_estimators=80, learning_rate=.05, max_depth=3, reg_lambda=2.,
              random_state=42, n_jobs=1)


def fit_estimator(kind, x, y):
    if kind == "logistic":
        reg = {"alpha": 2.5} if "alpha" in LogisticRegression().get_params() else {"C": .4}
        scaler = StandardScaler().fit(x)
        model = LogisticRegression(**reg, max_iter=500).fit(scaler.transform(x), y)
        return model, scaler
    if kind == "xgb":
        model = xgb.XGBClassifier(**PARAMS, tree_method="hist", min_child_weight=3)
        return model.fit(x, y), None
    if kind == "lgb":
        model = lgb.LGBMClassifier(**PARAMS, num_leaves=8, min_child_samples=20,
                                   deterministic=True, force_col_wise=True, verbosity=-1)
        return model.fit(x, y), None
    raise KeyError(kind)


def classify(kind, x, y, target):
    model, scaler = fit_estimator(kind, x, y)
    if kind == "lgb":
        return model.booster_.predict(target, num_threads=1)
    return model.predict_proba(scaler.transform(target) if scaler else target)[:, 1]


def districts(f):
    # Fixed geographic subdivisions within the existing tectonic regime proxy.
    return np.char.add(np.where(f.lon.to_numpy() < 118., "west_", "east_"),
                       np.where(f.is_subduction.to_numpy() == 1, "subduction", "crustal"))


def partition(dates, start, end):
    cutoff = start - w.GAP
    train = np.flatnonzero((dates >= cutoff - w.YEARS) & (dates < cutoff))
    test = np.flatnonzero((dates >= start) & (dates < end))
    return train, test


def design(frames, seqs, history, depths, ids, temporal, sp):
    d = depths[ids]
    depth = np.column_stack([d == 10, d == 35, np.log1p(np.maximum(d - 40, 0)),
                             np.log1p(np.maximum(d - 70, 0))])
    for j, minute in enumerate(w.MINUTES):
        f = frames[minute].iloc[ids]
        y = f.y_aftershock_m4_24h.to_numpy(int)
        x = np.column_stack([f[w.p.FEATURE_COLUMNS].to_numpy(float),
                             [w.etas_features(seqs[i], minute, temporal) for i in ids]])
        x[:, w.LOG_FEATURES] = np.log1p(x[:, w.LOG_FEATURES])
        yield j, minute, y, x, depth, np.column_stack([x, depth, history[ids], sp[:, j]])


def fold(frames, seqs, locations, history, depths, regions, train, test):
    ids = np.r_[train, test]
    n = len(train)
    model, base, truth, _ = w.fit_stage(frames, seqs, train, test)
    temporal = model["etas"]
    kernel = spatial.fit(seqs, locations, train, temporal)
    sp = np.array([spatial.features(seqs[i], locations[i], temporal, kernel) for i in ids])
    scores = {k: np.empty_like(base) for k in NAMES}
    scores["baseline"] = base
    region_log = {}
    for j, minute, y, x, depth, z in design(frames, seqs, history, depths, ids, temporal, sp):
        y = y[:n]
        for name, block in [("depth", depth), ("spatial", sp[:, j])]:
            variant = np.column_stack([x, block])
            scores[name][:, j] = classify("logistic", variant[:n], y, variant[n:])
        for kind in KINDS:
            scores[kind][:, j] = classify(kind, z[:n], y, z[n:])
            scores["regional_" + kind][:, j] = scores[kind][:, j]
        # Controls only. Same 27 features, splits and raw cutoffs, no class reweighting.
        for name, forest in (("rf_compact", w.p.forest()), ("rf_full", RandomForestClassifier(**RF_PARAMS))):
            scores[name][:, j] = forest.fit(z[:n], y).predict_proba(z[n:])[:, 1]
        for region in np.unique(regions[test]):
            tr = np.flatnonzero(regions[train] == region)
            te = np.flatnonzero(regions[test] == region)
            positives = int(y[tr].sum())
            use_local = len(tr) >= 80 and min(positives, len(tr) - positives) >= 10
            region_log.setdefault(str(region), []).append(dict(
                minute=minute, train=len(tr), positives=positives, test=len(te), local=use_local))
            if use_local:
                for kind in KINDS:
                    scores["regional_" + kind][te, j] = classify(kind, z[tr], y[tr], z[n + te])
    scores["mean"] = np.mean([scores[k] for k in KINDS], axis=0)
    return scores, truth.astype(bool), dict(temporal=temporal, kernel=kernel, regions=region_log)


def compare(scores, truth, df, f, dates, series, start, low, high, ref, fold_id, protocol):
    detail = f[["event_id", "main_mag", "depth_km"]].copy()
    detail["origin_utc"] = dates
    detail["region"] = districts(f)
    detail["fold"] = fold_id
    if not all(np.isfinite(s).all() and (s >= 0).all() and (s <= 1).all() for s in scores.values()):
        raise ValueError("Invalid probabilities")
    columns = {}
    results = audit.audit(scores, truth, series, dates, start, low, high,
                          [int(k) for k in ref["delays"]], columns)
    detail = detail.join(pd.DataFrame(columns, index=detail.index))
    events = audit.event_details(series, df, detail, scores, low)
    folds = [np.flatnonzero(fold_id == k) for k in np.unique(fold_id)]
    for name, result in results.items():
        total = result["delays"]["0"]
        assert total["events"] == events.child_id.nunique()
        assert total["covered"] == events.groupby("child_id")[name].max().sum()
        assert total["confusion"]["tp"] == events.groupby("origin_id")[name].max().sum()
        result["brier"] = float(np.mean((scores[name] - truth)**2))
        result["folds"] = [w.coverage(w.opportunities([series[i] for i in idx]),
                                      scores[name][idx] >= low) for idx in folds]
        print(protocol, name, total["confusion"], "missed", total["missed"],
              "delay 1 min FN", result["delays"]["1"]["confusion"]["fn"], flush=True)
    if protocol == "fixed":
        base = results["baseline"]
        if base["delays"] != ref["delays"] or base["elevated"] != ref["elevated"]:
            raise ValueError("Frozen baseline changed")
        for row, old in zip(base["rounds"], ref["rounds"], strict=True):
            if row["watch"] != old["watch"] or row["elevated"] != old["elevated"]:
                raise ValueError("Round results changed")
        depth = json.loads((audit.p.OUTPUT_DIR / "fixed_fp.json").read_text())["results"]["depth"]
        if results["depth"]["delays"] != depth["delays"]:
            raise ValueError("Depth benchmark changed")
    detail.to_csv(OUT / f"{protocol}_origins.csv", index=False, lineterminator="\n")
    events.to_csv(OUT / f"{protocol}_events.csv", index=False, lineterminator="\n")
    return results


def passes(summary):
    c = summary["confusion"]
    return (summary["events"] > 0 and c["tp"] + c["fn"] > 0
            and 20 * summary["missed"] <= summary["events"]
            and 20 * c["fn"] <= c["tp"] + c["fn"])


def ranked(results, delay="0"):
    qualified = [(row["delays"][delay]["confusion"]["fp"], name)
                 for name, row in results.items() if passes(row["delays"][delay])]
    return [name for _, name in sorted(qualified)]


def write_tables(report):
    rows, rounds = [], []
    for protocol in ("fixed", "walk"):
        block = report[protocol]
        for name, result in block["results"].items():
            def collect(period, delay, summary):
                cm = summary["confusion"]
                rows.append(dict(protocol=protocol, model=name, period=period, delay_min=delay,
                                 **cm, missed_seq_pct=100 * cm["fn"] / (cm["tp"] + cm["fn"]),
                                 events=summary["events"], missed_events=summary["missed"],
                                 missed_event_pct=100 * summary["missed"] / summary["events"],
                                 watched=summary["watched"], watched_no_hit=summary["watchedNoHit"],
                                 passed=passes(summary)))
            for delay, summary in result["delays"].items():
                collect("full", int(delay), summary)
            for i, summary in enumerate(result["years"], 1):
                collect(f"year_{i}", 0, summary)
            if protocol == "walk":
                for info, summary in zip(block["logs"], result["folds"], strict=True):
                    collect(info["start"], 0, summary)
            for r in result["rounds"]:
                for tier in ("watch", "elevated"):
                    rounds.append(dict(protocol=protocol, model=name, tier=tier, minute=r["minute"],
                                       **r[tier], brier=r["brier"]))
    pd.DataFrame(rows).to_csv(OUT / "summary.csv", index=False, lineterminator="\n")
    pd.DataFrame(rounds).to_csv(OUT / "rounds.csv", index=False, lineterminator="\n")


def main():
    ref, low, high, df, frames, f, dates, seqs, start, end = audit.load_reference()
    OUT.mkdir(exist_ok=True)
    _, all_test = partition(dates, start, end)
    locations = spatial.geometry(df, f, seqs)
    inputs = (frames, seqs, locations, audit.spatial_history(df, f), f.depth_km.to_numpy(), districts(f))
    common = (df, f.iloc[all_test], dates.iloc[all_test], [seqs[i] for i in all_test],
              start, low, high, ref)
    report = dict(referenceSha256=audit.REPORT_SHA, catalogSha256=audit.CATALOG_SHA,
                  start=ref["start"], endExclusive=ref["endExclusive"], n=len(all_test),
                  minutes=list(w.MINUTES), low=low.tolist(), high=high.tolist(),
                  boosting=PARAMS, rfFull=RF_PARAMS, rfCompact=w.p.forest().get_params(),
                  versions=dict(xgboost=xgb.__version__, lightgbm=lgb.__version__))
    for protocol, months in [("fixed", 24), ("walk", 3)]:
        logs, truth, batches, indices, fold_index = [], [], [], [], []
        for offset in range(0, 24, months):
            left, right = (start + pd.DateOffset(months=v) for v in (offset, offset + months))
            train, test = partition(dates, left, right)
            if dates.iloc[train].min() - w.YEARS < pd.to_datetime(df.time_ms.min(), unit="ms", utc=True):
                raise ValueError("Insufficient context for train")
            print(protocol, left.date(), len(train), len(test), flush=True)
            batch, y, log = fold(*inputs, train, test)
            logs.append(dict(start=str(left.date()), endExclusive=str(right.date()),
                             trainStart=str((left - w.GAP - w.YEARS).date()),
                             trainEndExclusive=str((left - w.GAP).date()),
                             train=len(train), test=len(test), **log))
            truth.append(y)
            batches.append(batch)
            indices.extend(test)
            fold_index.extend([len(logs)] * len(test))
        np.testing.assert_array_equal(indices, all_test)
        scores = {k: np.vstack([b[k] for b in batches]) for k in NAMES}
        results = compare(scores, np.vstack(truth), *common, np.array(fold_index), protocol)
        report[protocol] = dict(logs=logs, results=results, qualifiedByFP=ranked(results),
                                qualifiedDelay1=ranked(results, "1"),
                                everyFold=[k for k, r in results.items() if all(map(passes, r["folds"]))])
    write_tables(report)
    (OUT / "metrics.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        main()
