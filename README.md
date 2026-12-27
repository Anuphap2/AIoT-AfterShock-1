# ASEAN Earthquake & Aftershock Risk Assessment (Hybrid AIoT)

ระบบต้นแบบแจ้งเตือนและประเมินความเสี่ยงอาฟเตอร์ช็อกในภูมิภาคอาเซียน (เน้นไทยและประเทศเพื่อนบ้าน) ด้วยสถาปัตยกรรม **Hybrid (Offline Python ML + Serverless Cloudflare Workers/D1 + React/Cloudflare Workers Static Assets)** ออกแบบให้ทำงานได้จริงภายใต้โควตาแพ็กเกจฟรีของ Cloudflare

- **Live Web App:** https://asean-aftershock-web.syncspace-api.workers.dev
- **สรุปภาษาเข้าใจง่ายสำหรับนำเสนอ:** [PRESENTATION_SUMMARY.md](PRESENTATION_SUMMARY.md)
- **Live Backend API (Workers + D1):** https://asean-aftershock-api.syncspace-api.workers.dev
  - Health Check: https://asean-aftershock-api.syncspace-api.workers.dev/api/health
  - Active Alerts: https://asean-aftershock-api.syncspace-api.workers.dev/api/alerts?activeOnly=1
  - Feed Latency & SLA: https://asean-aftershock-api.syncspace-api.workers.dev/api/latency
  - IoT Polling Endpoint: https://asean-aftershock-api.syncspace-api.workers.dev/api/iot/status?lat=13.7563&lon=100.5018

> **ขอบเขตทางวิทยาศาสตร์และคำเรียกที่เหมาะสม:** ระบบปัจจุบันมีความสามารถใน 3 ด้านแรก ได้แก่ **Earthquake Monitoring** (รับ Catalog และติดตามเหตุ), **Aftershock Forecasting** (ต้นแบบหลังเหตุหลัก), และ **Seismic Impact Estimation** (ประเมิน MMI/Vs30/เวลาเดินทางคลื่นเชิงทฤษฎี) — **ไม่ใช่ระบบ True Earthquake Early Warning (EEW)** ที่ตรวจจับคลื่น P จากสถานีจริงและแจ้งก่อนคลื่น S มาถึง

## สถานะความสามารถของระบบ (ตามหลักฐานที่มีจริง)

| หมวดความสามารถ | สถานะ | ขอบเขตและข้อจำกัดที่ตรวจพบ |
| :--- | :--- | :--- |
| **Earthquake Monitoring** | มีแล้ว (Prototype) | `USGS / EMSC / TMD` ผ่าน Cron ทุก 60 วินาที (เสถียร ~99% ใน 811 รอบแรก); ตัวอย่างสด `EMSC` (`n=7`) เป็น **observed live-ingestion latency เบื้องต้น** (`p50=489.4s`, `p95=807.6s` — ยังไม่ถือเป็น SLA ถาวร), `TMD` (`n=1`, `insufficient_sample`), `USGS` (`n=0`, `no_data`) |
| **Aftershock Forecasting** | ต้นแบบที่มีหลักฐานสนับสนุน | `LogReg-55 + Spatial ETAS + b-positive` + **Policy `V8`** (3-Tier + Two-Stage + Dynamic Latch): `WATCH` เงียบ `97.9%` (`233/238`, 2 ปีล่าสุด), `ELEVATED` 10 ปี (`5,158` เหตุ) **Precision `75.0%`**, Recall `47.5%`; 2 ปีล่าสุด (`1,120` เหตุ) `124/26/114` Precision `82.7%`, Recall `52.1%` — ไม่ใช่ระบบเตือนภัยชีวิต 80%/80% ทุกขนาด |
| **Seismic Impact Estimation** | มีแล้ว (1D Uncalibrated) | `Allen (2012)` MMI + `Vs30` + กรอบแอ่งดินอ่อนกรุงเทพฯ + ตาราง `AK135` 1D (`VALIDATED` เทียบ TauP ในโดเมน แต่ยังไม่เทียบสถานีตรวจวัดจริงในไทย/อาเซียน) |
| **True EEW** | **ยังไม่มี / ยังไม่ผ่านการพิสูจน์** | ข้อมูล Catalog สาธารณะช้ากว่าคลื่น S ระดับนาที จึงไม่สามารถอ้างเป็นการเตือนก่อนคลื่น S ในเหตุจริงได้ |

**ระยะทางและการเคลื่อนไหว (แยก 4 ระดับ):**

| ระดับ | สถานะ | หมายเหตุ |
| :--- | :--- | :--- |
| 1. **Hypocentral Distance** | มีแล้ว | คำนวณระยะแนวราบและแนวตรงถึงตำแหน่งผู้ใช้ (`haversineKm`, `hypocentralKm`) |
| 2. **Theoretical Wave Travel Time (`AK135` 1D)** | `VALIDATED` เทียบ TauP (ในโดเมนเท่านั้น) | `0–6,000 กม. × 0–700 กม.` — ยังไม่เทียบกับเวลาถึงสถานีจริงในประเทศไทย |
| 3. **Aftershock Migration** | **Research Only** | วิเคราะห์ย้อนหลัง `456` sequences (`2009–2026`) พบ **`NO_CONSISTENT_RADIAL_MIGRATION`** — ยังไม่อนุมัติเข้า ML |
| 4. **Rupture Propagation / Ground Deformation** | **ยังไม่มีข้อมูล** | ต้องอาศัย `finite-fault models`, `GNSS`, `InSAR` (Focal Mechanism/MT ไม่ได้บอกทิศทางการฉีกขาดโดยตรง) |

## โครงสร้างโปรเจกต์ (Monorepo)

