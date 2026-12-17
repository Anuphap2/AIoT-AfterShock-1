# ASEAN Earthquake & Aftershock Risk Assessment (Hybrid AIoT)

ระบบต้นแบบแจ้งเตือนและประเมินความเสี่ยงอาฟเตอร์ช็อกในภูมิภาคอาเซียน (เน้นไทยและประเทศเพื่อนบ้าน) ด้วยสถาปัตยกรรม **Hybrid (Offline Python ML + Serverless Cloudflare Workers/D1 + React/Cloudflare Pages on Workers)** ออกแบบให้ทำงานได้จริงภายใต้โควตาแพ็กเกจฟรีของ Cloudflare

- **Live Web App:** https://asean-aftershock-web.syncspace-api.workers.dev
- **Live Backend API (Workers + D1 + Cron `*/5 * * * *`):** https://asean-aftershock-api.syncspace-api.workers.dev
  - Health Check: https://asean-aftershock-api.syncspace-api.workers.dev/api/health
  - IoT Polling Endpoint: https://asean-aftershock-api.syncspace-api.workers.dev/api/iot/status?lat=13.7563&lon=100.5018

> **ขอบเขตทางวิทยาศาสตร์:** ระบบทำหน้าที่ประเมินความเสี่ยงหลังเกิดแผ่นดินไหวหลัก (Post-Mainshock Forecasting) และคำนวณแรงสั่นสะเทือน/เวลาเดินทางของคลื่นสำหรับเหตุการณ์ที่ตรวจพบแล้วเท่านั้น ไม่ใช่ระบบทำนายวัน-เวลาเกิดแผ่นดินไหวล่วงหน้า

## โครงสร้างโปรเจกต์ (Monorepo)

```text
AIoT-AfterShock-1/
├── ml-pipeline/              # [Python] ดึงประวัติอาเซียน เตรียม Faults/Vs30 ทำ Time-Split Back-test และ Export ด้วย m2cgen
│   ├── 1_fetch_history.py    # ดึงข้อมูล USGS + EMSC ย้อนหลัง (กรอบอาเซียน Lat -11..29, Lon 92..141)
│   ├── 2_prepare_geo.py      # รวม GEM Global Active Faults + 16 รอยเลื่อนไทย (DMR) และสร้าง vs30_grid.json
│   ├── 3_train_export.py     # cKDTree clustering, Time-based back-test, ส่งออก aftershock_model.js + modelParams.json
│   └── output/               # โมเดล JS, พารามิเตอร์, ผล backtest_metrics.json และกราฟ plots/
├── backend-api/              # [TypeScript] Cloudflare Workers + Hono + D1 (SQLite) + Cron (*/5 * * * *)
│   ├── schema.sql            # ตาราง earthquakes, sequences, ingestion_runs
│   ├── wrangler.jsonc        # การตั้งค่า D1 binding, Cron Trigger และ Observability Logs/Traces
│   └── src/                  # REST API, Feed Fetcher (USGS/EMSC/TMD), Dedup/Clustering, RJ89/Bayesian/IPE, ML Inference
├── frontend-web/             # [React + Vite] Tailwind CSS + daisyUI + Leaflet + Chart.js (Cloudflare Pages)
│   ├── public/data/faults.geojson
│   └── src/                  # แผนที่พร้อม Tile Fallback, พยากรณ์อาฟเตอร์ช็อก, โหมดจำลอง, Virtual IoT, หน้า Back-test
└── firmware/
    └── esp32_alert_node/     # โค้ด Arduino/ESP32 ยิง HTTP GET Polling ไปที่ /api/iot/status ทุก 15 วินาที
```

## ผลลัพธ์ Time-Based Back-test (ข้อมูลจริงอาเซียน 2019–2026)

จากข้อมูลแผ่นดินไหวที่ผ่านการตัดซ้ำแล้ว **30,187 เหตุการณ์** จัดกลุ่มได้ **4,231 ชุด Mainshock อิสระ** (แบ่ง Train 70% / Validation 15% / Held-Out Test 15% เรียงตามเวลา ไม่ปนข้อมูลอนาคต):

| แบบจำลอง | Brier Score ↓ | Log-Loss ↓ | ROC-AUC ↑ | Precision | Recall | F1 ↑ | FAR ↓ | MAE (ครั้ง) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `RJ89_Baseline` | `0.1445` | `0.4941` | `0.6651` | `0.5116` | `0.1964` | `0.2839` | `0.0402` | `0.9302` |
| `Bayesian_RJ89` | `0.1001` | `0.3342` | `0.8382` | `0.8421` | `0.2857` | `0.4267` | `0.0115` | `0.8926` |
| **`RandomForest` (Exported via `m2cgen`, 53.1 KB)** | **`0.0882`** | **`0.2998`** | `0.8692` | **`0.8909`** | **`0.4375`** | **`0.5868`** | `0.0115` | `0.9148` |
| `XGBoost` | `0.0916` | `0.3103` | **`0.8778`** | `0.8889` | `0.3571` | `0.5096` | **`0.0096`** | `0.9749` |

ค่าพารามิเตอร์ Omori-Utsu ที่ประมาณจากข้อมูลอาเซียนจริง: `p = 0.90`, `c = 0.045 วัน (~65 นาที)`

---

## การรันและทดสอบในเครื่อง (Local Development)

### 1. รัน Python ML Pipeline (หากต้องการดึงข้อมูล/เทรนใหม่)
```bash
cd ml-pipeline
uv sync
uv run python 1_fetch_history.py
uv run python 2_prepare_geo.py
uv run python 3_train_export.py
uv run pytest -v
```

### 2. รัน Backend API (Cloudflare Workers + Local D1)
```bash
cd backend-api
npm install
npm run types
npm run db:init:local
npm test
npm run dev
# รันที่ http://127.0.0.1:8787
```

### 3. รัน Frontend Web App (Vite)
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
# นำ database_id ที่ได้ไปแทนที่ใน backend-api/wrangler.jsonc
npm run db:init:remote
npm run deploy
```

### Frontend (Cloudflare Pages / Workers Static Assets)
```bash
cd frontend-web
VITE_API_BASE_URL=https://asean-aftershock-api.syncspace-api.workers.dev npm run build
../backend-api/node_modules/.bin/wrangler deploy
```

### CI/CD อัตโนมัติด้วย GitHub Actions (`.github/workflows/deploy-cloudflare.yml`)
- ทุกครั้งที่ `push` หรือเปิด Pull Request เข้า `main` ระบบจะรัน `typecheck`, `vitest` (Backend + Frontend) และ `vite build` อัตโนมัติ
- หากต้องการให้ GitHub Actions Deploy ขึ้น Cloudflare อัตโนมัติทุกครั้งที่ Push ขึ้น `main`:
  1. สร้าง Cloudflare API Token ที่สิทธิ์ **Edit Cloudflare Workers** + **D1 Edit**
  2. เพิ่ม Secret ชื่อ `CLOUDFLARE_API_TOKEN` ใน GitHub Repository → **Settings → Secrets and variables → Actions**
