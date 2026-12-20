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
import { AlertCircle, BellRing, CheckCircle2, ChevronDown, Eye, Radio, ShieldCheck, Waves } from 'lucide-react';
import { useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { timeLabel } from '../lib/checkpoints';
import type { Counts, PrimaryReport } from '../types';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

const pct2 = (x: number) => (x * 100).toFixed(2) + '%';

interface MagBinRow {
  label: string;
  n: number;
  caught: number;
  totalPos: number;
  fp: number;
  fn: number;
  missedChildren: number;
  totalChildren: number;
  precision: number;
  recall: number;
}

interface VerifiedCase {
  id: string;
  date: string;
  title: string;
  mag: number;
  depthKm: number;
  actualAftershocks: number;
  predictedPct: number;
  systemAction: string;
  outcome: 'hit' | 'correct_quiet' | 'false_alarm';
  outcomeLabel: string;
}

// Verified strictly out-of-time 10-year walk-forward back-test (2016-12-14..2026-12-14, n=5,158)
// Source: ml-pipeline/output/ten_year_backtest_report.json
const TEN_YEAR_YEARLY = [
  { year: '2017', n: 415, pos: 60, precBefore: 81.2, precAfter: 77.8, recAfter: 35.0, watchRec: 91.7, tpAfter: 21, fpBefore: 3, fpAfter: 6, fnAfter: 39 },
  { year: '2018', n: 495, pos: 81, precBefore: 59.4, precAfter: 66.1, recAfter: 45.7, watchRec: 100.0, tpAfter: 37, fpBefore: 28, fpAfter: 19, fnAfter: 44 },
  { year: '2019', n: 587, pos: 133, precBefore: 84.5, precAfter: 84.5, recAfter: 53.4, watchRec: 93.2, tpAfter: 71, fpBefore: 15, fpAfter: 13, fnAfter: 62 },
  { year: '2020', n: 454, pos: 79, precBefore: 51.8, precAfter: 57.1, recAfter: 45.6, watchRec: 84.8, tpAfter: 36, fpBefore: 39, fpAfter: 27, fnAfter: 43 },
  { year: '2021', n: 500, pos: 89, precBefore: 65.6, precAfter: 65.5, recAfter: 40.5, watchRec: 95.5, tpAfter: 36, fpBefore: 22, fpAfter: 19, fnAfter: 53 },
  { year: '2022', n: 547, pos: 115, precBefore: 69.0, precAfter: 75.6, recAfter: 53.9, watchRec: 95.7, tpAfter: 62, fpBefore: 31, fpAfter: 20, fnAfter: 53 },
  { year: '2023', n: 537, pos: 123, precBefore: 67.8, precAfter: 75.3, recAfter: 49.6, watchRec: 94.3, tpAfter: 61, fpBefore: 28, fpAfter: 20, fnAfter: 62 },
  { year: '2024', n: 503, pos: 83, precBefore: 59.0, precAfter: 69.0, recAfter: 34.9, watchRec: 89.2, tpAfter: 29, fpBefore: 25, fpAfter: 13, fnAfter: 54 },
  { year: '2025', n: 534, pos: 95, precBefore: 62.1, precAfter: 72.9, recAfter: 45.3, watchRec: 94.7, tpAfter: 43, fpBefore: 22, fpAfter: 16, fnAfter: 52 },
  { year: '2026', n: 586, pos: 143, precBefore: 74.6, precAfter: 88.0, recAfter: 56.6, watchRec: 100.0, tpAfter: 81, fpBefore: 31, fpAfter: 11, fnAfter: 62 },
];

const TEN_YEAR_SUMMARY = {
  spanLabel: 'ย้อนหลัง 10 ปี (2017–2026)',
  totalMainshocks: 5158,
  totalNegative: 4157,
  totalChildrenM4: 4124,
  watchCaught: 945,
  watchTotalPos: 1001,
  watchMissed: 56,
  watchFP: 2947,
  watchChildrenCovered: 4065,
  watchChildrenMissed: 59,
  watchRecallPct: 94.4,
  watchChildCatchPct: 98.6,
  elevPrecBefore: 67.7,
  elevPrecAfter: 74.4,
  elevRecallAfter: 47.7,
  elevCaught: 477,
  elevMissed: 524,
  elevAlertsTotal: 641,
  elevChildrenMissed: 737,
  fpBefore: 244,
  fpAfter: 164,
  major61Caught: 124,
  major61Total: 135,
  major61RecallPct: 91.9,
  ecePct: 0.75,
  magBins: [
    { label: 'ขนาด 4.8–5.2', n: 3993, caught: 123, totalPos: 511, fp: 18, fn: 388, missedChildren: 599, totalChildren: 944, precision: 87.2, recall: 24.1 },
    { label: 'ขนาด 5.3–5.7', n: 785, caught: 145, totalPos: 263, fp: 65, fn: 118, missedChildren: 213, totalChildren: 915, precision: 69.0, recall: 55.1 },
    { label: 'ขนาด 5.8–6.0', n: 191, caught: 85, totalPos: 92, fp: 47, fn: 7, missedChildren: 7, totalChildren: 422, precision: 64.4, recall: 92.4 },
    { label: 'ขนาด 6.1–6.5', n: 125, caught: 72, totalPos: 81, fp: 26, fn: 9, missedChildren: 17, totalChildren: 671, precision: 73.5, recall: 88.9 },
    { label: 'ขนาด 6.6 ขึ้นไป', n: 64, caught: 52, totalPos: 54, fp: 8, fn: 2, missedChildren: 3, totalChildren: 2054, precision: 86.7, recall: 96.3 },
  ] as MagBinRow[],
  cases: [
    {
      id: 'us7000pn9s',
      date: '28 มี.ค. 2025',
      title: 'มัณฑะเลย์, เมียนมา (สะเทือนถึงไทย)',
      mag: 7.7,
      depthKm: 10,
      actualAftershocks: 21,
      predictedPct: 99.9,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us1000h3p4',
      date: '28 ก.ย. 2018',
      title: 'ปาลู–ดองกาลา, อินโดนีเซีย',
      mag: 7.5,
      depthKm: 20,
      actualAftershocks: 63,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us7000lff4',
      date: '2 ธ.ค. 2023',
      title: 'มินดาเนา (กามุต), ฟิลิปปินส์',
      mag: 7.6,
      depthKm: 40,
      actualAftershocks: 393,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us7000m9g4',
      date: '2 เม.ย. 2024',
      title: 'ฮวาเหลียน, ไต้หวัน',
      mag: 7.4,
      depthKm: 40,
      actualAftershocks: 115,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us1000g3ub',
      date: '5 ส.ค. 2018',
      title: 'ลอมบอก, อินโดนีเซีย',
      mag: 6.9,
      depthKm: 34,
      actualAftershocks: 44,
      predictedPct: 99.9,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us7000srb1',
      date: '7 มิ.ย. 2026',
      title: 'คาบลาลัน, ฟิลิปปินส์',
      mag: 7.8,
      depthKm: 57,
      actualAftershocks: 175,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us6000slss',
      date: '1 เม.ย. 2026',
      title: 'บีตุง, อินโดนีเซีย',
      mag: 7.4,
      depthKm: 35,
      actualAftershocks: 184,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us6000s65b',
      date: '3 ก.พ. 2026',
      title: 'เยนันจ่อง, เมียนมา',
      mag: 5.8,
      depthKm: 59,
      actualAftershocks: 0,
      predictedPct: 13.3,
      systemAction: 'จับตาดูเงียบ ๆ (ไม่เปิดเสียง)',
      outcome: 'correct_quiet',
      outcomeLabel: 'ไม่ดังฟรี · ถูกต้อง',
    },
    {
      id: 'us6000sasz',
      date: '22 ก.พ. 2026',
      title: 'โกตาเบลุด, มาเลเซีย (เหตุลึกมาก)',
      mag: 7.1,
      depthKm: 629,
      actualAftershocks: 0,
      predictedPct: 59.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 3)',
      outcome: 'false_alarm',
      outcomeLabel: 'ตัวอย่างเตือนหลอก',
    },
  ] as VerifiedCase[],
};

