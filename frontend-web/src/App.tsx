import {
  CircleHelp,
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FlaskConical,
  LayoutGrid,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FeltReportModal } from './components/FeltReportModal';
import { HumanStatusHero } from './components/HumanStatusHero';
import { IosLiveHud } from './components/IosLiveHud';
import { LineAlertCard } from './components/LineAlertCard';
import { PushAlertCard } from './components/PushAlertCard';
import { LiquidThemeSwitcher, type AppThemeMode } from './components/LiquidThemeSwitcher';
import { LocationManagerModal } from './components/LocationManagerModal';
import { LocationPermissionModal } from './components/LocationPermissionModal';
import { QuakeFeed } from './components/QuakeFeed';
import { SafetyPictogram, UniversalSignTile, type SafetyPose } from './components/SafetyPictogram';
import { SeismicAlertPopup } from './components/SeismicAlertPopup';
import { SeismicMap, type MapClickMode } from './components/SeismicMap';
import { SimulationGuideModal } from './components/SimulationGuideModal';
import { SimulationParamsPanel } from './components/SimulationBar';
import { MotionBanner, MotionProvider } from './components/MotionMonitor';
import { PageBoundary, PageSkeleton } from './components/PageBoundary';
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
import { friendlyError, type LocalizedText } from './lib/errors';
import { describeAftershockChance, describeShaking, primaryAftershockProb, shakeLevel } from './lib/humanize';
import { LanguageSwitcher, useI18n } from './lib/i18n';
import {
  createDefaultQuakeFilter,
  filterQuakeEvents,
  isTodayLocal,
  type QuakeFilterState,
} from './lib/quakeFilter';
import { placeName } from './lib/places';
import { loadLocation, loadTheme, readFlag, saveLocation, saveTheme, setFlag } from './lib/preferences';
import { syncPush, usePushStatus } from './lib/push';
import { useDialog } from './lib/useDialog';
import { SIMULATION_PRESETS, validateSimulationInputs } from './lib/validation';
import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
  StoredQuake,
} from './types';

// Charts, formulas and the 3D viewer load only when their page opens.
const AftershockPanel = lazy(() => import('./components/AftershockPanel').then((m) => ({ default: m.AftershockPanel })));
const BacktestView = lazy(() => import('./components/BacktestView').then((m) => ({ default: m.BacktestView })));
const VirtualIoTPanel = lazy(() => import('./components/VirtualIoTPanel').then((m) => ({ default: m.VirtualIoTPanel })));

const SIM_GUIDE_SEEN = 'asean-sim-guide-seen';
const DEFAULT_LOCATION = { lat: 13.7563, lon: 100.5018, name: 'กรุงเทพฯ' };

type ActiveTab = 'monitor' | 'forecast' | 'iot' | 'backtest';

const WINDOW_SHORT_THAI: Record<string, string> = {
  '24h': '24 ชม.',
  '72h': '3 วัน',
  '7d': '7 วัน',
  '30d': '30 วัน',
};

function formatThaiTimestamp(ms: number | null, lang: 'th' | 'en' | 'zh' = 'th'): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const locale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH';
  return `${d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}${lang === 'th' ? ' น.' : ''}`;
}

function formatThaiDateTime(ms: number | null): string {
  if (!ms) return 'ไม่ทราบเวลา';
  const d = new Date(ms);
  return `${d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
  })} ${d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`;
}

function routeFromPath(pathname: string): { tab: ActiveTab; mode: 'live' | 'simulation' } {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/simulation' || p === '/sim') return { tab: 'monitor', mode: 'simulation' };
  if (p === '/forecast') return { tab: 'forecast', mode: 'live' };
  if (p === '/iot') return { tab: 'iot', mode: 'live' };
  if (p === '/accuracy' || p === '/backtest') return { tab: 'backtest', mode: 'live' };
  return { tab: 'monitor', mode: 'live' };
}

function pathFromRoute(tab: ActiveTab, mode: 'live' | 'simulation'): string {
  if (tab === 'monitor') return mode === 'simulation' ? '/simulation' : '/';
  if (tab === 'forecast') return '/forecast';
  if (tab === 'iot') return '/iot';
  return '/accuracy';
}

