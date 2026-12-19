"""Export 10-year 9-round Random Forest + Spatial ETAS primary model & out-of-time scorecards.

- Trains Random Forest (50 trees, max_depth=6, min_samples_leaf=15) across 9 checkpoints
  (1, 3, 5, 15, 30, 60, 360, 720, 1440 min) on 10-year rolling windows (~4,900-5,100 sequences).
- Selects WATCH (low) and ELEVATED (high) cutoffs strictly out-of-time on the validation year
  (2023-12-12 to 2024-12-12), with 48h purge gaps before every evaluation period.
- Evaluates held-out fixed & quarterly walk-forward scorecards over 2024-12-14..2026-12-14
  (n=1,120 sequences) comparing RF (primary) against 10-year XGBoost and LightGBM.
- Refits the production RF on the latest 10-year complete window and packs all 9 rounds into a
  single columnar raw-deflate binary blob (< 150 KB JSON budget for Cloudflare Workers).
"""
import base64
import json
import struct
import zlib

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from threadpoolctl import threadpool_limits

import train_watch as w
from elevated_data import DATA, END, GAP, MINUTES, OUT as ELEVATED_OUT, START, p
from elevated_design import load
from elevated_fit import TEN, folds, get_ids

RF_PARAMS = dict(
    n_estimators=50,
    max_depth=6,
    min_samples_leaf=15,
    max_features="sqrt",
    random_state=42,
    n_jobs=-1,
)
DELAYS = (0, 1, 5, 10, 15, 30, 60)


def floor_f32(value: float) -> float:
    """Largest float32 <= float64 value; exact for float32(x) <= float64(threshold)."""
    f32 = np.float32(value)
    if float(f32) > value:
        f32 = np.nextafter(f32, np.float32(-np.inf))
    return float(f32)


def pack_forests(forests: list[RandomForestClassifier]) -> str:
    """Pack all rounds' RF trees into one columnar raw-deflate + base64 blob.

    Layout before raw deflate:
      Header: <B (n_rounds) + n_rounds*B (trees_per_round) + <III (len_tags, len_cuts, len_leaves)
      tags:   uint8 stream in preorder: 0 = leaf, 1..27 = feature_idx + 1
      cuts:   float32 stream of split thresholds (exact floor_f32 equivalent to sklearn float64 <=)
      leaves: uint16 stream of leaf positive class probability quantized to [0, 65535]
    """
    tags = bytearray()
    cuts = bytearray()
    leaves = bytearray()
    tree_counts = []
    for rf in forests:
        tree_counts.append(len(rf.estimators_))
        for est in rf.estimators_:
            t = est.tree_
            stack = [0]
            while stack:
                i = stack.pop()
                left = int(t.children_left[i])
                if left == -1:
                    tags.append(0)
                    v = t.value[i][0]
                    leaves.extend(struct.pack("<H", round(float(v[1] / v.sum()) * 65535)))
                else:
                    tags.append(int(t.feature[i]) + 1)
                    cuts.extend(struct.pack("<f", floor_f32(float(t.threshold[i]))))
                    stack.append(int(t.children_right[i]))
                    stack.append(left)
    header = struct.pack(f"<B{len(forests)}BIII", len(forests), *tree_counts,
                         len(tags), len(cuts), len(leaves))
    raw = header + tags + cuts + leaves
    compressed = zlib.compress(raw, level=9)[2:-4]  # raw deflate (RFC 1951)
    return base64.b64encode(compressed).decode("ascii")


