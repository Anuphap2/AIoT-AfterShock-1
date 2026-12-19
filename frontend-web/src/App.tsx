import {
  Activity,
  AlertTriangle,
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
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { HumanStatusHero } from './components/HumanStatusHero';
import { QuakeFeed } from './components/QuakeFeed';
import { SeismicMap, type MapClickMode } from './components/SeismicMap';
import { SimulationBar } from './components/SimulationBar';
import { StepGuideBar, type StepGuideItem } from './components/StepGuideBar';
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
  const feedSectionRef = useRef<HTMLDivElement | null>(null);
  const heroSectionRef = useRef<HTMLDivElement | null>(null);
  const simSectionRef = useRef<HTMLDivElement | null>(null);
  const [revision, setRevision] = useState(0);
  const [locationPicked, setLocationPicked] = useState(false);
  const [guideCollapsed, setGuideCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-guide-collapsed') === '1';
    } catch {
      return false;
    }
  });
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
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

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
      setApiOnline(true);
      if (data.events.length > 0) {
        const top = [...data.events].sort((a, b) => b.mag - a.mag)[0];
        setSelectedQuake((prev) => prev ?? top);
      }
    } catch (err) {
      setApiOnline(false);
      const detail = err instanceof Error ? err.message : '';
      setErrorBanner(
        detail && !detail.startsWith('API Error')
          ? `ไม่สามารถเชื่อมต่อข้อมูลสดได้ (${detail})`
          : 'ขณะนี้ไม่สามารถเชื่อมต่อระบบข้อมูลแผ่นดินไหวได้ กรุณาลองใหม่อีกครั้ง หรือสลับไปทดลองในโหมดจำลองเหตุการณ์'
      );
    } finally {
      setLoadingFeed(false);
    }
  }, []);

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
        setLocationPicked(true);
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
    setLocationPicked(true);
    setLocationPickerOpen(false);
  };

  const toggleGuideCollapsed = (next: boolean) => {
    setGuideCollapsed(next);
    try {
      window.localStorage.setItem('asean-guide-collapsed', next ? '1' : '0');
    } catch {
      // Ignore storage errors in restricted browsers
    }
  };

  const guideSteps: StepGuideItem[] =
    mode === 'simulation'
      ? [
          {
            num: 1,
            title: 'เลือกเหตุการณ์จำลอง',
            hint: 'กดปุ่มตัวอย่าง หรือ “ปักจุดเอง”',
            done: prediction?.mode === 'simulation',
            active: prediction?.mode !== 'simulation',
            onClick: () =>
              simSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          },
          {
            num: 2,
            title: 'กด “จำลองอาฟเตอร์ช็อก”',
            hint: 'สุ่มลูกตามหลังใน 48 ชม.',
            done: simulatedAftershocks.length > 0,
            active: prediction?.mode === 'simulation' && simulatedAftershocks.length === 0,
            onClick: () => {
              simSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              if (prediction?.mode === 'simulation' && simulatedAftershocks.length === 0) {
                handleGenerateAftershocks();
              }
            },
          },
          {
            num: 3,
            title: 'กด “เล่น” หรือเลือกเวลา',
            hint: 'ดูคลื่นและเปอร์เซ็นต์ที่เปลี่ยนไป',
            done: timelinePlaying,
            active: simulatedAftershocks.length > 0 && !timelinePlaying,
            onClick: () => {
              if (simulatedAftershocks.length > 0) {
                handleToggleTimeline();
              } else {
                mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }
            },
          },
        ]
      : [
          {
            num: 1,
            title: `เลือกตำแหน่ง (${locationLabel})`,
            hint: 'กดเพื่อเปลี่ยนจังหวัดหรือ GPS',
            done: locationPicked,
            active: !locationPicked && !selectedQuake,
            onClick: () => {
              setMoreMenuOpen(false);
              setLocationPickerOpen(true);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          {
            num: 2,
            title: 'เลือกเหตุแผ่นดินไหว',
            hint: 'กดกรอง M4+ / M5+ แล้วแตะรายการ',
            done: Boolean(selectedQuake),
            active: !selectedQuake,
            onClick: () =>
              feedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          },
          {
            num: 3,
            title: 'อ่านผลกระทบ & ความเสี่ยง',
            hint: 'ดูคำแนะนำความปลอดภัยด้านบน',
            done: Boolean(prediction && prediction.mode === 'live'),
            active: Boolean(selectedQuake && !prediction),
            onClick: () =>
              heroSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          },
        ];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Frosted Observatory Header */}
      <header className="bg-base-100/88 backdrop-blur-md border-b border-base-300/90 sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 relative">
          {/* Brand + Live Status Dot */}
          <button
            type="button"
            onClick={() => toggleMode('live')}
            className="flex items-center gap-2.5 text-left hover:opacity-90 cursor-pointer shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-primary text-primary-content flex items-center justify-center shrink-0 shadow-sm">
              <Activity className="w-5 h-5" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="font-bold text-[15px] sm:text-base text-base-content tracking-tight">
                เช็กแผ่นดินไหว
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-base-content/60 font-medium">
                <span className="relative flex h-2 w-2">
                  {apiOnline === true && (
                    <span className="seismic-pulse-ring absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      apiOnline === true
                        ? 'bg-success'
                        : apiOnline === false
                          ? 'bg-warning'
                          : 'bg-base-content/30'
                    }`}
                  />
                </span>
                {apiOnline === true
                  ? `เชื่อมต่อสด · ${quakesData?.events.length ?? 0} เหตุ (7 วัน)`
                  : apiOnline === false
                    ? 'ออฟไลน์ชั่วคราว'
                    : 'กำลังเชื่อมต่อ...'}
              </span>
            </div>
          </button>

          {/* Primary User Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Prominent Everyday Location Button */}
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setLocationPickerOpen((v) => !v);
              }}
              aria-expanded={locationPickerOpen}
              className="btn btn-sm bg-base-100 border border-base-300 hover:border-primary/50 hover:bg-base-200/60 min-h-[38px] gap-1.5 font-medium shadow-xs"
            >
              <MapPin className="w-4 h-4 text-primary shrink-0" />
              <span className="max-w-[110px] sm:max-w-[140px] truncate">{locationLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-60 transition-transform ${
                  locationPickerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Desktop 2-Mode Switch */}
            <div
              className="hidden md:flex items-center bg-base-200/80 border border-base-300 rounded-lg p-0.5"
              role="group"
              aria-label="เลือกโหมด"
            >
              <button
                type="button"
                onClick={() => toggleMode('live')}
                className={`btn btn-sm border-0 min-h-[34px] h-[34px] rounded-md ${
                  activeTab === 'monitor' && mode === 'live'
                    ? 'btn-primary shadow-sm'
                    : 'btn-ghost text-base-content/75'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                สถานการณ์จริง
              </button>
              <button
                type="button"
                onClick={() => toggleMode('simulation')}
                className={`btn btn-sm border-0 min-h-[34px] h-[34px] rounded-md ${
                  activeTab === 'monitor' && mode === 'simulation'
                    ? 'btn-accent shadow-sm'
                    : 'btn-ghost text-base-content/75'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                จำลองเหตุ
              </button>
            </div>

            {/* Quick Theme Toggle */}
            <button
              type="button"
              aria-label={theme === 'observatory-light' ? 'เปลี่ยนเป็นโหมดมืด' : 'เปลี่ยนเป็นโหมดสว่าง'}
              title={theme === 'observatory-light' ? 'โหมดมืด' : 'โหมดสว่าง'}
              onClick={() =>
                setTheme((t) => (t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'))
              }
              className="btn btn-sm btn-ghost border border-base-300/80 btn-square min-h-[38px] w-[38px]"
            >
              {theme === 'observatory-light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>

            {/* Secondary Tools Menu */}
            <button
              type="button"
              onClick={() => {
                setLocationPickerOpen(false);
                setMoreMenuOpen((v) => !v);
              }}
              aria-expanded={moreMenuOpen}
              aria-label="เมนูเพิ่มเติม"
              className={`btn btn-sm min-h-[38px] ${
                moreMenuOpen || activeTab !== 'monitor'
                  ? 'btn-neutral btn-outline'
                  : 'btn-ghost border border-base-300/80'
              }`}
            >
              <Menu className="w-4 h-4" />
              <span className="hidden lg:inline">เพิ่มเติม</span>
            </button>
          </div>

          {/* Friendly Location Picker Panel */}
          {locationPickerOpen && (
            <div className="w-full mt-1 p-4 bg-base-100 border border-base-300 rounded-xl shadow-lg space-y-3">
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
                    className={`btn btn-sm min-h-[36px] ${
                      locationLabel === city.name ? 'btn-primary' : 'btn-outline border-base-300'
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
                  className="btn btn-sm btn-primary btn-outline min-h-[36px]"
                >
                  <LocateFixed className="w-4 h-4" />
                  ใช้ตำแหน่งปัจจุบัน (GPS)
                </button>
                <button
                  type="button"
                  onClick={() => startMapPinPick('pick-user')}
                  className="btn btn-sm btn-outline border-base-300 min-h-[36px]"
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
            <div className="absolute right-3 sm:right-6 top-[58px] z-40 w-64 bg-base-100 border border-base-300 rounded-xl shadow-xl p-2 space-y-1 text-sm">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('iot');
                  setMoreMenuOpen(false);
                }}
                className={`btn btn-sm w-full justify-start min-h-[38px] ${
                  activeTab === 'iot' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                <Cpu className="w-4 h-4" />
                อุปกรณ์เตือน IoT (ESP32)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('backtest');
                  setMoreMenuOpen(false);
                }}
                className={`btn btn-sm w-full justify-start min-h-[38px] ${
                  activeTab === 'backtest' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                ความแม่นยำระบบ (Back-test)
              </button>
              <div className="border-t border-base-300 my-1" />
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="btn btn-sm btn-ghost w-full justify-start min-h-[38px]"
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
                className="btn btn-sm btn-ghost w-full justify-start min-h-[38px]"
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
      <main className="max-w-[1320px] w-full mx-auto px-3 sm:px-6 pt-3.5 sm:pt-4 pb-24 md:pb-6 space-y-3.5 sm:space-y-4 flex-1">
        {errorBanner && (
          <div
            role="alert"
            className="surface-card border-error/40 bg-error/[0.06] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-medium text-base-content">เชื่อมต่อข้อมูลไม่สำเร็จ</p>
                <p className="text-xs text-base-content/75 leading-relaxed">{errorBanner}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void loadQuakes();
                  refresh();
                }}
                className="btn btn-xs btn-error btn-outline min-h-[32px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                ลองใหม่
              </button>
              {mode === 'live' && (
                <button
                  type="button"
                  onClick={() => toggleMode('simulation')}
                  className="btn btn-xs btn-accent min-h-[32px]"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  ลองโหมดจำลอง
                </button>
              )}
              <button
                type="button"
                aria-label="ปิดการแจ้งเตือน"
                onClick={() => setErrorBanner(null)}
                className="btn btn-xs btn-ghost btn-circle"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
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
              {activeTab === 'iot' ? 'โหมดอุปกรณ์เตือน IoT' : 'ผลทดสอบความแม่นยำย้อนหลัง'}
            </span>
          </div>
        )}

        {activeTab === 'monitor' && (
          <StepGuideBar
            mode={mode}
            steps={guideSteps}
            collapsed={guideCollapsed}
            onToggleCollapsed={toggleGuideCollapsed}
          />
        )}

        {activeTab === 'monitor' && mode === 'simulation' && (
          <div ref={simSectionRef}>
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
          </div>
        )}

        {activeTab === 'monitor' && (
          <>
            <div ref={heroSectionRef}>
              <HumanStatusHero
                prediction={prediction}
                mode={mode}
                locationLabel={locationLabel}
                busy={busyPred}
                onChangeLocationClick={() => setLocationPickerOpen(true)}
                onSwitchToSimulation={() => toggleMode('simulation')}
              />
            </div>

            <div ref={mapSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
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
                    setLocationPicked(true);
                  }}
                  onPickSimEpicenter={handlePickSimEpicenter}
                />
              </div>
              <div ref={feedSectionRef} className="lg:col-span-4">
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
                  onRetry={() => void loadQuakes()}
                  onSwitchToSimulation={() => toggleMode('simulation')}
                />
              </div>
            </div>

            {/* Clean Compact Summary + Progressive Academic Drawer */}
            {prediction && (
              <section className="surface-card p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-sm sm:text-base">
                      แนวโน้มอาฟเตอร์ช็อกระยะยาว (ขนาด M4 ขึ้นไป)
                    </h3>
                    <p className="text-xs text-base-content/65">
                      ประมาณการตามช่วงเวลาหลังเหตุหลักจากสถิติพื้นฐาน
                    </p>
                  </div>
                  <span className="text-xs text-base-content/65">
                    คลื่นถึงจุดคุณในประมาณ{' '}
                    <strong className="font-data text-base-content">
                      {formatThaiDuration(prediction.siteImpact.sWaveSec)}
                    </strong>{' '}
                    · ลึก <span className="font-data">{prediction.event.depth.toFixed(0)} กม.</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {prediction.windows.map((w) => (
                    <div
                      key={w.windowLabel}
                      className="bg-base-200/50 border border-base-300 rounded-box px-3 py-2.5 text-center"
                    >
                      <div className="text-xs text-base-content/70">
                        {WINDOW_SHORT_THAI[w.windowLabel] ?? w.windowLabel}
                      </div>
                      <div className="font-data text-lg sm:text-xl font-bold text-primary mt-0.5">
                        {(w.probabilities.m4 * 100).toFixed(1)}%
                      </div>
                    </div>
                  ))}
                </div>

                <details className="group border border-base-300 rounded-box bg-base-200/30">
                  <summary className="cursor-pointer select-none px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-2 list-none">
                    <span>ดูรายละเอียดเชิงลึก กราฟการลดทอน และข้อมูลทางธรณีวิทยา (สำหรับผู้สนใจ / นักวิจัย)</span>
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

      <footer className="border-t border-base-300 bg-base-100/80 py-4 px-4 pb-24 md:pb-4 text-center text-xs text-base-content/65 space-y-1">
        <p>ข้อมูลเปิดจาก USGS, EMSC, กรมอุตุนิยมวิทยา (TMD) และแนวรอยเลื่อน GEM / DMR</p>
        <p className="text-base-content/55">
          ใช้ติดตามและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น ไม่ใช่ระบบทำนายแผ่นดินไหวล่วงหน้า
        </p>
      </footer>

      {/* Mobile Native-Feel Bottom Navigation Bar */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-base-100/95 backdrop-blur-md border-t border-base-300 px-2 pt-1.5 pb-safe shadow-[0_-4px_20px_-10px_rgba(0,0,0,0.2)]"
      >
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => toggleMode('live')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'monitor' && mode === 'live'
                ? 'bg-primary/12 text-primary font-semibold'
                : 'text-base-content/65'
            }`}
          >
            <Radio className="w-4 h-4" />
            <span>จริง</span>
          </button>
          <button
            type="button"
            onClick={() => toggleMode('simulation')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'monitor' && mode === 'simulation'
                ? 'bg-accent/15 text-accent font-semibold'
                : 'text-base-content/65'
            }`}
          >
            <FlaskConical className="w-4 h-4" />
            <span>จำลอง</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('iot')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'iot'
                ? 'bg-primary/12 text-primary font-semibold'
                : 'text-base-content/65'
            }`}
          >
            <Cpu className="w-4 h-4" />
            <span>IoT</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('backtest')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === 'backtest'
                ? 'bg-primary/12 text-primary font-semibold'
                : 'text-base-content/65'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>ความแม่นยำ</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
