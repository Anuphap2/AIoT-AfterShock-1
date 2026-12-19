import { BellOff, BellRing, Check, Copy, Cpu, RefreshCw, Square, Volume2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { timeLabel, watchLabels } from '../lib/checkpoints';
import type { IoTStatusPayload, PredictionResult } from '../types';
import { SimulationBanner } from './SimulationBar';

interface VirtualIoTPanelProps {
  iotStatus: IoTStatusPayload | null;
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  userLat: number;
  userLon: number;
  onRefreshIoT: () => void;
  onExitSimulation?: () => void;
}

const ALERT_REASON_THAI: Record<string, string> = {
  SHAKE_CRITICAL: 'เหตุสดแรงสั่นวิกฤต (MMI ≥ 5 หรือ M ≥ 6.5 ใกล้ตัว) — สั่งเสียงเตือนครั้งเดียว',
  SHAKE_ALERT: 'เหตุสดแรงสั่นระดับเตือนภัย (MMI ≥ 4 หรือ M ≥ 5.5 ใกล้ตัว) — สั่งเสียงเตือนครั้งเดียว',
  AFTERSHOCK_ELEVATED: 'อาฟเตอร์ช็อกความเสี่ยงระดับสูงใกล้พิกัด — สั่งเสียงเตือนครั้งเดียว',
  WATCH_SILENT: 'ตรวจพบแรงสั่น/ความเสี่ยงระดับเฝ้าระวัง แต่ยังไม่ถึงเกณฑ์แจ้งเตือนด้วยเสียง',
  HISTORICAL_SILENT: 'เหตุการณ์เกิน 30 นาทีแล้ว — ปิดเสียงอัตโนมัติป้องกันเตือนซ้ำเหตุเก่า',
  STALE_OR_NO_DATA: 'ข้อมูลล่าช้าหรือไม่มีข้อมูล — เข้าโหมด fail-safe (ปิดไฟและเสียง)',
  NORMAL: 'ระดับปกติ — ไม่มีคำสั่งเสียงเตือน',
};

const LED_META = [
  { key: 'GREEN', code: 'L0', label: 'ปกติ', activeBg: 'bg-[#22c55e] border-[#15803d]' },
  { key: 'YELLOW', code: 'L1', label: 'เฝ้าระวัง', activeBg: 'bg-[#facc15] border-[#a16207]' },
  { key: 'ORANGE', code: 'L2', label: 'เตือน (ปานกลาง)', activeBg: 'bg-[#f97316] border-[#c2410c]' },
  { key: 'RED', code: 'L3', label: 'เตือน (รุนแรง)', activeBg: 'bg-[#ef4444] border-[#b91c1c] animate-pulse' },
] as const;

export function VirtualIoTPanel({
  iotStatus,
  prediction,
  mode,
  userLat,
  userLon,
  onRefreshIoT,
  onExitSimulation,
}: VirtualIoTPanelProps) {
  const [isPlayingTone, setIsPlayingTone] = useState(false);
  const [copied, setCopied] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const effectivePayload: IoTStatusPayload | null =
    mode === 'live'
      ? iotStatus
      : prediction?.mode === 'simulation'
        ? {
            level: prediction.siteImpact.alertLevel,
            label: prediction.siteImpact.alertLabel,
            led: (['GREEN', 'YELLOW', 'ORANGE', 'RED'] as const)[prediction.siteImpact.alertLevel],
            buzzer:
              prediction.siteImpact.estimatedMmi >= 5.0
                ? 3
                : prediction.siteImpact.estimatedMmi >= 4.0 ||
                    prediction.mlComparison.watch?.level === 'ELEVATED'
                  ? 2
                  : 0,
            alertId:
              prediction.siteImpact.estimatedMmi >= 4.0
                ? `shake:${prediction.event.id}`
                : prediction.mlComparison.watch?.level === 'ELEVATED'
                  ? `elevated:${prediction.event.id}`
                  : null,
            shouldAlert:
              prediction.siteImpact.estimatedMmi >= 4.0 ||
              prediction.mlComparison.watch?.level === 'ELEVATED',
            alertReason:
              prediction.siteImpact.estimatedMmi >= 5.0
                ? 'SHAKE_CRITICAL'
                : prediction.siteImpact.estimatedMmi >= 4.0
                  ? 'SHAKE_ALERT'
                  : prediction.mlComparison.watch?.level === 'ELEVATED'
                    ? 'AFTERSHOCK_ELEVATED'
                    : prediction.mlComparison.watch?.level === 'WATCH'
                      ? 'WATCH_SILENT'
                      : 'NORMAL',
            fresh: true,
            eventId: prediction.event.id,
            place: prediction.event.place,
            mag: prediction.event.mag,
            magType: prediction.event.magType,
            distKm: prediction.siteImpact.epicentralDistKm,
            mmi: prediction.siteImpact.estimatedMmi,
            watchLevel: prediction.mlComparison.watch?.level ?? null,
            ensembleProb24hM4: prediction.mlComparison.watch?.ensemble ?? null,
            asProb24hM4:
              prediction.mlComparison.watch?.probability ??
              prediction.mlComparison.bayesianProb24hM4,
            checkpointHours: prediction.mlComparison.checkpointHours,
            stale: false,
            updatedMs: prediction.mlComparison.forecastStartMs,
          }
        : null;

  const stopTestTone = () => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setIsPlayingTone(false);
  };

  const playTestTone = () => {
    if (isPlayingTone) {
      stopTestTone();
      return;
    }
    if (!effectivePayload) return;
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = effectivePayload.level >= 3 ? 'sawtooth' : 'sine';
      osc.frequency.value =
        effectivePayload.level >= 3 ? 880 : effectivePayload.level === 2 ? 660 : 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        stopTestTone();
      };
      osc.start();
      osc.stop(ctx.currentTime + 1.2);
      setIsPlayingTone(true);
    } catch {
      setIsPlayingTone(false);
    }
  };

  const copyPayload = async () => {
    if (!effectivePayload) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(effectivePayload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const updatedText = effectivePayload?.updatedMs
    ? new Date(effectivePayload.updatedMs).toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
      }) + ' น.'
    : null;

  const endpointUrl =
    mode === 'simulation'
      ? '/api/simulate'
      : `/api/iot/status?lat=${userLat.toFixed(4)}&lon=${userLon.toFixed(4)}&eventId=${
          effectivePayload?.eventId ?? ''
        }`;

  return (
    <div className="space-y-4">
      {mode === 'simulation' && onExitSimulation && (
        <SimulationBanner onExitSimulation={onExitSimulation} />
      )}

      {/* Header Card */}
      <section className="obs-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-base-content">หน้าจอจำลอง ESP32</h2>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                  mode === 'simulation'
                    ? 'bg-accent/15 tone-alert-text'
                    : 'bg-primary/12 text-primary'
                }`}
              >
                {mode === 'simulation' ? 'ข้อมูลจำลอง' : 'ดึงทุก 15 วิ'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-secondary-ink">
              จำลองการทำงานของอุปกรณ์เตือนแผ่นดินไหว (ESP32 + OLED + LED + Buzzer)
              {updatedText ? ` · ตรวจล่าสุด ${updatedText}` : ''}
            </p>
          </div>
        </div>
      </section>

      {/* Fail-safe Empty / Stale State — NEVER display "Normal Green" */}
      {!effectivePayload?.eventId || effectivePayload.stale ? (
        <section className="obs-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-l-4 tone-watch-border">
          <div className="flex items-start gap-3">
            <BellOff className="w-6 h-6 tone-watch-text shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-base text-base-content">
                {effectivePayload?.stale
                  ? 'ข้อมูลล่าช้า — เข้าสู่โหมด Fail-Safe'
                  : 'ยังไม่มีข้อมูลสำหรับเหตุที่เลือก'}
              </h3>
              <p className="text-sm text-secondary-ink mt-0.5">
                ปิดไฟ LED และเสียงเตือนอัตโนมัติระหว่างรอข้อมูลใหม่ เพื่อป้องกันการแสดงสถานะผิดพลาด
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshIoT}
            className="btn btn-primary min-h-[42px] shrink-0"
          >
            <RefreshCw className="w-4 h-4" />
            เช็กสถานะล่าสุด
          </button>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Realistic ESP32 Hardware Mockup + Controls + LED Legend */}
            <section className="obs-panel p-4 sm:p-5 space-y-4 lg:col-span-6">
              {/* Hardware PCB Board Visual */}
              <div className="rounded-xl bg-[#181f24] border-2 border-[#2d3a42] p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4 text-[#e2ecef]">
                {/* ESP32 Metal RF Shield */}
                <div className="w-28 h-28 rounded-md bg-gradient-to-br from-[#c9ced2] to-[#98a1a8] border border-[#68737b] text-[#283138] flex flex-col items-center justify-center p-2 shrink-0 select-none">
                  <Cpu className="w-6 h-6 mb-1 opacity-75" />
                  <span className="font-data text-[11px] font-bold">ESP32</span>
                  <span className="font-data text-[8px] opacity-80">WROOM-32</span>
                </div>

                {/* Live 128x64 OLED Screen */}
                <div className="flex-1 w-full bg-[#071116] border-2 border-[#28424d] rounded-lg p-3 font-data space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#6ee7e0] border-b border-[#1b343e] pb-1">
                    <span>{mode.toUpperCase()}</span>
                    <span>{effectivePayload.label}</span>
                  </div>
                  <div className="flex items-center gap-3 py-1">
                    <svg
                      viewBox="0 0 64 32"
                      className="w-12 h-8 text-[#29bfc7] shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M2 16h12l4-10 6 20 6-24 5 18 4-4h23" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <div className="min-w-0">
                      <div className="text-xl font-bold text-[#c7fffb] leading-tight">
                        M{effectivePayload.mag.toFixed(1)}
                      </div>
                      <div className="text-xs text-[#6ee7e0]">
                        MMI {effectivePayload.mmi.toFixed(1)} ·{' '}
                        {Math.round(effectivePayload.distKm)} km
                      </div>
                    </div>
                  </div>
                  <div className="text-[10px] text-[#7ec5c9] truncate">
                    {effectivePayload.watchLevel
                      ? `AS 48h: ${((effectivePayload.asProb24hM4 ?? 0) * 100).toFixed(1)}%`
                      : `AS 24h: ${((effectivePayload.asProb24hM4 ?? 0) * 100).toFixed(1)}%`}
                    {effectivePayload.checkpointHours != null
                      ? ` · รอบ ${timeLabel(effectivePayload.checkpointHours)}`
                      : ''}
                  </div>
                </div>

                {/* Vertical 4-LED Hardware Tower */}
                <div className="flex sm:flex-col gap-3 sm:gap-2.5 shrink-0">
                  {LED_META.map((led, idx) => {
                    const isOn = idx <= effectivePayload.level;
                    return (
                      <div key={led.key} className="flex items-center gap-2">
                        <span
                          className={`led-lens w-4 h-4 block ${
                            isOn ? led.activeBg : 'bg-[#2a343b]'
                          }`}
                          aria-label={`${led.code} ${led.label} ${isOn ? 'เปิด' : 'ปิด'}`}
                        />
                        <span className="font-data text-xs font-semibold text-[#c5d4da]">
                          {led.code}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons (kept separate from alert engine explanation) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={playTestTone}
                  className={`btn min-h-[44px] ${
                    isPlayingTone ? 'btn-error' : 'btn-primary'
                  }`}
                >
                  {isPlayingTone ? (
                    <>
                      <Square className="w-4 h-4" />
                      หยุดเสียงทดสอบ
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      ลองฟังเสียงเตือน
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onRefreshIoT}
                  className="btn btn-outline border-base-300 min-h-[44px]"
                >
                  <RefreshCw className="w-4 h-4" />
                  เช็กสถานะล่าสุด
                </button>
              </div>

              {/* Clean 4-item LED Legend */}
              <div className="pt-2 border-t border-base-300 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {LED_META.map((led, idx) => {
                  const isOn = idx <= effectivePayload.level;
                  return (
                    <div
                      key={led.key}
                      className={`rounded-lg border px-2.5 py-2 flex items-center gap-2 ${
                        isOn
                          ? 'bg-base-200/70 border-base-content/30 font-semibold'
                          : 'border-base-300 opacity-60'
                      }`}
                    >
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 ${
                          isOn ? led.activeBg.split(' ')[0] : 'bg-base-300'
                        }`}
                      />
                      <span className="leading-tight">
                        <strong className="font-data block">{led.code}</strong>
                        <span className="text-[11px] text-secondary-ink">{led.label}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right: Dark Endpoint & JSON Payload Inspector (valid HTML: Copy button is sibling of summary) */}
            <section className="lg:col-span-6 obs-panel overflow-hidden">
              <div className="bg-[#121a20] text-[#f2f8f8] px-4 py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded text-[11px] font-data font-bold bg-[#29bfc7] text-[#081619] shrink-0">
                    {mode === 'simulation' ? 'POST' : 'GET'}
                  </span>
                  <span className="font-data text-xs truncate">{endpointUrl}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyPayload()}
                  className="btn btn-xs bg-[#1e2a33] border-[#33454d] text-[#dce7ed] hover:bg-[#2a3944] shrink-0"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#75dea7]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                </button>
              </div>
              <div className="bg-[#0d1418] p-4 overflow-x-auto thin-scroll max-h-[360px]">
                <pre className="text-xs font-data text-[#d4e8ec] leading-relaxed">
                  {JSON.stringify(effectivePayload, null, 2)}
                </pre>
              </div>
            </section>
          </div>

          {/* Bottom Verdict Status Card */}
          <section
            className={`obs-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 border-l-4 ${
              effectivePayload.shouldAlert ? 'tone-critical-border' : 'tone-watch-border'
            }`}
          >
            <div className="flex items-center gap-3 shrink-0 sm:pr-5 sm:border-r sm:border-base-300">
              <div
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                  effectivePayload.shouldAlert
                    ? 'bg-error/12 tone-critical-text'
                    : 'bg-base-200 text-base-content'
                }`}
              >
                {effectivePayload.shouldAlert ? (
                  <BellRing className="w-5 h-5" />
                ) : (
                  <BellOff className="w-5 h-5" />
                )}
              </div>
              <div>
                <div className="text-xs text-secondary-ink">สถานะปัจจุบัน</div>
                <div className="text-lg font-bold text-base-content">
                  {effectivePayload.shouldAlert
                    ? `สั่งเสียงเตือน (Buzzer L${effectivePayload.buzzer})`
                    : 'เฝ้าระวังแบบเงียบ'}
                </div>
              </div>
            </div>
            <div className="space-y-1 text-sm text-secondary-ink">
              <p className="text-base-content">
                {ALERT_REASON_THAI[effectivePayload.alertReason ?? 'NORMAL'] ??
                  effectivePayload.alertReason}
              </p>
              <p className="text-xs">
                {effectivePayload.watchLevel
                  ? `ระดับอาฟเตอร์ช็อก: ${watchLabels[effectivePayload.watchLevel]} · `
                  : ''}
                ESP32 จำ <code className="font-data">lastAlertId</code> เพื่อเตือนเพียงครั้งเดียวต่อเหตุสด ไม่ดังวนซ้ำ
                และปิดเสียงอัตโนมัติเมื่อข้อมูลเก่าหรือเกิน 30 นาที
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