export default function App() {
  const { t, lang, pick } = useI18n();
  const [theme, setTheme] = useState<AppThemeMode>(loadTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    typeof window === 'undefined' ? 'monitor' : routeFromPath(window.location.pathname).tab
  );
  const [mode, setMode] = useState<'live' | 'simulation'>(() =>
    typeof window === 'undefined' ? 'live' : routeFromPath(window.location.pathname).mode
  );
  const [mobileView, setMobileView] = useState<'list' | 'map'>('map');

  const [savedLocation] = useState(loadLocation);
  const [userLat, setUserLat] = useState((savedLocation ?? DEFAULT_LOCATION).lat);
  const [userLon, setUserLon] = useState((savedLocation ?? DEFAULT_LOCATION).lon);
  const [locationName, setLocationName] = useState((savedLocation ?? DEFAULT_LOCATION).name);
  const [locationPicked, setLocationPicked] = useState(savedLocation !== null);
  const locationLabel = placeName(locationName, lang);
  const changeLocation = useCallback((lat: number, lon: number, name: string) => {
    setUserLat(lat);
    setUserLon(lon);
    setLocationName(name);
    setLocationPicked(true);
    saveLocation({ lat, lon, name });
  }, []);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [locationPromptOpen, setLocationPromptOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('asean-location-prompt-seen') !== '1';
    } catch {
      return true;
    }
  });
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsPromptError, setGpsPromptError] = useState<LocalizedText | null>(null);
  const [feltReportOpen, setFeltReportOpen] = useState(false);
  const [alertPopupOpen, setAlertPopupOpen] = useState(false);
  const [alertPopupPreview, setAlertPopupPreview] = useState(false);
  const [simGuideOpen, setSimGuideOpen] = useState(false);
  const lastAutoAlertKeyRef = useRef<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<MapClickMode>('browse');

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [quakeFilter, setQuakeFilter] = useState<QuakeFilterState>(() => createDefaultQuakeFilter());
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
  const [backtestFailed, setBacktestFailed] = useState(false);

  const [simValues, setSimValues] = useState<SimulationFormValues>(SIMULATION_PRESETS[0].values);
  const [simInspectorTab, setSimInspectorTab] = useState<'params' | 'timeline' | 'verdict'>('params');
  const [simPanelOpen, setSimPanelOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 1024
  );
  const [simulatedAftershocks, setSimulatedAftershocks] = useState<SimulatedAftershock[]>([]);
  const [activeSimAftershockId, setActiveSimAftershockId] = useState<string | null>(null);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [busyPred, setBusyPred] = useState(false);
  const [errorBanner, setErrorBanner] = useState<LocalizedText | null>(null);


  // Sync activeTab / mode cleanly with browser URL path (supports direct links & Back/Forward)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const target = pathFromRoute(activeTab, mode);
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target);
    }
  }, [activeTab, mode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const next = routeFromPath(window.location.pathname);
      goTo(next.tab, next.mode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  });

  /** Only a real result for the event on screen; a simulated or previous one never counts as live. */
  const livePrediction =
    prediction?.mode === 'live' && prediction.event.id === selectedQuake?.id ? prediction : null;
  const simPrediction = prediction?.mode === 'simulation' ? prediction : null;
  const eventPlace = livePrediction ? placeName(livePrediction.event.place, lang) : '';

  const simValidation = useMemo(
    () => validateSimulationInputs(simValues, userLat, userLon),
    [simValues, userLat, userLon]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    saveTheme(theme);
  }, [theme]);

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
      setAlertPopupPreview(false);
      setAlertPopupOpen(true);
    }
  }, [prediction]);

  useEffect(() => {
    if (activeTab === 'monitor' && mode === 'simulation' && !readFlag(SIM_GUIDE_SEEN)) {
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

  // Escape cancels pin placement; dialogs handle their own Escape in useDialog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mapClickMode !== 'browse') setMapClickMode('browse');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapClickMode]);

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
        const todayEvents = data.events.filter((ev) => isTodayLocal(ev.timeMs));
        const pool = todayEvents.length > 0 ? todayEvents : data.events;
        const top = [...pool].sort((a, b) => b.timeMs - a.timeMs)[0];
        setSelectedQuake((prev) => prev ?? top);
      }
    } catch (err) {
      setApiOnline(false);
      setErrorBanner(
        friendlyError(err, ['โหลดรายการแผ่นดินไหวไม่สำเร็จ', 'Could not load the earthquake list.', '无法加载地震列表。'])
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

  // An alert opens the site as /?event=<id>, or sends the id to a page that is already open.
  const [requestedEvent, setRequestedEvent] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('event')
  );
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'open-event' || typeof e.data.id !== 'string') return;
      setRequestedEvent(e.data.id);
      void loadQuakes(false);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [loadQuakes]);
  useEffect(() => {
    if (!requestedEvent || !quakesData) return;
    const found = quakesData.events.find((q) => q.id === requestedEvent);
    if (!found) return;
    setRequestedEvent(null);
    goTo('forecast', 'live');
    setSelectedQuake(found);
    window.history.replaceState(null, '', '/forecast');
  }, [requestedEvent, quakesData]);

  const pushStatus = usePushStatus();
  useEffect(() => {
    void syncPush({ lat: userLat, lon: userLon, lang });
  }, [userLat, userLon, lang]);
  const alertSettingsLabel =
    pushStatus === 'on'
      ? pick('แจ้งเตือนเปิดอยู่', 'Alerts are on', '通知已开启')
      : pick('เปิดรับการแจ้งเตือน', 'Turn on alerts', '开启通知');
  const openAlertSettings = () => {
    goTo('forecast', 'live');
    window.setTimeout(() => document.getElementById('push-alerts')?.scrollIntoView({ block: 'center' }), 80);
  };

  useEffect(() => {
    void loadQuakes(false);
  }, []);

  const loadBacktest = useCallback(() => {
    setBacktestFailed(false);
    fetchBacktestMetrics()
      .then(setBacktest)
      .catch(() => setBacktestFailed(true));
  }, []);

  useEffect(() => {
    if (activeTab === 'backtest' && !backtest) loadBacktest();
  }, [activeTab, backtest, loadBacktest]);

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

  // Live event prediction (ignore stale responses when switching A -> B quickly; runs on both monitor & forecast tabs)
  useEffect(() => {
    if (mode !== 'live' || !selectedQuake || (activeTab !== 'monitor' && activeTab !== 'forecast')) return;
    let cancelled = false;
    setBusyPred(true);
    fetchEventPrediction(selectedQuake.id, userLat, userLon)
      .then((res) => {
        if (!cancelled) setPrediction(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPrediction(null);
          setErrorBanner(
            friendlyError(err, ['คำนวณความเสี่ยงไม่สำเร็จ', 'Could not calculate the risk.', '风险计算失败。'])
          );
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
        setErrorBanner(
          friendlyError(err, ['จำลองเหตุการณ์ไม่สำเร็จ', 'The simulation could not run.', '模拟运行失败。'])
        );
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
      setErrorBanner(
        friendlyError(err, ['อัปเดตข้อมูลล่าสุดไม่สำเร็จ', 'Could not refresh the data.', '数据更新失败。'])
      );
    } finally {
      setSyncing(false);
    }
  };

  const retryAfterError = () => {
    setErrorBanner(null);
    if (mode === 'simulation') {
      void executeSimulation();
      return;
    }
    void loadQuakes(false);
    refresh();
    if (activeTab === 'backtest' && !backtest) loadBacktest();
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
      const msg: LocalizedText = [
        'อุปกรณ์นี้ไม่รองรับ GPS กรุณาเลือกจังหวัดหรือปักหมุดบนแผนที่แทน',
        'This device has no GPS. Choose a city or drop a pin on the map instead.',
        '此设备不支持 GPS，请选择城市或在地图上标记位置。',
      ];
      setGpsPromptError(msg);
      setErrorBanner(msg);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        changeLocation(lat, lon, 'ตำแหน่งปัจจุบัน (GPS)');
        setLocatingGps(false);
        setLocationPickerOpen(false);
        dismissLocationPrompt();
      },
      () => {
        const msg: LocalizedText = [
          'ยังไม่ได้รับสิทธิ์เข้าถึงตำแหน่ง GPS กรุณากดอนุญาตในเบราว์เซอร์ หรือเลือกจังหวัด/ปักหมุดแทน',
          'Location access was not allowed. Allow it in the browser, or choose a city or drop a pin.',
          '未获得定位权限。请在浏览器中允许，或选择城市、在地图上标记。',
        ];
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

  /** The only way to change page or mode, so results of one mode never stay on screen in the other. */
  const goTo = (tab: ActiveTab, nextMode: 'live' | 'simulation' = mode) => {
    setActiveTab(tab);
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
    setErrorBanner(null);
    setAlertPopupOpen(false);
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

  const handlePickSimEpicenter = (lat: number, lon: number, placeLabel?: string) => {
    setTimelinePlaying(false);
    setSimulatedAftershocks([]);
    setActiveSimAftershockId(null);
    const next: SimulationFormValues = {
      ...simValues,
      lat,
      lon,
      place: placeLabel?.trim() || `จุดจำลอง (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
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

  const filteredLiveQuakes = useMemo(
    () => filterQuakeEvents(quakesData?.events ?? [], quakeFilter, userLat, userLon),
    [quakesData?.events, quakeFilter, userLat, userLon]
  );

  const closeSimGuide = () => {
    setFlag(SIM_GUIDE_SEEN);
    setSimGuideOpen(false);
  };

  const moreSheetRef = useDialog(moreMenuOpen, () => setMoreMenuOpen(false));

  const isNavActive = (key: 'live' | 'forecast' | 'sim' | 'iot' | 'backtest') => {
    if (key === 'live') return activeTab === 'monitor' && mode === 'live';
    if (key === 'sim') return activeTab === 'monitor' && mode === 'simulation';
    return activeTab === key;
  };

  const themeToggleLabel =
    theme === 'observatory-light'
      ? pick('เปลี่ยนเป็นโหมดกลางคืน', 'Switch to dark theme', '切换到深色主题')
      : pick('เปลี่ยนเป็นโหมดกลางวัน', 'Switch to light theme', '切换到浅色主题');

  const navItems = [
    {
      key: 'live' as const,
      label: t('navLive'),
      sub: `${quakesData?.events.length ?? 0} ${t('navLiveSub')}`,
      Icon: MapIcon,
      onClick: () => goTo('monitor', 'live'),
    },
    {
      key: 'forecast' as const,
      label: t('navForecast'),
      sub: t('navForecastSub'),
      Icon: TrendingUp,
      onClick: () => goTo('forecast', 'live'),
    },
    {
      key: 'sim' as const,
      label: t('navSim'),
      sub: t('navSimSub'),
      Icon: FlaskConical,
      onClick: () => goTo('monitor', 'simulation'),
    },
    {
      key: 'iot' as const,
      label: t('navIot'),
      sub: t('navIotSub'),
      Icon: Cpu,
      onClick: () => goTo('iot'),
    },
    {
      key: 'backtest' as const,
      label: t('navBacktest'),
      sub: t('navBacktestSub'),
      Icon: BarChart3,
      onClick: () => goTo('backtest'),
    },
  ];

  return (
    <div className="relative h-dvh w-screen overflow-hidden flex flex-col lg:flex-row bg-base-200 text-base-content">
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
        aria-label={pick('เมนูหลัก', 'Main menu', '主菜单')}
        className={`relative hidden lg:flex shrink-0 flex-col justify-between my-3 ml-3 rounded-box bg-base-100/95 backdrop-blur-xl border border-base-300/70 shadow-sm z-30 transition-[width,padding] duration-300 ${
          sidebarCollapsed ? 'lg:w-[74px] px-2.5 py-4' : 'lg:w-[252px] p-4'
        }`}
        style={{ transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)' }}
      >
        {/* Floating Circular Edge Collapse Toggle (< / >) */}
        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          aria-label={sidebarCollapsed ? pick('ขยายแถบเมนูด้านข้าง', 'Expand sidebar', '展开侧栏') : pick('พับแถบเมนูด้านข้าง', 'Collapse sidebar', '收起侧栏')}
          className={`ios-press absolute -right-3.5 top-1/2 -translate-y-1/2 z-40 w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer transition-colors duration-200 ${
            sidebarCollapsed
              ? 'bg-brand border-brand text-white shadow-sm'
              : 'bg-base-100 border-base-300 text-base-content shadow-sm hover:bg-base-200'
          }`}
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
            aria-label={sidebarCollapsed ? t('appName') : undefined}
            onClick={() => goTo('monitor', 'live')}
            className={`w-full flex items-center pb-3.5 border-b border-base-300/60 text-left cursor-pointer group ${
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-0.5'
            }`}
          >
            {/* Red Seismic Pin Logo SVG */}
            <svg viewBox="0 0 40 46" className="w-9 h-10 shrink-0" aria-hidden="true">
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
                  {t('appName')}
                </div>
                <div className="text-xs text-secondary-ink flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      apiOnline === true && !quakesData?.stale ? 'bg-success' : 'bg-warning'
                    }`}
                  />
                  <span className="truncate">
                    {apiOnline === true && !quakesData?.stale
                      ? `${t('live')} · ${formatThaiTimestamp(lastUpdatedMs, lang)}`
                      : quakesData?.stale || apiOnline === false
                        ? `${t('cached')} · ${formatThaiTimestamp(lastUpdatedMs, lang)}`
                        : t('loading')}
                  </span>
                </div>
              </div>
            )}
          </button>

          {/* Primary Navigation Sub-pages */}
          <nav aria-label={pick('เมนูหลัก', 'Main menu', '主菜单')} className="space-y-1.5">
            {navItems.map(({ key, label, sub, Icon, onClick }) => {
              const active = isNavActive(key);
              return (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={sidebarCollapsed ? label : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={onClick}
                  className={`ios-press w-full flex items-center rounded-field text-left cursor-pointer ${
                    sidebarCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'
                  } ${
                    active
                      ? 'bg-brand text-white'
                      : 'text-base-content hover:bg-base-200/80'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-white' : 'text-primary'}`} />
                  {!sidebarCollapsed && (
                    <div
                      className={`min-w-0 flex-1 pl-2.5 border-l ${
                        active ? 'border-white/25' : 'border-transparent'
                      }`}
                    >
                      <div className="text-[14px] font-bold leading-tight truncate">{label}</div>
                      <div
                        className={`text-xs leading-tight mt-0.5 truncate ${
                          active ? 'text-white' : 'text-secondary-ink'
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
                title={`${pick('พื้นที่:', 'Location:', '位置：')} ${locationLabel}`}
                aria-label={`${pick('เปลี่ยนพื้นที่:', 'Change location:', '更改位置：')} ${locationLabel}`}
                onClick={() => setLocationPickerOpen((v) => !v)}
                className="ios-press w-11 h-11 rounded-xl hover:bg-base-200 flex items-center justify-center text-primary cursor-pointer"
              >
                <MapPin className="w-5 h-5" />
              </button>
              <button
                type="button"
                title={themeToggleLabel}
                aria-label={themeToggleLabel}
                onClick={() =>
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  )
                }
                className="ios-press w-11 h-11 rounded-xl hover:bg-base-200 flex items-center justify-center text-primary cursor-pointer"
              >
                {theme === 'observatory-light' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <LanguageSwitcher compact />
              <button
                type="button"
                title={alertSettingsLabel}
                aria-label={alertSettingsLabel}
                onClick={openAlertSettings}
                className="ios-press w-11 h-11 rounded-xl hover:bg-base-200 flex items-center justify-center text-primary cursor-pointer"
              >
                {pushStatus === 'on' ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
              </button>
              <button
                type="button"
                title={t('feltThis')}
                aria-label={t('feltThis')}
                onClick={() => setFeltReportOpen(true)}
                className="ios-press w-11 h-11 rounded-xl hover:bg-base-200 flex items-center justify-center text-primary cursor-pointer"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </button>
              <button
                type="button"
                title={t('syncTitle')}
                aria-label={t('syncTitle')}
                disabled={syncing}
                onClick={handleManualSync}
                className="ios-press w-11 h-11 rounded-xl hover:bg-base-200 flex items-center justify-center text-primary cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : (
            <>
              {/* Location Selector: Flag | Divider | City | Chevron */}
              <div className="flex items-center gap-2">
              <button
                ref={locationBtnRef}
                type="button"
                onClick={() => setLocationPickerOpen((v) => !v)}
                className="ios-press flex-1 min-w-0 flex items-center justify-between gap-2 px-3 min-h-11 rounded-field bg-base-100 border border-base-300/80 hover:bg-base-200/60 cursor-pointer"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <MapPin className="w-4 h-4 text-primary shrink-0" />
                  <span className="h-4 w-px bg-base-300/80 shrink-0" />
                  <span className="text-[13px] font-semibold truncate">{locationLabel}</span>
                </span>
                <ChevronDown className="w-4 h-4 text-secondary-ink shrink-0" />
              </button>
              <button
                type="button"
                onClick={openAlertSettings}
                title={alertSettingsLabel}
                aria-label={alertSettingsLabel}
                className="ios-press w-11 h-11 rounded-field bg-base-100 border border-base-300/80 flex items-center justify-center text-primary hover:bg-base-200/70 cursor-pointer shrink-0"
              >
                {pushStatus === 'on' ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
              </button>
              </div>

              {/* Language Switcher (TH / EN / 中文) */}
              <LanguageSwitcher />

              {/* 2-Way Day / Night Switcher */}
              <LiquidThemeSwitcher theme={theme} onChange={setTheme} />

              {/* Action Row: Red-Outlined + I Felt This & Sync Button */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFeltReportOpen(true)}
                  className="ios-press flex-1 rounded-field min-h-11 px-3 bg-base-100 border border-brand/60 hover:bg-brand/[0.06] inline-flex items-center justify-center gap-1.5 text-[13px] font-bold text-primary cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>{t('feltThis')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncing}
                  title={t('syncTitle')}
                  aria-label={t('syncTitle')}
                  className="ios-press w-11 h-11 rounded-field bg-base-100 border border-base-300/80 flex items-center justify-center text-primary hover:bg-base-200/70 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* ======================== MOBILE TOP GLASS BAR (< lg) ======================== */}
      <header className="lg:hidden shrink-0 px-3 pt-2.5 pb-1.5 short:pl-[86px] short:pt-1.5 short:pb-0 z-30 bg-base-200/80 backdrop-blur-md">
        {mode === 'simulation' ? (
          <div
            role="status"
            aria-live="polite"
            className="sim-stripe-banner rounded-full px-1.5 py-0.5 flex items-center justify-between gap-1.5 shadow-sm"
          >
            <button
              type="button"
              onClick={() => goTo('monitor', 'live')}
              className="ios-press inline-flex items-center gap-1 min-h-11 px-3 rounded-full bg-base-100 text-base-content border border-warning/35 text-xs font-bold shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
              <span>{pick('ออก', 'Exit', '退出')}</span>
            </button>

            <button
              type="button"
              onClick={() => setLocationPickerOpen(true)}
              className="flex items-center justify-center gap-1.5 min-w-0 flex-1 min-h-11 px-1 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5 tone-watch-text shrink-0" />
              <span className="text-xs font-bold truncate">
                {pick('จำลอง', 'Sim', '模拟')} · {locationLabel}
              </span>
              <ChevronDown className="w-3 h-3 text-secondary-ink shrink-0" />
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSimGuideOpen(true)}
                aria-label={pick('วิธีใช้โหมดจำลอง', 'How to use simulation', '模拟使用指南')}
                title={pick('วิธีใช้โหมดจำลอง', 'How to use simulation', '模拟使用指南')}
                className="ios-press w-11 h-11 rounded-full bg-base-100/90 border border-warning/30 flex items-center justify-center text-base-content cursor-pointer"
              >
                <CircleHelp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  )
                }
                aria-label={themeToggleLabel}
                className="w-11 h-11 rounded-full bg-base-100/80 flex items-center justify-center text-base-content cursor-pointer"
              >
                {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            </div>
          </div>
        ) : (
          <div className="liquid-glass rounded-full pl-3 pr-1.5 py-0.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setLocationPickerOpen(true)}
              className="flex items-center gap-2 min-w-0 min-h-11 cursor-pointer"
            >
              <img src="/favicon.svg" alt="" className="w-6 h-7 shrink-0" />
              <span className="text-xs font-bold truncate">{locationLabel}</span>
              <ChevronDown className="w-3 h-3 text-secondary-ink shrink-0" />
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <LanguageSwitcher compact />
              <button
                type="button"
                onClick={() =>
                  setTheme((t) =>
                    t === 'observatory-light' ? 'observatory-dark' : 'observatory-light'
                  )
                }
                aria-label={themeToggleLabel}
                className="w-11 h-11 rounded-full bg-base-200/80 flex items-center justify-center text-base-content cursor-pointer"
              >
                {theme === 'observatory-light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                aria-label={t('syncTitle')}
                className="w-11 h-11 rounded-full bg-base-200/80 flex items-center justify-center text-base-content cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* ======================== MAIN ZERO-SCROLL WORKSPACE ======================== */}
      <MotionProvider live={mode === 'live'}>
      <main className="short:pl-[76px] flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative z-0 isolate">
        {activeTab !== 'iot' && <MotionBanner onInspect={() => goTo('iot')} />}
        {errorBanner && (
          <div
            role="alert"
            className="mx-3 mt-2 liquid-glass px-3.5 py-1 flex items-center justify-between gap-2 text-xs z-20 shrink-0"
          >
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 tone-critical-text shrink-0" />
              <span>{pick(...errorBanner)}</span>
            </span>
            <button
              type="button"
              onClick={retryAfterError}
              className="btn btn-sm btn-primary rounded-full ml-auto shrink-0 min-h-11"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {pick('ลองใหม่', 'Try again', '重试')}
            </button>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="btn btn-ghost btn-circle w-11 h-11 shrink-0"
              aria-label={pick('ปิดการแจ้งเตือน', 'Dismiss message', '关闭提示')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. LIVE MAP VIEW — ZERO VERTICAL SCROLL (Wide Map + Compact 340px Feed) */}
        {activeTab === 'monitor' && mode === 'live' && (
          <div className="ios-view-enter flex-1 min-h-0 p-2.5 lg:p-3.5 pb-20 short:pb-2.5 lg:pb-3.5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-3 overflow-hidden">
            <h1 className="sr-only">{t('navLive')}</h1>
            {/* Map Column (60% Desktop / Full Mobile when mobileView==='map') */}
            <div
              ref={mapSectionRef}
              className={`min-w-0 min-h-0 h-full relative ${
                mobileView === 'list' ? 'hidden lg:block' : 'block'
              }`}
            >
              <SeismicMap
                quakes={filteredLiveQuakes}
                selectedQuakeId={selectedQuake?.id ?? null}
                prediction={livePrediction}
                userLat={userLat}
                userLon={userLon}
                locationLabel={locationLabel}
                clickMode={mapClickMode}
                onChangeClickMode={setMapClickMode}
                onSelectQuake={(q) => setSelectedQuake(q)}
                onChangeUserLocation={(lat, lon, label) => changeLocation(lat, lon, label ?? 'จุดที่ปักบนแผนที่')}
                onUseGps={handleUseBrowserGps}
                onOpenLocationPicker={() => setLocationPickerOpen(true)}
              />
              {/* Floating iOS Frosted-Glass Live Status & Selected-Quake HUD */}
              <IosLiveHud
                prediction={livePrediction}
                busy={busyPred}
                selectedQuake={selectedQuake}
                locationLabel={locationLabel}
                onChangeLocation={() => setLocationPickerOpen(true)}
                onOpenForecast={() => goTo('forecast', 'live')}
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
                filteredEvents={filteredLiveQuakes}
                filter={quakeFilter}
                onChangeFilter={setQuakeFilter}
                onResetFilter={() => setQuakeFilter(createDefaultQuakeFilter())}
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
                  {t('forecastPageTitle')}
                </h1>
                <p className="text-sm text-secondary-ink mt-0.5">
                  {livePrediction
                    ? pick(
                        `กำลังดูเหตุขนาด ${livePrediction.event.mag.toFixed(1)} ที่ ${eventPlace} (เทียบกับตำแหน่งของคุณที่ ${locationLabel})`,
                        `Viewing M${livePrediction.event.mag.toFixed(1)} at ${eventPlace} (relative to ${locationLabel})`,
                        `当前查看 ${eventPlace} M${livePrediction.event.mag.toFixed(1)} 地震（相对于 ${locationLabel}）`
                      )
                    : pick(
                        `เลือกเหตุแผ่นดินไหวจากแผนที่เพื่อดูแรงสั่นและวิธีรับมือที่ ${locationLabel}`,
                        `Select an earthquake on the map to view shaking & safety guidance at ${locationLabel}`,
                        `在地图上选择一次地震以查看 ${locationLabel} 的震感与应对建议`
                      )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {livePrediction && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertPopupPreview(true);
                      setAlertPopupOpen(true);
                    }}
                    className="ios-press btn min-h-11 rounded-full bg-brand text-white border-0 gap-1.5"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    {t('alertSoundBtn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => goTo('monitor', 'live')}
                  className="ios-press btn min-h-11 rounded-full bg-base-100 border border-base-300/70 gap-1"
                >
                  <MapIcon className="w-3.5 h-3.5 text-primary" />
                  {t('backToMap')}
                </button>
              </div>
            </div>

            {/* 1. Primary Impact Verdict at User's Location */}
            <div ref={heroSectionRef}>
              <HumanStatusHero
                prediction={livePrediction}
                mode="live"
                locationLabel={locationLabel}
                locationPicked={locationPicked}
                selectedEventPlace={selectedQuake?.place ?? null}
                apiOnline={apiOnline !== false}
                lastUpdatedMs={quakesData?.lastSyncedMs ?? null}
                busy={busyPred}
                onChangeLocationClick={() => setLocationPickerOpen(true)}
                onSelectEventClick={() => {
                  goTo('monitor', 'live');
                  setMobileView('list');
                }}
              />
            </div>

            {livePrediction && (
              <>
                {/* 2. Prominent Safety Measures & Action Checklist (มาตรการปฏิบัติตัวตามระดับ MMI) */}
                {(() => {
                  const mmi = livePrediction.siteImpact.estimatedMmi;
                  const level = shakeLevel(mmi);
                  const levelTag =
                    level === 3
                      ? { label: pick('สั่นแรง · ต้องรีบป้องกันตัว', 'Strong Shaking · Take Cover', '强烈震感 · 立即避险'), badge: 'bg-critical/15 text-critical', numBg: 'bg-critical' }
                      : level >= 1
                        ? { label: level === 2 ? pick('สั่นชัดเจน · ควรระวังตัว', 'Noticeable Shaking · Stay Alert', '明显震感 · 注意安全') : pick('สั่นเบา ๆ · ตั้งสติไว้', 'Light Shaking · Stay Calm', '轻微震感 · 保持冷静'), badge: 'bg-watch/16 text-watch', numBg: 'bg-watch' }
                        : { label: pick('ไม่รู้สึกสั่น · ใช้ชีวิตได้ตามปกติ', 'Not Felt · Carry On as Normal', '无震感 · 正常生活'), badge: 'bg-safe/16 text-safe', numBg: 'bg-safe' };

                  const measures: Array<{ code: string; pose: SafetyPose; title: string; desc: string }> =
                    level === 3
                      ? [
                          { code: pick('หมอบ', 'DROP', '趴下'), pose: 'drop', title: pick('หมอบใต้โต๊ะ', 'Drop Under Table', '趴下躲桌下'), desc: pick('บังศีรษะ ห่างกระจกและตู้สูง', 'Protect head, away from glass', '护住头部，远离玻璃与高柜') },
                          { code: pick('งดลิฟต์', 'NO LIFT', '禁电梯'), pose: 'no-elevator', title: pick('ห้ามใช้ลิฟต์', 'Do Not Use Lift', '禁止乘电梯'), desc: pick('ใช้บันไดหนีไฟเท่านั้น', 'Use emergency stairs only', '请使用安全楼梯') },
                          { code: pick('ทางออก', 'EXIT', '出口'), pose: 'evacuate', title: pick('ออกทางหนีไฟ', 'Emergency Exit', '紧急疏散'), desc: pick('หยุดสั่นแล้วรีบออกนอกอาคาร', 'Evacuate once shaking stops', '震动停止后迅速撤离建筑') },
                          { code: pick('จุดรวมพล', 'SAFE ZONE', '集合点'), pose: 'assembly', title: pick('จุดรวมพลที่โล่ง', 'Assembly Point', '开阔集合点'), desc: pick('รอเช็กอาฟเตอร์ช็อกในที่ปลอดภัย', 'Wait in open space for aftershocks', '在开阔安全区域留意余震') },
                        ]
                      : level >= 1
                        ? [
                            { code: pick('ระวัง', 'CAUTION', '注意'), pose: 'stay-away', title: pick('ห่างกระจก/ของแขวน', 'Away From Glass', '远离玻璃悬挂物'), desc: level === 2 ? pick('ตึกสูงอาจรู้สึกโยกชัด', 'Upper floors may sway noticeably', '高层建筑可能有明显晃动') : pick('ตึกสูงอาจโยกเบา ๆ', 'Upper floors may sway lightly', '高层建筑可能轻微晃动') },
                            { code: pick('งดลิฟต์', 'NO LIFT', '禁电梯'), pose: 'no-elevator', title: pick('งดใช้ลิฟต์ชั่วคราว', 'Avoid Elevators', '暂停使用电梯'), desc: pick('รอแรงสั่นสงบก่อนเคลื่อนย้าย', 'Wait until shaking stops', '待震动平息后再移动') },
                            { code: pick('ติดตาม', 'INFO', '关注'), pose: 'monitor', title: pick('เช็กอาฟเตอร์ช็อก', 'Monitor Updates', '关注余震动态'), desc: pick('ติดตามอัปเดต 1–2 วันนี้', 'Watch updates for 24–48 hours', '未来 1–2 天持续关注播报') },
                          ]
                        : [
                            { code: pick('ปกติ', 'NORMAL', '正常'), pose: 'calm', title: pick('ไม่รู้สึกสั่น', 'Not Felt', '无震感'), desc: pick(`ห่าง ${locationLabel} ${Math.round(livePrediction.siteImpact.epicentralDistKm).toLocaleString()} กม.`, `${Math.round(livePrediction.siteImpact.epicentralDistKm).toLocaleString()} km from ${locationLabel}`, `距 ${locationLabel} ${Math.round(livePrediction.siteImpact.epicentralDistKm).toLocaleString()} 公里`) },
                            { code: pick('ระวัง', 'CAUTION', '注意'), pose: 'stay-away', title: pick('ตึกสูงอาจโยกเบา ๆ', 'Light High-Rise Sway', '高层或有轻微晃动'), desc: pick('ตั้งสติ ไม่ต้องตกใจ', 'Stay calm, no structural hazard', '保持冷静，无需恐慌') },
                            { code: pick('ติดตาม', 'INFO', '关注'), pose: 'monitor', title: pick('ติดตามประกาศจริง', 'Official Channels', '关注官方通告'), desc: pick('เช็กจากกรมอุตุฯ / แผนที่สด', 'Follow TMD / USGS live map', '通过官方与实时地图跟进') },
                          ];

                  return (
                    <section className="obs-panel p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="font-bold text-base text-base-content">
                            {pick('วิธีปฏิบัติตัวเบื้องต้น', 'Safety Action Guide', '基本应对指南')}
                          </h2>
                          <p className="text-xs text-secondary-ink">
                            {pick(
                              `เฉพาะตำแหน่งของคุณที่ ${locationLabel} · แรงสั่นโดยประมาณ MMI ${livePrediction.siteImpact.estimatedMmi.toFixed(1)}`,
                              `Tailored for ${locationLabel} · Estimated MMI ${livePrediction.siteImpact.estimatedMmi.toFixed(1)}`,
                              `针对 ${locationLabel} · 预估烈度 MMI ${livePrediction.siteImpact.estimatedMmi.toFixed(1)}`
                            )}
                          </p>
                        </div>
                        <span className={`text-xs font-bold px-3 py-1 rounded-full ${levelTag.badge}`}>
                          {levelTag.label}
                        </span>
                      </div>
                      <div className={`grid grid-cols-1 ${measures.length === 4 ? 'sm:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'} divide-y md:divide-y-0 md:divide-x divide-base-300/60 pt-1`}>
                        {measures.map((m) => (
                          <UniversalSignTile
                            key={m.code}
                            pose={m.pose}
                            code={m.code}
                            label={m.title}
                            sublabel={m.desc}
                          />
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
                        {t('willAftershockTitle')}
                      </h2>
                      <p className="text-xs text-secondary-ink">
                        {pick(
                          `โอกาสเกิดแถวจุดเดิม (${eventPlace}) · ดูทีละช่วงเวลา ไม่ต้องเอาเลขมาบวกกัน`,
                          `Probability near epicenter (${eventPlace}) · Read each window separately`,
                          `震中附近 (${eventPlace}) 发生概率 · 各时段独立估算，请勿相加`
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-base-300/60 pt-1">
                    {livePrediction.windows.map((w) => {
                      const rawPct = w.probabilities.m4 * 100;
                      const pctLabel =
                        rawPct === 0
                          ? '0%'
                          : rawPct < 1
                            ? `${rawPct.toFixed(1)}%`
                            : `${Math.round(rawPct)}%`;
                      const winLabel =
                        lang === 'en'
                          ? w.windowLabel
                          : lang === 'zh'
                            ? w.windowLabel.replace('h', ' 小时').replace('d', ' 天')
                            : (WINDOW_SHORT_THAI[w.windowLabel] ?? w.windowLabel);
                      const tone = describeAftershockChance(w.probabilities.m4, null, lang).tone;
                      return (
                        <div key={w.windowLabel} className="py-2.5 sm:py-1 sm:px-4 first:sm:pl-0 last:sm:pr-0 space-y-1.5">
                          <div className="text-xs text-secondary-ink font-medium">
                            {winLabel}
                          </div>
                          <div className="font-data text-2xl font-bold text-base-content leading-none tabular-nums">
                            {pctLabel}
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-base-300 overflow-hidden">
                            <div
                              className={`h-full rounded-full tone-${tone}-bar`}
                              style={{ width: `${Math.min(100, Math.max(4, rawPct))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

              </>
            )}

            {/* 4. Alerts on this device; shown even before an event is chosen */}
            <PushAlertCard locationLabel={locationLabel} lat={userLat} lon={userLon} />

            {livePrediction && (
              <>
                {/* 5. LINE Alert Notification Card */}
                <LineAlertCard locationLabel={locationLabel} lat={userLat} lon={userLon} prediction={livePrediction} />

                {/* 6. Deep Analytics: Wave Impact (Left/Top priority) + Aftershock Trends */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                  <WaveImpactPanel prediction={livePrediction} />
                  <PageBoundary><Suspense fallback={<PageSkeleton />}>
                    <AftershockPanel prediction={livePrediction} />
                  </Suspense></PageBoundary>
                </div>
              </>
            )}
          </div>
        )}

        {/* 3. SIMULATION SUB-PAGE — ZERO-SCROLL ON BOTH DESKTOP & MOBILE */}
        {activeTab === 'monitor' && mode === 'simulation' && (
          <div className="ios-view-enter flex-1 min-h-0 flex flex-col gap-2 p-2.5 lg:p-3.5 pb-20 short:pb-2.5 lg:pb-3.5 overflow-hidden">
            <h1 className="sr-only">{t('navSim')}</h1>

            {/* Main Wide-Map + Right Panel on Desktop / Floating Zero-Scroll Sheet on Mobile */}
            <div
              className={`flex-1 min-h-0 grid grid-cols-1 gap-3 overflow-hidden ${
                simPanelOpen ? 'lg:grid-cols-[minmax(0,1fr)_336px]' : 'lg:grid-cols-1'
              }`}
            >
              {/* Left: Wide Simulation Map + Wave Playback (100% full-height on mobile, zero scroll!) */}
              <div className="min-w-0 min-h-0 h-full relative">
                <SeismicMap
                  toolbarExtra={
                    <>
                      {/* Desktop: compact simulation status + exit + guide icon tucked cleanly into the map toolbar */}
                      <div className="hidden lg:flex items-center gap-1.5 ml-auto shrink-0">
                        <div
                          role="status"
                          aria-live="polite"
                          className="sim-stripe-banner rounded-full pl-2.5 pr-1 py-0.5 inline-flex items-center gap-1.5"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 tone-watch-text shrink-0" />
                          <span className="text-xs font-bold whitespace-nowrap">
                            {pick('โหมดจำลอง', 'Simulation', '模拟模式')}
                          </span>
                          <button
                            type="button"
                            onClick={() => goTo('monitor', 'live')}
                            className="ios-press inline-flex items-center gap-0.5 px-2.5 h-9 rounded-full bg-base-100 hover:bg-base-200 text-base-content border border-warning/35 text-xs font-bold cursor-pointer whitespace-nowrap"
                          >
                            <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                            <span>{pick('ออก', 'Exit', '退出')}</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSimGuideOpen(true)}
                          aria-label={pick('วิธีใช้โหมดจำลอง', 'How to use simulation', '模拟使用指南')}
                          title={pick('วิธีใช้โหมดจำลอง', 'How to use simulation', '模拟使用指南')}
                          className="ios-press w-11 h-11 rounded-full bg-base-100 hover:bg-base-200 border border-base-300 flex items-center justify-center text-base-content cursor-pointer shrink-0"
                        >
                          <CircleHelp className="w-4 h-4" />
                        </button>

                        {!simPanelOpen && (
                          <button
                            type="button"
                            onClick={() => {
                              setSimPanelOpen(true);
                              window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
                            }}
                            className="ios-press rounded-full px-3.5 min-h-11 text-xs font-bold bg-brand text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>{pick('เปิดแผงจำลอง', 'Open Panel', '打开面板')}</span>
                          </button>
                        )}
                      </div>

                      {/* Mobile: toggle floating inspector sheet */}
                      <button
                        type="button"
                        aria-expanded={simPanelOpen}
                        onClick={() => {
                          setSimPanelOpen((prev) => !prev);
                          window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
                        }}
                        className={`lg:hidden ios-press shrink-0 ml-auto rounded-full px-3 min-h-11 text-xs font-bold shadow-sm inline-flex items-center gap-1 cursor-pointer border whitespace-nowrap ${
                          simPanelOpen
                            ? 'bg-brand text-white border-brand'
                            : 'bg-base-100 text-base-content border-base-300/80 hover:bg-base-200'
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>
                          {simInspectorTab === 'params'
                            ? pick('ปรับค่า', 'Settings', '参数')
                            : simInspectorTab === 'timeline'
                              ? pick('ไทม์ไลน์', 'Timeline', '时间轴')
                              : pick('ผลประเมิน', 'Verdict', '评估')}
                        </span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${simPanelOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </>
                  }
                  quakes={quakesData?.events ?? []}
                  selectedQuakeId={selectedQuake?.id ?? null}
                  prediction={simPrediction}
                  userLat={userLat}
                  userLon={userLon}
                  locationLabel={locationLabel}
                  clickMode={mapClickMode}
                  onChangeClickMode={setMapClickMode}
                  simulatedAftershocks={simulatedAftershocks}
                  activeSimAftershockId={activeSimAftershockId}
                  onSelectQuake={(q) => setSelectedQuake(q)}
                  onChangeUserLocation={(lat, lon, label) => changeLocation(lat, lon, label ?? 'จุดที่ปักบนแผนที่')}
                  onPickSimEpicenter={handlePickSimEpicenter}
                  onUseGps={handleUseBrowserGps}
                  onOpenLocationPicker={() => setLocationPickerOpen(true)}
                />
              </div>

              {/* Right (Collapsible 344px): Clean 3-Tab Inspector (No 6-page carousel!) */}
              {simPanelOpen && (() => {
                const base = SIMULATION_PRESETS[0].values;
                const isEdited =
                  Math.abs(simValues.mag - base.mag) > 0.05 ||
                  Math.abs(simValues.depth - base.depth) > 0.5 ||
                  simValues.regime !== base.regime ||
                  Math.abs(simValues.lat - base.lat) > 0.01 ||
                  Math.abs(simValues.lon - base.lon) > 0.01 ||
                  Math.abs(simValues.vpKmPerSec - base.vpKmPerSec) > 0.01 ||
                  Math.abs(simValues.vsKmPerSec - base.vsKmPerSec) > 0.01 ||
                  simValues.injectedAftershocks.length !== base.injectedAftershocks.length;

                return (
              <>
                {/* Mobile click-outside backdrop so the sheet floats cleanly over the map */}
                <div
                  aria-hidden="true"
                  onMouseDown={() => setSimPanelOpen(false)}
                  className="lg:hidden fixed inset-0 z-30 bg-black/30 backdrop-blur-[2px]"
                />
                <div className="fixed inset-x-2.5 bottom-[96px] short:bottom-2 short:left-[84px] z-40 lg:static lg:inset-auto lg:z-auto min-w-0 lg:min-h-0 lg:h-full flex flex-col gap-1.5 lg:gap-2 overflow-hidden">
                {/* Panel header: inline 3-tab switcher + clean close button (shared by Desktop & Mobile) */}
                <div className="obs-panel px-2 py-1.5 flex items-center gap-1.5 shrink-0 shadow-md lg:shadow-none">
                  <div className="ios-segmented flex-1" role="tablist" aria-label={pick('เลือกหน้าแผงจำลอง', 'Simulation panel tabs', '模拟面板标签')}>
                    {(
                      [
                        { key: 'params' as const, label: pick('ปรับค่า', 'Settings', '参数') },
                        { key: 'timeline' as const, label: pick('ไทม์ไลน์', 'Timeline', '时间轴') },
                        { key: 'verdict' as const, label: pick('ผลประเมิน', 'Verdict', '评估') },
                      ] as const
                    ).map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={simInspectorTab === key}
                        data-active={simInspectorTab === key}
                        onClick={() => setSimInspectorTab(key)}
                        className="ios-segmented-item flex-1 text-xs font-semibold min-h-11"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label={pick('ปิดแผงจำลอง', 'Close panel', '关闭面板')}
                    onClick={() => {
                      setSimPanelOpen(false);
                      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
                    }}
                    className="w-11 h-11 rounded-full bg-base-200/80 hover:bg-base-300/70 flex items-center justify-center text-base-content shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Active Inspector Content */}
                <div key={simInspectorTab} className="ios-view-enter h-[65dvh] short:h-[70dvh] lg:h-auto lg:flex-1 min-h-0 overflow-y-auto lg:max-h-none thin-scroll">
                  {simInspectorTab === 'params' && (
                    <SimulationParamsPanel
                      values={simValues}
                      validationErrors={simValidation.errors}
                      busy={busyPred}
                      edited={isEdited}
                      onChange={setSimValues}
                      onRun={executeSimulation}
                      onSelectPreset={(presetValues) => {
                        setTimelinePlaying(false);
                        setSimulatedAftershocks([]);
                        setActiveSimAftershockId(null);
                        setSimValues(presetValues);
                        void executeSimulation(presetValues);
                      }}
                      onResetDefault={() => {
                        const reset = SIMULATION_PRESETS[0].values;
                        setTimelinePlaying(false);
                        setSimulatedAftershocks([]);
                        setActiveSimAftershockId(null);
                        setSimValues(reset);
                        void executeSimulation(reset);
                      }}
                    />
                  )}
                  {simInspectorTab === 'timeline' && (
                    <section className="obs-panel p-4 min-h-full flex flex-col gap-3.5">
                      <div>
                        <h3 className="font-extrabold text-[15px] text-base-content leading-snug">
                          {pick('เล่นลำดับเหตุ · เวลาหลังเหตุหลัก (0–24 ชม.)', 'Sequence Playback · Hours After Mainshock (0–24h)', '序列播放 · 主震后时间 (0–24h)')}
                        </h3>
                        <p className="text-xs text-secondary-ink mt-0.5">
                          {pick(
                            'ชุดสุ่มครอบคลุม 48 ชม. แต่ดูจุดประเมินทีละช่วงถึง 24 ชม.',
                            'Generated shocks span 48h; checkpoints cover 0–24h.',
                            '生成序列覆盖 48 小时，评估时间点为 0–24 小时。'
                          )}
                        </p>
                      </div>

                      {simulatedAftershocks.length === 0 && (
                        <div className="rounded-xl bg-warning/12 border border-warning/30 px-3 py-2 text-xs font-medium text-base-content">
                          {pick(
                            'ขั้นตอนแรก: กด "สุ่มชุดใหม่" ด้านล่างเพื่อสร้างลูกอาฟเตอร์ช็อกก่อนกดเล่น',
                            'First step: press "Generate" below to create aftershocks before pressing Play.',
                            '第一步：请先点击下方“重新生成”创建余震序列，再点击播放。'
                          )}
                        </div>
                      )}

                      {/* 3 Action Buttons Fit Cleanly */}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={handleToggleTimeline}
                          disabled={simulatedAftershocks.length === 0}
                          title={
                            simulatedAftershocks.length === 0
                              ? pick('กดสุ่มชุดใหม่ก่อนเล่นลำดับเหตุ', 'Generate a sequence first', '请先生成余震序列')
                              : undefined
                          }
                          className="ios-press btn btn-sm btn-primary rounded-xl text-[13px] font-bold h-11 disabled:opacity-45"
                        >
                          {timelinePlaying ? (
                            <>
                              <Pause className="w-4 h-4" />
                              {pick('หยุด', 'Pause', '暂停')}
                            </>
                          ) : (
                            <>
                              <Play className="w-4 h-4" />
                              {pick('เล่น', 'Play', '播放')}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleGenerateAftershocks}
                          className="ios-press btn btn-sm btn-outline border-base-300 rounded-xl text-[13px] font-bold h-11"
                        >
                          {pick('สุ่มชุดใหม่', 'Generate', '重新生成')}
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAftershocks}
                          disabled={simulatedAftershocks.length === 0}
                          className="ios-press btn btn-sm btn-ghost border border-base-300 rounded-xl text-[13px] font-bold h-11"
                        >
                          {pick('ล้าง', 'Clear', '清除')}
                        </button>
                      </div>

                      {/* 3x3 Checkpoint Grid — Zero Horizontal Overflow */}
                      <div className="grid grid-cols-3 gap-2 flex-1 min-h-0">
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
                              className={`ios-press min-h-11 px-2 rounded-xl text-[13.5px] font-bold text-center border cursor-pointer flex items-center justify-center ${
                                active
                                  ? 'bg-brand text-white border-primary shadow-sm'
                                  : 'bg-base-200/70 text-base-content border-transparent hover:bg-base-200'
                              }`}
                            >
                              {timeLabel(h, lang)}
                            </button>
                          );
                        })}
                      </div>

                      {/* Simulated Aftershocks List (Wrapped Cleanly) */}
                      <div className="mt-auto pt-2.5 border-t border-base-300/70 space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-secondary-ink">
                          <span>{pick('ลูกอาฟเตอร์ช็อกจำลอง', 'Simulated aftershocks', '模拟余震')} ({simulatedAftershocks.length})</span>
                          <span>{pick('แตะเพื่อปล่อยคลื่น', 'Tap to play waves', '点击播放地震波')}</span>
                        </div>
                        {simulatedAftershocks.length === 0 ? (
                          <p className="text-[12.5px] font-medium text-secondary-ink bg-base-200/60 rounded-xl p-3 text-center">
                            {pick('ยังไม่มีลูกจำลอง กดปุ่ม "สุ่มชุดใหม่" ด้านบนได้เลย', 'None yet. Press "Generate" above.', '暂无模拟余震，请点击上方“重新生成”。')}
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
                                  className={`ios-press px-3 min-h-11 rounded-full font-data text-xs font-bold border cursor-pointer ${
                                    active
                                      ? 'bg-brand text-white border-brand'
                                      : 'bg-base-200/80 text-base-content border-base-300/70 hover:bg-base-200'
                                  }`}
                                >
                                  #{item.index} M{item.mag.toFixed(1)} (+{item.hoursAfterMainshock.toFixed(1)}{pick(' ชม.', 'h', 'h')})
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                  {simInspectorTab === 'verdict' && (
                    <section className="obs-panel p-4 min-h-full flex flex-col gap-3">
                      {simPrediction ? (() => {
                        const mmi = simPrediction.siteImpact.estimatedMmi;
                        const shaking = describeShaking(mmi, lang);
                        const probPct = Math.round(primaryAftershockProb(simPrediction) * 1000) / 10;
                        const level = shakeLevel(mmi);
                        const isEmergency = level === 3;
                        const probLevel =
                          probPct >= 50
                            ? {
                                bar: 'bg-critical',
                                text: 'text-critical',
                                bg: 'bg-critical/8 border-critical/25',
                                label: pick('ความน่าจะเป็นสูง', 'High probability', '高概率'),
                              }
                            : probPct >= 15
                              ? {
                                  bar: 'bg-watch',
                                  text: 'text-watch',
                                  bg: 'bg-watch/8 border-watch/25',
                                  label: pick('เฝ้าระวังปานกลาง', 'Moderate watch', '中等关注'),
                                }
                              : {
                                  bar: 'bg-safe',
                                  text: 'text-safe',
                                  bg: 'bg-safe/8 border-safe/25',
                                  label: pick('ความน่าจะเป็นต่ำ', 'Low probability', '低概率'),
                                };
                        const statusTone = isEmergency
                          ? { dot: 'bg-critical', badge: 'bg-critical/12 text-critical', label: shaking.shortLabel }
                          : level >= 1
                            ? { dot: 'bg-watch', badge: 'bg-watch/12 text-watch', label: shaking.shortLabel }
                            : { dot: 'bg-safe', badge: 'bg-safe/12 text-safe', label: shaking.shortLabel };

                        const humanImpact =
                          mmi >= 7.0
                            ? { short: pick('ยืนไม่อยู่ · เสี่ยงอาคารพัง', 'Cannot stand · Structural risk', '无法站立 · 建筑受损风险'), body: pick('ยืนไม่ได้ กระจกแตก ของหล่นหนัก รีบหมอบทันที', 'Impossible to stand, broken glass, heavy falling items. Drop now.', '无法站立、玻璃碎裂、重物坠落，请立即趴下避险。'), pose: 'drop' as SafetyPose }
                            : mmi >= 6.0
                              ? { short: pick('ทรงตัวลำบาก · ตู้ขยับ', 'Hard to walk · Furniture shifts', '行走困难 · 家具移位'), body: pick('เดินลำบาก เฟอร์นิเจอร์ขยับ ผนังเก่าอาจร้าว', 'Difficult to walk, heavy furniture moves, older walls may crack.', '行走困难，重型家具移位，老旧墙体可能出现裂缝。'), pose: 'drop' as SafetyPose }
                              : mmi >= 5.0
                                ? { short: pick('ของบนชั้นหล่น', 'Items fall off shelves', '架上物品掉落'), body: pick('สั่นแรง ของชิ้นเล็กล้ม ประตูแกว่ง คนหลับตื่น', 'Strong shaking, small items topple, doors swing, wakes sleepers.', '震感强烈，小物件倾倒，门窗晃动，熟睡者会被惊醒。'), pose: 'cover' as SafetyPose }
                                : mmi >= 4.0
                                  ? { short: pick('หน้าต่าง/จานสั่นดัง', 'Windows & dishes rattle', '门窗器皿作响'), body: pick('รู้สึกชัดในอาคาร หน้าต่าง-จานกระทบกัน ของแขวนแกว่ง', 'Felt clearly indoors, windows and dishes rattle, hanging lights swing.', '室内震感明显，门窗器皿碰撞作响，吊灯摇摆。'), pose: 'stay-away' as SafetyPose }
                                  : level >= 1
                                    ? { short: pick('โยกเบา ๆ คล้ายรถบรรทุก', 'Light sway like a truck', '类似卡车经过的轻晃'), body: pick('ตึกสูงรู้สึกโยกเบา ๆ โคมไฟแกว่ง ไม่มีของเสียหาย', 'Upper floors feel gentle sway, light fixtures swing, no damage.', '高层建筑感到轻微摇晃，灯具微摆，无物品损坏。'), pose: 'stay-away' as SafetyPose }
                                    : { short: pick('แทบไม่รู้สึก', 'Not felt', '几乎无震感'), body: pick('ไม่กระทบอาคารหรือสิ่งของรอบตัว ใช้ชีวิตได้ตามปกติ', 'No impact expected on buildings or objects around you.', '对周围建筑和物品无影响，可正常生活。'), pose: 'calm' as SafetyPose };

                        return (
                          <>
                            {/* 1. Compact Header: Location + Status + Change */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold shrink-0 ${statusTone.badge}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${statusTone.dot}`} />
                                  {statusTone.label}
                                </span>
                                <span className="text-xs font-semibold text-secondary-ink truncate">
                                  {locationLabel} · {pick('จำลอง', 'Sim', '模拟')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setLocationPickerOpen(true)}
                                className="text-xs font-bold text-primary hover:underline cursor-pointer shrink-0 min-h-11 px-2 -my-3 -mr-2"
                              >
                                {pick('เปลี่ยนพื้นที่', 'Change', '切换位置')}
                              </button>
                            </div>

                            {/* 2. Primary Headline */}
                            <h3 className="text-lg font-extrabold text-base-content leading-snug tracking-tight">
                              {shaking.headline}
                            </h3>

                            {/* 3. Primary Metrics Grid (Flat, high-contrast scientific layout) */}
                            <div className="grid grid-cols-2 gap-2">
                              <div className="rounded-2xl bg-base-200/70 p-3 flex flex-col justify-between">
                                <span className="text-xs font-semibold text-secondary-ink">
                                  {pick('ระดับแรงสั่น (MMI)', 'Shaking (MMI)', '预估烈度')}
                                </span>
                                <div className="flex items-baseline gap-2 mt-1">
                                  <span className="font-data text-2xl font-extrabold text-base-content tabular-nums leading-none">
                                    {mmi.toFixed(1)}
                                  </span>
                                  <span className="font-data text-xs font-bold text-secondary-ink tabular-nums">
                                    M{simPrediction.event.mag.toFixed(1)}
                                  </span>
                                </div>
                                <span className="text-xs font-medium text-secondary-ink mt-1 leading-tight">
                                  {humanImpact.short}
                                </span>
                              </div>
                              <div className="rounded-2xl bg-base-200/70 p-3 flex flex-col justify-between">
                                <span className="text-xs font-semibold text-secondary-ink">
                                  {pick('ระยะห่าง / ความลึก', 'Dist / Depth', '震中距 / 深度')}
                                </span>
                                <div className="font-data text-xl font-extrabold text-base-content mt-1 tabular-nums leading-none">
                                  {Math.round(simPrediction.siteImpact.epicentralDistKm)}
                                  <span className="text-xs font-semibold text-secondary-ink ml-1">{pick('กม.', 'km', 'km')}</span>
                                </div>
                                <span className="font-data text-xs font-medium text-secondary-ink mt-1 tabular-nums leading-tight">
                                  {pick(`ลึก ${Math.round(simPrediction.event.depth)} กม.`, `Depth ${Math.round(simPrediction.event.depth)} km`, `深度 ${Math.round(simPrediction.event.depth)} km`)}
                                </span>
                              </div>
                            </div>

                            {/* 4. Hero Highlight: Aftershock Probability + Risk Meter */}
                            <div className={`rounded-2xl border p-3.5 space-y-2.5 ${probLevel.bg}`}>
                              <div className="flex items-end justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-base-content leading-tight">
                                    {pick('โอกาสเกิดอาฟเตอร์ช็อก M≥4', 'M≥4 Aftershock Probability', 'M≥4 余震概率')}
                                  </div>
                                  <div className="text-xs font-medium text-secondary-ink mt-0.5">
                                    {(simPrediction.mlComparison.watch ? pick('ภายใน 48 ชั่วโมงข้างหน้า', 'Within the next 48 hours', '未来 48 小时内') : pick('ภายใน 24 ชั่วโมงข้างหน้า', 'Within the next 24 hours', '未来 24 小时内'))} · {probLevel.label}
                                  </div>
                                </div>
                                <div className={`font-data text-3xl font-extrabold tabular-nums leading-none tracking-tight transition-colors duration-300 ${probLevel.text}`}>
                                  {probPct.toFixed(1)}<span className="text-base font-bold ml-0.5">%</span>
                                </div>
                              </div>
                              <div
                                role="progressbar"
                                aria-valuenow={Math.round(probPct)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={pick('โอกาสเกิดอาฟเตอร์ช็อก M≥4', 'M≥4 aftershock probability', 'M≥4 余震概率')}
                                className="w-full h-2.5 rounded-full bg-base-100/90 overflow-hidden"
                              >
                                <div
                                  className={`h-full rounded-full transition-[width,background-color] duration-500 ease-out ${probLevel.bar}`}
                                  style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
                                />
                              </div>
                            </div>

                            {/* 5. Impact Assessment */}
                            <div className="flex items-start gap-3 pt-1">
                              <SafetyPictogram pose={humanImpact.pose} className="w-14 h-14 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="text-[13.5px] font-extrabold text-base-content leading-snug">
                                  {t('humanImpactTitle')}
                                </div>
                                <p className="text-xs font-medium text-secondary-ink mt-0.5 leading-relaxed">
                                  {humanImpact.body}
                                </p>
                              </div>
                            </div>

                            {/* 6. 3-Sign Universal Signage Strip */}
                            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-base-200/50 py-2.5 px-2">
                              {(level === 3
                                ? [
                                    { pose: 'drop' as SafetyPose, label: pick('หมอบใต้โต๊ะ', 'Drop', '趴下避险') },
                                    { pose: 'no-elevator' as SafetyPose, label: pick('ห้ามใช้ลิฟต์', 'No Lift', '禁乘电梯') },
                                    { pose: 'evacuate' as SafetyPose, label: pick('ทางหนีไฟ', 'Exit', '安全出口') },
                                  ]
                                : level >= 1
                                  ? [
                                      { pose: 'stay-away' as SafetyPose, label: pick('ห่างกระจก', 'Away Glass', '远离玻璃') },
                                      { pose: 'no-elevator' as SafetyPose, label: pick('งดใช้ลิฟต์', 'No Lift', '暂停电梯') },
                                      { pose: 'monitor' as SafetyPose, label: pick('เช็กประกาศ', 'Updates', '关注通告') },
                                    ]
                                  : [
                                      { pose: 'calm' as SafetyPose, label: pick('ปกติ', 'Normal', '正常') },
                                      { pose: 'assembly' as SafetyPose, label: pick('จุดรวมพล', 'Assembly', '集合点') },
                                      { pose: 'monitor' as SafetyPose, label: pick('ติดตามข่าว', 'Monitor', '持续关注') },
                                    ]
                              ).map((s) => (
                                <div
                                  key={s.label}
                                  className="flex flex-col items-center text-center gap-1"
                                >
                                  <SafetyPictogram pose={s.pose} className="w-10 h-10" />
                                  <span className="text-xs font-bold text-base-content leading-tight">
                                    {s.label}
                                  </span>
                                </div>
                              ))}
                            </div>

                            {simPrediction.siteImpact.inBangkokBasin && (
                              <div className="rounded-xl bg-watch/10 border border-watch/25 px-3 py-2 text-xs font-medium text-base-content">
                                {pick(
                                  'พื้นที่แอ่งดินอ่อนกรุงเทพฯ อาจรู้สึกโยกบนตึกสูงมากกว่าพื้นดินปกติ',
                                  'Bangkok soft-soil basin may amplify swaying on upper floors.',
                                  '曼谷软土盆地可能会放大高层建筑的晃动感。'
                                )}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setAlertPopupPreview(true);
                                setAlertPopupOpen(true);
                              }}
                              className={`ios-press mt-auto w-full py-3 px-4 rounded-2xl text-[13.5px] font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                                isEmergency
                                  ? 'bg-brand text-white'
                                  : 'bg-base-content text-base-100 hover:opacity-90'
                              }`}
                            >
                              <BellRing className="w-4 h-4" />
                              {t('openAlertPopup')}
                            </button>
                          </>
                        );
                      })() : (
                        <p className="text-xs text-secondary-ink text-center py-6">
                          {pick(
                            'กด "คำนวณผลใหม่" ในแท็บปรับค่า เพื่อดูผลประเมินพื้นที่',
                            'Press "Recalculate" in Settings to view the site verdict',
                            '请在“参数”标签点击“重新计算”查看评估结果'
                          )}
                        </p>
                      )}
                    </section>
                  )}
                </div>
                </div>
              </>
                );
              })()}
            </div>
          </div>
        )}

        {/* 4. IoT SUB-PAGE */}
        {activeTab === 'iot' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-28 lg:pb-6 space-y-4">
            <PageBoundary><Suspense fallback={<PageSkeleton />}>
            <VirtualIoTPanel
              iotStatus={iotStatus}
              prediction={simPrediction}
              mode={mode}
              userLat={userLat}
              userLon={userLon}
              onRefreshIoT={mode === 'simulation' ? () => void executeSimulation() : refresh}
              onExitSimulation={() => goTo('monitor', 'live')}
            />
            </Suspense></PageBoundary>
            <div className="max-w-[1280px] mx-auto">
              <LineAlertCard locationLabel={locationLabel} lat={userLat} lon={userLon} prediction={livePrediction} />
            </div>
          </div>
        )}

        {/* 5. BACK-TEST SUB-PAGE */}
        {activeTab === 'backtest' && (
          <div className="ios-view-enter flex-1 min-h-0 overflow-y-auto thin-scroll p-3.5 lg:p-6 pb-28 lg:pb-6">
            <PageBoundary><Suspense fallback={<PageSkeleton />}>
              <BacktestView metrics={backtest} failed={backtestFailed} onRetry={loadBacktest} />
            </Suspense></PageBoundary>
          </div>
        )}
      </main>
      </MotionProvider>

      {/* Bottom scrim on mobile so scrolled cards fade cleanly behind the floating pill nav */}
      <div
        aria-hidden="true"
        className="lg:hidden short:hidden pointer-events-none fixed inset-x-0 bottom-0 h-24 z-20 bg-gradient-to-t from-[var(--ios-bg)] via-[var(--ios-bg)]/85 to-transparent"
      />

      {/* ======================== MOBILE FLOATING LIQUID GLASS TAB BAR (< lg) ======================== */}
      <nav
        aria-label={pick('เมนูหลัก', 'Main menu', '主菜单')}
        className="lg:hidden fixed bottom-2.5 inset-x-3 z-30 liquid-glass px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] short:inset-y-1.5 short:left-1.5 short:right-auto short:w-[72px] short:px-1"
      >
        <div className="grid grid-cols-5 items-center gap-1 short:grid-cols-1 short:h-full short:content-evenly">
          <button
            type="button"
            onClick={() => {
              goTo('monitor', 'live');
              setMobileView('map');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-11 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'monitor' && mode === 'live' && mobileView === 'map'
                ? 'bg-primary/10 text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <MapIcon className="w-[18px] h-[18px]" />
            <span>{t('mobileMap')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              goTo('monitor', 'live');
              setMobileView('list');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-11 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'monitor' && mode === 'live' && mobileView === 'list'
                ? 'bg-primary/10 text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <List className="w-[18px] h-[18px]" />
            <span>{t('mobileList')}</span>
          </button>

          <div className="flex flex-col items-center -mt-5 short:mt-0">
            <button
              type="button"
              onClick={() => setFeltReportOpen(true)}
              aria-label={t('feltThis')}
              className="w-11 h-11 rounded-full bg-brand text-white flex items-center justify-center ring-4 ring-base-100 active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>
            <span className="text-xs font-bold text-critical leading-tight mt-0.5 whitespace-nowrap">
              {pick('รู้สึกสั่น', 'Felt', '震感')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => goTo('forecast', 'live')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-11 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'forecast' ? 'bg-primary/10 text-primary' : 'text-secondary-ink'
            }`}
          >
            <TrendingUp className="w-[18px] h-[18px]" />
            <span>{t('mobileForecast')}</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-11 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
              moreMenuOpen || activeTab === 'iot' || activeTab === 'backtest' || mode === 'simulation'
                ? 'bg-primary/10 text-primary'
                : 'text-secondary-ink'
            }`}
          >
            <LayoutGrid className="w-[18px] h-[18px]" />
            <span>{t('mobileMore')}</span>
          </button>
        </div>
      </nav>

      {/* ======================== MOBILE "MORE" iOS BENTO SHEET ======================== */}
      {moreMenuOpen && (
        <div
          ref={moreSheetRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="more-sheet-title"
          className="ios-backdrop-enter lg:hidden fixed inset-0 z-50 bg-black/35 backdrop-blur-[4px] flex items-end px-3 pt-3 pb-[96px] short:pb-3 short:pl-[84px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMoreMenuOpen(false);
          }}
        >
          <div className="ios-sheet-enter obs-panel w-full max-h-[calc(100dvh-116px)] overflow-y-auto thin-scroll p-4 space-y-3 shadow-xl">
            {/* iOS Sheet Grabber + Header */}
            <div className="w-10 h-1 rounded-full bg-base-content/20 mx-auto -mt-1" aria-hidden="true" />
            <div className="flex items-center justify-between px-0.5">
              <span id="more-sheet-title" className="font-bold text-base tracking-[-0.02em] text-base-content">
                {pick('เมนูเพิ่มเติม', 'More Tools', '更多工具')}
              </span>
              <button
                type="button"
                aria-label={pick('ปิด', 'Close', '关闭')}
                onClick={() => setMoreMenuOpen(false)}
                className="ios-press w-11 h-11 rounded-full bg-base-200/80 hover:bg-base-200 flex items-center justify-center text-secondary-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Column Apple Bento Grid: 1 Hero Wide Tile + 2 Square Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              {/* Hero Tile (Full Width): Simulation Mode */}
              <button
                type="button"
                onClick={() => goTo('monitor', 'simulation')}
                className={`ios-press col-span-2 text-left p-3.5 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  mode === 'simulation'
                    ? 'bg-primary/12 border-primary/40 ring-1 ring-primary/25'
                    : 'bg-base-200/65 hover:bg-base-200 border-base-300/60'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="icon-tile">
                    <FlaskConical className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-base-content truncate">{t('navSim')}</div>
                    <div className="text-xs text-secondary-ink truncate">
                      {pick('ทดลองปรับขนาด ลึก และดูคลื่น P/S', 'Test magnitude, depth & P/S waves', '模拟震级、深度与 P/S 波')}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-secondary-ink shrink-0" />
              </button>

              {/* Full-width row: alerts on this device */}
              <button
                type="button"
                onClick={openAlertSettings}
                className="ios-press col-span-2 text-left p-3.5 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-colors bg-base-200/65 hover:bg-base-200 border-base-300/60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="icon-tile">
                    {pushStatus === 'on' ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-base-content truncate">{alertSettingsLabel}</div>
                    <div className="text-xs text-secondary-ink truncate">
                      {pick('เด้งเตือนบนเครื่องนี้แม้ปิดเว็บ', 'Alerts on this device, even with the site closed', '关闭网站后仍可在此设备收到通知')}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-secondary-ink shrink-0" />
              </button>

              {/* Square Tile Left: IoT ESP32 */}
              <button
                type="button"
                onClick={() => goTo('iot')}
                className={`ios-press text-left p-3.5 rounded-2xl border flex flex-col justify-between gap-3 min-h-[112px] cursor-pointer transition-colors ${
                  activeTab === 'iot'
                    ? 'bg-primary/12 border-primary/40 ring-1 ring-primary/25'
                    : 'bg-base-200/65 hover:bg-base-200 border-base-300/60'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="icon-tile">
                    <Cpu className="w-5 h-5" />
                  </span>
                  <ChevronRight className="w-4 h-4 text-secondary-ink" />
                </div>
                <div>
                  <div className="font-bold text-[13.5px] text-base-content leading-tight">{t('navIot')}</div>
                  <div className="text-xs text-secondary-ink mt-0.5 truncate">
                    {pick('ESP32 3D · เซนเซอร์', 'ESP32 3D · Sensor', 'ESP32 3D · 传感器')}
                  </div>
                </div>
              </button>

              {/* Square Tile Right: Model Accuracy */}
              <button
                type="button"
                onClick={() => goTo('backtest')}
                className={`ios-press text-left p-3.5 rounded-2xl border flex flex-col justify-between gap-3 min-h-[112px] cursor-pointer transition-colors ${
                  activeTab === 'backtest'
                    ? 'bg-primary/12 border-primary/40 ring-1 ring-primary/25'
                    : 'bg-base-200/65 hover:bg-base-200 border-base-300/60'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="icon-tile">
                    <BarChart3 className="w-5 h-5" />
                  </span>
                  <ChevronRight className="w-4 h-4 text-secondary-ink" />
                </div>
                <div>
                  <div className="font-bold text-[13.5px] text-base-content leading-tight">{t('navBacktest')}</div>
                  <div className="text-xs text-secondary-ink mt-0.5 truncate">
                    {pick('สถิติย้อนหลัง AI', 'AI Backtest Stats', 'AI 历史回测')}
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================== WORLDWIDE LOCATION SEARCH & SAVED PINS MODAL ======================== */}
      <LocationManagerModal
        open={locationPickerOpen}
        userLat={userLat}
        userLon={userLon}
        locationLabel={locationLabel}
        onSelectLocation={changeLocation}
        onUseGps={handleUseBrowserGps}
        onPickOnMap={() => {
          goTo('monitor');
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
        errorMsg={gpsPromptError && pick(...gpsPromptError)}
        onAllowGps={handleUseBrowserGps}
        onChooseManually={() => {
          dismissLocationPrompt();
          setLocationPickerOpen(true);
        }}
        onDismiss={dismissLocationPrompt}
      />

      {/* ======================== STEP-BY-STEP ANIMATED SIMULATION GUIDE MODAL ======================== */}
      <SimulationGuideModal open={simGuideOpen} onClose={closeSimGuide} />

      {/* ======================== GLOBAL SEISMIC ALERT + ACTION GUIDANCE POPUP ======================== */}
      <SeismicAlertPopup
        open={alertPopupOpen}
        prediction={mode === 'live' ? livePrediction : simPrediction}
        locationLabel={locationLabel}
        preview={alertPopupPreview}
        onClose={() => setAlertPopupOpen(false)}
        onOpenForecast={() => goTo('forecast', 'live')}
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
