# Project Handoff Guide (for GPT / Next AI Developer)

เอกสารนี้สรุปสถาปัตยกรรม สัญญาข้อมูล (API/ML Feature Contract) โครงสร้างไฟล์ คำสั่งทดสอบ/Deploy และข้อจำกัดทั้งหมดของโปรเจกต์ **ASEAN Earthquake & Aftershock Risk Assessment (Hybrid AIoT)** เพื่อให้พัฒนาต่อได้ทันทีโดยไม่ต้องไล่อ่านโค้ดใหม่ทั้งหมด

---

## 1. สถานะปัจจุบันและลิงก์ Production

- **Workspace Path:** `d:\project\AIoT-AfterShock-1`
- **GitHub Repository:** https://github.com/Anuphap2/AIoT-AfterShock-1 (`branch: main`, latest verified commit: `c6e419d`)
- **Live Web App (Cloudflare Workers Static Assets / Pages รุ่นล่าสุด):** https://asean-aftershock-web.syncspace-api.workers.dev
- **Live Backend API (Cloudflare Workers + D1 + Cron `*/5 * * * *`):** https://asean-aftershock-api.syncspace-api.workers.dev
- **Cloudflare D1 Database:**
  - `database_name`: `asean-aftershock-db`
  - `database_id`: `d00ef26b-950c-4c83-b95d-d95a257626c4`
  - `region`: `APAC`
  - `account_id`: `ba5ac2693d712afb5d9d9f2af839a76e`
- **CI/CD Workflow:** `.github/workflows/deploy-cloudflare.yml` (รัน Typecheck + Vitest + Build ผ่านเขียวแล้ว; เพิ่ม GitHub Secret `CLOUDFLARE_API_TOKEN` เพื่อเปิด Auto-Deploy บนทุก push)

---

## 2. กฎสำคัญที่ต้องรักษาไว้เมื่อพัฒนาต่อ (Non-Negotiable Constraints)

### 2.1 ความถูกต้องทางวิทยาศาสตร์ (Scientific Integrity)
1. **ไม่ทำนายแผ่นดินไหวล่วงหน้า:** ระบบใช้สำหรับ **Post-Mainshock Aftershock Forecasting** และ **Wave/Shaking Estimation ของเหตุการณ์ที่ตรวจพบแล้วหรือเหตุการณ์จำลอง** เท่านั้น ห้ามสร้างเวลานับถอยหลังหรือระบุเวลาเกิดของอาฟเตอร์ช็อกที่ยังไม่เกิดขึ้นจริง
2. **รักษาหน่วยมาตราขนาดเดิม:** เก็บและแสดง `magType` ตามต้นทาง (`Mw`, `mww`, `ML`, `mb`) ห้ามแปลงทุกค่าเป็น `Mw`
3. **ยอดสะสมซ้อนกัน (Cumulative Counts):** `M≥2`, `M≥3`, `M≥4`, `M≥5` เป็นยอดสะสมซ้อนกัน ห้ามบวกรวมกัน และต้องแสดงค่าความครบถ้วนของเครือข่าย (`mcEstimated`)
4. **Båth’s Law และ Foreshock Escalation:** `Mm - 1.2` เป็นค่าเฉลี่ยไม่ใช่เพดานสูงสุด หากมีเหตุการณ์ใหม่ขนาดใหญ่กว่า Mainshock เดิมเกิน `0.1` ในเขตเดียวกัน ต้องเลื่อนขั้นเป็น Mainshock ชั่วคราวใหม่ เปลี่ยนลูกก่อนหน้าเป็น `foreshock` โดยเก็บประวัติใน `sequences.escalation_history` และหากขนาดต่างกัน `<= 0.1` ให้ระบุ `role = "unclassified"`

