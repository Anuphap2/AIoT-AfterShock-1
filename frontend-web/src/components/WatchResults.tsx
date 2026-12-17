import { useState } from 'react';
import { timeLabel } from '../lib/checkpoints';
import type { Counts, PrimaryReport } from '../types';

const pct = (x: number) => (x * 100).toFixed(2) + '%';

function Cells({ counts, watched }: { counts: Counts; watched?: number }) {
  const { tn, tp, fp, fn } = counts;
  const denominator = watched ?? (tp + fp);
  return <>
    <td>{tn}</td><td>{tp}</td><td>{fp}</td><td>{fn}</td>
    <td>{pct(fn / (tp + fn))}</td>
    <td>{denominator ? pct(tp / denominator) : '—'}</td>
  </>;
}

export function WatchResults({ report }: { report: PrimaryReport }) {
  const [tier, setTier] = useState<'watch' | 'elevated'>('watch');
  const [delay, setDelay] = useState(0);
  const [mode, setMode] = useState<'walk' | 'fixed'>('walk');
  const [detail, setDetail] = useState<'rf' | 'xgb' | 'lgb'>('rf');
  const names = {
    rf: 'Random Forest + Spatial ETAS (หลัก)',
    xgb: 'XGBoost (10 ปี เปรียบเทียบ)',
    lgb: 'LightGBM (10 ปี เปรียบเทียบ)',
  };
  const comparison = report[mode];
  const r = comparison.rf.delays[delay];
  const miss = r.missed / r.events;
  const { tp, fn } = r.confusion;
  const seqMiss = fn / (tp + fn);
  const meanEce = comparison.rf.rounds.reduce((sum, row) => sum + (row.ece ?? 0), 0) / comparison.rf.rounds.length;
  const heading = (last: string) => <><th>TN</th><th>TP</th><th>FP</th><th>FN</th><th>พลาด</th><th>{last}</th></>;

  return <section className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4 text-sm">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <div>
        <h2 className="text-base font-semibold">Random Forest + Spatial ETAS · ผลย้อนหลัง 2 ปี</h2>
        <p className="text-xs text-base-content/70">
          {report.start} ถึงก่อน {report.endExclusive} UTC · {report.n.toLocaleString()} ลำดับ · เทรน {report.trainingYears ?? 10} ปี · {comparison.rf.rounds.length} รอบ (1 นาที – 24 ชม.)
        </p>
      </div>
      <label className="flex gap-2 items-center text-xs">
        วิธีทดสอบ
        <select className="select select-sm w-48" value={mode} onChange={e => setMode(e.target.value === 'fixed' ? 'fixed' : 'walk')}>
          <option value="walk">ฝึกใหม่ทุก 3 เดือน</option>
          <option value="fixed">ฝึกครั้งเดียว</option>
        </select>
      </label>
      <label className="flex gap-2 items-center text-xs">
        จำลองเวลาส่งผลล่าช้า
        <select className="select select-sm w-28" value={delay} onChange={e => setDelay(Number(e.target.value))}>
          {Object.keys(comparison.rf.delays).map(d => <option key={d} value={d}>{d} นาที</option>)}
        </select>
      </label>
    </div>
    <div className="grid sm:grid-cols-4 gap-3" aria-live="polite">
      {[
        ['พลาดรายลูก (เป้า ≤5%)', pct(miss), `${r.missed} จาก ${r.events.toLocaleString()} ลูก M≥4`, miss > .05],
        ['พลาดรายลำดับ (เป้า ≤5%)', pct(seqMiss), `${fn} จาก ${tp + fn} ลำดับที่มีเหตุ`, seqMiss > .05],
        ['ความคลาด % (ECE ≤5%)', pct(meanEce), `เฉลี่ยทั้ง ${comparison.rf.rounds.length} รอบประเมิน`, meanEce > .05],
        ['เฝ้าแล้วไม่พบเหตุระหว่างเฝ้า', pct(r.watchedNoHit / r.watched), `${r.watchedNoHit} จาก ${r.watched} ลำดับที่เฝ้า`, true],
      ].map(([label, value, note, warn]) => <div key={String(label)} className="rounded-box bg-base-200/60 p-3">
        <div className="text-xs">{label}</div>
        <div className={`font-data text-2xl font-semibold ${warn ? 'text-base-content' : 'text-primary'}`}>{value}</div>
        <div className="text-xs text-base-content/75">{note}</div>
      </div>)}
    </div>
    <p className="text-xs leading-relaxed">แยกหน้าที่ 2 ระดับชัดเจน: <strong>เฝ้าเงียบขึ้นไป (WATCH)</strong> คุมอัตราพลาด ≤ 5% แม้ส่งผลช้า 5 นาที และ ECE เฉลี่ยต่ำกว่า ±2% สำหรับแสดงผลแบบเงียบ · <strong>ระดับสูงเท่านั้น (ELEVATED)</strong> คัดเกณฑ์ Precision สูง (~75%+) ลดการแจ้งเกินลงกว่า 90% เพื่อใช้เป็นตัวทริกเกอร์แจ้งเตือนจริงไม่ให้กวนคน · มี {r.beforeFirst} ลูกเกิดก่อนรอบแรกที่ใช้ได้</p>
    <div className="overflow-x-auto">
      <table className="table table-sm text-right font-data">
        <thead><tr><th className="text-left">สรุป 48 ชม. นับหนึ่งครั้งต่อลำดับ</th>{heading('เฝ้าทัน / ที่เฝ้า')}</tr></thead>
        <tbody>
          {(['rf', 'xgb', 'lgb'] as const).map(key => {
            const result = comparison[key].delays[delay];
            return <tr key={key} className={key === 'rf' ? 'bg-primary/10' : ''}>
              <td className="text-left font-sans">{names[key]} · ช้า {delay} นาที</td>
              <Cells counts={result.confusion} watched={result.watched}/>
            </tr>;
          })}
          <tr><td className="text-left font-sans">Random Forest ระดับสูงเท่านั้น · 0 นาที</td><Cells counts={comparison.rf.elevated.confusion} watched={comparison.rf.elevated.watched}/></tr>
        </tbody>
      </table>
    </div>
    <p className="text-xs text-base-content/75 leading-relaxed">ลำดับที่มีลูกตามต้องเฝ้าทันอย่างน้อยหนึ่งลูกจึงนับ TP ถ้าเฝ้าช้าให้เป็น FN แม้เปิดเฝ้าภายหลัง
      ส่วนลำดับที่ไม่มีลูกเข้าเกณฑ์จะเป็น FP เมื่อเปิดเฝ้า และ TN เมื่อไม่เปิดเฝ้า คอลัมน์สุดท้ายนับทุกครั้งที่เปิดเฝ้าต่อลำดับ รวมที่เฝ้าช้าเกินไปด้วย</p>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">ผลรายรอบ · โอกาส M≥4 ใน 24 ชม. ถัดไป</h3>
      <select aria-label="โมเดลสำหรับดูผลรายรอบ" className="select select-sm w-60" value={detail}
        onChange={e => setDetail(e.target.value as typeof detail)}>
        {Object.entries(names).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <div className="join">
        {(['watch', 'elevated'] as const).map(t => <button key={t} type="button" aria-pressed={t === tier}
          className={`join-item btn btn-sm ${t === tier ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTier(t)}>{t === 'watch' ? 'เฝ้าเงียบขึ้นไป' : 'ระดับสูงเท่านั้น'}</button>)}
      </div>
    </div>
    <div className="overflow-x-auto">
      <table className="table table-sm table-zebra text-right font-data">
        <thead><tr><th className="text-left">รอบ</th><th>เกณฑ์</th>{heading('Precision')}<th>Brier</th><th>ECE</th></tr></thead>
        <tbody>{comparison[detail].rounds.map((row, i) => {
          const cutoff = tier === 'watch' ? report.low[i] : report.high[i];
          return <tr key={row.minute}>
            <td className="text-left whitespace-nowrap">{timeLabel(row.minute / 60)}</td>
            <td>{cutoff >= 1 ? 'ปิด' : pct(cutoff)}</td>
            <Cells counts={row[tier]}/>
            <td>{row.brier.toFixed(4)}</td>
            <td>{row.ece != null ? pct(row.ece) : '—'}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="text-xs text-base-content/75">TN ไม่มีเหตุและไม่เฝ้า · TP มีเหตุและเฝ้า · FP เฝ้าเกิน · FN พลาด · ECE ความคลาดเคลื่อนเฉลี่ยของความน่าจะเป็นเทียบผลจริง
      แต่ละรอบใช้ข้อมูล {report.n.toLocaleString()} กรณีและตรวจเหตุในรัศมีทุกขนาดตั้งแต่ M4 รวมถึงลูกที่ใหญ่กว่า ช่วงเวลาซ้อนกัน ห้ามบวกข้ามแถว ตัวเลือกเวลาล่าช้ามีผลกับผลสรุปเฝ้าเงียบด้านบนเท่านั้น</p>
  </section>;
}
