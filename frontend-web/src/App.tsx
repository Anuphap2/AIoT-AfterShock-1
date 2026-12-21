import {
  Activity,
  AlertTriangle,
  BarChart3,
  BellRing,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FlaskConical,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Settings,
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
import { LocationManagerModal } from './components/LocationManagerModal';
import { LocationPermissionModal } from './components/LocationPermissionModal';
import { QuakeFeed } from './components/QuakeFeed';
import { SafetyPictogram, type SafetyPose } from './components/SafetyPictogram';
import { SeismicAlertPopup } from './components/SeismicAlertPopup';
import { SeismicMap, type MapClickMode } from './components/SeismicMap';
import { SimulationGuideModal } from './components/SimulationGuideModal';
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
import { hours, timeLabel } from './lib/checkpoints';
import { CountryFlag } from './lib/flags';
import { describeShaking, primaryAftershockProb } from './lib/humanize';
import { LANG_OPTIONS, loadSavedLang, saveLang, tr, type AppLang } from './lib/i18n';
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
  const [lang, setLang] = useState<AppLang>(() => loadSavedLang());
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const [alertPopupOpen, setAlertPopupOpen] = useState(false);
  const [simGuideOpen, setSimGuideOpen] = useState(false);
  const lastAutoAlertKeyRef = useRef<string | null>(null);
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

  useEffect(() => {
    document.documentElement.setAttribute('lang', lang);
    saveLang(lang);
  }, [lang]);

  useEffect(() => {
    if (!prediction) return;
    const key = `${prediction.mode}_${prediction.event.id}_${prediction.event.mag}_${prediction.siteImpact.estimatedMmi.toFixed(1)}`;
    if (lastAutoAlertKeyRef.current === key) return;
    const isImportantLive =
      prediction.mode === 'live' &&
      (prediction.siteImpact.estimatedMmi >= 4.0 ||
        prediction.mlComparison.watch?.level === 'ELEVATED');
    if (isImportantLive) {
      lastAutoAlertKeyRef.current = key;
      setAlertPopupOpen(true);
    }
  }, [prediction]);

  useEffect(() => {
    if (activeTab === 'monitor' && mode === 'simulation') {
      setSimGuideOpen(true);
    }
  }, [activeTab, mode]);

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
      label: tr(lang, 'navLive'),
      sub: `${quakesData?.events.length ?? 0} ${tr(lang, 'eventsSuffix')}`,
      Icon: MapIcon,
      onClick: () => {
        setActiveTab('monitor');
        if (mode !== 'live') toggleMode('live');
      },
    },
    {
      key: 'forecast' as const,
      label: tr(lang, 'navForecast'),
      sub: tr(lang, 'navForecastSub'),
      Icon: TrendingUp,
      onClick: () => {
        setMode('live');
        setActiveTab('forecast');
      },
    },
    {
      key: 'sim' as const,
      label: tr(lang, 'navSim'),
      sub: tr(lang, 'navSimSub'),
      Icon: FlaskConical,
      onClick: () => toggleMode('simulation'),
    },
    {
      key: 'iot' as const,
      label: tr(lang, 'navIot'),
      sub: tr(lang, 'navIotSub'),
      Icon: Cpu,
      onClick: () => setActiveTab('iot'),
    },
    {
      key: 'backtest' as const,
      label: tr(lang, 'navBacktest'),
      sub: tr(lang, 'navBacktestSub'),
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
      {/* ======================== DESKTOP FLOATING COLLAPSIBLE iOS SIDEBAR (lg+) ======================== */}
      <aside
        className={`relative hidden lg:flex shrink-0 flex-col justify-between my-3 ml-3 rounded-[26px] bg-base-100/95 backdrop-blur-xl border border-base-300/70 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.16)] z-30 transition-[width,padding] duration-300 ${
          sidebarCollapsed ? 'lg:w-[74px] px-2.5 py-4' : 'lg:w-[252px] p-4'
        }`}
        style={{ transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)' }}
      >
        {/* Floating Circular Edge Collapse Toggle (< / >) */}
        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          aria-label={sidebarCollapsed ? 'ขยายแถบเมนูด้านข้าง' : 'พับแถบเมนูด้านข้าง'}
          title={sidebarCollapsed ? 'ขยายเมนู' : 'พับเมนู'}
          className="ios-press absolute -right-3.5 top-6 z-40 w-7 h-7 rounded-full bg-base-100 border border-base-300/80 text-base-content shadow-[0_4px_12px_rgba(0,0,0,0.14)] flex items-center justify-center hover:bg-base-200 cursor-pointer"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>

        <div className="space-y-4">
          {/* Custom Red Seismic Map-Pin App Logo + Title */}
          <button
            type="button"
            title="เช็กแผ่นดินไหว"
            onClick={() => {
              setActiveTab('monitor');
              if (mode !== 'live') toggleMode('live');
            }}
            className={`w-full flex items-center pb-3.5 border-b border-base-300/60 text-left cursor-pointer group ${
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-0.5'
            }`}
          >
            {/* Red Seismic Pin Logo SVG */}
            <svg viewBox="0 0 40 46" className="w-9 h-10 shrink-0 drop-shadow-[0_4px_10px_rgba(255,45,32,0.35)]" aria-hidden="true">
              <path
                d="M20 2C10.06 2 2 9.94 2 19.74C2 31.2 17.55 43.3 19.16 44.52C19.66 44.9 20.34 44.9 20.84 44.52C22.45 43.3 38 31.2 38 19.74C38 9.94 29.94 2 20 2Z"
                fill="#FF2D20"
              />
              <circle cx="20" cy="12" r="3.2" fill="#FFFFFF" />
              <path
                d="M7 22.5H13.5L16.5 16L20 27.5L23.5 19.5L26.5 22.5H33"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            {!sidebarCollapsed && (
              <div className="min-w-0 pl-2.5 border-l border-base-300/70">
                <div className="font-bold text-[16px] tracking-[-0.02em] leading-tight truncate text-base-content">
                  {tr(lang, 'appTitle')}
                </div>
                <div className="text-[11px] text-secondary-ink flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      apiOnline === true && !quakesData?.stale ? 'bg-success' : 'bg-warning'
                    }`}
                  />
                  <span className="truncate">
                    {apiOnline === true && !quakesData?.stale
                      ? `${tr(lang, 'liveStatus')} · ${formatThaiTimestamp(lastUpdatedMs)}`
                      : quakesData?.stale || apiOnline === false
                        ? `${tr(lang, 'cachedStatus')} · ${formatThaiTimestamp(lastUpdatedMs)}`
                        : tr(lang, 'loadingStatus')}
                  </span>
                </div>
              </div>
            )}
          </button>

          {/* Primary Navigation Sub-pages */}
          <nav aria-label="เมนูหลัก" className="space-y-1.5">
            {navItems.map(({ key, label, sub, Icon, onClick }) => {
              const active = isNavActive(key);
              return (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  onClick={onClick}
                  className={`ios-press w-full flex items-center rounded-[16px] text-left cursor-pointer ${
                    sidebarCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'
                  } ${
                    active
                      ? 'bg-[#FF2D20] text-white shadow-[0_8px_20px_-6px_rgba(255,45,32,0.55)]'
                      : 'text-base-content hover:bg-base-200/80'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-white' : 'text-[#FF2D20]'}`} />
                  {!sidebarCollapsed && (
                    <div
                      className={`min-w-0 flex-1 pl-2.5 border-l ${
                        active ? 'border-white/25' : 'border-transparent'
                      }`}
                    >
                      <div className="text-[14px] font-bold leading-tight truncate">{label}</div>
                      <div
                        className={`text-[11px] leading-tight mt-0.5 truncate ${
                          active ? 'text-white/85' : 'text-secondary-ink'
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
        <div className="space-y-2.5 pt-3.5 border-t border-base-300/70">
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center gap-2.5">
              <button
                ref={locationBtnRef}
                type="button"
                title={`พื้นที่: ${locationLabel}`}
                onClick={() => setLocationPickerOpen((v) => !v)}
                className="ios-press w-10 h-10 rounded-xl hover:bg-base-200 flex items-center justify-center text-[#FF2D20] cursor-pointer"
              >
                <MapPin className="w-5 h-5" />
              </button>
              <button
                type="button"
                title={theme === 'observatory-light' ? 'เปลี่ยนเป็นโหมดกลางคืน' : 'เปลี่ยนเป็นโหมดกลางวัน'}
                onClick={() =>
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  )
                }
                className="ios-press w-10 h-10 rounded-xl hover:bg-base-200 flex items-center justify-center text-[#FF2D20] cursor-pointer"
              >
                {theme === 'observatory-light' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button
                type="button"
                title="I Felt This"
                onClick={() => setFeltReportOpen(true)}
                className="ios-press w-10 h-10 rounded-xl hover:bg-base-200 flex items-center justify-center text-[#FF2D20] cursor-pointer"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </button>
              <button
                type="button"
                title={tr(lang, 'settingsTitle')}
                onClick={() => setSettingsOpen(true)}
                className="ios-press w-10 h-10 rounded-xl hover:bg-base-200 flex items-center justify-center text-[#FF2D20] cursor-pointer"
              >
                <Settings className="w-5 h-5" />
              </button>
              <button
                type="button"
                title="ซิงค์ข้อมูลล่าสุด"
                disabled={syncing}
                onClick={handleManualSync}
                className="ios-press w-10 h-10 rounded-xl hover:bg-base-200 flex items-center justify-center text-[#FF2D20] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : (
            <>
              {/* Location Selector: Flag | Divider | City | Chevron */}
              <button
                ref={locationBtnRef}
                type="button"
                onClick={() => setLocationPickerOpen((v) => !v)}
                className="ios-press w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] bg-base-100 border border-base-300/80 hover:bg-base-200/60 cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <CountryFlag code="TH" className="w-6 h-4" />
                  <span className="h-4 w-px bg-base-300/80 shrink-0" />
                  <span className="text-[13px] font-semibold truncate">{locationLabel}</span>
                </span>
                <ChevronDown className="w-4 h-4 text-secondary-ink shrink-0" />
              </button>

              {/* 2-Way Day / Night Switcher */}
              <LiquidThemeSwitcher theme={theme} onChange={setTheme} />

              {/* Action Row: Red-Outlined + I Felt This, Settings & Sync */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFeltReportOpen(true)}
                  className="ios-press flex-1 rounded-[14px] py-2 px-2.5 bg-base-100 border border-[#FF2D20]/60 hover:bg-[#FF2D20]/[0.06] inline-flex items-center justify-center gap-1 text-[12.5px] font-bold text-[#FF2D20] cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>I Felt This</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title={tr(lang, 'settingsTitle')}
                  aria-label={tr(lang, 'settingsTitle')}
                  className="ios-press w-9 h-[38px] rounded-[14px] bg-base-100 border border-base-300/80 flex items-center justify-center text-secondary-ink hover:text-[#FF2D20] hover:bg-base-200/70 cursor-pointer shrink-0"
                >
                  <Settings className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncing}
                  title="ซิงค์ข้อมูลล่าสุด"
                  aria-label="ซิงค์ข้อมูลล่าสุด"
                  className="ios-press w-9 h-[38px] rounded-[14px] bg-base-100 border border-base-300/80 flex items-center justify-center text-[#FF2D20] hover:bg-base-200/70 cursor-pointer shrink-0"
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
            <img src="/favicon.svg" alt="" className="w-6 h-7 shrink-0" />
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
              onClick={() => setSettingsOpen(true)}
              aria-label={tr(lang, 'settingsTitle')}
              className="w-8 h-8 rounded-full bg-base-200/80 flex items-center justify-center text-base-content cursor-pointer"
            >
              <Settings className="w-4 h-4" />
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

        {/* 1. LIVE MAP VIEW — ZERO VERTICAL SCROLL (Wide Map + Compact 340px Feed) */}
        {activeTab === 'monitor' && mode === 'live' && (
          <div className="ios-view-enter flex-1 min-h-0 p-2.5 lg:p-3.5 pb-20 lg:pb-3.5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-3 overflow-hidden">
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
                onUseGps={handleUseBrowserGps}
                onOpenLocationPicker={() => setLocationPickerOpen(true)}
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

        {/* 2. FORECAST SUB-PAGE (Ordered cleanly: Verdict → Safety Measures → 4 Windows → Deep Analytics) */}
        {activeTab === 'forecast' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-24 lg:pb-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl lg:text-2xl font-bold tracking-[-0.02em]">
                  เช็กโอกาสสั่นซ้ำ และควรทำอะไรต่อ
                </h1>
                <p className="text-xs text-secondary-ink">
                  {prediction
                    ? `กำลังดูเหตุขนาด ${prediction.event.mag.toFixed(1)} ที่ ${prediction.event.place} (เทียบกับตำแหน่งของคุณที่ ${locationLabel})`
                    : `เลือกเหตุแผ่นดินไหวจากแผนที่เพื่อดูแรงสั่นและวิธีรับมือที่ ${locationLabel}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {prediction && (
                  <button
                    type="button"
                    onClick={() => setAlertPopupOpen(true)}
                    className="ios-press btn btn-sm rounded-full bg-[#FF2D20] hover:bg-[#d92318] text-white border-0 gap-1.5"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    ดูคำแนะนำ &amp; เสียงเตือน
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('monitor')}
                  className="ios-press btn btn-sm rounded-full bg-base-100 border border-base-300/70 gap-1"
                >
                  <MapIcon className="w-3.5 h-3.5 text-primary" />
                  กลับแผนที่
                </button>
              </div>
            </div>

            {/* 1. Primary Impact Verdict at User's Location */}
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
                {/* 2. Prominent Safety Measures & Action Checklist (มาตรการปฏิบัติตัวตามระดับ MMI) */}
                {(() => {
                  const mmi = prediction.siteImpact.estimatedMmi;
                  const levelTag =
                    mmi >= 5.0
                      ? { label: 'สั่นแรง · ต้องรีบป้องกันตัว', badge: 'bg-[#FF3B30]/15 text-[#D70015] dark:text-[#FF6961]', numBg: 'bg-[#FF3B30]' }
                      : mmi >= 3.0
                        ? { label: 'สั่นพอรู้สึกได้ · ควรระวังตัว', badge: 'bg-[#FF9500]/16 text-[#B25000] dark:text-[#FF9F0A]', numBg: 'bg-[#FF9500]' }
                        : { label: 'ปลอดภัย · ใช้ชีวิตได้ตามปกติ', badge: 'bg-[#34C759]/16 text-[#1E7E34] dark:text-[#30D158]', numBg: 'bg-[#34C759]' };

                  const measures: Array<{ num: string; pose: SafetyPose; title: string; desc: string }> =
                    mmi >= 5.0
                      ? [
                          { num: '1', pose: 'drop', title: 'หมอบใต้โต๊ะ บังศีรษะ', desc: 'ออกห่างกระจกและตู้สูง' },
                          { num: '2', pose: 'no-elevator', title: 'ห้ามใช้ลิฟต์', desc: 'หยุดสั่นแล้วลงบันไดไปที่โล่ง' },
                          { num: '3', pose: 'hold', title: 'ระวังสั่นซ้ำ 48 ชม.', desc: 'เตรียมไฟฉาย น้ำดื่ม มือถือ' },
                        ]
                      : mmi >= 3.0
                        ? [
                            { num: '1', pose: 'stay-away', title: 'ถอยห่างกระจก/ของแขวน', desc: 'ตึกสูงจะรู้สึกโยกชัดกว่าพื้นดิน' },
                            { num: '2', pose: 'no-elevator', title: 'งดใช้ลิฟต์ชั่วคราว', desc: 'รอแรงสั่นสงบก่อนเคลื่อนย้าย' },
                            { num: '3', pose: 'cover', title: 'เผื่ออาฟเตอร์ช็อก', desc: 'ติดตามอัปเดต 1–2 วันนี้' },
                          ]
                        : [
                            { num: '1', pose: 'calm', title: 'ปลอดภัย · ปกติ', desc: `ห่าง ${locationLabel} ${Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} กม.` },
                            { num: '2', pose: 'stay-away', title: 'ตึกสูงอาจโยกเบา ๆ', desc: 'ตั้งสติ ไม่ต้องตกใจ' },
                            { num: '3', pose: 'monitor', title: 'ติดตามประกาศจริง', desc: 'เช็กจากกรมอุตุฯ / แผนที่สด' },
                          ];

                  return (
                    <section className="obs-panel p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="font-bold text-base text-base-content">
                            ตอนนี้คุณควรทำอะไรบ้าง?
                          </h2>
                          <p className="text-xs text-secondary-ink">
                            คำแนะนำเฉพาะจุดของคุณที่ {locationLabel} (แรงสั่นระดับ {prediction.siteImpact.mmiRoman})
                          </p>
                        </div>
                        <span className={`text-xs font-bold px-3 py-1 rounded-full ${levelTag.badge}`}>
                          {levelTag.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {measures.map((m) => (
                          <div key={m.num} className="rounded-2xl bg-base-200/70 p-3.5 flex items-center gap-3">
                            <SafetyPictogram pose={m.pose} className="w-16 h-16" />
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-base-content leading-snug">
                                {m.num}. {m.title}
                              </div>
                              <p className="text-xs text-secondary-ink mt-1 leading-relaxed">{m.desc}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })()}

                {/* 3. 4-Window Probability Summary */}
                <section className="obs-panel p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-base">
                        จะมีแผ่นดินไหวตามมาอีกไหม? (ขนาด 4 ขึ้นไป)
                      </h2>
                      <p className="text-xs text-secondary-ink">
                        โอกาสเกิดแถวจุดเดิม ({prediction.event.place}) · ดูทีละช่วงเวลา ไม่ต้องเอาเลขมาบวกกัน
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

                {/* 4. Deep Analytics: Wave Impact (Left/Top priority) + Aftershock Trends */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                  <WaveImpactPanel prediction={prediction} />
                  <AftershockPanel prediction={prediction} />
                </div>
              </>
            )}
          </div>
        )}

        {/* 3. SIMULATION SUB-PAGE — ZERO-SCROLL COCKPIT WITH PROMINENT TABS */}
        {activeTab === 'monitor' && mode === 'simulation' && (
          <div className="ios-view-enter flex-1 min-h-0 flex flex-col gap-2.5 p-2.5 lg:p-3.5 pb-20 lg:pb-3.5 overflow-hidden">
            {/* Main Wide-Map + Compact 336px Inspector Simulation Workspace */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_336px] gap-3 overflow-hidden">
              {/* Left: Wide Simulation Map + Wave Playback */}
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
                  onUseGps={handleUseBrowserGps}
                  onOpenLocationPicker={() => setLocationPickerOpen(true)}
                />
              </div>

              {/* Right (Compact 336px): iOS Page Navigation (< · ● ○ ○ · >) */}
              <div className="min-w-0 min-h-0 h-full flex flex-col gap-2 overflow-hidden">
                {(() => {
                  const pages: Array<{ key: 'params' | 'timeline' | 'verdict'; label: string }> = [
                    { key: 'params', label: 'ปรับค่าจำลอง' },
                    { key: 'timeline', label: 'ไทม์ไลน์ 9 จุด' },
                    { key: 'verdict', label: 'ผลประเมินพื้นที่' },
                  ];
                  const idx = pages.findIndex((p) => p.key === simInspectorTab);
                  const currentPage = pages[idx] ?? pages[0];
                  const goPrev = () => setSimInspectorTab(pages[(idx - 1 + pages.length) % pages.length].key);
                  const goNext = () => setSimInspectorTab(pages[(idx + 1) % pages.length].key);

                  return (
                    <div
                      className="obs-panel px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0"
                      role="navigation"
                      aria-label="เปลี่ยนหน้าเครื่องมือจำลอง"
                    >
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="หน้าก่อนหน้า"
                        className="ios-press w-7 h-7 rounded-full bg-base-200/80 hover:bg-base-200 flex items-center justify-center text-base-content cursor-pointer shrink-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="flex flex-col items-center min-w-0">
                        <span className="text-xs font-bold text-base-content truncate">
                          {idx + 1}/{pages.length} · {currentPage.label}
                        </span>
                        <div className="flex items-center gap-1.5 mt-1">
                          {pages.map((p) => {
                            const active = p.key === simInspectorTab;
                            return (
                              <button
                                key={p.key}
                                type="button"
                                aria-label={p.label}
                                title={p.label}
                                onClick={() => setSimInspectorTab(p.key)}
                                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                  active ? 'w-5 bg-primary' : 'w-1.5 bg-base-content/25 hover:bg-base-content/45'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="หน้าถัดไป"
                        className="ios-press w-7 h-7 rounded-full bg-base-200/80 hover:bg-base-200 flex items-center justify-center text-base-content cursor-pointer shrink-0"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })()}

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
                    <section className="obs-panel p-4 space-y-3.5">
                      <div>
                        <h3 className="font-bold text-sm text-base-content">ไทม์ไลน์อาฟเตอร์ช็อก 9 จุด</h3>
                        <p className="text-[11px] text-secondary-ink">
                          แตะเลือกช่วงเวลา หรือกดเล่นเพื่อดูลูกอาฟเตอร์ช็อกทยอยเกิดบนแผนที่
                        </p>
                      </div>

                      {/* 3 Action Buttons Fit Cleanly */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleTimeline}
                          className="ios-press btn btn-sm btn-primary rounded-xl text-xs"
                        >
                          {timelinePlaying ? 'หยุด' : '▶ เล่น'}
                        </button>
                        <button
                          type="button"
                          onClick={handleGenerateAftershocks}
                          className="ios-press btn btn-sm btn-outline border-base-300 rounded-xl text-xs"
                        >
                          สุ่มชุดใหม่
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAftershocks}
                          disabled={simulatedAftershocks.length === 0}
                          className="ios-press btn btn-sm btn-ghost border border-base-300 rounded-xl text-xs"
                        >
                          ล้าง
                        </button>
                      </div>

                      {/* 3x3 Checkpoint Grid — Zero Horizontal Overflow */}
                      <div className="grid grid-cols-3 gap-1.5">
                        {hours.map((h) => {
                          const active = Math.abs(simValues.observationHours - h) < 0.005;
                          return (
                            <button
                              key={h}
                              type="button"
                              onClick={() => {
                                const next = { ...simValues, observationHours: h };
                                setSimValues(next);
                                void executeSimulation(next);
                              }}
                              className={`ios-press py-2 px-2 rounded-xl text-xs font-semibold text-center border cursor-pointer ${
                                active
                                  ? 'bg-primary text-white border-primary shadow-sm'
                                  : 'bg-base-200/70 text-base-content border-transparent hover:bg-base-200'
                              }`}
                            >
                              {timeLabel(h)}
                            </button>
                          );
                        })}
                      </div>

                      {/* Simulated Aftershocks List (Wrapped Cleanly) */}
                      <div className="pt-2 border-t border-base-300/70 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-secondary-ink">
                          <span>ลูกอาฟเตอร์ช็อกจำลอง ({simulatedAftershocks.length})</span>
                          <span>แตะเพื่อปล่อยคลื่น</span>
                        </div>
                        {simulatedAftershocks.length === 0 ? (
                          <p className="text-xs text-secondary-ink bg-base-200/60 rounded-xl p-2.5 text-center">
                            ยังไม่มีลูกจำลอง กดปุ่ม "สุ่มชุดใหม่" ด้านบนได้เลย
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {simulatedAftershocks.map((item) => {
                              const active = item.id === activeSimAftershockId;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => setActiveSimAftershockId(item.id)}
                                  className={`ios-press px-2.5 py-1 rounded-full font-data text-[11px] font-bold border cursor-pointer ${
                                    active
                                      ? 'bg-[#FF9500] text-white border-[#FF9500]'
                                      : 'bg-base-200/80 text-base-content border-base-300/70 hover:bg-base-200'
                                  }`}
                                >
                                  #{item.index} M{item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)}h)
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                  {simInspectorTab === 'verdict' && (
                    <section className="obs-panel p-4 space-y-3">
                      {prediction ? (() => {
                        const mmi = prediction.siteImpact.estimatedMmi;
                        const shaking = describeShaking(mmi);
                        const probPct = Math.round(primaryAftershockProb(prediction) * 1000) / 10;
                        const humanImpact =
                          mmi >= 7.0
                            ? { short: 'ยืนไม่อยู่ · เสี่ยงอาคารพัง', body: 'ยืนไม่ได้ กระจกแตก ของหล่นหนัก รีบหมอบทันที', pose: 'drop' as SafetyPose }
                            : mmi >= 6.0
                              ? { short: 'ทรงตัวลำบาก · ตู้ขยับ', body: 'เดินลำบาก เฟอร์นิเจอร์ขยับ ผนังเก่าอาจร้าว', pose: 'drop' as SafetyPose }
                              : mmi >= 5.0
                                ? { short: 'ของบนชั้นหล่น', body: 'สั่นแรง ของชิ้นเล็กล้ม ประตูแกว่ง คนหลับตื่น', pose: 'cover' as SafetyPose }
                                : mmi >= 4.0
                                  ? { short: 'หน้าต่าง/จานสั่นดัง', body: 'รู้สึกชัดในอาคาร หน้าต่าง-จานกระทบกัน ของแขวนแกว่ง', pose: 'stay-away' as SafetyPose }
                                  : mmi >= 3.0
                                    ? { short: 'โยกเบา ๆ คล้ายรถบรรทุก', body: 'ตึกสูงรู้สึกโยกเบา ๆ โคมไฟแกว่ง ไม่มีของเสียหาย', pose: 'stay-away' as SafetyPose }
                                    : { short: 'แทบไม่รู้สึก', body: 'ปกติ ปลอดภัย ไม่มีผลกระทบ', pose: 'calm' as SafetyPose };

                        return (
                          <>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-secondary-ink truncate">
                                ที่ {locationLabel} · <span className="text-warning">โหมดจำลอง</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => setLocationPickerOpen(true)}
                                className="text-primary font-semibold hover:underline cursor-pointer shrink-0"
                              >
                                เปลี่ยนพื้นที่
                              </button>
                            </div>

                            <h3 className="text-base font-bold text-base-content leading-snug">
                              {shaking.headline}
                            </h3>

                            <div className="grid grid-cols-2 gap-2">
                              <div className="rounded-2xl bg-base-200/75 p-2.5">
                                <div className="text-[10.5px] text-secondary-ink">ระดับแรงสั่น</div>
                                <div className="font-data text-base font-bold text-base-content mt-0.5">
                                  {prediction.siteImpact.mmiRoman}
                                </div>
                                <div className="text-[10px] text-secondary-ink mt-0.5 leading-tight">
                                  {humanImpact.short}
                                </div>
                              </div>
                              <div className="rounded-2xl bg-base-200/75 p-2.5">
                                <div className="text-[10.5px] text-secondary-ink">ระยะห่าง / ลึก</div>
                                <div className="font-data text-sm font-bold text-base-content mt-0.5 tabular-nums">
                                  {Math.round(prediction.siteImpact.epicentralDistKm)} / {Math.round(prediction.event.depth)} กม.
                                </div>
                                <div className="text-[10px] text-secondary-ink mt-0.5 leading-tight">
                                  จากจุดเกิดเหตุถึงคุณ
                                </div>
                              </div>
                            </div>

                            {/* Human Impact Explanation + Animated Pictogram */}
                            <div className="rounded-2xl bg-base-200/75 p-3 flex items-start gap-3">
                              <SafetyPictogram pose={humanImpact.pose} className="w-12 h-12" />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-base-content">
                                  ผลกระทบต่อคนและสิ่งรอบตัว
                                </div>
                                <p className="text-[11.5px] text-secondary-ink mt-0.5 leading-relaxed">
                                  {humanImpact.body}
                                </p>
                              </div>
                            </div>

                            {/* Aftershock Risk Full-Width Card */}
                            <div className="rounded-2xl bg-primary/[0.08] border border-primary/25 p-3 space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-base-content">โอกาสสั่นซ้ำ M≥4 (48 ชม.)</span>
                                <span className="font-data text-lg font-bold text-primary tabular-nums">
                                  {probPct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="w-full h-2 rounded-full bg-base-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-primary"
                                  style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
                                />
                              </div>
                            </div>

                            {prediction.siteImpact.inBangkokBasin && (
                              <div className="rounded-xl bg-warning/12 px-3 py-2 text-[11px] text-base-content">
                                พื้นที่แอ่งดินอ่อนกรุงเทพฯ อาจรู้สึกโยกบนตึกสูงมากกว่าพื้นดินปกติ
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => setAlertPopupOpen(true)}
                              className="ios-press w-full py-2.5 px-3 rounded-2xl bg-[#FF2D20] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <BellRing className="w-3.5 h-3.5" />
                              เปิด Pop-up แจ้งเตือน &amp; วิธีรับมือ
                            </button>
                          </>
                        );
                      })() : (
                        <p className="text-xs text-secondary-ink text-center py-6">
                          กด "คำนวณใหม่" ในหน้า 1/3 เพื่อดูผลประเมินพื้นที่
                        </p>
                      )}
                    </section>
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

      {/* ======================== WORLDWIDE LOCATION SEARCH & SAVED PINS MODAL ======================== */}
      <LocationManagerModal
        open={locationPickerOpen}
        userLat={userLat}
        userLon={userLon}
        locationLabel={locationLabel}
        onSelectLocation={(lat, lon, label) => {
          setUserLat(lat);
          setUserLon(lon);
          setLocationLabel(label);
          setLocationPicked(true);
        }}
        onUseGps={handleUseBrowserGps}
        onPickOnMap={() => {
          setActiveTab('monitor');
          setMobileView('map');
          setMapClickMode('pick-user');
          setLocationPickerOpen(false);
        }}
        onClose={() => setLocationPickerOpen(false)}
      />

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

      {/* ======================== STEP-BY-STEP ANIMATED SIMULATION GUIDE MODAL ======================== */}
      <SimulationGuideModal open={simGuideOpen} onClose={() => setSimGuideOpen(false)} />

      {/* ======================== GLOBAL SEISMIC ALERT + ACTION GUIDANCE POPUP ======================== */}
      <SeismicAlertPopup
        open={alertPopupOpen}
        prediction={prediction}
        locationLabel={locationLabel}
        onClose={() => setAlertPopupOpen(false)}
        onOpenForecast={() => {
          setMode('live');
          setActiveTab('forecast');
        }}
      />

      {/* ======================== SETTINGS MODAL (LANGUAGE + THEME + LOCATION) ======================== */}
      {settingsOpen && (
        <div
          className="ios-backdrop-enter fixed inset-0 z-50 bg-black/40 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="ios-sheet-enter obs-float w-full sm:max-w-[380px] rounded-t-[28px] sm:rounded-[28px] bg-base-100 p-5 space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <h2 id="settings-modal-title" className="font-bold text-base flex items-center gap-2">
                <Settings className="w-4 h-4 text-primary" />
                {tr(lang, 'settingsTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="ปิดตั้งค่า"
                className="btn btn-xs btn-circle btn-ghost"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Language Selector */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-secondary-ink">
                {tr(lang, 'languageLabel')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {LANG_OPTIONS.map((opt) => {
                  const active = lang === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setLang(opt.code)}
                      className={`ios-press flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border text-left cursor-pointer ${
                        active
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-base-200/75 text-base-content border-transparent hover:bg-base-200'
                      }`}
                    >
                      <CountryFlag code={opt.flagCode} className="w-5 h-3.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold leading-tight truncate">{opt.native}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Theme Selector */}
            <div className="space-y-2 pt-2 border-t border-base-300/70">
              <div className="text-xs font-semibold text-secondary-ink">
                {tr(lang, 'themeLabel')}
              </div>
              <LiquidThemeSwitcher theme={theme} onChange={setTheme} />
            </div>

            {/* Quick Location Jump */}
            <div className="space-y-2 pt-2 border-t border-base-300/70">
              <div className="text-xs font-semibold text-secondary-ink">
                {tr(lang, 'locationLabel')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setLocationPickerOpen(true);
                }}
                className="ios-press w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-base-200/80 hover:bg-base-200 text-xs font-semibold cursor-pointer"
              >
                <span className="truncate">{locationLabel}</span>
                <span className="text-primary shrink-0">{tr(lang, 'changeLocation')} →</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
