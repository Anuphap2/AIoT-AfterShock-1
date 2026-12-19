# เช็กแผ่นดินไหว · ASEAN Earthquake & Aftershock Risk Assessment (Hybrid AIoT)

ระบบต้นแบบติดตามแผ่นดินไหวและประเมินความเสี่ยงอาฟเตอร์ช็อกในภูมิภาคอาเซียน (เน้นประเทศไทยและประเทศเพื่อนบ้าน) ด้วยสถาปัตยกรรม **Hybrid AIoT** — รวม **Offline Python ML Pipeline + Serverless Cloudflare Workers / D1 + React / Tailwind CSS / daisyUI / Leaflet / Chart.js + ESP32 Alert Node** ออกแบบให้ใช้งานได้จริงภายใต้แพ็กเกจฟรีของ Cloudflare

<p align="center">
  <a href="https://asean-aftershock-web.syncspace-api.workers.dev"><img alt="Live Web App" src="https://img.shields.io/badge/Live_Web-Cloudflare_Workers-0B5D63?style=for-the-badge" /></a>
  <a href="https://asean-aftershock-api.syncspace-api.workers.dev/api/health"><img alt="API Health" src="https://img.shields.io/badge/API_Health-Workers_%2B_D1-126343?style=for-the-badge" /></a>
  <img alt="Frontend Stack" src="https://img.shields.io/badge/Frontend-React_19_%7C_Vite_6_%7C_Tailwind_v4-10282C?style=for-the-badge" />
  <img alt="Hardware" src="https://img.shields.io/badge/IoT-ESP32_WROOM--32-C25E0A?style=for-the-badge" />
</p>

- **Live Web App:** https://asean-aftershock-web.syncspace-api.workers.dev
- **Live Backend API:** https://asean-aftershock-api.syncspace-api.workers.dev
  - Health Check: https://asean-aftershock-api.syncspace-api.workers.dev/api/health
  - IoT Polling Endpoint: https://asean-aftershock-api.syncspace-api.workers.dev/api/iot/status?lat=13.7563&lon=100.5018

> **ขอบเขตทางวิทยาศาสตร์:** ระบบทำหน้าที่ประเมินความเสี่ยง **หลังเกิดแผ่นดินไหวหลัก (Post-Mainshock Forecasting)** และคำนวณแรงสั่นสะเทือน (MMI) / เวลาเดินทางของคลื่นสำหรับเหตุการณ์ที่ตรวจพบแล้วเท่านั้น **ไม่ใช่ระบบทำนายวัน-เวลาเกิดแผ่นดินไหวล่วงหน้า**

---

## สารบัญ

