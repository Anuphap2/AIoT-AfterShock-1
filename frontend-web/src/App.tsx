import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Cpu,
  FlaskConical,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AftershockPanel } from './components/AftershockPanel';
import { BacktestView } from './components/BacktestView';
import { FeltReportModal } from './components/FeltReportModal';
import { HumanStatusHero } from './components/HumanStatusHero';
import { IosLiveHud } from './components/IosLiveHud';
import { LiquidThemeSwitcher, type AppThemeMode } from './components/LiquidThemeSwitcher';
import { LocationPermissionModal } from './components/LocationPermissionModal';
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
import { CountryFlag } from './lib/flags';
import { SIMULATION_PRESETS, validateSimulationInputs } from './lib/validation';
import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
  StoredQuake,
} from './types';

type ActiveTab = 'monitor' | 'forecast' | 'iot' | 'backtest';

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
  const [theme, setTheme] = useState<AppThemeMode>('observatory-light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [mode, setMode] = useState<'live' | 'simulation'>('live');
  const [mobileView, setMobileView] = useState<'list' | 'map'>('map');

  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);
  const [locationLabel, setLocationLabel] = useState('กรุงเทพฯ');
  const [locationPicked, setLocationPicked] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [locationPromptOpen, setLocationPromptOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-location-prompt-seen') !== '1';
    } catch {
      return true;
    }
  });
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsPromptError, setGpsPromptError] = useState<string | null>(null);
  const [manualLatInput, setManualLatInput] = useState('13.7563');
  const [manualLonInput, setManualLonInput] = useState('100.5018');
  const [manualCoordError, setManualCoordError] = useState<string | null>(null);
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
  const [simInspectorTab, setSimInspectorTab] = useState<'params' | 'timeline' | 'verdict'>('params');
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

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('asean-sidebar-collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 320);
      return next;
    });
  };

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

  const dismissLocationPrompt = () => {
    setLocationPromptOpen(false);
    setGpsPromptError(null);
    try {
      window.localStorage.setItem('asean-location-prompt-seen', '1');
    } catch {
      // ignore
    }
  };

  const handleUseBrowserGps = () => {
    setGpsPromptError(null);
    if (!navigator.geolocation) {
      const msg = 'อุปกรณ์นี้ไม่รองรับ GPS กรุณาเลือกจังหวัดหรือปักหมุดบนแผนที่แทน';
      setGpsPromptError(msg);
      setErrorBanner(msg);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        setUserLat(lat);
        setUserLon(lon);
        setManualLatInput(String(lat));
        setManualLonInput(String(lon));
        setLocationLabel('ตำแหน่งปัจจุบัน (GPS)');
        setLocationPicked(true);
        setLocatingGps(false);
        setLocationPickerOpen(false);
        dismissLocationPrompt();
      },
      () => {
        const msg = 'ยังไม่ได้รับสิทธิ์เข้าถึงตำแหน่ง GPS กรุณากดอนุญาตในเบราว์เซอร์ หรือเลือกจังหวัด/ปักหมุดแทน';
        setLocatingGps(false);
        setGpsPromptError(msg);
        setErrorBanner(msg);
      },
      { enableHighAccuracy: true, timeout: 10000 }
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


  const isNavActive = (key: 'live' | 'forecast' | 'sim' | 'iot' | 'backtest') => {
    if (key === 'live') return activeTab === 'monitor' && mode === 'live';
    if (key === 'sim') return activeTab === 'monitor' && mode === 'simulation';
    return activeTab === key;
  };

  const navItems = [
    {
      key: 'live' as const,
      label: 'แผนที่สด',
      sub: `${quakesData?.events.length ?? 0} เหตุ`,
      Icon: MapIcon,
      onClick: () => {
        setActiveTab('monitor');
        if (mode !== 'live') toggleMode('live');
      },
    },
    {
      key: 'forecast' as const,
      label: 'พยากรณ์อาฟเตอร์ช็อก',
      sub: '4 ช่วงเวลา · MMI',
      Icon: TrendingUp,
      onClick: () => {
        setMode('live');
        setActiveTab('forecast');
      },
    },
    {
      key: 'sim' as const,
      label: 'จำลองเหตุการณ์',
      sub: 'ตั้งค่า & คลื่น P/S',
      Icon: FlaskConical,
      onClick: () => toggleMode('simulation'),
    },
    {
      key: 'iot' as const,
      label: 'อุปกรณ์ IoT',
      sub: 'ESP32 Node',
      Icon: Cpu,
      onClick: () => setActiveTab('iot'),
    },
    {
      key: 'backtest' as const,
      label: 'ความแม่นยำ',
      sub: 'Out-of-Time',
      Icon: BarChart3,
      onClick: () => setActiveTab('backtest'),
    },
  ];

  return (
    <div className="relative h-dvh w-screen overflow-hidden flex flex-col lg:flex-row bg-base-200 text-base-content select-none">
      {/* Global SVG Liquid Glass Distortion Filter (#lg-dist) + Subtle Dotted Grid */}
      <svg
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full z-0"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter id="lg-filter" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.008 0.008"
              numOctaves="2"
              seed="92"
              result="noise"
            />
            <feGaussianBlur in="noise" stdDeviation="2" result="blurred" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="blurred"
              scale="38"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
          <pattern id="dottedGrid" width="30" height="30" patternUnits="userSpaceOnUse">
            <circle
              cx="2"
              cy="2"
              r="1"
              fill={theme === 'observatory-dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.13)'}
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#dottedGrid)" />
      </svg>
      {/* ======================== DESKTOP COLLAPSIBLE iOS SIDEBAR (lg+) ======================== */}
      <aside
        className={`hidden lg:flex shrink-0 flex-col justify-between liquid-glass rounded-none border-r border-base-300/60 p-3 z-30 transition-[width] duration-300 ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-[236px]'
        }`}
        style={{ transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)' }}
      >
        <div className="space-y-4">
          {/* App Brand Squircle + Collapse Toggle */}
          <div className={`flex items-center gap-2 ${sidebarCollapsed ? 'flex-col' : 'justify-between'}`}>
            <button
              type="button"
              onClick={() => {
                setActiveTab('monitor');
                if (mode !== 'live') toggleMode('live');
              }}
              title="เช็กแผ่นดินไหว"
              className="flex items-center gap-3 px-1 py-1 text-left cursor-pointer min-w-0"
            >
              <span className="w-10 h-10 rounded-[12px] bg-gradient-to-br from-[#FF453A] to-[#D70015] text-white flex items-center justify-center shadow-[0_6px_16px_-4px_rgba(255,59,48,0.5)] shrink-0">
                <Activity className="w-5 h-5" />
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="font-bold text-[15px] tracking-[-0.02em] leading-tight truncate">
                    เช็กแผ่นดินไหว
                  </div>
                  <div className="text-[11px] text-secondary-ink flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                        apiOnline === true && !quakesData?.stale ? 'bg-success' : 'bg-warning'
                      }`}
                    />
                    <span className="truncate">
                      {apiOnline === true && !quakesData?.stale
                        ? `สด · ${formatThaiTimestamp(lastUpdatedMs)}`
                        : quakesData?.stale || apiOnline === false
                          ? `ข้อมูลเดิม · ${formatThaiTimestamp(lastUpdatedMs)}`
                          : 'กำลังดึงข้อมูล...'}
                    </span>
                  </div>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'ขยายแถบเมนู' : 'พับแถบเมนู'}
              aria-label={sidebarCollapsed ? 'ขยายแถบเมนู' : 'พับแถบเมนู'}
              className="ios-press w-8 h-8 rounded-xl bg-base-content/[0.06] hover:bg-base-content/[0.12] flex items-center justify-center text-secondary-ink hover:text-base-content cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Primary Navigation Sub-pages */}
          <nav aria-label="เมนูหลัก" className="space-y-1">
            {navItems.map(({ key, label, sub, Icon, onClick }) => {
              const active = isNavActive(key);
              return (
                <button
                  key={key}
                  type="button"
                  title={sidebarCollapsed ? `${label} (${sub})` : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={onClick}
                  className={`ios-press w-full flex items-center rounded-[14px] text-left cursor-pointer ${
                    sidebarCollapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2.5'
                  } ${
                    active
                      ? 'bg-primary text-white shadow-[0_6px_18px_-6px_rgba(255,59,48,0.5)]'
                      : 'text-base-content hover:bg-base-content/[0.06]'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-white' : 'text-primary'}`} />
                  {!sidebarCollapsed && (
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold leading-tight truncate">{label}</div>
                      <div
                        className={`text-[10.5px] leading-tight mt-0.5 truncate ${
                          active ? 'text-white/80' : 'text-secondary-ink'
                        }`}
                      >
                        {sub}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer Controls */}
        <div className="space-y-2.5 pt-3 border-t border-base-300/70">
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <button
                ref={locationBtnRef}
                type="button"
                onClick={() => setLocationPickerOpen((v) => !v)}
                title={`พื้นที่: ${locationLabel}`}
                aria-label="เลือกพื้นที่"
                className="ios-press w-10 h-10 rounded-xl bg-base-100 border border-base-300/70 flex items-center justify-center cursor-pointer"
              >
                <CountryFlag code="TH" className="w-5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  )
                }
                title={theme === 'observatory-light' ? 'สลับเป็นโหมดกลางคืน' : 'สลับเป็นโหมดกลางวัน'}
                aria-label="สลับธีมกลางวันกลางคืน"
                className="ios-press w-10 h-10 rounded-xl bg-base-100 border border-base-300/70 flex items-center justify-center text-base-content cursor-pointer"
              >
                {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setFeltReportOpen(true)}
                title="รายงานความรู้สึก I Felt This"
                aria-label="รายงานความรู้สึก I Felt This"
                className="ios-press w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center shadow-[0_6px_16px_-4px_rgba(255,59,48,0.55)] cursor-pointer"
              >
                <Plus className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                title="ซิงค์ข้อมูลล่าสุด"
                aria-label="ซิงค์ข้อมูลล่าสุด"
                className="ios-press w-10 h-10 rounded-xl bg-base-100 border border-base-300/70 flex items-center justify-center text-secondary-ink hover:text-base-content cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : (
            <>
              {/* Location Selector with Thai Flag */}
              <button
                ref={locationBtnRef}
                type="button"
                onClick={() => setLocationPickerOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] bg-base-100 border border-base-300/70 hover:bg-base-200/70 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CountryFlag code="TH" className="w-5 h-3.5" />
                  <span className="text-xs font-semibold truncate">{locationLabel}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-secondary-ink shrink-0" />
              </button>

              {/* Liquid Glass 2-Way Theme Switcher (Light / Dark) */}
              <LiquidThemeSwitcher theme={theme} onChange={setTheme} />

              {/* Action Row: Liquid Glass Pill Button + Manual Sync */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFeltReportOpen(true)}
                  className="liquid-glass ios-press flex-1 rounded-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-base-content cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-primary" />
                  <span>I Felt This</span>
                </button>
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncing}
                  title="ซิงค์ข้อมูลล่าสุด"
                  aria-label="ซิงค์ข้อมูลล่าสุด"
                  className="w-9 h-9 rounded-full bg-base-100 border border-base-300/70 flex items-center justify-center text-secondary-ink hover:text-base-content cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* ======================== MOBILE TOP GLASS BAR (< lg) ======================== */}
      <header className="lg:hidden shrink-0 px-3 pt-2.5 pb-1.5 z-30 bg-base-200/80 backdrop-blur-md">
        <div className="liquid-glass rounded-full px-3 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setLocationPickerOpen(true)}
            className="flex items-center gap-2 min-w-0 cursor-pointer"
          >
            <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#FF453A] to-[#D70015] text-white flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5" />
            </span>
            <CountryFlag code="TH" className="w-5 h-3.5" />
            <span className="text-xs font-bold truncate">{locationLabel}</span>
            <ChevronDown className="w-3 h-3 text-secondary-ink shrink-0" />
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setTheme((t) =>
                  t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                )
              }
              aria-label="สลับธีมกลางวันหรือกลางคืน"
              className="w-8 h-8 rounded-full bg-base-200/80 flex items-center justify-center text-base-content cursor-pointer"
            >
              {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              aria-label="อัปเดตข้อมูลล่าสุด"
              className="w-8 h-8 rounded-full bg-base-200/80 flex items-center justify-center text-base-content cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* ======================== MAIN ZERO-SCROLL WORKSPACE ======================== */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative">
        {errorBanner && (
          <div
            role="alert"
            className="mx-3 mt-2 liquid-glass px-3.5 py-2 flex items-center justify-between gap-2 text-xs z-20 shrink-0"
          >
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 tone-critical-text shrink-0" />
              <span className="truncate">{errorBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="btn btn-xs btn-ghost btn-circle shrink-0"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. LIVE MAP VIEW — ZERO VERTICAL SCROLL (100% single viewport) */}
        {activeTab === 'monitor' && mode === 'live' && (
          <div className="ios-view-enter flex-1 min-h-0 p-2.5 lg:p-3.5 pb-20 lg:pb-3.5 grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 overflow-hidden">
            {/* Map Column (60% Desktop / Full Mobile when mobileView==='map') */}
            <div
              ref={mapSectionRef}
              className={`min-w-0 min-h-0 h-full relative ${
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
                onSelectQuake={(q) => setSelectedQuake(q)}
                onChangeUserLocation={(lat, lon, label) => {
                  setUserLat(lat);
                  setUserLon(lon);
                  setLocationLabel(label ?? 'จุดที่ปักบนแผนที่');
                  setLocationPicked(true);
                }}
              />
              {/* Floating iOS Frosted-Glass Live Status & Selected-Quake HUD */}
              <IosLiveHud
                prediction={prediction}
                selectedQuake={selectedQuake}
                locationLabel={locationLabel}
                onChangeLocation={() => setLocationPickerOpen(true)}
                onOpenForecast={() => setActiveTab('forecast')}
              />
            </div>

            {/* Feed Column (40% Desktop / Full Mobile when mobileView==='list') */}
            <div
              ref={feedSectionRef}
              className={`min-w-0 min-h-0 h-full ${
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
                onSelect={(q) => {
                  setSelectedQuake(q);
                  setMobileView('map');
                }}
                onRetry={() => void loadQuakes(false)}
              />
            </div>
          </div>
        )}

        {/* 2. FORECAST SUB-PAGE (Dedicated clean page for Hero + 4 Windows + Charts) */}
        {activeTab === 'forecast' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-24 lg:pb-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-xl lg:text-2xl font-bold tracking-[-0.02em]">
                  พยากรณ์อาฟเตอร์ช็อกและแรงสั่นสะเทือน
                </h1>
                <p className="text-xs text-secondary-ink">
                  แยกข้อมูลเชิงลึกมาไว้ในหน้านี้ เพื่อให้หน้าแผนที่หลักโล่งและอ่านง่าย
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('monitor')}
                className="btn btn-sm rounded-full bg-base-100 border border-base-300/70 gap-1"
              >
                <MapIcon className="w-3.5 h-3.5 text-primary" />
                กลับแผนที่
              </button>
            </div>

            <div ref={heroSectionRef}>
              <HumanStatusHero
                prediction={prediction}
                mode="live"
                locationLabel={locationLabel}
                busy={busyPred}
                onChangeLocationClick={() => setLocationPickerOpen(true)}
              />
            </div>

            {prediction && (
              <>
                <section className="obs-panel p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-base">
                        โอกาสเกิดอาฟเตอร์ช็อกอย่างน้อย 1 ครั้ง ขนาด M ≥ 4
                      </h2>
                      <p className="text-xs text-secondary-ink">
                        บริเวณจุดเกิดเหตุ ({prediction.event.place}) · แต่ละช่วงเวลานับแยกกัน ไม่นำมาบวกกัน
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {prediction.windows.map((w) => {
                      const pctVal = Math.round(w.probabilities.m4 * 100);
                      return (
                        <div key={w.windowLabel} className="rounded-2xl bg-base-200/70 p-3.5 space-y-1.5">
                          <div className="text-xs text-secondary-ink font-medium">
                            {WINDOW_SHORT_THAI[w.windowLabel] ?? w.windowLabel}
                          </div>
                          <div className="font-data text-2xl font-bold text-primary leading-none tabular-nums">
                            {pctVal}%
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-base-300 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${Math.min(100, Math.max(4, pctVal))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                  <AftershockPanel prediction={prediction} />
                  <WaveImpactPanel prediction={prediction} />
                </div>
              </>
            )}
          </div>
        )}

        {/* 3. SIMULATION SUB-PAGE — ZERO-SCROLL COCKPIT WITH PROMINENT TABS */}
        {activeTab === 'monitor' && mode === 'simulation' && (
          <div className="ios-view-enter flex-1 min-h-0 flex flex-col gap-2.5 p-2.5 lg:p-3.5 pb-20 lg:pb-3.5 overflow-hidden">
            {/* Compact Top Row: Simulation Badge + Preset Chips */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <SimulationBanner onExitSimulation={() => toggleMode('live')} />
                <div ref={simSectionRef} className="flex flex-wrap items-center gap-1.5">
                  {SIMULATION_PRESETS.map((p) => {
                    const isActive =
                      Math.abs(p.values.lat - simValues.lat) < 0.005 &&
                      Math.abs(p.values.lon - simValues.lon) < 0.005 &&
                      Math.abs(p.values.mag - simValues.mag) < 0.05;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setSimValues(p.values)}
                        className={`ios-press px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                          isActive
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-base-100 text-base-content border-base-300/70 hover:bg-base-200/70'
                        }`}
                      >
                        {p.label.split(' ')[0]} M{p.values.mag.toFixed(1)}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      setMapClickMode((m) => (m === 'pick-epicenter' ? 'browse' : 'pick-epicenter'))
                    }
                    className={`ios-press px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      mapClickMode === 'pick-epicenter'
                        ? 'bg-error text-white border-error'
                        : 'bg-base-100 text-primary border-primary/35 hover:bg-primary/10'
                    }`}
                  >
                    + ปักจุดเอง
                  </button>
                </div>
              </div>

              {/* Quick Live Impact Summary Pill */}
              {prediction && (
                <button
                  type="button"
                  onClick={() => setSimInspectorTab('verdict')}
                  className="ios-press inline-flex items-center gap-2 rounded-full bg-base-100 border border-base-300/70 px-3 py-1 text-xs font-semibold cursor-pointer"
                >
                  <span className="text-secondary-ink">{locationLabel}:</span>
                  <span className="font-data text-base-content">{prediction.siteImpact.mmiRoman}</span>
                  <span className="text-primary font-data">
                    AS {Math.round((prediction.mlComparison.watch?.probability ?? prediction.mlComparison.bayesianProb24hM4) * 100)}%
                  </span>
                </button>
              )}
            </div>

            {/* Main 60/40 Zero-Scroll Simulation Workspace */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 overflow-hidden">
              {/* Left (60%): Full-height Simulation Map + Wave Playback */}
              <div className="min-w-0 min-h-0 h-full">
                <SeismicMap
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={selectedQuake?.id ?? null}
                  prediction={prediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  clickMode={mapClickMode}
                  onChangeClickMode={setMapClickMode}
                  simulatedAftershocks={simulatedAftershocks}
                  activeSimAftershockId={activeSimAftershockId}
                  onSelectQuake={(q) => setSelectedQuake(q)}
                  onChangeUserLocation={(lat, lon, label) => {
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(label ?? 'จุดที่ปักบนแผนที่');
                    setLocationPicked(true);
                  }}
                  onPickSimEpicenter={handlePickSimEpicenter}
                />
              </div>

              {/* Right (40%): Prominent iOS Segmented Inspector (No Scrolling Needed!) */}
              <div className="min-w-0 min-h-0 h-full flex flex-col gap-2.5 overflow-hidden">
                {/* Prominent 3-Tab iOS Segmented Control */}
                <div className="ios-segmented w-full shrink-0" role="tablist" aria-label="เครื่องมือจำลอง">
                  <button
                    type="button"
                    role="tab"
                    data-active={simInspectorTab === 'params'}
                    onClick={() => setSimInspectorTab('params')}
                    className="ios-segmented-item flex-1 text-center"
                  >
                    1. ปรับค่าจำลอง
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-active={simInspectorTab === 'timeline'}
                    onClick={() => setSimInspectorTab('timeline')}
                    className="ios-segmented-item flex-1 text-center"
                  >
                    2. ไทม์ไลน์ 9 จุด
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-active={simInspectorTab === 'verdict'}
                    onClick={() => setSimInspectorTab('verdict')}
                    className="ios-segmented-item flex-1 text-center"
                  >
                    3. ผลประเมินพื้นที่
                  </button>
                </div>

                {/* Active Inspector Content */}
                <div key={simInspectorTab} className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll">
                  {simInspectorTab === 'params' && (
                    <SimulationParamsPanel
                      values={simValues}
                      validationErrors={simValidation.errors}
                      busy={busyPred}
                      onChange={setSimValues}
                      onRun={executeSimulation}
                    />
                  )}
                  {simInspectorTab === 'timeline' && (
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
                  )}
                  {simInspectorTab === 'verdict' && (
                    <HumanStatusHero
                      prediction={prediction}
                      mode="simulation"
                      locationLabel={locationLabel}
                      busy={busyPred}
                      onChangeLocationClick={() => setLocationPickerOpen(true)}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4. IoT SUB-PAGE */}
        {activeTab === 'iot' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-24 lg:pb-6">
            <VirtualIoTPanel
              iotStatus={iotStatus}
              prediction={prediction}
              mode={mode}
              userLat={userLat}
              userLon={userLon}
              onRefreshIoT={mode === 'simulation' ? () => void executeSimulation() : refresh}
              onExitSimulation={() => toggleMode('live')}
            />
          </div>
        )}

        {/* 5. BACK-TEST SUB-PAGE */}
        {activeTab === 'backtest' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-24 lg:pb-6">
            <BacktestView metrics={backtest} />
          </div>
        )}
      </main>

      {/* ======================== MOBILE FLOATING LIQUID GLASS TAB BAR (< lg) ======================== */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="lg:hidden fixed bottom-2.5 inset-x-3 z-30 liquid-glass px-2 py-1.5"
      >
        <div className="grid grid-cols-5 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('monitor');
              setMode('live');
              setMobileView('map');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10.5px] font-semibold cursor-pointer ${
              activeTab === 'monitor' && mode === 'live' && mobileView === 'map'
                ? 'text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <MapIcon className="w-[18px] h-[18px]" />
            <span>แผนที่</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('monitor');
              setMode('live');
              setMobileView('list');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10.5px] font-semibold cursor-pointer ${
              activeTab === 'monitor' && mode === 'live' && mobileView === 'list'
                ? 'text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <List className="w-[18px] h-[18px]" />
            <span>รายการ</span>
          </button>

          <div className="flex justify-center -mt-5">
            <button
              type="button"
              onClick={() => setFeltReportOpen(true)}
              aria-label="รายงานความรู้สึก I Felt This"
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#FF453A] to-[#D70015] text-white flex items-center justify-center shadow-[0_8px_20px_-4px_rgba(255,59,48,0.6)] ring-4 ring-base-100 active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-6 h-6" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setMode('live');
              setActiveTab('forecast');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10.5px] font-semibold cursor-pointer ${
              activeTab === 'forecast' ? 'text-primary' : 'text-secondary-ink'
            }`}
          >
            <TrendingUp className="w-[18px] h-[18px]" />
            <span>พยากรณ์</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10.5px] font-semibold cursor-pointer ${
              moreMenuOpen || activeTab === 'iot' || activeTab === 'backtest' || mode === 'simulation'
                ? 'text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <Menu className="w-[18px] h-[18px]" />
            <span>เพิ่มเติม</span>
          </button>
        </div>
      </nav>

      {/* ======================== MOBILE "MORE" iOS SHEET ======================== */}
      {moreMenuOpen && (
        <div
          className="ios-backdrop-enter lg:hidden fixed inset-0 z-40 bg-black/35 backdrop-blur-[4px] flex items-end p-3"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMoreMenuOpen(false);
          }}
        >
          <div className="ios-sheet-enter obs-float w-full p-4 space-y-2">
            <div className="flex items-center justify-between px-1 pb-1">
              <span className="font-bold text-base">หน้าย่อยทั้งหมด</span>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                className="btn btn-xs btn-circle btn-ghost"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              { label: 'จำลองเหตุการณ์ (Simulation)', Icon: FlaskConical, onClick: () => toggleMode('simulation') },
              { label: 'อุปกรณ์แจ้งเตือน IoT (ESP32)', Icon: Cpu, onClick: () => setActiveTab('iot') },
              { label: 'ความแม่นยำระบบ (Back-test)', Icon: BarChart3, onClick: () => setActiveTab('backtest') },
            ].map(({ label, Icon, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  onClick();
                  setMoreMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-base-200/70 hover:bg-base-200 text-sm font-semibold cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 text-primary" />
                  {label}
                </span>
                <ChevronRight className="w-4 h-4 text-secondary-ink" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ======================== LOCATION PICKER iOS SHEET ======================== */}
      {locationPickerOpen && (
        <div
          className="ios-backdrop-enter fixed inset-0 z-50 bg-black/35 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLocationPickerOpen(false);
          }}
        >
          <div className="ios-sheet-enter obs-float w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-base flex items-center gap-2">
                <CountryFlag code="TH" className="w-6 h-4" />
                เลือกพื้นที่ของคุณ
              </span>
              <button
                type="button"
                onClick={() => setLocationPickerOpen(false)}
                className="btn btn-xs btn-circle btn-ghost"
                aria-label="ปิดหน้าต่างเลือกพื้นที่"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {QUICK_CITIES.map((c) => {
                const active = locationLabel === c.name;
                return (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => {
                      setUserLat(c.lat);
                      setUserLon(c.lon);
                      setLocationLabel(c.name);
                      setLocationPicked(true);
                      setLocationPickerOpen(false);
                    }}
                    className={`py-2.5 px-3 rounded-2xl text-xs font-semibold text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-primary text-white shadow-sm'
                        : 'bg-base-200/80 text-base-content hover:bg-base-200'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-base-300/70">
              <button
                type="button"
                onClick={handleUseBrowserGps}
                className="btn btn-sm rounded-full bg-base-200 border-0 text-xs"
              >
                <LocateFixed className="w-3.5 h-3.5 text-secondary" />
                ใช้พิกัด GPS
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('monitor');
                  setMobileView('map');
                  setMapClickMode('pick-user');
                  setLocationPickerOpen(false);
                }}
                className="btn btn-sm rounded-full bg-base-200 border-0 text-xs"
              >
                <MapPin className="w-3.5 h-3.5 text-primary" />
                ปักบนแผนที่
              </button>
            </div>

            {/* Item 06: Manual Coordinate Entry (works even when GPS is denied) */}
            <details className="pt-2 border-t border-base-300/70 text-xs">
              <summary className="cursor-pointer select-none font-semibold text-secondary-ink hover:text-base-content">
                กรอกพิกัดเอง (ละติจูด / ลองจิจูด)
              </summary>
              <div className="mt-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-secondary-ink">ละติจูด (−90 ถึง 90)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={manualLatInput}
                      onChange={(e) => {
                        setManualLatInput(e.target.value);
                        setManualCoordError(null);
                      }}
                      className="input input-sm input-bordered font-data w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-secondary-ink">ลองจิจูด (−180 ถึง 180)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={manualLonInput}
                      onChange={(e) => {
                        setManualLonInput(e.target.value);
                        setManualCoordError(null);
                      }}
                      className="input input-sm input-bordered font-data w-full"
                    />
                  </label>
                </div>
                {manualCoordError && (
                  <p role="alert" className="text-[11px] font-medium tone-critical-text">
                    {manualCoordError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const lat = Number(manualLatInput);
                    const lon = Number(manualLonInput);
                    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
                      setManualCoordError('ละติจูดต้องอยู่ระหว่าง −90 ถึง 90');
                      return;
                    }
                    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
                      setManualCoordError('ลองจิจูดต้องอยู่ระหว่าง −180 ถึง 180');
                      return;
                    }
                    setUserLat(lat);
                    setUserLon(lon);
                    setLocationLabel(`พิกัด ${lat.toFixed(2)}, ${lon.toFixed(2)}`);
                    setLocationPicked(true);
                    setManualCoordError(null);
                    setLocationPickerOpen(false);
                  }}
                  className="btn btn-sm btn-primary w-full rounded-full"
                >
                  ใช้พิกัดนี้
                </button>
              </div>
            </details>
          </div>
        </div>
      )}

      {/* ======================== LOCATION PERMISSION iOS PROMPT ======================== */}
      <LocationPermissionModal
        open={locationPromptOpen}
        locating={locatingGps}
        errorMsg={gpsPromptError}
        onAllowGps={handleUseBrowserGps}
        onChooseManually={() => {
          dismissLocationPrompt();
          setLocationPickerOpen(true);
        }}
        onDismiss={dismissLocationPrompt}
      />

      {/* ======================== I FELT THIS iOS MODAL ======================== */}
      <FeltReportModal
        open={feltReportOpen}
        locationLabel={locationLabel}
        userLat={userLat}
        userLon={userLon}
        onClose={() => setFeltReportOpen(false)}
      />
    </div>
  );
}
