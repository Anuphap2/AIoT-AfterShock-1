"""Chronologically cross-fitted base forecasts, dedicated high-tier stack and calibration."""
import argparse
import json
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
from xgboost import XGBClassifier

import compare_watch as compare
from elevated_data import MINUTES, START, END, VAL, GAP, OUT, DATA, p
from elevated_design import META, load

COSTS = (1, 2, 5, 10)
CAL = META + pd.DateOffset(years=3)
TEN = pd.DateOffset(years=10)


def inputs(stations):
    df, f, series = load()
    saved = np.load(DATA / "elevated_design.npz")
    np.testing.assert_array_equal(saved["ids"], f.event_id)
    x, y = saved["x"], saved["y"]
    if stations:
        waves = pd.read_csv(OUT / "station_features.csv").set_index("event_id").loc[f.event_id]
        assert len(waves) == len(f) and waves.source_ok.all()
        extra = []
        for minute in MINUTES:
            m = min(minute, 5)
            values = waves[[f"available_{m}", f"peak_{m}", f"rms_{m}", f"tail_{m}"]].fillna(0)
            extra.append(np.column_stack([np.log1p(waves.station_km), values]))
        x = np.concatenate([x, np.stack(extra, axis=1)], axis=2)
    return f, series, x, y


def folds():
    for i in range(4):
        yield "stack" if i < 3 else "calibrate", META+pd.DateOffset(years=i), META+pd.DateOffset(years=i+1)
    yield "validate", VAL, START-GAP
    yield "fixed", START, END
    for i in range(8):
        yield "walk", START+pd.DateOffset(months=3*i), START+pd.DateOffset(months=3*i+3)


def get_ids(dates, a, b):
    return np.flatnonzero((dates >= a) & (dates < b))


def base_forecasts(f, x, y, stations):
    outputs = {key: [] for key in ["stack", "calibrate", "validate", "fixed", "walk"]}
    logs = []
    for stage, a, b in folds():
        train = get_ids(f.origin, a-GAP-TEN, a-GAP)
        # Purge the labels used to fit the stack before its calibration year.
        test = get_ids(f.origin, a, min(b, CAL-GAP) if stage == "stack" else b)
        assert f.origin.iloc[train].max()+GAP < f.origin.iloc[test].min()
        logs.append(dict(stage=stage, start=str(a.date()), endExclusive=str(b.date()),
                         trainEndExclusive=str((a-GAP).date()), trainStart=str((a-GAP-TEN).date()),
                         train=len(train), test=len(test)))
        print(stage, a.date(), len(train), len(test), flush=True)
        pred = np.empty((len(test), len(MINUTES), 3))
        for j in range(len(MINUTES)):
            z, target, truth = x[train,j], x[test,j], y[train,j].astype(int)
            pred[:,j,0] = compare.classify("xgb",z,truth,target)
            pred[:,j,1] = p.forest().fit(z,truth).predict_proba(target)[:,1]
            pred[:,j,2] = compare.classify("lgb",z,truth,target)
        outputs[stage].append((test, pred))
    data = {}
    for stage, batches in outputs.items():
        data[stage+"_ids"] = np.concatenate([ids for ids, _ in batches])
        data[stage] = np.concatenate([pred for _, pred in batches])
    np.testing.assert_array_equal(data["walk_ids"], data["fixed_ids"])
    name = "station" if stations else "catalog"
    np.savez_compressed(DATA / f"elevated_base_{name}.npz", **data)
    (OUT / "folds.json").write_text(json.dumps(logs,indent=2)+"\n", encoding="utf-8")


def fit_stack(base, y):
    """Train the direct high-tier classifier on out-of-time forecasts only.
    Cost affects the training loss, never the reported probability or alert threshold.
    """
    result = {k: {"xgb": base[k][:,:,0]} for k in ("validate","fixed","walk")}
    for cost in COSTS:
        name = f"stack_{cost}"
        for scores in result.values():
            scores[name] = np.empty_like(scores["xgb"])
        for j in range(len(MINUTES)):
            def z(stage):
                probabilities = base[stage][:,j]
                return np.column_stack([probabilities, probabilities.mean(axis=1),
                                        np.ptp(probabilities,axis=1)])
            model = XGBClassifier(n_estimators=50, learning_rate=.05, max_depth=2, min_child_weight=5,
                                  reg_lambda=2., random_state=42, n_jobs=1, tree_method="hist",
                                  scale_pos_weight=cost)
            model.fit(z("stack"), y[base["stack_ids"],j].astype(int))
            def raw(stage):
                return model.predict(z(stage),output_margin=True).reshape(-1,1)
            calibrator = LogisticRegression(max_iter=500).fit(raw("calibrate"), y[base["calibrate_ids"],j])
            for stage in result:
                result[stage][name][:,j] = calibrator.predict_proba(raw(stage))[:,1]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--stations", action="store_true")
    with threadpool_limits(limits=1):
        use_stations = parser.parse_args().stations
        f, _, x, y = inputs(use_stations)
        base_forecasts(f, x, y, use_stations)
