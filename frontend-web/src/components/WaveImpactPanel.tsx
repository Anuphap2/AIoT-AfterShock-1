import { Compass, Layers, RadioTower, ShieldAlert, Waves } from 'lucide-react';
import { formatRangeThaiDuration, formatThaiDuration } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

interface WaveImpactPanelProps {
  prediction: PredictionResult | null;
}

const LEVEL_STYLE = {
  0: { badge: 'badge-success', text: 'ปกติ (NORMAL)', border: 'border-success/40' },
  1: { badge: 'badge-accent', text: 'รับรู้แรงสั่น (WATCH)', border: 'border-accent/40' },
  2: { badge: 'badge-warning', text: 'เตือนภัยแรงสั่น (ALERT)', border: 'border-warning/40' },
  3: { badge: 'badge-error', text: 'เสี่ยงเสียหายสูง (CRITICAL)', border: 'border-error/50' },
} as const;

export function WaveImpactPanel({ prediction }: WaveImpactPanelProps) {
  if (!prediction) return null;

  const { siteImpact, radii, event, aftershockTiming } = prediction;
  const lvl = LEVEL_STYLE[siteImpact.alertLevel];

  return (
    <section className={`bg-base-100 border ${lvl.border} rounded-box p-4 sm:p-5 space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-base-300 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">
              ประเมินแรงสั่นสะเทือนและเวลาคลื่น ณ ตำแหน่งผู้ใช้ (เหตุการณ์ที่ตรวจพบแล้ว)
            </h2>
          </div>
          <p className="text-xs text-base-content/70 mt-0.5">
            คำนวณด้วยสมการ Allen et al. (2012) Global IPE ร่วมกับตาราง Vs30 และผลขยายแอ่งดินอ่อน
          </p>
        </div>
        <span className={`badge ${lvl.badge} font-semibold`}>{lvl.text}</span>
      </div>

      {/* Site Amplification & Distance Readouts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-base-200/70 border border-base-300 rounded-box p-2.5">
          <div className="text-[11px] text-base-content/70">ระยะผิวโลก / ระยะตรง</div>
          <div className="font-data font-bold text-base mt-0.5">
            {siteImpact.epicentralDistKm} กม.
          </div>
          <div className="font-data text-[11px] text-base-content/70">
            R_hyp = {siteImpact.hypocentralDistKm} กม.
          </div>
        </div>

        <div className="bg-base-200/70 border border-base-300 rounded-box p-2.5">
          <div className="text-[11px] text-base-content/70">แรงสั่นคาดการณ์ (ช่วงประมาณ)</div>
          <div className="font-data font-bold text-base mt-0.5">{siteImpact.mmiRangeLabel}</div>
          <div className="font-data text-[11px] text-base-content/70">
            ค่ากลาง {siteImpact.estimatedMmi.toFixed(2)} MMI
          </div>
        </div>

        <div className="bg-base-200/70 border border-base-300 rounded-box p-2.5">
          <div className="text-[11px] text-base-content/70">ความเร็วคลื่นชั้นดิน Vs30</div>
          <div className="font-data font-bold text-base mt-0.5">{siteImpact.vs30} m/s</div>
          <div className="text-[11px] text-base-content/70 truncate" title={siteImpact.siteClass}>
            {siteImpact.siteClass}
          </div>
        </div>

        <div className="bg-base-200/70 border border-base-300 rounded-box p-2.5">
          <div className="text-[11px] text-base-content/70">การขยายสัญญาณชั้นดิน</div>
          <div className="font-data font-bold text-base mt-0.5">
            +{(siteImpact.siteAmpMmi + siteImpact.basinOffsetMmi).toFixed(2)} MMI
          </div>
          <div className="text-[11px] text-base-content/70">
            {siteImpact.inBangkokBasin ? 'รวมแอ่งดินอ่อน กทม. (+0.25)' : 'ชั้นดินปกติตาม Vs30'}
          </div>
        </div>
      </div>

      {siteImpact.inBangkokBasin && (
        <div className="px-3 py-2 rounded-box bg-accent/10 border border-accent/30 text-xs flex items-start gap-2">
          <Layers className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <span>
            พิกัดผู้ใช้อยู่ในเขต <strong>แอ่งดินอ่อนกรุงเทพฯ–ปริมณฑล</strong> ระบบบวกชดเชย Basin Effect{' '}
            <span className="font-data font-semibold">+{siteImpact.basinOffsetMmi.toFixed(2)} MMI</span>{' '}
            เพื่อสะท้อนการขยายแรงสั่นของคลื่นพื้นผิวต่ออาคารสูง
          </span>
        </div>
      )}

      {/* Wave Travel Time Section */}
      <div className="border border-base-300 rounded-box p-3 space-y-2">
        <div className="flex items-center justify-between text-xs font-medium">
          <span className="inline-flex items-center gap-1.5">
            <RadioTower className="w-3.5 h-3.5 text-primary" />
            เวลาเดินทางคลื่นแผ่นดินไหวโดยประมาณ (จากจุดกำเนิดถึงพิกัดผู้ใช้)
          </span>
          <span className="font-data text-base-content/70">
            พลังงาน: {event.energyJoules.toExponential(2)} J
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 font-data text-center">
          <div className="bg-base-200/60 rounded p-2">
            <div className="text-[11px] text-base-content/70 font-sans">คลื่น P ถึงจุดเรา</div>
            <div className="font-semibold text-sm">{formatThaiDuration(siteImpact.pWaveSec)}</div>
            <div className="text-[10px] text-base-content/60">({siteImpact.pWaveSec} วิ)</div>
          </div>
          <div className="bg-base-200/60 rounded p-2">
            <div className="text-[11px] text-base-content/70 font-sans">คลื่น S (แรงสั่นหลัก)</div>
            <div className="font-semibold text-sm text-error">
              {formatThaiDuration(siteImpact.sWaveSec)}
            </div>
            <div className="text-[10px] text-base-content/60">({siteImpact.sWaveSec} วิ)</div>
          </div>
          <div className="bg-base-200/60 rounded p-2">
            <div className="text-[11px] text-base-content/70 font-sans">ส่วนต่าง S − P</div>
            <div className="font-semibold text-sm">{formatThaiDuration(siteImpact.sMinusPSec)}</div>
            <div className="text-[10px] text-base-content/60">({siteImpact.sMinusPSec} วิ)</div>
          </div>
        </div>

        {aftershockTiming && (
          <div className="mt-2 pt-2 border-t border-base-300/80 text-xs space-y-1">
            <div className="font-medium inline-flex items-center gap-1.5 text-accent">
              <Waves className="w-3.5 h-3.5" />
              หากเกิด Aftershock ในเขตอาฟเตอร์ช็อก คลื่นจะถึงจุดเราภายใน:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-data text-[11px]">
              <div className="bg-base-200/50 rounded px-2.5 py-1.5 flex justify-between">
                <span className="font-sans text-base-content/75">คลื่น P ถึงจุดเรา:</span>
                <strong>
                  {formatRangeThaiDuration(
                    aftershockTiming.conditionalWaveArrival.minPSec,
                    aftershockTiming.conditionalWaveArrival.maxPSec
                  )}
                </strong>
              </div>
              <div className="bg-base-200/50 rounded px-2.5 py-1.5 flex justify-between">
                <span className="font-sans text-base-content/75">คลื่น S ถึงจุดเรา:</span>
                <strong className="text-error">
                  {formatRangeThaiDuration(
                    aftershockTiming.conditionalWaveArrival.minSSec,
                    aftershockTiming.conditionalWaveArrival.maxSSec
                  )}
                </strong>
              </div>
            </div>
            <p className="text-[11px] text-base-content/65">
              คำนวณจากระยะขอบเขตอาฟเตอร์ช็อกใกล้สุดถึงศูนย์กลาง (
              <span className="font-data">
                {aftershockTiming.conditionalWaveArrival.minEpiDistKm}–{siteImpact.epicentralDistKm} กม.
              </span>
              )
            </p>
          </div>
        )}

        {siteImpact.blindZone ? (
          <div className="text-xs text-error flex items-start gap-1.5 pt-1">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>เขตอับสัญญาณเตือน (Blind Zone):</strong> อยู่ใกล้จุดกำเนิดมาก คลื่น S อาจมาถึงก่อนระบบส่งสัญญาณแจ้งเตือน หากรู้สึกถึงแรงสั่นให้หมอบ หาที่กำบัง และยึดจับทันที
            </span>
          </div>
        ) : (
          <div className="text-[11px] text-base-content/70 pt-1">
            {siteImpact.remainingSSec > 0 ? (
              <span>
                เวลาโดยประมาณก่อนคลื่น S ถึงในสถานการณ์นี้:{' '}
                <strong className="font-data text-base-content">
                  {siteImpact.remainingSSec} วินาที
                </strong>{' '}
                (ค่าประมาณจากแบบจำลองความเร็วคงที่ ไม่ใช่การรับประกันเวลาเตือน)
              </span>
            ) : (
              <span>
                คลื่น S จากเหตุการณ์นี้เดินทางผ่านพิกัดผู้ใช้ไปแล้ว (ผ่านเหตุการณ์มาแล้ว{' '}
                <span className="font-data">{Math.round(siteImpact.elapsedSec)}</span> วินาที)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Dual-Layer Risk Radius Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="border border-base-300 rounded px-2.5 py-2">
          <div className="text-base-content/70">ความยาวรอยแตก (RLD)</div>
          <div className="font-data font-semibold mt-0.5">{radii.ruptureLengthKm} กม.</div>
        </div>
        <div className="border border-base-300 rounded px-2.5 py-2">
          <div className="text-base-content/70">รัศมีเขตอาฟเตอร์ช็อก</div>
          <div className="font-data font-semibold mt-0.5 text-primary">
            {radii.aftershockZoneKm} กม.
          </div>
        </div>
        <div className="border border-base-300 rounded px-2.5 py-2">
          <div className="text-base-content/70">โซนแดง (MMI VI+)</div>
          <div className="font-data font-semibold mt-0.5 text-error">
            {radii.highRiskMmi6Km} กม.
          </div>
        </div>
        <div className="border border-base-300 rounded px-2.5 py-2">
          <div className="text-base-content/70">โซนส้ม (MMI IV–V)</div>
          <div className="font-data font-semibold mt-0.5 text-warning">
            {radii.moderateRiskMmi45Km} กม.
          </div>
        </div>
      </div>
    </section>
  );
}
