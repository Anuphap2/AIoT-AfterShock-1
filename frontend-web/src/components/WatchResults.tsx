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
import { Bell, Calculator, ChevronDown, Layers, Target } from 'lucide-react';
import { useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { timeLabel } from '../lib/checkpoints';
import { useI18n } from '../lib/i18n';
import type { BacktestMetrics, Counts, PrimaryReport } from '../types';
import { MathTex } from './MathTex';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

function safeRatioPct(num: number, den: number): string {
  if (!Number.isFinite(den) || den <= 0) return 'ไม่มีตัวอย่าง';
  return pct(num / den);
}

function Cells({ counts, watched }: { counts: Counts; watched?: number }) {
  const { tn, tp, fp, fn } = counts;
  const denominator = watched ?? tp + fp;
  return (
    <>
      <td className="text-right tabular-nums">{tn.toLocaleString()}</td>
      <td className="text-right tabular-nums">{tp.toLocaleString()}</td>
      <td className="text-right tabular-nums">{fp.toLocaleString()}</td>
      <td className="text-right tabular-nums">{fn.toLocaleString()}</td>
      <td className="text-right tabular-nums">{safeRatioPct(fn, tp + fn)}</td>
      <td className="text-right tabular-nums font-semibold">{safeRatioPct(tp, denominator)}</td>
    </>
  );
}

interface WatchResultsProps {
  report: PrimaryReport;
  legacyMetrics?: BacktestMetrics | null;
}

export function WatchResults({ report, legacyMetrics }: WatchResultsProps) {
  const { pick } = useI18n();
  const [tier, setTier] = useState<'watch' | 'elevated'>('watch');
  const [delay, setDelay] = useState(0);
  const [mode, setMode] = useState<'walk' | 'fixed'>('walk');
  const [detail, setDetail] = useState<'rf' | 'xgb' | 'lgb'>('rf');
  const [legacyHour, setLegacyHour] = useState(6);

  const names = {
    rf: 'RF + Spatial ETAS',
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
    ? Object.keys(activeLegacyModels!)
    : (['RF', 'XGB', 'LGB'] as const);
  const secondSeriesLabel = hasLegacyModels ? 'F1 (สูงดีกว่า)' : 'Precision (สูงดีกว่า)';
  const brierChart = {
    labels: [...brierLabels],
    datasets: [
      {
        label: 'Brier (ต่ำดีกว่า)',
        data: hasLegacyModels
          ? Object.keys(activeLegacyModels!).map((m) => activeLegacyModels![m].brier_score)
          : (['rf', 'xgb', 'lgb'] as const).map(
              (k) =>
                comparison[k].rounds.reduce((s, row) => s + row.brier, 0) /
                Math.max(1, comparison[k].rounds.length)
            ),
        backgroundColor: '#0b5d63',
        borderRadius: 6,
      },
      {
        label: secondSeriesLabel,
        data: hasLegacyModels
          ? Object.keys(activeLegacyModels!).map((m) => activeLegacyModels![m].f1)
          : (['rf', 'xgb', 'lgb'] as const).map((k) => {
              const c = comparison[k].delays[delay].confusion;
              return (c.tp + c.fp) > 0 ? c.tp / (c.tp + c.fp) : 0;
            }),
        backgroundColor: '#f59e0b',
        borderRadius: 6,
      },
    ],
  };

  const selectedBins =
    hasLegacyModels && legacyMetrics?.selectedModel
      ? activeLegacyModels?.[legacyMetrics.selectedModel]?.calibration_bins ?? []
      : [];
  const rfConfusion = r.confusion;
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
  const calibrationChart = {
    labels: binLabels,
    datasets: [
      {
        label: 'ความถี่ที่เกิดจริง (Observed)',
        data: selectedBins.map((b) => b.obs_rate),
        borderColor: '#0b5d63',
        backgroundColor: '#0b5d63',
        tension: 0.25,
        pointRadius: 3.5,
      },
      {
        label: 'เส้นอ้างอิงอุดมคติ',
        data: selectedBins.map((b) => b.mean_pred),
        borderColor: '#64748b',
        borderDash: [5, 5],
        tension: 0,
        pointRadius: 0,
      },
    ],
  };

  const heading = (last: string) => (
    <>
      <th className="text-right" title="TN: ไม่เตือนและไม่เกิด">{pick('เงียบถูก', 'Quiet OK', '正确静默')}</th>
      <th className="text-right" title="TP: เตือนแล้วเกิดจริง">{pick('เตือนถูก', 'Caught', '命中')}</th>
      <th className="text-right" title="FP: เตือนแต่ไม่เกิด">{pick('เตือนเก้อ', 'False', '误报')}</th>
      <th className="text-right" title="FN: ไม่เตือนแต่เกิด">{pick('พลาด', 'Missed', '漏报')}</th>
      <th className="text-right">{pick('อัตราพลาด', 'Miss %', '漏报率')}</th>
      <th className="text-right">{last}</th>
    </>
  );

  return (
    <div className="space-y-4">
      {/* Header Bar with Test Controls right beside Title */}
      <section className="obs-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-base-content">{pick('ความแม่นยำระบบ', 'Model Accuracy & Backtest', '模型准确度与历史回测')}</h2>
            <p className="text-xs text-secondary-ink">
              {pick(
                `ทดสอบย้อนหลัง ${report.n.toLocaleString()} ลำดับเหตุการณ์ในอาเซียน (ฝึกจากข้อมูลย้อนหลัง ${report.trainingYears ?? 10} ปี)`,
                `Backtested across ${report.n.toLocaleString()} ASEAN sequences (${report.trainingYears ?? 10}-year training history)`,
                `基于东盟 ${report.n.toLocaleString()} 组地震序列历史回测（${report.trainingYears ?? 10} 年历史训练数据）`
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="bt-mode-select">วิธีทดสอบ</label>
          <select
            id="bt-mode-select"
            className="select select-sm select-bordered min-h-[38px]"
            value={mode}
            onChange={(e) => setMode(e.target.value === 'fixed' ? 'fixed' : 'walk')}
          >
            <option value="walk">{pick('ฝึกใหม่ทุก 3 เดือน', 'Walk-Forward (3m)', '每3个月滚动重训')}</option>
            <option value="fixed">{pick('ฝึกครั้งเดียว', 'Fixed Split', '单次训练')}</option>
          </select>

          <label className="sr-only" htmlFor="bt-delay-select">หน่วงเวลา</label>
          <select
            id="bt-delay-select"
            className="select select-sm select-bordered min-h-[38px]"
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
      </section>

      {/* 1-line Plain-Thai Takeaway for Non-Technical Visitors */}
      <div className="obs-panel px-4 py-3 text-xs sm:text-[13px] text-base-content bg-primary/[0.04] border border-primary/20 leading-relaxed">
        {pick(
          <>
            <strong>สรุปสั้น ๆ:</strong> ระบบนี้ตั้งใจเตือนเผื่อความปลอดภัยไว้ก่อน เมื่อเกิดอาฟเตอร์ช็อกจริงระบบจะ<strong>จับได้เกือบทั้งหมด ({pct(1 - miss)})</strong> แม้บางครั้งอาจมีเตือนเก้อบ้างเพื่อให้คนไม่พลาดเหตุสำคัญ
          </>,
          <>
            <strong>In short:</strong> The system prioritizes safety, catching <strong>{pct(1 - miss)}</strong> of real aftershock sequences, with some extra watch alerts so major follow-ups are less likely to be missed.
          </>,
          <>
            <strong>一句话总结：</strong>系统优先保障安全，可捕获约 <strong>{pct(1 - miss)}</strong> 的真实余震序列，宁可多提醒一次也尽量避免漏报。
          </>
        )}
      </div>

      {/* 3 Crisp KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4" aria-live="polite">
        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('จากเหตุที่เกิดจริง ระบบเฝ้าทันกี่ครั้ง', 'Of real aftershocks, how many caught?', '实际余震中及时监测比例')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(1 - miss)}
            </div>
            <div className="text-[11px] text-secondary-ink">
              {pick(
                `เฝ้าทัน ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()} เหตุ`,
                `Caught ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()}`,
                `命中 ${(r.events - r.missed).toLocaleString()} / ${r.events.toLocaleString()} 次`
              )}
            </div>
          </div>
        </div>

        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('จากการเตือนระดับสูง เกิดจริงกี่ครั้ง', 'Of high alerts, how many occurred?', '高风险预警实际发生率')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(avgElevPrec)}
            </div>
            <div className="text-[11px] text-secondary-ink">
              {pick(`ความแม่นยำรวม ${pct(avgElevAcc)}`, `Overall Accuracy ${pct(avgElevAcc)}`, `平均总准确率 ${pct(avgElevAcc)}`)}
            </div>
          </div>
        </div>

        <div className="obs-panel p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-secondary-ink">{pick('ความคลาดเคลื่อนของเปอร์เซ็นต์', 'Probability Error (ECE)', '概率误差 (ECE)')}</div>
            <div className="font-data text-3xl font-bold text-base-content tabular-nums leading-tight">
              {pct(meanEce)}
            </div>
            <div className="text-[11px] text-secondary-ink">
              {pick('ยิ่งใกล้ 0% ยิ่งทำนายเปอร์เซ็นต์แม่น', 'Closer to 0% = more accurate probabilities', '越接近 0% 说明概率越准确')}
            </div>
          </div>
        </div>
      </section>

      {/* Main 48h Comparison Table */}
      <section className="obs-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-base-300 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-base text-base-content">
              {pick(`ผลทดสอบย้อนหลัง 48 ชม. (หน่วงเวลา ${delay} นาที)`, `48h Backtest Comparison (${delay}m delay)`, `48小时历史回测对比 (延迟 ${delay} 分钟)`)}
            </h3>
            <p className="text-[11px] text-secondary-ink mt-0.5">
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
        <div className="overflow-x-auto thin-scroll">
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
                <td className="font-sans whitespace-nowrap">RF High (ระดับสูงเท่านั้น · 0 นาที)</td>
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
            <span className="text-[11px] text-secondary-ink">
              {hasLegacyModels
                ? pick('แท่งซ้ายต่ำดี (Brier) · แท่งขวาสูงดี (F1)', 'Lower Brier · Higher F1', 'Brier 越低越好 · F1 越高越好')
                : pick('แท่งซ้ายต่ำดี (Brier) · แท่งขวาสูงดี (Precision)', 'Lower Brier · Higher Precision', 'Brier 越低越好 · Precision 越高越好')}
            </span>
          </div>
          <div className="h-56">
            <Bar
              data={brierChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom' } },
              }}
            />
          </div>
        </section>

        <section className="obs-panel p-4 sm:p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="font-bold text-sm text-base-content">{pick('ความตรงของเปอร์เซ็นต์ทำนาย', 'Probability Calibration', '预测概率准确度曲线')}</h3>
            <span className="text-[11px] text-secondary-ink">{pick('เส้นทึบใกล้เส้นประ = แม่นยำ', 'Closer to dashed line = accurate', '越贴近虚线越准确')}</span>
          </div>
          <div className="h-56">
            {binLabels.length > 0 ? (
              <Line
                data={calibrationChart}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom' } },
                  scales: {
                    y: { min: 0, max: 1, title: { display: true, text: 'ความถี่ที่เกิดจริง' } },
                    x: { title: { display: true, text: 'ช่วงความน่าจะเป็นที่ทำนาย' } },
                  },
                }}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-secondary-ink">
                ไม่มีข้อมูล Calibration bins ในชุดทดสอบนี้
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('อัตราเฝ้าทัน (Recall / Event Coverage)', 'Event Coverage (Recall)', '召回率 / 监测捕获率')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Coverage} = \frac{E_{\mathrm{total}} - E_{\mathrm{missed}}}{E_{\mathrm{total}}}, \quad \mathrm{Recall} = \frac{TP}{TP + FN}`} />
                </div>
                <p className="text-[11px] text-secondary-ink tabular-nums">
                  {pick(
                    `แทนค่า: (${r.events.toLocaleString()} − ${r.missed.toLocaleString()}) / ${r.events.toLocaleString()} = ${pct(1 - miss)} (อัตราพลาด ${pct(miss)})`,
                    `Values: (${r.events.toLocaleString()} − ${r.missed.toLocaleString()}) / ${r.events.toLocaleString()} = ${pct(1 - miss)} (Miss ${pct(miss)})`,
                    `代入: (${r.events.toLocaleString()} − ${r.missed.toLocaleString()}) / ${r.events.toLocaleString()} = ${pct(1 - miss)} (漏报 ${pct(miss)})`
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('ความแม่นยำเมื่อเตือน (Precision)', 'Precision', '精确率 (Precision)')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Precision} = \frac{TP}{TP + FP} \quad\text{(48h: }\frac{TP}{\mathrm{Watched}}\text{)}`} />
                </div>
                <p className="text-[11px] text-secondary-ink tabular-nums">
                  {pick(
                    `แทนค่า (RF): ${rfConfusion.tp.toLocaleString()} / ${r.watched.toLocaleString()} = ${pct(rfPrecision)} · เฉลี่ยระดับสูง = ${pct(avgElevPrec)}`,
                    `Values (RF): ${rfConfusion.tp.toLocaleString()} / ${r.watched.toLocaleString()} = ${pct(rfPrecision)} · Elevated avg = ${pct(avgElevPrec)}`,
                    `代入 (RF): ${rfConfusion.tp.toLocaleString()} / ${r.watched.toLocaleString()} = ${pct(rfPrecision)} · 高风险均值 = ${pct(avgElevPrec)}`
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('ความแม่นยำรวม (Accuracy) และ F1', 'Accuracy & F1 Score', '总体准确率与 F1 分数')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Accuracy} = \frac{TP + TN}{N}, \quad F_1 = \frac{2 \cdot P \cdot R}{P + R}`} />
                </div>
                <p className="text-[11px] text-secondary-ink tabular-nums">
                  {pick(
                    `แทนค่า (RF): Accuracy = ${pct(rfAccuracy)} · F1 = ${pct(rfF1)} · เฉลี่ยระดับสูง = ${pct(avgElevAcc)}`,
                    `Values (RF): Accuracy = ${pct(rfAccuracy)} · F1 = ${pct(rfF1)} · Elevated avg = ${pct(avgElevAcc)}`,
                    `代入 (RF): Accuracy = ${pct(rfAccuracy)} · F1 = ${pct(rfF1)} · 高风险均值 = ${pct(avgElevAcc)}`
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('Brier Score และ ECE (ความตรงเปอร์เซ็นต์)', 'Brier Score & ECE (Calibration)', 'Brier 分数与 ECE 校准误差')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\mathrm{Brier} = \frac{1}{N}\sum_{i=1}^{N}(p_i - y_i)^2, \quad \mathrm{ECE} = \sum_{b=1}^{5}\frac{n_b}{N}\left|\bar{p}_b - \bar{y}_b\right|`} />
                </div>
                <p className="text-[11px] text-secondary-ink tabular-nums">
                  {pick(
                    `แบ่ง 5 ช่วงโอกาส (0–20%, ..., 80–100%) · ยิ่งใกล้ 0 ยิ่งแม่น · ค่าเฉลี่ย ECE ปัจจุบัน = ${pct(meanEce)} (จาก ${eceRounds.length} รอบ)`,
                    `5 equal bins (0–20%, ..., 80–100%). Closer to 0 is better. Mean ECE = ${pct(meanEce)} (${eceRounds.length} rounds).`,
                    `划分 5 个概率区间，越接近 0 越准确 · 当前平均 ECE = ${pct(meanEce)}（${eceRounds.length} 轮）`
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Group 2: Underlying Seismology & ML Equations used in backend-api */}
          <div className="space-y-2.5 pt-2 border-t border-base-300/70">
            <h4 className="font-bold text-sm text-base-content">
              {pick('2. สมการคำนวณอาฟเตอร์ช็อกที่ใช้จริงในระบบ (Backend)', '2. Aftershock Model Equations (Backend)', '2. 后端实际使用的余震预测方程')}
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">Reasenberg–Jones (1989) + Omori–Utsu</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`\lambda(t, M \ge m) = \frac{10^{\,a + b(M_{\mathrm{main}} - m)}}{(t + c)^p}`} />
                </div>
                <p className="text-[11px] text-secondary-ink leading-relaxed">
                  {pick(
                    'หาอัตราการเกิดอาฟเตอร์ช็อก (ครั้ง/วัน) เมื่อผ่านไป t วันหลังเหตุหลัก โดยความถี่จะลดลงตามเวลา (c, p)',
                    'Expected aftershock rate (events/day) at t days after mainshock, decaying with parameters (c, p).',
                    '计算主震后第 t 天的余震发生率（次/天），随时间按 (c, p) 衰减。'
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('จำนวนคาดหมาย & ความน่าจะเป็น Poisson', 'Expected Count & Poisson Probability', '期望次数与泊松概率')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`N(t_1, t_2) = \int_{t_1}^{t_2} \lambda(t)\,dt, \quad P(\ge 1) = 1 - e^{-N}`} />
                </div>
                <p className="text-[11px] text-secondary-ink leading-relaxed">
                  {pick(
                    'แปลงจำนวนลูกที่คาดว่าจะเกิดในหน้าต่างเวลา [t₁, t₂] เป็นโอกาสที่จะเกิดอย่างน้อย 1 ครั้ง',
                    'Integrates rate over [t₁, t₂] into the expected count N and converts it to probability of ≥1 event.',
                    '对时间窗 [t₁, t₂] 积分得到期望次数 N，再转化为至少发生 1 次的概率。'
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('ปรับค่า a แบบ Bayesian + Spatial ETAS', 'Bayesian a-Update & Spatial ETAS', '贝叶斯 a 值更新与空间 ETAS')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`w_i \propto \exp(\ell_i - \ell_{\max}), \quad \sigma(z) = \frac{1}{1 + e^{-z}}`} />
                </div>
                <p className="text-[11px] text-secondary-ink leading-relaxed">
                  {pick(
                    'อัปเดตค่าความคึกคัก (a) เมื่อมีลูกจริงเกิดเพิ่ม แล้วรวมพลังงาน log₁₀(ΣE + 1), b-positive และฟีเจอร์ ETAS เข้าสมการ Logistic (σ) เพื่อออกเปอร์เซ็นต์เฝ้าระวัง 48 ชม.',
                    'Updates productivity (a) with observed aftershocks, then combines log₁₀(ΣE + 1), b-positive, and Spatial ETAS terms via logistic sigmoid σ(z) for the 48h watch score.',
                    '结合实测余震更新活跃度参数 a，再融合能量、b-positive 与空间 ETAS 特征经 σ(z) 输出 48h 预警概率。'
                  )}
                </p>
              </div>

              <div className="rounded-2xl bg-base-200/60 border border-base-300/70 p-3.5 space-y-1.5">
                <div className="font-bold text-base-content">{pick('ระยะห่างและกฎ Båth’s Law', 'Distance & Båth’s Law', '震中距与 Båth 定律')}</div>
                <div className="bg-base-100 rounded-xl px-3 py-1.5 border border-base-300/60">
                  <MathTex tex={String.raw`R_{\mathrm{hyp}} = \sqrt{R_{\mathrm{epi}}^2 + d^2}, \quad M_{\max} \approx M_{\mathrm{main}} - 1.2`} />
                </div>
                <p className="text-[11px] text-secondary-ink leading-relaxed">
                  {pick(
                    'ระยะตรง (R_hyp) ใช้คำนวณเวลาเดินทางคลื่น P/S และความรุนแรงสั่น ส่วน Båth ใช้ประเมินขนาดลูกใหญ่สุดเฉลี่ย (ไม่ใช่เพดานสูงสุด)',
                    'Hypocentral distance R_hyp drives P/S wave travel time and shaking intensity. Båth’s law estimates the average largest aftershock (not a hard upper cap).',
                    '震源距 R_hyp 用于计算 P/S 波时间与震感强度；Båth 定律给出最大余震的统计均值（非绝对上限）。'
                  )}
                </p>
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
            ผลรายรอบ 9 ช่วงเวลา (1 นาที → 24 ชม.)
          </span>
          <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-5 pb-5 pt-3 border-t border-base-300 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="เลือกโมเดล"
              className="select select-sm select-bordered min-h-[36px]"
              value={detail}
              onChange={(e) => setDetail(e.target.value as typeof detail)}
            >
              {Object.entries(names).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <div className="join border border-base-300 rounded-lg">
              {(['watch', 'elevated'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={t === tier}
                  className={`join-item btn btn-sm border-0 ${
                    t === tier ? 'btn-primary' : 'btn-ghost'
                  }`}
                  onClick={() => setTier(t)}
                >
                  {t === 'watch' ? 'เฝ้าเงียบขึ้นไป' : 'ระดับสูงเท่านั้น'}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto thin-scroll">
            <table className="table table-xs sm:table-sm table-zebra font-data text-right">
              <thead>
                <tr className="font-sans">
                  <th className="text-left">รอบ</th>
                  <th>เกณฑ์</th>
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
                        {timeLabel(row.minute / 60)}
                      </td>
                      <td>{cutoff == null || !Number.isFinite(cutoff) || cutoff >= 1 ? 'ปิด' : pct(cutoff)}</td>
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
            TN ไม่มีเหตุและไม่เฝ้า · TP มีเหตุและเฝ้า · FP เฝ้าเกิน · FN พลาด · ช่วงเวลาซ้อนกัน ห้ามบวกข้ามแถว
          </p>
        </div>
      </details>

      {/* Collapsible Accordion 2: Legacy Models Comparison */}
      {legacyMetrics && (
        <details className="group obs-panel overflow-hidden">
          <summary className="cursor-pointer select-none px-5 py-3.5 flex items-center justify-between gap-2 list-none font-bold text-sm text-base-content">
            <span className="inline-flex items-center gap-2">
              <Target className="w-4 h-4 text-primary" />
              เปรียบเทียบโมเดลรุ่นเดิม (RJ89, Bayesian, Hybrid)
            </span>
            <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-5 pb-5 pt-3 border-t border-base-300 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-secondary-ink">รอบประเมินหลังเหตุหลัก:</span>
              {[1, 6, 12, 24].map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={legacyHour === h}
                  className={`btn btn-xs min-h-[32px] ${
                    legacyHour === h ? 'btn-primary' : 'btn-outline border-base-300'
                  }`}
                  onClick={() => setLegacyHour(h)}
                >
                  {h} ชม.
                </button>
              ))}
            </div>
            <div className="overflow-x-auto thin-scroll">
              <table className="table table-xs font-data">
                <thead>
                  <tr className="bg-base-200/60 font-sans">
                    <th>แบบจำลอง</th>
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