### 2.2 ข้อจำกัด Cloudflare Workers Free Tier
1. **CPU ~10 ms / request & Bundle Limit:** ห้ามนำ Deep Learning หนักหรือ GeoTIFF ดิบไปรันบน Worker; โมเดลที่ส่งออกจาก `m2cgen` (`aftershock_model.js`) ต้องคงขนาด `< 150 KB` (ปัจจุบัน `53.1 KB`) และ `vs30_grid.json` ต้องเป็น Flat Array Lookup แบบ $O(1)$ (`122.8 KB`)
2. **ห้ามเขียน `interface Env` เอง:** ทุกครั้งที่แก้ binding ใน `backend-api/wrangler.jsonc` ให้รัน `npm run types` (`wrangler types`) เพื่ออัปเดต `worker-configuration.d.ts`
3. **ห้ามเก็บ Secret ในโค้ดหรือ `wrangler.jsonc`:** ใช้ `wrangler secret put` หรือ GitHub Secrets เท่านั้น

### 2.3 มาตรฐาน UI (`frontend-web`)
- ธีม Seismological Observatory (`observatory-light` / `observatory-dark` ใน `src/index.css`) ใช้ไอคอน SVG จาก `lucide-react` เท่านั้น (ไม่ใช้ Emoji เป็นไอคอน UI)
- ฟอร์มโหมดจำลองต้องรองรับการกรอกตัวเลขตรงพร้อม Validation (ไม่บังคับใช้เฉพาะ Slider) และต้องตรวจ `lat/lon`, `depth >= 0`, `Vp > Vs > 0`

---

## 3. โครงสร้าง Monorepo และหน้าที่ของแต่ละไฟล์

```text
d:\project\AIoT-AfterShock-1\
├── .github/workflows/deploy-cloudflare.yml  # CI/CD: test backend+frontend & deploy Cloudflare
├── implementation_plan.md                   # เอกสารสูตรแผ่นดินไหววิทยาอ้างอิง (USGS OAF / IPE)
├── รายงานระบบ_AIOT_แผ่นดินไหว.md             # เอกสารแนวคิดและข้อกำหนดงานวิจัย
├── README.md                                # คู่มือรันและ Deploy
├── ml-pipeline/                             # [Python 3.12+ / uv] Offline ML & Geo Pipeline
│   ├── pyproject.toml                       # dependencies: pandas, numpy, scipy, sklearn, xgboost, m2cgen, rasterio, shapely
│   ├── 1_fetch_history.py                   # ดึง USGS + EMSC (Lat -11..29, Lon 92..141) และตัดซ้ำ <=60s & <=50km
│   ├── 2_prepare_geo.py                     # สร้าง output/faults.geojson (GEM + 16 DMR ไทย) และ output/vs30_grid.json
│   ├── 3_train_export.py                    # cKDTree clustering, Time-based split 70/15/15, back-test, m2cgen export
│   ├── tests/test_pipeline.py               # pytest 3 เคส (ตรวจ DMR 16, Bangkok Vs30, JS parity ใน Node.js, time split)
│   └── output/                              # aftershock_model.js, modelParams.json, vs30_grid.json, backtest_metrics.json, plots/*.png
├── backend-api/                             # [TypeScript] Cloudflare Workers + Hono + D1 + Cron
│   ├── wrangler.jsonc                       # DB binding, Cron */5 * * * *, nodejs_compat, observability logs/traces
│   ├── schema.sql                           # ตาราง earthquakes, sequences, ingestion_runs
│   ├── worker-configuration.d.ts            # auto-generated โดย wrangler types
│   ├── src/
│   │   ├── index.ts                         # Hono routes + scheduled() Cron handler
│   │   ├── types.ts                         # Domain TypeScript types
│   │   ├── model/                           # คัดลอกจาก ml-pipeline/output/ (+ aftershock_model.d.ts)
│   │   └── services/
│   │       ├── fetcher.ts                   # USGS GeoJSON + EMSC FDSNWS + TMD Thailand XML/RSS + 8s timeout
│   │       ├── dedup.ts                     # Dedup (<=60s, <=50km, priority USGS>TMD>EMSC) + Sequence clustering/escalation
│   │       ├── seismic.ts                   # RJ89, Bayesian a, inverse Omori median wait, Båth, Wells94, Allen12 IPE, Vs30/Basin, P/S wave
│   │       └── mlInference.ts               # รวม aftershock_model.js (40%) + Bayesian RJ89 (60%)
│   └── tests/                               # Vitest 12 เคส (seismic.test.ts + api.test.ts)
├── frontend-web/                            # [React 19 + Vite 6 + Tailwind v4 + daisyUI v5]
│   ├── wrangler.jsonc                       # Cloudflare Workers Static Assets (directory: ./dist, SPA fallback)
│   ├── public/data/faults.geojson           # 1,060 active faults (1,044 GEM + 16 DMR Thailand)
│   └── src/
│       ├── App.tsx                          # แถบนำทาง, Live/Simulation switch, พิกัดผู้ใช้ (เมืองด่วน/กรอกตรง/GPS), 3 แท็บหลัก
│       ├── index.css                        # daisyUI custom themes (observatory-light / observatory-dark) + IBM Plex Thai/Mono
│       ├── types.ts                         # Frontend API response types
│       ├── lib/api.ts                       # Typed fetch client ใช้ VITE_API_BASE_URL
│       ├── lib/validation.ts                # Input validation + 4 ASEAN presets (แม่ลาว, แม่ทา, สะกาย M7.7, อันดามัน M7.0)
│       ├── lib/timeFormat.ts                # แปลงวินาที/ชั่วโมงเป็นรูปแบบ นาที+วินาที และเวลารอคอยภาษาไทย
│       ├── components/
│       │   ├── SeismicMap.tsx               # Leaflet + OSM/Esri/OpenTopoMap fallback + Faults + MMI Rings + P/S/Aftershock Wave Animation
│       │   ├── QuakeFeed.tsx                # รายการเหตุการณ์ + ยอดสะสม 24 ชม. + Mc badge + stale fallback notice
│       │   ├── AftershockPanel.tsx          # ตาราง 24h/72h/7d/30d + Bayesian/ML compare + Omori median wait + Chart.js Decay Curve
│       │   ├── WaveImpactPanel.tsx          # ระยะทาง, Vs30/Bangkok Basin (+0.25 MMI), MMI range, P/S นาที/วิ + ช่วงเวลาคลื่น Aftershock
│       │   ├── SimulationBar.tsx            # Preset + กรอกตัวเลขตรง + ปุ่มเพิ่มอาฟเตอร์ช็อก (+1) และทดสอบ Escalation (+0.6 M)
│       │   ├── VirtualIoTPanel.tsx          # จำลอง OLED 128x64, LED 4 ระดับ, Web Audio Buzzer, แสดง JSON /api/iot/status
│       │   └── BacktestView.tsx             # ตารางและกราฟ Chart.js แสดงผล Back-test จริงจาก Python
│       └── tests/validation.test.ts         # Vitest 3 เคส
└── firmware/
    └── esp32_alert_node/esp32_alert_node.ino # ESP32 HTTP GET Polling ไปที่ /api/iot/status ทุก 15 วินาที
```

