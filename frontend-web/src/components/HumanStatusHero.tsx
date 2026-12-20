import { AlertTriangle, CheckCircle2, Clock, FlaskConical, MapPin, ShieldAlert } from 'lucide-react';
import {
  describeAftershockChance,
  describeMagnitude,
  describeShaking,
  formatRelativeThaiTime,
  primaryAftershockProb,
} from '../lib/humanize';
import type { PredictionResult } from '../types';

interface HumanStatusHeroProps {
  prediction: PredictionResult | null;
  locationLabel: string;
  busy: boolean;
  onChangeLocationClick: () => void;
}

const TONE_SURFACE = {
  safe: 'border-success/35 bg-success/[0.04]',
  watch: 'border-accent/40 bg-accent/[0.05]',
  alert: 'border-warning/45 bg-warning/[0.07]',
  critical: 'border-error/55 bg-error/[0.08]',
} as const;

const TONE_ICON_BG = {
  safe: 'bg-success text-success-content',
  watch: 'bg-accent text-accent-content',
  alert: 'bg-warning text-warning-content',
  critical: 'bg-error text-error-content',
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
  locationLabel,
  busy,
  onChangeLocationClick,
}: HumanStatusHeroProps) {
  if (!prediction) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-6">
        <p className="text-sm text-base-content/75">
          {busy
            ? 'กำลังเช็กผลกระทบ ณ ตำแหน่งของคุณ...'
            : 'เลือกเหตุแผ่นดินไหวจากรายการด้านล่างเพื่อดูว่ากระทบจุดที่คุณอยู่หรือไม่'}
        </p>
      </section>
    );
  }

  const { event, siteImpact, mlComparison, watchWindowDays } = prediction;
  const shaking = describeShaking(siteImpact.estimatedMmi);
  const prob = primaryAftershockProb(prediction);
  const probPct = Math.round(prob * 1000) / 10;
  const policy = mlComparison.alertPolicy ?? null;
  const latch = mlComparison.latch ?? null;
  const effectiveWatchLevel: 'MONITOR' | 'WATCH' | 'ELEVATED' | null = latch?.latched
    ? 'ELEVATED'
    : policy
      ? policy.tier === 'NORMAL'
        ? 'MONITOR'
        : policy.tier
      : (mlComparison.watch?.level ?? null);
  const aftershock = describeAftershockChance(prob, effectiveWatchLevel);
  const policyReason = latch?.latched && latch.reason ? latch.reason : (policy?.reason ?? null);
  const activeLatchHours = latch?.latched ? (latch.latchHours ?? 48) : (policy?.latchHours ?? 0);
  const isSim = prediction.mode === 'simulation';

  return (
    <section
      className={`bg-base-100 border-2 rounded-box p-5 sm:p-6 space-y-4 ${TONE_SURFACE[shaking.tone]}`}
      aria-live="polite"
    >
      {isSim && (
        <div className="flex items-center gap-2 rounded-box bg-accent/15 border border-accent/35 px-3.5 py-2 text-xs font-medium text-base-content">
          <FlaskConical className="w-4 h-4 text-accent shrink-0" />
          <span>โหมดจำลองเหตุการณ์ — ตัวเลขด้านล่างเป็นการทดสอบ ไม่ใช่แผ่นดินไหวจริง</span>
        </div>
      )}

      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="flex items-start gap-2 rounded-box bg-warning/15 border border-warning/40 px-3.5 py-2 text-xs text-base-content">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <span>{prediction.simulationMeta.escalationNote}</span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        {/* Main Answer: Am I safe here? */}
        <div className="flex items-start gap-3.5 sm:gap-4 max-w-2xl">
          <div
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${TONE_ICON_BG[shaking.tone]}`}
          >
            {shaking.tone === 'safe' ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <ShieldAlert className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-base-content/70">
              <span>ผลกระทบที่</span>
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
                {isSim ? 'เหตุจำลอง' : formatRelativeThaiTime(event.timeMs)}
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-base-content leading-snug">
              {shaking.headline}
            </h2>

            <p className="text-sm sm:text-base text-base-content/85 leading-relaxed">
              {shaking.action}
            </p>

            <p className="text-xs sm:text-sm text-base-content/70 pt-1">
              ขนาด <strong className="font-data text-base-content">{event.mag.toFixed(1)}</strong>{' '}
              ({describeMagnitude(event.mag)}) ที่ <strong className="text-base-content">{event.place}</strong>{' '}
              · ห่างจากคุณ <strong className="font-data text-base-content">{Math.round(siteImpact.epicentralDistKm).toLocaleString()} กม.</strong>
            </p>
          </div>
        </div>

        {/* Clean Aftershock Meter */}
        <div className="bg-base-100 border border-base-300 rounded-box p-4 lg:w-72 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-base-content/75">
              {mlComparison.watch ? 'โอกาสอาฟเตอร์ช็อก (48 ชม. หลังเหตุ)' : 'โอกาสอาฟเตอร์ช็อกใน 24 ชม.'}
            </span>
            <span
              className={`badge badge-sm font-medium ${
                mlComparison.stale ? 'badge-ghost' : TONE_BADGE[aftershock.tone]
              }`}
            >
              {mlComparison.stale ? 'ข้อมูลแคช' : aftershock.label}
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="font-data text-2xl sm:text-3xl font-bold text-base-content">
              {`${mlComparison.stale ? '~' : ''}${probPct.toFixed(1)}%`}
            </span>
            <span className="text-xs text-base-content/60">(ลูกขนาด M4+)</span>
          </div>

          <div className="w-full h-2 rounded-full bg-base-200 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full rounded-full transition-all ${
                mlComparison.stale ? 'bg-base-content/35' : TONE_BAR[aftershock.tone]
              }`}
              style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
            />
          </div>

          <p className="text-xs text-base-content/75 leading-relaxed">
            {mlComparison.stale
              ? 'ค่าประมาณเบื้องต้นระหว่างรอซิงก์ข้อมูลล่าสุด'
              : policyReason
                ? policyReason
                : `ควรติดตามต่อประมาณ ${watchWindowDays} วัน`}
          </p>

          {!mlComparison.stale && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-base-content/65">
              {effectiveWatchLevel === 'ELEVATED' ? (
                <span className="badge badge-error badge-outline badge-xs font-medium">
                  เตือนเสียงได้{activeLatchHours > 0 ? ` · คงสถานะ ${activeLatchHours} ชม.` : ''}
                </span>
              ) : effectiveWatchLevel === 'WATCH' ? (
                <span className="badge badge-warning badge-outline badge-xs font-medium">
                  เฝ้าระวังเงียบ · ไม่ส่งเสียงเตือน
                </span>
              ) : null}
              <span>ติดตาม ~{watchWindowDays} วัน</span>
            </div>
          )}
        </div>
      </div>

      {siteImpact.inBangkokBasin && (
        <p className="text-xs text-base-content/75 bg-base-100/80 border border-base-300 rounded-box px-3.5 py-2">
          จุดที่คุณเลือกอยู่ในเขตดินอ่อนกรุงเทพฯ และปริมณฑล ซึ่งอาจรู้สึกสั่นมากกว่าพื้นที่อื่นหากอยู่บนอาคารสูง
        </p>
      )}
    </section>
  );
}