```text
AIoT-AfterShock-1/
├── ml-pipeline/                # [Python] ดึงประวัติอาเซียน, ray-tracing AK135, ฝึกและส่งออกโมเดล
│   ├── 1_fetch_history.py      # ดึงข้อมูล USGS + EMSC ย้อนหลัง (Lat -11..29, Lon 92..141)
│   ├── 2_prepare_geo.py        # รวม GEM Global Active Faults + 16 รอยเลื่อนไทย (DMR) และ vs30_grid.json
│   ├── build_travel_time.py    # สร้างตารางเวลาคลื่น P/S 1D AK135 (ระยะ 0–6,000 กม., ความลึกจุดกำเนิด 0–700 กม., ใช้ชั้นความเร็วโลกถึง 2,200 กม.)
│   ├── export_primary.py       # ฝึกและส่งออก LogReg-55 + Spatial ETAS + b-positive (y48)
│   ├── eval_elevated_latch.py  # ทำซ้ำผลทดสอบ ELEVATED Latch 48 ชม. (126/48/112) จากโมเดลและเกณฑ์เดียวกัน
│   ├── eval_shadow_candidate.py # ตรวจเชิงสถิติ Phase 1 (Bootstrap 95% CI, McNemar, รายเหตุการณ์) สำหรับ +0.05
│   ├── exp_moment_tensor.py    # งานวิจัย Offline: ทดลอง Optional USGS Moment Tensor สำหรับ M≥5.6
│   ├── validate_ak135_taup.py  # งานวิจัย Offline: ตรวจเทียบ AK135 กับ ObsPy TauP (obspy==1.5.2, Python 3.12 แยก)
│   ├── exp_aftershock_migration.py # งานวิจัย Offline: วิเคราะห์ Aftershock Migration เชิงพรรณนา (2009–2026)
│   ├── train_watch.py          # โครงสร้างรอบพยากรณ์และการคำนวณ coverage()
│   ├── tests/                  # pytest (22 tests รวมตรวจ parity elevated_latch_report.json ↔ primary_report.json)
│   └── output/                 # primary_model.json, primary_report.json, elevated_latch_report.json, shadow_candidate_report.json, moment_tensor_report.json, travel_time_ak135.json, ak135_taup_*, operational_reliability_report.json, aftershock_migration_*
├── backend-api/                # [TypeScript] Cloudflare Workers + Hono + D1 (SQLite) + Cron (* * * * *)
│   ├── schema.sql              # ตาราง earthquakes, sequences, ingestion_runs, feed_receipts, feed_polls, alert_events, elevated_latches, alert_acks
│   ├── migrations/             # 0001_alert_revisions_latches_acks.sql (พร้อม idempotent PRAGMA check ใน CI)
│   ├── wrangler.jsonc          # การตั้งค่า D1 binding, Cron Trigger และ Observability Logs/Traces
│   ├── tests/                  # Vitest (47 tests รวมถึง parity 55×9 รอบ, S-wave downstream gate, lat/lon revision, ACK auth, AK135 0–700 กม.)
│   └── src/                    # REST API, Feed Fetcher (USGS/EMSC/TMD), Dedup, AK135, Alert Engine, ML Inference
├── frontend-web/               # [React + Vite] Tailwind CSS + daisyUI + Leaflet + Chart.js
│   ├── public/data/faults.geojson
│   └── src/                    # แผนที่, พยากรณ์อาฟเตอร์ช็อก, โหมดจำลอง, Virtual IoT, หน้า Back-test
└── firmware/
    └── esp32_alert_node/       # Arduino/ESP32 ยิง HTTPS GET /api/iot/status ทุก 15 วินาที
```

## โมเดลและสมการปัจจุบัน (`LogReg-55 + Spatial ETAS + b-positive`)

- **โมเดลหลัก:** Regularized Logistic Regression (`alpha = 5.0`) แบบพับ `StandardScaler` เป็นน้ำหนักเชิงเส้น (`primary_model.json` ขนาด **`10,670 bytes`** อยู่ในงบ `< 150 KB`, Worker Startup `~3 ms`)
- **เป้าหมาย (`y48`):** โอกาสเกิดอาฟเตอร์ช็อกขนาด `M ≥ 4.0` ที่ **เล็กกว่าเหตุหลักอย่างน้อย 0.1** ภายใน **48 ชั่วโมง** หลังเหตุหลัก (ไม่ลบ/ทำให้เป็นศูนย์สำหรับลำดับเหตุที่ภายหลังขยายขนาดใหญ่ขึ้น เพื่อไม่สอนโมเดลผิดว่า foreshock เป็นเหตุเงียบ)
  - **แยก `48h` ออกจาก `24h` อย่างเด็ดขาด:** API ส่ง **`mlProb48hM4`** / **`targetWindowHours: 48`** (และ **`asProb48hM4`** / **`probWindowH: 48`** บน `/api/iot/status`) สำหรับโมเดล `LogReg-55` ส่วน `mlProb24hM4` (RF-12 เดิม) และ `asProb24hM4` (Bayesian RJ89) เก็บเฉพาะค่าหน้าต่าง **24 ชั่วโมงจริงเท่านั้น** — ไม่นำค่า 48 ชม. ไปใส่ตัวแปร 24 ชม. อีกต่อไป
  - **Training–Serving Parity:** `liveForecast()` ดึงเหตุการณ์ช่วงต้น (`M ≥ 3.5`) ตามจานพื้นที่–เวลา **Wells–Coppersmith disk (`dt ∈ (0, 48 ชม.]`)** โดย **จงใจไม่กรอง `cluster_id`/`role`** เพราะต้องตรงกับ `ml-pipeline/train_watch.py:sequences(..., min_mag=3.5)` ที่ใช้ฝึกโมเดล (หากต้องการกรองตาม `cluster_id`/`role` ต้องฝึกโมเดล `export_primary.py` ใหม่ด้วยชุดข้อมูลที่จัดกลุ่มก่อน)
- **รอบพยากรณ์ 9 รอบ:** `1, 3, 5, 15, 30, 60, 360, 720, 1440` นาทีหลังเหตุหลัก
- **ตัวแปรทั้งหมด 55 ตัว:**
  - **27 ตัวแปรฐาน:** ลักษณะเหตุหลัก 12 ตัว + Temporal ETAS 2 ตัว + ความลึก 4 ตัว + ประวัติใกล้เคียง 100 กม. 5 ตัว + Spatial ETAS 4 ตัว
  - **14 ตัวแปรฟิสิกส์คงที่:** อัตราส่วน Gutenberg–Richter, พลังงานแผ่นดินไหวสะสม (2 ปี / 30 วัน / 7 วัน / 1 วัน), จำนวนกลุ่มเหตุ 50 กม. (1 วัน / 7 วัน), ความใกล้ชิดเวลาล่าสุด, ช่องว่างขนาด, เหตุใกล้ความลึกเดียวกัน, `is_shallow (≤ 25 กม.)`, `mag - 0.015 * min(depth, 200)`, และ `e30d - main_e`
  - **6 ตัวแปรไดนามิกช่วงต้น:** พลังงานลูกหลงเทียบเหตุหลัก, ช่องว่างเวลาตั้งแต่ลูกหลงล่าสุด, อัตราเกิดล่าสุด, จำนวน `M ≥ 4.5` / `M ≥ 5.0`, และ `max_as - main`
  - **8 ตัวแปร `b-positive` (*van der Elst 2021*):** ค่า `b-positive` และส่วนต่างการเปลี่ยนค่า (`dmc = 0.2`, แก้ discrete bin `0.15`, clip `[0.3, 2.5]`) ในรัศมี 100 กม., 30 วันล่าสุด, 250 กม., และหลังเหตุหลัก
