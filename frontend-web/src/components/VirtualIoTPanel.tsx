import { BellRing, ChevronDown, Code2, Cpu, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { timeLabel, watchLabels } from '../lib/checkpoints';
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

const LED_EXPLAIN = [
  { color: 'GREEN' as const, name: 'สีเขียว · ปกติ', desc: 'เงียบ ไม่มีเสียงเตือน' },
  { color: 'YELLOW' as const, name: 'สีเหลือง · จับตาดู', desc: 'ไฟติดเงียบ ๆ ไม่เปิดเสียง' },
  { color: 'ORANGE' as const, name: 'สีส้ม · รู้สึกสั่น', desc: 'เตือนระวังแรงสั่น' },
  { color: 'RED' as const, name: 'สีแดง · เฝ้าระวังสูง', desc: 'ส่งเสียงเตือน 1 ครั้ง' },
];

const ALERT_REASON_THAI: Record<string, string> = {
  SHAKE_CRITICAL: 'เตือนก่อนแรงสั่นถึง — พื้นที่นี้อาจสั่นแรง',
  SHAKE_ALERT: 'เตือนก่อนแรงสั่นถึง — พื้นที่นี้อาจรู้สึกสั่นชัด',
  SHAKE_POST_ARRIVAL: 'ตรวจพบเหตุแล้ว แต่แรงสั่นผ่านไปแล้วหรืออยู่ใกล้จุดเกิดเหตุมาก — ไม่เปิดเสียงเตือนย้อนหลัง',
  AFTERSHOCK_ELEVATED: 'โอกาสเกิดแรงสั่นตามมาสูงใกล้พื้นที่นี้ — กล่องจะส่งเสียงเตือน 1 ครั้งและเปิดไฟสีแดง',
  WATCH_SILENT: 'โหมดจับตาดูเงียบ ๆ — เปิดเฉพาะไฟสีเหลือง ไม่ส่งเสียงรบกวน',
  HISTORICAL_SILENT: 'เหตุเกิดผ่านไปเกิน 30 นาทีแล้ว — กล่องเงียบอัตโนมัติเพื่อไม่ให้ดังซ้ำ',
  STALE_OR_NO_DATA: 'ข้อมูลขาดการเชื่อมต่อชั่วคราว — ปิดเสียงและกะพริบไฟสีเหลือง',
  NORMAL: 'สถานการณ์ปกติ — ไฟสีเขียวและไม่มีเสียงเตือน',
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

  const simSite = prediction?.siteImpact;
  const simPolicy = prediction?.mlComparison.alertPolicy ?? null;
  const simDownstreamSec = 20;
  const simCanPreWarn = Boolean(
    simSite && !simSite.blindZone && simSite.remainingSSec > simDownstreamSec + 5
  );
  const simIsShake = Boolean(simSite && simSite.estimatedMmi >= 4.0);
  const simEffectiveTier = simPolicy
    ? simPolicy.tier
    : prediction?.mlComparison.watch?.level === 'ELEVATED'
      ? 'ELEVATED'
      : prediction?.mlComparison.watch?.level === 'WATCH'
        ? 'WATCH'
        : 'NORMAL';
  const simIsElevated = simEffectiveTier === 'ELEVATED';
  const simIsWatch = simEffectiveTier === 'WATCH';
  const simLed: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' = simSite
    ? simIsElevated || simSite.alertLevel >= 3
      ? 'RED'
      : simSite.alertLevel === 2
        ? 'ORANGE'
        : simIsWatch || simSite.alertLevel === 1
          ? 'YELLOW'
          : 'GREEN'
    : 'GREEN';

  const effectivePayload: IoTStatusPayload | null =
    mode === 'live'
      ? iotStatus
      : prediction?.mode === 'simulation'
        ? {
            level: prediction.siteImpact.alertLevel,
            label: prediction.siteImpact.alertLabel,
            led: simLed,
            tier: simEffectiveTier,
            buzzer:
              simIsShake && simCanPreWarn
                ? prediction.siteImpact.estimatedMmi >= 5.0
                  ? 3
                  : 2
                : simIsElevated
                  ? 2
                  : 0,
            alertId: simIsShake
              ? `${simCanPreWarn ? 'shake' : 'impact'}:${prediction.event.id}:s${prediction.siteImpact.estimatedMmi >= 5.0 ? 3 : 2}`
              : simIsElevated
                ? `elevated:${prediction.event.id}`
                : null,
            shouldAlert: (simIsShake && simCanPreWarn) || simIsElevated,
            alertReason: simIsShake
              ? simCanPreWarn
                ? prediction.siteImpact.estimatedMmi >= 5.0
                  ? 'SHAKE_CRITICAL'
                  : 'SHAKE_ALERT'
                : 'SHAKE_POST_ARRIVAL'
              : simIsElevated
                ? 'AFTERSHOCK_ELEVATED'
                : simIsWatch
                  ? 'WATCH_SILENT'
                  : 'NORMAL',
            deliveryPhase: simIsShake
              ? simCanPreWarn
                ? 'PRE_ARRIVAL'
                : 'POST_ARRIVAL'
              : simIsElevated
                ? 'SEQUENCE_FORECAST'
                : 'NONE',
            preArrivalWarning: simIsShake && simCanPreWarn,
            remainingSSec: prediction.siteImpact.remainingSSec,
            blindZone: prediction.siteImpact.blindZone,
            downstreamLatencySec: simDownstreamSec,
            elevatedLatched: simIsElevated,
            fresh: true,
            eventId: prediction.event.id,
            place: prediction.event.place,
            mag: prediction.event.mag,
            magType: prediction.event.magType,
            distKm: prediction.siteImpact.epicentralDistKm,
            mmi: prediction.siteImpact.estimatedMmi,
            watchLevel: simIsElevated
              ? 'ELEVATED'
              : simIsWatch
                ? 'WATCH'
                : prediction.mlComparison.watch
                  ? 'MONITOR'
                  : null,
            ensembleProb24hM4: prediction.mlComparison.watch?.ensemble ?? null,
            asProb48hM4: prediction.mlComparison.watch?.probability ?? null,
            probWindowH: prediction.mlComparison.watch ? 48 : 24,
            asProb24hM4: prediction.mlComparison.bayesianProb24hM4,
            checkpointHours: prediction.mlComparison.checkpointHours,
            stale: false,
            updatedMs: prediction.mlComparison.forecastStartMs,
          }
        : null;

  const is48h = effectivePayload?.probWindowH === 48 && effectivePayload.asProb48hM4 != null;
  const displayProb = is48h
    ? effectivePayload!.asProb48hM4!
    : (effectivePayload?.asProb24hM4 ?? null);

  if (!effectivePayload?.eventId || effectivePayload.stale) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-6 space-y-3 text-sm">
        <div className="flex items-center gap-2 font-semibold text-base">
          <Cpu className="w-5 h-5 text-primary" />
          <span>
            กล่องแจ้งเตือนจำลอง ·{' '}
            {effectivePayload?.stale ? 'ข้อมูลขาดการเชื่อมต่อชั่วคราว' : 'ยังไม่มีข้อมูลเหตุที่เลือก'}
          </span>
        </div>
        <p className="text-base-content/75 text-xs sm:text-sm">
          เมื่อไม่มีข้อมูลล่าสุด กล่องจะปิดเสียงอัตโนมัติเพื่อไม่ให้แจ้งเตือนผิดพลาด
        </p>
        <button type="button" className="btn btn-outline btn-sm min-h-[38px]" onClick={onRefreshIoT}>
          <RefreshCw className="w-3.5 h-3.5" />
          ลองดึงข้อมูลใหม่
        </button>
      </section>
    );
  }

  const playTestTone = () => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = effectivePayload.level >= 3 ? 'sawtooth' : 'sine';
      osc.frequency.value =
        effectivePayload.level >= 3 ? 880 : effectivePayload.level === 2 ? 660 : 440;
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
    <div className="space-y-4">
      {/* Everyday Visual Simulated Alert Box */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-primary" />
              <h2 className="font-bold text-base sm:text-lg">จำลองกล่องแจ้งเตือนแผ่นดินไหวในบ้าน</h2>
            </div>
            <p className="text-xs text-base-content/70">
              แสดงให้เห็นว่าหากมีกล่องแจ้งเตือนวางไว้ในบ้าน ไฟและเสียงจะทำงานอย่างไรกับเหตุการณ์นี้
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={playTestTone}
              className="btn btn-sm btn-outline min-h-[38px]"
            >
              {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              ลองฟังเสียงเตือน
            </button>
            <button
              type="button"
              onClick={onRefreshIoT}
              className="btn btn-sm btn-primary min-h-[38px]"
            >
              <RefreshCw className="w-4 h-4" />
              เช็กสถานะล่าสุด
            </button>
          </div>
        </div>

        {/* Big Clear Everyday Status Box */}
        <div
          className={`rounded-box border-2 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            effectivePayload.shouldAlert
              ? 'border-error/50 bg-error/[0.06]'
              : effectivePayload.led === 'YELLOW'
                ? 'border-warning/45 bg-warning/[0.06]'
                : 'border-success/35 bg-success/[0.05]'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                effectivePayload.shouldAlert
                  ? 'bg-error text-error-content'
                  : effectivePayload.led === 'YELLOW'
                    ? 'bg-warning text-warning-content'
                    : 'bg-success text-success-content'
              }`}
            >
              <BellRing className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-base sm:text-lg font-bold text-base-content">
                {effectivePayload.shouldAlert
                  ? 'กล่องจะส่งเสียงเตือน 1 ครั้ง และเปิดไฟสีแดง'
                  : effectivePayload.led === 'YELLOW'
                    ? 'กล่องจะเงียบ (เปิดเฉพาะไฟสีเหลืองจับตาดู)'
                    : 'กล่องเงียบปกติ (ไฟสีเขียว)'}
              </div>
              <p className="text-xs sm:text-sm text-base-content/80 leading-relaxed">
                {prediction?.mlComparison.alertPolicy?.reason ??
                  ALERT_REASON_THAI[effectivePayload.alertReason ?? 'NORMAL'] ??
                  effectivePayload.alertReason}
              </p>
            </div>
          </div>

          <div className="bg-base-100 border border-base-300 rounded-box px-4 py-3 shrink-0 sm:min-w-[200px] space-y-1">
            <div className="text-xs text-base-content/70">โอกาสเกิดแรงสั่นตามมา</div>
            <div className="font-data text-2xl font-bold text-primary">
              {displayProb == null ? '—' : `${(displayProb * 100).toFixed(1)}%`}
            </div>
            <div className="text-[11px] text-base-content/65">
              {effectivePayload.watchLevel ? watchLabels[effectivePayload.watchLevel] : 'ติดตามทั่วไป'}
            </div>
          </div>
        </div>

        {/* Simple 3-Metric Everyday Event Snapshot */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-base-200/50 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">แผ่นดินไหวที่กำลังติดตาม</div>
            <div className="font-semibold text-sm text-base-content mt-0.5 truncate">
              ขนาด {effectivePayload.mag.toFixed(1)} · {effectivePayload.place ?? 'ภูมิภาคอาเซียน'}
            </div>
          </div>
          <div className="bg-base-200/50 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ห่างจากตำแหน่งของคุณ</div>
            <div className="font-data font-semibold text-sm text-base-content mt-0.5">
              {Math.round(effectivePayload.distKm).toLocaleString()} กม.
            </div>
          </div>
          <div className="bg-base-200/50 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">หลักการทำงานของเสียงเตือน</div>
            <div className="font-semibold text-sm text-base-content mt-0.5">
              ดังครั้งเดียวไม่ดังวนซ้ำ · เงียบเมื่อเป็นเหตุเก่า
            </div>
          </div>
        </div>

        {/* 4-Color LED Status Strip */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-base-content/80">ไฟสถานะบนกล่องแจ้งเตือน</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
            {LED_EXPLAIN.map((item) => {
              const active = effectivePayload.led === item.color;
              return (
                <div
                  key={item.color}
                  className={`border rounded-box p-3 flex flex-col items-center gap-1.5 ${
                    active
                      ? 'border-base-content bg-base-200/80 font-semibold'
                      : 'border-base-300 opacity-55'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full ring-4 ${
                      active ? LED_CLASSES[item.color] : 'bg-base-300 ring-transparent'
                    }`}
                  />
                  <span className="text-base-content">{item.name}</span>
                  <span className="text-[11px] font-normal text-base-content/65">{item.desc}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Progressive Disclosure: Developer / Hardware JSON & OLED Inspector (Hidden by default) */}
      <details className="group bg-base-100 border border-base-300 rounded-box">
        <summary className="cursor-pointer select-none px-5 py-4 flex flex-wrap items-center justify-between gap-2 list-none">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-primary shrink-0" />
            <span className="font-semibold text-sm text-base-content">
              ดูข้อมูลเชิงเทคนิคสำหรับนักพัฒนา (หน้าจอ OLED และ JSON ของบอร์ด ESP32)
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="px-5 pb-5 pt-3 border-t border-base-300 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-base-content/80">จำลองหน้าจอ OLED 128×64</div>
            <div className="bg-[#0d1418] text-[#9be7d8] border-2 border-[#2a3942] rounded-box p-4 font-data text-xs space-y-1.5">
              <div className="flex justify-between border-b border-[#2a3942] pb-1.5 text-[11px]">
                <span>ESP32-AIOT-NODE ({mode.toUpperCase()})</span>
                <span>TIER: {effectivePayload.tier ?? effectivePayload.watchLevel ?? 'NORMAL'}</span>
              </div>
              <div className="text-base font-bold text-[#e6f9f5]">
                {effectivePayload.magType} {effectivePayload.mag.toFixed(1)} | MMI{' '}
                {effectivePayload.mmi.toFixed(1)}
              </div>
              <div className="truncate text-[#9be7d8]/90">
                {effectivePayload.checkpointHours != null
                  ? `CP ${timeLabel(effectivePayload.checkpointHours)} · `
                  : ''}
                LOC: {effectivePayload.place ?? 'ASEAN Monitor'}
              </div>
              <div className="flex justify-between pt-1 text-[11px]">
                <span>DIST: {effectivePayload.distKm.toFixed(1)} km</span>
                <span>
                  {is48h ? 'AS 48h' : 'AS 24h'}:{' '}
                  {displayProb == null ? '—' : `${(displayProb * 100).toFixed(1)}%`}
                </span>
              </div>
            </div>
            <div className="bg-base-200 border border-base-300 rounded px-3 py-2 font-data text-[11px] break-all">
              {mode === 'simulation'
                ? 'POST /api/simulate'
                : `GET /api/iot/status?lat=${userLat.toFixed(4)}&lon=${userLon.toFixed(4)}&eventId=${effectivePayload.eventId}`}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-base-content/80">Raw API Payload (JSON)</div>
            <pre className="bg-[#11161a] text-[#dce7ed] rounded-box p-4 text-xs font-data overflow-x-auto max-h-60 leading-relaxed">
              {JSON.stringify(effectivePayload, null, 2)}
            </pre>
          </div>
        </div>
      </details>
    </div>
  );
}