def unpack_and_predict(blob: str, round_idx: int, x: np.ndarray) -> np.ndarray:
    """Reference Python decoder mirroring backend-api/src/services/watch.ts."""
    raw = zlib.decompress(base64.b64decode(blob), -zlib.MAX_WBITS)
    n_rounds = raw[0]
    counts = list(raw[1:1 + n_rounds])
    off = 1 + n_rounds
    len_tags, len_cuts, len_leaves = struct.unpack_from("<III", raw, off)
    off += 12
    tags = raw[off:off + len_tags]
    off += len_tags
    cuts = np.frombuffer(raw, dtype="<f4", count=len_cuts // 4, offset=off)
    off += len_cuts
    leaves = np.frombuffer(raw, dtype="<u2", count=len_leaves // 2, offset=off)

    # Parse preorder streams into flat tree arrays once per call (test verification).
    ti = ci = li = 0
    rounds = []
    for n_trees in counts:
        trees = []
        for _ in range(n_trees):
            feats, thresh, right = [], [], []
            # Iterative preorder reconstruction with backpatching of right child index.
            pending = []
            while True:
                idx = len(feats)
                tag = tags[ti]
                ti += 1
                if tag == 0:
                    feats.append(-1)
                    thresh.append(int(leaves[li]))
                    right.append(-1)
                    li += 1
                    if not pending:
                        break
                    parent = pending.pop()
                    right[parent] = len(feats)
                else:
                    feats.append(tag - 1)
                    thresh.append(float(cuts[ci]))
                    right.append(-1)
                    ci += 1
                    pending.append(idx)
            trees.append((feats, thresh, right))
        rounds.append(trees)

    assert ti == len_tags and ci == len(cuts) and li == len(leaves)
    trees = rounds[round_idx]
    xf = x.astype(np.float32)
    out = np.empty(len(xf), dtype=np.float64)
    denom = 65535.0 * len(trees)
    for row_i, row in enumerate(xf):
        acc = 0
        for feats, thresh, right in trees:
            node = 0
            while feats[node] >= 0:
                if row[feats[node]] <= np.float32(thresh[node]):
                    node += 1
                else:
                    node = right[node]
            acc += thresh[node]
        out[row_i] = acc / denom
    return out


ELEVATED_MIN_PREC = 0.70
ELEVATED_MIN_PROB = 0.25


def build_y48(series) -> np.ndarray:
    """Strictly-smaller M>=4 aftershock inside the remaining 48h window after each checkpoint.

    Deliberately does NOT zero out sequences that later escalate to a larger mainshock so
    energetic foreshock/cluster sequences are never mislabeled as quiet during training.
    """
    y = np.zeros((len(series), len(MINUTES)), dtype=bool)
    for i, (main, _, t, mags) in enumerate(series):
        keep = (t > 0) & (t <= 2880.0) & (mags >= 4.0) & (mags < main - 0.1)
        if np.any(keep):
            t_as = t[keep]
            for j, minute in enumerate(MINUTES):
                y[i, j] = np.any(t_as > minute)
    return y


def select_thresholds(val_series, val_scores: np.ndarray, val_labels: np.ndarray):
    """Select WATCH (low) and ELEVATED (high) cutoffs strictly on validation.

    - WATCH (low): silent safety tier targeting <=5% miss on sequences and events.
    - ELEVATED (high): actionable alert tier requiring >=70% precision on validation
      (min 10 alerts, probability >=25%) to prevent alert fatigue in real notifications.
    """
    opp = w.opportunities(val_series, delay=0, checkpoints=MINUTES)

    candidates = []
    for q in np.arange(0, 0.90, 0.005):
        cut = np.quantile(val_scores, q, axis=0)
        if q == 0:
            cut[:] = 0.0
        flags = val_scores >= cut
        res = w.coverage(opp, flags)
        cm = res["confusion"]
        loss = max(res["missed"] / res["events"], cm["fn"] / (cm["tp"] + cm["fn"]))
        obj = (max(0.0, loss - w.MAX_MISS), res["watchedNoHit"], int((flags & ~val_labels).sum()))
        candidates.append((obj, cut))
    low = min(candidates, key=lambda r: r[0])[1]

    high = []
    for j, minimum in enumerate(low):
        options = []
        for threshold in np.arange(ELEVATED_MIN_PROB, 1.0, 0.01):
            alert = val_scores[:, j] >= threshold
            tp = int((alert & val_labels[:, j]).sum())
            fp = int((alert & ~val_labels[:, j]).sum())
            if tp + fp >= 10 and tp >= ELEVATED_MIN_PREC * (tp + fp):
                options.append((tp, -fp, float(threshold)))
        high.append(max(float(minimum), max(options)[2] if options else 1.0))
    return low, np.array(high, dtype=float)


def compute_ece(prob: np.ndarray, truth: np.ndarray) -> float:
    edges = (0.0, 0.2, 0.4, 0.6, 0.8, 1.01)
    ece = 0.0
    n = len(truth)
    for lo, hi in zip(edges[:-1], edges[1:]):
        mask = (prob >= lo) & (prob < hi)
        if mask.any():
            ece += (int(mask.sum()) / n) * abs(float(prob[mask].mean()) - float(truth[mask].mean()))
    return float(ece)


def evaluate_model(scores: np.ndarray, truth: np.ndarray, test_series, low: np.ndarray, high: np.ndarray):
    delays = {}
    for d in DELAYS:
        opp = w.opportunities(test_series, delay=d, checkpoints=MINUTES)
        delays[str(d)] = w.coverage(opp, scores >= low)
    opp0 = w.opportunities(test_series, delay=0, checkpoints=MINUTES)
    elevated = w.coverage(opp0, scores >= high)
    rounds = []
    for j, minute in enumerate(MINUTES):
        y = truth[:, j].astype(bool)
        s = scores[:, j]
        rounds.append(dict(
            minute=int(minute),
            watch=w.matrix(y, s >= low[j]),
            elevated=w.matrix(y, s >= high[j]),
            brier=float(np.mean((s - y.astype(float)) ** 2)),
            ece=compute_ece(s, y.astype(float)),
        ))
    return dict(delays=delays, elevated=elevated, rounds=rounds)


def main():
    df, f, series = load()
    ctx = json.loads((ELEVATED_OUT / "context.json").read_text(encoding="utf-8"))
    design = np.load(DATA / "elevated_design.npz")
    base = np.load(DATA / "elevated_base_catalog.npz")
    np.testing.assert_array_equal(design["ids"], f.event_id.to_numpy(str))
    x_all = design["x"]
    y_all = build_y48(series)

    # Out-of-time RF predictions on validate, fixed, and quarterly walk-forward folds.
    rf_batches = {"validate": [], "fixed": [], "walk": []}
    rf_ids = {"validate": [], "fixed": [], "walk": []}
    for stage, a, b in folds():
        if stage not in rf_batches:
            continue
        tr = get_ids(f.origin, a - GAP - TEN, a - GAP)
        te = get_ids(f.origin, a, b)
        assert f.origin.iloc[tr].max() + GAP < f.origin.iloc[te].min()
        pred = np.empty((len(te), len(MINUTES)), dtype=np.float64)
        for j in range(len(MINUTES)):
            clf = RandomForestClassifier(**RF_PARAMS).fit(x_all[tr, j], y_all[tr, j].astype(int))
            pred[:, j] = clf.predict_proba(x_all[te, j])[:, 1]
        rf_batches[stage].append(pred)
        rf_ids[stage].append(te)

    rf_scores = {st: np.vstack(rf_batches[st]) for st in rf_batches}
    for st in rf_ids:
        ids_cat = np.concatenate(rf_ids[st])
        np.testing.assert_array_equal(ids_cat, base[f"{st}_ids"])

    val_ids = base["validate_ids"]
    test_ids = base["walk_ids"]
    val_series = [series[i] for i in val_ids]
    test_series = [series[i] for i in test_ids]
    truth = y_all[test_ids]

    low, high = select_thresholds(val_series, rf_scores["validate"], y_all[val_ids])
    print("Selected low :", [round(v, 5) for v in low])
    print("Selected high:", [round(v, 5) for v in high])

    report = dict(
        start=str(START.date()),
        endExclusive=str(END.date()),
        n=int(len(test_ids)),
        target="aftershock_m4_48h_strict",
        minutes=list(MINUTES),
        low=low.tolist(),
        high=high.tolist(),
        trainingYears=10,
        rfParams={k: v for k, v in RF_PARAMS.items() if k != "n_jobs"},
        fixed={},
        walk={},
    )
    for mode in ("fixed", "walk"):
        for key, scores in (
            ("rf", rf_scores[mode]),
            ("xgb", base[mode][:, :, 0]),
            ("lgb", base[mode][:, :, 2]),
        ):
            report[mode][key] = evaluate_model(scores, truth, test_series, low, high)
            d0 = report[mode][key]["delays"]["0"]
            d5 = report[mode][key]["delays"]["5"]
            cm0 = d0["confusion"]
            cm5 = d5["confusion"]
            mean_ece = np.mean([r["ece"] for r in report[mode][key]["rounds"]])
            print(f"{mode:5s} {key:3s} | d0: {cm0} EvMiss={d0['missed']}/{d0['events']} "
                  f"d5_FN={cm5['fn']}/{cm5['tp']+cm5['fn']} ({100*cm5['fn']/(cm5['tp']+cm5['fn']):.2f}%) "
                  f"ECE={100*mean_ece:.2f}%")

    # Final production refit on latest 10 complete years [END - GAP - 10y, END - GAP).
    refit_ids = get_ids(f.origin, END - GAP - TEN, END - GAP)
    forests = []
    for j in range(len(MINUTES)):
        clf = RandomForestClassifier(**RF_PARAMS).fit(x_all[refit_ids, j], y_all[refit_ids, j].astype(int))
        forests.append(clf)

    rf_blob = pack_forests(forests)

    # Verify Python codec parity against exact sklearn predict_proba on recent 55 test events.
    recent = test_ids[-55:]
    for j, clf in enumerate(forests):
        exact = clf.predict_proba(x_all[recent, j])[:, 1]
        decoded = unpack_and_predict(rf_blob, j, x_all[recent, j])
        max_err = float(np.max(np.abs(exact - decoded)))
        assert max_err < 1e-4, f"Round {MINUTES[j]}m parity error {max_err}"

    # Build 55-event x 9-round parity fixtures for backend Vitest verification.
    # Use the frozen USGS catalog for context.json (same 2-year live lookup window) and full
    # catalog coordinates for parent distances so Python <-> Worker matches end-to-end.
    raw = pd.read_csv(p.RAW_CSV)
    frozen_usgs = raw.loc[raw.source == "USGS"].sort_values("time_ms").reset_index(drop=True)
    catalog_xyz = p.latlon_to_unit_xyz(df.lat, df.lon)
    observations = w.sequences(df, f.iloc[recent], min_mag=3.5)
    examples = []
    for local_i, (orig_i, (_, indices, t, mags)) in enumerate(zip(recent, observations, strict=True)):
        row = f.iloc[orig_i]
        main_xyz = p.latlon_to_unit_xyz(np.array([row.lat]), np.array([row.lon]))[0]
        distances = p.chord_to_km(np.linalg.norm(catalog_xyz[indices] - main_xyz, axis=1))
        preds = []
        for j, minute in enumerate(MINUTES):
            seen = t <= minute
            count = int(seen.sum())
            max_mag = float(mags[seen].max(initial=0.0))
            prob = float(unpack_and_predict(rf_blob, j, x_all[orig_i:orig_i + 1, j])[0])
            preds.append([count, max_mag, prob])
        examples.append(dict(
            id=str(row.event_id),
            timeMs=int(row.time_ms),
            mag=float(row.main_mag),
            lat=float(row.lat),
            lon=float(row.lon),
            depth=float(row.depth_km),
            parents=list(zip(t.tolist(), mags.tolist(), distances.tolist(), strict=True)),
            predictions=preds,
        ))

    model = dict(
        model="Random Forest + Spatial ETAS",
        target="aftershock_m4_48h_strict",
        start=str(f.origin.iloc[refit_ids].min().date()),
        endExclusive=str((END - GAP).date()),
        trainCount=int(len(refit_ids)),
        minutes=list(MINUTES),
        low=low.tolist(),
        high=high.tolist(),
        temporal=ctx["temporal"],
        kernel=ctx["kernel"],
        logs=w.LOG_FEATURES,
        rfBlob=rf_blob,
    )

    assets = {"primary_model.json": model, "primary_report.json": report}
    for name, value in assets.items():
        data = json.dumps(value, separators=(",", ":"), allow_nan=False)
        if name == "primary_model.json" and len(data) >= 150_000:
            raise ValueError(f"Model size {len(data)} exceeds 150,000-byte Cloudflare Workers budget")
        print(f"Exported {name}: {len(data):,} bytes")
        for dest in (p.OUTPUT_DIR, p.BACKEND_MODEL_DIR):
            (dest / name).write_text(data, encoding="utf-8")

    p.export_context(frozen_usgs, p.load_fault_vertex_tree(p.FAULTS_GEOJSON))
    (p.OUTPUT_DIR / "primary_samples.json").write_text(
        json.dumps(examples, allow_nan=False), encoding="utf-8"
    )
    print(f"Wrote primary_samples.json ({len(examples)} events x {len(MINUTES)} rounds)")


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        main()
