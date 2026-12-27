"""Build the same 27 as-of features on an expanded history and two early rounds."""
import json
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits
import train_watch as w
import spatial_etas as sp
from elevated_data import CACHE, DATA, VAL, GAP, MINUTES, OUT, p, audit, catalog

META = VAL - pd.DateOffset(years=4) - GAP


def load():
    df = catalog()
    f = pd.read_csv(CACHE)
    f["origin"] = pd.to_datetime(f.time_ms, unit="ms", utc=True)
    return df, f, w.sequences(df, f)


def design(df, f, seq, loc, temporal, kernel):
    """The 27 as-of features and 24 h labels for any set of origins."""
    history = p.local_history(df, f).to_numpy()
    near = audit.spatial_history(df, f)
    early = w.sequences(df, f, min_mag=3.5)
    fixed = f[p.BASE_FEATURES[:6]].to_numpy(float)
    x = np.empty((len(f), len(MINUTES), 27))
    y = np.zeros((len(f), len(MINUTES)), dtype=bool)
    for i, (main, _, times, mags) in enumerate(early):
        spatial = sp.features(seq[i], loc[i], temporal, kernel, MINUTES)
        depth = fixed[i,1]
        d = [depth == 10, depth == 35, np.log1p(max(depth-40,0)), np.log1p(max(depth-70,0))]
        prior = p.DEFAULT_RJ_SUBDUCTION if fixed[i,4] else p.DEFAULT_RJ_CRUSTAL
        for j, minute in enumerate(MINUTES):
            seen = times <= minute
            n, max_mag = int(seen.sum()), mags[seen].max(initial=0)
            y[i,j] = np.any((times > minute) & (times <= minute + 1440) & (mags >= 4))
            day = minute / 1440
            a = p.bayesian_posterior_a(main, 3.5, day, n, prior)
            intensities = [p.poisson_at_least_one(p.rj_expected_count(
                main, 4, day, day+1, a0, prior["b"], prior["p"], prior["c"])) for a0 in [prior["a"], a]]
            x[i,j] = [*fixed[i], n, max_mag, *intensities, *history[i],
                      *w.etas_features(seq[i], minute, temporal), *d, *near[i], *spatial[j]]
    x[:,:,w.LOG_FEATURES] = np.log1p(x[:,:,w.LOG_FEATURES])
    assert np.isfinite(x).all()
    return x, y


def build():
    df, f, seq = load()
    OUT.mkdir(exist_ok=True)
    # Estimate all ETAS nuisance parameters strictly before the earliest stacking fold.
    train = np.flatnonzero((f.origin < META - GAP) &
                           (f.origin >= META - GAP - pd.DateOffset(years=10)))
    print("ETAS training", len(train), flush=True)
    temporal = w.fit_etas([seq[i] for i in train])
    loc = sp.geometry(df, f, seq)
    kernel = sp.fit(seq, loc, train, temporal)
    print("Kernel", kernel, flush=True)
    x, y = design(df, f, seq, loc, temporal, kernel)
    np.testing.assert_array_equal(y[:,2], f.y_aftershock_m4_24h)
    np.testing.assert_allclose(x[:,2,6], np.log1p(f.early_as_count))
    np.savez_compressed(DATA / "elevated_design.npz", x=x, y=y, ids=f.event_id.to_numpy(str))
    info = dict(temporal=temporal, kernel=kernel, start=str(f.origin.iloc[train].min()),
                end=str(f.origin.iloc[train].max()), training=len(train), total=len(df),
                extra_sha256=audit.digest(DATA / "extended_raw_usgs.csv"))
    (OUT / "context.json").write_text(json.dumps(info,indent=2)+"\n",encoding="utf-8")
    print(x.shape, y.sum(axis=0), flush=True)


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        build()
