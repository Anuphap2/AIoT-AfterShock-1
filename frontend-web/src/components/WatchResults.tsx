import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Calculator, ChevronDown, Layers, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { timeLabel } from '../lib/checkpoints';
import { useI18n } from '../lib/i18n';
import type { BacktestMetrics, Counts, PrimaryReport } from '../types';
import { MathTex } from './MathTex';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);
// Readable on both the light and the dark theme.
ChartJS.defaults.color = '#8e8e93';
ChartJS.defaults.borderColor = 'rgba(142, 142, 147, 0.22)';

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

function safeRatioPct(num: number, den: number, none: string): string {
  if (!Number.isFinite(den) || den <= 0) return none;
  return pct(num / den);
}

function Cells({ counts, watched }: { counts: Counts; watched?: number }) {
  const { pick } = useI18n();
  const none = pick('ไม่มีตัวอย่าง', 'No samples', '无样本');
  const { tn, tp, fp, fn } = counts;
  const denominator = watched ?? tp + fp;
  return (
    <>
      <td className="text-right tabular-nums">{tn.toLocaleString()}</td>
      <td className="text-right tabular-nums">{tp.toLocaleString()}</td>
      <td className="text-right tabular-nums">{fp.toLocaleString()}</td>
      <td className="text-right tabular-nums">{fn.toLocaleString()}</td>
      <td className="text-right tabular-nums">{safeRatioPct(fn, tp + fn, none)}</td>
      <td className="text-right tabular-nums font-semibold">{safeRatioPct(tp, denominator, none)}</td>
    </>
  );
}

interface WatchResultsProps {
  report: PrimaryReport;
  legacyMetrics?: BacktestMetrics | null;
}

