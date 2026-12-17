import {
  Activity,
  BarChart3,
  Cpu,
  FlaskConical,
  LocateFixed,
  Map as MapIcon,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { QuakeFeed } from './components/QuakeFeed';
import { SeismicMap } from './components/SeismicMap';
import { SimulationBar } from './components/SimulationBar';
import { VirtualIoTPanel } from './components/VirtualIoTPanel';
import { WaveImpactPanel } from './components/WaveImpactPanel';
import {
  fetchBacktestMetrics,
  fetchEventPrediction,
  fetchIoTStatus,
  fetchQuakes,
  runSimulation,
  triggerManualSync,
} from './lib/api';
import { SIMULATION_PRESETS, validateSimulationInputs } from './lib/validation';
import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
  StoredQuake,
} from './types';

type ActiveTab = 'monitor' | 'iot' | 'backtest';

const QUICK_CITIES = [
  { name: 'กรุงเทพฯ (ดินอ่อน)', lat: 13.7563, lon: 100.5018 },
  { name: 'เชียงใหม่', lat: 18.7883, lon: 98.9853 },
  { name: 'เชียงราย', lat: 19.9105, lon: 99.8406 },
  { name: 'ภูเก็ต', lat: 7.8804, lon: 98.3923 },
];

export default function App() {
  const [theme, setTheme] = useState<'observatory-light' | 'observatory-dark'>('observatory-light');
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [mode, setMode] = useState<'live' | 'simulation'>('live');

  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [selectedQuake, setSelectedQuake] = useState<StoredQuake | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const simulationRun = useRef(0);
  const [revision, setRevision] = useState(0);
  const [iotStatus, setIotStatus] = useState<IoTStatusPayload | null>(null);
  const [backtest, setBacktest] = useState<BacktestMetrics | null>(null);

  const [simValues, setSimValues] = useState<SimulationFormValues>(SIMULATION_PRESETS[0].values);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [busyPred, setBusyPred] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const simValidation = useMemo(
    () => validateSimulationInputs(simValues, userLat, userLon),
    [simValues, userLat, userLon]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const loadQuakes = useCallback(async () => {
    setLoadingFeed(true);
    setErrorBanner(null);
    try {
      const data = await fetchQuakes(168, 2.0);
      setQuakesData(data);
      if (data.events.length > 0 && !selectedQuake) {
        // Auto-select largest recent event for immediate forecast view
        const top = [...data.events].sort((a, b) => b.mag - a.mag)[0];
        setSelectedQuake(top);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? `เชื่อมต่อ API ไม่สำเร็จ: ${err.message}`
          : 'ไม่สามารถเชื่อมต่อ Backend API ได้'
      );
    } finally {
      setLoadingFeed(false);
    }
  }, [selectedQuake]);

  const refresh = () => setRevision(r => r + 1);

  useEffect(() => {
    void loadQuakes();
    fetchBacktestMetrics()
      .then(setBacktest)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'live') return;
    const interval = window.setInterval(refresh, 15_000);
    const feed = window.setInterval(() => void loadQuakes(), 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.clearInterval(feed);
      window.removeEventListener('focus', refresh);
    };
  }, [mode, activeTab, loadQuakes]);

  useEffect(() => {
    if (mode !== 'live' || activeTab !== 'iot' || !selectedQuake) return;
    const controller = new AbortController();
    fetchIoTStatus(userLat, userLon, selectedQuake.id, controller.signal)
      .then(data => { if (!controller.signal.aborted) setIotStatus(data); })
      .catch(() => { if (!controller.signal.aborted) setIotStatus(null); });
    return () => controller.abort();
  }, [mode, activeTab, selectedQuake, userLat, userLon, revision]);

  useEffect(() => {
    setIotStatus(null);
  }, [mode, selectedQuake, userLat, userLon, activeTab]);

  // Recompute live prediction whenever selected live quake or user coordinates change
  useEffect(() => {
    if (mode !== 'live' || !selectedQuake || activeTab !== 'monitor') return;
    let cancelled = false;
    setBusyPred(true);
    fetchEventPrediction(selectedQuake.id, userLat, userLon)
      .then((res) => {
        if (!cancelled) setPrediction(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPrediction(null);
          setErrorBanner(err instanceof Error ? err.message : 'คำนวณความเสี่ยงไม่สำเร็จ');
        }
      })
      .finally(() => {
        if (!cancelled) setBusyPred(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, selectedQuake, userLat, userLon, activeTab, revision]);

  const executeSimulation = useCallback(
    async (override?: SimulationFormValues) => {
      const run = ++simulationRun.current;
      const target = override ?? simValues;
      const check = validateSimulationInputs(target, userLat, userLon);
      if (!check.valid) {
        setPrediction(null);
        setBusyPred(false);
        return;
      }
      setBusyPred(true);
      setErrorBanner(null);
      try {
        const res = await runSimulation(target, userLat, userLon);
        if (run === simulationRun.current) setPrediction(res);
      } catch (err) {
        if (run !== simulationRun.current) return;
        setPrediction(null);
        setErrorBanner(err instanceof Error ? err.message : 'จำลองเหตุการณ์ไม่สำเร็จ');
      } finally {
        if (run === simulationRun.current) setBusyPred(false);
      }
    },
    [simValues, userLat, userLon]
  );

  // Recompute simulation when user clicks map or moves city while in simulation mode
  useEffect(() => {
    if (mode === 'simulation') {
      void executeSimulation();
    }
  }, [mode, userLat, userLon]);

  const handleManualSync = async () => {
    setSyncing(true);
    setErrorBanner(null);
    try {
      await triggerManualSync();
      await loadQuakes();
      refresh();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'ซิงก์ข้อมูลภายนอกไม่สำเร็จ');
    } finally {
      setSyncing(false);
    }
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setErrorBanner('เบราว์เซอร์ไม่รองรับการดึงพิกัด GPS');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLat(Number(pos.coords.latitude.toFixed(4)));
        setUserLon(Number(pos.coords.longitude.toFixed(4)));
      },
      () => {
        setErrorBanner('ไม่สามารถอ่านพิกัด GPS ได้ กรุณากรอกตัวเลขหรือคลิกเลือกจุดบนแผนที่');
      }
    );
  };

  const toggleMode = (nextMode: 'live' | 'simulation') => {
    if (mode === nextMode) return;
    simulationRun.current++;
    setBusyPred(false);
    setPrediction(null);
    setMode(nextMode);
    if (nextMode === 'simulation') setActiveTab('monitor');
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Observatory Bar */}
      <header className="bg-base-100 border-b border-base-300 z-30">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-box bg-primary text-primary-content flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-sm sm:text-base leading-tight">
                ระบบติดตามแผ่นดินไหวและประเมินความเสี่ยงอาฟเตอร์ช็อกอาเซียน
              </h1>
              <p className="text-[11px] text-base-content/70">
                Hybrid AIoT: USGS + EMSC + TMD • XGBoost + Spatial ETAS • Ensemble
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live vs Simulation Mode Switch */}
            <div className="join border border-base-300 rounded-box">
              <button
                type="button"
                onClick={() => toggleMode('live')}
                className={`btn btn-sm join-item min-h-[40px] ${
                  mode === 'live' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                ข้อมูลจริง (Live)
              </button>
              <button
                type="button"
                onClick={() => toggleMode('simulation')}
                className={`btn btn-sm join-item min-h-[40px] ${
                  mode === 'simulation' ? 'btn-accent' : 'btn-ghost'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                โหมดจำลอง
              </button>
            </div>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="btn btn-sm btn-outline min-h-[40px]"
              title="ดึงข้อมูลสดจาก USGS, EMSC และกรมอุตุนิยมวิทยาลงฐานข้อมูล D1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              ซิงก์ข้อมูลสด
            </button>

            <button
              type="button"
              aria-label="สลับโหมดสว่าง/มืด"
              onClick={() =>
                setTheme((t) => (t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'))
              }
              className="btn btn-sm btn-ghost border border-base-300 min-h-[40px] min-w-[40px]"
            >
              {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Navigation Tabs + Quick User Location Bar */}
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2 border-t border-base-300/70 bg-base-200/40 flex flex-wrap items-center justify-between gap-2">
          <nav className="flex flex-wrap items-center gap-1.5" aria-label="เมนูหลัก">
            <button
              type="button"
              onClick={() => setActiveTab('monitor')}
              className={`btn btn-sm min-h-[40px] ${
                activeTab === 'monitor' ? 'btn-neutral' : 'btn-ghost'
              }`}
            >
              <MapIcon className="w-4 h-4" />
              แผนที่และพยากรณ์อาฟเตอร์ช็อก
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('iot')}
              className={`btn btn-sm min-h-[40px] ${
                activeTab === 'iot' ? 'btn-neutral' : 'btn-ghost'
              }`}
            >
              <Cpu className="w-4 h-4" />
              โหนด IoT จำลอง (ESP32)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backtest')}
              className={`btn btn-sm min-h-[40px] ${
                activeTab === 'backtest' ? 'btn-neutral' : 'btn-ghost'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              ผลทดสอบย้อนหลัง (Back-test)
            </button>
          </nav>

          {/* User Location Controls (Direct numeric input + quick cities + GPS) */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-base-content/75 font-medium">พิกัดของคุณ:</span>
            <select
              aria-label="เลือกเมืองตัวอย่าง"
              className="select select-xs select-bordered min-h-8"
              value=""
              onChange={(e) => {
                const city = QUICK_CITIES.find((c) => c.name === e.target.value);
                if (city) {
                  setUserLat(city.lat);
                  setUserLon(city.lon);
                }
              }}
            >
              <option value="" disabled>
                เลือกจังหวัดด่วน...
              </option>
              {QUICK_CITIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <input
              type="number"
              step="0.01"
              aria-label="ละติจูดผู้ใช้"
              value={userLat}
              onChange={(e) => setUserLat(Number(e.target.value))}
              className="input input-xs input-bordered font-data w-24 min-h-8"
              title="ละติจูดผู้ใช้งาน"
            />
            <input
              type="number"
              step="0.01"
              aria-label="ลองจิจูดผู้ใช้"
              value={userLon}
              onChange={(e) => setUserLon(Number(e.target.value))}
              className="input input-xs input-bordered font-data w-24 min-h-8"
              title="ลองจิจูดผู้ใช้งาน"
            />
            <button
              type="button"
              onClick={handleUseBrowserGps}
              className="btn btn-xs btn-outline min-h-8"
              title="ใช้พิกัด GPS จากอุปกรณ์"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              GPS
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-4 space-y-4 flex-1">
        {errorBanner && (
          <div className="alert alert-error text-xs py-2.5">
            <span>{errorBanner}</span>
          </div>
        )}

        {activeTab !== 'backtest' && mode === 'simulation' && (
              <SimulationBar
                values={simValues}
                validationErrors={simValidation.errors}
                busy={busyPred}
                onChange={setSimValues}
                onRun={executeSimulation}
              />
        )}
        {activeTab === 'monitor' && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8">
                <SeismicMap
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={mode === 'live' ? selectedQuake?.id ?? null : null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  onSelectQuake={(q) => {
                    toggleMode('live');
                    setSelectedQuake(q);
                  }}
                  onChangeUserLocation={(lat, lon) => {
                    setUserLat(lat);
                    setUserLon(lon);
                  }}
                />
              </div>
              <div className="lg:col-span-4">
                <QuakeFeed
                  data={quakesData}
                  loading={loadingFeed}
                  selectedId={mode === 'live' ? selectedQuake?.id ?? null : null}
                  onSelect={(q) => {
                    toggleMode('live');
                    setSelectedQuake(q);
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
              <AftershockPanel prediction={prediction} />
              <WaveImpactPanel prediction={prediction} />
            </div>
          </>
        )}

        {activeTab === 'iot' && (
          <VirtualIoTPanel
            iotStatus={iotStatus}
            prediction={prediction}
            mode={mode}
            userLat={userLat}
            userLon={userLon}
            onRefreshIoT={mode === 'simulation' ? () => void executeSimulation() : refresh}
          />
        )}

        {activeTab === 'backtest' && <BacktestView metrics={backtest} />}
      </main>

      <footer className="border-t border-base-300 bg-base-100 py-3 px-4 text-center text-xs text-base-content/65">
        ข้อมูลแผ่นดินไหวจาก USGS, EMSC และกรมอุตุนิยมวิทยา (TMD) • แนวรอยเลื่อนจาก GEM Global Active Faults และกรมทรัพยากรธรณี (DMR 16 รอยเลื่อนไทย) • เพื่อการศึกษาและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น
      </footer>
    </div>
  );
}