- [ภาพรวมหน้าจอ (Screenshots)](#ภาพรวมหน้าจอ-screenshots)
- [สถาปัตยกรรมระบบ (Architecture)](#สถาปัตยกรรมระบบ-architecture)
- [ฟีเจอร์หลักทั้ง 4 หน้า](#ฟีเจอร์หลักทั้ง-4-หน้า)
- [API Endpoints](#api-endpoints)
- [โครงสร้างโปรเจกต์ (Monorepo)](#โครงสร้างโปรเจกต์-monorepo)
- [สรุปโมเดล ML และผลทดสอบย้อนหลัง](#สรุปโมเดล-ml-และผลทดสอบย้อนหลัง)
- [การรันและทดสอบในเครื่อง (Local Development)](#การรันและทดสอบในเครื่อง-local-development)
- [การ Deploy ขึ้น Cloudflare & CI/CD](#การ-deploy-ขึ้น-cloudflare--cicd)
- [เอกสารเพิ่มเติมในคลัง](#เอกสารเพิ่มเติมในคลัง)

---

## ภาพรวมหน้าจอ (Screenshots)

### 1. สถานการณ์จริง (Live Monitor — Desktop `1440×900`)
แสดงผลประเมินความสั่นในพื้นที่ของผู้ใช้ (`MMI`) แยกชัดเจนจากโอกาสอาฟเตอร์ช็อกบริเวณจุดเกิดเหตุ พร้อมแผนที่ Leaflet คู่กับรายการแผ่นดินไหว 7 วัน ตัวกรองขนาด (`ทั้งหมด / M4+ / M5+`) คู่มือ `3 ขั้นตอน` และสรุปแนวโน้ม 4 ช่วงเวลา (`24 ชม. / 3 วัน / 7 วัน / 30 วัน`)

![Live Monitor Desktop](docs/screenshots/01-live-desktop.png)

### 2. โหมดจำลองเหตุการณ์ (Simulation — Desktop `1440×900`)
แถบคาดลายเฉียง `สถานการณ์จำลอง · ไม่ใช่เหตุจริง` พร้อมปุ่ม `กลับสู่เหตุจริง` เลือกเหตุตัวอย่าง 4 กรณี (`แม่ลาว`, `แม่ทา`, `สะกาย`, `อันดามัน`) หรือปักจุดเองบนแผนที่ ปรับขนาด/ความลึก/Vp/Vs ได้ทางขวา เล่นคลื่น P/S แบบ animation ใต้แผนที่ และเลื่อนไทม์ไลน์อาฟเตอร์ช็อก 9 จุด (ครอบคลุม 48 ชม.) ด้านล่าง

![Simulation Mode Desktop](docs/screenshots/02-simulation-desktop.png)

### 3. หน้าจอจำลองกล่องเตือน IoT (`ESP32` — Desktop `1440×900`)
จำลองบอร์ด `ESP32 WROOM-32` พร้อมหน้าจอ OLED, ไฟ LED 4 ระดับ (`L0–L3`), ปุ่มทดสอบเสียงแจ้งเตือนผ่าน Web Audio API (มีปุ่มหยุด), กล่องดู Raw JSON Endpoint แบบคัดลอกได้ และคำอธิบายเหตุผลของ Alert Engine (ดังครั้งเดียวต่อเหตุสด / เฝ้าเงียบ / Fail-safe เมื่อข้อมูลล่าช้า)

![IoT ESP32 Simulator](docs/screenshots/03-iot-esp32.png)

### 4. ความแม่นยำระบบ (Back-test Metrics — Desktop `1440×900`)
สลับวิธีทดสอบ (`ฝึกใหม่ทุก 3 เดือน` / `ฝึกครั้งเดียว`) และเวลาหน่วงได้ทันที แสดง 3 KPI หลัก (`เฝ้าระวังทัน`, `Precision`, `ความคลาดเคลื่อน ECE`) ตารางผลทดสอบ 48 ชม. กราฟ Bar (`Brier / F1`) คู่ Line (`Calibration`) พร้อม accordion ดูผลรายรอบ 9 ช่วงเวลาและเทียบโมเดลรุ่นเดิม

![Back-test Metrics](docs/screenshots/04-backtest-metrics.png)

### 5. โหมดมืด (`observatory-dark`) & หน้าจอมือถือ (`390×844`)

| โหมดมืด (`1440×900`) | มือถือ (`390×844`) |
| :---: | :---: |
| ![Dark Mode](docs/screenshots/05-dark-mode.png) | ![Mobile Live View](docs/screenshots/06-mobile-live.png) |

---

## สถาปัตยกรรมระบบ (Architecture)

```mermaid
flowchart LR
  subgraph Sources["แหล่งข้อมูลเปิด (Real-time Feeds)"]
    USGS["USGS"]
    EMSC["EMSC"]
    TMD["กรมอุตุนิยมวิทยา (TMD)"]
  end

  subgraph Backend["Cloudflare Workers + D1 (backend-api)"]
    Cron["Cron Trigger (* * * * *)"]
    API["Hono REST API"]
    DB[("D1 SQLite\n(earthquakes, sequences, receipts)")]
    ML["Inference Engine\n(RF / XGBoost / Spatial ETAS / RJ89 / IPE)"]
    Cron --> DB
    API --> DB
    API --> ML
  end

  subgraph Offline["Offline Python Pipeline (ml-pipeline)"]
    Hist["History + Faults (GEM/DMR) + Vs30"]
    Train["Walk-forward Back-test & Export"]
    Hist --> Train
  end

  subgraph Clients["ผู้ใช้งานและอุปกรณ์"]
    Web["React Web App (frontend-web)\nLeaflet + Chart.js + daisyUI"]
    ESP["ESP32 Alert Node (firmware)\nOLED + LED L0-L3 + Buzzer"]
  end

  Sources --> Cron
  Train -. "model JSON & report" .-> ML
  API --> Web
  API --> ESP
```

---

## ฟีเจอร์หลักทั้ง 4 หน้า

| หน้า / โหมด | องค์ประกอบสำคัญ | สิ่งที่ผู้ใช้ทำได้ |
| :--- | :--- | :--- |
| **สถานการณ์จริง** (`live`) | Status bar, Hero แบ่ง 8/4 (ขอบซ้าย 4px), Step Guide `3 ขั้นตอน`, แผนที่ Leaflet + Layer Popover, Quake Feed 2 บรรทัด, สรุป 4 ช่วงเวลา + Academic Drawer | เลือกพื้นที่ (7 พื้นที่ยอดนิยม / GPS / ปักหมุด / พิกัดเอง), กรอง `M4+/M5+`, เปิดรอยเลื่อน 16 แห่งไทย + GEM, ดูกราฟลดทอน Omori-Utsu & ค่าธรณีวิทยา (`Vs30`, `P/S/S−P`, `R_hyp`, รัศมีรอยแตก) |
| **จำลองเหตุ** (`simulation`) | แถบคาดลายเฉียง, Radio-circle presets, แผนที่ + Wave Playback Bar, แผง `ปรับค่าจำลอง` (`−/+` steppers), ไทม์ไลน์ 9 จุด (48 ชม.) | เลือกสถานการณ์จำลองหรือปักจุดเอง, ปรับ `M / ความลึก / รอยเลื่อน / Vp / Vs`, ฉีดลูกอาฟเตอร์ช็อกเพิ่มเอง (`+0.6 M`), เล่นคลื่น `1×/5×/15×`, สุ่มชุดอาฟเตอร์ช็อก 48 ชม. และเล่นไทม์ไลน์ |
| **IoT (ESP32)** (`iot`) | หน้าจอจำลอง `ESP32 WROOM-32`, OLED, ไฟ LED `L0–L3`, ปุ่มเสียงทดสอบ, Dark Endpoint/JSON Inspector, การ์ดสถานะ Alert Engine | กดลองฟังเสียงเตือนและหยุดเสียง, คัดลอก JSON payload จริง, ตรวจสอบเหตุผลที่สั่งเสียงหรือเงียบ, รองรับโหมด Fail-safe เมื่อข้อมูลล่าช้าหรือหาย |
| **ความแม่นยำ** (`backtest`) | ตัวเลือกวิธีทดสอบ & หน่วงเวลา, 3 KPI การ์ด, ตาราง 48 ชม., กราฟ Brier/F1 & Calibration, 2 accordion เชิงลึก | สลับ `ฝึกใหม่ทุก 3 เดือน` / `ฝึกครั้งเดียว`, จำลองหน่วงเวลา, เทียบ `RF + Spatial ETAS`, `XGBoost`, `LightGBM`, ดูผลรายรอบ 9 รอบ (`เฝ้าเงียบ / ระดับสูง`) และโมเดลรุ่นเดิม (`RJ89 / Bayesian / Hybrid`) |

**ความสามารถด้าน UX & การเข้าถึง:**
- รองรับ **2 ธีม** (`observatory-light` / `observatory-dark` ตาม Token ที่กำหนด + dark-filtered map tiles)
- Responsive ตั้งแต่ **`320px`** (Mobile Bottom Nav + Location Picker Bottom Sheet + สลับ `รายการ / แผนที่`) จนถึง **`1536px+`** (Desktop 12-column grid)
- ฟอนต์ **`Noto Sans Thai`** + **`IBM Plex Mono`** (`tabular-nums`), รองรับคีย์บอร์ด (`Tab`, `Escape`), และเคารพ `prefers-reduced-motion`
- จัดการข้อผิดพลาดครบทุกสถานะ: `Loading Skeleton`, `Empty`, `Filtered-Out`, `Stale (ข้อมูลเดิม)`, `Offline`, และ `Invalid Input`

---

## API Endpoints

Base URL: `https://asean-aftershock-api.syncspace-api.workers.dev`

| Method | Endpoint | คำอธิบาย |
| :--- | :--- | :--- |
| `GET` | `/api/health` | ตรวจสถานะ API, โมเดล, จำนวนเหตุการณ์ที่บันทึก และผลการซิงก์ล่าสุด |
| `GET` | `/api/quakes?hours=168&minMag=2` | รายการแผ่นดินไหวย้อนหลัง + ยอดสะสม 24 ชม. + ค่า `Mc` |
| `POST` | `/api/sync` | สั่งดึงและรวมข้อมูลสดจาก USGS, EMSC และ TMD เข้า D1 |
| `GET` | `/api/aftershock/:eventId?userLat=&userLon=` | ประเมินแรงสั่นสะเทือน (MMI), เวลาคลื่น และโอกาสอาฟเตอร์ช็อกสำหรับเหตุจริง |
| `POST` | `/api/simulate` | คำนวณสถานการณ์จำลองพร้อมชุดอาฟเตอร์ช็อกและพารามิเตอร์คลื่น |
| `GET` | `/api/iot/status?lat=&lon=&eventId=` | Payload สถานะสำหรับอุปกรณ์ ESP32 (`level`, `led`, `buzzer`, `alertId`, `shouldAlert`, `stale`) |
| `GET` | `/api/metrics/backtest` | ผลทดสอบย้อนหลัง `primaryReport` และตารางเปรียบเทียบโมเดล `byHour` |
| `GET` | `/api/latency` | ข้อมูลเวลารับฟีด (`feed_receipts` / `feed_polls`) แยกตามแหล่ง |

---

## โครงสร้างโปรเจกต์ (Monorepo)

```text
AIoT-AfterShock-1/
├── docs/
│   └── screenshots/              # ภาพหน้าจอจริงของทั้ง 4 หน้า, Dark Mode และ Mobile
├── ml-pipeline/                  # [Python / uv] ดึงข้อมูลประวัติ เตรียมรอยเลื่อน/Vs30 ฝึกและส่งออกโมเดล
│   ├── 1_fetch_history.py        # ดึงประวัติ USGS + EMSC (Lat -11..29, Lon 92..141)
│   ├── 2_prepare_geo.py          # รวม GEM Global Active Faults + 16 รอยเลื่อนไทย (DMR) + vs30_grid.json
│   ├── 3_train_export.py         # Clustering, time-split back-test และ export โมเดล
│   ├── compare_watch.py          # ทดสอบ walk-forward vs fixed training
│   ├── export_primary.py         # ส่งออก primary_model.json, primary_report.json, context.json
│   └── output/                   # โมเดล JS/JSON, ผล backtest และกราฟ
├── backend-api/                  # [TypeScript] Cloudflare Workers + Hono + D1 (SQLite) + Cron
│   ├── schema.sql                # ตาราง earthquakes, sequences, ingestion_runs, feed_receipts, feed_polls
│   ├── wrangler.jsonc            # D1 binding, Cron Trigger (* * * * *), observability
│   └── src/                      # REST API, dedup/clustering, RJ89/Bayesian/IPE, ML inference
├── frontend-web/                 # [React 19 + Vite 6] Tailwind v4 + daisyUI v5 + Leaflet + Chart.js
│   ├── public/data/faults.geojson
│   └── src/
│       ├── App.tsx               # Shell, Header, Location Picker Bottom Sheet, Live/Sim state
│       ├── index.css             # Observatory Light/Dark tokens, stripe banner, map dark filter
│       ├── components/           # Hero, Map, QuakeFeed, SimulationBar, StepGuideBar, IoT, Backtest
│       └── lib/                  # API client, validation, checkpoints, humanize, aftershockSim
├── firmware/
│   └── esp32_alert_node/
│       └── esp32_alert_node.ino  # โค้ด Arduino/ESP32 polling /api/iot/status ทุก 15 วินาที
├── .github/workflows/
│   └── deploy-cloudflare.yml     # CI/CD: typecheck, vitest, vite build และ auto-deploy
└── UX_UI_SPEC_TH.md              # สเปก UX/UI ละเอียดรายหน้า รายองค์ประกอบ
```

---

## สรุปโมเดล ML และผลทดสอบย้อนหลัง

- **รอบพยากรณ์ (9 รอบ):** `1 นาที`, `3 นาที`, `5 นาที`, `15 นาที`, `30 นาที`, `1 ชม.`, `6 ชม.`, `12 ชม.`, `24 ชม.`
- **ข้อมูลทดสอบ:** ชุดทดสอบย้อนหลังแบบแยกตามเวลา (เว้นช่วง 48 ชม. ระหว่างฝึกและทดสอบ) บน **1,120 ลำดับเหตุการณ์ในอาเซียน**
- **การแยก 2 ระดับการใช้งาน:**
  - **เฝ้าเงียบ (`WATCH`):** คุมอัตราพลาดให้ต่ำ (เป้า ≤ 5%) ใช้แสดงผลบนหน้าเว็บและไฟสถานะโดยไม่ส่งเสียงรบกวน
  - **ระดับสูง (`ELEVATED`):** คัดเกณฑ์ Precision สูงเพื่อลดการแจ้งเตือนเกิน ก่อนใช้ทริกเกอร์เสียงเตือนจริง
- รายละเอียดผลการทดสอบเชิงลึกและการเปรียบเทียบอยู่ใน:
  - [`WATCH_COMPARISON_TH.md`](WATCH_COMPARISON_TH.md) — เปรียบเทียบ walk-forward vs fixed และผลส่งข้อมูลล่าช้า
  - [`WATCH_RESULTS_TH.md`](WATCH_RESULTS_TH.md) — สรุปผลการเฝ้าระวัง
  - [`FIXED_FP_TH.md`](FIXED_FP_TH.md) & [`FORECAST_TARGETS_TH.md`](FORECAST_TARGETS_TH.md) — การวิเคราะห์เป้าพยากรณ์และผลแจ้งเกิน

### ผลเปรียบเทียบโมเดลรุ่นเดิม (`Hybrid`, เกณฑ์โอกาส ≥50% เพื่อเทียบย้อนหลัง)

| รอบ | Accuracy | Precision | Recall | พบถูก / มีเหตุจริง | พลาด | แจ้งเกิน | ถ้าตอบไม่มีเหตุทุกครั้ง |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 ชม. | 83.75% | 70.59% | 27.65% | 60 / 217 | 157 | 25 | 80.63% |
| 6 ชม. | 89.38% | 86.57% | 34.52% | 58 / 168 | 110 | 9 | 85.00% |
| 12 ชม. | 90.36% | 85.71% | 32.43% | 48 / 148 | 100 | 8 | 86.79% |
| 24 ชม. | 90.98% | 80.56% | 23.58% | 29 / 123 | 94 | 7 | 89.02% |

---

## การรันและทดสอบในเครื่อง (Local Development)

### 1. Frontend Web App (`frontend-web`)
```bash
cd frontend-web
npm install
# เชื่อม API จริงโดยสร้างไฟล์ .env.local ที่มีบรรทัดนี้:
# VITE_API_BASE_URL=https://asean-aftershock-api.syncspace-api.workers.dev
npm test
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build
```
*(ถ้าไม่กำหนด `VITE_API_BASE_URL` Vite จะ proxy `/api` ไปที่ `http://127.0.0.1:8787` อัตโนมัติ)*

### 2. Backend API (`backend-api`)
```bash
cd backend-api
npm install
npm run types
npm run db:init:local
npm test
npm run dev      # http://127.0.0.1:8787
```

### 3. ML Pipeline (`ml-pipeline`)
```bash
cd ml-pipeline
uv sync --frozen
uv run --frozen python compare_watch.py
uv run --frozen python export_primary.py
uv run --frozen python -m pytest -q
```
*(ต้องมีไฟล์ CSV ต้นทางใน `ml-pipeline/data/asean_quakes_raw.csv` สคริปต์ตรวจ SHA-256 เพื่อกันชุดอ้างอิงคลาดเคลื่อน)*

### 4. Firmware ESP32 (`firmware/esp32_alert_node`)
เปิดไฟล์ `firmware/esp32_alert_node/esp32_alert_node.ino` ใน Arduino IDE หรือ PlatformIO ตั้งค่า Wi-Fi และพิกัด (`lat` / `lon`) แล้วอัปโหลดลงบอร์ด `ESP32`

---

## การ Deploy ขึ้น Cloudflare & CI/CD

### Manual Deploy
```bash
# Backend (Cloudflare Workers + D1)
cd backend-api
npx wrangler login
npm run db:init:remote
npm run deploy

# Frontend (Cloudflare Workers Static Assets)
cd ../frontend-web
VITE_API_BASE_URL=https://asean-aftershock-api.syncspace-api.workers.dev npm run build
../backend-api/node_modules/.bin/wrangler deploy
```

### GitHub Actions (`.github/workflows/deploy-cloudflare.yml`)
- ทุกครั้งที่ `push` หรือเปิด PR เข้า `main` จะรัน `typecheck`, `vitest` (Backend + Frontend) และ `vite build` อัตโนมัติ
- หากต้องการเปิด auto-deploy ให้เพิ่ม Secret ชื่อ `CLOUDFLARE_API_TOKEN` (สิทธิ์ **Edit Cloudflare Workers** + **D1 Edit**) ใน **Settings → Secrets and variables → Actions**

---

## เอกสารเพิ่มเติมในคลัง

| ไฟล์ | เนื้อหา |
| :--- | :--- |
| [`UX_UI_SPEC_TH.md`](UX_UI_SPEC_TH.md) | สเปก UX/UI ละเอียดครบทุกหน้า ทุก overlay และทุก state |
| [`WATCH_COMPARISON_TH.md`](WATCH_COMPARISON_TH.md) | ผลเปรียบเทียบโมเดล 2 ปีและข้อจำกัด |
| [`WATCH_RESULTS_TH.md`](WATCH_RESULTS_TH.md) | ผลทดสอบโหมดเฝ้าระวัง |
| [`FIXED_FP_TH.md`](FIXED_FP_TH.md) | วิเคราะห์เกณฑ์ False Positive แบบคงที่ |
| [`FORECAST_TARGETS_TH.md`](FORECAST_TARGETS_TH.md) | คำอธิบายเป้าหมายการพยากรณ์แต่ละช่วงเวลา |
| [`EARTHQUAKE_AFTERSHOCK_REVIEW_TH.md`](EARTHQUAKE_AFTERSHOCK_REVIEW_TH.md) | ทบทวนวรรณกรรมและวิธีวิจัย |
| [`รายงานระบบ_AIOT_แผ่นดินไหว.md`](รายงานระบบ_AIOT_แผ่นดินไหว.md) | รายงานภาพรวมระบบ AIoT ฉบับเต็ม |
