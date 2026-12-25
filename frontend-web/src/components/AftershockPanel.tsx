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
import { formatWaitHoursThai, localeOf } from '../lib/timeFormat';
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

/** The API sends one of three Thai labels. */
function peakLabel(label: string, lang: 'en' | 'zh'): string {
  if (label.startsWith('1–6')) return lang === 'en' ? 'First 1–6 hours after the mainshock' : '主震后 1–6 小时';
  if (label.startsWith('6–24')) return lang === 'en' ? '6–24 hours after the mainshock' : '主震后 6–24 小时';
  return lang === 'en' ? 'Continued watch, rate falling' : '持续关注期，频率递减';
}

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

  const crustal = event.regime !== 'subduction';
  const chartData = {
    labels: decayCurve.map((d) => d.label),
    datasets: [
      {
        label: pick('อัตราคาดหมายหลังปรับข้อมูลจริง (M ≥ 4.0 / วัน)', 'Expected rate after observed data (M ≥ 4.0 / day)', '结合实测后的预期频率（M ≥ 4.0 / 天）'),
        data: decayCurve.map((d) => d.posteriorRateM4),
        borderColor: '#0f5c63',
        backgroundColor: 'rgba(15, 92, 99, 0.12)',
        fill: true,
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: pick('ค่าฐานก่อนปรับข้อมูลจริง (RJ89)', 'Baseline before observed data (RJ89)', '结合实测前的基准（RJ89）'),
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
      legend: { position: 'bottom' as const, labels: { boxWidth: 14, font: { size: 12 } } },
    },
    scales: {
      y: {
        beginAtZero: true,
        title: { display: true, text: pick('ครั้ง / วัน (M ≥ 4.0)', 'Events / day (M ≥ 4.0)', '次 / 天 (M ≥ 4.0)'), font: { size: 12 } },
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
            {pick(...watchLabels[watch.level])}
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
          <div className="text-xs text-base-content/70 mt-1">
            {watch ? pick('ประเมินจาก AI + สถิติย้อนหลัง', 'AI + historical statistics', 'AI 与历史统计综合预测') : pick('ประเมินจากสถิติพื้นฐาน', 'Baseline statistics', '基础统计估算')}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:px-4">
          <div className="text-xs text-base-content/70">{pick('ขนาดลูกใหญ่สุดโดยประมาณ', 'Expected Max Aftershock', '预计最大余震震级')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">M {bathExpectedMaxMag.toFixed(1)}</div>
          <div className="text-xs text-base-content/70 mt-1">
            {pick('ค่าเฉลี่ยทางสถิติ ไม่ใช่เพดานสูงสุด', 'Statistical mean (Båth’s law)', '统计学均值，非绝对上限')}
          </div>
        </div>

        <div className="py-2 sm:py-0 sm:pl-4">
          <div className="text-xs text-base-content/70">{pick('ช่วงที่ควรติดตามต่อ', 'Recommended Watch', '建议持续关注期')}</div>
          <div className="font-data text-2xl font-bold mt-0.5">{watchWindowDays} {pick('วัน', 'days', '天')}</div>
          <div className="text-xs text-base-content/70 mt-1">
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
          <table className="table table-sm max-sm:[&_:is(td,th)]:px-2 border border-base-300">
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
            <span className="badge badge-sm badge-outline">{lang === 'th'
              ? aftershockTiming.peakRiskWindowLabel
              : peakLabel(aftershockTiming.peakRiskWindowLabel, lang)}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-base-300/60 font-data">
            <div className="py-1.5 sm:pr-4 flex items-center justify-between">
              <span className="font-sans text-base-content/75">{pick('เวลารอโดยเฉลี่ย (ลูกแรง M4+):', 'Typical wait (Strong M4+):', '平均等待时间 (强余震 M4+):')}</span>
              <strong className="text-primary">{formatWaitHoursThai(aftershockTiming.medianWaitHoursM4, lang)}</strong>
            </div>
            <div className="py-1.5 sm:pl-4 flex items-center justify-between">
              <span className="font-sans text-base-content/75">{pick('เวลารอโดยเฉลี่ย (ลูกเบา M3+):', 'Typical wait (Light M3+):', '平均等待时间 (轻余震 M3+):')}</span>
              <strong>{formatWaitHoursThai(aftershockTiming.medianWaitHoursM3, lang)}</strong>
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
              {pick('โครงสร้างธรณีวิทยา:', 'Tectonic setting:', '地质构造：')}{' '}
              <strong className="text-base-content">
                {crustal
                  ? pick('รอยเลื่อนบนบก (Active Crustal)', 'Active crustal fault', '陆地活动断层')
                  : pick('เขตมุดตัว (Subduction)', 'Subduction zone', '俯冲带')}
              </strong>
            </span>
            <span className="badge badge-outline font-data text-xs">
              Worker CPU: {mlComparison.inferenceMs.toFixed(2)} ms
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-base-content">{pick('รอบประเมินหลังเหตุหลัก (9 รอบ)', 'Checkpoints after the mainshock (9)', '主震后评估时间点（9 个）')}</strong>
              <div className="flex flex-wrap gap-1 font-data">
                {hours.map((h) => (
                  <span
                    key={h}
                    className={`badge badge-sm text-xs ${
                      mlComparison.checkpointHours === h ? 'badge-primary' : 'badge-ghost'
                    }`}
                  >
                    {timeLabel(h, lang)}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-base-content/75">
              {pick(
                `ช่วงพยากรณ์ ${timeLabel(issueHour)} – ${timeLabel(issueHour + 24)} หลังเหตุหลัก`,
                `Forecast window ${timeLabel(issueHour, lang)} – ${timeLabel(issueHour + 24, lang)} after the mainshock`,
                `预测时段：主震后 ${timeLabel(issueHour, lang)} – ${timeLabel(issueHour + 24, lang)}`
              )}
              {prediction.mode === 'live' && ` (${pick('สิ้นสุด', 'ends', '截至')} ${new Date(mlComparison.forecastEndMs).toLocaleString(localeOf(lang))})`}
            </p>
            <p className="text-base-content/75">
              {pick('ประวัติพื้นที่ 2 ปีในรัศมี 100 กม.:', 'Past 2 years within 100 km:', '过去 2 年 100 公里内：')}{' '}
              {mlComparison.history.available
                ? pick(`M≥4.5 จำนวน ${mlComparison.history.count} ครั้ง`, `${mlComparison.history.count} events of M≥4.5`, `M≥4.5 共 ${mlComparison.history.count} 次`)
                : pick('ข้อมูลย้อนหลังไม่เพียงพอ', 'not enough history', '历史数据不足')}
              {mlComparison.history.maxMag > 0 && ` ${pick('สูงสุด', 'max', '最大')} M${mlComparison.history.maxMag.toFixed(1)}`}
            </p>
            {watch && (
              <p className="text-base-content/75">
                {pick('เกณฑ์เฝ้าเงียบ', 'Watch cutoff', '关注阈值')} {pct(watch.low)}, {pick('เกณฑ์ระดับสูง', 'high cutoff', '高级别阈值')}{' '}
                {watch.high === null ? pick('ปิดในรอบนี้', 'off at this checkpoint', '本时间点关闭') : pct(watch.high)}, {pick('อัตรา Spatial ETAS', 'Spatial ETAS rate', 'Spatial ETAS 频率')}{' '}
                {watch.rate.toFixed(2)} {pick('ครั้ง/วัน', 'per day', '次/天')}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-xs text-base-content/65 font-sans">RJ89 Prior</div>
              <div className="font-semibold">{pct(mlComparison.rjPriorProb24hM4)}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-xs text-base-content/65 font-sans">Bayesian RJ89</div>
              <div className="font-semibold">{pct(mlComparison.bayesianProb24hM4)}</div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
              <div className="text-xs text-base-content/65 font-sans">{pick('RF เดิม (4 รอบ)', 'Earlier RF (4 checkpoints)', '旧版 RF（4 个时间点）')}</div>
              <div className="font-semibold">{pct(mlComparison.rfProb24hM4)}</div>
            </div>
            <div className="bg-primary/10 border border-primary/30 rounded px-2.5 py-1.5">
              <div className="text-xs text-primary font-sans font-medium">
                {watch ? pick('LogReg-55 (หลัก)', 'LogReg-55 (main)', 'LogReg-55（主）') : 'Bayesian'}
              </div>
              <div className="font-semibold text-primary">
                {pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}
              </div>
            </div>
          </div>

          <p className="font-data text-xs text-base-content/70">
            Bayesian a: {bayesian.priorA.toFixed(2)} → {bayesian.posteriorA.toFixed(2)} (
            {aShift >= 0 ? `+${aShift.toFixed(2)}` : aShift.toFixed(2)}) · {pick(
              `พบลูก M≥3.5 แล้ว ${bayesian.observedAftershocksCount} ครั้ง`,
              `${bayesian.observedAftershocksCount} aftershocks of M≥3.5 so far`,
              `已观测到 M≥3.5 余震 ${bayesian.observedAftershocksCount} 次`
            )}
          </p>

          <div>
            <h4 className="font-medium text-base-content/85 mb-2">
              {pick('กราฟอัตราการเกิดอาฟเตอร์ช็อกตามเวลา (Modified Omori-Utsu)', 'Aftershock rate over time (Modified Omori-Utsu)', '余震频率随时间变化（Modified Omori-Utsu）')}
            </h4>
            <div className="h-48 w-full bg-base-100 rounded p-2 border border-base-300">
              <Line
                data={chartData}
                options={chartOptions}
                aria-label={pick('กราฟอัตราการเกิดอาฟเตอร์ช็อกตามเวลา', 'Chart of aftershock rate over time', '余震频率变化图')}
              />
            </div>
          </div>
        </div>
      </details>

      <p className="text-xs text-base-content/65 flex items-start gap-1.5 leading-relaxed">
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