- **เวลาคลื่น P/S (1D AK135):** สร้างจาก Snell's law Earth-flattening ray tracing (`travel_time_ak135.json` ขนาด **`15,828 bytes`**, ตาราง lookup ระยะ **0–6,000 กม.** × ความลึกจุดกำเนิด **0–700 กม.** โดยใช้ชั้นความเร็ว AK135 ลึกลงไปถึง **2,200 กม.** สำหรับคลื่นเลี้ยวกลับ) ใช้ตรงกันทั้ง `siteImpact` และ `aftershockTiming` — ไม่ Clamp เหตุลึก 300–700 กม. อีกต่อไป
  - **ผลตรวจสอบเทียบ TauP (Research Only — `validate_ak135_taup.py`):** ตรวจเทียบ `obspy==1.5.2` `TauPyModel(model='ak135')` (`3,007` จุดในโดเมน) ได้ผล **`VALIDATED`** ภายใต้เกณฑ์ที่กำหนดไว้ล่วงหน้า (`P: MAE 0.098s, P95 0.517s, Max +1.362s` · `S: MAE 0.113s, P95 0.523s, Max +1.096s`) — *เป็นการตรวจสอบความสอดคล้องกับแบบจำลอง 1D AK135 เท่านั้น ไม่ใช่การรับรองเวลาคลื่นจากสถานีจริงในประเทศไทย* (และ **ยังไม่แก้** ตาราง Production ในรอบนี้):
    - พบ **4 ข้อจำกัดที่ต้องรู้:** (1) 6 velocity knots ชั้น `1,200–2,200 กม.` ต่างจาก TauP `ak135` (`Vp −0.034..−0.069 km/s`), (2) ที่รอยต่อ `z=20 กม., d=100 กม.` ตารางให้ `Pn/s` (`17.49/29.43s`) แทน `Pg/Sg` ที่มาเร็วกว่าของ TauP (`16.903/28.444s`), (3) bilinear interpolation ข้าม `660 กม.` (`+1.096s` S ที่ `d=1,550 กม.`), และ (4) **นอกโดเมน** (`> 6,000 กม.` คลาดเคลื่อนสูงสุด **`+15.45s` P / `+20.89s` S**; `> 700 กม.` **`4.50s` P / `8.05s` S**)
    - รายงานเต็ม/CSV/Heatmaps: `ml-pipeline/output/ak135_taup_validation_report.json`, `ak135_taup_errors.csv`, `ak135_taup_summary.md`, `ak135_taup_heatmap_p.png`, `ak135_taup_heatmap_s.png`
- **Bayesian Update:** ใช้ `bayesMc = 3.5` ในการอัปเดตค่า `a` เพื่อคงความตรงกันกับโมเดล ML และรายงานค่า `catalogMcEstimated = 4.5` ควบคู่กันเพื่อความโปร่งใส
- **Model Registry (`/api/health`):** แยกชื่อโมเดลตามหน้าที่ชัดเจน (`aftershockWatch: LogReg-55 + Spatial ETAS + b-positive`, `legacyMlComparison: RandomForest-12`, `physicsModel: RJ89-Bayesian`, `spatialModel: Spatial-ETAS`, `travelTimeModel: AK135-1D (0-6000km, depth 0-700km)`) โดยคีย์ `walk.rf` ใน `primary_report.json` ยังคงชื่อเดิมไว้เพื่อความเข้ากันได้กับหน้าเว็บเก่า

## ผลหลัก: ทดสอบย้อนหลัง 10 ปี (5,158 เหตุ)

ช่วง `2016-12-14` ถึง `2026-12-14` เทรนใหม่ทุกปีด้วยข้อมูลก่อนหน้าเท่านั้น คำถามคือ จะมีอาฟเตอร์ช็อก `M ≥ 4` ใน 48 ชม. หรือไม่ (`eval_ten_year_backtest.py` → `output/ten_year_backtest_report.json`)

| ระดับ | เตือนถูก (`TP`) | เตือนผิด (`FP`) | พลาด (`FN`) | เงียบถูก (`TN`) | Precision | Recall | F1 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`ELEVATED` (Policy `V8`, ใช้อยู่จริง)** | **475** | **158** | **526** | **3,999** | **75.0%** | **47.5%** | **0.581** |
| `WATCH` (ไฟเหลือง ไม่มีเสียง) | 944 | 2,933 | 57 | 1,224 | 24.3% | 94.3% | 0.387 |

| ขนาดเหตุหลัก (`ELEVATED`) | จับได้ | Recall | Precision |
| :--- | :---: | :---: | :---: |
| `M4.8–5.2` | 124 / 511 | 24% | 89% |
| `M5.3–5.7` | 141 / 263 | 54% | 69% |
| `M5.8` ขึ้นไป | 210 / 227 | 93% | 72% |

- ฟิต ETAS ใหม่จากข้อมูลที่จบก่อนช่วงทดสอบ ตัวเลขชุดเก่าก่อนแก้ข้อมูลรั่วคือ `477 / 164 / 524 / 3,993`
- กฎ `V8` ออกแบบจากข้อมูล `2023-12` ถึง `2026-12` ปีท้ายๆ จึงไม่ใช่การทดสอบกฎที่อิสระเต็มที่
- ถือว่าข้อมูลมาถึงทันที ของจริงข้อมูลเปิดมาช้าราว 7–13 นาที
- Precision `82.7%` และ `M6.1+` ครบ `24/24` เป็นผลของ 2 ปีล่าสุด (`1,120` เหตุ) เท่านั้น ใน 10 ปี `M6.1+` จับได้ `125/135`

## ผลทดสอบ 2 ปีล่าสุด (Out-of-Time, 1,120 เหตุ)

ช่วงทดสอบ: **`2024-12-14` ถึง `2026-12-14`** (`n = 1,120`, เหตุหลักที่มีอาฟเตอร์ช็อกตามจริง `238` ลำดับ, เหตุที่ไม่มี `882` ลำดับ, ลูกหลง `M ≥ 4` รวม `1,098` เหตุ) เลือกเกณฑ์ `low` / `high` จากปี Validation (`2023-12-12..2024-12-12`, `ELEVATED_MIN_PREC = 0.70`) เท่านั้น

### 1. Walk-Forward (`meanBrier = 0.0923`, `meanECE = 1.11%`)

