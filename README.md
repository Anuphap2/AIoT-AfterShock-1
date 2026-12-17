# ASEAN Earthquake & Aftershock Risk Assessment (Hybrid AIoT)

ระบบต้นแบบแจ้งเตือนและประเมินความเสี่ยงอาฟเตอร์ช็อกในภูมิภาคอาเซียน (เน้นไทยและประเทศเพื่อนบ้าน) ด้วยสถาปัตยกรรม **Hybrid (Offline Python ML + Serverless Cloudflare Workers/D1 + React/Cloudflare Pages on Workers)** ออกแบบให้ทำงานได้จริงภายใต้โควตาแพ็กเกจฟรีของ Cloudflare

- **Live Web App:** https://asean-aftershock-web.syncspace-api.workers.dev
- **Live Backend API (Workers + D1):** https://asean-aftershock-api.syncspace-api.workers.dev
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
│   ├── train_watch.py        # โมเดลเดิมและที่มาของเกณฑ์อ้างอิง 7 รอบ
│   ├── compare_watch.py      # ทดสอบแบบฝึกครั้งเดียวและ Walk-forward
│   ├── export_primary.py     # ส่งออก XGBoost + Spatial ETAS และ Ensemble ให้ Worker
│   └── output/               # โมเดล JS, พารามิเตอร์, ผล backtest_metrics.json และกราฟ plots/
├── backend-api/              # [TypeScript] Cloudflare Workers + Hono + D1 (SQLite) + Cron (* * * * *)
│   ├── schema.sql            # ตาราง earthquakes, sequences, ingestion_runs
│   ├── wrangler.jsonc        # การตั้งค่า D1 binding, Cron Trigger และ Observability Logs/Traces
│   └── src/                  # REST API, Feed Fetcher (USGS/EMSC/TMD), Dedup/Clustering, RJ89/Bayesian/IPE, ML Inference
├── frontend-web/             # [React + Vite] Tailwind CSS + daisyUI + Leaflet + Chart.js (Cloudflare Pages)
│   ├── public/data/faults.geojson
│   └── src/                  # แผนที่พร้อม Tile Fallback, พยากรณ์อาฟเตอร์ช็อก, โหมดจำลอง, Virtual IoT, หน้า Back-test
└── firmware/
    └── esp32_alert_node/     # โค้ด Arduino/ESP32 ยิง HTTP GET Polling ไปที่ /api/iot/status ทุก 15 วินาที
