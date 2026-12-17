import {
  Activity,
  BarChart3,
  ChevronDown,
  Cpu,
  FlaskConical,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { HumanStatusHero } from './components/HumanStatusHero';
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
import { generateSyntheticAftershocks, type SimulatedAftershock } from './lib/aftershockSim';
import { hours } from './lib/checkpoints';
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
  { name: 'กรุงเทพฯ', lat: 13.7563, lon: 100.5018 },
  { name: 'เชียงใหม่', lat: 18.7883, lon: 98.9853 },
  { name: 'เชียงราย', lat: 19.9105, lon: 99.8406 },
  { name: 'แม่ฮ่องสอน', lat: 19.302, lon: 97.9654 },
  { name: 'ขอนแก่น', lat: 16.4419, lon: 102.836 },
  { name: 'ภูเก็ต', lat: 7.8804, lon: 98.3923 },
  { name: 'หาดใหญ่', lat: 7.0086, lon: 100.4747 },
];

export default function App() {
  const [theme, setTheme] = useState<'observatory-light' | 'observatory-dark'>('observatory-light');
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [mode, setMode] = useState<'live' | 'simulation'>('live');

  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);
  const [locationLabel, setLocationLabel] = useState('กรุงเทพฯ');
  const [showCustomCoords, setShowCustomCoords] = useState(false);

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [selectedQuake, setSelectedQuake] = useState<StoredQuake | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const simulationRun = useRef(0);
  const [revision, setRevision] = useState(0);
  const [iotStatus, setIotStatus] = useState<IoTStatusPayload | null>(null);
  const [backtest, setBacktest] = useState<BacktestMetrics | null>(null);

  const [simValues, setSimValues] = useState<SimulationFormValues>(SIMULATION_PRESETS[0].values);
  const [simulatedAftershocks, setSimulatedAftershocks] = useState<SimulatedAftershock[]>([]);
  const [activeSimAftershockId, setActiveSimAftershockId] = useState<string | null>(null);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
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
        const top = [...data.events].sort((a, b) => b.mag - a.mag)[0];
        setSelectedQuake(top);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? `เชื่อมต่อข้อมูลไม่สำเร็จ: ${err.message}`
          : 'ไม่สามารถเชื่อมต่อระบบข้อมูลแผ่นดินไหวได้ในขณะนี้'
      );
    } finally {
      setLoadingFeed(false);
    }
  }, [selectedQuake]);

  const refresh = () => setRevision((r) => r + 1);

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
      .then((data) => {
        if (!controller.signal.aborted) setIotStatus(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setIotStatus(null);
      });
    return () => controller.abort();
  }, [mode, activeTab, selectedQuake, userLat, userLon, revision]);

  useEffect(() => {
    setIotStatus(null);
  }, [mode, selectedQuake, userLat, userLon, activeTab]);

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
      setErrorBanner(err instanceof Error ? err.message : 'อัปเดตข้อมูลล่าสุดไม่สำเร็จ');
    } finally {
      setSyncing(false);
    }
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setErrorBanner('อุปกรณ์นี้ไม่รองรับการอ่านพิกัด GPS กรุณาเลือกจังหวัดจากรายการ');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLat(Number(pos.coords.latitude.toFixed(4)));
        setUserLon(Number(pos.coords.longitude.toFixed(4)));
        setLocationLabel('ตำแหน่งปัจจุบัน (GPS)');
      },
      () => {
        setErrorBanner('ยังไม่ได้รับสิทธิ์อ่าน GPS กรุณาเลือกจังหวัดหรือแตะจุดบนแผนที่แทน');
      }
    );
  };

  const toggleMode = (nextMode: 'live' | 'simulation') => {
    if (mode === nextMode) return;
    simulationRun.current++;
    setTimelinePlaying(false);
    setBusyPred(false);
    setPrediction(null);
    setMode(nextMode);
    if (nextMode === 'simulation') setActiveTab('monitor');
  };

  const handleGenerateAftershocks = () => {
    setTimelinePlaying(false);
    const zoneKm =
      prediction?.mode === 'simulation'
        ? prediction.radii.aftershockZoneKm
        : Math.max(15, 1.5 * 10 ** (-2.44 + 0.59 * simValues.mag));
    const exp24 =
      prediction?.mode === 'simulation'
        ? prediction.windows[0]?.expectedCounts.m4 ?? 2.0
        : 2.0;
    const list = generateSyntheticAftershocks({
      mainLat: simValues.lat,
      mainLon: simValues.lon,
      mainMag: simValues.mag,
      aftershockZoneKm: zoneKm,
      expectedCount24hM4: exp24,
      userLat,
      userLon,
    });
    const obsHour = simValues.observationHours < 6 ? 6 : simValues.observationHours;
    const next: SimulationFormValues = {
      ...simValues,
      observationHours: obsHour,
      injectedAftershocks: list.map((s) => s.mag),
      injectedHours: list.map((s) => s.hoursAfterMainshock),
    };
    setSimulatedAftershocks(list);
    const visible = list.filter((s) => s.hoursAfterMainshock <= obsHour);
    setActiveSimAftershockId(visible.length > 0 ? visible[visible.length - 1].id : null);
    setSimValues(next);
    void executeSimulation(next);
  };

  const handleClearAftershocks = () => {
    setTimelinePlaying(false);
    setSimulatedAftershocks([]);
    setActiveSimAftershockId(null);
    const next: SimulationFormValues = {
      ...simValues,
      injectedAftershocks: [],
      injectedHours: [],
    };
    setSimValues(next);
    if (mode === 'simulation') void executeSimulation(next);
  };

  const handlePickSimEpicenter = (lat: number, lon: number) => {
    setTimelinePlaying(false);
    setSimulatedAftershocks([]);
    setActiveSimAftershockId(null);
    const next: SimulationFormValues = {
      ...simValues,
      lat,
      lon,
      place: `จุดจำลอง (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
      injectedAftershocks: [],
      injectedHours: [],
    };
    setSimValues(next);
    void executeSimulation(next);
  };

  const handleToggleTimeline = () => {
    if (timelinePlaying) {
      setTimelinePlaying(false);
      return;
    }
    if (simulatedAftershocks.length === 0) return;
    const idx = hours.indexOf(simValues.observationHours);
    if (idx < 0 || idx >= hours.length - 1) {
      const next = { ...simValues, observationHours: hours[0] };
      setSimValues(next);
      void executeSimulation(next);
    }
    setTimelinePlaying(true);
  };

  useEffect(() => {
    if (!timelinePlaying || mode !== 'simulation' || simulatedAftershocks.length === 0) return;
    const timer = window.setTimeout(() => {
      const idx = hours.indexOf(simValues.observationHours);
      const nextIdx = idx + 1;
      if (nextIdx >= hours.length) {
        setTimelinePlaying(false);
        return;
      }
      const nextHour = hours[nextIdx];
      const next = { ...simValues, observationHours: nextHour };
      setSimValues(next);
      const visible = simulatedAftershocks.filter((s) => s.hoursAfterMainshock <= nextHour);
      if (visible.length > 0) setActiveSimAftershockId(visible[visible.length - 1].id);
      void executeSimulation(next);
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [timelinePlaying, mode, simValues, simulatedAftershocks, executeSimulation]);

  const visibleSimulatedAftershocks = useMemo(
    () => simulatedAftershocks.filter((s) => s.hoursAfterMainshock <= simValues.observationHours),
    [simulatedAftershocks, simValues.observationHours]
  );

  const selectCity = (cityName: string) => {
    const city = QUICK_CITIES.find((c) => c.name === cityName);
    if (!city) return;
    setUserLat(city.lat);
    setUserLon(city.lon);
    setLocationLabel(city.name);
  };

  return (
    <div className="min-h-screen flex flex-col bg-base-200/50">
      {/* Clean Civic Observatory Header (non-sticky on mobile so content gets full viewport) */}
      <header className="bg-base-100 border-b border-base-300 lg:sticky lg:top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-box bg-primary text-primary-content flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base sm:text-lg leading-tight text-base-content">
                เช็กแผ่นดินไหวและอาฟเตอร์ช็อก
              </h1>
              <p className="text-xs text-base-content/70">
                ดูแรงสั่น ณ จุดที่คุณอยู่ และโอกาสเกิดอาฟเตอร์ช็อกในไทยและอาเซียน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toggleMode(mode === 'live' ? 'simulation' : 'live')}
              className={`btn btn-sm min-h-[44px] ${
                mode === 'simulation' ? 'btn-accent' : 'btn-outline'
              }`}
            >
              <FlaskConical className="w-4 h-4" />
              {mode === 'simulation' ? 'กลับไปดูข้อมูลจริง' : 'ทดลองจำลองเหตุการณ์'}
            </button>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="btn btn-sm btn-ghost border border-base-300 min-h-[44px]"
              title="ดึงรายงานล่าสุดจาก USGS, EMSC และกรมอุตุนิยมวิทยา"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">อัปเดตข้อมูล</span>
            </button>

            <button
              type="button"
              aria-label="สลับโหมดสว่างและโหมดมืด"
              onClick={() =>
                setTheme((t) => (t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'))
              }
              className="btn btn-sm btn-ghost border border-base-300 min-h-[44px] min-w-[44px]"
            >
              {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Navigation + Simple Location Picker */}
        <div className="max-w-[1360px] mx-auto px-3 sm:px-6 py-2 border-t border-base-300/70 bg-base-200/40 flex flex-wrap items-center justify-between gap-2.5">
          <nav className="flex flex-wrap items-center gap-1.5" aria-label="เมนูหลัก">
            <button
              type="button"
              onClick={() => setActiveTab('monitor')}
              className={`btn btn-sm min-h-[44px] ${
                activeTab === 'monitor' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              <MapIcon className="w-4 h-4" />
              สถานการณ์ตอนนี้
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('iot')}
              className={`btn btn-sm min-h-[44px] ${
                activeTab === 'iot' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              <Cpu className="w-4 h-4" />
              อุปกรณ์เตือน IoT
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backtest')}
              className={`btn btn-sm min-h-[44px] ${
                activeTab === 'backtest' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              ความแม่นยำระบบ
            </button>
          </nav>

          {/* Everyday User Location Bar */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-base-content/75 font-medium whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-primary" />
              ฉันอยู่ที่:
            </span>
            <select
              aria-label="เลือกจังหวัดของคุณ"
              className="select select-sm select-bordered w-auto min-w-[132px] min-h-[38px]"
              value={QUICK_CITIES.some((c) => c.name === locationLabel) ? locationLabel : ''}
              onChange={(e) => selectCity(e.target.value)}
            >
              <option value="" disabled>
                {locationLabel}
              </option>
              {QUICK_CITIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleUseBrowserGps}
              className="btn btn-sm btn-outline min-h-[38px]"
              title="ใช้ตำแหน่งปัจจุบันจาก GPS"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              ใช้ตำแหน่งฉัน
            </button>

            <button
              type="button"
              onClick={() => setShowCustomCoords((v) => !v)}
              aria-expanded={showCustomCoords}
              className="btn btn-sm btn-ghost min-h-[38px] text-base-content/75"
            >
              ระบุพิกัดเอง
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showCustomCoords ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {/* Optional Coordinate Inputs (hidden by default for everyday users) */}
        {showCustomCoords && (
          <div className="max-w-[1360px] mx-auto px-3 sm:px-6 py-2.5 border-t border-base-300/70 bg-base-100 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-base-content/75">กรอกพิกัดตัวเลข หรือคลิกเลือกตำแหน่งบนแผนที่ได้เลย:</span>
            <label className="inline-flex items-center gap-1.5">
              <span>ละติจูด</span>
              <input
                type="number"
                step="0.01"
                value={userLat}
                onChange={(e) => {
                  setUserLat(Number(e.target.value));
                  setLocationLabel('พิกัดที่กำหนดเอง');
                }}
                className="input input-xs input-bordered font-data w-24 min-h-8"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>ลองจิจูด</span>
              <input
                type="number"
                step="0.01"
                value={userLon}
                onChange={(e) => {
                  setUserLon(Number(e.target.value));
                  setLocationLabel('พิกัดที่กำหนดเอง');
                }}
                className="input input-xs input-bordered font-data w-24 min-h-8"
              />
            </label>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="max-w-[1360px] w-full mx-auto px-3 sm:px-6 py-5 space-y-5 flex-1">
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
            simulatedAftershocks={simulatedAftershocks}
            activeSimAftershockId={activeSimAftershockId}
            timelinePlaying={timelinePlaying}
            onChange={setSimValues}
            onRun={executeSimulation}
            onGenerateAftershocks={handleGenerateAftershocks}
            onToggleTimeline={handleToggleTimeline}
            onSelectSimAftershock={(item) => setActiveSimAftershockId(item.id)}
            onClearAftershocks={handleClearAftershocks}
          />
        )}

        {activeTab === 'monitor' && (
          <>
            <HumanStatusHero
              prediction={prediction}
              locationLabel={locationLabel}
              busy={busyPred}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8">
                <SeismicMap
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={mode === 'live' ? selectedQuake?.id ?? null : null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  simulatedAftershocks={visibleSimulatedAftershocks}
                  activeSimAftershockId={activeSimAftershockId}
                  onSelectQuake={(q) => {
                    toggleMode('live');
                    setSelectedQuake(q);
                  }}
                  onChangeUserLocation={(lat, lon, label) => {
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(label ?? 'จุดที่เลือกบนแผนที่');
                  }}
                  onPickSimEpicenter={handlePickSimEpicenter}
                />
              </div>
              <div className="lg:col-span-4">
                <QuakeFeed
                  data={quakesData}
                  loading={loadingFeed}
                  selectedId={mode === 'live' ? selectedQuake?.id ?? null : null}
                  userLat={userLat}
                  userLon={userLon}
                  onSelect={(q) => {
                    toggleMode('live');
                    setSelectedQuake(q);
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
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

      <footer className="border-t border-base-300 bg-base-100 py-4 px-4 text-center text-xs text-base-content/70 space-y-1">
        <p>
          ข้อมูลแผ่นดินไหวจากข้อมูลเปิดของ USGS, EMSC และกรมอุตุนิยมวิทยา (TMD) ร่วมกับแนวรอยเลื่อนจาก GEM และกรมทรัพยากรธรณี (DMR)
        </p>
        <p className="text-base-content/60">
          ใช้สำหรับติดตามและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น ไม่ใช่ระบบทำนายแผ่นดินไหวล่วงหน้า โปรดยึดประกาศจากหน่วยงานทางการเป็นหลัก
        </p>
      </footer>
    </div>
  );
}
