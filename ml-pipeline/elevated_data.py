"""Shared inputs for the offline high-tier study. Keep the reference CSV untouched."""
import json
from pathlib import Path
import pandas as pd
import numpy as np
import audit_fixed_fp as audit

p = audit.p
DATA = Path(__file__).parent / "data"
OUT = p.OUTPUT_DIR / "elevated"
CACHE = DATA / "elevated_raw_origins.csv"
MINUTES = (1, 3, 5, 15, 30, 60, 360, 720, 1440)
START = pd.Timestamp("2024-12-14", tz="UTC")
END = pd.Timestamp("2026-12-14", tz="UTC")
GAP = pd.Timedelta(hours=48)
VAL = START - GAP - pd.DateOffset(years=1)


def catalog():
    if audit.digest(p.RAW_CSV) != audit.CATALOG_SHA:
        raise ValueError("Reference data changed")
    frozen = pd.read_csv(p.RAW_CSV).query("source == 'USGS'")
    old = pd.read_csv(DATA / "extended_raw_usgs.csv")
    assert old.time_ms.max() < frozen.time_ms.min()
    df = pd.concat([old, frozen]).sort_values("time_ms").reset_index(drop=True)
    assert df.id.is_unique
    return df


def prepare():
    df = catalog()
    tree = p.load_fault_vertex_tree(p.FAULTS_GEOJSON)
    grid = json.loads(p.VS30_JSON.read_text())
    rows, _ = p.build_sequence_dataset(df, tree, grid, obs_hours=5/60)
    f = rows.join(df.set_index("id")[["lat", "lon"]], on="event_id", validate="one_to_one")
    f["origin"] = pd.to_datetime(f.time_ms, unit="ms", utc=True)
    f = f[(f.origin >= pd.Timestamp("2009-01-02", tz="UTC")) & (f.origin < END)].reset_index(drop=True)
    test = f[f.origin >= START]
    old = pd.read_csv(audit.p.OUTPUT_DIR / "comparison/walk_origins.csv")
    np.testing.assert_array_equal(test.event_id.to_numpy(), old.event_id.to_numpy())
    f.to_csv(CACHE, index=False, lineterminator="\n")
    print(len(f), len(test), f.groupby(f.origin.dt.year).size().to_dict())


if __name__ == "__main__":
    prepare()
