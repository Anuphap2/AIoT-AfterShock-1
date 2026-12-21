import { ChevronRight, MapPin, ShieldCheck, AlertTriangle } from 'lucide-react';
import { CountryFlag, detectRegion } from '../lib/flags';
import { describeShaking, primaryAftershockProb } from '../lib/humanize';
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
  const shaking = prediction ? describeShaking(prediction.siteImpact.estimatedMmi) : null;
  const probPct = prediction ? Math.round(primaryAftershockProb(prediction) * 100) : null;
  const isNormal = !shaking || shaking.tone === 'safe';
  const region = selectedQuake
    ? detectRegion(selectedQuake.place, selectedQuake.lat, selectedQuake.lon)
    : null;

  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-12 z-20 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-2.5">
      {/* Floating 3-Layer Liquid Glass Selected-Quake + Status Card */}
      <div
        key={selectedQuake?.id ?? 'empty'}
        className="pointer-events-auto glass-container ios-hud-pop sm:max-w-[440px] w-full"
      >
        <div className="glass-filter" />
        <div className="glass-overlay" />
        <div className="glass-specular" />
        <div className="glass-content p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onChangeLocation}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-base-content hover:text-secondary transition-colors cursor-pointer min-w-0"
          >
            <CountryFlag code="TH" className="w-5 h-3.5" />
            <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{locationLabel}</span>
          </button>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
              isNormal
                ? 'bg-[#34C759]/16 text-[#1E7E34] dark:bg-[#30D158]/22 dark:text-[#30D158]'
                : shaking?.tone === 'critical'
                  ? 'bg-[#FF3B30]/16 text-[#D70015] dark:bg-[#FF453A]/22 dark:text-[#FF6961]'
                  : 'bg-[#FF9500]/16 text-[#B25000] dark:bg-[#FF9F0A]/22 dark:text-[#FFB340]'
            }`}
          >
            {isNormal ? (
              <ShieldCheck className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            {isNormal ? 'ปกติ (Normal)' : shaking?.tone === 'critical' ? 'เตือนภัย' : 'เฝ้าระวัง'}
          </span>
        </div>

        {selectedQuake && region ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <CountryFlag code={region.code} className="w-5 h-3.5" />
                <p className="text-[13.5px] font-bold text-base-content truncate leading-snug">
                  {selectedQuake.place}
                </p>
              </div>
              <p className="text-[11.5px] text-secondary-ink truncate tabular-nums">
                {region.countryTh} · ลึก {Math.round(selectedQuake.depth)} กม.
                {prediction
                  ? ` · ห่าง ${Math.round(prediction.siteImpact.epicentralDistKm).toLocaleString()} กม. · ${prediction.siteImpact.mmiRoman}`
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="rounded-2xl bg-base-200/90 px-2.5 py-1.5 text-center min-w-[56px]">
                <div className="font-data text-base font-bold leading-none text-base-content tabular-nums">
                  {selectedQuake.mag.toFixed(1)}
                </div>
                <div className="text-[9.5px] text-secondary-ink mt-0.5">Mag</div>
              </div>

              {probPct !== null && (
                <button
                  type="button"
                  onClick={onOpenForecast}
                  className="ios-press rounded-2xl bg-primary text-white hover:opacity-92 px-3 py-1.5 text-left cursor-pointer flex items-center gap-1.5"
                >
                  <div>
                    <div className="font-data text-sm font-bold leading-none tabular-nums">
                      ~{probPct}%
                    </div>
                    <div className="text-[9.5px] text-white/85 mt-0.5">อาฟเตอร์ช็อก</div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-white/85" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-secondary-ink">
            แตะจุดบนแผนที่หรือเลือกจากรายการเพื่อดูแรงสั่นสะเทือนและโอกาสอาฟเตอร์ช็อก
          </p>
        )}
        </div>
      </div>
    </div>
  );
}
