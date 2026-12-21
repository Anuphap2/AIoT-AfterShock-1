import {
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import type { BacktestMetrics } from '../types';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

export function ModelEvaluationPage({ backtest }: { backtest: BacktestMetrics | null }) {
  if (!backtest) {
    return (
      <div className="ed-card p-12 text-center text-sm text-[#6b5e58]">
        กำลังโหลดผลการประเมินโมเดล...
      </div>
    );
  }

  const m = backtest.models.Hybrid ?? backtest.models[backtest.selectedModel];
  const bins = m.calibration_bins ?? [];
  const ece =
    bins.length > 0
      ? bins.reduce((sum, b) => sum + b.count * Math.abs(b.mean_pred - b.obs_rate), 0) /
        Math.max(1, bins.reduce((sum, b) => sum + b.count, 0))
      : 0;

  const calibData = {
    labels: bins.map((b) => b.bin),
    datasets: [
      {
        label: 'Model (Observed Rate)',
        data: bins.map((b) => Number(b.obs_rate.toFixed(3))),
        borderColor: '#8f1d22',
        backgroundColor: '#8f1d22',
        tension: 0.25,
      },
      {
        label: 'Mean Predicted',
        data: bins.map((b) => Number(b.mean_pred.toFixed(3))),
        borderColor: '#6b5e58',
        borderDash: [5, 5],
        pointRadius: 2,
      },
    ],
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip matching Mockup Page 7 */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {[
          ['Precision', `${(m.precision * 100).toFixed(2)}%`],
          ['Recall', `${(m.recall * 100).toFixed(2)}%`],
          ['F1-Score', `${(m.f1 * 100).toFixed(2)}%`],
          ['ROC-AUC', m.roc_auc.toFixed(4)],
          ['Brier Score', m.brier_score.toFixed(4)],
          ['ECE (คำนวณจริง)', `${(ece * 100).toFixed(2)}%`],
        ].map(([label, val]) => (
          <div key={label} className="ed-card p-4">
            <div className="text-[11px] uppercase tracking-wider text-[#6b5e58]">{label}</div>
            <div className="font-data text-2xl font-bold text-[#2b2828] mt-1 tabular-nums">{val}</div>
          </div>
        ))}
      </div>

      {/* Charts: Confusion Matrix & Calibration Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="ed-card p-5 space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2b2828]">
              Confusion Matrix (Test Set · n = {m.confusion.tp + m.confusion.fp + m.confusion.fn + m.confusion.tn})
            </h2>
            <p className="text-xs text-[#6b5e58]">
              แสดงผลจริงจาก <code className="font-data">/api/metrics/backtest</code> (ไม่สร้างกราฟ ROC จำลอง)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl bg-[#e8f5e9] border border-[#c8e6c9] p-5">
              <div className="text-xs font-semibold text-[#166534]">True Positive (TP)</div>
              <div className="font-data text-3xl font-bold text-[#166534] mt-1">{m.confusion.tp}</div>
              <div className="text-[11px] text-[#166534]/80 mt-0.5">เตือนถูก เกิดจริง</div>
            </div>
            <div className="rounded-xl bg-[#fdeae9] border border-[#f2cfd0] p-5">
              <div className="text-xs font-semibold text-[#8f1d22]">False Positive (FP)</div>
              <div className="font-data text-3xl font-bold text-[#8f1d22] mt-1">{m.confusion.fp}</div>
              <div className="text-[11px] text-[#8f1d22]/80 mt-0.5">เตือนฟรี</div>
            </div>
            <div className="rounded-xl bg-[#fef3c7] border border-[#fde68a] p-5">
              <div className="text-xs font-semibold text-[#92400e]">False Negative (FN)</div>
              <div className="font-data text-3xl font-bold text-[#92400e] mt-1">{m.confusion.fn}</div>
              <div className="text-[11px] text-[#92400e]/80 mt-0.5">เงียบหลุด</div>
            </div>
            <div className="rounded-xl bg-[#f8f5ef] border border-[#e6ddd6] p-5">
              <div className="text-xs font-semibold text-[#2b2828]">True Negative (TN)</div>
              <div className="font-data text-3xl font-bold text-[#2b2828] mt-1">{m.confusion.tn}</div>
              <div className="text-[11px] text-[#6b5e58] mt-0.5">ไม่เตือนถูกต้อง</div>
            </div>
          </div>
        </section>

        <section className="ed-card p-5 space-y-3">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2b2828]">
              Calibration (Reliability Curve)
            </h2>
            <p className="text-xs text-[#6b5e58]">
              เปรียบเทียบค่าความน่าจะเป็นที่ทำนาย กับอัตราการเกิดจริงในแต่ละช่วง
            </p>
          </div>
          <div className="h-64">
            <Line
              data={calibData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom' } },
                scales: {
                  y: { min: 0, max: 1, grid: { color: '#efe9e2' } },
                  x: { grid: { display: false } },
                },
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
