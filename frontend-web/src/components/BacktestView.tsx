import { WatchResults } from './WatchResults';
import { useState } from 'react';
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
import { BarChart3, CheckCircle2, ChevronDown } from 'lucide-react';
import { Bar, Line } from 'react-chartjs-2';
import type { BacktestMetrics } from '../types';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

interface BacktestViewProps {
  metrics: BacktestMetrics | null;
}

export function BacktestView({ metrics }: BacktestViewProps) {
  const [hour, setHour] = useState(6);
  if (!metrics) {
    return (
      <div className="bg-base-100 border border-base-300 rounded-box p-6 text-sm text-base-content/70">
        กำลังโหลดผลการทดสอบย้อนหลังจาก Python ML Pipeline...
      </div>
    );
  }

  const models = metrics.byHour[hour];
  const modelNames = Object.keys(models);
  const hybrid = models.Hybrid;
  const { tp, fp, fn, tn } = hybrid.confusion;
  const percent = (v: number) => v.toLocaleString('th-TH', {
    style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  const brierChart = {
    labels: modelNames,
    datasets: [
      {
        label: 'Brier Score (ค่ายิ่งต่ำยิ่งแม่น)',
        data: modelNames.map((m) => models[m].brier_score),
        backgroundColor: '#0f5c63',
      },
      {
        label: 'F1 Score (ค่ายิ่งสูงยิ่งดี)',
        data: modelNames.map((m) => models[m].f1),
        backgroundColor: '#b45309',
      },
    ],
  };

  // Build calibration curve datasets using common bin labels
  const selectedBins = models[metrics.selectedModel]?.calibration_bins ?? [];
  const rjBins = models.RJ89_Baseline?.calibration_bins ?? [];
  const bayesBins = models.Bayesian_RJ89?.calibration_bins ?? [];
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
      {metrics.primaryReport && <WatchResults report={metrics.primaryReport}/>}
      <details className="group bg-base-100 border border-base-300 rounded-box">
        <summary className="cursor-pointer select-none px-5 py-4 flex flex-wrap items-center justify-between gap-2 list-none">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-primary" />
            <span className="font-semibold text-sm sm:text-base">
              ดูผลเปรียบเทียบกับโมเดลรุ่นเดิม (RJ89, Bayesian และ Hybrid 4 รอบ)
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180" />
        </summary>
        <section className="px-5 pb-5 pt-2 border-t border-base-300 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-2">
          <div>
            <p className="text-xs text-base-content/75">
              {metrics.splitMethod} — เป้าหมาย: {metrics.targetDefinition}
            </p>
          </div>
          <span className="badge badge-outline gap-1 font-data text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Legacy baseline: {metrics.selectedModel}
          </span>
        </div>

        <div className="flex flex-wrap gap-2 items-center text-xs">
          <span>รอบประเมินหลังเหตุหลัก</span>
          {[1,6,12,24].map(h => <button type="button" key={h} aria-pressed={hour === h}
            className={`btn btn-sm ${h === hour ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setHour(h)}>{h} ชม.</button>)}
          <span>ตรวจผลช่วงหลังชั่วโมงที่ {hour} ถึง {hour + 24}</span>
        </div>
        <div className="space-y-3" aria-live="polite">
          <div className="text-sm font-semibold">ผล Hybrid เดิม · รอบ {hour} ชม.</div>
          <p className="text-xs text-base-content/80">
            ทดสอบ {metrics.dataset.testCount.toLocaleString()} กรณี นับว่าคาดว่าจะพบเหตุเมื่อโอกาสถึง {percent(hybrid.threshold)}
            {' '}เกณฑ์นี้ใช้วัดผลย้อนหลังเท่านั้น
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-box border border-base-300 p-3">
              ทายถูกทั้งหมด (Accuracy)
              <div className="font-data text-2xl font-bold">{percent(hybrid.accuracy)}</div>
              <p className="text-xs">ถูก {tp + tn} จาก {tp + tn + fp + fn} กรณี</p>
            </div>
            <div className="rounded-box border border-base-300 p-3">
              ทายว่ามีเหตุแล้วถูก (Precision)
              <div className="font-data text-2xl font-bold">{percent(hybrid.precision)}</div>
              <p className="text-xs">ถูก {tp} จาก {tp + fp} กรณี · เกิน {fp} กรณี</p>
            </div>
            <div className="rounded-box border border-warning/60 bg-warning/5 p-3">
              จับเหตุที่เกิดจริงได้ (Recall)
              <div className="font-data text-2xl font-bold">{percent(hybrid.recall)}</div>
              <p className="text-xs">จับได้ {tp} จาก {tp + fn} กรณี · พลาด {fn} กรณี</p>
            </div>
          </div>
          <p className="text-xs text-base-content/80">
            ถ้าตอบว่าไม่มีเหตุทุกครั้ง จะถูก {percent(hybrid.no_event_accuracy)} เพราะมีกรณีที่ไม่พบเหตุจำนวนมาก
            จึงควรอ่าน Accuracy คู่กับ Recall เสมอ แต่ละรอบตรวจผลคนละช่วงเวลา
          </p>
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
            <div className="text-base-content/70">ลำดับที่ใช้ประเมิน</div>
            <div className="font-data text-lg font-bold mt-0.5">
              {metrics.dataset.totalSequences.toLocaleString()}
            </div>
          </div>
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ชุดฝึกสำหรับทดสอบ</div>
            <div className="font-data font-semibold mt-1">
              {metrics.dataset.trainDateRange[0]} → {metrics.dataset.trainDateRange[1]}
            </div>
            <div className="font-data text-[11px] text-base-content/65">
              {metrics.dataset.trainCount} ชุด
            </div>
          </div>
          <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
            <div className="text-base-content/70">ชุดทดสอบย้อนหลัง</div>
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
                <th className="text-right">Accuracy ↑</th>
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
                const m = models[name];
                const isSelected = name === 'Hybrid';
                return (
                  <tr key={name} className={isSelected ? 'bg-primary/10 font-semibold' : ''}>
                    <td className="font-sans">
                      {name} {isSelected && <span className="badge badge-xs badge-primary ml-1">เดิม</span>}
                    </td>
                    <td className="text-right font-semibold">{percent(m.accuracy)}</td>
                    <td className="text-right">{m.brier_score.toFixed(4)}</td>
                    <td className="text-right">{m.log_loss.toFixed(4)}</td>
                    <td className="text-right">{m.roc_auc.toFixed(4)}</td>
                    <td className="text-right">{percent(m.precision)}</td>
                    <td className="text-right">{percent(m.recall)}</td>
                    <td className="text-right">{percent(m.f1)}</td>
                    <td className="text-right">{percent(m.false_alarm_rate)}</td>
                    <td className="text-right">{m.mae_count.toFixed(3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-base-content/70">
          Brier, Log-Loss และ ROC-AUC เป็นคะแนนไม่มีหน่วย ส่วน MAE คือค่าคลาดเคลื่อนเฉลี่ยของจำนวนเหตุใน 24 ชม.
          สำหรับ ML และ Hybrid จำนวนเหตุเป็นค่าประมาณจากสมมติฐานปัวซง
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 px-5 pb-5">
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
      </details>
    </div>
  );
}