---

## 4. ML Pipeline & Feature Contract (ห้ามสลับลำดับ Feature)

ข้อมูลที่เทรนล่าสุดใน `ml-pipeline`:
- **Catalog:** `30,187` เหตุการณ์จริงโซนอาเซียน (2019–2026, `Mc ≈ 4.50`) → จัดกลุ่มได้ `4,231` ชุด Mainshock อิสระ
- **Split:** Chronological Time-Based Split (`Train 70%: 2,961`, `Val 15%: 635`, `Test 15%: 635`)
- **Empirical ASEAN Omori-Utsu Fit:** `p = 0.90`, `c = 0.045 days`
- **Test Metrics (Held-Out):**
  - `RJ89_Baseline`: Brier `0.1445`, AUC `0.6651`, Recall `0.1964`, F1 `0.2839`
  - `Bayesian_RJ89`: Brier `0.1001`, AUC `0.8382`, Recall `0.2857`, F1 `0.4267`
  - `RandomForest` *(Active `m2cgen`, `53.1 KB`)*: **Brier `0.0882`**, AUC `0.8692`, **Recall `0.4375`**, **F1 `0.5868`**
  - `XGBoost`: Brier `0.0916`, **AUC `0.8778`**, Recall `0.3571`, F1 `0.5096`

