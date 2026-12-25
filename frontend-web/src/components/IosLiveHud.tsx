import { MapPin, ShieldCheck, AlertTriangle } from 'lucide-react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { describeShaking, primaryAftershockProb } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import type { PredictionResult, StoredQuake } from '../types';

interface IosLiveHudProps {
  prediction: PredictionResult | null;
  selectedQuake: StoredQuake | null;
  locationLabel: string;
  onChangeLocation: () => void;
  onOpenForecast: () => void;
}

export function IosLiveHud({
  prediction,
  selectedQuake,
  locationLabel,
  onChangeLocation,
  onOpenForecast,
}: IosLiveHudProps) {
  const { t, lang, pick } = useI18n();
  const shaking = prediction ? describeShaking(prediction.siteImpact.estimatedMmi, lang) : null;
  const probPct = prediction ? Math.round(primaryAftershockProb(prediction) * 100) : null;
  const isNormal = !shaking || shaking.tone === 'safe';
  const region = selectedQuake
    ? detectRegion(selectedQuake.place, selectedQuake.lat, selectedQuake.lon)
    : null;

  return (
    <div className="pointer-events-none absolute inset-x-2 sm:inset-x-3 bottom-9 sm:bottom-11 z-20 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-2">
      {/* Floating Liquid Glass Selected-Quake + Status Card */}
      <div
        key={selectedQuake?.id ?? 'empty'}
        className="pointer-events-auto liquid-glass ios-hud-pop p-2.5 sm:p-3.5 sm:max-w-[440px] w-full space-y-1.5 sm:space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onChangeLocation}
            className="inline-flex items-center gap-1.5 text-[11.5px] sm:text-xs font-semibold text-base-content hover:text-secondary transition-colors cursor-pointer min-w-0"
          >
            <span className="text-[10.5px] font-medium text-secondary-ink shrink-0">
              {pick('คุณอยู่ที่:', 'You:', '您位于:')}
            </span>
            <CountryFlag code="TH" className="w-4 h-3 sm:w-5 sm:h-3.5" />
            <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary shrink-0" />
            <span className="truncate">{locationLabel}</span>
          </button>

          <span
            className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-semibold shrink-0 ${
              isNormal
                ? 'bg-[#34C759]/16 text-[#1E7E34] dark:bg-[#30D158]/22 dark:text-[#30D158]'
                : shaking?.tone === 'critical'
                  ? 'bg-[#FF3B30]/16 text-[#D70015] dark:bg-[#FF453A]/22 dark:text-[#FF6961]'
                  : 'bg-[#FF9500]/16 text-[#B25000] dark:bg-[#FF9F0A]/22 dark:text-[#FFB340]'
            }`}
          >
            {isNormal ? (
              <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            ) : (
              <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            )}
            {isNormal ? t('safeNormal') : shaking?.tone === 'critical' ? t('alertShake') : t('watch')}
          </span>
        </div>

        {selectedQuake && region ? (
          <div className="flex flex-row items-center justify-between gap-2 sm:gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[10.5px] font-medium text-secondary-ink shrink-0">
                  {pick('จุดเกิดเหตุ:', 'Epicenter:', '震中:')}
                </span>
                <CountryFlag code={region.code} className="w-4 h-3 sm:w-5 sm:h-3.5" />
                <p className="text-[12.5px] sm:text-[13.5px] font-bold text-base-content truncate leading-snug">
                  {selectedQuake.place}
                </p>
              </div>
              <p className="text-[11px] sm:text-[11.5px] text-secondary-ink tabular-nums leading-snug">
                {pick(region.countryTh, region.code, region.code)} · {pick('ลึก', 'Depth', '深')} {Math.round(selectedQuake.depth)} {pick('กม.', 'km', 'km')}
                {prediction
                  ? (
                    <>
                      {' · '}{pick('ห่าง', 'Dist', '距')} {Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} {pick('กม.', 'km', 'km')}
                      {shaking ? <>{' · '}<span className="whitespace-nowrap">{shaking.shortLabel}</span></> : null}
                    </>
                  )
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div className="rounded-2xl bg-base-200/80 px-3 py-2 text-center min-w-[58px] sm:min-w-[64px]">
                <div className="font-data text-base sm:text-lg font-extrabold leading-none text-base-content tabular-nums">
                  {selectedQuake.mag.toFixed(1)}
                </div>
                <div className="text-[10px] font-medium text-secondary-ink mt-1">{pick('ขนาด', 'Mag', '震级')}</div>
              </div>

              {probPct !== null && (
                <button
                  type="button"
                  onClick={onOpenForecast}
                  className={`ios-press rounded-2xl text-white hover:opacity-92 px-3.5 py-2 text-center cursor-pointer flex flex-col items-center justify-center min-w-[104px] sm:min-w-[116px] ${
                    probPct >= 45 ? 'bg-[#DC2626]' : probPct >= 15 ? 'bg-[#D97706]' : 'bg-[#15803D]'
                  }`}
                >
                  <div className="font-data text-base sm:text-lg font-extrabold leading-none tabular-nums">
                    ~{probPct}%
                  </div>
                  <div className="text-[10px] font-medium text-white/90 mt-1 whitespace-nowrap">
                    {t('aftershockChance')} ({prediction?.mlComparison.watch ? '48h' : '24h'})
                  </div>
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-secondary-ink">
            {pick(
              'แตะจุดบนแผนที่ หรือเลือกเหตุจากรายการเพื่อดูแรงสั่นและโอกาสอาฟเตอร์ช็อก',
              'Tap a map pin or pick an event from the list to view shaking and aftershock risk',
              '点击地图标记或从列表选择地震以查看震感与余震风险'
            )}
          </p>
        )}
      </div>
    </div>
  );
}
