import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  Cpu,
  FlaskConical,
  LocateFixed,
  MapPin,
  Menu,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { FeltReportModal } from './components/FeltReportModal';
import { HumanStatusHero } from './components/HumanStatusHero';
import { QuakeFeed } from './components/QuakeFeed';
import { SeismicMap, type MapClickMode } from './components/SeismicMap';
import {
  SimulationBanner,
  SimulationParamsPanel,
  SimulationScenarioStrip,
  SimulationTimelineBar,
} from './components/SimulationBar';
import { StepGuideBar, type StepGuideItem } from './components/StepGuideBar';
import { VirtualIoTPanel } from './components/VirtualIoTPanel';
import { WaveImpactPanel } from './components/WaveImpactPanel';
import { generateSyntheticAftershocks, type SimulatedAftershock } from './lib/aftershockSim';
import {
  fetchBacktestMetrics,
  fetchEventPrediction,
  fetchIoTStatus,
  fetchQuakes,
  runSimulation,
  triggerManualSync,
} from './lib/api';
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

const WINDOW_SHORT_THAI: Record<string, string> = {
  '24h': '24 ชม.',
  '72h': '3 วัน',
  '7d': '7 วัน',
  '30d': '30 วัน',
};

function formatThaiTimestamp(ms: number | null): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`;
}

function formatThaiDateTime(ms: number | null): string {
  if (!ms) return 'ไม่ทราบเวลา';
  const d = new Date(ms);
  return `${d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
  })} ${d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`;
}

export default function App() {
  const [theme, setTheme] = useState<'observatory-light' | 'observatory-dark'>('observatory-light');
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [mode, setMode] = useState<'live' | 'simulation'>('live');
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');

  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);
  const [locationLabel, setLocationLabel] = useState('กรุงเทพฯ');
  const [locationPicked, setLocationPicked] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [feltReportOpen, setFeltReportOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<MapClickMode>('browse');

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [pendingQuakesData, setPendingQuakesData] = useState<QuakesResponse | null>(null);
  const [newEventsCount, setNewEventsCount] = useState(0);
  const [selectedQuake, setSelectedQuake] = useState<StoredQuake | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  const simulationRun = useRef(0);
  const locationBtnRef = useRef<HTMLButtonElement | null>(null);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);
  const feedSectionRef = useRef<HTMLDivElement | null>(null);
  const heroSectionRef = useRef<HTMLDivElement | null>(null);
  const simSectionRef = useRef<HTMLDivElement | null>(null);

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

  const [guideCollapsed, setGuideCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-guide-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const simValidation = useMemo(
    () => validateSimulationInputs(simValues, userLat, userLon),
    [simValues, userLat, userLon]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Close menus on Escape and return focus cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (locationPickerOpen) {
          setLocationPickerOpen(false);
          locationBtnRef.current?.focus();
        }
        if (moreMenuOpen) setMoreMenuOpen(false);
        if (mapClickMode !== 'browse') setMapClickMode('browse');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locationPickerOpen, moreMenuOpen, mapClickMode]);

  const loadQuakes = useCallback(async (isBackgroundRefresh = false) => {
    if (!isBackgroundRefresh) setLoadingFeed(true);
    setErrorBanner(null);
    try {
      const data = await fetchQuakes(168, 2.0);
      setApiOnline(true);
      setLastUpdatedMs(Date.now());

      if (isBackgroundRefresh && quakesData && quakesData.events.length > 0) {
        const knownIds = new Set(quakesData.events.map((e) => e.id));
        const added = data.events.filter((e) => !knownIds.has(e.id));
        if (added.length > 0) {
          // Do NOT hijack user's currently selected event or scroll position
          setPendingQuakesData(data);
          setNewEventsCount(added.length);
          return;
        }
      }

      setQuakesData(data);
      setPendingQuakesData(null);
      setNewEventsCount(0);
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
          : 'ขณะนี้ไม่สามารถเชื่อมต่อระบบข้อมูลแผ่นดินไหวได้ กรุณาลองใหม่อีกครั้ง หรือสลับไปทดลองโหมดจำลองเหตุ'
      );
    } finally {
      if (!isBackgroundRefresh) setLoadingFeed(false);
    }
  }, [quakesData]);

  const handleAckNewEvents = () => {
    if (pendingQuakesData) {
      setQuakesData(pendingQuakesData);
      setPendingQuakesData(null);
    }
    setNewEventsCount(0);
  };

  const refresh = () => setRevision((r) => r + 1);

  useEffect(() => {
    void loadQuakes(false);
    fetchBacktestMetrics()
      .then(setBacktest)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'live') return;
    const interval = window.setInterval(refresh, 15_000);
    const feed = window.setInterval(() => void loadQuakes(true), 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.clearInterval(feed);
      window.removeEventListener('focus', refresh);
    };
  }, [mode, activeTab, loadQuakes]);

  // IoT polling stops immediately when leaving IoT tab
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

  // Live event prediction (ignore stale responses when switching A -> B quickly)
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
      await loadQuakes(false);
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
      setErrorBanner('อุปกรณ์นี้ไม่รองรับ GPS กรุณาเลือกพื้นที่ยอดนิยมหรือปักหมุดบนแผนที่');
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
        setErrorBanner('ยังไม่ได้รับสิทธิ์อ่าน GPS กรุณาเลือกพื้นที่ยอดนิยม ปักหมุด หรือกรอกพิกัดแทน');
      }
    );
  };

  const startMapPinPick = (pickType: 'pick-user' | 'pick-epicenter') => {
    setLocationPickerOpen(false);
    setActiveTab('monitor');
    setMobileView('map');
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
    if (nextMode === 'live') {
      setSimulatedAftershocks([]);
      setActiveSimAftershockId(null);
    }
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
    locationBtnRef.current?.focus();
  };

  const toggleGuideCollapsed = (next: boolean) => {
    setGuideCollapsed(next);
    try {
      window.localStorage.setItem('asean-guide-collapsed', next ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  };

  const guideSteps: StepGuideItem[] =
    mode === 'simulation'
      ? [
          {
            num: 1,
            title: 'เลือกเหตุการณ์',
            hint: 'preset หรือปักจุดเอง',
            done: prediction?.mode === 'simulation',
            active: prediction?.mode !== 'simulation',
            onClick: () =>
              simSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          },
          {
            num: 2,
            title: 'สร้างชุด 48 ชม.',
            hint: 'สุ่มลูกอาฟเตอร์ช็อก',
            done: simulatedAftershocks.length > 0,
            active: prediction?.mode === 'simulation' && simulatedAftershocks.length === 0,
            onClick: () => {
              if (prediction?.mode === 'simulation' && simulatedAftershocks.length === 0) {
                handleGenerateAftershocks();
              }
            },
          },
          {
            num: 3,
            title: 'สำรวจเวลา',
            hint: 'กดเล่นหรือเลือก 9 จุด',
            done: timelinePlaying,
            active: simulatedAftershocks.length > 0 && !timelinePlaying,
            onClick: () => {
              if (simulatedAftershocks.length > 0) handleToggleTimeline();
            },
          },
        ]
      : [
          {
            num: 1,
            title: `เลือกพื้นที่ (${locationLabel})`,
            hint: 'เปลี่ยนจังหวัดหรือ GPS',
            done: locationPicked,
            active: !locationPicked && !selectedQuake,
            onClick: () => {
              setMoreMenuOpen(false);
              setLocationPickerOpen(true);
            },
          },
          {
            num: 2,
            title: 'เลือกเหตุแผ่นดินไหว',
            hint: 'กรอง M4+/M5+ แล้วแตะแถว',
            done: Boolean(selectedQuake),
            active: !selectedQuake,
            onClick: () => {
              setMobileView('list');
              feedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            },
          },
          {
            num: 3,
            title: 'อ่านผลประเมิน',
            hint: 'MMI และโอกาสอาฟเตอร์ช็อก',
            done: Boolean(prediction && prediction.mode === 'live'),
            active: Boolean(selectedQuake && !prediction),
            onClick: () =>
              heroSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
          },
        ];

  const isNavActive = (key: 'live' | 'sim' | 'iot' | 'backtest') => {
    if (key === 'live') return activeTab === 'monitor' && mode === 'live';
    if (key === 'sim') return activeTab === 'monitor' && mode === 'simulation';
    return activeTab === key;
  };

  return (
    <div className="min-h-screen flex flex-col bg-base-200 text-base-content">
      {/* Single-Row Observatory Header (≥64px) matching all 4 mockups */}
      <header className="bg-base-100 border-b border-base-300 sticky top-0 z-30">
        <div className="max-w-[1536px] mx-auto px-4 md:px-5 xl:px-8 h-16 flex items-center justify-between gap-3 relative">
          {/* Brand */}
          <button
            type="button"
            onClick={() => toggleMode('live')}
            className="flex items-center gap-2.5 text-left hover:opacity-90 cursor-pointer shrink-0 min-h-[44px]"
          >
            <span className="w-9 h-9 rounded-lg bg-primary text-primary-content flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </span>
            <span className="font-bold text-lg text-base-content tracking-tight">
              เช็กแผ่นดินไหว
            </span>
          </button>

          {/* Center Underline Navigation Tabs (Desktop ≥ md) */}
          <nav
            aria-label="เมนูหลัก"
            className="hidden md:flex items-stretch h-full gap-1 lg:gap-2"
          >
            {[
              { key: 'live' as const, label: 'สถานการณ์จริง', onClick: () => toggleMode('live') },
              { key: 'sim' as const, label: 'จำลองเหตุ', onClick: () => toggleMode('simulation') },
              { key: 'iot' as const, label: 'IoT', onClick: () => setActiveTab('iot') },
              { key: 'backtest' as const, label: 'ความแม่นยำ', onClick: () => setActiveTab('backtest') },
            ].map((item) => {
              const active = isNavActive(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={item.onClick}
                  className={`px-3 lg:px-4 h-full flex items-center text-[15px] font-medium border-b-[3px] transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-primary text-primary font-semibold'
                      : 'border-transparent text-secondary-ink hover:text-base-content'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Cluster: Location + Theme + More */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 md:pl-3 md:border-l md:border-base-300">
            <button
              ref={locationBtnRef}
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setLocationPickerOpen((v) => !v);
              }}
              aria-expanded={locationPickerOpen}
              className="btn btn-sm btn-ghost hover:bg-base-200 min-h-[44px] gap-1.5 font-semibold px-2.5"
            >
              <MapPin className="w-4 h-4 text-primary shrink-0" />
              <span className="max-w-[100px] sm:max-w-[130px] truncate">{locationLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-secondary-ink transition-transform ${
                  locationPickerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <button
              type="button"
              aria-label={theme === 'observatory-light' ? 'เปลี่ยนเป็นโหมดมืด' : 'เปลี่ยนเป็นโหมดสว่าง'}
              title={theme === 'observatory-light' ? 'โหมดมืด' : 'โหมดสว่าง'}
              onClick={() =>
                setTheme((t) =>
                  t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                )
              }
              className="hidden sm:inline-flex btn btn-sm btn-ghost btn-square min-h-[44px] w-[44px]"
            >
              {theme === 'observatory-light' ? (
                <Moon className="w-[18px] h-[18px]" />
              ) : (
                <Sun className="w-[18px] h-[18px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setLocationPickerOpen(false);
                setMoreMenuOpen((v) => !v);
              }}
              aria-expanded={moreMenuOpen}
              aria-label="เมนูเพิ่มเติม"
              className="btn btn-sm btn-ghost btn-square min-h-[44px] w-[44px]"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

          {/* Location Picker (Dropdown on desktop, Bottom Sheet on mobile) */}
          {locationPickerOpen && (
            <>
              <div
                className="fixed inset-0 bg-black/30 z-40 sm:hidden"
                onClick={() => setLocationPickerOpen(false)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-label="เลือกพื้นที่ของฉัน"
                className="fixed inset-x-0 bottom-0 sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-[68px] z-50 sm:w-[440px] obs-float rounded-b-none sm:rounded-xl p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-base-content">ตำแหน่งของฉัน</h3>
                    <p className="text-xs text-secondary-ink">
                      ใช้คำนวณระยะทางและระดับแรงสั่นที่คาดว่าจะรู้สึก
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="ปิด"
                    onClick={() => {
                      setLocationPickerOpen(false);
                      locationBtnRef.current?.focus();
                    }}
                    className="btn btn-sm btn-ghost btn-circle"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-secondary-ink">พื้นที่ยอดนิยม</div>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_CITIES.map((city) => (
                      <button
                        key={city.name}
                        type="button"
                        onClick={() => selectCity(city)}
                        className={`btn btn-sm min-h-[40px] ${
                          locationLabel === city.name
                            ? 'btn-primary'
                            : 'btn-outline border-base-300'
                        }`}
                      >
                        {city.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-base-300">
                  <button
                    type="button"
                    onClick={handleUseBrowserGps}
                    className="btn btn-sm btn-outline border-primary/50 text-primary min-h-[42px]"
                  >
                    <LocateFixed className="w-4 h-4" />
                    ใช้ตำแหน่ง GPS
                  </button>
                  <button
                    type="button"
                    onClick={() => startMapPinPick('pick-user')}
                    className="btn btn-sm btn-outline border-base-300 min-h-[42px]"
                  >
                    <MapPin className="w-4 h-4 text-primary" />
                    ปักหมุดบนแผนที่
                  </button>
                </div>

                <details className="text-xs text-secondary-ink pb-safe sm:pb-0">
                  <summary className="cursor-pointer select-none hover:text-base-content font-medium">
                    กรอกพิกัดตัวเลขเอง (ละติจูด / ลองจิจูด)
                  </summary>
                  <div className="grid grid-cols-2 gap-2.5 mt-2 pt-2 border-t border-base-300/70">
                    <label className="space-y-1">
                      <span>ละติจูด (−90 ถึง 90)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="-90"
                        max="90"
                        value={userLat}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= -90 && v <= 90) {
                            setUserLat(v);
                            setLocationLabel('พิกัดที่กำหนดเอง');
                            setLocationPicked(true);
                          }
                        }}
                        className="input input-sm input-bordered font-data w-full min-h-[38px]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>ลองจิจูด (−180 ถึง 180)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="-180"
                        max="180"
                        value={userLon}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= -180 && v <= 180) {
                            setUserLon(v);
                            setLocationLabel('พิกัดที่กำหนดเอง');
                            setLocationPicked(true);
                          }
                        }}
                        className="input input-sm input-bordered font-data w-full min-h-[38px]"
                      />
                    </label>
                  </div>
                </details>
              </div>
            </>
          )}

          {/* Secondary Tools Popover */}
          {moreMenuOpen && (
            <div className="absolute right-4 xl:right-8 top-[68px] z-40 w-64 obs-float p-2 space-y-1 text-sm">
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="btn btn-sm btn-ghost w-full justify-start min-h-[42px]"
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
                className="btn btn-sm btn-ghost w-full justify-start min-h-[42px]"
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
              <div className="border-t border-base-300 my-1 md:hidden" />
              <button
                type="button"
                onClick={() => {
                  setActiveTab('iot');
                  setMoreMenuOpen(false);
                }}
                className="btn btn-sm btn-ghost w-full justify-start min-h-[42px] md:hidden"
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
                className="btn btn-sm btn-ghost w-full justify-start min-h-[42px] md:hidden"
              >
                <BarChart3 className="w-4 h-4" />
                ความแม่นยำระบบ
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content (max-w 1536px matching Master Prompt) */}
      <main className="max-w-[1536px] w-full mx-auto px-4 md:px-5 xl:px-8 pt-3.5 pb-24 md:pb-8 space-y-4 flex-1">
        {/* Persistent Data Status / Refresh Row (Live Monitor) */}
        {activeTab === 'monitor' && mode === 'live' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-secondary-ink">
              <span className="relative flex h-2 w-2">
                {apiOnline === true && !quakesData?.stale && (
                  <span className="seismic-pulse-ring absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    apiOnline === true && !quakesData?.stale
                      ? 'bg-success'
                      : apiOnline === false || quakesData?.stale
                        ? 'bg-warning'
                        : 'bg-base-content/30'
                  }`}
                />
              </span>
              {quakesData?.stale || apiOnline === false ? (
                <span className="tone-watch-text font-medium">
                  กำลังแสดงข้อมูลเดิมจาก {formatThaiDateTime(lastUpdatedMs)}
                </span>
              ) : apiOnline === true ? (
                <span>
                  เชื่อมต่อสด (USGS / EMSC / TMD) · {quakesData?.events.length ?? 0} เหตุใน 7 วัน
                </span>
              ) : (
                <span>กำลังเชื่อมต่อข้อมูล...</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                void loadQuakes(false);
                refresh();
              }}
              disabled={loadingFeed}
              className="inline-flex items-center gap-1.5 text-secondary-ink hover:text-primary font-medium cursor-pointer tabular-nums"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFeed ? 'animate-spin' : ''}`} />
              <span>อัปเดต {formatThaiTimestamp(lastUpdatedMs)}</span>
            </button>
          </div>
        )}

        {/* Friendly Error Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="obs-panel border-l-4 tone-critical-border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 tone-critical-text shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-base-content">{errorBanner}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void loadQuakes(false);
                  refresh();
                }}
                className="btn btn-xs btn-outline border-base-300 min-h-[34px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                ลองใหม่
              </button>
              {mode === 'live' && (
                <button
                  type="button"
                  onClick={() => toggleMode('simulation')}
                  className="btn btn-xs btn-accent min-h-[34px]"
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

        {/* ======================== LIVE MONITOR MODE ======================== */}
        {activeTab === 'monitor' && mode === 'live' && (
          <>
            <div ref={heroSectionRef}>
              <HumanStatusHero
                prediction={prediction}
                mode="live"
                locationLabel={locationLabel}
                busy={busyPred}
                onChangeLocationClick={() => setLocationPickerOpen(true)}
                mobileView={mobileView}
                onMobileViewChange={setMobileView}
              />
            </div>

            <StepGuideBar
              mode="live"
              steps={guideSteps}
              collapsed={guideCollapsed}
              onToggleCollapsed={toggleGuideCollapsed}
            />

            {/* 8 / 4 Workspace matching Observatory Mockup (switches on mobile) */}
            <div
              ref={mapSectionRef}
              className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
            >
              <div
                className={`lg:col-span-8 ${
                  mobileView === 'list' ? 'hidden lg:block' : 'block'
                }`}
              >
                <SeismicMap
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={selectedQuake?.id ?? null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  clickMode={mapClickMode}
                  onChangeClickMode={setMapClickMode}
                  onSelectQuake={(q) => {
                    setSelectedQuake(q);
                  }}
                  onChangeUserLocation={(lat, lon, label) => {
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(label ?? 'จุดที่ปักบนแผนที่');
                    setLocationPicked(true);
                  }}
                />
              </div>

              <div
                ref={feedSectionRef}
                className={`lg:col-span-4 ${
                  mobileView === 'map' ? 'hidden lg:block' : 'block'
                }`}
              >
                <QuakeFeed
                  data={quakesData}
                  loading={loadingFeed}
                  selectedId={selectedQuake?.id ?? null}
                  userLat={userLat}
                  userLon={userLon}
                  newEventsCount={newEventsCount}
                  onAckNewEvents={handleAckNewEvents}
                  onSelect={(q) => setSelectedQuake(q)}
                  onRetry={() => void loadQuakes(false)}
                />
              </div>
            </div>

            {/* Horizontal 4-Window Row matching Mockup */}
            {prediction && (
              <section className="obs-panel overflow-hidden">
                <div className="p-4 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-6">
                  <div className="shrink-0">
                    <h3 className="font-bold text-base sm:text-lg text-base-content leading-tight">
                      โอกาสเกิดอาฟเตอร์ช็อก M4+
                    </h3>
                    <p className="text-xs text-secondary-ink">
                      บริเวณจุดเกิดเหตุ (ไม่บวกเปอร์เซ็นต์ข้ามช่วง)
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1 lg:border-l lg:border-base-300 lg:pl-6">
                    {prediction.windows.map((w) => {
                      const pctVal = Math.round(w.probabilities.m4 * 100);
                      return (
                        <div key={w.windowLabel} className="space-y-1.5">
                          <div className="text-xs text-secondary-ink font-medium">
                            {WINDOW_SHORT_THAI[w.windowLabel] ?? w.windowLabel}
                          </div>
                          <div className="font-data text-2xl font-bold text-primary leading-none tabular-nums">
                            {pctVal}%
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-base-200 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${Math.min(100, Math.max(3, pctVal))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Collapsible Academic Details */}
                <details className="group border-t border-base-300 bg-base-200/35">
                  <summary className="cursor-pointer select-none px-4 sm:px-6 py-3 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 list-none text-base-content">
                    <span>ดูรายละเอียดเชิงลึก กราฟการลดทอน และข้อมูลทางธรณีวิทยา</span>
                    <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180 shrink-0" />
                  </summary>
                  <div className="p-4 sm:px-6 pt-3 border-t border-base-300 grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    <AftershockPanel prediction={prediction} />
                    <WaveImpactPanel prediction={prediction} />
                  </div>
                </details>
              </section>
            )}
          </>
        )}

        {/* ======================== SIMULATION MODE ======================== */}
        {activeTab === 'monitor' && mode === 'simulation' && (
          <>
            <SimulationBanner onExitSimulation={() => toggleMode('live')} />

            <div ref={simSectionRef}>
              <SimulationScenarioStrip
                values={simValues}
                onSelectPreset={(presetVals) => {
                  handleClearAftershocks();
                  setSimValues(presetVals);
                  void executeSimulation(presetVals);
                }}
                onStartPickEpicenter={() => startMapPinPick('pick-epicenter')}
              />
            </div>

            {/* 8 / 4 Split matching Simulation Mockup: Map + Playback (left) | Params (right) */}
            <div ref={mapSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-8">
                <SeismicMap
                  quakes={[]}
                  selectedQuakeId={null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  clickMode={mapClickMode}
                  onChangeClickMode={setMapClickMode}
                  simulatedAftershocks={visibleSimulatedAftershocks}
                  activeSimAftershockId={activeSimAftershockId}
                  onSelectQuake={() => {}}
                  onChangeUserLocation={(lat, lon, label) => {
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(label ?? 'จุดที่ปักบนแผนที่');
                    setLocationPicked(true);
                  }}
                  onPickSimEpicenter={handlePickSimEpicenter}
                />
              </div>

              <div className="lg:col-span-4">
                <SimulationParamsPanel
                  values={simValues}
                  validationErrors={simValidation.errors}
                  busy={busyPred}
                  onChange={setSimValues}
                  onRun={executeSimulation}
                />
              </div>
            </div>

            {/* Full-Width 9-Point Connected Horizontal Timeline Bar */}
            <SimulationTimelineBar
              values={simValues}
              busy={busyPred}
              validationErrors={simValidation.errors}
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

            {/* Impact Verdict at user's location */}
            <div ref={heroSectionRef}>
              <HumanStatusHero
                prediction={prediction}
                mode="simulation"
                locationLabel={locationLabel}
                busy={busyPred}
                onChangeLocationClick={() => setLocationPickerOpen(true)}
              />
            </div>
          </>
        )}

        {/* ======================== IoT ESP32 PAGE ======================== */}
        {activeTab === 'iot' && (
          <VirtualIoTPanel
            iotStatus={iotStatus}
            prediction={prediction}
            mode={mode}
            userLat={userLat}
            userLon={userLon}
            onRefreshIoT={mode === 'simulation' ? () => void executeSimulation() : refresh}
            onExitSimulation={() => toggleMode('live')}
          />
        )}

        {/* ======================== BACK-TEST PAGE ======================== */}
        {activeTab === 'backtest' && <BacktestView metrics={backtest} />}
      </main>

      <footer className="border-t border-base-300 bg-base-100 py-4 px-4 pb-24 md:pb-5 text-center text-xs text-secondary-ink space-y-1">
        <p>ข้อมูลเปิดจาก USGS, EMSC, กรมอุตุนิยมวิทยา (TMD) และแนวรอยเลื่อน GEM / DMR</p>
        <p>ใช้ติดตามและประเมินความเสี่ยงหลังเกิดเหตุเท่านั้น ไม่ใช่ระบบทำนายแผ่นดินไหวล่วงหน้า</p>
      </footer>

      {/* Desktop Floating "I Felt This" Action Pill */}
      <button
        type="button"
        onClick={() => setFeltReportOpen(true)}
        className="hidden md:inline-flex items-center gap-2 fixed bottom-6 right-6 z-30 rounded-full bg-primary hover:bg-[#d62839] text-white px-5 py-3 text-sm font-semibold shadow-[0_12px_28px_-8px_rgba(230,57,70,0.55)] transition-transform active:scale-95 cursor-pointer"
      >
        <Plus className="w-5 h-5" />
        <span>I Felt This</span>
      </button>

      {/* Felt Report Modal (Cross-Device) */}
      <FeltReportModal
        open={feltReportOpen}
        locationLabel={locationLabel}
        userLat={userLat}
        userLon={userLon}
        onClose={() => setFeltReportOpen(false)}
      />

      {/* Mobile Bottom Navigation Bar with Central Coral Red (+) FAB */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-base-100/95 backdrop-blur border-t border-base-300 px-2 pt-1.5 pb-safe shadow-[0_-8px_24px_-12px_rgba(29,29,31,0.12)]"
      >
        <div className="grid grid-cols-5 items-center gap-1">
          {[
            { key: 'live' as const, label: 'จริง', Icon: Radio, onClick: () => toggleMode('live') },
            { key: 'sim' as const, label: 'จำลอง', Icon: FlaskConical, onClick: () => toggleMode('simulation') },
          ].map(({ key, label, Icon, onClick }) => {
            const active = isNavActive(key);
            return (
              <button
                key={key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={onClick}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-2xl text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-primary font-bold bg-primary/[0.08]' : 'text-secondary-ink'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span>{label}</span>
              </button>
            );
          })}

          <div className="flex justify-center -mt-6">
            <button
              type="button"
              onClick={() => setFeltReportOpen(true)}
              aria-label="รายงานความรู้สึก I Felt This"
              className="w-14 h-14 rounded-full bg-primary hover:bg-[#d62839] text-white flex items-center justify-center shadow-[0_10px_24px_-6px_rgba(230,57,70,0.6)] ring-4 ring-base-100 transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-7 h-7" />
            </button>
          </div>

          {[
            { key: 'iot' as const, label: 'IoT', Icon: Cpu, onClick: () => setActiveTab('iot') },
            { key: 'backtest' as const, label: 'ความแม่นยำ', Icon: BarChart3, onClick: () => setActiveTab('backtest') },
          ].map(({ key, label, Icon, onClick }) => {
            const active = isNavActive(key);
            return (
              <button
                key={key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={onClick}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-2xl text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-primary font-bold bg-primary/[0.08]' : 'text-secondary-ink'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