### ลำดับ Feature Vector ของ `aftershock_model.js` (ต้องตรงกันทั้ง `3_train_export.py` และ `mlInference.ts`):
```ts
[
  0: main_mag,              // ขนาด Mainshock
  1: depth_km,              // ความลึก (กม.)
  2: dist_to_fault_km,      // ระยะห่างจากรอยเลื่อนที่ใกล้สุด (กม.)
  3: vs30,                  // ค่า Vs30 ณ ศูนย์กลาง (m/s)
  4: is_subduction,         // 1 = subduction, 0 = active shallow crustal
  5: bangkok_basin_flag,    // 1 = อยู่ในกรอบแอ่งดินอ่อน กทม., 0 = นอกกรอบ
  6: early_as_count_6h,     // จำนวนอาฟเตอร์ช็อกที่สังเกตได้จริง
  7: early_max_as_mag_6h,   // ขนาดอาฟเตอร์ช็อกสูงสุดที่สังเกตได้
  8: rj_prior_prob_24h,     // ความน่าจะเป็นฐานจาก RJ89 (24 ชม., M>=4.0)
  9: bayesian_prob_24h      // ความน่าจะเป็นหลัง Bayesian Update (24 ชม., M>=4.0)
]
```
> **หมายเหตุ:** หากแก้โมเดลหรือฟีเจอร์ใน `ml-pipeline/3_train_export.py` สคริปต์จะคัดลอก `aftershock_model.js`, `modelParams.json`, `vs30_grid.json`, `backtest_metrics.json` ไปยัง `backend-api/src/model/` อัตโนมัติ แต่ต้องอัปเดต `featureVector` ใน `backend-api/src/services/mlInference.ts` ให้ตรงกันด้วย

---

## 5. Backend REST API Contract (`backend-api/src/index.ts`)

| Endpoint | Method | หน้าที่หลัก |
| --- | --- | --- |
| `/api/health` | `GET` | สถานะ Worker, ชื่อโมเดล, จำนวนเหตุการณ์ใน D1, ผล Ingestion ล่าสุด |
| `/api/sync` | `POST` | สั่งดึงฟีด USGS + EMSC + TMD และบันทึกลง D1 ทันที (เหมือน Cron `*/5 * * * *`) |
| `/api/quakes?hours=168&minMag=2.0` | `GET` | คืนรายการเหตุการณ์หลังตัดซ้ำ + `cumulativeCounts24h` + `mcEstimated` + `stale` flag |
| `/api/aftershock/:id?userLat=&userLon=` | `GET` | คำนวณพยากรณ์อาฟเตอร์ช็อก + Bayesian update จากอาฟเตอร์ช็อกจริงใน D1 + ผลกระทบ ณ พิกัดผู้ใช้ |
| `/api/predict` | `POST` | คำนวณแบบ Stateless สำหรับพารามิเตอร์กำหนดเอง |
| `/api/simulate` | `POST` | โหมดจำลอง รองรับ `injectedAftershocks: number[]`, ทดสอบ Bayesian Updating และ Foreshock Escalation โดยไม่เขียนลง D1 |
| `/api/iot/status?lat=&lon=` | `GET` | Payload ขนาดกะทัดรัด (`< 500 bytes`) สำหรับบอร์ด ESP32 (`level` 0–3, `led`, `buzzer`, `mag`, `distKm`, `mmi`, `asProb24hM4`) |
| `/api/metrics/backtest` | `GET` | ส่ง `backtest_metrics.json` ให้แท็บ Back-test บนหน้าเว็บ |

---

## 6. คำสั่งรัน ทดสอบ และ Deploy (Local & Production)

### รันทดสอบทั้งหมด
```powershell
# 1. Python ML Pipeline (3 pytest cases)
cd d:\project\AIoT-AfterShock-1\ml-pipeline
uv run pytest -v

# 2. Backend API (tsc + 12 vitest cases)
cd d:\project\AIoT-AfterShock-1\backend-api
npm run typecheck
npm test

# 3. Frontend Web (3 vitest cases + tsc + vite build)
cd d:\project\AIoT-AfterShock-1\frontend-web
npm test
npm run build
```

