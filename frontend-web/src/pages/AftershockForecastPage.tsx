import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { AlertCircle, Info } from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { CountryBadge } from '../components/CountryBadge';
import type { PredictionResult, StoredQuake } from '../types';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

const WINDOW_LABELS: Record<string, string> = {
  '24h': '24 ชม.',
  '72h': '3 วัน',
  '7d': '7 วัน',
  '30d': '30 วัน',
};

export function AftershockForecastPage({
  prediction,
  selectedQuake,
  busy,
}: {
  prediction: PredictionResult | null;
  selectedQuake: StoredQuake | null;
  busy: boolean;
}) {
  if (busy && !prediction) {
    return (
      <div className="ed-card p-12 text-center text-sm text-[#6b5e58]">
        กำลังประเมินโอกาสเกิดอาฟเตอร์ช็อกด้วย Bayesian RJ89 + ML...
      </div>
    );
  }

  if (!prediction) {
    return (
      <div className="ed-card p-12 text-center text-sm text-[#6b5e58]">
        กรุณาเลือกเหตุการณ์แผ่นดินไหวจากหน้า Overview หรือ Live Monitor เพื่อดู Aftershock Forecast
      </div>
    );
  }

  const w24 = prediction.windows.find((w) => w.windowLabel === '24h') ?? prediction.windows[0];
  const prob24Pct = w24 ? (w24.probabilities.m4 * 100) : 0;
  const unc = prediction.mlComparison.uncertaintyRange24hM4;
  const uncLow = Math.round(unc[0] * 100);
  const uncHigh = Math.round(unc[1] * 100);
  const riskLabel =
    prob24Pct >= 60 ? 'สูง' : prob24Pct >= 25 ? 'ปานกลาง' : 'ต่ำ';
  const riskColor =
    prob24Pct >= 60
      ? 'bg-[#8f1d22] text-white'
      : prob24Pct >= 25
        ? 'bg-[#fef3c7] text-[#92400e]'
        : 'bg-[#e8f5e9] text-[#166534]';

  const chartData = {
    labels: prediction.windows.map((w) => WINDOW_LABELS[w.windowLabel] ?? w.windowLabel),
    datasets: [
      {
        label: 'M3+ (%)',
        data: prediction.windows.map((w) => Number((w.probabilities.m3 * 100).toFixed(1))),
        borderColor: '#d97706',
        backgroundColor: 'rgba(217,119,6,0.08)',
        tension: 0.35,
        fill: false,
      },
      {
        label: 'M4+ (%)',
        data: prediction.windows.map((w) => Number((w.probabilities.m4 * 100).toFixed(1))),
        borderColor: '#8f1d22',
        backgroundColor: 'rgba(143,29,34,0.14)',
        tension: 0.35,
        fill: true,
        borderWidth: 2.5,
      },
      {
        label: 'M5+ (%)',
        data: prediction.windows.map((w) => Number((w.probabilities.m5 * 100).toFixed(1))),
        borderColor: '#2b2828',
        borderDash: [5, 5],
        tension: 0.35,
        fill: false,
      },
    ],
  };

  return (
    <div className="space-y-5">
      {/* Main event context bar */}
      <div className="ed-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display font-bold text-2xl text-[#8f1d22] shrink-0">
            M {prediction.event.mag.toFixed(1)}
          </span>
          <div className="min-w-0">
            <CountryBadge
              place={prediction.event.place}
              lat={prediction.event.lat}
              lon={prediction.event.lon}
              size={18}
              className="text-sm font-bold text-[#2b2828]"
            />
            <p className="text-xs text-[#6b5e58] truncate">
              {prediction.event.place} · ลึก {prediction.event.depth.toFixed(1)} กม. · Båth expected max ~M{' '}
              {prediction.bathExpectedMaxMag.toFixed(1)}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-data px-2.5 py-1 rounded-full bg-[#f8f5ef] border border-[#e6ddd6]">
          โหมด: {prediction.mode === 'simulation' ? 'Simulation' : 'Live Event'} ·{' '}
          {selectedQuake ? selectedQuake.source : 'API'}
        </span>
      </div>

      {/* Main Split: Chart (Left) + Highlight Probability Card (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-5 items-start">
        <section className="ed-card p-5 space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2b2828]">
              ความน่าจะเป็นการเกิดอาฟเตอร์ช็อก (Probability by Window & Magnitude)
            </h2>
            <p className="text-xs text-[#6b5e58]">
              แยกตามช่วงเวลาและขนาด M3+ / M4+ / M5+ บริเวณจุดเกิดเหตุ (ไม่บวกเปอร์เซ็นต์ข้ามช่วง)
            </p>
          </div>

          <div className="h-64">
            <Line
              data={chartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 150 },
                plugins: {
                  legend: { position: 'bottom' },
                  tooltip: {
                    callbacks: {
                      label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}%`,
                    },
                  },
                },
                scales: {
                  y: {
                    min: 0,
                    max: 100,
                    ticks: { callback: (v) => `${v}%` },
                    grid: { color: '#efe9e2' },
                  },
                  x: { grid: { display: false } },
                },
              }}
            />
          </div>

          {/* 4-window strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#e6ddd6]">
            {prediction.windows.map((w) => (
              <div key={w.windowLabel} className="rounded-xl bg-[#f8f5ef] p-3 text-center">
                <div className="text-[11px] font-medium text-[#6b5e58]">
                  {WINDOW_LABELS[w.windowLabel] ?? w.windowLabel}
                </div>
                <div className="font-data text-xl font-bold text-[#8f1d22]">
                  {(w.probabilities.m4 * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] text-[#6b5e58]">M4+ (คาด {w.expectedCounts.m4.toFixed(2)} ครั้ง)</div>
              </div>
            ))}
          </div>
        </section>

        {/* Right Highlight Card matching Mockup Page 5 */}
        <aside className="space-y-4">
          <div className="ed-card-blush p-5 text-center space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8f1d22]">
              โอกาสเกิดอาฟเตอร์ช็อก M4+
            </div>
            <div className="font-display font-bold text-5xl text-[#8f1d22] leading-none tabular-nums">
              {prob24Pct.toFixed(1)}%
            </div>
            <div className="text-xs text-[#6b1519]">ภายใน 24 ชั่วโมง (Bayesian RJ89)</div>
            <div className="text-[11px] font-data text-[#8f1d22] pt-1">
              Uncertainty Range: {uncLow}% – {uncHigh}%
            </div>
          </div>

          <div className="ed-card p-4 space-y-2.5 text-xs">
            <h3 className="font-bold text-[#2b2828] flex items-center gap-1.5">
              <Info className="w-4 h-4 text-[#8f1d22]" />
              ความหมายของค่าทางสถิติ
            </h3>
            <p className="text-[#6b5e58] leading-relaxed">
              <strong>Probability:</strong> โอกาสเกิดอาฟเตอร์ช็อกอย่างน้อย 1 ครั้งในช่วงเวลาที่ระบุ (0–100%)
            </p>
            <p className="text-[#6b5e58] leading-relaxed">
              <strong>Uncertainty (90% CI):</strong> ช่วงความไม่แน่นอนของแบบจำลอง ไม่ใช่การรับประกันผล
            </p>
            <div className="pt-2 border-t border-[#efe9e2] flex items-center justify-between">
              <span className="text-[#6b5e58]">ระดับความเสี่ยง (24 ชม.)</span>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${riskColor}`}>
                {riskLabel}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#fef3c7]/70 border border-[#fde68a] p-3.5 text-[11px] text-[#78350f] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              ค่านี้เป็น<strong>การประเมินเชิงสถิติจากแบบจำลอง</strong> ไม่ใช่คำเตือนแผ่นดินไหวอย่างเป็นทางการจากหน่วยงานรัฐ
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
