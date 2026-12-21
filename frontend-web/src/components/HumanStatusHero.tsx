import {
  Activity,
  AlertTriangle,
  List,
  Map as MapIcon,
  MapPin,
} from 'lucide-react';
import {
  describeAftershockChance,
  describeMagnitude,
  describeShaking,
  primaryAftershockProb,
} from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import type { PredictionResult } from '../types';
import { SafetyPictogram, type SafetyPose } from './SafetyPictogram';

interface HumanStatusHeroProps {
  prediction: PredictionResult | null;
  mode: 'live' | 'simulation';
  locationLabel: string;
  busy: boolean;
  onChangeLocationClick: () => void;
  onMobileViewChange?: (view: 'list' | 'map') => void;
  mobileView?: 'list' | 'map';
}

const TONE_BORDER = {
  safe: 'tone-safe-border',
  watch: 'tone-watch-border',
  alert: 'tone-alert-border',
  critical: 'tone-critical-border',
} as const;

const TONE_TEXT = {
  safe: 'tone-safe-text',
  watch: 'tone-watch-text',
  alert: 'tone-alert-text',
  critical: 'tone-critical-text',
} as const;

const TONE_BAR = {
  safe: 'bg-primary',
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
  onMobileViewChange,
  mobileView,
}: HumanStatusHeroProps) {
  const { lang, pick } = useI18n();
  if (!prediction) {
    if (busy) {
      return (
        <section
          className="obs-panel p-4 sm:p-5"
          aria-busy="true"
          aria-label="กำลังประเมินผลกระทบ"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-8 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full skeleton-shimmer shrink-0" />
              <div className="space-y-2 flex-1 max-w-md">
                <div className="h-3.5 w-36 rounded skeleton-shimmer" />
                <div className="h-7 w-3/4 rounded skeleton-shimmer" />
                <div className="h-4 w-2/3 rounded skeleton-shimmer" />
              </div>
            </div>
            <div className="lg:col-span-4 space-y-2">
              <div className="h-3.5 w-40 rounded skeleton-shimmer" />
              <div className="h-8 w-24 rounded skeleton-shimmer" />
              <div className="h-2.5 w-full rounded-full skeleton-shimmer" />
            </div>
          </div>
        </section>
      );
    }

    const isSim = mode === 'simulation';

    return (
      <section className="obs-panel px-4 py-4 sm:px-6 sm:py-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-base-content leading-snug">
              {isSim
                ? `เลือกสถานการณ์จำลอง เพื่อดูผลประเมินที่ ${locationLabel}`
                : `เลือกเหตุเพื่อดูแรงสั่นที่ ${locationLabel}`}
            </h2>
            <p className="text-xs sm:text-sm text-secondary-ink">
              {isSim
                ? 'เลือกสถานการณ์ด้านบน หรือคลิก “ปักจุดเอง” เพื่อวางจุดเกิดเหตุบนแผนที่'
                : 'เลือกเหตุแผ่นดินไหวจากรายการเพื่อดูระดับการสั่น (MMI) และโอกาสอาฟเตอร์ช็อก'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onChangeLocationClick}
          className="btn btn-sm btn-outline border-base-300 min-h-[40px] gap-1.5"
        >
          <MapPin className="w-4 h-4 text-primary" />
          เปลี่ยนพื้นที่
        </button>
      </section>
    );
  }

  const { event, siteImpact, mlComparison, watchWindowDays } = prediction;
  const shaking = describeShaking(siteImpact.estimatedMmi, lang);
  const prob = primaryAftershockProb(prediction);
  const probPct = Math.round(prob * 1000) / 10;
  const aftershock = describeAftershockChance(prob, mlComparison.watch?.level ?? null, lang);
  const isSim = prediction.mode === 'simulation';
  const windowLabel = mlComparison.watch ? pick('48 ชม.', '48h', '48小时') : pick('24 ชม.', '24h', '24小时');
  const startLabel =
    !isSim && mlComparison.forecastStartMs
      ? new Date(mlComparison.forecastStartMs).toLocaleTimeString('th-TH', {
          hour: '2-digit',
          minute: '2-digit',
        }) + ' น.'
      : null;

  return (
    <section
      className={`obs-panel border-l-4 ${TONE_BORDER[shaking.tone]} overflow-hidden`}
      aria-live="polite"
    >
      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="flex items-start gap-2 bg-warning/10 border-b border-base-300 px-4 py-2 text-xs text-base-content">
          <AlertTriangle className="w-4 h-4 tone-alert-text shrink-0 mt-0.5" />
          <span>{prediction.simulationMeta.escalationNote}</span>
        </div>
      )}

      {/* 8 / 4 Split with vertical divider matching Observatory mockup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x lg:divide-base-300">
        {/* Left (8 cols): Impact at USER location */}
        <div className="lg:col-span-8 p-4 sm:px-6 sm:py-5 flex items-start gap-4">
          {(() => {
            const heroPose: SafetyPose =
              siteImpact.estimatedMmi >= 5.0
                ? 'drop'
                : siteImpact.estimatedMmi >= 3.0
                  ? 'stay-away'
                  : 'calm';
            return <SafetyPictogram pose={heroPose} className="w-14 h-14 sm:w-16 sm:h-16 mt-0.5" />;
          })()}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-secondary-ink">
              <span>{pick(`ผลประเมินที่ ${locationLabel}`, `Impact at ${locationLabel}`, `${locationLabel} 震感评估`)}</span>
              {isSim && (
                <span className="text-xs font-semibold tone-alert-text">· {pick('จำลอง', 'Simulated', '模拟')}</span>
              )}
              <button
                type="button"
                onClick={onChangeLocationClick}
                className="text-xs text-primary hover:underline font-medium cursor-pointer ml-0.5"
              >
                {pick('เปลี่ยนพื้นที่', 'Change', '切换位置')}
              </button>
            </div>

            <h2 className="text-[24px] sm:text-[28px] lg:text-[32px] font-bold text-base-content leading-[1.28] tracking-tight">
              {shaking.headline}
            </h2>

            <p className="text-sm text-secondary-ink tabular-nums">
              <strong className={`font-semibold ${TONE_TEXT[shaking.tone]}`}>
                {siteImpact.mmiRangeLabel}
              </strong>
              <span aria-hidden="true"> · </span>
              <span>
                {event.magType} {event.mag.toFixed(1)} ({describeMagnitude(event.mag, lang)})
              </span>
              <span aria-hidden="true"> · </span>
              <span>{pick(`ห่าง ${Math.round(siteImpact.epicentralDistKm).toLocaleString()} กม.`, `${Math.round(siteImpact.epicentralDistKm).toLocaleString()} km away`, `距离 ${Math.round(siteImpact.epicentralDistKm).toLocaleString()} 公里`)}</span>
              <span aria-hidden="true"> · </span>
              <span>{pick(`ลึก ${event.depth.toFixed(0)} กม.`, `Depth ${event.depth.toFixed(0)} km`, `震源深度 ${event.depth.toFixed(0)} 公里`)}</span>
            </p>

            <p className="text-xs sm:text-[13px] text-secondary-ink leading-relaxed pt-0.5">
              {shaking.action}
            </p>

            {siteImpact.inBangkokBasin && (
              <p className="text-xs text-secondary-ink pt-1 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 tone-watch-text shrink-0 mt-0.5" />
                <span>
                  {pick(
                    'พื้นที่อยู่ในแอ่งดินอ่อนกรุงเทพฯ และปริมณฑล อาจรู้สึกสั่นมากกว่าพื้นที่อื่นหากอยู่บนอาคารสูง',
                    'Located in the Bangkok soft-soil basin; high-rise buildings may experience amplified swaying.',
                    '位于曼谷软土盆地区域，高层建筑可能会感受到更明显的晃动。'
                  )}
                </span>
              </p>
            )}

            {/* Mobile quick switches ("เปลี่ยนเหตุ" / "ดูบนแผนที่") */}
            {onMobileViewChange && (
              <div className="flex md:hidden items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onMobileViewChange('list')}
                  className={`btn btn-sm min-h-[40px] flex-1 ${
                    mobileView === 'list' ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                >
                  <List className="w-4 h-4" />
                  เปลี่ยนเหตุ
                </button>
                <button
                  type="button"
                  onClick={() => onMobileViewChange('map')}
                  className={`btn btn-sm min-h-[40px] flex-1 ${
                    mobileView === 'map' ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                >
                  <MapIcon className="w-4 h-4" />
                  ดูบนแผนที่
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right (4 cols): Aftershock probability around EPICENTER (kept separate from user home city) */}
        <div className="lg:col-span-4 border-t border-base-300 lg:border-t-0 p-4 sm:px-6 sm:py-5 flex flex-col justify-center space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium text-base-content truncate" title={event.place}>
              {isSim
                ? pick('อาฟเตอร์ช็อกบริเวณจุดจำลอง', 'Aftershock near simulated epicenter', '模拟震中附近余震')
                : pick('อาฟเตอร์ช็อกบริเวณจุดเกิดเหตุ', 'Aftershock near epicenter', '震中附近余震')}
            </span>
            <span
              className={`text-xs font-semibold shrink-0 ${
                mlComparison.stale ? 'text-secondary-ink' : TONE_TEXT[aftershock.tone]
              }`}
            >
              {mlComparison.stale ? pick('ข้อมูลแคช', 'Cached', '缓存数据') : aftershock.label}
            </span>
          </div>

          <div className="flex items-center gap-3.5">
            <span className="font-data text-[28px] sm:text-[32px] font-bold text-primary leading-none tabular-nums shrink-0">
              {mlComparison.stale ? `~${probPct.toFixed(0)}%` : `${probPct.toFixed(1)}%`}
            </span>
            <div className="flex-1 h-2.5 rounded-full bg-base-200 border border-base-300/60 overflow-hidden" aria-hidden="true">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  mlComparison.stale ? 'bg-base-content/35' : TONE_BAR[aftershock.tone]
                }`}
                style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
              />
            </div>
          </div>

          <p className="text-xs text-secondary-ink leading-relaxed">
            {mlComparison.stale
              ? 'ค่าประมาณระหว่างรอข้อมูลล่าสุด (ไม่ใช่การรับรองว่าปลอดภัย)'
              : (
                <>
                  โอกาสเกิด M4+ อย่างน้อยหนึ่งครั้ง ภายใน {windowLabel} · ติดตามต่อ ~{watchWindowDays} วัน
                  {startLabel && (
                    <>
                      {' '}
                      <span className="whitespace-nowrap">(เริ่ม {startLabel})</span>
                    </>
                  )}
                </>
              )}
          </p>
        </div>
      </div>
    </section>
  );
}
