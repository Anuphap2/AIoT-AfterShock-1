import { hours, timeLabel, watchLabels } from '../lib/checkpoints';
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
import { Activity, AlertTriangle, Clock, Info } from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { formatWaitHoursThai } from '../lib/timeFormat';
import type { PredictionResult } from '../types';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

interface AftershockPanelProps {
  prediction: PredictionResult | null;
}

function pct(v: number | null): string {
  if (v === null) return '—';
  return `${(v * 100).toFixed(1)}%`;
}

export function AftershockPanel({ prediction }: AftershockPanelProps) {
  if (!prediction) {
    return (
      <section className="bg-base-100 border border-base-300 rounded-box p-5 text-sm text-base-content/70">
        เลือกเหตุการณ์จากรายการด้านขวา หรือเปิดโหมดจำลองเหตุการณ์เพื่อดูการประเมินความเสี่ยงอาฟเตอร์ช็อก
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
        label: 'อัตราคาดหมาย Bayesian Posterior (M ≥ 4.0 / วัน)',
        data: decayCurve.map((d) => d.posteriorRateM4),
        borderColor: '#0f5c63',
        backgroundColor: 'rgba(15, 92, 99, 0.12)',
        fill: true,
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'ค่าฐาน Prior RJ89 (ก่อนปรับข้อมูลจริง)',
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
            <h2 className="font-semibold text-base">
              ระบบพยากรณ์ความเสี่ยงอาฟเตอร์ช็อก (Post-Mainshock Forecast)
            </h2>
          </div>
          <p className="text-xs text-base-content/70 mt-0.5">
            อ้างอิงเหตุการณ์ {event.magType} {event.mag.toFixed(1)} • โครงสร้าง{' '}
            {event.regime === 'subduction' ? 'เขตมุดตัว (Subduction)' : 'รอยเลื่อนบนบก (Active Crustal)'}
          </p>
        </div>
        <span className="badge badge-outline font-data text-xs">
          Worker CPU: {mlComparison.inferenceMs.toFixed(2)} ms
        </span>
      </div>

      {prediction.simulationMeta?.escalated && prediction.simulationMeta.escalationNote && (
        <div className="alert alert-warning text-xs py-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{prediction.simulationMeta.escalationNote}</span>
        </div>
      )}

      <div className="rounded-box bg-base-200/70 p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{mlComparison.checkpointHours ? 'รอบประเมินหลังเหตุหลัก' : 'ใช้สถิติ Bayesian เท่านั้น'}</strong>
          <div className="flex flex-wrap gap-1 font-data">
            {hours.map(h => (
              <span key={h} className={`badge badge-sm ${mlComparison.checkpointHours === h ? 'badge-primary' : 'badge-ghost'}`}>
                {timeLabel(h)}
              </span>
            ))}
          </div>
        </div>
        {!mlComparison.checkpointHours && !mlComparison.stale && (
          <p className="text-base-content/75">ML ใช้กับเหตุหลัก M≥4.8 ในพื้นที่ศึกษา ตั้งแต่ 1 นาที ถึงก่อนครบ 48 ชม.</p>
        )}
        {mlComparison.stale ? <strong className="text-warning">ข้อมูลล่าช้า · รอการซิงก์ก่อนประเมิน ML</strong>
          : mlComparison.nextCheckpointHours && <p>รอบถัดไปเมื่อครบ {timeLabel(mlComparison.nextCheckpointHours)} หลังเหตุหลัก</p>}
        <p>ช่วงพยากรณ์ {timeLabel(issueHour)} – {timeLabel(issueHour + 24)} หลังเหตุหลัก
          {prediction.mode === 'live' && <> · สิ้นสุด {new Date(mlComparison.forecastEndMs).toLocaleString('th-TH')}</>}
        </p>
        <p className="text-base-content/75">
          ประวัติ 2 ปีในรัศมี 100 กม. ถึง {new Date(mlComparison.history.endMs).toLocaleDateString('th-TH')}
          {' · '}{mlComparison.history.available ? `M≥4.5 จำนวน ${mlComparison.history.count} ครั้ง` : 'ประวัติไม่เพียงพอ'}
          {mlComparison.history.maxMag > 0 && ` · สูงสุด M${mlComparison.history.maxMag.toFixed(1)}`}
          {prediction.mode === 'simulation' && ' (อ้างอิงวันสิ้นสุดบัญชี USGS)'}
        </p>
      </div>

      {watch && <div className="border-l-4 border-primary bg-base-200/50 px-3 py-2 text-xs" aria-live="polite">
        <strong>{watchLabels[watch.level]} · {mlComparison.modelName}</strong>
        <p className="mt-1">Random Forest 50 ต้น (depth 6 · เทรน 10 ปี · 9 รอบ) เป็นตัวกำหนดสถานะเฝ้าระวังเพียงตัวเดียว</p>
        {prediction.mode === 'simulation' && <p>เหตุที่เพิ่มในโหมดจำลองใช้พิกัดเดียวกับเหตุหลัก</p>}
        <p>เกณฑ์เฝ้าระวัง {pct(watch.low)} · ระดับสูง {watch.high === null ? 'ยังไม่เปิดในรอบนี้' : pct(watch.high)}</p>
        <p>อัตราตาม Spatial ETAS {watch.rate.toFixed(2)} ครั้ง/วัน ณ รอบประเมิน · ไม่มีเสียงอัตโนมัติ</p>
      </div>}
      {/* Key Probabilistic Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">โอกาส M ≥ 4.0 ใน 24 ชม. ({watch ? 'Random Forest' : 'Bayesian'})</div>
          <div className="font-data text-2xl font-bold text-primary mt-0.5">
            {mlComparison.stale ? '—' : pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}
          </div>
          <div className="font-data text-[11px] text-base-content/70 mt-1">
            {watch ? 'ใช้กำหนดสถานะเฝ้าระวัง' : 'ผลสถิติของรอบปัจจุบัน'}
          </div>
        </div>

        <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">ค่าคาดกลางลูกใหญ่สุด (Båth’s Law)</div>
          <div className="font-data text-2xl font-bold mt-0.5">
            M {bathExpectedMaxMag.toFixed(1)}
          </div>
          <div className="text-[11px] text-base-content/70 mt-1">
            ค่าเฉลี่ยทางสถิติ ไม่ใช่เพดานสูงสุด
          </div>
        </div>

        <div className="bg-base-200/70 border border-base-300 rounded-box p-3">
          <div className="text-xs text-base-content/70">ช่วงเฝ้าระวังอัตโนมัติ (Watch Window)</div>
          <div className="font-data text-2xl font-bold mt-0.5">{watchWindowDays} วัน</div>
          <div className="font-data text-[11px] text-base-content/70 mt-1">
            Bayesian a: {bayesian.priorA.toFixed(2)} → {bayesian.posteriorA.toFixed(2)} (
            {aShift >= 0 ? `+${aShift.toFixed(2)}` : aShift.toFixed(2)})
          </div>
        </div>
      </div>

      {/* Probabilistic Aftershock Timing Window */}
      {aftershockTiming && (
        <div className="bg-base-200/50 border border-base-300 rounded-box p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-primary" />
              Aftershock จะมาช่วงไหน? (ช่วงความน่าจะเป็นตามกฎ Omori-Utsu)
            </span>
            <span className="badge badge-sm badge-outline">
              {aftershockTiming.peakRiskWindowLabel}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-data">
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5 flex items-center justify-between">
              <span className="font-sans text-base-content/70">เวลารอคอยมัธยฐาน (50%) ลูก M ≥ 4.0:</span>
              <strong className="text-primary">
                {formatWaitHoursThai(aftershockTiming.medianWaitHoursM4)}
              </strong>
            </div>
            <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5 flex items-center justify-between">
              <span className="font-sans text-base-content/70">เวลารอคอยมัธยฐาน (50%) ลูก M ≥ 3.0:</span>
              <strong>{formatWaitHoursThai(aftershockTiming.medianWaitHoursM3)}</strong>
            </div>
          </div>
          <p className="text-[11px] text-base-content/70 leading-relaxed">
            {aftershockTiming.scientificNote}
          </p>
        </div>
      )}

      {/* Model Transparency Comparison */}
      <div className="bg-base-200/40 border border-base-300 rounded-box p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="font-medium">
            เปรียบเทียบความน่าจะเป็น 24 ชม. (M ≥ 4.0) ระหว่างสูตรสถิติและโมเดล
          </span>
          <span className="font-data text-base-content/70">
            พบ M≥3.5 {bayesian.observedAftershocksCount} ครั้ง ({timeLabel(issueHour)})
          </span>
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
            <div className="text-[11px] text-primary font-sans font-medium">{watch ? 'Random Forest (หลัก)' : 'Bayesian'}</div>
            <div className="font-semibold text-primary">{pct(watch?.probability ?? mlComparison.bayesianProb24hM4)}</div>
          </div>
        </div>
      </div>

      <h3 className="font-semibold text-xs">ผล Bayesian ตามช่วงเวลา นับจากรอบประเมิน</h3>
      <div className="overflow-x-auto">
        <table className="table table-xs sm:table-sm border border-base-300">
          <thead>
            <tr className="bg-base-200/70">
              <th>กรอบเวลา</th>
              <th className="text-right">M ≥ 3.0</th>
              <th className="text-right">M ≥ 4.0</th>
              <th className="text-right">M ≥ 5.0</th>
              <th className="text-right">ใหญ่กว่าลูกหลัก (M ≥ {event.mag.toFixed(1)})</th>
            </tr>
          </thead>
          <tbody className="font-data">
            {windows.map((w) => (
              <tr key={w.windowLabel}>
                <td className="font-sans font-medium">{w.windowLabel}</td>
                <td className="text-right">
                  {pct(w.probabilities.m3)}
                  <span className="text-[10px] text-base-content/60 block">
                    E[N]={w.expectedCounts.m3}
                  </span>
                </td>
                <td className="text-right font-semibold">
                  {pct(w.probabilities.m4)}
                  <span className="text-[10px] text-base-content/60 block font-normal">
                    E[N]={w.expectedCounts.m4}
                  </span>
                </td>
                <td className="text-right">
                  {pct(w.probabilities.m5)}
                  <span className="text-[10px] text-base-content/60 block">
                    E[N]={w.expectedCounts.m5}
                  </span>
                </td>
                <td className="text-right text-warning font-semibold">
                  {pct(w.probabilities.largerThanMainshock)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Omori-Utsu Decay Chart */}
      <div>
        <h3 className="text-xs font-medium text-base-content/80 mb-2">
          กราฟการลดทอนอัตราการเกิดอาฟเตอร์ช็อกตามเวลา (Modified Omori-Utsu Decay Curve)
        </h3>
        <div className="h-52 w-full">
          <Line data={chartData} options={chartOptions} />
        </div>
      </div>

      <p className="text-[11px] text-base-content/65 flex items-start gap-1.5 leading-relaxed">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          {prediction.disclaimer} ระบบไม่สร้างเวลานับถอยหลังสำหรับอาฟเตอร์ช็อกที่ยังไม่เกิดขึ้นจริง
        </span>
      </p>
    </section>
  );
}
