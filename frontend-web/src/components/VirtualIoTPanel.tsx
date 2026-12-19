import { timeLabel, watchLabels } from '../lib/checkpoints';
import { Cpu, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import type { IoTStatusPayload, PredictionResult } from '../types';

interface VirtualIoTPanelProps {
  iotStatus: IoTStatusPayload | null;
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  userLat: number;
  userLon: number;
  onRefreshIoT: () => void;
}

const LED_CLASSES = {
  GREEN: 'bg-[#15803d] ring-[#15803d]/30',
  YELLOW: 'bg-[#ca8a04] ring-[#ca8a04]/30',
  ORANGE: 'bg-[#c2410c] ring-[#c2410c]/30',
  RED: 'bg-[#b91c1c] ring-[#b91c1c]/40 animate-pulse',
} as const;

const ALERT_REASON_THAI: Record<string, string> = {
  SHAKE_CRITICAL: 'เหตุสดแรงสั่นวิกฤต (MMI ≥ 5 หรือ M ≥ 6.5 ใกล้ตัว) — สั่งเสียงเตือนครั้งเดียว',
  SHAKE_ALERT: 'เหตุสดแรงสั่นระดับเตือนภัย (MMI ≥ 4 หรือ M ≥ 5.5 ใกล้ตัว) — สั่งเสียงเตือนครั้งเดียว',
  AFTERSHOCK_ELEVATED: 'อาฟเตอร์ช็อกความเสี่ยงระดับสูงใกล้พิกัด — สั่งเสียงเตือนครั้งเดียว',
  WATCH_SILENT: 'โหมดเฝ้าระวังเงียบ (WATCH) — แสดงไฟ/หน้าจอโดยไม่เปิดเสียง',
  HISTORICAL_SILENT: 'เหตุการณ์เกิน 30 นาทีแล้ว — ปิดเสียงอัตโนมัติป้องกันเตือนซ้ำเหตุเก่า',
  STALE_OR_NO_DATA: 'ข้อมูลล่าช้าหรือไม่มีข้อมูล — เข้าโหมด fail-safe',
  NORMAL: 'ระดับปกติ — ไม่มีคำสั่งเสียงเตือน',
};

export function VirtualIoTPanel({
  iotStatus,
  prediction,
  mode,
  userLat,
  userLon,
  onRefreshIoT,
}: VirtualIoTPanelProps) {
  const [audioMuted, setAudioMuted] = useState(true);

  const effectivePayload: IoTStatusPayload | null =
    mode === 'live' ? iotStatus : prediction?.mode === 'simulation' ? {
      level: prediction.siteImpact.alertLevel,
      label: prediction.siteImpact.alertLabel,
      led: (['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const)[prediction.siteImpact.alertLevel],
      buzzer: prediction.siteImpact.estimatedMmi >= 5.0 ? 3
        : prediction.siteImpact.estimatedMmi >= 4.0 || prediction.mlComparison.watch?.level === 'ELEVATED' ? 2 : 0,
      alertId: prediction.siteImpact.estimatedMmi >= 4.0 ? `shake:${prediction.event.id}`
        : prediction.mlComparison.watch?.level === 'ELEVATED' ? `elevated:${prediction.event.id}` : null,
      shouldAlert: prediction.siteImpact.estimatedMmi >= 4.0 || prediction.mlComparison.watch?.level === 'ELEVATED',
      alertReason: prediction.siteImpact.estimatedMmi >= 5.0 ? 'SHAKE_CRITICAL'
        : prediction.siteImpact.estimatedMmi >= 4.0 ? 'SHAKE_ALERT'
        : prediction.mlComparison.watch?.level === 'ELEVATED' ? 'AFTERSHOCK_ELEVATED'
        : prediction.mlComparison.watch?.level === 'WATCH' ? 'WATCH_SILENT' : 'NORMAL',
      fresh: true,
      eventId: prediction.event.id,
      place: prediction.event.place,
      mag: prediction.event.mag,
      magType: prediction.event.magType,
      distKm: prediction.siteImpact.epicentralDistKm,
      mmi: prediction.siteImpact.estimatedMmi,
      watchLevel: prediction.mlComparison.watch?.level ?? null,
      ensembleProb24hM4: prediction.mlComparison.watch?.ensemble ?? null,
      asProb24hM4: prediction.mlComparison.watch?.probability ?? prediction.mlComparison.bayesianProb24hM4,
      checkpointHours: prediction.mlComparison.checkpointHours,
      stale: false,
      updatedMs: prediction.mlComparison.forecastStartMs,
    } : null;

  if (!effectivePayload?.eventId || effectivePayload.stale) {
    return <section className="bg-base-100 border border-base-300 rounded-box p-5 text-sm">
      <strong>ESP32 จำลอง · {effectivePayload?.stale ? 'ข้อมูลล่าช้า' : 'ยังไม่มีข้อมูลสำหรับเหตุที่เลือก'}</strong>
      <p className="my-2">ปิดไฟและเสียงระหว่างรอข้อมูล</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={onRefreshIoT}>ดึงสถานะใหม่</button>
    </section>;
  }

  const playTestTone = () => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = effectivePayload.level >= 3 ? 'sawtooth' : 'sine';
      osc.frequency.value = effectivePayload.level >= 3 ? 880 : effectivePayload.level === 2 ? 660 : 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        void ctx.close();
        setAudioMuted(true);
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
      setAudioMuted(false);
    } catch {
      // AudioContext blocked or unsupported
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Simulated Hardware Panel */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 pb-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">
              จำลองกล่องแจ้งเตือนแผ่นดินไหว (ESP32)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={playTestTone}
              className="btn btn-sm btn-outline min-h-[38px]"
              title="กดเพื่อลองฟังเสียงเตือนของอุปกรณ์"
            >
              {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              ลองฟังเสียงเตือน
            </button>
            <button
              type="button"
              onClick={onRefreshIoT}
              className="btn btn-sm btn-primary min-h-[38px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              เช็กสถานะล่าสุด
            </button>
          </div>
        </div>

        {/* Simulated 128x64 OLED Display */}
        <div className="bg-[#0d1418] text-[#9be7d8] border-2 border-[#2a3942] rounded-box p-4 font-data text-xs space-y-1.5">
          <div className="flex justify-between border-b border-[#2a3942] pb-1.5 text-[11px]">
            <span>ESP32-AIOT-NODE ({mode.toUpperCase()})</span>
            <span>STATUS: {effectivePayload.label}</span>
          </div>
          <div className="text-base font-bold text-[#e6f9f5]">
            {effectivePayload.magType} {effectivePayload.mag.toFixed(1)} | MMI {effectivePayload.mmi.toFixed(1)}
          </div>
          <div className="truncate text-[#9be7d8]/90">
            {effectivePayload.watchLevel && effectivePayload.checkpointHours ? `Random Forest + Spatial ETAS · ${timeLabel(effectivePayload.checkpointHours)}` : 'BAYESIAN'} · LOC: {effectivePayload.place ?? 'ASEAN Monitor'}
          </div>
          <div className="flex justify-between pt-1 text-[11px]">
            <span>DIST: {effectivePayload.distKm.toFixed(1)} km</span>
            <span>{effectivePayload.watchLevel ? 'AS 48h(M4+)' : 'AS 24h(M4+)'}: {effectivePayload.asProb24hM4 == null ? '—' : (effectivePayload.asProb24hM4 * 100).toFixed(1) + '%'}</span>
          </div>
        </div>

        <div className="text-sm space-y-1">
          {effectivePayload.watchLevel && <div className="flex flex-wrap justify-between gap-2 rounded-box bg-base-200 p-3">
            <span>หลัก · Random Forest (50 ต้น · 10 ปี) <b className="font-data">{((effectivePayload.asProb24hM4 ?? 0) * 100).toFixed(1)}%</b></span>
            {effectivePayload.checkpointHours != null && <span className="text-xs text-base-content/70 font-data">รอบ {timeLabel(effectivePayload.checkpointHours)}</span>}
          </div>}
          <div className="rounded-box border border-base-300 bg-base-200/50 p-3 text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={effectivePayload.shouldAlert ? 'text-error' : 'text-base-content'}>
                Alert Engine: {effectivePayload.shouldAlert ? `สั่งแจ้งเตือนครั้งเดียว (Buzzer L${effectivePayload.buzzer})` : 'เงียบ (ไม่สั่งเสียง)'}
              </strong>
              {effectivePayload.alertId && <span className="badge badge-outline font-data text-[11px]">id: {effectivePayload.alertId}</span>}
            </div>
            <p className="text-base-content/75">
              {ALERT_REASON_THAI[effectivePayload.alertReason ?? 'NORMAL'] ?? effectivePayload.alertReason}
            </p>
          </div>
          <strong>อาฟเตอร์ช็อก · {effectivePayload.watchLevel ? watchLabels[effectivePayload.watchLevel] : 'รอข้อมูล ML'}</strong>
          <p className="text-xs text-base-content/70">ESP32 จำ `lastAlertId` เพื่อส่งเสียงเตือนเพียงครั้งเดียวต่อเหตุสด ไม่ดังวนทุก 15 วินาที และปิดเสียงอัตโนมัติเมื่อข้อมูลล่าช้าหรือเป็นเหตุเก่า</p>
        </div>
        {/* 4-Level LED Indicators */}
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          {(['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const).map((color, idx) => {
            const active = effectivePayload.led === color;
            const labels = ['ปกติ', 'เฝ้าระวัง', 'เตือนภัย', 'วิกฤต'];
            return (
              <div
                key={color}
                className={`border rounded-box p-2.5 flex flex-col items-center gap-1.5 ${
                  active ? 'border-base-content bg-base-200/80 font-semibold' : 'border-base-300 opacity-55'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full ring-4 ${
                    active ? LED_CLASSES[color] : 'bg-base-300 ring-transparent'
                  }`}
                />
                <span>
                  L{idx}: {labels[idx]}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-base-content/75 leading-relaxed">
          {mode === 'simulation' && prediction && (
            <span className="block mb-1">
              ประวัติ 2 ปีในรัศมี 100 กม. · M≥4.5 พบ {prediction.mlComparison.history.count} ครั้ง
              {' · '}สังเกต M≥3.5 ถึงรอบนี้ {prediction.bayesian.observedAftershocksCount} ครั้ง
            </span>
          )}
          แสดงแรงสั่นโดยประมาณของเหตุที่เลือก เสียงทำงานเมื่อกดทดสอบเท่านั้น
          {mode === 'live' ? ' · ดึงข้อมูลทุก 15 วินาทีขณะเปิดแท็บนี้' : ' · ใช้ผลจากแบบจำลองเดียวกับแผนที่'}
        </p>
      </section>

      {/* Raw JSON Endpoint Inspector */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 space-y-3">
        <h3 className="font-semibold text-sm">
          ข้อมูลของ ESP32 จำลอง
        </h3>
        <div className="bg-base-200 border border-base-300 rounded px-3 py-2 font-data text-xs break-all">
          {mode === 'simulation' ? 'POST /api/simulate' : `GET /api/iot/status?lat=${userLat.toFixed(4)}&lon=${userLon.toFixed(4)}&eventId=${effectivePayload.eventId}`}
        </div>
        <pre className="bg-[#11161a] text-[#dce7ed] rounded-box p-4 text-xs font-data overflow-x-auto leading-relaxed">
          {JSON.stringify(effectivePayload, null, 2)}
        </pre>
      </section>
    </div>
  );
}
