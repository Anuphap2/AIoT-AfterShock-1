# Aftershock Migration — Descriptive Retrospective Analysis (2009–2026)

- **Status:** `RESEARCH_ONLY_NO_PRODUCTION_CHANGES` (no ML, alert, or Production edits)
- **Catalog:** USGS (`62,585` events, `2007-01-01` to `2026-12-16`)
- **Primary finding code:** **`NO_CONSISTENT_RADIAL_MIGRATION`**
- **Null model:** `B=200` time-order permutations per sequence (expected false positive rate at `p<0.05` = `5.0%`)

## Primary & Sensitivity Summary

| Dataset | Sequences | Med N | Med `ρ_radial` [95% CI] | Sig Outward (`p<0.05`) | Excess Drift (km) [95% CI] | Sig Drift (`p<0.05`) | Clean Depth Seq | Med `ρ_depth` [95% CI] |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Primary `48h, M≥4.0` | 456 | 9.0 | `+0.0379` [0.0, 0.0857] | 9.0% | `+0.65` [0.234, 1.051] | 6.8% | 138 | `-0.0098` [-0.0825, 0.0357] |
| High-count `48h, M≥4.0, N≥10` | 213 | 19.0 | `+0.0574` [0.0211, 0.1152] | 16.0% | `+1.38` [0.775, 1.959] | 12.2% | 85 | `-0.0160` [-0.0737, 0.0303] |
| Window `72h, M≥4.0` | 494 | 9.0 | `+0.0408` [0.0, 0.0857] | 8.5% | `+0.79` [0.458, 1.123] | 9.7% | 148 | `-0.0152` [-0.084, 0.0714] |
| Completeness `48h, M≥4.5` | 309 | 9.0 | `+0.0296` [0.0, 0.1] | 10.4% | `+0.81` [0.363, 1.301] | 6.5% | 88 | `-0.0876` [-0.1407, 0.0329] |
| Completeness `48h, M≥4.5, N≥10` | 142 | 18.0 | `+0.0291` [-0.0005, 0.1065] | 16.9% | `+1.00` [0.356, 1.665] | 11.3% | 58 | `-0.1143` [-0.167, -0.0014] |

## Data Quality Flags

- Fixed `depth = 35.0 km`: `2007–2012 = 23.68%`, `2013–2018 = 4.56%`, `2019–2026 = 6.59%`
- Fixed `depth = 10.0 km`: `2007–2012 = 16.27%`, `2013–2018 = 16.4%`, `2019–2026 = 31.83%`
- Per-event `horizontalError` / `depthError` columns present: **`False`**
- Note: Panel 4 of `aftershock_migration_plots.png` ran a separate bootstrap draw; cite exact 95% CIs from `aftershock_migration_report.json` (e.g., `Crustal [-0.007, +0.175]`).