```

## ML ย้อนหลัง 2 ปี และ ESP32 จำลอง

โหมดจำลองเปิดได้ทั้งในแท็บแผนที่และแท็บ ESP32 เลือกรอบ **5 / 15 / 30 นาที และ 1 / 6 / 12 / 24 ชั่วโมง** เพื่อดูโอกาสพบ M≥4 ใน 24 ชั่วโมงถัดจากรอบนั้น เมื่อเพิ่มเหตุจำลอง ระบบจำเวลาที่ป้อนไว้ด้วย การย้อนกลับไปรอบก่อนหน้าจึงไม่ดึงเหตุในอนาคตมานับ ทดสอบเสียงได้ด้วยปุ่มเท่านั้น ไม่ต้องมีบอร์ดจริง

- **ข้อมูลจริง** รายการเหตุรีเฟรชทุกนาที ผลของเหตุที่เลือกรีเฟรชทุก 15 วินาที ส่วน ESP32 จำลองดึง `/api/iot/status?eventId=…&lat=…&lon=…` ทุก 15 วินาทีเมื่อเปิดแท็บ ใช้เหตุเดียวกับแผนที่ เมื่อข้อมูลล่าช้าหรือไม่มีข้อมูล ตัวจำลองไม่แสดงไฟปกติ ไฟล์ตั้งค่า Cron รุ่นนี้กำหนดให้ดึงฟีดทุกนาทีเมื่อ deploy แล้ว ส่วนเครื่องพัฒนาสามารถกดซิงก์ข้อมูลสดได้
- **รอบพยากรณ์** เลือกรอบล่าสุดที่ครบ เช่น เมื่อผ่าน 8 ชม. จะใช้ข้อมูลถึงชั่วโมงที่ 6 และแสดงผลช่วง (6, 30] ชม. สำหรับเหตุหลัก M≥4.8 ในพื้นที่ศึกษา ก่อน 5 นาที และตั้งแต่ 48 ชม. ใช้สถิติ Bayesian อย่างเดียว ช่วง M≥3.5 ที่ใช้ปรับ Bayesian เป็นเกณฑ์การนับ ชุดข้อมูลมี Mc โดยรวมประมาณ 4.5 จึงอาจพลาดเหตุเล็ก
- **ข้อมูลพื้นฐาน 12 ตัวจากทั้งหมด 27 ตัว** รักษาลำดับเดิม 10 ตัว โดยจำนวนและขนาดสูงสุดหลังเหตุใช้รอบที่เลือก เพิ่มจำนวนและขนาดสูงสุด M≥4.5 ในรัศมี 100 กม. ช่วง [เวลาเกิดลบ 2 ปีปฏิทิน, เวลาเกิด) ลำดับฟีเจอร์อยู่ใน `modelParams.json` ส่วน `context.json` เก็บบัญชีเหตุ USGS เริ่มต้นและดัชนีจุดรอยเลื่อน โหมดสดต่อข้อมูลหลังจุดตัดจาก D1 โหมดจำลองอ้างอิงวันที่สิ้นสุดบัญชีเริ่มต้น ไม่ใช่การเล่นเหตุในปีของชื่อกรณีศึกษาซ้ำ
- **ฝึกและส่งออก** รุ่นนี้ทดสอบด้วย `compare_watch.py` แล้วฝึกซ้ำจาก 1,120 ลำดับในสองปีล่าสุดที่มีข้อมูลตรวจผลครบด้วย `export_primary.py` ชุดทดสอบย้อนหลังใช้ข้อมูลแยกตามเวลา โดยเว้น 48 ชั่วโมงหลังช่วงฝึกก่อนทดสอบ การสลับรอบบนเว็บเป็นการเลือกโมเดลที่ฝึกไว้ การฝึกใหม่ทุก 3 เดือนเป็นวิธีทดสอบย้อนหลัง ยังไม่มีการตั้งเวลาฝึกอัตโนมัติ
- **การตรวจสอบ** `uv run python audit_forecast.py` ตรวจความตรงกันของ Python กับ Worker โดยใช้ CSV เดิมและ dependencies ของ backend ส่วน `uv run python backtest_two_years.py` ทำซ้ำการทดลองก่อนปรับระบบในรายงานวิจัยที่ใช้ช่วงทดสอบคงที่

### XGBoost + Spatial ETAS เป็นโมเดลหลัก

แต่ละรอบคำนวณโอกาสเกิด M≥4 ใน 24 ชม. ถัดไป โดยใช้ 12 ตัวแปรพื้นฐาน อัตราและจำนวนคาดหมาย ETAS ตามเวลา 2 ค่า ตัวแปรความลึก 4 ค่า ประวัติเหตุ M≥4 ในรัศมี 100 กม. และพื้นที่ย่อย 5 ค่า และ Spatial ETAS อีก 4 ค่า เฉพาะคะแนน XGBoost ที่ถึงเกณฑ์เดิมเท่านั้นที่กำหนดระดับ WATCH หรือ ELEVATED ส่วน Ensemble คือค่าเฉลี่ยความน่าจะเป็นจาก XGBoost, LightGBM และ Logistic แสดงประกอบเท่านั้น ทั้งสองสถานะไม่สั่งเสียงอัตโนมัติ

- ผลใน `mlComparison.watch.probability` และ `mlComparison.mlProb24hM4` เป็น XGBoost ค่า `watch.ensemble` เป็นคะแนนประกอบ ส่วน Random Forest เดิมอยู่ใน `rfProb24hM4` กรณีส่งเฉพาะจำนวนลูกที่มากกว่าศูนย์โดยไม่มีประวัติรายลูกให้ `/api/predict` จะไม่มีผล Spatial ETAS
- ESP32 จำลองใช้ `asProb24hM4`, `ensembleProb24hM4` และ `watchLevel` จาก API สำหรับเหตุที่เลือก ขณะจำลอง เหตุที่ฉีดเพิ่มใช้พิกัดเดียวกับเหตุหลัก เพราะฟอร์มรับเฉพาะขนาดและเวลา ในโหมดข้อมูลจริงใช้ระยะทางจากตำแหน่งที่รายงาน
- ผล Back-test อยู่ใน `primaryReport` ของ `/api/metrics/backtest` คีย์ `walk` และ `fixed` แต่ละวิธีมี `xgb`, `mean` และ `baseline` ส่วน `watchReport` คงผลเดิมไว้เปรียบเทียบ
- [ผลทดสอบสองปีและข้อจำกัด](WATCH_COMPARISON_TH.md) แบบฝึกใหม่ทุกไตรมาสได้ TN 52, TP 230, FP 830, FN 8 พลาด 14/1,098 ลูกและ 8/238 ลำดับเมื่อข้อมูลมาทันที แต่เฝ้าไม่พบลูก 838/1,068 ลำดับ และเมื่อจำลองส่งช้า 5 นาทีพลาด 16/238 ลำดับ ผลนี้ยังไม่ยืนยันเป้าพลาด ≤5% ในการใช้งานสด

รันสคีมา D1 รุ่นนี้ก่อนใช้ระบบซิงก์ ตาราง `feed_receipts` เก็บเวลารับครั้งแรกแยกแหล่งก่อนตัดซ้ำ และ `feed_polls` เก็บรอบล่าสุดของแต่ละแหล่ง ตรวจได้ทาง `/api/latency` เวลารับที่ Worker แยกจากเวลาที่อุปกรณ์เห็นผล

### ผลรุ่นเปรียบเทียบ Random Forest และ Hybrid

ฝึกจาก 1,046 ลำดับ ทดสอบกับ 1,120 ลำดับคนละช่วงเวลา แล้วจึงฝึกรุ่นใช้งานใหม่จาก 1,120 ลำดับล่าสุด คะแนนด้านล่างมาจากการทดสอบก่อนฝึกซ้ำ เกณฑ์ประเมินเป็นเหตุที่บันทึกได้ในรัศมีของแบบจำลอง ช่วงเป้าหมายแต่ละแถวต่างกันจึงไม่ควรจัดอันดับรอบจากคะแนนตรง ๆ

| รอบ | เป้าหมายหลังเหตุหลัก | Brier ของ Random Forest | Brier ของ Hybrid ที่แสดงบนเว็บ |
|---|---|---:|---:|
| 1 ชม. | (1, 25] ชม. | 0.1141 | 0.1212 |
| 6 ชม. | (6, 30] ชม. | 0.0778 | 0.0832 |
| 12 ชม. | (12, 36] ชม. | 0.0686 | 0.0740 |
| 24 ชม. | (24, 48] ชม. | 0.0626 | 0.0663 |

ผล **Hybrid** เมื่อแบ่งกลุ่มที่โอกาส ≥50% เกณฑ์นี้ใช้เพื่อเปรียบเทียบย้อนหลัง ไม่ใช่เกณฑ์สั่งเสียงเตือน

| รอบ | Accuracy | Precision | Recall | พบถูก / มีเหตุจริง | พลาด | แจ้งเกิน | ถ้าตอบไม่มีเหตุทุกครั้ง |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 ชม. | 83.75% | 70.59% | 27.65% | 60 / 217 | 157 | 25 | 80.63% |
| 6 ชม. | 89.38% | 86.57% | 34.52% | 58 / 168 | 110 | 9 | 85.00% |
| 12 ชม. | 90.36% | 85.71% | 32.43% | 48 / 148 | 100 | 8 | 86.79% |
| 24 ชม. | 90.98% | 80.56% | 23.58% | 29 / 123 | 94 | 7 | 89.02% |

Accuracy คิดจากทุกกรณีรวมที่ไม่มีเหตุ ส่วน Recall คิดเฉพาะกรณีที่พบเหตุจริง และ Precision คิดเฉพาะกรณีที่โมเดลให้โอกาสถึงเกณฑ์ กรณีมีเหตุนับเป็นหนึ่งแม้พบหลายลูก

แผง Back-test และ `/api/metrics/backtest` แสดงข้อมูลแต่ละรอบใน `byHour` โดยคง `models` สำหรับรอบ 6 ชม. การทดสอบย้อนหลังใช้เวลาเกิดตามบัญชีเหตุที่รวบรวมภายหลัง ผลสดอาจต่างออกไปเนื่องจากการแก้ข้อมูล ความล่าช้า และความครอบคลุมของเครือข่าย

---

## การรันและทดสอบในเครื่อง (Local Development)

### 1. ทำซ้ำการทดสอบและส่งออกโมเดลหลัก

เว็บและ API ใช้ไฟล์ที่ส่งออกไว้แล้ว การทำซ้ำการทดลองต้องมี CSV เดิมใน `ml-pipeline/data/asean_quakes_raw.csv` และชุดข้อมูลภูมิศาสตร์เดิม สคริปต์ตรวจ SHA-256 เพื่อป้องกันการเปลี่ยนข้อมูลหรือเกณฑ์โดยไม่ตั้งใจ การดึงข้อมูลใหม่ด้วย `1_fetch_history.py` หรือการเลือกเกณฑ์ใหม่ด้วย `train_watch.py` จะเปลี่ยนชุดอ้างอิง

```bash
cd ml-pipeline
uv sync --frozen
uv run --frozen python compare_watch.py
uv run --frozen python export_primary.py
uv run --frozen python -m pytest -q
```

`export_primary.py` ส่งออกต้นไม้ น้ำหนัก และพารามิเตอร์ใน `primary_model.json` ผลทดสอบใน `primary_report.json` และปรับบัญชีเหตุ `context.json` จากข้อมูลเดิม ชุดทดสอบ backend เทียบผล 55 เหตุ × 7 รอบกับค่าจาก Python เพื่อตรวจความตรงกันของการคำนวณ แยกจากการประเมินย้อนหลัง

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
