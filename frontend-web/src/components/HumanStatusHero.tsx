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
  locationPicked?: boolean;
  selectedEventPlace?: string | null;
  apiOnline?: boolean;
  lastUpdatedMs?: number | null;
  busy: boolean;
  onChangeLocationClick: () => void;
  onSelectEventClick?: () => void;
  onMobileViewChange?: (view: 'list' | 'map') => void;
  mobileView?: 'list' | 'map';
}

const TONE_SURFACE = {
  safe: 'tone-safe-surface',
  watch: 'tone-watch-surface',
  alert: 'tone-alert-surface',
  critical: 'tone-critical-surface',
} as const;

const TONE_TEXT = {
  safe: 'tone-safe-text',
  watch: 'tone-watch-text',
  alert: 'tone-alert-text',
  critical: 'tone-critical-text',
} as const;

const TONE_BAR = {
  safe: 'tone-safe-bar',
  watch: 'tone-watch-bar',
  alert: 'tone-alert-bar',
  critical: 'tone-critical-bar',
} as const;

export function HumanStatusHero({
  prediction,
  mode,
  locationLabel,
  locationPicked = true,
  selectedEventPlace = null,
  apiOnline = true,
  lastUpdatedMs = null,
  busy,
  onChangeLocationClick,
  onSelectEventClick,
  onMobileViewChange,
  mobileView,
}: HumanStatusHeroProps) {
  const { lang, pick } = useI18n();
  if (!prediction) {
    if (busy) {
      return (
        <section
          className="obs-panel p-4 sm:p-5 space-y-3"
          aria-busy="true"
          aria-label={pick('กำลังประเมินผลกระทบ', 'Assessing impact', '正在评估影响')}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <span className="w-3.5 h-3.5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
            <span>
              {pick(
                `กำลังประเมินเหตุที่เลือกสำหรับ ${locationLabel}${selectedEventPlace ? ` (${selectedEventPlace})` : ''}`,
                `Evaluating selected event for ${locationLabel}${selectedEventPlace ? ` (${selectedEventPlace})` : ''}`,
                `正在为 ${locationLabel} 评估所选地震${selectedEventPlace ? ` (${selectedEventPlace})` : ''}`
              )}
            </span>
          </div>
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
                ? pick(`เลือกสถานการณ์จำลอง เพื่อดูผลประเมินที่ ${locationLabel}`, `Pick a scenario to evaluate ${locationLabel}`, `选择模拟场景以评估 ${locationLabel}`)
                : !locationPicked
                  ? pick('อยากเช็กพื้นที่ไหน?', 'Which area would you like to check?', '您想查看哪个地区？')
                  : pick(`เลือกเหตุจากรายการเพื่อดูแรงสั่นที่ ${locationLabel}`, `Select an event to evaluate shaking at ${locationLabel}`, `从列表选择一次地震查看 ${locationLabel} 震感`)}
            </h2>
            <p className="text-xs sm:text-sm text-secondary-ink">
              {isSim
                ? pick('เลือกสถานการณ์ด้านบน หรือค้นหา/ปักจุดเกิดเหตุบนแผนที่', 'Choose a preset or search/pin an epicenter on the map', '选择预设或在地图上搜索/定位震中')
                : !locationPicked
                  ? pick(`กำลังใช้ค่าเริ่มต้น (${locationLabel}) · เลือกพื้นที่เองได้โดยไม่ต้องเปิด GPS`, `Using default (${locationLabel}) · Pick any location without GPS`, `当前默认 (${locationLabel}) · 无需开启 GPS 即可自选位置`)
                  : pick('เลือกเหตุแผ่นดินไหวจากรายการเพื่อดูระดับการสั่น (MMI) และโอกาสอาฟเตอร์ช็อก', 'Choose an earthquake from the feed for MMI & aftershock outlook', '选择地震以查看预估烈度 (MMI) 与余震概率')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isSim && !locationPicked ? (
            <button
              type="button"
              onClick={onChangeLocationClick}
              className="btn btn-sm btn-primary min-h-[40px] gap-1.5"
            >
              <MapPin className="w-4 h-4" />
              {pick('เลือกพื้นที่', 'Choose Location', '选择位置')}
            </button>
          ) : !isSim && onSelectEventClick ? (
            <button
              type="button"
              onClick={onSelectEventClick}
              className="btn btn-sm btn-primary min-h-[40px] gap-1.5"
            >
              <List className="w-4 h-4" />
              {pick('เลือกเหตุจากรายการ', 'Select from Feed', '从列表选择地震')}
            </button>
          ) : (
            <button
              type="button"
              onClick={onChangeLocationClick}
              className="btn btn-sm btn-outline border-base-300 min-h-[40px] gap-1.5"
            >
              <MapPin className="w-4 h-4 text-primary" />
              {pick('เปลี่ยนพื้นที่', 'Change Location', '切换位置')}
            </button>
          )}
        </div>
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
  const timeLocale = lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH';
  const startLabel =
    !isSim && mlComparison.forecastStartMs
      ? new Date(mlComparison.forecastStartMs).toLocaleTimeString(timeLocale, {
          hour: '2-digit',
          minute: '2-digit',
        }) + (lang === 'th' ? ' น.' : '')
      : null;

  return (
    <section
      className={`obs-panel ${TONE_SURFACE[shaking.tone]} overflow-hidden`}
      aria-live="polite"
    >
      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="flex items-start gap-2 bg-warning/10 border-b border-base-300 px-4 py-2 text-xs text-base-content">
          <AlertTriangle className="w-4 h-4 tone-alert-text shrink-0 mt-0.5" />
          <span>
            {pick(
              prediction.simulationMeta.escalationNote,
              `The simulated mainshock is now M${event.mag.toFixed(1)}, and time restarts from it.`,
              `模拟主震已更新为 M${event.mag.toFixed(1)}，并重新开始计时。`
            )}
          </span>
        </div>
      )}

      {/* 8 / 4 Split with vertical divider matching Observatory mockup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x lg:divide-base-300">
        {/* Left (8 cols): Impact at USER location */}
        <div className="lg:col-span-8 p-4 sm:px-6 sm:py-5 flex items-start gap-4">
          {(() => {
            const heroPose: SafetyPose =
              shaking.level === 3
                ? 'drop'
                : shaking.level >= 1
                  ? 'stay-away'
                  : 'calm';
            return <SafetyPictogram pose={heroPose} className="w-14 h-14 sm:w-16 sm:h-16 mt-0.5" />;
          })()}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-secondary-ink">
              <span>{pick(`พื้นที่ที่เลือก · ${locationLabel}`, `Selected Area · ${locationLabel}`, `已选区域 · ${locationLabel}`)}</span>
              {!isSim && (!apiOnline || mlComparison.stale) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 text-watch px-2 py-0.5 text-xs font-bold">
                  {pick(
                    `ข้อมูลเดิม${lastUpdatedMs ? ` · อัปเดตล่าสุด ${new Date(lastUpdatedMs).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.` : ''}`,
                    `Cached data${lastUpdatedMs ? ` · Updated ${new Date(lastUpdatedMs).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}` : ''}`,
                    `旧缓存数据${lastUpdatedMs ? ` · 更新于 ${new Date(lastUpdatedMs).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}`
                  )}
                </span>
              )}
              {isSim && (
                <span className="text-xs font-semibold tone-alert-text">· {pick('จำลอง', 'Simulated', '模拟')}</span>
              )}
              <button
                type="button"
                onClick={onChangeLocationClick}
                className="min-h-11 px-2 -my-2.5 text-xs text-primary underline font-medium cursor-pointer"
              >
                {pick('เปลี่ยนพื้นที่', 'Change', '切换位置')}
              </button>
            </div>

            <h2 className="text-[24px] sm:text-[28px] lg:text-[32px] font-bold text-base-content leading-[1.28] tracking-tight">
              {shaking.headline}
            </h2>

            <p className="text-sm text-secondary-ink tabular-nums">
              <strong className={`font-semibold ${TONE_TEXT[shaking.tone]}`}>
                {shaking.shortLabel} ({siteImpact.mmiRangeLabel})
              </strong>
              <span aria-hidden="true"> · </span>
              <span>
                {pick('ขนาด', 'Mag', '震级')} M {event.mag.toFixed(1)} ({describeMagnitude(event.mag, lang)})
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
                  {pick('เปลี่ยนเหตุ', 'Switch Event', '切换地震')}
                </button>
                <button
                  type="button"
                  onClick={() => onMobileViewChange('map')}
                  className={`btn btn-sm min-h-[40px] flex-1 ${
                    mobileView === 'map' ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                >
                  <MapIcon className="w-4 h-4" />
                  {pick('ดูบนแผนที่', 'View Map', '查看地图')}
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
              {mlComparison.stale ? pick('ข้อมูลเดิม', 'Cached', '缓存数据') : aftershock.label}
            </span>
          </div>

          <div className="flex items-center gap-3.5">
            <span className="font-data text-[28px] sm:text-[32px] font-bold text-base-content leading-none tabular-nums shrink-0">
              {mlComparison.stale ? `~${probPct.toFixed(0)}%` : `${probPct.toFixed(1)}%`}
            </span>
            <div className="flex-1 h-2.5 rounded-full bg-base-200 border border-base-300/60 overflow-hidden" aria-hidden="true">
              <div
                className={`h-full rounded-full transition-[width,background-color] duration-200 ${
                  mlComparison.stale ? 'bg-base-content/35' : TONE_BAR[aftershock.tone]
                }`}
                style={{ width: `${Math.min(100, Math.max(4, probPct))}%` }}
              />
            </div>
          </div>

          <p className="text-xs text-secondary-ink leading-relaxed">
            {mlComparison.stale
              ? pick(
                  'ค่าประมาณระหว่างรอข้อมูลล่าสุด (ไม่ใช่การรับรองว่าปลอดภัย)',
                  'Cached estimate while waiting for fresh data (not a safety guarantee)',
                  '等待最新数据时的缓存估值（不代表安全保证）'
                )
              : (
                <>
                  {pick(
                    `โอกาสเกิดแผ่นดินไหวตาม (M4+) ภายใน ${windowLabel} · ควรติดตามต่อ ~${watchWindowDays} วัน`,
                    `Chance of an M4+ aftershock within ${windowLabel} · Monitor ~${watchWindowDays} days`,
                    `${windowLabel}内发生 M4+ 余震的概率 · 建议持续关注 ~${watchWindowDays} 天`
                  )}
                  {startLabel && (
                    <>
                      {' '}
                      <span className="whitespace-nowrap">({pick('เริ่ม', 'from', '起始')} {startLabel})</span>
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
