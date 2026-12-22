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
import { useI18n } from '../lib/i18n';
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
  const { lang, pick } = useI18n();
  if (!prediction) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-5 text-sm text-base-content/70">
        {pick(
          'เลือกแผ่นดินไหวจากรายการด้านบน หรือเปิดโหมดจำลองเพื่อดูแนวโน้มอาฟเตอร์ช็อก',
          'Select an earthquake or switch to Simulation to view aftershock trends.',
          '选择一次地震或进入模拟模式查看余震趋势。'
        )}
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
  const issueHour = mlComparison.checkpointHours ?? bayesian.observationHours;
  const aShift = bayesian.posteriorA - bayesian.priorA;

  return (
    <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-base-300 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            <h2 className="font-semibold text-base">{pick('แนวโน้มอาฟเตอร์ช็อกในวันข้างหน้า', 'Upcoming Aftershock Outlook', '未来余震趋势预测')}</h2>
          </div>
          <p className="text-xs text-base-content/70 mt-0.5">
            {pick(
              `ประเมินโอกาสเกิดอาฟเตอร์ช็อกตามช่วงเวลาหลังเหตุขนาด M ${event.mag.toFixed(1)}`,
              `Aftershock probability windows following M ${event.mag.toFixed(1)}`,
              `M ${event.mag.toFixed(1)} 主震后的分时段余震概率评估`
            )}
          </p>
        </div>
        {watch && (
          <span className="badge badge-outline font-medium text-xs">
            {watchLabels[watch.level]}
          </span>
        )}
      </div>

      {/* Plain-Thai Key Takeaways (Flat hairline-divided) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-base-300/70">
        <div className="py-2 sm:py-0 sm:pr-4">
          <div className="text-xs text-base-content/70">
            {watch
              ? pick('โอกาสอาฟเตอร์ช็อก M4+ (48 ชม. หลังเหตุ)', 'M4+ Aftershock (48h)', '震后 48h M4+ 余震概率')
              : pick('โอกาสเกิด M4+ ใน 24 ชม.', 'M4+ Chance (24h)', '24h M4+ 发生概率')}
          </div>
          <div className="font-data text-2xl font-bold text-primary mt-0.5">
            {mlComparison.stale ? '—' : pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}
          </div>
          <div className="text-[11px] text-base-content/70 mt-1">
            {watch ? pick('ประเมินจาก AI + สถิติย้อนหลัง', 'AI + historical statistics', 'AI 与历史统计综合预测') : pick('ประเมินจากสถิติพื้นฐาน', 'Baseline statistics', '基础统计估算')}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:px-4">
          <div className="text-xs text-base-content/70">{pick('ขนาดลูกใหญ่สุดโดยประมาณ', 'Expected Max Aftershock', '预计最大余震震级')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">M {bathExpectedMaxMag.toFixed(1)}</div>
          <div className="text-[11px] text-base-content/70 mt-1">
            {pick('ค่าเฉลี่ยทางสถิติ ไม่ใช่เพดานสูงสุด', 'Statistical mean (Båth’s law)', '统计学均值，非绝对上限')}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:pl-4">
          <div className="text-xs text-base-content/70">{pick('ช่วงที่ควรติดตามต่อ', 'Recommended Watch', '建议持续关注期')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">{watchWindowDays} {pick('วัน', 'days', '天')}</div>
          <div className="text-[11px] text-base-content/70 mt-1">
            {pick('ความถี่จะค่อย ๆ ลดลงตามเวลา', 'Rate decays over time', '余震频率随时间逐步衰减')}
          </div>
        </div>
      </div>

      {/* Simple Multi-Day Table */}
      <div className="space-y-2">
        <h3 className="font-semibold text-xs text-base-content/85">
          {pick('โอกาสเกิดอาฟเตอร์ช็อกอย่างน้อย 1 ครั้ง ตามช่วงเวลาข้างหน้า', 'Probability of ≥1 Aftershock by Window', '未来各时段至少发生 1 次余震的概率')}
        </h3>
        <div className="overflow-x-auto">
          <table className="table table-xs sm:table-sm border border-base-300">
            <thead>
              <tr className="bg-base-200/70">
                <th>{pick('ช่วงเวลา', 'Window', '时段')}</th>
                <th className="text-right">M3+</th>
                <th className="text-right">M4+</th>
                <th className="text-right">M5+</th>
                <th className="text-right whitespace-nowrap">{pick('ใหญ่กว่าหลัก', 'Larger', '超过主震')}</th>
              </tr>
            </thead>
            <tbody className="font-data">
              {windows.map((w) => (
                <tr key={w.windowLabel}>
                  <td className="font-sans font-medium">
                    {lang === 'en'
                      ? w.windowLabel
                      : lang === 'zh'
                        ? w.windowLabel.replace('h', ' 小时').replace('d', ' 天')
                        : (WINDOW_THAI[w.windowLabel] ?? w.windowLabel)}
                  </td>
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
        <div className="border-t border-base-300/70 pt-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-primary" />
              {pick('ช่วงที่มีโอกาสเกิดอาฟเตอร์ช็อกบ่อยที่สุด', 'Peak Aftershock Activity Window', '余震最频繁时段')}
            </span>
            <span className="badge badge-sm badge-outline">{aftershockTiming.peakRiskWindowLabel}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-base-300/60 font-data">
            <div className="py-1.5 sm:pr-4 flex items-center justify-between">
              <span className="font-sans text-base-content/75">{pick('เวลารอโดยเฉลี่ย (ลูกแรง M4+):', 'Typical wait (Strong M4+):', '平均等待时间 (强余震 M4+):')}</span>
              <strong className="text-primary">{formatWaitHoursThai(aftershockTiming.medianWaitHoursM4)}</strong>
            </div>
            <div className="py-1.5 sm:pl-4 flex items-center justify-between">
              <span className="font-sans text-base-content/75">{pick('เวลารอโดยเฉลี่ย (ลูกเบา M3+):', 'Typical wait (Light M3+):', '平均等待时间 (轻余震 M3+):')}</span>
              <strong>{formatWaitHoursThai(aftershockTiming.medianWaitHoursM3)}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Progressive Disclosure: Scientific & Model Details (Flat divider) */}
      <details className="group border-t border-base-300/70 pt-2">
        <summary className="cursor-pointer select-none py-1.5 text-xs font-medium flex items-center justify-between gap-2 list-none">
          <span>
            {pick(
              'ดูกราฟและรายละเอียดเชิงวิชาการ (AI & สถิติ)',
              'View Decay Graph & Technical Model Details',
              '查看衰减曲线与专业模型参数'
            )}
          </span>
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
          {pick(
            'เป็นการประเมินโอกาสความน่าจะเป็นหลังเกิดเหตุหลัก ไม่สามารถระบุเวลาเกิดอาฟเตอร์ช็อกล่วงหน้าได้แน่นอน',
            'Statistical probability after a mainshock; exact aftershock timing cannot be predicted.',
            '此为主震后的概率统计评估，无法提前精确预测余震发生时间。'
          )}
        </span>
      </p>
    </section>
  );
}
