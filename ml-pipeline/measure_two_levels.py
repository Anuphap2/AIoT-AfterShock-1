"""Two alarm levels from the v2 model: a strict one with sound and a wider silent WATCH.

SOUND is the most recall that kept precision >= 85% in earlier years, WATCH the same at 75%. Both goals
were fixed before this script was first run. "+ net" also sounds for every shallow M5.8+ mainshock, as
policy V8 does today. Old and new are scored on label v2. Offline only.
"""
import json

import numpy as np
import pandas as pd
from joblib import Parallel, delayed

import export_primary as ep
import train_matrix_v2 as v2
from elevated_data import END, GAP, MINUTES
from elevated_fit import TEN, get_ids
from eval_policy_upgrade import count_sub_events_at_checkpoints

SOUND, WATCH = .85, .75


def two_levels(scores, sound, watch, net):
    """Minute of the first sound, with and without the safety net, and of the first notice of any kind."""
    strict = v2.first_alarm(scores >= sound)
    netted = np.where(net, float(MINUTES[0]), strict)
    wide = np.minimum(v2.first_alarm(scores >= watch), strict)
    return strict, netted, wide, np.minimum(wide, netted)


def main():
    df, f, series, early, x = v2.dataset()
    events = v2.nearby(df, f)
    times, old_y = v2.followers(events), ep.build_y48(series)
    y, wide_x = v2.labels(times), np.concatenate([x, v2.extra_features(events, f.main_mag.to_numpy())], 2)
    mag = f.main_mag.to_numpy()
    net = (mag >= 5.8) & (f.depth_km.to_numpy() < 40)
    sub = count_sub_events_at_checkpoints(early, MINUTES)
    starts = [END - pd.DateOffset(years=k) for k in range(v2.FIRST_YEAR, 0, -1)]
    years = [get_ids(f.origin, a, a + pd.DateOffset(years=1)) for a in starts]

    def new(k):
        train = get_ids(f.origin, f.origin.min(), starts[k] - GAP)
        return np.column_stack([v2.fit_predict("logreg", wide_x[train, j], y[train, j], wide_x[years[k], j]) for j in range(len(MINUTES))])

    def old(k):
        val_end = starts[k] - GAP
        val_start = val_end - pd.DateOffset(years=1)
        out = []
        for a, ids in ((val_start, get_ids(f.origin, val_start, val_end)), (starts[k], years[k])):
            train = get_ids(f.origin, max(f.origin.min(), a - GAP - TEN), a - GAP)
            out.append((ids, np.column_stack([v2.fit_predict("logreg", x[train, j], old_y[train, j], x[ids, j]) for j in range(len(MINUTES))])))
        return out

    fitted = Parallel(6)([delayed(new)(k) for k in range(len(starts))] + [delayed(old)(k) for k in range(1, len(starts))])
    scores = np.zeros((len(f), len(MINUTES)))
    for ids, s in zip(years, fitted):
        scores[ids] = s
    total, levels, yearly = {}, [], []
    for k in range(1, len(starts)):
        test = years[k]
        past = np.concatenate(years[:k])
        past = past[(f.origin.iloc[past] < starts[k] - GAP).to_numpy()]
        sound, watch = (v2.choose(scores, times, past, "precision", goal) for goal in (SOUND, WATCH))
        levels.append(dict(year=int(starts[k].year) + 1, sound=round(sound, 2), watch=round(watch, 2)))
        (recent, held), (_, now) = fitted[len(starts) + k - 1]
        low, high = ep.select_thresholds([series[i] for i in recent], held, old_y[recent])
        s = np.zeros_like(scores)
        s[test] = now
        elevated = v2.policy_v8(f, s, sub, low, high)
        strict, netted, wide, any_notice = two_levels(scores, sound, watch, net)
        firsts = {"old ELEVATED": v2.first_alarm(elevated), "old WATCH or higher": v2.first_alarm(elevated | (s >= low)),
                  "new SOUND": strict, "new SOUND + net": netted, "new WATCH or higher": wide, "new WATCH or higher + net": any_notice}
        for name, first in firsts.items():
            parts = {"all": test, "last3" if k > v2.YEARS - v2.CONFIRM else "first7": test}
            for lo, hi in ((4.8, 5.3), (5.3, 5.8), (5.8, 10)):
                parts[f"M{lo}"] = test[(mag[test] >= lo-.001) & (mag[test] < hi-.001)]
            for part, ids in parts.items():
                total[name, part] = v2.add(total.get((name, part), {}), v2.matrix(first, times, ids))
            yearly.append(dict(name=name, year=levels[-1]["year"], **v2.rates(v2.matrix(first, times, test))))
    rows = [dict(name=n, part=q, **v2.rates(m)) for (n, q), m in total.items()]
    report = dict(soundPrecisionGoal=SOUND, watchPrecisionGoal=WATCH, levels=levels, rows=rows, yearly=yearly)
    (v2.p.OUTPUT_DIR / "two_level_report.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    for part in ("all", "last3", "M4.8", "M5.3", "M5.8"):
        for r in rows:
            if r["part"] == part:
                print(f"{part:6} {r['name']:26} TP {r['tp']:4} FP {r['fp']:4} FN {r['fn']:4} TN {r['tn']:4} P {r['precision']:.3f} R {r['recall']:.3f} F1 {r['f1']:.3f}")
    print(levels)
    for name in ("old ELEVATED", "new SOUND", "new SOUND + net"):
        print(name, "false alarms by year", [r["fp"] for r in yearly if r["name"] == name], "precision", [r["precision"] for r in yearly if r["name"] == name])


if __name__ == "__main__":
    main()