### รันพัฒนาในเครื่อง (Local Dev)
```powershell
# Terminal 1: Cloudflare Worker + Local D1 (http://127.0.0.1:8787)
cd d:\project\AIoT-AfterShock-1\backend-api
npm run db:init:local
npm run dev

# Terminal 2: Vite React Dev Server (http://localhost:5173, proxy /api -> 8787)
cd d:\project\AIoT-AfterShock-1\frontend-web
npm run dev
```

### Deploy ขึ้น Cloudflare ด้วยมือ (Wrangler ล็อกอินไว้แล้ว)
```powershell
# Deploy Backend Worker + Remote D1 Schema
cd d:\project\AIoT-AfterShock-1\backend-api
npx wrangler d1 execute asean-aftershock-db --remote --file=./schema.sql --yes
npm run deploy

# Build & Deploy Frontend Static Assets
cd d:\project\AIoT-AfterShock-1\frontend-web
$env:VITE_API_BASE_URL="https://asean-aftershock-api.syncspace-api.workers.dev"
npm run build
..\backend-api\node_modules\.bin\wrangler.cmd deploy
```

---

## 7. จุดที่ต่อยอดได้ทันที (Recommended Backlog for GPT)

1. **เปิด Auto-Deploy เต็มรูปแบบบน GitHub Actions:** เพิ่ม Secret `CLOUDFLARE_API_TOKEN` (สิทธิ์ `Workers Scripts: Edit`, `D1: Edit`) ใน GitHub Repo Settings เพื่อให้ `.github/workflows/deploy-cloudflare.yml` deploy อัตโนมัติทุกครั้งที่ push ขึ้น `main`
2. **ใช้ USGS Global Vs30 GeoTIFF จริง:** ดาวน์โหลด `global_vs30.tif` วางใน `ml-pipeline/data/global_vs30.tif` แล้วรัน `uv run python 2_prepare_geo.py` และ `3_train_export.py` (โค้ด `rasterio` crop เตรียมไว้แล้ว)
3. **ยกระดับแบบจำลองเวลาเดินทางคลื่น (`AK135` / `IASP91`):** สร้างตาราง 1D Travel-Time Lookup แบบเบา (ระยะ 0–2,000 กม. × ความลึก 0–300 กม.) จาก `ObsPy` ใน `ml-pipeline` แล้วส่งออกเป็น JSON ให้ `backend-api` ใช้แทนความเร็วคงที่ $V_p=6.0, V_s=3.5$ สำหรับแผ่นดินไหวระยะไกลเกิน 200 กม.
4. **แบ่ง Chunk หน้าเว็บ (`manualChunks`):** แยก `leaflet` และ `chart.js` ใน `frontend-web/vite.config.ts` เพื่อลดขนาด Main JS Bundle ให้ต่ำกว่า 500 kB และโหลดเร็วขึ้นบนมือถือ
5. **แจ้งเตือนอัตโนมัติ (Telegram / Discord / LINE Webhook):** เพิ่มการยิง Webhook ใน `backend-api/src/index.ts` ภายใน `runIngestionCycle` เมื่อพบเหตุการณ์ใหม่ `M >= 5.0` หรือ `estimatedMmi >= 4.0` ณ พิกัดที่ตั้งไว้ (เก็บ Token ด้วย `wrangler secret put`)
6. **ทดสอบฮาร์ดแวร์ ESP32 จริง + จอ OLED SSD1306:** ต่อยอด `firmware/esp32_alert_node/esp32_alert_node.ino` เพื่อแสดงผลลงจอ I2C OLED จริงและเพิ่ม optional STA/LTA จาก MPU6050
7. **เพิ่ม `dist_to_fault_km` จริงในฝั่ง Runtime API:** ปัจจุบัน `mlInference.ts` ใช้ค่า default `15.0 km` หากไม่ส่ง `distToFaultKm` เข้ามา สามารถ precompute ตารางระยะห่างรอยเลื่อนแบบกริด `0.25°` (`fault_dist_grid.json` ~65 KB) จาก `2_prepare_geo.py` เพื่อให้ Worker ค้นหาใน $O(1)$ ได้แม่นยำขึ้น
