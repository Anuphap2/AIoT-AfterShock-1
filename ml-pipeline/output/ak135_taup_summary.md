# AK135 vs TauP Travel-Time Validation Summary

- **Verdict:** **`VALIDATED`**
- **Reference:** `obspy.taup.TauPyModel(model='ak135')` (`obspy==1.5.2`, Python `3.12.10`, radius `6371.0 km`)
- **Target table:** `ml-pipeline/output/travel_time_ak135.json` (`0–6,000 km`, depth `0–700 km`, bilinear interpolation)
- **Error convention:** `error = table_sec − taup_sec` (**positive `+`** = table predicts wave **later** than TauP = unsafe direction for `PRE_ARRIVAL`)
- **Scope note:** Model-to-model validation only; does **not** prove measured travel times in Thailand/ASEAN.

## In-Domain Summary (`0–6,000 km`, `0–700 km`)

| Set | Phase | N | MAE (s) | RMSE (s) | Median \|err\| (s) | P95 \|err\| (s) | Max \|err\| (s) | Bias Mean (s) | Max Late `+` (s) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `on_grid` | `P` | 1159 | 0.059 | 0.190 | 0.004 | 0.496 | 1.253 | +0.052 | +1.253 |
| `on_grid` | `S` | 1159 | 0.033 | 0.089 | 0.008 | 0.214 | 0.986 | +0.018 | +0.986 |
| `off_grid_interp` | `P` | 1848 | 0.122 | 0.223 | 0.048 | 0.524 | 1.362 | +0.081 | +1.362 |
| `off_grid_interp` | `S` | 1848 | 0.163 | 0.257 | 0.079 | 0.644 | 1.096 | +0.073 | +1.096 |
| `combined_in_domain` | `P` | 3007 | 0.098 | 0.211 | 0.016 | 0.517 | 1.362 | +0.070 | +1.362 |
| `combined_in_domain` | `S` | 3007 | 0.113 | 0.209 | 0.027 | 0.523 | 1.096 | +0.052 | +1.096 |
| `extrap_dist_gt_6000` | `P` | 20 | 6.722 | 8.461 | 5.197 | 15.388 | 15.449 | +6.722 | +15.449 |
| `extrap_dist_gt_6000` | `S` | 20 | 8.344 | 11.101 | 6.034 | 20.874 | 20.893 | +8.344 | +20.893 |
| `clamp_depth_gt_700` | `P` | 15 | 1.627 | 2.172 | 1.362 | 4.264 | 4.496 | -0.143 | +4.165 |
| `clamp_depth_gt_700` | `S` | 15 | 2.567 | 3.415 | 1.623 | 6.492 | 8.049 | -0.580 | +5.349 |

## Verdict Reasons

- All P and S in-domain metrics meet predefined VALIDATED tolerances.

## Velocity Knot Audit (`build_travel_time.py` vs TauP `ak135`)

- Knots checked: `33` | Knots with `|Δv| > 0.001 km/s`: **`6`**

## Reproducibility

```bash
# Isolated Python 3.12 virtualenv (does NOT modify ml-pipeline/pyproject.toml or CI)
uv venv --python 3.12 .venv-taup
uv pip install --python .venv-taup/Scripts/python.exe obspy==1.5.2 numpy==2.5.5 pandas==3.1.2 matplotlib==3.11.2
.venv-taup/Scripts/python.exe ml-pipeline/validate_ak135_taup.py
```

- **Predefined tolerances:** Written in `TOLERANCES` before executing TauP (zero post-hoc adjustment).
- **Phase equivalence check:**
  - `P` family (`p`, `P`, `Pn`, `Pg`) vs `ttall`: **0** faster arrivals across the check grid.
  - `S` family (`s`, `S`, `Sn`, `Sg`) vs pure-S arrivals in `ttall`: **0** faster pure-S arrivals (`sP` was excluded because it converts to a **P-wave** leg and is not a shear-wave arrival).
  - **Exact discontinuity branch note (`z=20 km, d=100 km`):** Table values (`P=17.49s`, `S=29.43s`) match TauP **`Pn=17.490s` / `s=29.429s`**, NOT TauP's faster first-arriving **`Pg/P=16.903s` / `Sg/S=28.444s`** grazing the top of the `20–35 km` lower crust (explained by `build_travel_time.py` head-wave loop starting at `src_idx + 1`).

## 4 Key Findings (3 In-Domain + 1 Out-of-Range)

1. **Lower-mantle velocity knots (`1,200–2,200 km`):** 6 knots in `build_travel_time.py` have `Vp` slower than TauP `ak135` by `−0.034` to `−0.069 km/s` (`Vs` `−0.007` to `+0.022 km/s`), producing `+0.8` to `+1.36s` late P (`+0.4` to `+0.95s` late S) at `4,500–6,000 km`.
2. **Mid-crust discontinuity branch mismatch (`z=20 km, d=60–125 km`):** Missing grazing `Pg/Sg` branch right at `20 km` (`P=17.49` vs `16.903s`; `S=29.43` vs `28.444s`, `+0.986s`), causing the lone `blindZone` flip at `latency=20s` (`z=20 km, d=80 km`).
3. **Bilinear interpolation across `660 km`:** `depthGridKm` jumps `600 → 700 km` without a `660 km` knot, producing max S-wave error at `z=660 km, d=1,550 km` (`+1.096s`) and `z=550 km, d=1,650 km` (`−0.950s`).
4. **Out-of-range domain errors (NOT validated outside `0–6,000 km × 0–700 km`):** Linear extrapolation beyond `6,000 km` (`6,200–8,000 km`) overestimates P by up to **`+15.449s`** and S by up to **`+20.893s`**; depth clamping above `700 km` (`710–750 km`) reaches **`4.496s` (P)** / **`8.049s` (S)**.

## Safety Impact (`PRE_ARRIVAL / POST_ARRIVAL / Blind Zone`)

- `blindZone` flips (`latency=20s`): **`1`** (table says NOT blind while TauP says blind: **`1`**)
- `blindZone` flips (`latency=5s`): **`1`** (table says NOT blind while TauP says blind: **`1`**)
- In-domain S-wave late (`table > taup`): `>1s`: `2`, `>2s`: `0`, `>5s`: `0`, max late: **`+1.096 s`**

## Artifacts

- `ml-pipeline/validate_ak135_taup.py`
- `ml-pipeline/output/ak135_taup_validation_report.json`
- `ml-pipeline/output/ak135_taup_errors.csv`
- `ml-pipeline/output/ak135_taup_heatmap_p.png`
- `ml-pipeline/output/ak135_taup_heatmap_s.png`
