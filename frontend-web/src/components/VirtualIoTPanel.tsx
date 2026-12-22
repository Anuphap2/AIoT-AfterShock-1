import {
  Activity,
  BellOff,
  BellRing,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Cpu,
  MapPin,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Volume2,
  Zap,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { timeLabel } from '../lib/checkpoints';
import { useI18n } from '../lib/i18n';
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
  {
    key: 'GREEN',
    code: 'L0',
    label: 'ปกติ',
    freq: 440,
    activeBg: 'bg-[#34C759] border-[#1E7E34] shadow-[0_0_12px_rgba(52,199,89,0.75)]',
    pillActive: 'bg-[#34C759]/15 text-[#1E7E34] dark:text-[#30D158] border-[#34C759]/40',
  },
  {
    key: 'YELLOW',
    code: 'L1',
    label: 'เฝ้าระวัง',
    freq: 520,
    activeBg: 'bg-[#FFD60A] border-[#B28900] shadow-[0_0_12px_rgba(255,214,10,0.75)]',
    pillActive: 'bg-[#FFCC00]/20 text-[#8A5A00] dark:text-[#FFD60A] border-[#FFCC00]/50',
  },
  {
    key: 'ORANGE',
    code: 'L2',
    label: 'เตือน (ปานกลาง)',
    freq: 660,
    activeBg: 'bg-[#FF9500] border-[#C93400] shadow-[0_0_14px_rgba(255,149,0,0.8)]',
    pillActive: 'bg-[#FF9500]/16 text-[#B25000] dark:text-[#FF9F0A] border-[#FF9500]/45',
  },
  {
    key: 'RED',
    code: 'L3',
    label: 'เตือน (รุนแรง)',
    freq: 880,
    activeBg: 'bg-[#FF3B30] border-[#D70015] shadow-[0_0_16px_rgba(255,59,48,0.9)] animate-pulse',
    pillActive: 'bg-[#FF3B30]/16 text-[#D70015] dark:text-[#FF6961] border-[#FF3B30]/45',
  },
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
  const { pick } = useI18n();
  const [isPlayingTone, setIsPlayingTone] = useState(false);
  const [previewLevel, setPreviewLevel] = useState<number | null>(null);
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

  const displayLevel = previewLevel ?? effectivePayload?.level ?? 0;

  const stopTestTone = () => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setIsPlayingTone(false);
  };

  const playTestTone = (levelOverride?: number) => {
    if (isPlayingTone) {
      stopTestTone();
      return;
    }
    const lvl = levelOverride ?? displayLevel;
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = lvl >= 3 ? 'sawtooth' : 'sine';
      osc.frequency.value = LED_META[Math.min(3, Math.max(0, lvl))].freq;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => stopTestTone();
      osc.start();
      osc.stop(ctx.currentTime + 1.1);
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
    <div className="max-w-[1280px] mx-auto space-y-4">
      {mode === 'simulation' && onExitSimulation && (
        <SimulationBanner onExitSimulation={onExitSimulation} />
      )}

      {/* Compact Apple-style Title Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-[14px] bg-gradient-to-br from-[#FF453A] to-[#D70015] text-white flex items-center justify-center shadow-[0_8px_18px_-6px_rgba(255,59,48,0.5)] shrink-0">
            <Cpu className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl lg:text-2xl font-bold tracking-[-0.02em] text-base-content">
                {pick('อุปกรณ์เตือนแผ่นดินไหว ESP32', 'ESP32 Seismic Alert Device', 'ESP32 地震预警硬件')}
              </h1>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-primary/12 text-primary">
                {mode === 'simulation'
                  ? pick('ข้อมูลจำลอง', 'Simulated', '模拟数据')
                  : pick('Live · ทุก 15 วิ', 'Live · 15s Poll', '实时 · 每15秒')}
              </span>
            </div>
            <p className="text-xs text-secondary-ink">
              {pick(
                'จำลองฮาร์ดแวร์ ESP32 + จอ OLED + ไฟ LED 4 ระดับ + เสียง Buzzer อัจฉริยะ',
                'Interactive ESP32-WROOM-32 + SSD1306 OLED + 4-level LEDs + smart piezo buzzer',
                '交互式 ESP32-WROOM-32 + SSD1306 OLED + 4级LED灯 + 智能蜂鸣器模拟'
              )}
              {updatedText ? ` · ${pick('ตรวจล่าสุด', 'Updated', '更新于')} ${updatedText}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefreshIoT}
          className="ios-press inline-flex items-center gap-1.5 rounded-full bg-base-100 border border-base-300/70 px-4 py-2 text-xs font-semibold text-base-content hover:bg-base-200/70 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-primary" />
          {pick('เช็กสถานะล่าสุด', 'Refresh Status', '刷新状态')}
        </button>
      </div>

      {/* Fail-safe Empty / Stale State */}
      {!effectivePayload?.eventId || effectivePayload.stale ? (
        <section className="obs-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-warning/15 text-warning flex items-center justify-center shrink-0">
              <BellOff className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-bold text-base text-base-content">
                {effectivePayload?.stale
                  ? 'ข้อมูลล่าช้า — เข้าสู่โหมด Fail-Safe'
                  : 'ยังไม่มีข้อมูลสำหรับเหตุที่เลือก'}
              </h3>
              <p className="text-xs sm:text-sm text-secondary-ink mt-0.5">
                ปิดไฟ LED และเสียงเตือนอัตโนมัติระหว่างรอข้อมูลใหม่ เพื่อป้องกันการแสดงสถานะผิดพลาด
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshIoT}
            className="ios-press btn btn-sm btn-primary rounded-full px-5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            ลองใหม่
          </button>
        </section>
      ) : (
        <>
          {/* ======================== APPLE BENTO FEATURE SHOWCASE ======================== */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* LEFT (7 cols): Interactive ESP32 Hardware Stage */}
            <section className="obs-panel p-5 lg:col-span-7 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#007AFF]/14 text-[#007AFF] flex items-center justify-center">
                    <Activity className="w-4 h-4" />
                  </span>
                  <span className="font-bold text-sm">{pick('ตัวอย่างหน้าจอ ESP32 (จำลองบนเบราว์เซอร์)', 'ESP32 Screen Preview (Browser Simulation)', 'ESP32 屏幕预览（浏览器模拟）')}</span>
                </div>
                {previewLevel !== null && (
                  <button
                    type="button"
                    onClick={() => setPreviewLevel(null)}
                    className="text-[11px] font-semibold text-secondary hover:underline cursor-pointer"
                  >
                    กลับค่าจริง (L{effectivePayload.level})
                  </button>
                )}
              </div>

              {/* Hyper-Realistic FR-4 PCB Hardware Board (ESP32-WROOM-32 + SSD1306 OLED + Piezo Buzzer + 4x 5mm LEDs) */}
              <div className="relative rounded-[20px] bg-[#0b2319] border-2 border-[#1b4634] p-4 sm:p-5 text-[#e2ecef] shadow-[inset_0_2px_18px_rgba(0,0,0,0.65),0_12px_28px_-12px_rgba(0,0,0,0.45)] overflow-hidden">
                {/* Copper PCB Traces Background SVG */}
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
                  viewBox="0 0 600 220"
                  preserveAspectRatio="none"
                >
                  <g stroke="#34d399" strokeWidth="1.5" fill="none">
                    <path d="M125 65 H185 L205 85 H230" />
                    <path d="M125 82 H175 L195 102 H230" />
                    <path d="M125 135 H180 L205 160 H470" />
                    <path d="M125 150 H170 L195 175 H495" />
                    <path d="M430 62 H495" />
                    <path d="M430 92 H495" />
                    <path d="M430 122 H495" />
                    <path d="M430 152 H495" />
                  </g>
                  <g fill="#d4af37">
                    <circle cx="185" cy="65" r="2.2" />
                    <circle cx="195" cy="102" r="2.2" />
                    <circle cx="470" cy="160" r="2.2" />
                  </g>
                </svg>

                {/* 4 Gold-Plated Corner Mounting Holes */}
                {[
                  'top-2 left-2',
                  'top-2 right-2',
                  'bottom-2 left-2',
                  'bottom-2 right-2',
                ].map((pos) => (
                  <span
                    key={pos}
                    aria-hidden="true"
                    className={`absolute ${pos} w-3.5 h-3.5 rounded-full bg-gradient-to-br from-[#f6d365] via-[#d4af37] to-[#8c6d1f] flex items-center justify-center shadow-sm`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#07150f]" />
                  </span>
                ))}

                {/* PCB Silkscreen Label */}
                <div className="relative z-10 flex items-center justify-between text-[9px] font-data tracking-widest text-emerald-200/55 mb-3 px-4">
                  <span>ASEAN-SEISMO-NODE REV 2.4</span>
                  <span>3.3V · I2C · GPIO12-27</span>
                </div>

                {/* Main Components Row */}
                <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-4 px-1">
                  {/* 1. Authentic ESP32-WROOM-32 Module with PCB Wi-Fi Antenna & USB-C */}
                  <div className="relative flex flex-col items-center shrink-0 select-none">
                    {/* Black PCB Antenna Section with Gold Meander Trace */}
                    <div className="w-24 h-6 rounded-t-md bg-[#111418] border border-white/15 border-b-0 flex items-center justify-center overflow-hidden">
                      <svg viewBox="0 0 80 18" className="w-20 h-4" aria-hidden="true">
                        <path
                          d="M6 15 V4 H16 V13 H24 V4 H34 V13 H42 V4 H52 V13 H60 V4 H74 V15"
                          fill="none"
                          stroke="#d4af37"
                          strokeWidth="2.2"
                          strokeLinecap="square"
                        />
                      </svg>
                    </div>
                    {/* Brushed Aluminum RF Shield Can */}
                    <div className="w-24 h-24 rounded-b-md bg-gradient-to-br from-[#e2e7ec] via-[#bcc4cc] to-[#8a949e] border border-[#68737b] shadow-[inset_0_1px_1px_rgba(255,255,255,0.85),0_4px_10px_rgba(0,0,0,0.45)] text-[#263038] flex flex-col items-center justify-center p-2">
                      <span className="font-data text-[8px] font-bold tracking-widest opacity-60">ESPRESSIF</span>
                      <span className="font-data text-[11px] font-extrabold tracking-tight mt-0.5">ESP-WROOM-32</span>
                      <span className="font-data text-[7.5px] opacity-70 mt-0.5">Wi-Fi · BLE 2.4GHz</span>
                      <div className="flex items-center gap-1 mt-2">
                        <span className="px-1 py-0.5 rounded bg-black/15 font-data text-[7px] font-bold">EN</span>
                        <span className="px-1 py-0.5 rounded bg-black/15 font-data text-[7px] font-bold">BOOT</span>
                      </div>
                    </div>
                    {/* USB-C Metallic Port */}
                    <div className="w-10 h-2.5 rounded-b bg-gradient-to-b from-[#d1d5db] to-[#6b7280] border border-black/40 shadow-sm" />
                    {/* Gold Header Pin Dots */}
                    <div className="flex items-center gap-1 mt-1.5">
                      {Array.from({ length: 10 }).map((_, i) => (
                        <span key={i} className="w-1.5 h-1.5 rounded-full bg-[#d4af37] ring-1 ring-black/40" />
                      ))}
                    </div>
                  </div>

                  {/* 2. Authentic 0.96" SSD1306 Dual-Color (Yellow/Cyan) OLED Module */}
                  <div className="flex-1 w-full rounded-xl bg-[#0e2d52] border border-[#2c5d99] p-2 shadow-[0_6px_16px_rgba(0,0,0,0.5)]">
                    {/* Top I2C Solder Pads */}
                    <div className="flex items-center justify-center gap-3 pb-1.5 text-[8px] font-data text-sky-200/80">
                      {['GND', 'VCC', 'SCL', 'SDA'].map((pin) => (
                        <span key={pin} className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-gradient-to-br from-[#f6d365] to-[#b08a1e] inline-block" />
                          {pin}
                        </span>
                      ))}
                    </div>

                    {/* Glossy Black OLED Glass Screen */}
                    <div className="relative rounded-lg bg-[#03070b] border border-white/15 p-3 font-data overflow-hidden shadow-[inset_0_0_24px_rgba(0,0,0,0.95)]">
                      {/* Diagonal Glass Reflection Sheen */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-8 -left-8 w-40 h-28 rotate-[-18deg] bg-gradient-to-b from-white/[0.08] to-transparent"
                      />
                      {/* SSD1306 Yellow Top Band (16px equivalent) */}
                      <div className="flex items-center justify-between text-[10px] font-bold text-[#fde047] border-b border-[#fde047]/20 pb-1">
                        <span>{previewLevel !== null ? 'TEST MODE' : mode.toUpperCase()}</span>
                        <span>{LED_META[displayLevel].code} · {LED_META[displayLevel].label}</span>
                      </div>
                      {/* SSD1306 Cyan Main Display Zone */}
                      <div className="flex items-center gap-3 py-1.5">
                        <svg
                          viewBox="0 0 64 32"
                          className="w-12 h-8 text-[#22d3ee] drop-shadow-[0_0_6px_rgba(34,211,238,0.7)] shrink-0"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          aria-hidden="true"
                        >
                          <path
                            d="M2 16h12l4-10 6 20 6-24 5 18 4-4h23"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <div className="min-w-0">
                          <div className="text-2xl font-bold text-[#a5f3fc] drop-shadow-[0_0_8px_rgba(34,211,238,0.55)] leading-none">
                            M{effectivePayload.mag.toFixed(1)}
                          </div>
                          <div className="text-[11px] text-[#38bdf8] mt-1">
                            MMI {effectivePayload.mmi.toFixed(1)} · {Math.round(effectivePayload.distKm)} km
                          </div>
                        </div>
                      </div>
                      <div className="text-[10px] text-[#67e8f9]/85 truncate">
                        AS {effectivePayload.watchLevel ? '48h' : '24h'}:{' '}
                        {((effectivePayload.asProb24hM4 ?? 0) * 100).toFixed(1)}%
                        {effectivePayload.checkpointHours != null
                          ? ` · รอบ ${timeLabel(effectivePayload.checkpointHours)}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  {/* 3. Realistic 4x 5mm Dome LEDs + Cylindrical Piezo Buzzer */}
                  <div className="flex sm:flex-col items-center gap-3 shrink-0">
                    {/* 4x 5mm Dome LEDs */}
                    <div className="flex sm:flex-col gap-2">
                      {LED_META.map((led, idx) => {
                        const isOn = idx <= displayLevel;
                        return (
                          <button
                            key={led.key}
                            type="button"
                            onClick={() => setPreviewLevel(idx)}
                            title={`ทดลองดูไฟ ${led.code} (${led.label})`}
                            className="flex items-center gap-2 cursor-pointer group"
                          >
                            <span
                              className={`relative w-4 h-4 rounded-full border transition-all flex items-center justify-center ${
                                isOn ? led.activeBg : 'bg-[#1a2420] border-white/15 group-hover:border-white/35'
                              }`}
                            >
                              {/* Specular Dome Highlight */}
                              <span className="w-1.5 h-1 rounded-full bg-white/70 absolute top-0.5 left-0.5 rotate-[-25deg]" />
                            </span>
                            <span className="font-data text-[10.5px] font-bold text-emerald-100/80 group-hover:text-white">
                              {led.code}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Piezo Buzzer Cylinder */}
                    <button
                      type="button"
                      onClick={() => playTestTone()}
                      title="แตะที่ Buzzer เพื่อทดสอบเสียง"
                      className={`relative w-11 h-11 rounded-full bg-gradient-to-br from-[#2a2e33] to-[#111316] border-2 border-[#3f464e] flex items-center justify-center shadow-md cursor-pointer transition-transform active:scale-95 ${
                        isPlayingTone ? 'ring-4 ring-[#ff3b30]/50 animate-pulse' : ''
                      }`}
                    >
                      <span className="w-3 h-3 rounded-full bg-[#050607] border border-white/20" />
                      <span className="absolute top-1 right-2 font-data text-[7px] text-white/60">+</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Interactive LED Level Selector + Buzzer Test Button */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 gap-2">
                  {LED_META.map((led, idx) => {
                    const active = idx === displayLevel;
                    return (
                      <button
                        key={led.key}
                        type="button"
                        onClick={() => setPreviewLevel(idx)}
                        className={`ios-press rounded-2xl px-2.5 py-2 text-left border cursor-pointer ${
                          active
                            ? led.pillActive
                            : 'bg-base-200/60 border-transparent text-secondary-ink hover:bg-base-200'
                        }`}
                      >
                        <div className="font-data text-xs font-bold">{led.code}</div>
                        <div className="text-[10.5px] truncate">{led.label}</div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => playTestTone()}
                  className={`ios-press w-full rounded-2xl py-3 px-4 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm ${
                    isPlayingTone
                      ? 'bg-[#FF3B30] text-white'
                      : 'bg-primary text-white hover:opacity-92'
                  }`}
                >
                  {isPlayingTone ? (
                    <>
                      <Square className="w-4 h-4 fill-current" />
                      <span>กำลังเล่นเสียงจำลองบนเบราว์เซอร์ ({LED_META[displayLevel].freq} Hz) — แตะเพื่อหยุด</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>{pick(`ทดสอบเสียงบนเครื่องนี้ (ระดับ ${LED_META[displayLevel].code})`, `Test Sound on This Device (${LED_META[displayLevel].code})`, `在本机测试警报音 (${LED_META[displayLevel].code})`)}</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* RIGHT (5 cols): 2x2 Highlighted Apple Bento Feature Cards */}
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Feature 1: Auto-Polling */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#007AFF]/14 text-[#007AFF] flex items-center justify-center">
                    <Radio className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#007AFF]/12 text-[#007AFF]">
                    15 วิ
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">ดึงข้อมูลอัตโนมัติ</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    ESP32 ยิง HTTPS GET ทุก 15 วินาที ใช้พลังงานต่ำ ไม่ต้องเปิด WebSocket ค้างไว้
                  </p>
                </div>
              </div>

              {/* Feature 2: Smart Anti-Spam Buzzer */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#AF52DE]/14 text-[#AF52DE] flex items-center justify-center">
                    <Zap className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#AF52DE]/12 text-[#AF52DE]">
                    1× / เหตุ
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">กันเสียงดังซ้ำ</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    จำ <code className="font-data text-[11px]">lastAlertId</code> เตือนครั้งเดียวต่อเหตุ และปิดเสียงอัตโนมัติเมื่อเกิน 30 นาที
                  </p>
                </div>
              </div>

              {/* Feature 3: Site-Specific MMI */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#FF9500]/14 text-[#FF9500] flex items-center justify-center">
                    <MapPin className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]">
                    MMI {effectivePayload.mmi.toFixed(1)}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">ประเมินเฉพาะจุดตั้ง</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    คำนวณแรงสั่นตามพิกัด <span className="font-data">{userLat.toFixed(2)}, {userLon.toFixed(2)}</span> ห่าง {Math.round(effectivePayload.distKm).toLocaleString()} กม.
                  </p>
                </div>
              </div>

              {/* Feature 4: Fail-Safe Guard */}
              <div className="obs-panel p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-[13px] bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158] flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </span>
                  <span className="font-data text-xs font-bold px-2 py-0.5 rounded-full bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]">
                    {effectivePayload.shouldAlert ? 'ALERT' : 'SILENT'}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-base-content">โหมด Fail-Safe</h3>
                  <p className="text-xs text-secondary-ink mt-1 leading-relaxed">
                    หากขาดการเชื่อมต่อหรือข้อมูลเก่า ระบบจะไม่แสดงไฟเขียวหลอกและปิดเสียงทันที
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* ======================== ALERT ENGINE VERDICT + COLLAPSIBLE JSON ======================== */}
          <section className="obs-panel overflow-hidden">
            <div className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    effectivePayload.shouldAlert
                      ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                      : 'bg-base-200 text-secondary-ink'
                  }`}
                >
                  {effectivePayload.shouldAlert ? (
                    <BellRing className="w-5 h-5" />
                  ) : (
                    <BellOff className="w-5 h-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-secondary-ink">
                    สถานะการทำงานจริงของบอร์ดตอนนี้
                  </div>
                  <p className="text-sm font-bold text-base-content">
                    {ALERT_REASON_THAI[effectivePayload.alertReason ?? 'NORMAL'] ??
                      ALERT_REASON_THAI.NORMAL}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={copyPayload}
                className="ios-press inline-flex items-center gap-1.5 rounded-full bg-base-200 hover:bg-base-300/70 px-3.5 py-1.5 text-xs font-semibold text-base-content cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'คัดลอก JSON แล้ว' : 'คัดลอก Payload'}</span>
              </button>
            </div>

            {/* Collapsible Developer JSON Inspector */}
            <details className="group border-t border-base-300/70 bg-base-200/35">
              <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-semibold text-secondary-ink flex items-center justify-between gap-2 list-none hover:text-base-content">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Code2 className="w-3.5 h-3.5 text-secondary shrink-0" />
                  <span className="truncate font-data">GET {endpointUrl}</span>
                </span>
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180 shrink-0" />
              </summary>
              <div className="p-4 pt-2">
                <pre className="rounded-2xl bg-[#0e1419] text-[#d6e6ec] font-data text-xs p-4 overflow-x-auto max-h-[260px] thin-scroll">
                  {JSON.stringify(effectivePayload, null, 2)}
                </pre>
              </div>
            </details>
          </section>
        </>
      )}
    </div>
  );
}