| ระดับ / ความล่าช้าข้อมูล | ถูก (`TP`) | ดังฟรี (`FP`) | เงียบหลุด (`FN`) | ไม่ดังถูกต้อง (`TN`) | ความแม่นเมื่อดัง | เก็บเหตุได้ | พลาดลูกหลง (`M ≥ 4`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`WATCH` (0 นาที)** | 233 | 740 | 5 (2.10%) | 142 | 23.9% | 97.9% | 6 / 1,098 (0.55%) |
| **`WATCH` (1 นาที)** | 233 | 739 | 5 (2.10%) | 143 | 24.0% | 97.9% | 7 / 1,098 (0.64%) |
| **`WATCH` (5 นาที)** | 230 | 739 | 8 (3.36%) | 143 | 23.7% | 96.6% | 17 / 1,098 (1.55%) |
| **`WATCH` (10 นาที)** | 223 | 735 | 15 (6.30%) | 147 | 23.3% | 93.7% | 38 / 1,098 (3.46%) |
| **`WATCH` (15 นาที)** | 220 | 735 | 18 (7.56%) | 147 | 23.0% | 92.4% | 56 / 1,098 (5.10%) |
| **`ELEVATED` (0 นาที, ไม่ค้างสถานะ)** | 103 | 48 | 135 (56.72%) | 834 | 68.2% | 43.3% | 219 / 1,098 (19.95%) |

### 2. Fixed 10-Year (`meanBrier = 0.0926`, `meanECE = 1.22%`)

| ระดับ / ความล่าช้าข้อมูล | ถูก (`TP`) | ดังฟรี (`FP`) | เงียบหลุด (`FN`) | ไม่ดังถูกต้อง (`TN`) | ความแม่นเมื่อดัง | เก็บเหตุได้ | พลาดลูกหลง (`M ≥ 4`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`WATCH` (0 นาที)** | 233 | 724 | 5 (2.10%) | 158 | 24.3% | 97.9% | 6 / 1,098 (0.55%) |
| **`ELEVATED` (0 นาที, ไม่ค้างสถานะ)** | 103 | 47 | 135 (56.72%) | 835 | 68.7% | 43.3% | 205 / 1,098 (18.67%) |

### 3. ผลทดลองปรับเสียงเตือน `ELEVATED` (Walk-Forward, ข้อมูลชุดเดียวกัน)

> **ทำซ้ำได้แล้ว (บนชุดข้อมูลเดิมในเครื่อง):** ผล Latch ด้านล่างสร้างซ้ำได้จาก `ml-pipeline/eval_elevated_latch.py` และบันทึกไว้ใน `ml-pipeline/output/elevated_latch_report.json` (CI ตรวจความสอดคล้อง JSON ด้วย `pytest`; ไฟล์ข้อมูลดิบ/แคชขนาดใหญ่ใน `ml-pipeline/data/` อย่าง `extended_raw_usgs.csv`, `elevated_design.npz` และ `elevated_base_catalog.npz` อยู่ใน `.gitignore`) โดยกำหนดเวลาสิ้นสุดเป็น **`originMs + 48 ชม.`** (ไม่ใช่ `firstElevatedAtMs + 48 ชม.`) เพื่อให้อยู่ในหน้าต่างเดียวกับเป้าหมาย `y48` ของโมเดล

| แนวทางที่ทดสอบ | ถูก (`TP`) | ดังฟรี (`FP`) | เงียบหลุด (`FN`) | ความแม่นเมื่อดัง | เก็บเหตุได้ | พลาดลูกหลง | ข้อสรุป |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| ปัจจุบัน (`LR-55` ไม่ค้างสถานะ) | 103 | 48 | 135 | 68.2% | 43.3% | 219 (19.9%) | ฐานปัจจุบัน |
| **ค้างสถานะ `ELEVATED` 48 ชม. (Baseline Latch)** | 126 | 48 | 112 | 72.4% | 52.9% | 162 (14.8%) | ฐานเดิมก่อนอัปเกรด Policy `V8` |
| **Policy `V8` (3-Tier + Safety Net + Two-Stage + Dynamic Latch)** | **124** | **26** | **114** | **82.7%** | **52.1%** | **171 (15.6%)** | **เปิดใช้จริงแล้ว** — Validation Precision `81.2%`, Test Precision **`82.7%`** (`+10.3%`), ลด FP **`−45.8%`** (`M4.8–5.2` FP `32 → 6`), `M5.8–6.0` Recall `61.5% → 84.6%`, `M6.1+` คง `24/24` |
| ยืนยัน 2 รอบติด (Latch เท่ากัน) | 115 | 41 | 123 | 73.7% | 48.3% | 198 (18.0%) | ไม่คุ้ม — `M6.1–6.5` หลุดจาก 15/15 → 12/15 |
| `ET-55` (200 ต้น, ไม่ Latch) | 92 | 49 | 146 | 65.2% | 38.7% | 229 (20.9%) | ไม่คุ้ม — แพ้ `LR-55` |
| `XGB-55` (ไม่ Latch) | 100 | 58 | 138 | 63.3% | 42.0% | 220 (20.0%) | ไม่คุ้ม — แพ้ `LR-55` |
| ผสม `LR & ET` เห็นตรงกัน (ไม่ Latch) | 89 | 41 | 149 | 68.5% | 37.4% | 249 (22.7%) | ไม่คุ้ม — หลุดเพิ่มมาก |
| เทรนตรง `M ≥ 5.0` (`LR-55`, `rp ≥ 0.60`) | 14 | 7 | 37 | 66.7% | 27.5% | 87 / 143 (60.8%) | ไม่คุ้ม — เหตุใหญ่น้อย พลาดมาก |

**การแยกตามขนาดเหตุหลัก (`LR-55` แบบ Latch 48 ชม., Walk-Forward):**

| ขนาดเหตุหลัก | จำนวนเหตุ | เตือนถูก | ดังฟรี | ความแม่นเมื่อดัง |
| :--- | :---: | :---: | :---: | :---: |
| `M4.8–5.2` | 861 | 54 / 121 (44.6%) | **32** | 62.8% |
| `M5.3–5.5` | 137 | 23 / 52 (44.2%) | 4 | 85.2% |
| `M5.6–6.0` | 85 | 25 / 41 (61.0%) | 5 | 83.3% |
| `M6.1–6.5` | 24 | 15 / 15 (100.0%)* | 3 | 83.3% |
| `M6.6+` | 13 | 9 / 9 (100.0%)* | 4 | 69.2% |

> **\*ข้อจำกัดขนาดตัวอย่าง (`M6.1+`):** โมเดลตรวจพบทั้ง 24 positive sequences ในชุดทดสอบ (`M6.1–6.5`: พลาดลูกหลง `5/97` หรือ `5.15%`, `FP=3`; `M6.6+`: พลาดลูกหลง `0/657`, `FP=4`) **แต่จำนวนตัวอย่าง `n = 24` น้อยเกินกว่าจะรับประกัน Recall 100% ในเหตุการณ์อนาคต**
>
> **ข้อสรุปเชิงวิจัยจากชุดทดลอง & Ceiling Diagnostic (`ml-pipeline/diagnose_ceiling.py` → `ml-pipeline/output/ceiling_diagnostic_report.json`):**
> - **Policy `V8` (`eval_policy_upgrade.py` → `policy_upgrade_report.json`):** แก้ปัญหาหลักที่ 43/48 FP เดิมยิงตั้งแต่นาทีที่ 1 (32/48 อยู่ใน `M4.8–5.2`) โดยใช้ Safety Net (`M ≥ 5.8`, ลึก `< 40 กม.`, Latch `48 ชม.`), Small-Event Gate (`M < 5.3` รอเหตุย่อย `M ≥ 3.5` อย่างน้อย 1 ครั้ง), และ Two-Stage Upgrade (`WATCH` + เหตุย่อย ≥ 2 ครั้ง → `ELEVATED`, Latch `24 ชม.`) ทำให้ Test Precision เพิ่มจาก `72.4% → 82.7%` (Val `81.2%`), ลด FP `48 → 26` (`−45.8%`), และคง `WATCH` Recall `97.9%`
> - **Ceiling Diagnostic (9,109 เหตุ `2009–2026`):**
>   - *Learning Curve:* Val PR-AUC นิ่งตั้งแต่ 5 ปี (`0.5890`) → 10 ปี (`0.5885`) → 15 ปี `n=7,476` (`0.5890`) — **ไม่ได้ตันที่จำนวนปีข้อมูล**
>   - *Feature Ablation:* `Top 5` (`0.6672`) แพ้ `55 ตัว` (`0.7248`) เกือบ 6% และตัดตัวแปร Permutation ≤ 0 เหลือ 47 ตัวได้ `0.7242` — **55 ตัวมีสัญญาณจริง (`sp_etas_rate` อันดับ 1)**
>   - *Model Capacity:* `LightGBM max_depth=3` (`0.7282–0.7290`), `XGBoost` (`0.7252`) และ `Blend LR+LGBM` (`0.7319`) ชนะ `LogReg-55` (`0.7248`, `10.7 KB`) แค่ **`+0.04%` ถึง `+0.71%`** — ยืนยันว่าเป็น *Information Ceiling* ของ Open Catalog (`M ≥ 3.5`) จึงคง `LogReg-55` ใน Production และชี้แนวทาง **Future Work** ไปที่การเพิ่ม Data Resolution (Micro-seismicity `M 1.5–3.4` จาก TMD + Focal Mechanism / CMT)

### 4. งานวิจัยเชิงพรรณนา Aftershock Migration (Research Only — 2009–2026)

วิเคราะห์ย้อนหลังจาก USGS catalog **`62,585` เหตุ** (`2007–2026`, `456` sequences ที่เข้าเกณฑ์ `48 ชม., M≥4.0, N≥5`) เทียบ Permutation Null Model (`B = 200` รอบ, expected false positive ที่ `p < 0.05` = `5.0%`) ด้วยสคริปต์ `ml-pipeline/exp_aftershock_migration.py` (**ไม่เพิ่มเข้า ML และไม่แก้ Production**):

| ชุดข้อมูล / กลุ่ม | Seqs | Med `ρ_radial` `[95% CI]` | Excess Drift (กม.) `[95% CI]` | ข้อสังเกต |
| :--- | :---: | :---: | :---: | :--- |
| **Primary (`48h, M≥4.0`)** | 456 | `+0.038` `[0.000, +0.086]` | `+0.65` `[+0.23, +1.05]` | `95% CI` แตะศูนย์ → **`NO_CONSISTENT_RADIAL_MIGRATION`** |
| Completeness (`48h, M≥4.5`) | 309 | `+0.030` `[0.000, +0.100]` | `+0.81` `[+0.36, +1.30]` | แนวโน้มอ่อนลงเล็กน้อย |
| `TRAIN` (`2009–2023`) / `VAL` / `TEST` (`2024–2026`) | 353 / 18 / 85 | `+0.056` / `+0.038` / **`−0.033`** | `+0.63` / `+0.58` / `+0.73` | สัญญาณบวกใน `TRAIN` **ไม่เกิดซ้ำใน `TEST`** |
| `Crustal` / `Subduction` | 111 / 345 | `+0.091` / `+0.025` | `+0.72` / `+0.63` | `95% CI` คร่อมศูนย์ทั้งคู่ (ยึดค่า JSON: Crustal `[−0.007, +0.175]`) |
| `M4.8–5.9` / `M6.0–6.9` / **`M7.0+`** | 311 / 105 / 40 | `+0.014` / `+0.067` / **`+0.099`** | `+0.20` / `+1.00` / **`+3.25`** | `M7.0+` เป็นสมมติฐานที่ยังต้องตรวจ finite-fault & STAI |
| Clean Depth (ตัด `10/33/35 กม.`) | 138 | `ρ_depth = −0.010` `[−0.083, +0.036]` | — | `sig 2-sided = 5.1%` (เท่ากับสุ่ม `5.0%`) |

- **คุณภาพข้อมูล Catalog:** ค่าความลึกค่าเริ่มต้น `35.0 กม.` ลดลงจาก `23.7%` (`2007–2012`) เหลือ `4.6%` (`2013–2018`) และ `6.6%` (`2019–2026`) ส่วน `10.0 กม.` เพิ่มเป็น **`31.8%`** (`2019–2026`) และไฟล์ CSV ไม่มีคอลัมน์ `horizontalError` / `depthError`
- รายงานเต็ม/CSV/กราฟ: `ml-pipeline/output/aftershock_migration_report.json`, `aftershock_migration_sequences.csv`, `aftershock_migration_summary.md`, `aftershock_migration_plots.png`

## แผนงานวิจัยต่อยอด (Research Roadmap)

| Workstream | ความสำคัญ | งานหลัก |
| :--- | :---: | :--- |
| **A — Aftershock Science** | Priority 1 | ตรวจความครอบคลุมและประโยชน์จริงของข้อมูล `M1.5–3.5` ในไทย/อาเซียน, ตรวจ Spatial ETAS / `b-value` ราย sequence และ calibration แยกภูมิภาค; ศึกษา finite-fault สำหรับ `M7.0+` |
| **B — Seismic Physics** | Priority 2 | เทียบเวลาคลื่น `AK135` กับสถานีตรวจวัดจริงในไทย/อาเซียน, ประเมิน MMI/`Vs30`, และพิจารณาแก้ 6 lower-mantle knots + `410/660 กม.` + out-of-domain guard แยกต่างหาก |
| **C — Operational Reliability** | Priority 1 | สะสม `feed_receipts` ต่อเนื่อง (ปัจจุบัน `EMSC n=7` เป็นค่าเบื้องต้นเท่านั้น, `TMD n=1`, `USGS n=0`), เก็บ `mt_observations` จนมีเหตุสดที่พบช่วง **`mt_detection_interval = [last_mt_not_found_at, first_mt_seen_at]`** (ยังไม่คำนวณ median MT availability latency), และเพิ่มประวัติ uptime รายแหล่งแทนการทับใน `feed_polls` |

## กฎเสียงเตือน IoT และฮาร์ดแวร์ ESP32

- **การจัดอันดับและกรองข้อมูล (`backend-api/src/services/alertEngine.ts`, `dedup.ts`):**
  - ลำดับความสำคัญแหล่งข้อมูล: `USGS > TMD > EMSC` (อัปเดตเมื่อแหล่งสำคัญกว่าหรือมี revision ใหม่กว่า)
  - **Overlapping Sequence Ranking (`assignClusterAndRole`):** ประเมิน active sequences ที่ครอบคลุมเหตุการณ์ใหม่ **ทั้งหมด** แล้วจัดอันดับด้วย `distKm / aftershockZoneKm` → `distKm` → `updatedMs` → `mainMag` (ไม่เลือกแค่เหตุที่ขนาดใหญ่กว่า)
  - **S-wave Pre-Arrival Gate (Type A vs Type B):**
    - **Type A (`PRE_ARRIVAL`):** ยิง Buzzer (`SHAKE_CRITICAL` = 3 / `SHAKE_ALERT` = 2, `alertId = shake:{id}:s{severity}`) **เฉพาะเมื่อ** `!blindZone && remainingSSec > downstreamLatencySec + 5s` โดย `downstreamLatencySec` วัดเฉพาะช่วงปลายทาง **Worker → ESP32 (`p95` จาก `alert_acks`)** หรือ fallback `20s` (poll 15s + margin 5s) — **ไม่นำ `origin → Worker receipt` มานับซ้ำ** เพราะ `remainingSSec` หักเวลาตั้งแต่เกิดเหตุไปแล้ว
    - **Type B (`POST_ARRIVAL`):** หากคลื่น S มาถึงแล้วหรืออยู่ใน Blind Zone จะรายงาน `alertReason: 'SHAKE_POST_ARRIVAL'`, `preArrivalWarning: false` และส่งเสียงหนึ่งครั้งเมื่อจุดนั้นสั่นชัดและเหตุ **M ≥ 5.0** (ใช้ `alertId` เดียวกับ Type A จึงไม่ดังซ้ำ) ส่วนเหตุเล็กกว่านั้น `buzzer: 0` (ไม่อ้างว่าเตือนก่อนคลื่นถึง)
    - **เสียงทุกแบบดังเฉพาะจุดที่คำนวณแล้วสั่นชัด (`MMI ≥ 4.0`)** ไม่ดูขนาดหรือระยะอย่างเดียวอีกต่อไป
  - **Persisted 48h `ELEVATED` Latch (`elevated_latches`):** เมื่อเหตุหลักเข้า `ELEVATED` ครั้งแรกภายใน 48 ชม. จะบันทึกค้างไว้ใน D1 จนถึง **`originMs + 48 ชม.`** (หน้าต่างเดียวกับ `y48`) และเก็บ `max_probability` แม้รอบถัดไปคะแนนลดลงมาที่ `WATCH` ก็ไม่ลบสถานะเดิม (`AFTERSHOCK_ELEVATED`, `buzzer: 2` เฉพาะจุดที่เหตุหลักสั่นชัด `MMI ≥ 4.0`)
  - **Event Revision Upsert (`alert_events`):** ใช้ `ON CONFLICT(alert_key) DO UPDATE` แทน `INSERT OR IGNORE` โดยเพิ่ม `revision` เมื่อ `severity`, `|Δmag| ≥ 0.05`, `|Δdepth| ≥ 1 กม.`, `|Δlat| ≥ 0.01°`, `|Δlon| ≥ 0.01°` หรือ `place` เปลี่ยน และใส่ `s{severity}` ใน `alertId` ของการสั่นเพื่อให้อุปกรณ์แจ้งเตือนซ้ำได้เฉพาะตอนยกระดับความรุนแรง (เช่น `2 → 3`)
  - `WATCH` และเหตุเก่า/ข้อมูลค้าง (`stale`) **ไม่ส่งเสียงเตือน**
- **Latency & Device Ack (`GET /api/latency`, `POST /api/iot/ack`):**
  - แยกชัดระหว่าง **`sourceLatencyP50Sec / sourceLatencyP95Sec`** (`origin → Worker receipt`, 7 วัน สูงสุด 2,000 แถว) กับ **`downstreamLatencyP95Sec`** (`Worker → ESP32`, จาก `alert_acks.delivery_lag_ms`) พร้อม `publishP50Sec` และ `publishToReceiptP50Sec`
  - **การจำแนกประชากร Latency (`classifyReceipt`):** ใช้ `trackingStartBySource` (`MIN(first_received_ms)` ต่อแหล่ง) แทนการใช้แค่ `origin_to_receipt <= 2 ชม.` เพื่อแยก **`live_ingestion`**, **`deploy_backfill`**, **`historical_update`** และ **`invalid_clock`** (กันข้อมูลก่อน deploy หลุดเข้า `p95Sec`) และซ่อน `p95Sec` (`null`, `slaStatus: 'insufficient_sample'`) เมื่อตัวอย่างน้อยกว่า `minP95Samples = 5`
  - **Prospective Moment Tensor Logging (`GET /api/mt/observations`, ตาราง `mt_observations`):** เก็บประวัติแบบ **append-only** สำหรับเหตุ `M ≥ 5.6` ใน 48 ชม. ล่าสุด (บันทึกทั้ง `mt_found`, `mt_not_found`, `fetch_error` และ `no_usgs_id` เพื่อกัน selection bias; แยก `origin_time_ms`, `first_seen_at_ms`, `checked_at_ms`, `first_mt_seen_at_ms`, `mt_update_time_ms`; เช็กซ้ำทุก 5 นาทีเมื่อยังไม่พบ / 30 นาทีเมื่อพบแล้ว; ไม่แก้โมเดลหรือการแจ้งเตือนใด ๆ) — *หมายเหตุระเบียบวิธี: `first_mt_seen_at_ms` ไม่เท่ากับเวลาที่เผยแพร่จริง จึงต้องรายงานเป็นช่วง `mt_detection_interval = [last_mt_not_found_at, first_mt_seen_at]` และยังไม่คำนวณ median MT availability latency จนกว่าจะมีเหตุสดใหม่ที่มี `mt_not_found` ก่อนพบจริง* — rollback: `DROP TABLE IF EXISTS mt_observations;`
  - `POST /api/iot/ack` ใช้ `INSERT OR IGNORE` + Unique Index `idx_alert_acks_unique(device_id, alert_id, ack_status)` กันบันทึกซ้ำตอน retry, รองรับ `ackStatus` (`received` / `accepted` / `buzzer_fired` / `muted`), คำนวณ **`downstreamLatencyP95Sec`** จากแถว `ack_status = 'received'` เท่านั้น และต้องมี Bearer token ตรงกับ secret `IOT_DEVICE_TOKEN` หรือ `MOTION_DEVICE_TOKEN` ถ้าไม่ตั้งทั้งสองค่าจะตอบ 503 และไม่บันทึก
- **Firmware (`firmware/esp32_alert_node/esp32_alert_node.ino`):**
  - ฝัง `ISRG Root X2` CA PEM + NTP (`configTime`) ไม่ปิดการตรวจ TLS
  - **Buzzer Critical Path + Lifecycle:** เก็บ `deviceReceivedMs` ทันทีหลัง `HTTP 200` (0ms ใน RAM) → บันทึก `alertState = "buzzer_started"` → **สั่ง Buzzer ดังทันทีโดยไม่รอ ACK/Retry** → หลังเสียงจบหรือกด MUTE จึงบันทึก `lastAlertId` เป็น `completed` (กันไฟดับกลางคันแล้วกลืน alert)
  - **Persistent 4-entry NVS ACK Ring Buffer:** เก็บ ACK สูงสุด 4 รายการ (`received` และ `buzzer_fired` / `muted`, dedup ด้วย `(alertId, ackStatus)`, timeout `3s`), บันทึก **`ackDroppedCount`** (`qDrop`) และแจ้งเตือน `[WARN]` ทุกครั้งเมื่อคิวเต็มจนต้องเขียนทับรายการเก่าสุด, และส่งออก **สูงสุด 1 รายการต่อรอบ poll** เฉพาะตอนไม่มี Buzzer เพิ่งดัง
  - `esp_task_wdt` 60 วินาที, WiFi timeout/reconnect, ไฟเหลืองกะพริบเมื่อออฟไลน์/ข้อมูลค้าง, ปุ่ม `MUTE` ตอบสนองระหว่างดัง; Serial log แสดง **`AS48h`** หรือ **`AS24h`** ตาม `probWindowH` จริงจาก Server
  - **สถานะ** คอมไพล์ด้วย Arduino ESP32 3.3.12 แล้ว ยังต้องทดสอบบนอุปกรณ์จริง

### LINE OA แจ้งเตือนตามตำแหน่งของแต่ละคน

ผู้ใช้เพิ่มเพื่อนแล้วส่งตำแหน่ง บอตจะทักก่อนเฉพาะเมื่อแรงสั่นที่จุดนั้นประเมินได้ MMI 5 ขึ้นไป เหตุละครั้ง เพื่อประหยัดโควตา ส่วนเหตุที่เบากว่านั้นผู้ใช้กด `เช็กตอนนี้` ในแชตได้โดยไม่ใช้โควตา เกณฑ์อยู่ที่ `PUSH_MMI` ใน `backend-api/src/services/lineBot.ts`

1. สร้างบัญชีที่ [LINE Official Account Manager](https://manager.line.biz/) แล้วเปิด Messaging API ในหน้าตั้งค่า
2. เปิด [LINE Developers Console](https://developers.line.biz/console/) คัดลอก Channel secret และออก Channel access token (long-lived)
3. คัดลอก `backend-api/.env.example` เป็น `backend-api/.env` แล้วใส่ 2 ค่านั้น ไฟล์นี้ไม่ขึ้น Git
4. ใน `backend-api` รัน `npm run line:check` เพื่อตรวจ token แล้วรัน `npm run line:setup` คำสั่งหลังจะสร้างตาราง deploy Worker ขึ้นระบบจริง เก็บค่าลับ และตั้งกับทดสอบ Webhook URL ให้ จากนั้นเปิด Use webhook ใน Console ถ้ายังปิดอยู่
5. ใน Official Account Manager ปิดข้อความตอบกลับอัตโนมัติและข้อความทักทาย เพราะบอตตอบเอง
6. รัน `npm run line:menu` เพื่อติดตั้งเมนูใต้แชต ภาพเมนูสร้างจาก `backend-api/assets/line/richmenu.html` โลโก้อยู่ที่ `docs/line/line-oa-logo.png`

ข้อความตอบกลับในแชตไม่นับโควตา ส่วนการแจ้งเตือนนับตามจำนวนผู้รับ เมื่อโควตาหมด LINE จะไม่ส่งและ log จะมี `line_push` พร้อม `http_429` เมื่อตั้ง `LINE_CHANNEL_SECRET` แล้ว ระบบจะเลิก broadcast แบบเดิม ห้ามตั้ง `LINE_TARGET_ID` เว้นแต่ต้องการส่งทุกเหตุใหญ่เข้าผู้รับนั้นด้วย

การ์ดเตือนบอกระดับแรงสั่นและระยะโดยประมาณของแต่ละคน พิมพ์ `เข้าใจแผ่นดินไหว` เพื่ออ่านความรู้ 5 เรื่อง หรือ `หลังหยุดสั่น` เพื่อดูสิ่งที่ควรทำต่อ ภาพในการ์ดอยู่ที่ `frontend-web/public/line/` และแก้ต้นฉบับได้ที่ `backend-api/assets/line/cards.html` (เปลี่ยนภาพแล้วให้เปลี่ยนเลขท้ายชื่อไฟล์ เพราะ LINE จำภาพเดิมไว้)

**ความเป็นส่วนตัว (PDPA):** บอตขอความยินยอมก่อนเก็บรหัสผู้ใช้ LINE และพิกัดปัดเศษราว 1 กม. ผู้ใช้ดูข้อมูลด้วย `ข้อมูลของฉัน` และถอนความยินยอมพร้อมลบทั้งหมดด้วย `ลบข้อมูล` หรือบล็อกบัญชี ประวัติการส่งลบหลัง 7 วัน นโยบายอยู่ที่ `frontend-web/public/privacy.html` ถ้าเปลี่ยนการใช้ข้อมูล ให้แก้หน้านั้นและเพิ่ม `CONSENT_VERSION` ใน `lineBot.ts` เพื่อขอความยินยอมใหม่

### แจ้งเตือนบนเว็บ (PWA + Web Push)

ใช้ Service Worker กับกุญแจ VAPID เท่านั้น ไม่มีบริการเสียเงิน เว็บจะเตือนเมื่อจุดของผู้ใช้อาจสั่นระดับ MMI 4 ขึ้นไป

1. ใน `backend-api` รัน `npm run push:keys` เพื่อสร้างกุญแจลง `.env` หรือ `.dev.vars` ถ้ามีอยู่ (ทั้งสองไฟล์ไม่ขึ้น git) แล้วรัน `npm run db:init:local`
2. ระบบจริง: รัน `npm run push:keys -- --remote` เพื่อเก็บกุญแจเป็น Worker secrets ถ้าเปลี่ยนกุญแจ ผู้ใช้เดิมต้องเปิดเว็บอีกครั้งเพื่อสมัครใหม่
3. ทดสอบ: หน้า `/forecast` กด "เปิดรับการแจ้งเตือน" กด "ทดสอบแจ้งเตือน" แล้วปิดแท็บภายใน 10 วินาที

ติดตั้งเป็นแอป: Chrome และ Edge มีปุ่ม "ติดตั้งแอป" ในการ์ดเดียวกัน เปิดเว็บครั้งเดียวแล้วเปิดหน้าแอปแบบออฟไลน์ได้ แต่ข้อมูลแผ่นดินไหวต้องใช้อินเทอร์เน็ตเสมอ เพื่อไม่ให้ข้อมูลเก่าดูเหมือนข้อมูลล่าสุด

iPhone และ iPad ต้องใช้ iOS 16.4 ขึ้นไป และเพิ่มเว็บไปยังหน้าจอโฮมก่อน แจ้งเตือนมาหลังมีข้อมูลเหตุการณ์แล้ว ไม่ใช่การเตือนล่วงหน้า

### ค่าแรงสั่นจาก ADXL345

ในหน้า **กล่องเตือน IoT** โหมดสด โมเดล 3 มิติแสดงไฟตามคำสั่ง API และการเตือนเฉพาะจุด ส่วนกราฟแสดงค่า RMS ย้อนหลัง 30 วินาที ค่า Peak และ X/Y/Z ล่าสุดจากเครื่องจริง โหมดจำลองไม่เชื่อมกับสตรีมนี้

1. ต่อวงจรตาม [ผัง 170 รู](frontend-web/public/models/wiring.html) และติดตั้งไลบรารีตามคู่มือ ใช้ ESP32 DEVKIT V1 แบบ 30 ขาและโมดูล I²C ที่รองรับ 3.3 V
2. ตั้ง Worker secret `MOTION_DEVICE_TOKEN` และใช้ค่าเดียวกันใน `MOTION_UPLOAD_TOKEN` ของ `firmware/esp32_alert_node/secrets.h` (คัดลอกจาก `secrets.h.example` ถ้ายังไม่มี) ไฟล์นี้ไม่ขึ้น Git ตั้ง `WIFI_SSID`, `WIFI_PASS`, ปลายทาง API และพิกัดให้ตรงตำแหน่งจริง อัปโหลดสเก็ตช์แล้วตรวจที่ Serial 115200 ถ้ายังใช้ชื่อ Wi-Fi เริ่มต้น บอร์ดจะอยู่ในโหมดทดสอบ USB ให้ส่ง `t` เพื่อลองไฟและเสียง
3. บอร์ดอ่านข้อมูลที่ 100 Hz ตามการตั้งค่าเซนเซอร์ ตัดแนวโน้มช้ารวมถึงแรงโน้มถ่วงออกก่อนหา RMS และ Peak ของเวกเตอร์สามแกนในแต่ละวินาที ส่วน X/Y/Z ยังรวมแรงโน้มถ่วง หน่วย mg คือหนึ่งในพันของ g ไม่ใช่ขนาดแผ่นดินไหว
4. เกณฑ์เริ่มต้นสำหรับทดลองใน `VibrationDetector.h` คือ RMS ≥ 60 mg สองรอบติดกัน เปิดไฟส้มและส่งเสียงสั้น 200 ms ครั้งเดียว มีช่วงพักเสียง 30 วินาที กด MUTE เพื่อหยุดเสียง ไฟแดงจาก API มีลำดับสูงกว่า เมื่อ RMS < 30 mg สองรอบติดกันจะสิ้นสุดการเตือน ไม่ใช้รอบที่บัซเซอร์ดังในการตัดสิน และยกเลิกการเตือนเฉพาะจุดเมื่อเซนเซอร์ขาดข้อมูล บอร์ดยังประเมินเองเมื่อ Wi-Fi ขาด
5. หลังซิงก์เวลา บอร์ดส่ง HTTPS POST ไปที่ `/api/iot/motion` ทุกวินาทีด้วย Bearer token หากไม่มี secret เฉพาะจะใช้ `IOT_DEVICE_TOKEN` ที่มีอยู่ ถ้าไม่มีทั้งสองค่าจะไม่รับการเขียน รับเฉพาะ `IOT_DEVICE_ID` ที่กำหนด (เริ่มต้น `esp32-node-01`) เบราว์เซอร์รับผ่าน WebSocket ที่เส้นทางเดียวกัน ข้อมูลจากเครื่องนี้และรหัสเครื่อง **เปิดให้ผู้เข้าชมเว็บไซต์ดู** ไม่มีข้อมูล Wi-Fi หรือพิกัดในสตรีม ไม่มีการเก็บตัวอย่างต่อวินาทีลง D1 เมื่อไม่มีค่าใหม่ครบ 5 วินาทีเว็บล้างค่าล่าสุด
6. เว็บแสดงแถบเตือนแรงสั่นเฉพาะจุดในโหมดสด ช่องทางภายนอกปิดตามค่าเริ่มต้น หากต้องการส่งด้วย ให้ตั้ง `MOTION_NOTIFY=1` บน Worker พร้อม Discord webhook หรือ LINE access token และ `LINE_TARGET_ID` ที่กำหนดไว้ จะไม่ส่งแรงสั่นไปยัง LINE แบบ broadcast

การกระแทก ย้ายกล่อง หรือเครื่องจักรอาจทำให้เกิดสัญญาณได้ ควรเก็บข้อมูลพื้นฐานจริงก่อนปรับเกณฑ์ ไม่มีการสร้างรายการเหตุแผ่นดินไหวหรือแก้ค่า MMI จากเซนเซอร์ตัวเดียว ต้นแบบยังไม่ผ่านการรับรองเพื่อใช้เตือนภัย

ไฟล์ Blender ทั้งสองแบบอยู่ใน [hardware](hardware) สร้างใหม่ด้วย `blender -b --factory-startup -P hardware/device.py` และเรียกอีกครั้งโดยเพิ่ม `-- --assembled` สำหรับรุ่นต่อสาย รุ่นประกอบย้ายตำแหน่งบอร์ด จอ ช่อง USB และช่องเสียงให้เข้ากับกล่อง พร้อมเพิ่มหูยึดฝาใสและใช้สกรู M3 ยาว 28 มม. ควรวัดโมดูลและระยะยึดกับของจริงก่อนผลิต

---

## การรันและทดสอบในเครื่อง (Local Development)

### 1. ML Pipeline & Parity Assets
```bash
cd ml-pipeline
uv sync --frozen
uv run --frozen python build_travel_time.py
uv run --frozen python export_primary.py
uv run --frozen python -m pytest -q
```
`export_primary.py` ส่งออก `primary_model.json`, `primary_report.json` และ `primary_samples.json` (55 เหตุ × 9 รอบ) ให้ชุดทดสอบ Backend ตรวจความตรงกันของ Python ↔ Worker

### 2. Backend API (Cloudflare Workers + Local D1)
```bash
cd backend-api
npm install
npm run typecheck
npm run db:init:local
npm test
npm run dev
# รันที่ http://127.0.0.1:8787
```

### 3. Frontend Web App (Vite)
```bash
cd frontend-web
npm install
npm test
npm run dev
# เปิดที่ http://localhost:5173 (ตั้ง proxy /api ไปยัง 127.0.0.1:8787 อัตโนมัติ)
```

---

## การ Deploy ขึ้น Cloudflare (Free Tier)

### Backend (Cloudflare Workers + D1)
```bash
cd backend-api
npx wrangler login
npx wrangler d1 create asean-aftershock-db
# นำ database_id ไปใส่ใน backend-api/wrangler.jsonc
npm run db:init:remote
npm run deploy
```

### Frontend (Cloudflare Workers Static Assets)
```bash
cd frontend-web
VITE_API_BASE_URL=https://asean-aftershock-api.syncspace-api.workers.dev npm run build
../backend-api/node_modules/.bin/wrangler deploy
```

### CI/CD อัตโนมัติ (`.github/workflows/deploy-cloudflare.yml`)
- ทุกครั้งที่ `push` หรือเปิด Pull Request เข้า `main` ระบบจะรัน `typecheck`, `vitest` (Backend + Frontend), `vite build` และ `pytest` (`ml-pipeline`) อัตโนมัติ
- เมื่อ `push` เข้า `main` จะตรวจ `PRAGMA table_info` เพื่อ migrate คอลัมน์ D1 แบบ idempotent และ Deploy ทั้ง Backend Worker + Frontend Static Assets ขึ้น Cloudflare อัตโนมัติด้วย Secret `CLOUDFLARE_API_TOKEN` *(ยืนยันแล้วผ่าน GitHub Actions run `#50525713243`)*
