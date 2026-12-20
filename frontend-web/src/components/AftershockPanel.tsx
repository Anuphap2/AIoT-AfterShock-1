import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Activity, ChevronDown, Clock, Info } from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { hours, timeLabel, watchLabels } from '../lib/checkpoints';
import { formatWaitHoursThai } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

interface AftershockPanelProps {
  prediction: PredictionResult | null;
}

const WINDOW_THAI: Record<string, string> = {
  '24h': '24 ชั่วโมง',
  '72h': '3 วัน',
  '7d': '7 วัน',
  '30d': '30 วัน',
};

function pct(v: number | null): string {
  if (v === null) return '—';
  return `${(v * 100).toFixed(1)}%`;
}

export function AftershockPanel({ prediction }: AftershockPanelProps) {
  if (!prediction) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-5 text-sm text-base-content/70">
        เลือกแผ่นดินไหวจากรายการด้านบน หรือเปิดโหมดจำลองเพื่อดูแนวโน้มอาฟเตอร์ช็อก
      </section>
    );
  }

  const {
    bayesian,
    mlComparison,
    windows,
    decayCurve,
    bathExpectedMaxMag,
    watchWindowDays,
    aftershockTiming,
    event,
  } = prediction;

  const chartData = {
    labels: decayCurve.map((d) => d.label),
    datasets: [
      {
        label: 'อัตราคาดหมายหลังปรับข้อมูลจริง (M ≥ 4.0 / วัน)',
        data: decayCurve.map((d) => d.posteriorRateM4),
        borderColor: '#0f5c63',
        backgroundColor: 'rgba(15, 92, 99, 0.12)',
        fill: true,
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'ค่าฐานก่อนปรับข้อมูลจริง (RJ89)',
        data: decayCurve.map((d) => d.priorRateM4),
        borderColor: '#64748b',
        borderDash: [5, 5],
        fill: false,
        tension: 0.25,
        pointRadius: 2,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom' as const, labels: { boxWidth: 14, font: { size: 11 } } },
    },
    scales: {
      y: {
        beginAtZero: true,
        title: { display: true, text: 'ครั้ง / วัน (M ≥ 4.0)', font: { size: 11 } },
      },
    },
  };

  const watch = mlComparison.watch;
  const policy = mlComparison.alertPolicy ?? null;
  const latch = mlComparison.latch ?? null;
  const effectiveTier = latch?.latched
    ? 'ELEVATED'
    : policy?.tier ?? (watch?.level === 'ELEVATED' ? 'ELEVATED' : watch?.level === 'WATCH' ? 'WATCH' : 'NORMAL');
  const effectiveLabel =
    effectiveTier === 'ELEVATED'
      ? watchLabels.ELEVATED
      : effectiveTier === 'WATCH'
        ? watchLabels.WATCH
        : watchLabels.MONITOR;
  const policyReason = latch?.latched && latch.reason ? latch.reason : (policy?.reason ?? null);
  const activeLatchHours = latch?.latched ? (latch.latchHours ?? 48) : (policy?.latchHours ?? 0);
  const issueHour = mlComparison.checkpointHours ?? bayesian.observationHours;
  const aShift = bayesian.posteriorA - bayesian.priorA;

  return (
    <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-base-300 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">แนวโน้มอาฟเตอร์ช็อกในวันข้างหน้า</h2>
          </div>
          <p className="text-xs text-base-content/70 mt-0.5">
            ประเมินโอกาสเกิดอาฟเตอร์ช็อกตามช่วงเวลาหลังเหตุ {event.magType} {event.mag.toFixed(1)}
          </p>
        </div>
        {(watch || policy) && (
          <span
            className={`badge font-medium text-xs ${
              effectiveTier === 'ELEVATED'
                ? 'badge-error'
                : effectiveTier === 'WATCH'
                  ? 'badge-warning'
                  : 'badge-outline'
            }`}
          >
            {effectiveLabel}
          </span>
        )}
      </div>

      {policyReason && !mlComparison.stale && (
        <div
          className={`flex flex-wrap items-start justify-between gap-2 rounded-box border px-3.5 py-2.5 text-xs ${
            effectiveTier === 'ELEVATED'
              ? 'border-error/40 bg-error/[0.06] text-base-content'
              : effectiveTier === 'WATCH'
                ? 'border-warning/40 bg-warning/[0.07] text-base-content'
                : 'border-base-300 bg-base-200/45 text-base-content/80'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
            <span className="leading-relaxed">
              <strong className="font-semibold">สรุปสถานะ:</strong> {policyReason}
            </span>
          </div>
          {activeLatchHours > 0 && (
            <span className="font-data text-[11px] text-base-content/70 whitespace-nowrap">
              {effectiveTier === 'ELEVATED'
                ? `ติดตามต่อเนื่อง ${activeLatchHours} ชม.`
                : `จับตาดูเงียบ ๆ ${activeLatchHours} ชม.`}
            </span>
          )}
        </div>
      )}

      {/* Plain-Thai Key Takeaways */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-base-200/60 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">
            {watch ? 'โอกาสเกิดแรงสั่นตามมา (ภายใน 2 วัน)' : 'โอกาสเกิดแรงสั่นตามมา (24 ชม.)'}
          </div>
          <div className="font-data text-2xl font-bold text-primary mt-0.5">
            {mlComparison.stale ? '—' : pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}
          </div>
          <div className="text-[11px] text-base-content/70 mt-1">
            {watch ? 'ขนาด 4.0 ขึ้นไป · คำนวณจากข้อมูลล่าสุด' : 'ขนาด 4.0 ขึ้นไป · จากสถิติพื้นฐาน'}
          </div>
        </div>

        <div className="bg-base-200/60 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">ขนาดแรงสั่นตามมาที่อาจเจอ</div>
          <div className="font-data text-2xl font-bold mt-0.5">ขนาด {bathExpectedMaxMag.toFixed(1)}</div>
          <div className="text-[11px] text-base-content/70 mt-1">
            ค่าเฉลี่ยโดยประมาณ (อาจแรงกว่านี้ได้ในบางครั้ง)
          </div>
        </div>

        <div className="bg-base-200/60 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">ช่วงที่ควรติดตามต่อ</div>
          <div className="font-data text-2xl font-bold mt-0.5">{watchWindowDays} วัน</div>
          <div className="text-[11px] text-base-content/70 mt-1">
            ความถี่จะค่อย ๆ ลดลงตามเวลา
          </div>
        </div>
      </div>

      {/* Simple Multi-Day Table */}
      <div className="space-y-2">
        <h3 className="font-semibold text-xs text-base-content/85">
          โอกาสเกิดอาฟเตอร์ช็อกอย่างน้อย 1 ครั้ง ตามช่วงเวลาข้างหน้า
        </h3>
        <div className="overflow-x-auto">
          <table className="table table-xs sm:table-sm border border-base-300">
            <thead>
              <tr className="bg-base-200/70">
                <th>ช่วงเวลา</th>
                <th className="text-right">M3+</th>
                <th className="text-right">M4+</th>
                <th className="text-right">M5+</th>
                <th className="text-right whitespace-nowrap">ใหญ่กว่าหลัก</th>
              </tr>
            </thead>
            <tbody className="font-data">
              {windows.map((w) => (
                <tr key={w.windowLabel}>
                  <td className="font-sans font-medium">{WINDOW_THAI[w.windowLabel] ?? w.windowLabel}</td>
                  <td className="text-right">{pct(w.probabilities.m3)}</td>
                  <td className="text-right font-semibold text-primary">{pct(w.probabilities.m4)}</td>
                  <td className="text-right">{pct(w.probabilities.m5)}</td>
                  <td className="text-right text-warning font-semibold">
                    {pct(w.probabilities.largerThanMainshock)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {aftershockTiming && (
        <div className="bg-base-200/45 border border-base-300 rounded-box p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-primary" />
              ช่วงเวลาที่มีโอกาสเกิดอาฟเตอร์ช็อกบ่อยที่สุด
            </span>
            <span className="badge badge-sm badge-outline">{aftershockTiming.peakRiskWindowLabel}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5 flex items-center justify-between">
              <span className="font-sans text-base-content/75">ช่วงที่มักเกิดลูกแรก (ขนาด 4.0+):</span>
              <strong className="text-primary">{formatWaitHoursThai(aftershockTiming.medianWaitHoursM4)}</strong>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5 flex items-center justify-between">
              <span className="font-sans text-base-content/75">ช่วงที่มักเกิดลูกแรก (ขนาด 3.0+):</span>
              <strong>{formatWaitHoursThai(aftershockTiming.medianWaitHoursM3)}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Progressive Disclosure: Scientific & Model Details */}
      <details className="group border border-base-300 rounded-box bg-base-200/35">
        <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2 list-none">
          <span>ข้อมูลเชิงลึกสำหรับผู้สนใจ (กราฟการลดทอนและค่าโมเดล LogReg-55 / ETAS)</span>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="px-3.5 pb-4 pt-2 border-t border-base-300/80 space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base-content/75">
              โครงสร้างธรณีวิทยา:{' '}
              <strong className="text-base-content">
                {event.regime === 'subduction' ? 'เขตมุดตัว (Subduction)' : 'รอยเลื่อนบนบก (Active Crustal)'}
              </strong>
            </span>
            <span className="badge badge-outline font-data text-[11px]">
              Worker CPU: {mlComparison.inferenceMs.toFixed(2)} ms
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-base-content">รอบประเมินหลังเหตุหลัก (9 รอบ)</strong>
              <div className="flex flex-wrap gap-1 font-data">
                {hours.map((h) => (
                  <span
                    key={h}
                    className={`badge badge-xs ${
                      mlComparison.checkpointHours === h ? 'badge-primary' : 'badge-ghost'
                    }`}
                  >
                    {timeLabel(h)}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-base-content/75">
              ช่วงพยากรณ์ {timeLabel(issueHour)} – {timeLabel(issueHour + 24)} หลังเหตุหลัก
              {prediction.mode === 'live' && ` (สิ้นสุด ${new Date(mlComparison.forecastEndMs).toLocaleString('th-TH')})`}
            </p>
            <p className="text-base-content/75">
              ประวัติพื้นที่ 2 ปีในรัศมี 100 กม.:{' '}
              {mlComparison.history.available
                ? `M≥4.5 จำนวน ${mlComparison.history.count} ครั้ง`
                : 'ข้อมูลย้อนหลังไม่เพียงพอ'}
              {mlComparison.history.maxMag > 0 && ` สูงสุด M${mlComparison.history.maxMag.toFixed(1)}`}
            </p>
            {watch && (
              <p className="text-base-content/75">
                เกณฑ์เฝ้าเงียบ {pct(watch.low)}, เกณฑ์ระดับสูง{' '}
                {watch.high === null ? 'ปิดในรอบนี้' : pct(watch.high)}, อัตรา Spatial ETAS{' '}
                {watch.rate.toFixed(2)} ครั้ง/วัน
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-[11px] text-base-content/65 font-sans">RJ89 Prior</div>
              <div className="font-semibold">{pct(mlComparison.rjPriorProb24hM4)}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-[11px] text-base-content/65 font-sans">Bayesian RJ89</div>
              <div className="font-semibold">{pct(mlComparison.bayesianProb24hM4)}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-[11px] text-base-content/65 font-sans">RF เดิม (4 รอบ)</div>
              <div className="font-semibold">{pct(mlComparison.rfProb24hM4)}</div>
            </div>
            <div className="bg-primary/10 border border-primary/30 rounded px-2.5 py-1.5">
              <div className="text-[11px] text-primary font-sans font-medium">
                {watch ? 'Random Forest (หลัก)' : 'Bayesian'}
              </div>
              <div className="font-semibold text-primary">
                {pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}
              </div>
            </div>
          </div>

          <p className="font-data text-[11px] text-base-content/70">
            Bayesian a: {bayesian.priorA.toFixed(2)} → {bayesian.posteriorA.toFixed(2)} (
            {aShift >= 0 ? `+${aShift.toFixed(2)}` : aShift.toFixed(2)}) · พบลูก M≥3.5 แล้ว{' '}
            {bayesian.observedAftershocksCount} ครั้ง
          </p>

          <div>
            <h4 className="font-medium text-base-content/85 mb-2">
              กราฟอัตราการเกิดอาฟเตอร์ช็อกตามเวลา (Modified Omori-Utsu)
            </h4>
            <div className="h-48 w-full bg-base-100 rounded p-2 border border-base-300">
              <Line data={chartData} options={chartOptions} />
            </div>
          </div>
        </div>
      </details>

      <p className="text-[11px] text-base-content/65 flex items-start gap-1.5 leading-relaxed">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          ข้อมูลนี้เป็นการประเมินความน่าจะเป็นหลังเกิดแผ่นดินไหวหลัก ไม่สามารถระบุวันเวลาเกิดอาฟเตอร์ช็อกล่วงหน้าได้
        </span>
      </p>
    </section>
  );
}