export function WatchResults({ report, legacyMetrics }: WatchResultsProps) {
  const { lang, pick } = useI18n();
  const [tier, setTier] = useState<'watch' | 'elevated'>('watch');
  const [delay, setDelay] = useState(0);
  const [mode, setMode] = useState<'walk' | 'fixed'>('walk');
  const [detail, setDetail] = useState<'rf' | 'xgb' | 'lgb'>('rf');
  const [legacyHour, setLegacyHour] = useState(6);

  const names = {
    // The report still files the main model under `rf`; since V8 it is a logistic regression.
    rf: 'LogReg-55 + Spatial ETAS + b-positive',
    xgb: 'XGBoost',
    lgb: 'LightGBM',
  };

  const comparison = report[mode];
  const r = comparison.rf.delays[delay];
  const miss = r.events > 0 ? r.missed / r.events : 0;
  const eceRounds = comparison.rf.rounds.filter((row) => row.ece != null);
  const meanEce =
    eceRounds.length > 0
      ? eceRounds.reduce((sum, row) => sum + (row.ece ?? 0), 0) / eceRounds.length
      : 0;
  const elevPrecRounds = comparison.rf.rounds.filter(
    (row) => row.elevated.tp + row.elevated.fp > 0
  );
  const avgElevPrec =
    elevPrecRounds.length > 0
      ? elevPrecRounds.reduce(
          (sum, row) => sum + row.elevated.tp / (row.elevated.tp + row.elevated.fp),
          0
        ) / elevPrecRounds.length
      : 0;
  const avgElevAcc =
    comparison.rf.rounds.reduce(
      (sum, row) => sum + (row.elevated.tp + row.elevated.tn) / Math.max(1, report.n),
      0
    ) / Math.max(1, comparison.rf.rounds.length);

  // Build comparison chart data from legacy metrics (or RF fallback)
  const activeLegacyModels = legacyMetrics?.byHour[legacyHour] ?? null;
  const hasLegacyModels = Boolean(activeLegacyModels && Object.keys(activeLegacyModels).length > 0);
  const brierLabels = hasLegacyModels
    ? Object.keys(activeLegacyModels!).map((m) => m.replace(/_/g, ' '))
    : (['LogReg-55', 'XGBoost', 'LightGBM'] as const);
  const secondSeriesLabel = hasLegacyModels
    ? pick('F1 (สูงดีกว่า)', 'F1 (higher is better)', 'F1（越高越好）')
    : pick('Precision (สูงดีกว่า)', 'Precision (higher is better)', 'Precision（越高越好）');
  const brierLabelText = pick('Brier (ต่ำดีกว่า)', 'Brier (lower is better)', 'Brier（越低越好）');
  const brierChart = useMemo(
    () => ({
      labels: [...brierLabels],
      datasets: [
        {
          label: brierLabelText,
          data: hasLegacyModels
            ? Object.keys(activeLegacyModels!).map((m) => activeLegacyModels![m].brier_score)
            : (['rf', 'xgb', 'lgb'] as const).map(
                (k) =>
                  comparison[k].rounds.reduce((s, row) => s + row.brier, 0) /
                  Math.max(1, comparison[k].rounds.length)
              ),
          backgroundColor: '#d42015',
          borderRadius: 6,
          maxBarThickness: 28,
        },
        {
          label: secondSeriesLabel,
          data: hasLegacyModels
            ? Object.keys(activeLegacyModels!).map((m) => activeLegacyModels![m].f1)
            : (['rf', 'xgb', 'lgb'] as const).map((k) => {
                const c = comparison[k].delays[delay].confusion;
                return c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 0;
              }),
          backgroundColor: '#8e8e93',
          borderRadius: 6,
          maxBarThickness: 28,
        },
      ],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasLegacyModels, activeLegacyModels, comparison, delay, brierLabelText, secondSeriesLabel]
  );

  const brierOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false as const,
      plugins: {
        legend: {
          position: 'bottom' as const,
          labels: { boxWidth: 14, padding: 14, usePointStyle: true, pointStyle: 'rectRounded' },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          suggestedMax: 0.6,
          grid: { color: 'rgba(142, 142, 147, 0.16)' },
        },
        x: {
          grid: { display: false },
        },
      },
    }),
    []
  );

  const selectedBins =
    hasLegacyModels && legacyMetrics?.selectedModel
      ? activeLegacyModels?.[legacyMetrics.selectedModel]?.calibration_bins ?? []
      : [];
  const rfConfusion = r.confusion;
  const falseWatches = r.watched - rfConfusion.tp;
  const falseShare = r.watched > 0 ? `${Math.round((falseWatches / r.watched) * 100)}%` : '0%';
  const rfRecall = rfConfusion.tp + rfConfusion.fn > 0 ? rfConfusion.tp / (rfConfusion.tp + rfConfusion.fn) : 0;
  const rfPrecision = r.watched > 0 ? rfConfusion.tp / r.watched : 0;
  const rfAccuracy =
    rfConfusion.tp + rfConfusion.tn + rfConfusion.fp + rfConfusion.fn > 0
      ? (rfConfusion.tp + rfConfusion.tn) /
        (rfConfusion.tp + rfConfusion.tn + rfConfusion.fp + rfConfusion.fn)
      : 0;
  const rfF1 =
    rfPrecision + rfRecall > 0 ? (2 * rfPrecision * rfRecall) / (rfPrecision + rfRecall) : 0;
  const binLabels = selectedBins.map((b) => b.bin);
  const obsFreqLabel = pick('ความถี่ที่เกิดจริง', 'Observed frequency', '实际发生频率');
  const idealLineLabel = pick('เส้นอ้างอิงอุดมคติ', 'Ideal reference line', '理想参考线');
  const predProbAxisLabel = pick('ช่วงความน่าจะเป็นที่ทำนาย', 'Predicted probability', '预测概率区间');
  const calibrationChart = useMemo(
    () => ({
      labels: binLabels,
      datasets: [
        {
          label: obsFreqLabel,
          data: selectedBins.map((b) => b.obs_rate),
          borderColor: '#d42015',
          backgroundColor: '#d42015',
          borderWidth: 2.5,
          tension: 0.25,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: idealLineLabel,
          data: selectedBins.map((b) => b.mean_pred),
          borderColor: '#8e8e93',
          borderWidth: 2,
          borderDash: [5, 5],
          tension: 0,
          pointRadius: 0,
        },
      ],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedBins, obsFreqLabel, idealLineLabel]
  );

  const calibrationOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false as const,
      plugins: {
        legend: {
          position: 'bottom' as const,
          labels: { boxWidth: 14, padding: 14 },
        },
      },
      scales: {
        y: {
          min: 0,
          max: 1,
          grid: { color: 'rgba(142, 142, 147, 0.16)' },
          title: { display: true, text: obsFreqLabel },
        },
        x: {
          grid: { color: 'rgba(142, 142, 147, 0.12)' },
          title: { display: true, text: predProbAxisLabel },
        },
      },
    }),
    [obsFreqLabel, predProbAxisLabel]
  );

  const perDay = pick('ครั้ง/วัน', 'per day', '次/天');
  const times = pick('ครั้ง', 'events', '次');
  const km = pick('กม.', 'km', 'km');

  const heading = (last: string) => (
    <>
      <th className="text-right" title={pick('TN: ไม่เตือนและไม่เกิด', 'TN: no alert, no event', 'TN：未预警且未发生')}>{pick('เงียบถูก', 'Quiet OK', '正确静默')}</th>
      <th className="text-right" title={pick('TP: เตือนแล้วเกิดจริง', 'TP: alert and event', 'TP：预警且发生')}>{pick('เตือนถูก', 'Caught', '命中')}</th>
      <th className="text-right" title={pick('FP: เตือนแต่ไม่เกิด', 'FP: alert, no event', 'FP：预警但未发生')}>{pick('เตือนเก้อ', 'False', '误报')}</th>
      <th className="text-right" title={pick('FN: ไม่เตือนแต่เกิด', 'FN: event, no alert', 'FN：未预警但发生')}>{pick('พลาด', 'Missed', '漏报')}</th>
      <th className="text-right">{pick('อัตราพลาด', 'Miss %', '漏报率')}</th>
      <th className="text-right">{last}</th>
    </>
  );

  return (
    <div className="space-y-4">
      {/* Header Bar with Test Controls right beside Title */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-bold tracking-[-0.02em] text-base-content">{pick('ความแม่นยำระบบ', 'Model Accuracy & Backtest', '模型准确度与历史回测')}</h1>
            <p className="text-sm text-secondary-ink mt-0.5">
              {pick(
                `ทดสอบย้อนหลัง ${report.n.toLocaleString()} ลำดับเหตุการณ์ในอาเซียน (ฝึกจากข้อมูลย้อนหลัง ${report.trainingYears ?? 10} ปี)`,
                `Backtested across ${report.n.toLocaleString()} ASEAN sequences (${report.trainingYears ?? 10}-year training history)`,
                `基于东盟 ${report.n.toLocaleString()} 组地震序列历史回测（${report.trainingYears ?? 10} 年历史训练数据）`
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="bt-mode-select">{pick('วิธีทดสอบ', 'Test method', '测试方法')}</label>
          <select
            id="bt-mode-select"
            className="select select-bordered h-11 w-auto text-sm"
            value={mode}
            onChange={(e) => setMode(e.target.value === 'fixed' ? 'fixed' : 'walk')}
          >
            <option value="walk">{pick('ฝึกใหม่ทุก 3 เดือน', 'Walk-Forward (3m)', '每3个月滚动重训')}</option>
            <option value="fixed">{pick('ฝึกครั้งเดียว', 'Fixed Split', '单次训练')}</option>
          </select>

          <label className="sr-only" htmlFor="bt-delay-select">{pick('หน่วงเวลา', 'Delay', '延迟')}</label>
          <select
            id="bt-delay-select"
            className="select select-bordered h-11 w-auto text-sm"
            value={delay}
            onChange={(e) => setDelay(Number(e.target.value))}
          >
            {Object.keys(comparison.rf.delays).map((d) => (
              <option key={d} value={d}>
                {pick(`หน่วงเวลา ${d} นาที`, `Delay ${d} min`, `延迟 ${d} 分钟`)}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* 1-line Plain-Thai Takeaway for Non-Technical Visitors */}
      <div className="obs-panel px-4 py-3 text-xs sm:text-[13px] text-base-content bg-primary/[0.04] border border-primary/20 leading-relaxed">
        {pick(
          <>
            <strong>สรุปสั้น ๆ:</strong> เมื่อเกิดอาฟเตอร์ช็อกจริง ระบบเฝ้าไว้ทัน <strong>{pct(1 - miss)}</strong> แลกกับการเฝ้าเกินจำเป็นจำนวนมาก จากที่เปิดเฝ้าระวัง {r.watched.toLocaleString()} ครั้ง มี <strong>{falseWatches.toLocaleString()} ครั้ง ({falseShare}) ที่ไม่มีอาฟเตอร์ช็อกตามมา</strong> ระดับเฝ้าระวังจึงแสดงบนหน้าจอโดยไม่ส่งเสียง
          </>,
          <>
            <strong>In short:</strong> The system was already watching for <strong>{pct(1 - miss)}</strong> of the aftershocks that happened. The cost is many false watches: of {r.watched.toLocaleString()} watches opened, <strong>{falseWatches.toLocaleString()} ({falseShare}) had no aftershock</strong>. That is why the watch level shows on screen without a sound.
          </>,
          <>
            <strong>一句话总结：</strong>对真实发生的余震，系统提前监测到 <strong>{pct(1 - miss)}</strong>，代价是大量误报：在开启的 {r.watched.toLocaleString()} 次监测中，<strong>{falseWatches.toLocaleString()} 次（{falseShare}）之后没有余震</strong>。因此“关注”级别只在屏幕显示，不鸣响。
          </>
        )}
      </div>

      {/* 3 Crisp KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4" aria-live="polite">
        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('จากเหตุที่เกิดจริง ระบบเฝ้าทันกี่ครั้ง', 'Of real aftershocks, how many caught?', '实际余震中及时监测比例')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(1 - miss)}
            </div>
            <div className="text-xs text-secondary-ink">
              {pick(
                `เฝ้าทัน ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()} เหตุ`,
                `Caught ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()}`,
                `命中 ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()} 次`
              )}
            </div>
          </div>
        </div>

        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('จากการเตือนระดับสูง เกิดจริงกี่ครั้ง', 'Of high alerts, how many occurred?', '高风险预警实际发生率')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(avgElevPrec)}
            </div>
            <div className="text-xs text-secondary-ink">
              {pick(`ความแม่นยำรวม ${pct(avgElevAcc)}`, `Overall Accuracy ${pct(avgElevAcc)}`, `平均总准确率 ${pct(avgElevAcc)}`)}
            </div>
          </div>
        </div>

        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('ความคลาดเคลื่อนของเปอร์เซ็นต์', 'Probability Error (ECE)', '概率误差 (ECE)')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(meanEce)}
            </div>
            <div className="text-xs text-secondary-ink">
              {pick('ยิ่งใกล้ 0% ยิ่งทำนายเปอร์เซ็นต์แม่น', 'Closer to 0% = more accurate probabilities', '越接近 0% 说明概率越准确')}
            </div>
          </div>
        </div>
      </section>

      {/* Main 48h Comparison Table */}
      <section className="obs-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-base-300 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base text-base-content">
              {pick(`ผลทดสอบย้อนหลัง 48 ชม. (หน่วงเวลา ${delay} นาที)`, `48h Backtest Comparison (${delay}m delay)`, `48小时历史回测对比 (延迟 ${delay} 分钟)`)}
            </h2>
            <p className="text-xs text-secondary-ink mt-0.5">
              {pick(
                'เงียบถูก (TN) · เตือนถูก (TP) · เตือนเก้อ (FP) · พลาด (FN)',
                'TN = Correctly quiet · TP = Alerted & occurred · FP = False alarm · FN = Missed',
                'TN = 正确静默 · TP = 预警且发生 · FP = 误报 · FN = 漏报'
              )}
            </p>
          </div>
          <span className="text-xs text-secondary-ink">
            {mode === 'walk' ? pick('ฝึกใหม่ทุก 3 เดือน', 'Walk-Forward (3m)', '每3个月重训') : pick('ฝึกครั้งเดียว', 'Fixed Split', '单次训练')} · {pick('เป้าพลาด ≤ 5%', 'Miss Target ≤ 5%', '漏报目标 ≤ 5%')}
          </span>
        </div>
        <div className="overflow-x-auto thin-scroll" tabIndex={0} role="region" aria-label={pick('ตารางผลทดสอบ', 'Test results table', '测试结果表')}>
          <table className="table table-sm font-data">
            <thead>
              <tr className="bg-base-200/60 font-sans text-xs">
                <th>{pick('โมเดล', 'Model', '模型')}</th>
                {heading(pick('เฝ้าทัน / ที่เฝ้า', 'Precision', '命中率'))}
              </tr>
            </thead>
            <tbody>
              {(['rf', 'xgb', 'lgb'] as const).map((key) => {
                const result = comparison[key].delays[delay];
                return (
                  <tr key={key} className={key === 'rf' ? 'bg-primary/[0.06] font-semibold' : ''}>
                    <td className="font-sans whitespace-nowrap">{names[key]}</td>
                    <Cells counts={result.confusion} watched={result.watched} />
                  </tr>
                );
              })}
              <tr>
                <td className="font-sans whitespace-nowrap">{pick('LogReg-55 ระดับสูงเท่านั้น · 0 นาที', 'LogReg-55, high level only · 0 min', 'LogReg-55 仅高级别 · 0 分钟')}</td>
                <Cells
                  counts={comparison.rf.elevated.confusion}
                  watched={comparison.rf.elevated.watched}
                />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Side-by-Side Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="obs-panel p-4 sm:p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="font-bold text-sm text-base-content">{pick('เปรียบเทียบคะแนนแต่ละระบบ AI', 'AI Model Score Comparison', '各 AI 模型评分对比')}</h3>
            <span className="text-xs text-secondary-ink">
              {hasLegacyModels
                ? pick('แท่งซ้ายต่ำดี (Brier) · แท่งขวาสูงดี (F1)', 'Lower Brier · Higher F1', 'Brier 越低越好 · F1 越高越好')
                : pick('แท่งซ้ายต่ำดี (Brier) · แท่งขวาสูงดี (Precision)', 'Lower Brier · Higher Precision', 'Brier 越低越好 · Precision 越高越好')}
            </span>
          </div>
          <div className="relative w-full h-56">
            <Bar
              aria-label={pick('กราฟเทียบคะแนนความแม่นของแต่ละโมเดล', 'Chart comparing model scores', '各模型得分对比图')}
              data={brierChart}
              options={brierOptions}
            />
          </div>
        </section>

        <section className="obs-panel p-4 sm:p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="font-bold text-sm text-base-content">{pick('ความตรงของเปอร์เซ็นต์ทำนาย', 'Probability Calibration', '预测概率准确度曲线')}</h3>
            <span className="text-xs text-secondary-ink">{pick('เส้นทึบใกล้เส้นประ = แม่นยำ', 'Closer to dashed line = accurate', '越贴近虚线越准确')}</span>
          </div>
          <div className="relative w-full h-56">
            {binLabels.length > 0 ? (
              <Line
                aria-label={pick('กราฟความตรงของเปอร์เซ็นต์ทำนาย', 'Probability calibration chart', '预测概率校准图')}
                data={calibrationChart}
                options={calibrationOptions}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-secondary-ink">
                {pick('ไม่มีข้อมูลเทียบเปอร์เซ็นต์ในชุดทดสอบนี้', 'No calibration data in this test set', '此测试集无校准数据')}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Detailed Calculation Formulas Section (Open by default per request) */}
      <details className="group obs-panel overflow-hidden" open>
        <summary className="cursor-pointer select-none px-5 py-3.5 flex items-center justify-between gap-2 list-none font-bold text-sm text-base-content">
          <span className="inline-flex items-center gap-2">
            <Calculator className="w-4 h-4 text-primary" />
            {pick('สูตรการคำนวณแบบละเอียด (วัดผล + โมเดลพยากรณ์)', 'Detailed Calculation Formulas (Metrics & Model)', '详细计算公式（评估指标与预测模型）')}
          </span>
          <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
        </summary>

        <div className="px-5 pb-5 pt-3 border-t border-base-300 space-y-5 text-xs">
          {/* Group 1: Evaluation Metrics with LIVE plugged-in numbers */}
          <div className="space-y-2.5">
            <h4 className="font-bold text-sm text-base-content">
              {pick('1. สูตรวัดผลความแม่นยำ (แทนค่าจริงจากรอบปัจจุบัน)', '1. Accuracy & Evaluation Formulas (Live Values)', '1. 评估指标公式（代入当前轮次实测值）')}
            </h4>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
              {/* Card 1: Coverage & Recall */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('อัตราเฝ้าทัน (Recall / Event Coverage)', 'Event Coverage (Recall)', '召回率 / 监测捕获率')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Coverage} = \frac{E_{\mathrm{total}} - E_{\mathrm{missed}}}{E_{\mathrm{total}}}, \quad \mathrm{Recall} = \frac{TP}{TP + FN}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">E_total</code> = {pick('จำนวนเหตุ M4+ ที่เกิดขึ้นจริงทั้งหมดในชุดทดสอบ', 'Total real M4+ events in the test set', '测试集内真实发生的 M4+ 事件总数')}</li>
                    <li><code className="font-data text-base-content">E_missed</code> = {pick('จำนวนเหตุที่ระบบไม่ได้เปิดเฝ้าระวังไว้ทัน', 'Real events missed by the watch system', '系统未能及时监测到的事件数')}</li>
                    <li><code className="font-data text-base-content">TP</code> = {pick('เตือนแล้วเกิดจริง (True Positive)', 'Alerted and occurred (True Positive)', '预警且真实发生')} · <code className="font-data text-base-content">FN</code> = {pick('ไม่เตือนแต่เกิดจริง / พลาด (False Negative)', 'Not alerted but occurred (False Negative)', '未预警但真实发生（漏报）')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณจริง (รอบปัจจุบัน):', 'Live Calculation Example:', '当前轮次计算示例:')}</div>
                  <MathTex tex={String.raw`\mathrm{Coverage} = \frac{${r.events} - ${r.missed}}{${r.events}} = ${((1 - miss) * 100).toFixed(2)}\%`} />
                  <MathTex tex={String.raw`\mathrm{Recall} = \frac{${rfConfusion.tp}}{${rfConfusion.tp} + ${rfConfusion.fn}} = ${(rfRecall * 100).toFixed(2)}\%`} />
                </div>
              </div>

              {/* Card 2: Precision */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('ความแม่นยำเมื่อเตือน (Precision)', 'Precision', '精确率 (Precision)')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Precision} = \frac{TP}{TP + FP} \quad\text{(48h: }\frac{TP}{\mathrm{Watched}}\text{)}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">TP</code> = {pick('จำนวนครั้งที่เตือนแล้วเกิดอาฟเตอร์ช็อกจริง', 'Correct alerts that matched a real event', '真实发生命中的预警数')}</li>
                    <li><code className="font-data text-base-content">FP</code> = {pick('เตือนเก้อ / เตือนแล้วไม่มีเหตุเกิดจริง (False Positive)', 'False alarms with no follow-up event', '误报数（预警但未发生）')}</li>
                    <li><code className="font-data text-base-content">Watched</code> = {pick('จำนวนเหตุหลักทั้งหมดที่ระบบเปิดเฝ้าระวัง 48 ชม.', 'Total sequences placed under 48h watch', '开启 48h 监测的总次数')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณจริง (รอบปัจจุบัน):', 'Live Calculation Example:', '当前轮次计算示例:')}</div>
                  <MathTex tex={String.raw`\mathrm{Precision}_{48\mathrm{h}} = \frac{${rfConfusion.tp}}{${r.watched}} = ${(rfPrecision * 100).toFixed(2)}\%`} />
                  <p className="text-xs text-secondary-ink tabular-nums">
                    {pick(
                      `แปลว่าใน 100 ครั้งที่เปิดเฝ้าระวัง จะมีเหตุเกิดจริงราว ${Math.round(rfPrecision * 100)} ครั้ง (ระดับสูงอย่างเดียวเฉลี่ย ${pct(avgElevPrec)})`,
                      `Meaning roughly ${Math.round(rfPrecision * 100)} of 100 watched sequences had a real event (elevated avg: ${pct(avgElevPrec)}).`,
                      `即每 100 次监测中约有 ${Math.round(rfPrecision * 100)} 次真实发生（高风险均值 ${pct(avgElevPrec)}）。`
                    )}
                  </p>
                </div>
              </div>

              {/* Card 3: Accuracy & F1 */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('ความแม่นยำรวม (Accuracy) และ F1', 'Accuracy & F1 Score', '总体准确率与 F1 分数')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Accuracy} = \frac{TP + TN}{N}, \quad F_1 = \frac{2 \cdot P \cdot R}{P + R}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">TN</code> = {pick('ไม่เตือน และไม่มีเหตุเกิดจริง (True Negative)', 'Correctly stayed quiet (True Negative)', '正确静默数')}</li>
                    <li><code className="font-data text-base-content">N</code> = {pick('จำนวนลำดับทั้งหมด (TP + TN + FP + FN)', 'Total evaluated sequences (TP + TN + FP + FN)', '总样本数')}</li>
                    <li><code className="font-data text-base-content">P, R</code> = {pick('ค่า Precision (P) และ Recall (R) ใช้เฉลี่ยแบบฮาร์มอนิกเป็น F1', 'Precision (P) and Recall (R) combined into F1', '精确率 P 与召回率 R 的调和平均 F1')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณจริง (รอบปัจจุบัน):', 'Live Calculation Example:', '当前轮次计算示例:')}</div>
                  <MathTex tex={String.raw`\mathrm{Accuracy} = \frac{${rfConfusion.tp} + ${rfConfusion.tn}}{${rfConfusion.tp + rfConfusion.tn + rfConfusion.fp + rfConfusion.fn}} = ${(rfAccuracy * 100).toFixed(2)}\%`} />
                  <MathTex tex={String.raw`F_1 = \frac{2 \times ${rfPrecision.toFixed(3)} \times ${rfRecall.toFixed(3)}}{${rfPrecision.toFixed(3)} + ${rfRecall.toFixed(3)}} = ${(rfF1 * 100).toFixed(2)}\%`} />
                </div>
              </div>

              {/* Card 4: Brier & ECE */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('Brier Score และ ECE (ความตรงเปอร์เซ็นต์)', 'Brier Score & ECE (Calibration)', 'Brier 分数与 ECE 校准误差')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Brier} = \frac{1}{N}\sum_{i=1}^{N}(p_i - y_i)^2, \quad \mathrm{ECE} = \sum_{b=1}^{5}\frac{n_b}{N}\left|\bar{p}_b - \bar{y}_b\right|`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">pᵢ</code> = {pick('โอกาสที่ระบบทาย (0 ถึง 1) ของเหตุที่ i · ', 'Predicted probability (0–1) for event i · ', '第 i 次预测概率 · ')}<code className="font-data text-base-content">yᵢ</code> = {pick('ผลจริง (1 = เกิด, 0 = ไม่เกิด)', 'Actual outcome (1 or 0)', '真实结果 (1/0)')}</li>
                    <li><code className="font-data text-base-content">b</code> = {pick('ช่วงโอกาส 5 กลุ่ม (0–20%, 20–40%, ..., 80–100%)', '5 probability bins (0–20%, ..., 80–100%)', '5 个等宽概率区间')}</li>
                    <li><code className="font-data text-base-content">n_b, p̄_b, ȳ_b</code> = {pick('จำนวนตัวอย่าง, ค่าเฉลี่ยที่ทาย และสัดส่วนที่เกิดจริงในกลุ่ม b', 'Count, mean prediction, and actual rate in bin b', '区间 b 的样本数、平均预测与真实发生率')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณสมมติ (3 เหตุ):', 'Worked Example (3 events):', '示例计算 (3 个样本):')}</div>
                  <MathTex tex={String.raw`\mathrm{Brier} = \frac{(0.8-1)^2 + (0.2-0)^2 + (0.6-1)^2}{3} = 0.0800`} />
                  <p className="text-xs text-secondary-ink tabular-nums">
                    {pick(
                      `ยิ่งใกล้ 0 ยิ่งแม่น · ค่าเฉลี่ย ECE จริงของระบบตอนนี้ = ${pct(meanEce)} (เฉลี่ยจาก ${eceRounds.length} รอบ)`,
                      `Closer to 0 is better · Current mean ECE = ${pct(meanEce)} across ${eceRounds.length} rounds.`,
                      `越接近 0 越准确 · 当前系统平均 ECE = ${pct(meanEce)}（${eceRounds.length} 轮）。`
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Group 2: Underlying Seismology & ML Equations used in backend-api */}
          <div className="space-y-2.5 pt-2 border-t border-base-300/70">
            <h4 className="font-bold text-sm text-base-content">
              {pick('2. สมการคำนวณอาฟเตอร์ช็อกที่ใช้จริงในระบบ (Backend)', '2. Aftershock Model Equations (Backend)', '2. 后端实际使用的余震预测方程')}
            </h4>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
              {/* Card 5: Reasenberg-Jones + Omori-Utsu */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">Reasenberg–Jones (1989) + Omori–Utsu</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\lambda(t, M \ge m) = \frac{10^{\,a + b(M_{\mathrm{main}} - m)}}{(t + c)^p}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร (ค่าเริ่มต้นบนบกจาก seismic.ts):', 'Variables (crustal defaults in seismic.ts):', '变量说明（陆地默认参数）:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">λ(t)</code> = {pick('อัตราเกิดอาฟเตอร์ช็อก (ครั้ง/วัน) ณ เวลา t วันหลังเหตุหลัก', 'Expected rate (events/day) at t days after mainshock', '主震后第 t 天的发生率（次/天）')}</li>
                    <li><code className="font-data text-base-content">M_main, m</code> = {pick('ขนาดเหตุหลัก และขนาดขั้นต่ำที่สนใจ (เช่น m = 4.0)', 'Mainshock magnitude and target threshold (e.g. m = 4.0)', '主震震级与关注阈值')}</li>
                    <li><code className="font-data text-base-content">a = −1.67</code> = {pick('ค่าความคึกคักตั้งต้น (Productivity)', 'Baseline productivity parameter', '初始活跃度')} · <code className="font-data text-base-content">b = 0.91</code> = {pick('สัดส่วนลูกเล็กต่อลูกใหญ่ (Gutenberg–Richter)', 'Small-to-large event slope', '大小余震比例斜率')}</li>
                    <li><code className="font-data text-base-content">c = 0.05</code> = {pick('ค่าชดเชยช่วงต้นหลังเหตุ (วัน) กันหารศูนย์', 'Time-offset constant (days)', '初始时间偏移（天）')} · <code className="font-data text-base-content">p = 1.08</code> = {pick('ความเร็วที่ความถี่ค่อย ๆ ลดลง', 'Decay rate exponent', '衰减指数')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณ (แม่ลาว M6.3, หา M≥4.0 หลังผ่านไป 1 วัน):', 'Example (M6.3, M≥4.0 at t = 1 day):', '示例（M6.3，t = 1 天后 M≥4.0）:')}</div>
                  <MathTex tex={String.raw`K = 10^{-1.67 + 0.91(6.3 - 4.0)} = 10^{0.423} \approx 2.649`} />
                  <MathTex tex={String.raw`\lambda(1) = \frac{2.649}{(1 + 0.05)^{1.08}} \approx 2.51\text{ ${perDay}}`} />
                </div>
              </div>

              {/* Card 6: Expected Count & Poisson */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('จำนวนคาดหมาย & ความน่าจะเป็น Poisson', 'Expected Count & Poisson Probability', '期望次数与泊松概率')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`N(t_1, t_2) = \int_{t_1}^{t_2} \lambda(t)\,dt, \quad P(\ge 1) = 1 - e^{-N}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">t₁, t₂</code> = {pick('เวลาเริ่มต้นและสิ้นสุดของช่วงที่ดู (หน่วยเป็นวัน)', 'Start and end of the forecast window (days)', '预测时间窗起点与终点（天）')}</li>
                    <li><code className="font-data text-base-content">N(t₁, t₂)</code> = {pick('จำนวนลูกอาฟเตอร์ช็อกที่คาดว่าจะเกิดเฉลี่ยในช่วงเวลานั้น', 'Expected average count inside [t₁, t₂]', '时段内期望余震总数')}</li>
                    <li><code className="font-data text-base-content">e^(−N)</code> = {pick('โอกาสที่จะ "ไม่เกิดเลย" (0 ครั้ง) ตามกฎ Poisson', 'Poisson probability of zero events', '泊松分布下发生 0 次的概率')}</li>
                    <li><code className="font-data text-base-content">P(≥1)</code> = {pick('โอกาสที่จะเกิดอย่างน้อย 1 ครั้งในช่วงเวลานั้น', 'Probability of at least one event', '至少发生 1 次的概率')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณต่อจาก M6.3 (ช่วงวันที่ 1 → 2):', 'Example (M6.3, day 1 → day 2):', '示例（M6.3，第 1 → 2 天）:')}</div>
                  <MathTex tex={String.raw`N(1, 2) = 2.649 \cdot \frac{(2.05)^{-0.08} - (1.05)^{-0.08}}{-0.08} \approx 1.72\text{ ${times}}`} />
                  <MathTex tex={String.raw`P(\ge 1) = 1 - e^{-1.72} \approx 82.1\%`} />
                </div>
              </div>

              {/* Card 7: Bayesian + Spatial ETAS */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('ปรับค่า a แบบ Bayesian + Spatial ETAS', 'Bayesian a-Update & Spatial ETAS', '贝叶斯 a 值更新与空间 ETAS')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`w_i \propto \exp(\ell_i - \ell_{\max}), \quad \sigma(z) = \frac{1}{1 + e^{-z}}`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">wᵢ</code> = {pick('น้ำหนักความน่าเชื่อถือของค่า aᵢ บนกริด (−3.5 ถึง 0.0 ทีละ 0.05)', 'Posterior weight of grid value aᵢ (−3.5 to 0.0)', '网格点 aᵢ 的后验权重')}</li>
                    <li><code className="font-data text-base-content">ℓᵢ, ℓ_max</code> = {pick('ค่า log-posterior และค่าสูงสุด (ลบออกเพื่อกันเลขล้น)', 'Log-posterior and its max (for numerical stability)', '对数后验及其最大值（防止溢出）')}</li>
                    <li><code className="font-data text-base-content">z</code> = {pick('ผลรวมถ่วงน้ำหนักของฟีเจอร์ (ETAS, พลังงาน log₁₀(ΣE+1), b-positive)', 'Weighted sum of features (ETAS, energy, b-positive)', '特征线性加权和')}</li>
                    <li><code className="font-data text-base-content">σ(z)</code> = {pick('ฟังก์ชัน Logistic บีบค่า z ให้อยู่ในช่วง 0–1 (0%–100%)', 'Sigmoid mapping z to a probability (0–100%)', '将 z 压缩为 0%–100% 概率')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างแปลงคะแนนเป็นเปอร์เซ็นต์ (สมมติ z = 1.5, ℓᵢ − ℓ_max = −1.2):', 'Example (z = 1.5, ℓᵢ − ℓ_max = −1.2):', '示例（z = 1.5，ℓᵢ − ℓ_max = −1.2）:')}</div>
                  <MathTex tex={String.raw`w_i \propto e^{-1.2} \approx 0.301, \quad \sigma(1.5) = \frac{1}{1 + e^{-1.5}} \approx 81.8\%`} />
                </div>
              </div>

              {/* Card 8: Hypocentral Distance & Båth's Law */}
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-4 space-y-2.5">
                <div className="font-bold text-[13px] text-base-content">{pick('ระยะห่างและกฎ Båth’s Law', 'Distance & Båth’s Law', '震中距与 Båth 定律')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`R_{\mathrm{hyp}} = \sqrt{R_{\mathrm{epi}}^2 + d^2}, \quad M_{\max} \approx M_{\mathrm{main}} - 1.2`} />
                </div>
                <div className="space-y-1 text-xs text-secondary-ink leading-relaxed">
                  <div className="font-semibold text-base-content">{pick('ตัวแปรคืออะไร:', 'Variables:', '变量说明:')}</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li><code className="font-data text-base-content">R_epi</code> = {pick('ระยะราบตามผิวโลกจากจุดเกิดเหตุถึงตำแหน่งคุณ (กม.)', 'Surface epicentral distance to your location (km)', '地表震中距（公里）')}</li>
                    <li><code className="font-data text-base-content">d</code> = {pick('ความลึกศูนย์กลางแผ่นดินไหวใต้ดิน (กม.)', 'Focal depth beneath the surface (km)', '震源深度（公里）')}</li>
                    <li><code className="font-data text-base-content">R_hyp</code> = {pick('ระยะตรงจากจุดแตกหักใต้ดินถึงคุณ (ใช้หาเวลาคลื่น P/S)', 'True 3D slant distance used for P/S arrival times', '三维震源距（用于波传播时间）')}</li>
                    <li><code className="font-data text-base-content">M_max</code> = {pick('ขนาดอาฟเตอร์ช็อกใหญ่สุดโดยเฉลี่ย (ค่าสถิติ ไม่ใช่เพดานสูงสุด)', 'Average expected largest aftershock (not a hard cap)', '统计平均最大余震（非绝对上限）')}</li>
                  </ul>
                </div>
                <div className="rounded-xl bg-base-100/90 border border-base-300/60 px-3 py-2 space-y-1">
                  <div className="text-xs font-semibold text-primary">{pick('ตัวอย่างคำนวณ (แม่ลาว M6.3 ลึก 7.4 กม. ถึงกรุงเทพฯ ~700 กม.):', 'Example (M6.3, depth 7.4 km, R_epi = 700 km):', '示例（M6.3，深 7.4 km，地表距 700 km）:')}</div>
                  <MathTex tex={String.raw`R_{\mathrm{hyp}} = \sqrt{700^2 + 7.4^2} \approx 700.04\text{ ${km}}`} />
                  <MathTex tex={String.raw`M_{\max} \approx 6.3 - 1.2 = \mathrm{M}\,5.1`} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </details>

      {/* Collapsible Accordion 1: 9-Checkpoint Table */}
      <details className="group obs-panel overflow-hidden">
        <summary className="cursor-pointer select-none px-5 py-3.5 flex items-center justify-between gap-2 list-none font-bold text-sm text-base-content">
          <span className="inline-flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            {pick('ผลรายรอบ 9 ช่วงเวลา (1 นาที → 24 ชม.)', 'Results at 9 checkpoints (1 min → 24 h)', '9 个时间点结果（1 分钟 → 24 小时）')}
          </span>
          <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-5 pb-5 pt-3 border-t border-base-300 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={pick('เลือกโมเดล', 'Choose model', '选择模型')}
              className="select select-bordered h-11 w-auto text-sm"
              value={detail}
              onChange={(e) => setDetail(e.target.value as typeof detail)}
            >
              {Object.entries(names).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <div className="join border border-base-300 rounded-field">
              {(['watch', 'elevated'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={t === tier}
                  className={`join-item btn min-h-11 text-xs border-0 ${
                    t === tier ? 'btn-primary' : 'btn-ghost'
                  }`}
                  onClick={() => setTier(t)}
                >
                  {t === 'watch' ? pick('เฝ้าเงียบขึ้นไป', 'Watch and above', '关注及以上') : pick('ระดับสูงเท่านั้น', 'High only', '仅高级别')}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto thin-scroll" tabIndex={0} role="region" aria-label={pick('ตารางผลทดสอบ', 'Test results table', '测试结果表')}>
            <table className="table table-sm table-zebra font-data text-right">
              <thead>
                <tr className="font-sans">
                  <th className="text-left">{pick('รอบ', 'Checkpoint', '时间点')}</th>
                  <th>{pick('เกณฑ์', 'Cutoff', '阈值')}</th>
                  {heading('Precision')}
                  <th>Brier</th>
                  <th>ECE</th>
                </tr>
              </thead>
              <tbody>
                {comparison[detail].rounds.map((row, i) => {
                  const cutoff = tier === 'watch' ? report.low[i] : report.high[i];
                  return (
                    <tr key={row.minute}>
                      <td className="text-left whitespace-nowrap font-sans">
                        {timeLabel(row.minute / 60, lang)}
                      </td>
                      <td>{cutoff == null || !Number.isFinite(cutoff) || cutoff >= 1 ? pick('ปิด', 'Off', '关闭') : pct(cutoff)}</td>
                      <Cells counts={row[tier]} />
                      <td>{row.brier.toFixed(4)}</td>
                      <td>{row.ece != null ? pct(row.ece) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-secondary-ink">
            {pick(
              'TN ไม่มีเหตุและไม่เฝ้า · TP มีเหตุและเฝ้า · FP เฝ้าเกิน · FN พลาด · ช่วงเวลาซ้อนกัน ห้ามบวกข้ามแถว',
              'TN no event, no watch · TP event, watched · FP watched, no event · FN missed · Windows overlap, so do not add rows together',
              'TN 无事件且未监测 · TP 有事件且已监测 · FP 多余监测 · FN 漏报 · 时间窗重叠，请勿跨行相加'
            )}
          </p>
        </div>
      </details>

      {/* Collapsible Accordion 2: Legacy Models Comparison */}
      {legacyMetrics && (
        <details className="group obs-panel overflow-hidden">
          <summary className="cursor-pointer select-none px-5 py-3.5 flex items-center justify-between gap-2 list-none font-bold text-sm text-base-content">
            <span className="inline-flex items-center gap-2">
              <Target className="w-4 h-4 text-primary" />
              {pick('เปรียบเทียบโมเดลรุ่นเดิม (RJ89, Bayesian, Hybrid)', 'Earlier models compared (RJ89, Bayesian, Hybrid)', '早期模型对比（RJ89、Bayesian、Hybrid）')}
            </span>
            <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-5 pb-5 pt-3 border-t border-base-300 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-secondary-ink">{pick('รอบประเมินหลังเหตุหลัก:', 'Time after mainshock:', '主震后时间：')}</span>
              {[1, 6, 12, 24].map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={legacyHour === h}
                  className={`btn min-h-11 text-xs ${
                    legacyHour === h ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                  onClick={() => setLegacyHour(h)}
                >
                  {timeLabel(h, lang)}
                </button>
              ))}
            </div>
            <div className="overflow-x-auto thin-scroll" tabIndex={0} role="region" aria-label={pick('ตารางผลทดสอบ', 'Test results table', '测试结果表')}>
              <table className="table table-sm font-data">
                <thead>
                  <tr className="bg-base-200/60 font-sans">
                    <th>{pick('แบบจำลอง', 'Model', '模型')}</th>
                    <th className="text-right">Accuracy</th>
                    <th className="text-right">Brier ↓</th>
                    <th className="text-right">ROC-AUC ↑</th>
                    <th className="text-right">Precision</th>
                    <th className="text-right">Recall</th>
                    <th className="text-right">F1 ↑</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(legacyMetrics.byHour[legacyHour] ?? {}).map((name) => {
                    const m = legacyMetrics.byHour[legacyHour][name];
                    return (
                      <tr key={name} className={name === 'Hybrid' ? 'bg-primary/[0.06] font-semibold' : ''}>
                        <td className="font-sans">{name}</td>
                        <td className="text-right">{pct(m.accuracy)}</td>
                        <td className="text-right">{m.brier_score.toFixed(4)}</td>
                        <td className="text-right">{m.roc_auc.toFixed(4)}</td>
                        <td className="text-right">{pct(m.precision)}</td>
                        <td className="text-right">{pct(m.recall)}</td>
                        <td className="text-right">{pct(m.f1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
