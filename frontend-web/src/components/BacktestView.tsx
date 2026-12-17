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
import { BarChart3, CheckCircle2 } from 'lucide-react';
import { Bar, Line } from 'react-chartjs-2';
import type { BacktestMetrics } from '../types';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

interface BacktestViewProps {
  metrics: BacktestMetrics | null;
}

export function BacktestView({ metrics }: BacktestViewProps) {
  if (!metrics) {
    return (
      <div className="bg-base-100 border border-base-300 rounded-box p-6 text-sm text-base-content/70">
        กำลังโหลดผลการทดสอบย้อนหลังจาก Python ML Pipeline...
      </div>
    );
  }

  const modelNames = Object.keys(metrics.models);
  const brierChart = {
    labels: modelNames,
    datasets: [
      {
        label: 'Brier Score (ค่ายิ่งต่ำยิ่งแม่น)',
        data: modelNames.map((m) => metrics.models[m].brier_score),
        backgroundColor: '#0f5c63',
      },
      {
        label: 'F1 Score (ค่ายิ่งสูงยิ่งดี)',
        data: modelNames.map((m) => metrics.models[m].f1),
        backgroundColor: '#b45309',
      },
    ],
  };

  // Build calibration curve datasets using common bin labels
  const selectedBins = metrics.models[metrics.selectedModel]?.calibration_bins ?? [];
  const rjBins = metrics.models.RJ89_Baseline?.calibration_bins ?? [];
  const bayesBins = metrics.models.Bayesian_RJ89?.calibration_bins ?? [];
  const binLabels = selectedBins.map((b) => b.bin);

  const calibrationChart = {
    labels: binLabels,
    datasets: [
      {
        label: `${metrics.selectedModel} (Observed Rate)`,
        data: selectedBins.map((b) => b.obs_rate),
        borderColor: '#0f5c63',
        backgroundColor: '#0f5c63',
        tension: 0.2,
      },
      {
        label: 'Bayesian RJ89 (Observed Rate)',
        data: binLabels.map((lbl) => bayesBins.find((b) => b.bin === lbl)?.obs_rate ?? null),
        borderColor: '#b45309',
        backgroundColor: '#b45309',
        tension: 0.2,
      },
      {
        label: 'RJ89 Baseline (Observed Rate)',
        data: binLabels.map((lbl) => rjBins.find((b) => b.bin === lbl)?.obs_rate ?? null),
        borderColor: '#64748b',
        borderDash: [4, 4],
        tension: 0.2,
      },
    ],
  };

  return (
    <div className="space-y-4">
      <section className="bg-base-100 border border-base-300 rounded-box p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-base-300 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-primary" />
              <h2 className="font-semibold text-base">
                ผลการประเมินย้อนหลังแบบ Time-Based Split (Offline Python Back-test)
              </h2>
            </div>
            <p className="text-xs text-base-content/75 mt-1">
              {metrics.splitMethod} • เป้าหมาย: {metrics.targetDefinition}
            </p>
          </div>
          <span className="badge badge-primary gap-1 font-data">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Exported via m2cgen: {metrics.selectedModel}
          </span>
        </div>

        {/* Dataset Split Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">เหตุการณ์อาเซียนทั้งหมด</div>
            <div className="font-data text-lg font-bold mt-0.5">
              {metrics.dataset.totalCatalogEvents.toLocaleString()}
            </div>
          </div>
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ชุด Mainshock อิสระ</div>
            <div className="font-data text-lg font-bold mt-0.5">
              {metrics.dataset.totalSequences.toLocaleString()}
            </div>
          </div>
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ช่วงฝึกสอน (Train 70%)</div>
            <div className="font-data font-semibold mt-1">
              {metrics.dataset.trainDateRange[0]} → {metrics.dataset.trainDateRange[1]}
            </div>
            <div className="font-data text-[11px] text-base-content/65">
              {metrics.dataset.trainCount} ชุด
            </div>
          </div>
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ช่วงทดสอบอนาคต (Test 15%)</div>
            <div className="font-data font-semibold mt-1">
              {metrics.dataset.testDateRange[0]} → {metrics.dataset.testDateRange[1]}
            </div>
            <div className="font-data text-[11px] text-base-content/65">
              {metrics.dataset.testCount} ชุด (ไม่ปนข้อมูลอนาคต)
            </div>
          </div>
        </div>

        {/* Metrics Comparison Table */}
        <div className="overflow-x-auto">
          <table className="table table-xs border border-base-300">
            <thead>
              <tr className="bg-base-200/70">
                <th>แบบจำลอง</th>
                <th className="text-right">Brier Score ↓</th>
                <th className="text-right">Log-Loss ↓</th>
                <th className="text-right">ROC-AUC ↑</th>
                <th className="text-right">Precision</th>
                <th className="text-right">Recall</th>
                <th className="text-right">F1 ↑</th>
                <th className="text-right">FAR ↓</th>
                <th className="text-right">MAE (ครั้ง)</th>
              </tr>
            </thead>
            <tbody className="font-data">
              {modelNames.map((name) => {
                const m = metrics.models[name];
                const isSelected = name === metrics.selectedModel;
                return (
                  <tr key={name} className={isSelected ? 'bg-primary/10 font-semibold' : ''}>
                    <td className="font-sans">
                      {name} {isSelected && <span className="badge badge-xs badge-primary ml-1">Active</span>}
                    </td>
                    <td className="text-right">{m.brier_score.toFixed(4)}</td>
                    <td className="text-right">{m.log_loss.toFixed(4)}</td>
                    <td className="text-right">{m.roc_auc.toFixed(4)}</td>
                    <td className="text-right">{m.precision.toFixed(3)}</td>
                    <td className="text-right">{m.recall.toFixed(3)}</td>
                    <td className="text-right">{m.f1.toFixed(3)}</td>
                    <td className="text-right">{m.false_alarm_rate.toFixed(3)}</td>
                    <td className="text-right">{m.mae_count.toFixed(3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-base-100 border border-base-300 rounded-box p-4">
          <h3 className="text-sm font-semibold mb-3">เปรียบเทียบ Brier Score และ F1 บน Held-Out Test Set</h3>
          <div className="h-60">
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

        <section className="bg-base-100 border border-base-300 rounded-box p-4">
          <h3 className="text-sm font-semibold mb-3">ความสอดคล้องของความน่าจะเป็น (Calibration Bins)</h3>
          <div className="h-60">
            <Line
              data={calibrationChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom' } },
                scales: {
                  y: { min: 0, max: 1, title: { display: true, text: 'Observed Frequency' } },
                  x: { title: { display: true, text: 'Predicted Probability Bin' } },
                },
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
