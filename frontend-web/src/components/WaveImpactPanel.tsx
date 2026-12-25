import { ChevronDown, Compass, Layers, RadioTower, ShieldAlert, Waves } from 'lucide-react';
import { describeShaking } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import { formatRangeThaiDuration, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

interface WaveImpactPanelProps {
  prediction: PredictionResult | null;
}

const LEVEL_BADGE = {
  0: 'badge-success',
  1: 'badge-accent',
  2: 'badge-warning',
  3: 'badge-error',
} as const;

export function WaveImpactPanel({ prediction }: WaveImpactPanelProps) {
  const { lang, pick } = useI18n();
  if (!prediction) return null;

  const { siteImpact, radii, event, aftershockTiming } = prediction;
  const km = pick('กม.', 'km', 'km');
  const shaking = describeShaking(siteImpact.estimatedMmi, lang);

  return (
    <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-base-300 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">{pick('แรงสั่นสะเทือนและเวลาคลื่นถึงจุดที่คุณอยู่', 'Shaking & Wave Arrival at Your Site', '您所在位置的震感与波到达时间')}</h2>
          </div>
          <p className="text-xs text-base-content/70 mt-0.5">
            {pick(
              'ประมาณการจากระยะทาง ความลึก และลักษณะชั้นดิน ณ ตำแหน่งที่คุณเลือก',
              'Estimated from distance, focal depth, and local soil conditions',
              '根据震中距、震源深度及当地土层条件综合估算'
            )}
          </p>
        </div>
        <span className={`badge ${LEVEL_BADGE[siteImpact.alertLevel]} font-medium`}>
          {shaking.headline}
        </span>
      </div>

      {/* Simple 3-Metric Everyday Summary (Flat hairline-divided) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-base-300/70">
        <div className="py-2 sm:py-0 sm:pr-4">
          <div className="text-xs text-base-content/70">{pick('ระยะห่างจากศูนย์กลาง', 'Epicentral Distance', '震中距')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">{siteImpact.epicentralDistKm} {pick('กม.', 'km', 'km')}</div>
          <div className="text-xs text-base-content/70 mt-1">
            {pick(`ความลึกศูนย์กลาง ${event.depth.toFixed(0)} กม.`, `Focal depth ${event.depth.toFixed(0)} km`, `震源深度 ${event.depth.toFixed(0)} km`)}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:px-4">
          <div className="text-xs text-base-content/70">{pick('ระดับแรงสั่นที่จุดคุณ', 'Estimated Shaking', '预估震感')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">{shaking.shortLabel}</div>
          <div className="text-xs text-base-content/70 mt-1">
            {pick(
              `ระดับ ${siteImpact.estimatedMmi.toFixed(1)} จาก 12 (${siteImpact.mmiRangeLabel})`,
              `Level ${siteImpact.estimatedMmi.toFixed(1)} / 12 (${siteImpact.mmiRangeLabel})`,
              `${siteImpact.estimatedMmi.toFixed(1)} / 12 级 (${siteImpact.mmiRangeLabel})`
            )}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:pl-4">
          <div className="text-xs text-base-content/70">{pick('เวลาเดินทางโดยประมาณ (คลื่น S)', 'Est. S-Wave Travel Time', 'S波估算传播时间')}</div>
          <div className="font-data text-2xl font-bold text-primary mt-0.5">
            {formatThaiDuration(siteImpact.sWaveSec, lang)}
          </div>
          {siteImpact.sWaveRangeSec && (
            <div className="text-xs text-base-content/70 mt-1">
              {pick('ช่วงที่เป็นไปได้', 'Likely range', '可能范围')}{' '}
              {formatRangeThaiDuration(...siteImpact.sWaveRangeSec, lang)}
            </div>
          )}
          <div className="text-xs text-base-content/70 mt-1">
            {pick(`ใช้เวลาเดินทางสมมติ · คลื่นแรก (P) ${formatThaiDuration(siteImpact.pWaveSec)}`, `Travel time estimate · P-wave ${formatThaiDuration(siteImpact.pWaveSec, lang)}`, `传播耗时参考 · P波 ${formatThaiDuration(siteImpact.pWaveSec, lang)}`)}
          </div>
        </div>
      </div>

      {siteImpact.inBangkokBasin && (
        <div className="px-3 py-2.5 rounded-box bg-accent/10 border border-accent/35 text-xs flex items-start gap-2">
          <Layers className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <span>
            {pick(
              <>
                ตำแหน่งของคุณอยู่ใน <strong>แอ่งดินอ่อนกรุงเทพฯ และปริมณฑล</strong> ระบบบวกผลขยายแรงสั่นเพิ่ม{' '}
                <span className="font-data font-semibold">+{siteImpact.basinOffsetMmi.toFixed(2)} MMI</span>{' '}
                ซึ่งมีผลชัดเจนกับผู้ที่อยู่บนอาคารสูง
              </>,
              <>
                Your location is in the <strong>Bangkok soft-soil basin</strong>. Shaking is adjusted by{' '}
                <span className="font-data font-semibold">+{siteImpact.basinOffsetMmi.toFixed(2)} MMI</span>, which is felt more strongly on upper floors.
              </>,
              <>
                您的位置位于 <strong>曼谷软土盆地</strong>，系统已增加{' '}
                <span className="font-data font-semibold">+{siteImpact.basinOffsetMmi.toFixed(2)} MMI</span> 放大修正，高层建筑震感更明显。
              </>
            )}
          </span>
        </div>
      )}

      {siteImpact.blindZone ? (
        <div className="px-3 py-2.5 rounded-box bg-error/10 border border-error/40 text-xs text-error flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {siteImpact.physicallyBlind === false ? pick(
              <>
                <strong>ข้อมูลมาช้าเกินกว่าจะเตือนทัน:</strong> คลื่นสั่นหลักกำลังจะถึงคุณ หากรู้สึกสั่นให้หมอบ หาที่กำบัง และยึดจับทันที
              </>,
              <>
                <strong>Data arrived too late to warn you:</strong> strong waves are about to reach you. If you feel shaking, drop, cover, and hold on immediately.
              </>,
              <>
                <strong>数据到达过晚，来不及预警：</strong>强震波即将到达。若感到震动，请立即趴下、掩护并抓牢。
              </>
            ) : pick(
              <>
                <strong>อยู่ใกล้ศูนย์กลางมาก:</strong> แรงสั่นอาจมาถึงก่อนการแจ้งเตือนออนไลน์ หากรู้สึกสั่นให้หมอบ หาที่กำบัง และยึดจับทันที
              </>,
              <>
                <strong>Very close to epicenter:</strong> shaking may arrive before online alerts. If you feel shaking, drop, cover, and hold on immediately.
              </>,
              <>
                <strong>距离震中很近：</strong>震感可能早于网络警报到达。若感到震动，请立即趴下、掩护并抓牢。
              </>
            )}
          </span>
        </div>
      ) : (
        <p className="text-xs text-base-content/75">
          {siteImpact.remainingSSec > 0 ? (
            pick(
              <>
                ในสถานการณ์นี้คลื่นสั่นหลักเหลือเวลาประมาณ{' '}
                <strong className="font-data text-base-content">{siteImpact.remainingSSec} วินาที</strong>{' '}
                (ค่าประมาณทางฟิสิกส์ ไม่ใช่เวลาเตือนที่รับประกัน)
              </>,
              <>
                Strong wave arrival is roughly{' '}
                <strong className="font-data text-base-content">{siteImpact.remainingSSec}s</strong> away (physics estimate, not a guaranteed warning time).
              </>,
              <>
                预计强震波还需约{' '}
                <strong className="font-data text-base-content">{siteImpact.remainingSSec} 秒</strong> 到达（物理估算，非保证预警时间）。
              </>
            )
          ) : (
            pick(
              <>
                คลื่นจากเหตุการณ์นี้ผ่านตำแหน่งของคุณไปแล้ว (เกิดเหตุมาแล้ว{' '}
                <span className="font-data">{formatThaiDuration(Math.round(siteImpact.elapsedSec))}</span>)
              </>,
              <>
                Waves from this event have already passed your area ({Math.round(siteImpact.elapsedSec / 60)} min ago).
              </>,
              <>
                本次地震波已通过您所在区域（发生于约 {Math.round(siteImpact.elapsedSec / 60)} 分钟前）。
              </>
            )
          )}
        </p>
      )}

      {/* Progressive Disclosure: Engineering & Geophysical Parameters (Flat divider) */}
      <details className="group border-t border-base-300/70 pt-2">
        <summary className="cursor-pointer select-none py-1.5 text-xs font-medium flex items-center justify-between gap-2 list-none">
          <span>
            {pick(
              'รายละเอียดเชิงลึกสำหรับผู้เชี่ยวชาญ (ชั้นดิน · รัศมี · พลังงาน)',
              'Technical Geophysics Details (Soil Vs30 · Radii · Energy)',
              '专业地球物理参数（土层 Vs30 · 半径 · 能量）'
            )}
          </span>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="px-3.5 pb-4 pt-2 border-t border-base-300/80 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('ระยะตรง (R_hyp)', 'Direct distance (R_hyp)', '直线距离 (R_hyp)')}</div>
              <div className="font-semibold mt-0.5">{siteImpact.hypocentralDistKm} {km}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('ชั้นดิน Vs30', 'Soil Vs30', '土层 Vs30')}</div>
              <div className="font-semibold mt-0.5">{siteImpact.vs30} m/s</div>
              <div className="text-xs text-base-content/65 font-sans truncate" title={siteImpact.siteClass}>
                {siteImpact.siteClass}
              </div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('ผลขยายชั้นดิน', 'Soil amplification', '土层放大')}</div>
              <div className="font-semibold mt-0.5">
                +{(siteImpact.siteAmpMmi + siteImpact.basinOffsetMmi).toFixed(2)} MMI
              </div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('พลังงานแผ่นดินไหว', 'Seismic energy', '地震能量')}</div>
              <div className="font-semibold mt-0.5">{event.energyJoules.toExponential(2)} J</div>
            </div>
          </div>

          <div className="bg-base-100 border border-base-300 rounded p-2.5 space-y-2">
            <div className="font-medium inline-flex items-center gap-1.5">
              <RadioTower className="w-3.5 h-3.5 text-primary" />
              {pick('เวลาคลื่น P, คลื่น S และส่วนต่างเวลา', 'P and S arrival times and the gap', 'P 波、S 波到达时间与时差')}
            </div>
            <div className="grid grid-cols-3 gap-2 font-data text-center">
              <div className="bg-base-200/60 rounded p-2">
                <div className="text-xs text-base-content/70 font-sans">{pick('คลื่น P', 'P-wave', 'P 波')}</div>
                <div className="font-semibold">{formatThaiDuration(siteImpact.pWaveSec, lang)}</div>
              </div>
              <div className="bg-base-200/60 rounded p-2">
                <div className="text-xs text-base-content/70 font-sans">{pick('คลื่น S', 'S-wave', 'S 波')}</div>
                <div className="font-semibold text-error">{formatThaiDuration(siteImpact.sWaveSec, lang)}</div>
              </div>
              <div className="bg-base-200/60 rounded p-2">
                <div className="text-xs text-base-content/70 font-sans">{pick('ส่วนต่าง S − P', 'S − P gap', 'S − P 时差')}</div>
                <div className="font-semibold">{formatThaiDuration(siteImpact.sMinusPSec, lang)}</div>
              </div>
            </div>
          </div>

          {aftershockTiming && (
            <div className="bg-base-100 border border-base-300 rounded p-2.5 space-y-1.5">
              <div className="font-medium inline-flex items-center gap-1.5 text-accent">
                <Waves className="w-3.5 h-3.5" />
                {pick('หากเกิดอาฟเตอร์ช็อกในเขตรัศมี คลื่นจะถึงจุดคุณภายใน', 'If an aftershock strikes in this zone, waves reach you in', '若该区域发生余震，波到达您处需')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-data text-xs">
                <div className="bg-base-200/50 rounded px-2.5 py-1.5 flex justify-between">
                  <span className="font-sans text-base-content/75">{pick('คลื่น P:', 'P-wave:', 'P 波：')}</span>
                  <strong>
                    {formatRangeThaiDuration(
                      aftershockTiming.conditionalWaveArrival.minPSec,
                      aftershockTiming.conditionalWaveArrival.maxPSec,
                      lang
                    )}
                  </strong>
                </div>
                <div className="bg-base-200/50 rounded px-2.5 py-1.5 flex justify-between">
                  <span className="font-sans text-base-content/75">{pick('คลื่น S:', 'S-wave:', 'S 波：')}</span>
                  <strong className="text-error">
                    {formatRangeThaiDuration(
                      aftershockTiming.conditionalWaveArrival.minSSec,
                      aftershockTiming.conditionalWaveArrival.maxSSec,
                      lang
                    )}
                  </strong>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('ความยาวรอยแตก', 'Rupture length', '破裂长度')}</div>
              <div className="font-semibold mt-0.5">{radii.ruptureLengthKm} {km}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('รัศมีอาฟเตอร์ช็อก', 'Aftershock radius', '余震半径')}</div>
              <div className="font-semibold mt-0.5 text-primary">{radii.aftershockZoneKm} {km}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('รัศมีสั่นแรง (MMI VI+)', 'Strong shaking (MMI VI+)', '强震半径 (MMI VI+)')}</div>
              <div className="font-semibold mt-0.5 text-error">{radii.highRiskMmi6Km} {km}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded p-2">
              <div className="text-xs text-base-content/70 font-sans">{pick('รัศมีรับรู้ได้ (MMI III+)', 'Felt radius (MMI III+)', '有感半径 (MMI III+)')}</div>
              <div className="font-semibold mt-0.5">{radii.feltMmi3Km} {km}</div>
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}
