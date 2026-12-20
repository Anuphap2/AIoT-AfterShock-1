import {
  Activity,
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Cpu,
  FlaskConical,
  LocateFixed,
  MapPin,
  Menu,
  Moon,
  Radio,
  RefreshCw,
  Sun,
  Waves,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { HumanStatusHero } from './components/HumanStatusHero';
import { QuakeFeed } from './components/QuakeFeed';
import { SeismicMap, type MapClickMode } from './components/SeismicMap';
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
import { formatThaiDuration } from './lib/timeFormat';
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

const WINDOW_SHORT_THAI: Record<string, string> = {
  '24h': '24 ชม.',
  '72h': '3 วัน',
  '7d': '7 วัน',
  '30d': '30 วัน',
};

export default function App() {
  const [theme, setTheme] = useState<'observatory-light' | 'observatory-dark'>('observatory-light');
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [mode, setMode] = useState<'live' | 'simulation'>('live');

  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);
  const [locationLabel, setLocationLabel] = useState('กรุงเทพฯ');
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<MapClickMode>('browse');

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [selectedQuake, setSelectedQuake] = useState<StoredQuake | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const simulationRun = useRef(0);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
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
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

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
    const tick = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [mode]);

  const syncedAgoSec =
    quakesData?.lastSyncedMs != null
      ? Math.max(0, Math.floor((nowTickMs - quakesData.lastSyncedMs) / 1000))
      : null;

  const freshnessLabel =
    syncedAgoSec === null
      ? loadingFeed
        ? 'กำลังเชื่อมต่อฟีดแผ่นดินไหว...'
        : 'รอข้อมูลอัปเดตจากระบบ'
      : syncedAgoSec < 60
        ? `อัปเดตล่าสุดเมื่อ ${syncedAgoSec} วินาทีที่แล้ว`
        : syncedAgoSec < 3600
          ? `อัปเดตล่าสุดเมื่อ ${Math.floor(syncedAgoSec / 60)} นาที ${syncedAgoSec % 60} วินาทีที่แล้ว`
          : syncedAgoSec < 86_400
            ? `อัปเดตล่าสุดเมื่อ ${Math.floor(syncedAgoSec / 3600)} ชม. ที่แล้ว`
            : `อัปเดตล่าสุดเมื่อ ${Math.floor(syncedAgoSec / 86_400)} วันที่แล้ว`;

  const freshnessDotClass =
    quakesData?.stale || (syncedAgoSec !== null && syncedAgoSec > 180)
      ? 'bg-error'
      : syncedAgoSec !== null && syncedAgoSec > 90
        ? 'bg-warning'
        : 'bg-success';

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
    setMoreMenuOpen(false);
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
    setLocationPickerOpen(false);
    if (!navigator.geolocation) {
      setErrorBanner('อุปกรณ์นี้ไม่รองรับ GPS กรุณาเลือกจังหวัดหรือปักหมุดบนแผนที่');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLat(Number(pos.coords.latitude.toFixed(4)));
        setUserLon(Number(pos.coords.longitude.toFixed(4)));
        setLocationLabel('ตำแหน่งปัจจุบัน (GPS)');
      },
      () => {
        setErrorBanner('ยังไม่ได้รับสิทธิ์อ่าน GPS กรุณาเลือกจังหวัดหรือปักหมุดบนแผนที่แทน');
      }
    );
  };

  const startMapPinPick = (pickType: 'pick-user' | 'pick-epicenter') => {
    setLocationPickerOpen(false);
    setActiveTab('monitor');
    setMapClickMode(pickType);
    window.setTimeout(() => {
      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const toggleMode = (nextMode: 'live' | 'simulation') => {
    setActiveTab('monitor');
    setMoreMenuOpen(false);
    if (mode === nextMode) return;
    simulationRun.current++;
    setTimelinePlaying(false);
    setMapClickMode('browse');
    setBusyPred(false);
    setPrediction(null);
    setMode(nextMode);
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

  const selectCity = (city: (typeof QUICK_CITIES)[number]) => {
    setUserLat(city.lat);
    setUserLon(city.lon);
    setLocationLabel(city.name);
    setLocationPickerOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-base-200/45">
      {/* Ultra-Clean Single-Row Header */}
      <header className="bg-base-100 border-b border-base-300 lg:sticky lg:top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 relative">
          {/* Brand */}
          <button
            type="button"
            onClick={() => toggleMode('live')}
            className="flex items-center gap-2.5 text-left hover:opacity-90 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-box bg-primary text-primary-content flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <span className="font-bold text-base sm:text-lg text-base-content leading-tight">
              เช็กแผ่นดินไหว
            </span>
          </button>

          {/* Primary User Controls: Location + Mode + More Menu */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Prominent Everyday Location Button */}
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setLocationPickerOpen((v) => !v);
              }}
              aria-expanded={locationPickerOpen}
              className="btn btn-sm btn-outline min-h-[40px] gap-1.5 font-medium"
            >
              <MapPin className="w-4 h-4 text-primary" />
              <span className="max-w-[140px] truncate">{locationLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-70 transition-transform ${
                  locationPickerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Clean 2-Mode Switch */}
            <div className="join border border-base-300 rounded-box" role="group" aria-label="เลือกโหมด">
              <button
                type="button"
                onClick={() => toggleMode('live')}
                className={`btn btn-sm join-item min-h-[40px] ${
                  activeTab === 'monitor' && mode === 'live' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                สถานการณ์จริง
              </button>
              <button
                type="button"
                onClick={() => toggleMode('simulation')}
                className={`btn btn-sm join-item min-h-[40px] ${
                  activeTab === 'monitor' && mode === 'simulation' ? 'btn-accent' : 'btn-ghost'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                จำลองเหตุ
              </button>
            </div>

            {/* Secondary Tools Menu (IoT, Backtest, Sync, Theme) */}
            <button
              type="button"
              onClick={() => {
                setLocationPickerOpen(false);
                setMoreMenuOpen((v) => !v);
              }}
              aria-expanded={moreMenuOpen}
              aria-label="เมนูเพิ่มเติม"
              className={`btn btn-sm min-h-[40px] ${
                moreMenuOpen || activeTab !== 'monitor' ? 'btn-neutral btn-outline' : 'btn-ghost border border-base-300'
              }`}
            >
              <Menu className="w-4 h-4" />
              <span className="hidden sm:inline">เพิ่มเติม</span>
            </button>
          </div>

          {/* Friendly Location Picker Panel */}
          {locationPickerOpen && (
            <div className="w-full mt-1 p-4 bg-base-100 border border-base-300 rounded-box shadow-md space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm">คุณอยู่ที่ไหน?</span>
                <button
                  type="button"
                  aria-label="ปิดหน้าต่างเลือกตำแหน่ง"
                  onClick={() => setLocationPickerOpen(false)}
                  className="btn btn-xs btn-ghost btn-circle"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {QUICK_CITIES.map((city) => (
                  <button
                    key={city.name}
                    type="button"
                    onClick={() => selectCity(city)}
                    className={`btn btn-sm min-h-[38px] ${
                      locationLabel === city.name ? 'btn-primary' : 'btn-outline'
                    }`}
                  >
                    {city.name}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-base-300/70">
                <button
                  type="button"
                  onClick={handleUseBrowserGps}
                  className="btn btn-sm btn-primary btn-outline min-h-[38px]"
                >
                  <LocateFixed className="w-4 h-4" />
                  ใช้ตำแหน่งปัจจุบัน (GPS)
                </button>
                <button
                  type="button"
                  onClick={() => startMapPinPick('pick-user')}
                  className="btn btn-sm btn-outline min-h-[38px]"
                >
                  <MapPin className="w-4 h-4 text-primary" />
                  ปักหมุดเองบนแผนที่
                </button>
              </div>

              <details className="text-xs text-base-content/75">
                <summary className="cursor-pointer select-none hover:text-base-content">
                  กรอกพิกัดตัวเลขเอง (ละติจูด / ลองจิจูด)
                </summary>
                <div className="flex flex-wrap items-center gap-3 mt-2 pt-2 border-t border-base-300/60">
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
              </details>
            </div>
          )}

          {/* Clean Secondary Tools Popover */}
          {moreMenuOpen && (
            <div className="absolute right-3 sm:right-6 top-14 z-40 w-64 bg-base-100 border border-base-300 rounded-box shadow-lg p-2 space-y-1 text-sm">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('iot');
                  setMoreMenuOpen(false);
                }}
                className={`btn btn-sm w-full justify-start min-h-[40px] ${
                  activeTab === 'iot' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                <Cpu className="w-4 h-4" />
                จำลองกล่องแจ้งเตือน (ESP32)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('backtest');
                  setMoreMenuOpen(false);
                }}
                className={`btn btn-sm w-full justify-start min-h-[40px] ${
                  activeTab === 'backtest' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                ความแม่นยำของระบบ
              </button>
              <div className="border-t border-base-300 my-1" />
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="btn btn-sm btn-ghost w-full justify-start min-h-[40px]"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                อัปเดตข้อมูลล่าสุด
              </button>
              <button
                type="button"
                onClick={() => {
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  );
                  setMoreMenuOpen(false);
                }}
                className="btn btn-sm btn-ghost w-full justify-start min-h-[40px]"
              >
                {theme === 'observatory-light' ? (
                  <>
                    <Moon className="w-4 h-4" />
                    เปลี่ยนเป็นโหมดมืด
                  </>
                ) : (
                  <>
                    <Sun className="w-4 h-4" />
                    เปลี่ยนเป็นโหมดสว่าง
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1280px] w-full mx-auto px-3 sm:px-6 py-5 space-y-5 flex-1">
        {mode === 'live' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-box bg-base-100 border border-base-300 px-3.5 py-2 text-xs text-base-content/80">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2 h-2 rounded-full shrink-0 ${freshnessDotClass}`} aria-hidden="true" />
              <span className="font-data font-medium text-base-content">{freshnessLabel}</span>
              <span className="hidden sm:inline text-base-content/60">
                · เช็กข้อมูลแผ่นดินไหวอัตโนมัติทุก 1 นาที
              </span>
            </div>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="btn btn-xs btn-ghost gap-1 min-h-[32px]"
              aria-label="อัปเดตข้อมูลล่าสุด"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'กำลังอัปเดต...' : 'รีเฟรช'}</span>
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="alert alert-error text-xs py-2.5">
            <span>{errorBanner}</span>
          </div>
        )}

        {activeTab !== 'monitor' && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('monitor')}
              className="btn btn-sm btn-ghost min-h-[38px]"
            >
              <ArrowLeft className="w-4 h-4" />
              กลับหน้าเช็กแผ่นดินไหว
            </button>
            <span className="text-xs text-base-content/65">
              {activeTab === 'iot' ? 'จำลองกล่องแจ้งเตือนแผ่นดินไหว' : 'ระบบนี้เชื่อถือได้แค่ไหน'}
            </span>
          </div>
        )}

        {activeTab === 'monitor' && mode === 'simulation' && (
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
            onStartPickEpicenter={() => startMapPinPick('pick-epicenter')}
          />
        )}

        {activeTab === 'monitor' && (
          <>
            <HumanStatusHero
              prediction={prediction}
              locationLabel={locationLabel}
              busy={busyPred}
              onChangeLocationClick={() => setLocationPickerOpen(true)}
            />

            <div ref={mapSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8">
                <SeismicMap
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={mode === 'live' ? selectedQuake?.id ?? null : null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  clickMode={mapClickMode}
                  onChangeClickMode={setMapClickMode}
                  simulatedAftershocks={visibleSimulatedAftershocks}
                  activeSimAftershockId={activeSimAftershockId}
                  onSelectQuake={(q) => {
                    toggleMode('live');
                    setSelectedQuake(q);
                  }}
                  onChangeUserLocation={(lat, lon, label) => {
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(label ?? 'จุดที่ปักบนแผนที่');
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

            {/* Two Core Pillars: 1) P-wave -> S-wave Arrival Timeline & 2) Aftershock Forecast */}
            {prediction && (
              <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-5">
                {/* Core 1: Visual P-wave -> S-wave Timeline */}
                <div className="rounded-box bg-base-200/45 border border-base-300 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-box bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                        <Waves className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm sm:text-base text-base-content">
                          1. การจับคลื่นนำหน้า (P-wave) ก่อนแรงสั่นหลัก (S-wave)
                        </h3>
                        <p className="text-xs text-base-content/70 mt-0.5">
                          คลื่น P วิ่งเร็วกว่าแต่สั่นเบา ส่วนคลื่น S ตามมาทีหลังและทำให้รู้สึกสั่นแรง ช่วงห่างระหว่าง 2 คลื่นคือเวลาเตรียมตัว
                        </p>
                      </div>
                    </div>
                    <span className="badge badge-primary badge-outline font-data text-xs shrink-0">
                      ห่างจุดเกิดเหตุ {Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} กม.
                    </span>
                  </div>

                  {(() => {
                    const pSec = Math.max(0, prediction.siteImpact.pWaveSec);
                    const sSec = Math.max(pSec, prediction.siteImpact.sWaveSec);
                    const gapSec = Math.max(0, prediction.siteImpact.sMinusPSec);
                    const pPct = sSec > 0 ? Math.min(95, Math.max(12, Math.round((pSec / sSec) * 100))) : 55;
                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                          <div className="bg-base-100 border border-base-300 rounded-box p-3">
                            <div className="text-base-content/70 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-info shrink-0" aria-hidden="true" />
                              คลื่นนำหน้า (P-wave) มาถึงใน
                            </div>
                            <div className="font-data text-xl font-bold text-info mt-0.5">
                              {formatThaiDuration(pSec)}
                            </div>
                            <div className="text-[11px] text-base-content/65">มาถึงก่อน · แรงสั่นเบา</div>
                          </div>

                          <div className="bg-base-100 border border-base-300 rounded-box p-3">
                            <div className="text-base-content/70 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-error shrink-0" aria-hidden="true" />
                              คลื่นสั่นหลัก (S-wave) มาถึงใน
                            </div>
                            <div className="font-data text-xl font-bold text-error mt-0.5">
                              {formatThaiDuration(sSec)}
                            </div>
                            <div className="text-[11px] text-base-content/65">แรงสั่นหลักที่รู้สึกชัด</div>
                          </div>

                          <div className="bg-primary/[0.06] border border-primary/30 rounded-box p-3">
                            <div className="text-base-content/75 font-medium">
                              ช่วงเวลาเตรียมตัว (S − P)
                            </div>
                            <div className="font-data text-xl font-bold text-primary mt-0.5">
                              {formatThaiDuration(gapSec)}
                            </div>
                            <div className="text-[11px] text-base-content/70">
                              {prediction.siteImpact.blindZone
                                ? 'อยู่ใกล้ศูนย์กลางมาก (เวลาเตรียมตัวน้อย)'
                                : 'เวลาก่อนแรงสั่นหลักถึงจุดที่คุณอยู่ (เชิงทฤษฎี)'}
                            </div>
                          </div>
                        </div>

                        {/* Exact Seismic Impact Numbers Strip (Nothing Hidden) */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-data">
                          <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                            <span className="font-sans text-base-content/65 block">ความแรงจุดที่คุณอยู่</span>
                            <strong className="text-base-content text-xs">
                              MMI {prediction.siteImpact.estimatedMmi.toFixed(1)} ({prediction.siteImpact.mmiRangeLabel})
                            </strong>
                          </div>
                          <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                            <span className="font-sans text-base-content/65 block">ระยะแนวราบ / แนวตรง</span>
                            <strong className="text-base-content text-xs">
                              {Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} / {Math.round(prediction.siteImpact.hypocentralDistKm).toLocaleString()} กม.
                            </strong>
                          </div>
                          <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                            <span className="font-sans text-base-content/65 block">ความลึกจุดเกิดเหตุ</span>
                            <strong className="text-base-content text-xs">
                              {prediction.event.depth.toFixed(1)} กม. · ขนาด {prediction.event.mag.toFixed(1)}
                            </strong>
                          </div>
                          <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                            <span className="font-sans text-base-content/65 block">สภาพชั้นดิน (Vs30)</span>
                            <strong className="text-base-content text-xs">
                              {prediction.siteImpact.vs30} m/s
                              {prediction.siteImpact.inBangkokBasin ? ` (+${prediction.siteImpact.basinOffsetMmi.toFixed(2)} ดินอ่อน)` : ''}
                            </strong>
                          </div>
                        </div>

                        {/* Visual 2-Bar P vs S Arrival Comparison */}
                        <div className="bg-base-100 border border-base-300 rounded-box p-3 space-y-2 text-xs">
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                              <span className="font-medium text-info">คลื่นนำหน้า (P-wave)</span>
                              <span className="font-data text-base-content/75">{formatThaiDuration(pSec)}</span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-base-200 overflow-hidden" aria-hidden="true">
                              <div className="h-full rounded-full bg-info" style={{ width: `${pPct}%` }} />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                              <span className="font-medium text-error">คลื่นสั่นหลัก (S-wave)</span>
                              <span className="font-data text-base-content/75">
                                {formatThaiDuration(sSec)} (+{formatThaiDuration(gapSec)} หลังคลื่น P)
                              </span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-base-200 overflow-hidden" aria-hidden="true">
                              <div className="h-full rounded-full bg-error" style={{ width: '100%' }} />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Core 2: Aftershock Multi-Day Visual Bars */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-box bg-warning/15 text-warning flex items-center justify-center shrink-0 mt-0.5">
                        <Radio className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm sm:text-base">
                          2. โอกาสเกิดแรงสั่นตามมา (Aftershock) ในช่วงวันข้างหน้า
                        </h3>
                        <p className="text-xs text-base-content/65">
                          ประเมินโอกาสที่จะมีแผ่นดินไหวขนาด 4.0 ขึ้นไปตามมา · ความลึกเหตุหลัก{' '}
                          <span className="font-data">{prediction.event.depth.toFixed(0)} กม.</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {prediction.windows.map((w) => {
                      const pctVal = Math.round(w.probabilities.m4 * 1000) / 10;
                      const barColor =
                        pctVal >= 50 ? 'bg-error' : pctVal >= 20 ? 'bg-warning' : 'bg-primary';
                      const levelWord =
                        pctVal >= 50 ? 'โอกาสสูง' : pctVal >= 20 ? 'ควรระวัง' : 'โอกาสต่ำ';
                      return (
                        <div
                          key={w.windowLabel}
                          className="bg-base-200/50 border border-base-300 rounded-box px-3.5 py-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1 text-xs text-base-content/75">
                            <span className="font-medium">
                              {WINDOW_SHORT_THAI[w.windowLabel] ?? w.windowLabel}
                            </span>
                            <span className="text-[11px] text-base-content/60">{levelWord}</span>
                          </div>
                          <div className="font-data text-xl sm:text-2xl font-bold text-base-content">
                            {pctVal.toFixed(1)}%
                          </div>
                          <div className="w-full h-2 rounded-full bg-base-300/70 overflow-hidden" aria-hidden="true">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${Math.min(100, Math.max(4, pctVal))}%` }}
                            />
                          </div>
                          <div className="pt-1 border-t border-base-300/60 grid grid-cols-3 gap-1 text-[10px] font-data text-base-content/75">
                            <div>
                              <span className="font-sans text-base-content/55 block">3.0+</span>
                              {(w.probabilities.m3 * 100).toFixed(0)}%
                            </div>
                            <div>
                              <span className="font-sans text-base-content/55 block">5.0+</span>
                              {(w.probabilities.m5 * 100).toFixed(1)}%
                            </div>
                            <div>
                              <span className="font-sans text-base-content/55 block">ใหญ่กว่า</span>
                              <span className="text-warning font-semibold">
                                {(w.probabilities.largerThanMainshock * 100).toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <details className="group border border-base-300 rounded-box bg-base-200/30">
                  <summary className="cursor-pointer select-none px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-2 list-none">
                    <span>ดูข้อมูลเชิงลึกและกราฟ (สำหรับผู้สนใจ / นักวิจัย)</span>
                    <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180 shrink-0" />
                  </summary>
                  <div className="p-4 pt-2 border-t border-base-300/70 grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    <AftershockPanel prediction={prediction} />
                    <WaveImpactPanel prediction={prediction} />
                  </div>
                </details>
              </section>
            )}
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

      <footer className="border-t border-base-300 bg-base-100 py-4 px-4 text-center text-xs text-base-content/65 space-y-1">
        <p>ข้อมูลจาก USGS, EMSC และกรมอุตุนิยมวิทยา (TMD)</p>
        <p className="text-base-content/55">
          ใช้ติดตามและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น ไม่ใช่ระบบทำนายแผ่นดินไหวล่วงหน้า
        </p>
      </footer>
    </div>
  );
}
