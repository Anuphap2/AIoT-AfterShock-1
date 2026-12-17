import { AlertTriangle, CheckCircle2, Clock, FlaskConical, MapPin, ShieldAlert } from 'lucide-react';
import {
  describeAftershockChance,
  describeMagnitude,
  describeShaking,
  formatRelativeThaiTime,
  formatShortThaiDateTime,
  primaryAftershockProb,
} from '../lib/humanize';
import type { PredictionResult } from '../types';

interface HumanStatusHeroProps {
  prediction: PredictionResult | null;
  locationLabel: string;
  busy: boolean;
}

const TONE_CARD = {
  safe: 'border-success/40 bg-success/5',
  watch: 'border-accent/45 bg-accent/5',
  alert: 'border-warning/50 bg-warning/8',
  critical: 'border-error/60 bg-error/10',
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

export function HumanStatusHero({ prediction, locationLabel, busy }: HumanStatusHeroProps) {
  if (!prediction) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-5">
        <div className="text-sm text-base-content/75">
          {busy
            ? 'กำลังประเมินผลกระทบ ณ ตำแหน่งของคุณ...'
            : 'เลือกเหตุการณ์แผ่นดินไหวจากรายการด้านขวา หรือกดจุดบนแผนที่เพื่อดูผลกระทบ ณ ตำแหน่งของคุณ'}
        </div>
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
      className={`bg-base-100 border-2 rounded-box p-4 sm:p-6 space-y-4 ${TONE_CARD[shaking.tone]}`}
      aria-live="polite"
    >
      {isSim && (
        <div className="flex items-center gap-2 rounded-box bg-accent/15 border border-accent/40 px-3 py-2 text-xs font-medium text-base-content">
          <FlaskConical className="w-4 h-4 text-accent shrink-0" />
          <span>กำลังดูผลจากโหมดจำลองเหตุการณ์ ตัวเลขด้านล่างไม่ใช่แผ่นดินไหวจริง</span>
        </div>
      )}

      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="flex items-start gap-2 rounded-box bg-warning/15 border border-warning/45 px-3 py-2 text-xs text-base-content">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <span>{prediction.simulationMeta.escalationNote}</span>
        </div>
      )}

      {/* Primary Human Answer: Am I safe at my location? */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${TONE_BADGE[shaking.tone]} gap-1.5 py-2.5 px-3 font-semibold`}>
              {shaking.tone === 'safe' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              {shaking.headline}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-base-content/75">
              <MapPin className="w-3.5 h-3.5 text-primary" />
              ตำแหน่งของคุณ: <strong className="text-base-content">{locationLabel}</strong>
            </span>
          </div>

          <p className="text-sm sm:text-base text-base-content leading-relaxed">
            {shaking.action}
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-base-content/75 pt-0.5">
            <span>
              เหตุการณ์ที่เลือก:{' '}
              <strong className="text-base-content">
                {event.magType} {event.mag.toFixed(1)} ({describeMagnitude(event.mag)})
              </strong>{' '}
              ที่ {event.place}
            </span>
            <span>
              ห่างจากคุณ <strong className="font-data text-base-content">{siteImpact.epicentralDistKm} กม.</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {isSim ? 'เหตุการณ์จำลอง' : `${formatRelativeThaiTime(event.timeMs)} (${formatShortThaiDateTime(event.timeMs)})`}
            </span>
          </div>
        </div>

        {/* Secondary Human Answer: Will there be an aftershock? */}
        <div className="bg-base-100 border border-base-300 rounded-box p-4 lg:w-80 shrink-0 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-base-content/75">
              โอกาสอาฟเตอร์ช็อกใน 24 ชม. ข้างหน้า
            </span>
            <span className={`badge badge-sm ${TONE_BADGE[aftershock.tone]} font-medium`}>
              {aftershock.label}
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="font-data text-3xl font-bold text-base-content">
              {mlComparison.stale ? 'รอข้อมูล' : `${probPct.toFixed(1)}%`}
            </span>
            <span className="text-xs text-base-content/65">
              (ขนาด M4 ขึ้นไป)
            </span>
          </div>

          {!mlComparison.stale && (
            <div className="w-full h-2 rounded-full bg-base-200 overflow-hidden" aria-hidden="true">
              <div
                className={`h-full rounded-full transition-all ${TONE_BAR[aftershock.tone]}`}
                style={{ width: `${Math.min(100, Math.max(3, probPct))}%` }}
              />
            </div>
          )}

          <p className="text-xs text-base-content/75 leading-relaxed">
            {mlComparison.stale
              ? 'ข้อมูลจากแหล่งภายนอกยังไม่อัปเดต รอซิงก์ข้อมูลล่าสุดก่อนประเมิน'
              : aftershock.detail}
          </p>

          <div className="text-[11px] text-base-content/65 pt-1 border-t border-base-300/70">
            ช่วงที่ควรติดตามต่อประมาณ <strong className="font-data text-base-content">{watchWindowDays} วัน</strong> หลังเหตุหลัก
          </div>
        </div>
      </div>

      {siteImpact.inBangkokBasin && (
        <p className="text-xs text-base-content/80 bg-base-100/80 border border-base-300 rounded-box px-3 py-2">
          ตำแหน่งของคุณอยู่ในเขตแอ่งดินอ่อนกรุงเทพฯ และปริมณฑล ซึ่งขยายแรงสั่นสะเทือนได้มากกว่าพื้นดินแข็ง โดยเฉพาะผู้ที่อยู่บนอาคารสูง
        </p>
      )}
    </section>
  );
}
