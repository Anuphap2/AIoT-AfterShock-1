import { LocateFixed, MapPin, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell, type PageId } from './components/AppShell';
import type { MapClickMode } from './components/SeismicMap';
import {
  fetchAlerts,
  fetchBacktestMetrics,
  fetchEventPrediction,
  fetchHealth,
  fetchIoTStatus,
  fetchQuakes,
  runSimulation,
  triggerManualSync,
  type AlertsResponse,
  type HealthResponse,
} from './lib/api';
import { generateSyntheticAftershocks, type SimulatedAftershock } from './lib/aftershockSim';
import { SIMULATION_PRESETS, validateSimulationInputs } from './lib/validation';
import { AftershockForecastPage } from './pages/AftershockForecastPage';
import { AiModelLabPage } from './pages/AiModelLabPage';
import { AlertCenterPage } from './pages/AlertCenterPage';
import { EventDetailPage } from './pages/EventDetailPage';
import { EventsListPage } from './pages/EventsListPage';
import { HistoricalDataPage } from './pages/HistoricalDataPage';
import { IoTControlCenterPage } from './pages/IoTControlCenterPage';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { ModelEvaluationPage } from './pages/ModelEvaluationPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { SimulationLabPage } from './pages/SimulationLabPage';
import type {
  BacktestMetrics,
  IoTStatusPayload,
  PredictionResult,
  QuakesResponse,
  SimulationFormValues,
  StoredQuake,
} from './types';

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
  const [activePage, setActivePage] = useState<PageId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [userLat, setUserLat] = useState(13.7563);
  const [userLon, setUserLon] = useState(100.5018);
  const [locationLabel, setLocationLabel] = useState('กรุงเทพฯ');
  const [locationOpen, setLocationOpen] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<MapClickMode>('browse');

  const [quakesData, setQuakesData] = useState<QuakesResponse | null>(null);
  const [selectedQuake, setSelectedQuake] = useState<StoredQuake | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [backtest, setBacktest] = useState<BacktestMetrics | null>(null);
  const [iotStatus, setIotStatus] = useState<IoTStatusPayload | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertsResponse | null>(null);

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [busyPred, setBusyPred] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Simulation state
  const [simValues, setSimValues] = useState<SimulationFormValues>(SIMULATION_PRESETS[0].values);
  const [simPrediction, setSimPrediction] = useState<PredictionResult | null>(null);
  const [simulatedAftershocks, setSimulatedAftershocks] = useState<SimulatedAftershock[]>([]);
  const [activeSimAftershockId, setActiveSimAftershockId] = useState<string | null>(null);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const simRunRef = useRef(0);

  const simValidation = useMemo(
    () => validateSimulationInputs(simValues, userLat, userLon),
    [simValues, userLat, userLon]
  );

  const loadQuakes = useCallback(async () => {
    try {
      const data = await fetchQuakes(168, 2.0);
      setQuakesData(data);
      setApiOnline(true);
      setErrorBanner(null);
      setSelectedQuake((prev) => {
        if (prev && data.events.some((e) => e.id === prev.id)) return prev;
        if (data.events.length === 0) return null;
        return [...data.events].sort((a, b) => b.mag - a.mag)[0];
      });
    } catch (err) {
      setApiOnline(false);
      setErrorBanner(err instanceof Error ? `เชื่อมต่อ API ไม่สำเร็จ: ${err.message}` : 'เชื่อมต่อ API ไม่สำเร็จ');
    }
  }, []);

  const loadAuxData = useCallback(async () => {
    const [btRes, hRes, aRes] = await Promise.allSettled([
      fetchBacktestMetrics(),
      fetchHealth(),
      fetchAlerts(),
    ]);
    if (btRes.status === 'fulfilled') setBacktest(btRes.value);
    if (hRes.status === 'fulfilled') setHealth(hRes.value);
    if (aRes.status === 'fulfilled') setAlerts(aRes.value);
  }, []);

  const refreshIoT = useCallback(async () => {
    if (!selectedQuake) return;
    try {
      const data = await fetchIoTStatus(userLat, userLon, selectedQuake.id);
      setIotStatus(data);
    } catch {
      // keep previous state
    }
  }, [selectedQuake, userLat, userLon]);

  useEffect(() => {
    void loadQuakes();
    void loadAuxData();
    const timer = setInterval(() => {
      void loadQuakes();
      void fetchAlerts().then(setAlerts).catch(() => {});
    }, 60_000);
    return () => clearInterval(timer);
  }, [loadQuakes, loadAuxData]);

  useEffect(() => {
    if (!selectedQuake) return;
    let cancelled = false;
    setBusyPred(true);
    fetchEventPrediction(selectedQuake.id, userLat, userLon)
      .then((res) => {
        if (!cancelled) setPrediction(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBusyPred(false);
      });
    void refreshIoT();
    return () => {
      cancelled = true;
    };
  }, [selectedQuake, userLat, userLon, refreshIoT]);

  const executeSimulation = useCallback(async () => {
    if (simValidation.errors.length > 0) return;
    const id = ++simRunRef.current;
    setBusyPred(true);
    try {
      const res = await runSimulation(simValues, userLat, userLon);
      if (simRunRef.current === id) setSimPrediction(res);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'จำลองเหตุการณ์ไม่สำเร็จ');
    } finally {
      if (simRunRef.current === id) setBusyPred(false);
    }
  }, [simValidation.errors.length, simValues, userLat, userLon]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await triggerManualSync();
      await Promise.all([loadQuakes(), loadAuxData()]);
    } catch (err) {
      setErrorBanner(err instanceof Error ? `ซิงค์ข้อมูลไม่สำเร็จ: ${err.message}` : 'ซิงค์ไม่สำเร็จ');
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenEventDetail = (q: StoredQuake) => {
    setSelectedQuake(q);
    setActivePage('detail');
  };

  const handleChangeUserLocation = (lat: number, lon: number, label?: string) => {
    setUserLat(lat);
    setUserLon(lon);
    setLocationLabel(label ?? 'จุดที่เลือกบนแผนที่');
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleChangeUserLocation(pos.coords.latitude, pos.coords.longitude, 'ตำแหน่ง GPS ปัจจุบัน');
        setLocationOpen(false);
      },
      () => {
        setErrorBanner('ไม่สามารถเข้าถึงตำแหน่ง GPS ได้ กรุณาเลือกจังหวัดจากรายการ');
      }
    );
  };

  const handleGenerateAftershocks = () => {
    const generated = generateSyntheticAftershocks({
      mainLat: simValues.lat,
      mainLon: simValues.lon,
      mainMag: simValues.mag,
      aftershockZoneKm: simPrediction?.radii.aftershockZoneKm ?? Math.max(20, Math.pow(10, 0.5 * simValues.mag - 1.5)),
      expectedCount24hM4: simPrediction?.windows[0]?.expectedCounts.m4 ?? 3,
      userLat,
      userLon,
      seed: Date.now() & 0xffff,
    });
    setSimulatedAftershocks(generated);
    setActiveSimAftershockId(generated[0]?.id ?? null);
    setSimValues((prev) => ({
      ...prev,
      injectedAftershocks: generated.map((g) => g.mag),
      injectedHours: generated.map((g) => g.hoursAfterMainshock),
    }));
  };

  return (
    <>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        locationLabel={locationLabel}
        onOpenLocation={() => setLocationOpen(true)}
        apiOnline={apiOnline}
        stale={Boolean(quakesData?.stale)}
        syncing={syncing}
        onSync={() => void handleManualSync()}
        activeAlertsCount={alerts?.activeCount ?? 0}
      >
        {errorBanner && (
          <div
            role="alert"
            className="ed-card border-l-4 border-l-[#8f1d22] px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-[#fdeae9]/70"
          >
            <span className="text-[#6b1519] font-medium">{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="btn btn-xs btn-circle btn-ghost"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {activePage === 'overview' && (
          <OverviewPage
            quakesData={quakesData}
            selectedQuake={selectedQuake}
            prediction={prediction}
            backtest={backtest}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            mapClickMode={mapClickMode}
            onChangeClickMode={setMapClickMode}
            onSelectQuake={setSelectedQuake}
            onOpenEventDetail={handleOpenEventDetail}
            onChangeUserLocation={handleChangeUserLocation}
            onNavigate={setActivePage}
          />
        )}

        {activePage === 'live' && (
          <LiveMonitorPage
            quakesData={quakesData}
            selectedQuake={selectedQuake}
            prediction={prediction}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            mapClickMode={mapClickMode}
            onChangeClickMode={setMapClickMode}
            onSelectQuake={setSelectedQuake}
            onOpenEventDetail={handleOpenEventDetail}
            onChangeUserLocation={handleChangeUserLocation}
          />
        )}

        {activePage === 'events' && (
          <EventsListPage
            quakesData={quakesData}
            onOpenEventDetail={handleOpenEventDetail}
          />
        )}

        {activePage === 'detail' && (
          <EventDetailPage
            event={selectedQuake}
            prediction={prediction}
            onBack={() => setActivePage('events')}
            onOpenAftershock={() => setActivePage('aftershock')}
          />
        )}

        {activePage === 'simulation' && (
          <SimulationLabPage
            simValues={simValues}
            validationErrors={simValidation.errors}
            prediction={simPrediction}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            mapClickMode={mapClickMode}
            busy={busyPred}
            simulatedAftershocks={simulatedAftershocks}
            activeSimAftershockId={activeSimAftershockId}
            timelinePlaying={timelinePlaying}
            onChangeClickMode={setMapClickMode}
            onChangeValues={setSimValues}
            onRun={() => void executeSimulation()}
            onExitSimulation={() => setActivePage('overview')}
            onPickSimEpicenter={(lat, lon) =>
              setSimValues((prev) => ({ ...prev, lat, lon, place: 'จุดจำลองบนแผนที่' }))
            }
            onChangeUserLocation={handleChangeUserLocation}
            onGenerateAftershocks={handleGenerateAftershocks}
            onToggleTimeline={() => setTimelinePlaying((p) => !p)}
            onSelectSimAftershock={(item) => setActiveSimAftershockId(item.id)}
            onClearAftershocks={() => {
              setSimulatedAftershocks([]);
              setActiveSimAftershockId(null);
              setSimValues((prev) => ({ ...prev, injectedAftershocks: [], injectedHours: [] }));
            }}
          />
        )}

        {activePage === 'aftershock' && (
          <AftershockForecastPage
            prediction={prediction}
            selectedQuake={selectedQuake}
            busy={busyPred}
          />
        )}

        {activePage === 'model-lab' && <AiModelLabPage backtest={backtest} />}

        {activePage === 'evaluation' && <ModelEvaluationPage backtest={backtest} />}

        {activePage === 'iot' && (
          <IoTControlCenterPage
            iotStatus={iotStatus}
            userLat={userLat}
            userLon={userLon}
            locationLabel={locationLabel}
            onRefresh={() => void refreshIoT()}
          />
        )}

        {activePage === 'history' && (
          <HistoricalDataPage
            quakesData={quakesData}
            onOpenEventDetail={handleOpenEventDetail}
          />
        )}

        {activePage === 'alerts' && <AlertCenterPage alerts={alerts} health={health} />}

        {activePage === 'settings' && (
          <SettingsPage
            locationLabel={locationLabel}
            userLat={userLat}
            userLon={userLon}
            health={health}
            onOpenLocation={() => setLocationOpen(true)}
          />
        )}
      </AppShell>

      {/* Location Picker Modal */}
      {locationOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLocationOpen(false);
          }}
        >
          <div className="obs-float w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-[#2b2828] flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#8f1d22]" /> เลือกตำแหน่งของคุณ
              </h2>
              <button
                type="button"
                onClick={() => setLocationOpen(false)}
                className="btn btn-xs btn-circle btn-ghost"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleUseGps}
              className="w-full btn btn-sm bg-[#8f1d22] hover:bg-[#74161a] text-white border-none gap-1.5"
            >
              <LocateFixed className="w-4 h-4" /> ใช้ตำแหน่ง GPS ปัจจุบัน
            </button>

            <div className="grid grid-cols-2 gap-2">
              {QUICK_CITIES.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    handleChangeUserLocation(c.lat, c.lon, c.name);
                    setLocationOpen(false);
                  }}
                  className={`btn btn-sm justify-start ${
                    locationLabel === c.name
                      ? 'bg-[#fdeae9] text-[#8f1d22] border-[#e7b5b7]'
                      : 'bg-[#f8f5ef] border-[#e6ddd6] hover:bg-[#fdeae9]'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