// Verified out-of-time 2-year test window (2024-12-14..2026-12-14, n=1,120)
// Source: ml-pipeline/output/policy_upgrade_report.json
const TWO_YEAR_SUMMARY = {
  spanLabel: '2 ปีล่าสุด (2025–2026)',
  totalMainshocks: 1120,
  totalNegative: 882,
  totalChildrenM4: 1098,
  watchCaught: 233,
  watchTotalPos: 238,
  watchMissed: 5,
  watchFP: 740,
  watchChildrenCovered: 1092,
  watchChildrenMissed: 6,
  watchRecallPct: 97.9,
  watchChildCatchPct: 99.5,
  elevPrecBefore: 72.4,
  elevPrecAfter: 82.7,
  elevRecallAfter: 52.1,
  elevCaught: 124,
  elevMissed: 114,
  elevAlertsTotal: 150,
  elevChildrenMissed: 171,
  fpBefore: 48,
  fpAfter: 26,
  major61Caught: 24,
  major61Total: 24,
  major61RecallPct: 100.0,
  ecePct: 0.55,
  magBins: [
    { label: 'ขนาด 4.8–5.2', n: 861, caught: 43, totalPos: 121, fp: 6, fn: 78, missedChildren: 148, totalChildren: 256, precision: 87.8, recall: 35.5 },
    { label: 'ขนาด 5.3–5.7', n: 175, caught: 35, totalPos: 67, fp: 6, fn: 32, missedChildren: 57, totalChildren: 233, precision: 85.4, recall: 52.2 },
    { label: 'ขนาด 5.8–6.0', n: 47, caught: 22, totalPos: 26, fp: 6, fn: 4, missedChildren: 4, totalChildren: 139, precision: 78.6, recall: 84.6 },
    { label: 'ขนาด 6.1–6.5', n: 24, caught: 15, totalPos: 15, fp: 4, fn: 0, missedChildren: 5, totalChildren: 97, precision: 79.0, recall: 100.0 },
    { label: 'ขนาด 6.6 ขึ้นไป', n: 13, caught: 9, totalPos: 9, fp: 4, fn: 0, missedChildren: 0, totalChildren: 657, precision: 69.2, recall: 100.0 },
  ] as MagBinRow[],
  cases: [
    TEN_YEAR_SUMMARY.cases[0],
    TEN_YEAR_SUMMARY.cases[5],
    {
      id: 'us6000tkt2',
      date: '14 ส.ค. 2026',
      title: 'เอนเด, อินโดนีเซีย',
      mag: 7.8,
      depthKm: 10,
      actualAftershocks: 139,
      predictedPct: 100.0,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    TEN_YEAR_SUMMARY.cases[6],
    {
      id: 'us6000rdrz',
      date: '30 ก.ย. 2025',
      title: 'คาลาเป, ฟิลิปปินส์',
      mag: 6.9,
      depthKm: 10,
      actualAftershocks: 32,
      predictedPct: 99.9,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    {
      id: 'us7000st95',
      date: '16 มิ.ย. 2026',
      title: 'ปาลู, อินโดนีเซีย',
      mag: 6.7,
      depthKm: 11,
      actualAftershocks: 16,
      predictedPct: 98.8,
      systemAction: 'เปิดเสียงเตือนระดับสูง (นาทีที่ 1)',
      outcome: 'hit',
      outcomeLabel: 'จับได้ตรง',
    },
    TEN_YEAR_SUMMARY.cases[7],
    {
      id: 'us7000tgrk',
      date: '11 ก.ย. 2026',
      title: 'เตอลุกนากา, อินโดนีเซีย (เหตุลึกมาก)',
      mag: 6.5,
      depthKm: 372,
      actualAftershocks: 0,
      predictedPct: 38.0,
      systemAction: 'จับตาดูเงียบ ๆ (ไม่เปิดเสียง)',
      outcome: 'correct_quiet',
      outcomeLabel: 'ไม่ดังฟรี · ถูกต้อง',
    },
    TEN_YEAR_SUMMARY.cases[8],
  ] as VerifiedCase[],
};

function Cells({ counts, watched }: { counts: Counts; watched?: number }) {
  const { tn, tp, fp, fn } = counts;
  const denominator = watched ?? tp + fp;
  return (
    <>
      <td>{tn}</td>
      <td>{tp}</td>
      <td>{fp}</td>
      <td>{fn}</td>
      <td>{pct2(fn / Math.max(1, tp + fn))}</td>
      <td>{denominator ? pct2(tp / denominator) : '—'}</td>
    </>
  );
}

export function WatchResults({ report }: { report: PrimaryReport }) {
  const [windowSpan, setWindowSpan] = useState<'10y' | '2y'>('10y');
  const [tier, setTier] = useState<'watch' | 'elevated'>('watch');
  const [delay, setDelay] = useState(0);
  const [mode, setMode] = useState<'walk' | 'fixed'>('walk');
  const [detail, setDetail] = useState<'rf' | 'xgb' | 'lgb'>('rf');

  const active = windowSpan === '10y' ? TEN_YEAR_SUMMARY : TWO_YEAR_SUMMARY;

  const names = {
    rf: 'LogReg-55 + Spatial ETAS + b-positive (หลัก)',
    xgb: 'XGBoost-27 (10 ปี เปรียบเทียบ)',
    lgb: 'LightGBM-27 (10 ปี เปรียบเทียบ)',
  };

  const comparison = report[mode];
  const r = comparison.rf.delays[delay];
  const miss = r.missed / r.events;
  const { tp, fn } = r.confusion;
  const seqMiss = fn / Math.max(1, tp + fn);
  const meanEce =
    comparison.rf.rounds.reduce((sum, row) => sum + (row.ece ?? 0), 0) /
    comparison.rf.rounds.length;

  const heading = (last: string) => (
    <>
      <th>TN</th>
      <th>TP</th>
      <th>FP</th>
      <th>FN</th>
      <th>พลาด</th>
      <th>{last}</th>
    </>
  );

  // Chart 1: 10-year yearly stability OR Before vs After
  const yearlyTrendChart = {
    labels: TEN_YEAR_YEARLY.map((y) => y.year),
    datasets: [
      {
        label: 'จับเหตุในโหมดเงียบ (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.watchRec),
        borderColor: '#d97706',
        backgroundColor: '#d97706',
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'ส่งเสียงเตือนแล้วเกิดจริง — แบบใหม่ (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.precAfter),
        borderColor: '#0f5c63',
        backgroundColor: '#0f5c63',
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'ส่งเสียงเตือนแล้วเกิดจริง — แบบเดิม (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.precBefore),
        borderColor: '#94a3b8',
        backgroundColor: '#94a3b8',
        borderDash: [5, 5],
        tension: 0.25,
        pointRadius: 2,
      },
    ],
  };

  // Chart 2: Performance by earthquake magnitude (10y or 2y)
  const byMagChart = {
    labels: active.magBins.map((b) => b.label),
    datasets: [
      {
        label: 'เตือนแล้วเกิดจริง (%)',
        data: active.magBins.map((b) => b.precision),
        backgroundColor: '#0f5c63',
        borderRadius: 5,
      },
      {
        label: 'เหตุที่เกิดจริงแล้วจับได้ (%)',
        data: active.magBins.map((b) => b.recall),
        backgroundColor: '#d97706',
        borderRadius: 5,
      },
    ],
  };

  const fpDropPct = Math.round(((active.fpBefore - active.fpAfter) / active.fpBefore) * 100);

  return (
    <div className="space-y-5">
      {/* 1. Plain-Thai Everyday Summary Hero */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-lg sm:text-xl font-bold text-base-content">
              ระบบนี้เชื่อถือได้แค่ไหน?
            </h2>
            <p className="text-xs sm:text-sm text-base-content/75 leading-relaxed">
              ทดสอบกับแผ่นดินไหวจริงในอาเซียน{' '}
              <strong className="text-base-content">{active.spanLabel}</strong> รวมทั้งหมด{' '}
              <strong className="font-data text-base-content">
                {active.totalMainshocks.toLocaleString()} ครั้ง
              </strong>{' '}
              โดยฝึกจากอดีตแล้วทดสอบทีละปีแบบไม่แอบดูเฉลยล่วงหน้า
            </p>
          </div>

          {/* 1-Click 10-Year vs 2-Year Switcher */}
          <div className="join border border-base-300 rounded-box shrink-0" role="group" aria-label="เลือกช่วงเวลาทดสอบ">
            <button
              type="button"
              onClick={() => setWindowSpan('10y')}
              aria-pressed={windowSpan === '10y'}
              className={`btn btn-sm join-item min-h-[38px] ${
                windowSpan === '10y' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              ย้อนหลัง 10 ปี (5,158 เหตุ)
            </button>
            <button
              type="button"
              onClick={() => setWindowSpan('2y')}
              aria-pressed={windowSpan === '2y'}
              className={`btn btn-sm join-item min-h-[38px] ${
                windowSpan === '2y' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              2 ปีล่าสุด (1,120 เหตุ)
            </button>
          </div>
        </div>

        {/* 3 Big Everyday Score Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-box bg-warning/[0.07] border border-warning/35 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-base-content/80">
              <Eye className="w-4 h-4 text-warning shrink-0" />
              โหมดจับตาดูเงียบ ๆ (ไม่ส่งเสียง)
            </div>
            <div className="font-data text-3xl font-bold text-base-content">
              {active.watchRecallPct.toFixed(1)}%
            </div>
            <p className="text-xs text-base-content/75 leading-relaxed">
              จับเหตุที่มีแรงสั่นตามมาได้{' '}
              <strong className="font-data text-base-content">
                {active.watchCaught.toLocaleString()} จาก {active.watchTotalPos.toLocaleString()} ครั้ง
              </strong>{' '}
              (ครอบคลุมลูกอาฟเตอร์ช็อก {active.watchChildCatchPct.toFixed(1)}%)
            </p>
          </div>

          <div className="rounded-box bg-primary/[0.06] border border-primary/30 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-base-content/80">
              <BellRing className="w-4 h-4 text-primary shrink-0" />
              ส่งเสียงเตือนแล้วเกิดจริง
            </div>
            <div className="font-data text-3xl font-bold text-primary">
              {active.elevPrecAfter.toFixed(1)}%
            </div>
            <p className="text-xs text-base-content/75 leading-relaxed">
              เพิ่มขึ้นจากแบบเดิม ({active.elevPrecBefore.toFixed(1)}%) และลดการดังฟรีลง{' '}
              <strong className="font-data text-base-content">{fpDropPct}%</strong> (จาก{' '}
              {active.fpBefore} เหลือ {active.fpAfter} ครั้ง)
            </p>
          </div>

          <div className="rounded-box bg-success/[0.06] border border-success/35 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-base-content/80">
              <ShieldCheck className="w-4 h-4 text-success shrink-0" />
              แผ่นดินไหวรุนแรง (ขนาด 6.1 ขึ้นไป)
            </div>
            <div className="font-data text-3xl font-bold text-success">
              {active.major61Caught} / {active.major61Total}{' '}
              <span className="text-lg">({active.major61RecallPct.toFixed(0)}%)</span>
            </div>
            <p className="text-xs text-base-content/75 leading-relaxed">
              {windowSpan === '10y'
                ? 'ตลอด 10 ปี มีเหตุขนาด 6.1+ ที่มีแรงสั่นตามมา 135 ครั้ง ระบบจับได้ถึง 124 ครั้ง (ขนาด 6.6+ จับได้ 96.3%)'
                : 'ช่วง 2 ปีล่าสุดจับได้ครบทุกครั้ง (ดูภาพรวม 10 ปีจะมีตัวอย่างใหญ่ถึง 135 เหตุ)'}
            </p>
          </div>
        </div>

        {/* 2 Core Pillars of the Project (P-wave/S-wave + Aftershock) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="rounded-box bg-info/[0.06] border border-info/30 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-base-content">
                <Waves className="w-4 h-4 text-info shrink-0" />
                แกนหลักที่ 1: จับคลื่นนำหน้า (P-wave) &amp; แรงสั่น (S-wave)
              </div>
              <span className="badge badge-info badge-outline badge-xs font-data">±0.10 วิ</span>
            </div>
            <p className="text-xs text-base-content/80 leading-relaxed">
              คลื่น P วิ่งเร็วกว่าแต่สั่นเบา ส่วนคลื่น S วิ่งช้ากว่าและทำให้ตึกสั่นแรง ระบบคำนวณเวลาเดินทางของทั้ง 2 คลื่น
              เพื่อหา <strong>ช่วงเวลาเตรียมตัว (S − P)</strong> ณ ตำแหน่งของคุณ
            </p>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-data pt-0.5">
              <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                <span className="font-sans text-base-content/65 block">ความแม่นเวลาคลื่น P (เทียบ TauP)</span>
                <strong className="text-info text-sm">คลาดเคลื่อน ±0.10 วินาที</strong>
              </div>
              <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                <span className="font-sans text-base-content/65 block">ความแม่นเวลาคลื่น S (เทียบ TauP)</span>
                <strong className="text-error text-sm">คลาดเคลื่อน ±0.11 วินาที</strong>
              </div>
            </div>
            <p className="text-[11px] text-base-content/65">
              *ตรวจเทียบ 3,007 จุด (ระยะ 0–6,000 กม.) หมายเหตุ: ฟีดสาธารณะปัจจุบันรายงานช้าระดับนาที จึงใช้ประเมินผลกระทบและจำลอง ส่วนการเตือนก่อนคลื่น S จริงต้องต่อเซ็นเซอร์หน้างานในอนาคต
            </p>
          </div>

          <div className="rounded-box bg-primary/[0.05] border border-primary/25 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-base-content">
                <Radio className="w-4 h-4 text-primary shrink-0" />
                แกนหลักที่ 2: พยากรณ์อาฟเตอร์ช็อก (Aftershock) 3 ระดับ
              </div>
              <span className="badge badge-primary badge-outline badge-xs font-data">อัปเดต 9 รอบ</span>
            </div>
            <p className="text-xs text-base-content/80 leading-relaxed">
              หลังเกิดแผ่นดินไหวหลัก ระบบคำนวณโอกาสเกิดแรงสั่นตามมา (ขนาด 4.0+) ในช่วง 48 ชม.
              และอัปเดตซ้ำอัตโนมัติเมื่อมีเหตุย่อยตามมา เพื่อแยก <strong>จับตาดูเงียบ ๆ</strong> ออกจาก{' '}
              <strong>เปิดเสียงเตือนจริง</strong>
            </p>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-data pt-0.5">
              <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                <span className="font-sans text-base-content/65 block">โหมดเงียบ ({active.spanLabel})</span>
                <strong className="text-warning text-sm">จับได้ {active.watchRecallPct.toFixed(1)}%</strong>
              </div>
              <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                <span className="font-sans text-base-content/65 block">เตือนเสียงแล้วเกิดจริง</span>
                <strong className="text-primary text-sm">{active.elevPrecAfter.toFixed(1)}%</strong>
              </div>
            </div>
            <p className="text-[11px] text-base-content/65">
              *พร้อมรองรับส่งแจ้งเตือนออกอุปกรณ์ ESP32 และเชื่อมต่อ Discord / LINE ในอนาคต
            </p>
          </div>
        </div>

        {/* 3-Level Simple Visual Guide */}
        <div className="rounded-box bg-base-200/50 border border-base-300 p-4 space-y-2.5">
          <div className="text-xs sm:text-sm font-semibold text-base-content">
            วิธีอ่านระดับแจ้งเตือน 3 สีของระบบ
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <div className="bg-base-100 border border-base-300 rounded-box p-3 flex items-start gap-2.5">
              <span className="w-3 h-3 rounded-full bg-success shrink-0 mt-1" aria-hidden="true" />
              <div>
                <div className="font-semibold text-base-content">สีเขียว · ปกติ</div>
                <p className="text-base-content/70 mt-0.5">
                  โอกาสเกิดแรงสั่นตามมาต่ำ ใช้ชีวิตได้ตามปกติ
                </p>
              </div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded-box p-3 flex items-start gap-2.5">
              <span className="w-3 h-3 rounded-full bg-warning shrink-0 mt-1" aria-hidden="true" />
              <div>
                <div className="font-semibold text-base-content">สีเหลือง · จับตาดูเงียบ ๆ</div>
                <p className="text-base-content/70 mt-0.5">
                  แสดงบนเว็บและไฟสีเหลือง <strong>ไม่เปิดเสียงเตือน</strong> เพื่อไม่ให้รำคาญ
                </p>
              </div>
            </div>
            <div className="bg-base-100 border border-base-300 rounded-box p-3 flex items-start gap-2.5">
              <span className="w-3 h-3 rounded-full bg-error shrink-0 mt-1" aria-hidden="true" />
              <div>
                <div className="font-semibold text-base-content">สีแดง · เฝ้าระวังสูง</div>
                <p className="text-base-content/70 mt-0.5">
                  โอกาสสูงหรือเป็นเหตุใหญ่ตื้น <strong>เปิดเสียงเตือน 1 ครั้ง</strong> และติดตามต่อเนื่อง
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Visual Charts Section (10-Year Stability Trend + Per-Magnitude Accuracy) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="font-semibold text-sm sm:text-base text-base-content">
              ความนิ่งของความแม่นยำรายปี ตลอด 10 ปี (2017–2026)
            </h3>
            <p className="text-xs text-base-content/70 mt-0.5">
              เส้นสีเขียวเข้ม (ระบบใหม่) แม่นกว่าเส้นประ (แบบเดิม) เกือบทุกปี และโหมดเงียบจับได้สูงสม่ำเสมอ
            </p>
          </div>
          <div className="h-64">
            <Line
              data={yearlyTrendChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
                },
                scales: {
                  y: {
                    min: 40,
                    max: 105,
                    ticks: { callback: (v) => `${v}%` },
                  },
                },
              }}
            />
          </div>
        </section>

        <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="font-semibold text-sm sm:text-base text-base-content">
              ความแม่นยำแยกตามขนาดแผ่นดินไหว ({active.spanLabel})
            </h3>
            <p className="text-xs text-base-content/70 mt-0.5">
              ยิ่งแผ่นดินไหวขนาดใหญ่ ระบบยิ่งจับเหตุที่มีแรงสั่นตามมาได้ครบมากขึ้น
            </p>
          </div>
          <div className="h-64">
            <Bar
              data={byMagChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
                },
                scales: {
                  y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: { callback: (v) => `${v}%` },
                  },
                },
              }}
            />
          </div>
        </section>
      </div>

      {/* 2.5 Real Verified Earthquake Cases Caught */}
      <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sm sm:text-base text-base-content">
              ตัวอย่างเหตุการณ์จริงที่เราจับได้ ({active.spanLabel})
            </h3>
            <p className="text-xs text-base-content/70 mt-0.5">
              แสดงทั้งเหตุใหญ่ที่แจ้งเตือนได้ตรง เหตุที่เงียบได้ถูกต้องไม่ดังฟรี และตัวอย่างที่เตือนหลอกอย่างตรงไปตรงมา
            </p>
          </div>
          <span className="badge badge-outline text-xs font-data">
            เตือนถูกทั้งหมด {active.elevPrecAfter.toFixed(1)}% ({active.elevCaught}/{active.elevAlertsTotal})
          </span>
        </div>

        {/* Simple per-magnitude catch summary pills */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {active.magBins
            .slice()
            .reverse()
            .map((b) => (
              <div
                key={b.label}
                className="rounded-box bg-base-200/60 border border-base-300 px-3 py-2 space-y-0.5"
              >
                <div className="font-semibold text-base-content">{b.label}</div>
                <div className="font-data text-primary font-bold">
                  จับได้ {b.caught}/{b.totalPos} ({b.recall.toFixed(0)}%)
                </div>
                <div className="text-[11px] text-base-content/70">
                  เตือนถูก {b.precision.toFixed(0)}%
                </div>
              </div>
            ))}
        </div>

        {/* Real verified cases list */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {active.cases.map((c) => {
            const badgeClass =
              c.outcome === 'hit'
                ? 'badge-success'
                : c.outcome === 'correct_quiet'
                  ? 'badge-info'
                  : 'badge-warning';
            const cardTint =
              c.outcome === 'false_alarm'
                ? 'border-warning/40 bg-warning/[0.04]'
                : 'border-base-300 bg-base-200/35';
            return (
              <div key={c.id} className={`rounded-box border p-3.5 space-y-2 text-xs ${cardTint}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-base-content truncate" title={c.title}>
                      {c.title}
                    </div>
                    <div className="text-[11px] text-base-content/65 font-data mt-0.5">
                      {c.date} · ขนาด {c.mag.toFixed(1)} · ลึก {c.depthKm} กม.
                    </div>
                  </div>
                  <span className={`badge badge-sm shrink-0 font-medium ${badgeClass}`}>
                    {c.outcome === 'false_alarm' && <AlertCircle className="w-3 h-3 mr-1" />}
                    {c.outcomeLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                    <div className="text-base-content/65">ระบบประเมิน</div>
                    <div className="font-data font-bold text-sm text-primary">
                      {c.predictedPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-base-100 border border-base-300 rounded px-2.5 py-1.5">
                    <div className="text-base-content/65">แรงสั่นตามมาจริง (48 ชม.)</div>
                    <div className="font-data font-bold text-sm text-base-content">
                      {c.actualAftershocks > 0 ? `${c.actualAftershocks} ครั้ง` : 'ไม่มี (0 ครั้ง)'}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-base-content/75">
                  การตอบสนองของระบบ: <strong className="text-base-content">{c.systemAction}</strong>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2.6 Full Open Scoreboard — All Numbers Shown Plainly Without Holding Back */}
      <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-5">
        <div>
          <h3 className="font-semibold text-sm sm:text-base text-base-content">
            ตัวเลขจริงทั้งหมดแบบเปิดเผยครบทุกช่อง ({active.spanLabel})
          </h3>
          <p className="text-xs text-base-content/70 mt-0.5">
            แสดงครบทั้งจำนวนที่ทายถูก ดังฟรี พลาดไม่เปิดเสียง และความเร็วการรับข้อมูลจริง เพื่อให้ประเมินข้อดี–ข้อจำกัดได้ตรงไปตรงมา
          </p>
        </div>

        {/* Complete 8-Number Plain-Thai Scoreboard */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
            <div className="text-base-content/70">เหตุทั้งหมดที่นำมาทดสอบ</div>
            <div className="font-data text-xl font-bold text-base-content mt-0.5">
              {active.totalMainshocks.toLocaleString()} ครั้ง
            </div>
            <div className="text-[11px] text-base-content/65">
              มีลูกตามจริง {active.watchTotalPos.toLocaleString()} · ไม่มี {active.totalNegative.toLocaleString()}
            </div>
          </div>

          <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
            <div className="text-base-content/70">ลูกอาฟเตอร์ช็อก M4+ รวมทั้งหมด</div>
            <div className="font-data text-xl font-bold text-base-content mt-0.5">
              {active.totalChildrenM4.toLocaleString()} ลูก
            </div>
            <div className="text-[11px] text-base-content/65">
              โหมดเงียบจับทัน {active.watchChildrenCovered.toLocaleString()} · หลุด {active.watchChildrenMissed} ลูก
            </div>
          </div>

          <div className="rounded-box bg-primary/[0.06] border border-primary/25 p-3">
            <div className="text-base-content/70">ส่งเสียงเตือนจริงทั้งหมด</div>
            <div className="font-data text-xl font-bold text-primary mt-0.5">
              {active.elevAlertsTotal.toLocaleString()} ครั้ง
            </div>
            <div className="text-[11px] text-base-content/70">
              เกิดจริง <strong className="text-base-content">{active.elevCaught}</strong> ({active.elevPrecAfter.toFixed(1)}%) · ดังฟรี <strong className="text-warning">{active.fpAfter}</strong>
            </div>
          </div>

          <div className="rounded-box bg-warning/[0.06] border border-warning/30 p-3">
            <div className="text-base-content/70">เหตุที่มีลูกตามแต่ไม่ได้เปิดเสียง</div>
            <div className="font-data text-xl font-bold text-base-content mt-0.5">
              {active.elevMissed.toLocaleString()} ครั้ง
            </div>
            <div className="text-[11px] text-base-content/70">
              จับได้ด้วยเสียง {active.elevRecallAfter.toFixed(1)}% · โหมดเงียบพลาดแค่ {active.watchMissed} ครั้ง
            </div>
          </div>
        </div>

        {/* Full Per-Magnitude Table in Plain Thai */}
        <div className="space-y-2">
          <h4 className="font-semibold text-xs sm:text-sm text-base-content">
            รายละเอียดครบทุกช่วงขนาดแผ่นดินไหว ({active.spanLabel})
          </h4>
          <div className="overflow-x-auto">
            <table className="table table-xs border border-base-300 text-right font-data">
              <thead>
                <tr className="bg-base-200/70 font-sans">
                  <th className="text-left">ขนาด</th>
                  <th>ทั้งหมด</th>
                  <th>มีลูกตาม</th>
                  <th>จับได้</th>
                  <th>แม่นเมื่อดัง</th>
                  <th>ดังฟรี</th>
                  <th>เงียบไว้</th>
                  <th>ลูกหลงหลุด</th>
                </tr>
              </thead>
              <tbody>
                {active.magBins
                  .slice()
                  .reverse()
                  .map((b) => (
                    <tr key={b.label}>
                      <td className="text-left font-sans font-medium whitespace-nowrap">{b.label}</td>
                      <td>{b.n.toLocaleString()}</td>
                      <td>{b.totalPos.toLocaleString()}</td>
                      <td className="font-semibold text-primary whitespace-nowrap">
                        {b.caught}/{b.totalPos} ({b.recall.toFixed(0)}%)
                      </td>
                      <td className="font-semibold">{b.precision.toFixed(1)}%</td>
                      <td className="text-warning font-semibold">{b.fp}</td>
                      <td>{b.fn}</td>
                      <td className="whitespace-nowrap">
                        {b.missedChildren}/{b.totalChildren.toLocaleString()}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Full 10-Year Table (2017-2026) */}
        <div className="space-y-2">
          <h4 className="font-semibold text-xs sm:text-sm text-base-content">
            ผลทดสอบจริงครบทั้ง 10 ปี แยกรายปี (2017–2026)
          </h4>
          <div className="overflow-x-auto">
            <table className="table table-xs table-zebra border border-base-300 text-right font-data">
              <thead>
                <tr className="bg-base-200/70 font-sans">
                  <th className="text-left">ปี</th>
                  <th>เหตุ</th>
                  <th>มีลูกตาม</th>
                  <th>เงียบจับได้</th>
                  <th>เสียงจับได้</th>
                  <th>แม่น (เดิม→ใหม่)</th>
                  <th>ดังฟรี (เดิม→ใหม่)</th>
                </tr>
              </thead>
              <tbody>
                {TEN_YEAR_YEARLY.map((y) => (
                  <tr key={y.year}>
                    <td className="text-left font-semibold">{y.year}</td>
                    <td>{y.n}</td>
                    <td>{y.pos}</td>
                    <td className="font-semibold text-warning">{y.watchRec.toFixed(1)}%</td>
                    <td className="whitespace-nowrap">
                      {y.tpAfter}/{y.pos} ({y.recAfter.toFixed(0)}%)
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="text-base-content/55">{y.precBefore.toFixed(1)}%</span>→
                      <strong className="text-primary">{y.precAfter.toFixed(1)}%</strong>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="text-base-content/55">{y.fpBefore}</span>→
                      <strong className="text-base-content">{y.fpAfter}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Real Measured System Speed & Feed Latency */}
        <div className="space-y-2">
          <h4 className="font-semibold text-xs sm:text-sm text-base-content">
            เวลาทำงานจริงของระบบในแต่ละขั้นตอน (วัดจากการทำงานออนไลน์จริง)
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-data">
            <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
              <div className="font-sans text-base-content/70">ฟีดต้นทาง EMSC → ระบบเรา</div>
              <div className="text-lg font-bold text-base-content mt-0.5">~8.2 นาที</div>
              <div className="font-sans text-[11px] text-base-content/65">เร็วสุด 2.8 / ช้าสุด 13.5 นาที</div>
            </div>
            <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
              <div className="font-sans text-base-content/70">ฟีดกรมอุตุฯ (TMD) → ระบบเรา</div>
              <div className="text-lg font-bold text-base-content mt-0.5">~7.4 นาที</div>
              <div className="font-sans text-[11px] text-base-content/65">ประกาศ 6.3 + ระบบรับ 1.1 นาที</div>
            </div>
            <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
              <div className="font-sans text-base-content/70">เซิร์ฟเวอร์หลังบ้านของเรา</div>
              <div className="text-lg font-bold text-primary mt-0.5">~17 วินาที</div>
              <div className="font-sans text-[11px] text-base-content/65">เช็กฟีดทุก 60 วิ · เสถียร 99.0%</div>
            </div>
            <div className="rounded-box bg-base-200/50 border border-base-300 p-3">
              <div className="font-sans text-base-content/70">ส่งถึงกล่องแจ้งเตือน (ESP32)</div>
              <div className="text-lg font-bold text-primary mt-0.5">~20 วินาที</div>
              <div className="font-sans text-[11px] text-base-content/65">ดึงทุก 15 วิ + เผื่อเน็ต 5 วิ</div>
            </div>
          </div>
        </div>
      </section>

      {/* Simple honesty note */}
      <div className="bg-base-100 border border-base-300 rounded-box px-4 py-3 text-xs text-base-content/75 flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong>ความตรงไปตรงมาของตัวเลข %:</strong> ตัวเลขเปอร์เซ็นต์ที่แสดงบนหน้าจอมีความคลาดเคลื่อนเฉลี่ยเพียง{' '}
          <strong className="font-data text-base-content">±{active.ecePct.toFixed(2)}%</strong>{' '}
          (เช่น ถ้าระบบบอกว่าโอกาส 30% ในอดีตเกิดจริงประมาณ 29%–31%) อย่างไรก็ตาม ระบบนี้เป็นการประเมินความเสี่ยง{' '}
          <em>หลังเกิดเหตุ</em> ไม่ใช่การทำนายแผ่นดินไหวล่วงหน้า
        </p>
      </div>

      {/* 3. Progressive Disclosure: Deep Academic & Researcher Tables (Hidden by default) */}
      <details className="group bg-base-100 border border-base-300 rounded-box">
        <summary className="cursor-pointer select-none px-5 py-4 flex flex-wrap items-center justify-between gap-2 list-none">
          <div>
            <span className="font-semibold text-sm sm:text-base text-base-content">
              ดูตารางผลทดสอบเชิงลึก (สำหรับผู้สนใจ / นักวิจัย)
            </span>
            <span className="block text-xs text-base-content/65 mt-0.5">
              ค่า TN / TP / FP / FN, Brier Score, ECE, จำลองความล่าช้าฟีด และผลแยก 9 รอบประเมิน
            </span>
          </div>
          <ChevronDown className="w-4 h-4 text-base-content/70 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="px-5 pb-5 pt-4 border-t border-base-300 space-y-5 text-sm">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold">
                LogReg-55 + Spatial ETAS + b-positive ({report.start} ถึงก่อน {report.endExclusive} UTC)
              </h4>
              <p className="text-xs text-base-content/70">
                {report.n.toLocaleString()} ลำดับ · {comparison.rf.rounds.length} รอบตั้งแต่ 1 นาทีถึง 24 ชม.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="flex gap-2 items-center text-xs">
                วิธีทดสอบ
                <select
                  className="select select-sm w-44"
                  value={mode}
                  onChange={(e) => setMode(e.target.value === 'fixed' ? 'fixed' : 'walk')}
                >
                  <option value="walk">ฝึกใหม่ทุก 3 เดือน</option>
                  <option value="fixed">ฝึกครั้งเดียว</option>
                </select>
              </label>
              <label className="flex gap-2 items-center text-xs">
                ความล่าช้าฟีด
                <select
                  className="select select-sm w-28"
                  value={delay}
                  onChange={(e) => setDelay(Number(e.target.value))}
                >
                  {Object.keys(comparison.rf.delays).map((d) => (
                    <option key={d} value={d}>
                      {d} นาที
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3" aria-live="polite">
            {[
              ['พลาดรายลูก (เป้า ≤5%)', pct2(miss), `${r.missed} จาก ${r.events.toLocaleString()} ลูก M≥4`, miss > 0.05],
              ['พลาดรายลำดับ (เป้า ≤5%)', pct2(seqMiss), `${fn} จาก ${tp + fn} ลำดับที่มีเหตุ`, seqMiss > 0.05],
              ['ความคลาด % (ECE ≤5%)', pct2(meanEce), `เฉลี่ยทั้ง ${comparison.rf.rounds.length} รอบประเมิน`, meanEce > 0.05],
              ['เฝ้าแล้วไม่พบเหตุระหว่างเฝ้า', pct2(r.watchedNoHit / Math.max(1, r.watched)), `${r.watchedNoHit} จาก ${r.watched} ลำดับที่เฝ้า`, true],
            ].map(([label, value, note, warn]) => (
              <div key={String(label)} className="rounded-box bg-base-200/60 p-3">
                <div className="text-xs">{label}</div>
                <div className={`font-data text-xl font-semibold ${warn ? 'text-base-content' : 'text-primary'}`}>
                  {value}
                </div>
                <div className="text-xs text-base-content/75">{note}</div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="table table-sm text-right font-data">
              <thead>
                <tr>
                  <th className="text-left">สรุป 48 ชม. นับหนึ่งครั้งต่อลำดับ (Raw Model ก่อน Policy V8)</th>
                  {heading('เฝ้าทัน / ที่เฝ้า')}
                </tr>
              </thead>
              <tbody>
                {(['rf', 'xgb', 'lgb'] as const).map((key) => {
                  const result = comparison[key].delays[delay];
                  return (
                    <tr key={key} className={key === 'rf' ? 'bg-primary/10' : ''}>
                      <td className="text-left font-sans">
                        {names[key]} · ช้า {delay} นาที
                      </td>
                      <Cells counts={result.confusion} watched={result.watched} />
                    </tr>
                  );
                })}
                <tr>
                  <td className="text-left font-sans">LogReg-55 ระดับสูง (ไม่ Latch) · 0 นาที</td>
                  <Cells counts={comparison.rf.elevated.confusion} watched={comparison.rf.elevated.watched} />
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <h4 className="font-semibold text-sm">ผลรายรอบ (M≥4 ภายใน 48 ชม. หลังเหตุหลัก)</h4>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="โมเดลสำหรับดูผลรายรอบ"
                className="select select-sm w-60"
                value={detail}
                onChange={(e) => setDetail(e.target.value as typeof detail)}
              >
                {Object.entries(names).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <div className="join">
                {(['watch', 'elevated'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={t === tier}
                    className={`join-item btn btn-sm ${t === tier ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setTier(t)}
                  >
                    {t === 'watch' ? 'เฝ้าเงียบขึ้นไป' : 'ระดับสูงเท่านั้น'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="table table-sm table-zebra text-right font-data">
              <thead>
                <tr>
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
                      <td className="text-left whitespace-nowrap">{timeLabel(row.minute / 60)}</td>
                      <td>{cutoff >= 1 ? 'ปิด' : pct2(cutoff)}</td>
                      <Cells counts={row[tier]} />
                      <td>{row.brier.toFixed(4)}</td>
                      <td>{row.ece != null ? pct2(row.ece) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-base-content/70">
            TN ไม่มีเหตุและไม่เฝ้า · TP มีเหตุและเฝ้า · FP เฝ้าเกิน · FN พลาด · ECE ความคลาดเคลื่อนเฉลี่ยของความน่าจะเป็นเทียบผลจริง
          </p>
        </div>
      </details>
    </div>
  );
}
