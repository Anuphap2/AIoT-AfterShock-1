"""Step 1 of the site-shaking plan: does the reference use the same definition as the forecast?

No model is fitted. Stored forecast totals come from site_alert_report.json, and the only
forecast recomputed here is Reasenberg-Jones with published parameters.
Writes output/site_label_audit.json.
"""
import json

import numpy as np

import eval_site_alerts as e
import train_watch as w
from elevated_design import load

p = e.p


def main():
    df, f, series = load()
    early = w.sequences(df, f, min_mag=3.5)
    grid = json.loads(p.VS30_JSON.read_text(encoding="utf-8"))
    kernel = json.loads((e.ELEVATED_OUT / "context.json").read_text(encoding="utf-8"))["kernel"]
    primary = json.loads((p.OUTPUT_DIR / "primary_model.json").read_text(encoding="utf-8"))
    stored = json.loads((p.OUTPUT_DIR / "site_alert_report.json").read_text(encoding="utf-8"))
    sites = {**e.THAI, **e.ASEAN}
    offsets = np.array([e.site_offset(*xy, grid) for xy in sites.values()])
    thai = np.array([name in e.THAI for name in sites])
    chosen = stored["chosen"]["countModel"]
    totals = dict(select=stored["selection"]["calibration"][chosen], test=stored["test"]["calibration"])
    report = dict(countModel=chosen, unit="site x sequence x checkpoint within 500 km, next 24 h")
    for key in ("select", "test"):
        ids = np.concatenate([e.get_ids(f.origin, a, b if stage == "walk" else min(b, e.START-e.GAP))
                              for stage, a, b in e.folds() if stage != "fixed" and (stage == "walk") == (key == "test")])
        # LogReg scores are not needed: only fit-free quantities are read from this Period.
        period = e.Period(df, f, early, series, ids, np.zeros((len(ids), len(e.M))), sites, offsets, kernel, primary)
        rows = {}
        for level in (3, 4):
            old = period.calibration("rj_mc40", level)
            assert old["observed"] == totals[key][str(level)]["observed"], "Stored report no longer reproduces"
            new = period.consistent_calibration("rj_mc40", level)
            forecast = totals[key][str(level)]["predicted"]
            rows[f"mmi{level}"] = dict(
                forecast=round(forecast, 1), medianReference=old["observed"], consistentReference=round(new["expected"], 1),
                ratioBefore=round(forecast/old["observed"], 2), ratioAfter=round(forecast/new["expected"], 2),
                rjOnly=dict(forecast=round(new["predicted"], 1), ratioAfter=round(new["predicted"]/new["expected"], 2)),
                thailandRjOnly={k: round(v, 5) for k, v in period.consistent_calibration("rj_mc40", level, thai).items()})
        report[key] = rows
    (p.OUTPUT_DIR / "site_label_audit.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
