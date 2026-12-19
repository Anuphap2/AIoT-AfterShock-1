import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  MapPin,
  Radio,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import {
  describeAftershockChance,
  describeMagnitude,
  describeShaking,
  formatRelativeThaiTime,
  primaryAftershockProb,
} from '../lib/humanize';
import { formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

interface HumanStatusHeroProps {
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  locationLabel: string;
  busy: boolean;
  onChangeLocationClick: () => void;
  onSwitchToSimulation?: () => void;
}

const TONE_SURFACE = {
  safe: 'border-success/30 bg-gradient-to-br from-success/[0.06] via-base-100 to-base-100',
  watch: 'border-accent/35 bg-gradient-to-br from-accent/[0.07] via-base-100 to-base-100',
  alert: 'border-warning/45 bg-gradient-to-br from-warning/[0.08] via-base-100 to-base-100',
  critical: 'border-error/50 bg-gradient-to-br from-error/[0.09] via-base-100 to-base-100',
} as const;

const TONE_ICON_BG = {
  safe: 'bg-success text-success-content shadow-sm',
  watch: 'bg-accent text-accent-content shadow-sm',
  alert: 'bg-warning text-warning-content shadow-sm',
  critical: 'bg-error text-error-content shadow-sm',
} as const;

const TONE_BADGE = {
  safe: 'badge-success',
  watch: 'badge-accent',
  alert: 'badge-warning',
  critical: 'badge-error',
} as const;

const TONE_BAR = {
  safe: 'bg-success',
  watch: 'bg-accent',
  alert: 'bg-warning',
  critical: 'bg-error',
} as const;

export function HumanStatusHero({
  prediction,
  mode,
  locationLabel,
  busy,
  onChangeLocationClick,
  onSwitchToSimulation,
}: HumanStatusHeroProps) {
  if (!prediction) {
    if (busy) {
      return (
        <section className="surface-card p-4 sm:p-5" aria-busy="true" aria-label="กำลังประเมินผลกระทบ">
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            <div className="flex items-start gap-3.5 flex-1">
              <div className="w-11 h-11 rounded-full skeleton-shimmer shrink-0" />
              <div className="space-y-2.5 flex-1 max-w-xl">
                <div className="h-3 w-36 rounded skeleton-shimmer" />
                <div className="h-6 w-3/4 rounded skeleton-shimmer" />
                <div className="h-4 w-full rounded skeleton-shimmer" />
              </div>
            </div>
            <div className="h-20 lg:w-64 rounded-xl skeleton-shimmer shrink-0" />
          </div>
        </section>
      );
    }

    const isSim = mode === 'simulation';

    return (
      <section className="surface-card px-4 py-3.5 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              isSim ? 'bg-accent/15 text-accent' : 'bg-primary/12 text-primary'
            }`}
          >
            {isSim ? <FlaskConical className="w-4 h-4" /> : <Radio className="w-4 h-4" />}
          </div>
          <p className="text-sm text-base-content/80 leading-snug">
            {isSim ? (
              <>เลือกเหตุการณ์จำลองด้านบน หรือคลิกวางจุดเกิดเหตุบนแผนที่ เพื่อคำนวณแรงสั่นสะเทือนที่ {locationLabel}</>
            ) : (
              <>
                เลือกเหตุแผ่นดินไหวจากรายการ
                <span className="hidden lg:inline">ด้านขวา</span>
                <span className="lg:hidden">ด้านล่าง</span>
                เพื่อเช็กผลกระทบและโอกาสอาฟเตอร์ช็อกที่ {locationLabel}
              </>
            )}
          </p>
        </div>

        {!isSim && onSwitchToSimulation && (
          <button
            type="button"
            onClick={onSwitchToSimulation}
            className="btn btn-sm btn-ghost text-accent border border-accent/30 hover:bg-accent/10 min-h-[36px] shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            ลองจำลองเหตุ
          </button>
        )}
      </section>
    );
  }

  const { event, siteImpact, mlComparison, watchWindowDays } = prediction;
  const shaking = describeShaking(siteImpact.estimatedMmi);
  const prob = primaryAftershockProb(prediction);
  const probPct = Math.round(prob * 1000) / 10;
  const aftershock = describeAftershockChance(prob, mlComparison.watch?.level ?? null);
  const isSim = prediction.mode === 'simulation';

  return (
    <section
      className={`surface-card p-4 sm:p-5 space-y-3.5 transition-colors duration-200 ${TONE_SURFACE[shaking.tone]}`}
      aria-live="polite"
    >
      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="flex items-start gap-2 rounded-lg bg-warning/15 border border-warning/35 px-3 py-2 text-xs text-base-content">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <span>{prediction.simulationMeta.escalationNote}</span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 lg:gap-6">
        {/* Main Answer: Safety Verdict */}
        <div className="flex items-start gap-3.5 max-w-2xl min-w-0">
          <div
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${TONE_ICON_BG[shaking.tone]}`}
          >
            {shaking.tone === 'safe' ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <ShieldAlert className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70">
              {isSim && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 text-accent px-2 py-0.5 font-semibold">
                  <FlaskConical className="w-3 h-3" />
                  จำลอง
                </span>
              )}
              <button
                type="button"
                onClick={onChangeLocationClick}
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                title="เปลี่ยนตำแหน่งของคุณ"
              >
                <MapPin className="w-3.5 h-3.5" />
                {locationLabel}
              </button>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {isSim ? 'สถานการณ์สมมติ' : formatRelativeThaiTime(event.timeMs)}
              </span>
            </div>

            <h2 className="text-lg sm:text-2xl font-bold text-base-content leading-snug tracking-tight">
              {shaking.headline}
            </h2>

            <p className="text-sm text-base-content/80 leading-relaxed max-w-[65ch]">
              {shaking.action}
            </p>

            {/* Compact Event Metrics Strip */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-base-content/75">
              <span className="inline-flex items-center gap-1 bg-base-200/75 border border-base-300/80 rounded-md px-2 py-0.5">
                ขนาด <strong className="font-data text-base-content">M{event.mag.toFixed(1)}</strong>
                <span className="text-base-content/60">({describeMagnitude(event.mag)})</span>
              </span>
              <span className="inline-flex items-center gap-1 bg-base-200/75 border border-base-300/80 rounded-md px-2 py-0.5">
                ห่าง <strong className="font-data text-base-content">{Math.round(siteImpact.epicentralDistKm).toLocaleString()} กม.</strong>
              </span>
              <span className="inline-flex items-center gap-1 bg-base-200/75 border border-base-300/80 rounded-md px-2 py-0.5">
                <Waves className="w-3 h-3 text-primary" />
                คลื่น S <strong className="font-data text-base-content">{formatThaiDuration(siteImpact.sWaveSec)}</strong>
              </span>
              <span className="truncate max-w-[260px] sm:max-w-[340px] text-base-content/70" title={event.place}>
                {event.place}
              </span>
            </div>
          </div>
        </div>

        {/* Clean Aftershock Risk Gauge */}
        <div className="border-t border-base-300/80 pt-3.5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 lg:w-[270px] shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-base-content/75">
              {mlComparison.watch ? 'โอกาสอาฟเตอร์ช็อก (48 ชม.)' : 'โอกาสอาฟเตอร์ช็อก (24 ชม.)'}
            </span>
            <span
              className={`badge badge-sm font-medium ${
                mlComparison.stale ? 'badge-ghost' : TONE_BADGE[aftershock.tone]
              }`}
            >
              {mlComparison.stale ? 'ข้อมูลแคช' : aftershock.label}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <span className="font-data text-3xl font-bold text-base-content tracking-tight leading-none">
              {`${mlComparison.stale ? '~' : ''}${probPct.toFixed(1)}%`}
            </span>
            <span className="text-[11px] text-base-content/60">ขนาด M4 ขึ้นไป</span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-base-200 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                mlComparison.stale ? 'bg-base-content/35' : TONE_BAR[aftershock.tone]
              }`}
              style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
            />
          </div>

          <p className="text-xs text-base-content/65">
            {mlComparison.stale
              ? 'ค่าประมาณเบื้องต้นระหว่างรอข้อมูลล่าสุด'
              : `ควรติดตามต่อเนื่องประมาณ ${watchWindowDays} วัน`}
          </p>
        </div>
      </div>

      {siteImpact.inBangkokBasin && (
        <div className="text-xs text-base-content/75 bg-info/[0.06] border border-info/25 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-info shrink-0 mt-0.5" />
          <span>
            พื้นที่ที่คุณเลือกอยู่ในแอ่งดินอ่อนกรุงเทพฯ และปริมณฑล อาจรู้สึกสั่นมากกว่าพื้นที่ทั่วไปหากอยู่บนอาคารสูง
          </span>
        </div>
      )}
    </section>
  );
}
