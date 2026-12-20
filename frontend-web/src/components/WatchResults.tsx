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
import { AlertCircle, BellRing, CheckCircle2, ChevronDown, Clock, Radio, Waves } from 'lucide-react';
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
  watchTN: 1210,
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
  elevChildrenCovered: 3387,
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'จับตาดูเงียบ ๆ ไม่เปิดเสียง',
      outcome: 'correct_quiet',
      outcomeLabel: 'เงียบถูกต้อง',
    },
    {
      id: 'us6000sasz',
      date: '22 ก.พ. 2026',
      title: 'โกตาเบลุด, มาเลเซีย (เหตุลึกมาก)',
      mag: 7.1,
      depthKm: 629,
      actualAftershocks: 0,
      predictedPct: 59.0,
      systemAction: 'เปิดเสียงเตือนที่นาทีที่ 3 (ไม่มีลูกตาม)',
      outcome: 'false_alarm',
      outcomeLabel: 'เตือนพลาด',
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
  watchTN: 142,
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
  elevChildrenCovered: 927,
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'เปิดเสียงเตือนตั้งแต่นาทีแรก',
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
      systemAction: 'จับตาดูเงียบ ๆ ไม่เปิดเสียง',
      outcome: 'correct_quiet',
      outcomeLabel: 'เงียบถูกต้อง',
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
  const [caseFilter, setCaseFilter] = useState<'all' | 'hit' | 'correct_quiet' | 'false_alarm'>('all');
  const [tier, setTier] = useState<'watch' | 'elevated'>('watch');
  const [delay, setDelay] = useState(0);
  const [mode, setMode] = useState<'walk' | 'fixed'>('walk');
  const [detail, setDetail] = useState<'rf' | 'xgb' | 'lgb'>('rf');

  const active = windowSpan === '10y' ? TEN_YEAR_SUMMARY : TWO_YEAR_SUMMARY;

  // Exact disjoint breakdown that sums to 100% of totalMainshocks
  const posRed = active.elevCaught;
  const posYellowOnly = active.watchCaught - active.elevCaught;
  const posMissed = active.watchMissed;
  const negGreen = active.watchTN;
  const negYellowOnly = active.watchFP - active.fpAfter;
  const negRed = active.fpAfter;
  const negQuietPct = ((active.totalNegative - active.fpAfter) / active.totalNegative) * 100;
  const fpDropPct = Math.round(((active.fpBefore - active.fpAfter) / active.fpBefore) * 100);

  const filteredCases =
    caseFilter === 'all' ? active.cases : active.cases.filter((c) => c.outcome === caseFilter);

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

  const byMagChart = {
    labels: active.magBins.map((b) => b.label),
    datasets: [
      {
        label: 'เปิดเสียงแล้วเกิดจริง (%)',
        data: active.magBins.map((b) => b.precision),
        backgroundColor: '#0f5c63',
        borderRadius: 4,
      },
      {
        label: 'เหตุที่เกิดจริงแล้วเปิดเสียงทัน (%)',
        data: active.magBins.map((b) => b.recall),
        backgroundColor: '#d97706',
        borderRadius: 4,
      },
    ],
  };

  const yearlyTrendChart = {
    labels: TEN_YEAR_YEARLY.map((y) => y.year),
    datasets: [
      {
        label: 'โหมดเงียบจับทัน (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.watchRec),
        borderColor: '#d97706',
        backgroundColor: '#d97706',
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'เปิดเสียงแล้วเกิดจริง — แบบใหม่ (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.precAfter),
        borderColor: '#0f5c63',
        backgroundColor: '#0f5c63',
        tension: 0.25,
        pointRadius: 3,
      },
      {
        label: 'เปิดเสียงแล้วเกิดจริง — แบบเดิม (%)',
        data: TEN_YEAR_YEARLY.map((y) => y.precBefore),
        borderColor: '#94a3b8',
        backgroundColor: '#94a3b8',
        borderDash: [5, 5],
        tension: 0.25,
        pointRadius: 2,
      },
    ],
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: 10-Second Verdict + Full Visual Outcome Breakdown */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-xl sm:text-2xl font-bold text-base-content">
              ผลทดสอบย้อนหลังกับแผ่นดินไหวจริง
            </h2>
            <p className="text-sm text-base-content/75 leading-relaxed">
              ทดสอบกับแผ่นดินไหวในอาเซียน{' '}
              <strong className="text-base-content">{active.spanLabel}</strong> ทั้งหมด{' '}
              <strong className="font-data text-base-content">
                {active.totalMainshocks.toLocaleString()} ครั้ง
              </strong>{' '}
              โดยฝึกจากข้อมูลอดีตแล้วทดสอบทีละปี ไม่แอบดูเฉลยล่วงหน้า
            </p>
          </div>

          <div
            className="join border border-base-300 rounded-box shrink-0"
            role="group"
            aria-label="เลือกช่วงเวลาทดสอบ"
          >
            <button
              type="button"
              onClick={() => setWindowSpan('10y')}
              aria-pressed={windowSpan === '10y'}
              className={`btn btn-sm join-item min-h-[40px] ${
                windowSpan === '10y' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              10 ปี (5,158 เหตุ)
            </button>
            <button
              type="button"
              onClick={() => setWindowSpan('2y')}
              aria-pressed={windowSpan === '2y'}
              className={`btn btn-sm join-item min-h-[40px] ${
                windowSpan === '2y' ? 'btn-primary' : 'btn-ghost'
              }`}
            >
              2 ปีล่าสุด (1,120 เหตุ)
            </button>
          </div>
        </div>

        {/* 3 Clean Headline Metrics (no card clutter) */}
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-base-300 border-y border-base-300 py-4 gap-4 md:gap-0">
          <div className="md:pr-6 space-y-1">
            <div className="text-xs font-medium text-base-content/70">
              แผ่นดินไหวรุนแรง (ขนาด 6.1 ขึ้นไป)
            </div>
            <div className="font-data text-3xl font-bold text-success">
              {active.major61Caught}/{active.major61Total}{' '}
              <span className="text-xl">({active.major61RecallPct.toFixed(1)}%)</span>
            </div>
            <p className="text-xs text-base-content/70">
              {windowSpan === '10y'
                ? 'ขนาด 6.6+ จับได้ถึง 52 จาก 54 ครั้ง (96.3%)'
                : '2 ปีล่าสุดจับได้ครบทุกครั้ง · ดู 10 ปีจะมี 135 เหตุ'}
            </p>
          </div>

          <div className="pt-4 md:pt-0 md:px-6 space-y-1">
            <div className="text-xs font-medium text-base-content/70">
              เวลาเปิดเสียงเตือน แล้วเกิดอาฟเตอร์ช็อกจริง
            </div>
            <div className="font-data text-3xl font-bold text-primary">
              {active.elevPrecAfter.toFixed(1)}%
            </div>
            <p className="text-xs text-base-content/70">
              เปิดเสียง {active.elevAlertsTotal} ครั้ง · เกิดจริง {active.elevCaught} · ดังฟรี {active.fpAfter}{' '}
              (ลดลง {fpDropPct}% จาก {active.fpBefore})
            </p>
          </div>

          <div className="pt-4 md:pt-0 md:pl-6 space-y-1">
            <div className="text-xs font-medium text-base-content/70">
              โหมดจับตาดูเงียบ ๆ (ไฟเหลือง ไม่เปิดเสียง)
            </div>
            <div className="font-data text-3xl font-bold text-base-content">
              {active.watchRecallPct.toFixed(1)}%
            </div>
            <p className="text-xs text-base-content/70">
              จับทัน {active.watchCaught.toLocaleString()}/{active.watchTotalPos.toLocaleString()} เหตุ ·
              ครอบคลุมลูกอาฟเตอร์ช็อก {active.watchChildrenCovered.toLocaleString()}/
              {active.totalChildrenM4.toLocaleString()} ({active.watchChildCatchPct.toFixed(1)}%)
            </p>
          </div>
        </div>

        {/* Visual Proportion Bars — ALL 5,158 (or 1,120) outcomes explained at one glance */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-base-content">
              แยกให้เห็นครบทั้ง {active.totalMainshocks.toLocaleString()} ครั้ง เกิดอะไรขึ้นบ้าง?
            </h3>
            <span className="text-xs text-base-content/65 font-data">
              ความคลาดเคลื่อนของเลข % เฉลี่ย ±{active.ecePct.toFixed(2)}%
            </span>
          </div>

          {/* Bar A: Events that ACTUALLY had aftershocks */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-base-content">
                กลุ่มที่ 1: เหตุที่มีอาฟเตอร์ช็อกตามมาจริง ({active.watchTotalPos.toLocaleString()} ครั้ง)
              </span>
              <span className="text-base-content/75 font-data">
                จับได้รวม {active.watchCaught.toLocaleString()} ({active.watchRecallPct.toFixed(1)}%) · หลุด {posMissed}
              </span>
            </div>
            <div
              className="w-full h-7 rounded-md overflow-hidden flex bg-base-200 border border-base-300 font-data text-[11px] font-semibold"
              role="img"
              aria-label={`เหตุที่มีอาฟเตอร์ช็อก ${active.watchTotalPos} ครั้ง: เปิดเสียงเตือน ${posRed}, จับตาเงียบ ${posYellowOnly}, หลุด ${posMissed}`}
            >
              <div
                className="bg-error text-error-content flex items-center justify-center px-1.5 truncate"
                style={{ width: `${(posRed / active.watchTotalPos) * 100}%` }}
                title={`เปิดเสียงเตือนทัน: ${posRed} ครั้ง (${((posRed / active.watchTotalPos) * 100).toFixed(1)}%)`}
              >
                เสียงเตือน {posRed}
              </div>
              <div
                className="bg-warning text-warning-content flex items-center justify-center px-1.5 truncate"
                style={{ width: `${(posYellowOnly / active.watchTotalPos) * 100}%` }}
                title={`จับตาดูเงียบ ๆ (ไฟเหลือง): ${posYellowOnly} ครั้ง (${((posYellowOnly / active.watchTotalPos) * 100).toFixed(1)}%)`}
              >
                จับตาเงียบ {posYellowOnly}
              </div>
              <div
                className="bg-base-300 text-base-content flex items-center justify-center px-1 truncate"
                style={{ width: `${Math.max(3, (posMissed / active.watchTotalPos) * 100)}%` }}
                title={`หลุดไม่เตือน: ${posMissed} ครั้ง`}
              >
                {posMissed}
              </div>
            </div>
            <p className="text-xs text-base-content/70">
              เปิดเสียงเตือนตรง <strong className="font-data text-base-content">{posRed}</strong> ครั้ง ·
              เฝ้าดูเงียบ ๆ (ไม่ได้เปิดเสียง) <strong className="font-data text-base-content">{posYellowOnly}</strong> ครั้ง ·
              หลุดทั้งสองระดับ <strong className="font-data text-base-content">{posMissed}</strong> ครั้ง
              (ลูกอาฟเตอร์ช็อกที่หลุดจากโหมดเสียง {active.elevChildrenMissed.toLocaleString()} ลูก / จากโหมดเงียบ {active.watchChildrenMissed} ลูก)
            </p>
          </div>

          {/* Bar B: Events that had NO aftershocks */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-base-content">
                กลุ่มที่ 2: เหตุที่ไม่มีอาฟเตอร์ช็อกตามมา ({active.totalNegative.toLocaleString()} ครั้ง)
              </span>
              <span className="text-base-content/75 font-data">
                ไม่ส่งเสียงรบกวน {(active.totalNegative - negRed).toLocaleString()} ({negQuietPct.toFixed(1)}%) · ดังฟรี {negRed}
              </span>
            </div>
            <div
              className="w-full h-7 rounded-md overflow-hidden flex bg-base-200 border border-base-300 font-data text-[11px] font-semibold"
              role="img"
              aria-label={`เหตุที่ไม่มีอาฟเตอร์ช็อก ${active.totalNegative} ครั้ง: ปกติ ${negGreen}, จับตาเงียบ ${negYellowOnly}, ดังฟรี ${negRed}`}
            >
              <div
                className="bg-success text-success-content flex items-center justify-center px-1.5 truncate"
                style={{ width: `${(negGreen / active.totalNegative) * 100}%` }}
                title={`สีเขียว ปกติ: ${negGreen} ครั้ง`}
              >
                ปกติ {negGreen.toLocaleString()}
              </div>
              <div
                className="bg-warning/75 text-warning-content flex items-center justify-center px-1.5 truncate"
                style={{ width: `${(negYellowOnly / active.totalNegative) * 100}%` }}
                title={`สีเหลือง จับตาเงียบ (ไม่ส่งเสียง): ${negYellowOnly} ครั้ง`}
              >
                จับตาเงียบ {negYellowOnly.toLocaleString()}
              </div>
              <div
                className="bg-error/85 text-error-content flex items-center justify-center px-1 truncate"
                style={{ width: `${Math.max(4, (negRed / active.totalNegative) * 100)}%` }}
                title={`สีแดง เตือนพลาด (ดังฟรี): ${negRed} ครั้ง`}
              >
                {negRed}
              </div>
            </div>
            <p className="text-xs text-base-content/70">
              สีเขียวปกติ <strong className="font-data text-base-content">{negGreen.toLocaleString()}</strong> ครั้ง ·
              สีเหลืองจับตาเงียบไม่เปิดเสียง <strong className="font-data text-base-content">{negYellowOnly.toLocaleString()}</strong> ครั้ง ·
              สีแดงดังฟรี <strong className="font-data text-error">{negRed}</strong> ครั้ง (จากเดิม {active.fpBefore} ครั้ง)
            </p>
          </div>

          {/* Compact 3-Color Meaning Legend */}
          <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 border-t border-base-300/70 text-xs text-base-content/75">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-success" aria-hidden="true" />
              <strong>สีเขียว (ปกติ):</strong> เสี่ยงต่ำ ใช้ชีวิตปกติ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-warning" aria-hidden="true" />
              <strong>สีเหลือง (จับตาเงียบ):</strong> ขึ้นบนเว็บ/ไฟเหลือง ไม่เปิดเสียง
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-error" aria-hidden="true" />
              <strong>สีแดง (เฝ้าระวังสูง):</strong> เปิดเสียงเตือน 1 ครั้งและติดตามต่อเนื่อง
            </span>
          </div>
        </div>
      </section>

      {/* SECTION 2: 2 Core Capabilities + Real End-to-End Speed */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-5">
        <h3 className="text-base sm:text-lg font-bold text-base-content">
          ระบบทำ 2 งานหลักอะไรบ้าง และทำงานเร็วจริงแค่ไหน?
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2 border-l-4 border-info pl-4">
            <div className="flex items-center gap-2 text-sm font-bold text-base-content">
              <Waves className="w-4 h-4 text-info shrink-0" />
              1. คำนวณเวลาคลื่นนำหน้า (P-wave) และคลื่นแรงสั่น (S-wave)
            </div>
            <p className="text-xs sm:text-sm text-base-content/80 leading-relaxed">
              คลื่น P มาถึงก่อนแต่สั่นเบา คลื่น S ตามมาทีหลังและทำให้ตึกสั่นแรง ระบบคำนวณส่วนต่าง{' '}
              <strong>S − P</strong> ให้คุณรู้ช่วงเวลาเตรียมตัว ณ จุดที่อยู่
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-data text-base-content pt-0.5">
              <span>
                คลื่น P: <strong className="text-info">คลาดเคลื่อน ±0.10 วิ</strong>
              </span>
              <span>
                คลื่น S: <strong className="text-error">คลาดเคลื่อน ±0.11 วิ</strong>
              </span>
              <span className="text-base-content/65 font-sans">(ตรวจเทียบ TauP 3,007 จุด)</span>
            </div>
            <p className="text-xs text-base-content/65">
              ข้อจำกัดจริง: ฟีดสาธารณะปัจจุบันรายงานช้าระดับนาที จึงใช้ประเมินผลกระทบและจำลองเหตุ
              การเตือนก่อนคลื่น S มาถึงจริงต้องต่อเซ็นเซอร์หน้างานในอนาคต
            </p>
          </div>

          <div className="space-y-2 border-l-4 border-primary pl-4">
            <div className="flex items-center gap-2 text-sm font-bold text-base-content">
              <Radio className="w-4 h-4 text-primary shrink-0" />
              2. พยากรณ์อาฟเตอร์ช็อก (Aftershock) ภายใน 48 ชั่วโมง
            </div>
            <p className="text-xs sm:text-sm text-base-content/80 leading-relaxed">
              หลังแผ่นดินไหวหลัก ระบบคำนวณโอกาสเกิดแรงสั่นตามมา (ขนาด 4.0+) และอัปเดตซ้ำอัตโนมัติ 9 รอบ
              เมื่อมีเหตุย่อยตามมา เพื่อแยกเหตุเงียบออกจากเหตุที่ต้องเปิดเสียงเตือน
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-data text-base-content pt-0.5">
              <span>
                ความตรงของเลข %: <strong className="text-primary">คลาดเฉลี่ย ±{active.ecePct.toFixed(2)}%</strong>
              </span>
              <span className="text-base-content/65 font-sans">รองรับ ESP32 · Discord · LINE</span>
            </div>
            <p className="text-xs text-base-content/65">
              ข้อจำกัดจริง: ระบบประเมินความเสี่ยง <em>หลังเกิดเหตุหลักแล้ว</em> ไม่ใช่การทำนายแผ่นดินไหวล่วงหน้า
            </p>
          </div>
        </div>

        {/* Clean 4-step measured real speed strip */}
        <div className="pt-4 border-t border-base-300 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-base-content/80">
            <Clock className="w-3.5 h-3.5 text-primary shrink-0" />
            เวลาทำงานจริงวัดจากระบบออนไลน์ (ต้นทาง → เว็บ → กล่อง ESP32)
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-box bg-base-200/50 px-3 py-2.5">
              <div className="text-base-content/65">ฟีดกรมอุตุฯ (TMD)</div>
              <div className="font-data text-base font-bold text-base-content mt-0.5">~7.4 นาที</div>
              <div className="text-[11px] text-base-content/65">ประกาศ 6.3 + รับเข้า 1.1 นาที</div>
            </div>
            <div className="rounded-box bg-base-200/50 px-3 py-2.5">
              <div className="text-base-content/65">ฟีดยุโรป (EMSC)</div>
              <div className="font-data text-base font-bold text-base-content mt-0.5">~8.2 นาที</div>
              <div className="text-[11px] text-base-content/65">เร็วสุด 2.8 · ช้าสุด 13.5 นาที</div>
            </div>
            <div className="rounded-box bg-primary/[0.06] px-3 py-2.5">
              <div className="text-base-content/70">เซิร์ฟเวอร์ประมวลผล</div>
              <div className="font-data text-base font-bold text-primary mt-0.5">~17 วินาที</div>
              <div className="text-[11px] text-base-content/65">ดึงทุก 60 วิ · เสถียร 99.0%</div>
            </div>
            <div className="rounded-box bg-primary/[0.06] px-3 py-2.5">
              <div className="text-base-content/70">ส่งถึงกล่อง ESP32</div>
              <div className="font-data text-base font-bold text-primary mt-0.5">~20 วินาที</div>
              <div className="text-[11px] text-base-content/65">เช็กทุก 15 วิ + เผื่อเน็ต 5 วิ</div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: Real Verified Earthquake Cases (Filterable & Scannable) */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-base-content">
              เหตุการณ์จริงที่ระบบเคยเจอ ({active.spanLabel})
            </h3>
            <p className="text-xs sm:text-sm text-base-content/70 mt-0.5">
              คัดมาให้ดูครบทั้งเคสใหญ่ที่จับได้ เคสที่เงียบได้ถูกต้อง และเคสที่เตือนพลาด
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="กรองตัวอย่างเหตุการณ์">
            {(
              [
                ['all', `ทั้งหมด (${active.cases.length})`],
                ['hit', `จับได้ตรง (${active.cases.filter((c) => c.outcome === 'hit').length})`],
                ['correct_quiet', `เงียบถูกต้อง (${active.cases.filter((c) => c.outcome === 'correct_quiet').length})`],
                ['false_alarm', `เตือนพลาด (${active.cases.filter((c) => c.outcome === 'false_alarm').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCaseFilter(key)}
                aria-pressed={caseFilter === key}
                className={`btn btn-xs min-h-[32px] ${
                  caseFilter === key ? 'btn-primary' : 'btn-ghost border border-base-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredCases.map((c) => {
            const badgeClass =
              c.outcome === 'hit'
                ? 'badge-success'
                : c.outcome === 'correct_quiet'
                  ? 'badge-info'
                  : 'badge-warning';
            const barClass =
              c.outcome === 'hit'
                ? 'bg-primary'
                : c.outcome === 'correct_quiet'
                  ? 'bg-info'
                  : 'bg-warning';
            return (
              <article
                key={c.id}
                className={`rounded-box border p-4 space-y-3 text-xs ${
                  c.outcome === 'false_alarm'
                    ? 'border-warning/50 bg-warning/[0.04]'
                    : 'border-base-300 bg-base-100'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-sm text-base-content truncate" title={c.title}>
                      {c.title}
                    </h4>
                    <div className="text-[11px] text-base-content/65 font-data mt-0.5">
                      {c.date} · M{c.mag.toFixed(1)} · ลึก {c.depthKm} กม.
                    </div>
                  </div>
                  <span className={`badge badge-sm shrink-0 font-medium ${badgeClass}`}>
                    {c.outcome === 'false_alarm' ? (
                      <AlertCircle className="w-3 h-3 mr-1" />
                    ) : c.outcome === 'hit' ? (
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                    ) : (
                      <BellRing className="w-3 h-3 mr-1" />
                    )}
                    {c.outcomeLabel}
                  </span>
                </div>

                {/* Probability bar + actual outcome side by side */}
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-[11px]">
                    <span className="text-base-content/70">
                      ระบบประเมิน{' '}
                      <strong className="font-data text-sm text-base-content">
                        {c.predictedPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span className="text-base-content/70">
                      เกิดจริง{' '}
                      <strong className="font-data text-sm text-base-content">
                        {c.actualAftershocks > 0 ? `${c.actualAftershocks} ครั้ง` : '0 ครั้ง'}
                      </strong>
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-base-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barClass}`}
                      style={{ width: `${Math.max(4, Math.min(100, c.predictedPct))}%` }}
                    />
                  </div>
                </div>

                <div className="text-xs text-base-content/80 pt-0.5">{c.systemAction}</div>
              </article>
            );
          })}
        </div>
      </section>

      {/* SECTION 4A: Paired Chart + Full Table — Breakdown by Earthquake Size */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-base-content">
            ความแม่นยำแยกตามขนาดแผ่นดินไหว ({active.spanLabel})
          </h3>
          <p className="text-xs sm:text-sm text-base-content/70 mt-0.5">
            เหตุขนาดเล็ก (4.8–5.2) มักไม่เกิดอาฟเตอร์ช็อก ระบบจึงเน้นไม่ให้ดังฟรี ส่วนเหตุขนาดใหญ่ (5.8 ขึ้นไป) ระบบจับได้เกือบครบ
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
          <div className="xl:col-span-4 min-w-0 h-64">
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

          <div className="xl:col-span-8 min-w-0 overflow-x-auto">
            <table className="table table-xs border border-base-300 text-right font-data">
              <thead>
                <tr className="bg-base-200/70 font-sans">
                  <th className="text-left">ขนาด</th>
                  <th>เหตุ</th>
                  <th>เกิดจริง</th>
                  <th>เปิดเสียงทัน</th>
                  <th>แม่น</th>
                  <th>ดังฟรี</th>
                  <th>เงียบไว้</th>
                  <th>ลูกที่หลุด</th>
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
      </section>

      {/* SECTION 4B: Paired Chart + Full Table — 10-Year Stability (2017–2026) */}
      <section className="bg-base-100 border border-base-300 rounded-box p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-base-content">
            ความสม่ำเสมอรายปีตลอด 10 ปี (2017–2026)
          </h3>
          <p className="text-xs sm:text-sm text-base-content/70 mt-0.5">
            เส้นสีเขียวเข้ม (ระบบใหม่) แม่นกว่าเส้นประ (แบบเดิม) แทบทุกปี และลดการเตือนพลาดลงได้ต่อเนื่อง
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
          <div className="xl:col-span-5 min-w-0 h-64">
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

          <div className="xl:col-span-7 min-w-0 overflow-x-auto">
            <table className="table table-xs table-zebra border border-base-300 text-right font-data">
              <thead>
                <tr className="bg-base-200/70 font-sans">
                  <th className="text-left">ปี</th>
                  <th>เหตุ</th>
                  <th>มีอาฟเตอร์ช็อก</th>
                  <th>โหมดเงียบจับทัน</th>
                  <th>เปิดเสียงทัน</th>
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
      </section>

      {/* SECTION 5: Researcher Deep-Dive Drawer (Collapsed by default) */}
      <details className="group bg-base-100 border border-base-300 rounded-box">
        <summary className="cursor-pointer select-none px-5 py-4 flex flex-wrap items-center justify-between gap-2 list-none">
          <div>
            <span className="font-semibold text-sm sm:text-base text-base-content">
              ข้อมูลเชิงลึกสำหรับนักวิจัยและกรรมการประเมิน
            </span>
            <span className="block text-xs text-base-content/65 mt-0.5">
              ตาราง TN / TP / FP / FN ดิบ, เปรียบเทียบ LogReg-55 vs XGBoost vs LightGBM, จำลองฟีดช้า และผล 9 รอบ (Brier / ECE)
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
