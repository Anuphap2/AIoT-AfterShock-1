import { useI18n } from '../lib/i18n';
import type { SiteAlertReport } from '../types';

const share = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : '–');

/** Would the alert have been worth hearing at the user's location? V8 versus the site policy. */
export function SiteAlertResults({ report }: { report: SiteAlertReport }) {
  const { pick } = useI18n();
  const { v8Timely, test, delayMinutes, testPeriod } = report;
  const thaiSequences = test.thailand.site.feltSequences;
  const areas = [
    ['thailand', pick('ไทย', 'Thailand', '泰国')],
    ['asean', pick('อาเซียน (รวมไทย)', 'ASEAN (incl. Thailand)', '东盟（含泰国）')],
  ] as const;
  const policies = [
    ['v8', pick('เกณฑ์เดิม (300 กม.)', 'Previous rule (300 km)', '旧标准（300 公里）')],
    ['site', pick('เกณฑ์ใหม่ (กำลังทดลอง)', 'New policy (on trial)', '新标准（试运行）')],
  ] as const;
  return (
    <section className="obs-panel overflow-hidden">
      <div className="px-5 py-3.5 border-b border-base-300">
        <h3 className="font-bold text-base text-base-content">
          {pick('เสียงเตือนอาฟเตอร์ช็อกคุ้มที่จะได้ยินไหม', 'Were aftershock alarms worth hearing?', '余震警报是否值得响起？')}
        </h3>
        <p className="text-xs text-secondary-ink mt-1">
          {pick(
            `เกณฑ์เดิมก่อน 28 ธ.ค. 2026 เตือน ${v8Timely.alarms} ครั้ง มีอาฟเตอร์ช็อกขนาด 4 ขึ้นไปตามมาหลังเสียงเตือนจริง ${v8Timely.followed} ครั้ง (${share(v8Timely.followed, v8Timely.alarms)}) แต่ไม่ได้แปลว่าผู้ใช้จะรู้สึก ตารางนี้จึงวัดที่จุดของผู้ใช้ ตอนนี้เสียงดังเฉพาะจุดที่เหตุหลักสั่นชัด (MMI 4+) ซึ่งยังไม่อยู่ในตารางนี้`,
            `The rule used before 28 Dec 2026 raised ${v8Timely.alarms} alarms; an M4+ aftershock followed ${v8Timely.followed} of them (${share(v8Timely.followed, v8Timely.alarms)}), but that does not mean anyone felt it, so this table measures shaking at the user’s location. Alarms now sound only where the mainshock was clearly felt (MMI 4+); that rule is not in this table yet.`,
            `2026 年 12 月 28 日之前的旧标准共报警 ${v8Timely.alarms} 次，其中 ${v8Timely.followed} 次（${share(v8Timely.followed, v8Timely.alarms)}）之后发生 4 级以上余震，但这并不代表用户有感，因此下表按用户所在地点衡量。现在仅在主震明显有感（MMI 4+）的地点鸣响，该规则尚未列入此表。`
          )}
        </p>
      </div>
      <div className="overflow-x-auto thin-scroll" tabIndex={0} role="region" aria-label={pick('ตารางข้อมูล', 'Data table', '数据表')}>
        <table className="table table-sm font-data">
          <thead>
            <tr className="bg-base-200/60 font-sans text-xs">
              <th>{pick('พื้นที่ · เกณฑ์', 'Area · policy', '地区 · 标准')}</th>
              <th className="text-right">{pick('เสียงดังต่อจุดต่อปี', 'Alarms per site per year', '每点每年警报')}</th>
              <th className="text-right">{pick('ตามด้วยแรงสั่นที่รู้สึกได้ (ระดับ 3+)', 'Followed by felt shaking (MMI 3+)', '随后有感（3 度以上）')}</th>
              <th className="text-right">{pick('แรงสั่นระดับ 4+ ที่เตือนไม่ทัน', 'MMI 4+ shaking missed', '漏报 4 度以上震动')}</th>
            </tr>
          </thead>
          <tbody>
            {areas.flatMap(([area, areaName]) => policies.map(([policy, policyName]) => {
              const r = test[area][policy];
              return (
                <tr key={area + policy}>
                  <td className="font-sans">{areaName} · {policyName}</td>
                  <td className="text-right tabular-nums">{r.alarmsPerSiteYear.toFixed(2)}</td>
                  <td className="text-right tabular-nums">{r.alarmsFollowedByMmi3}/{r.alarms} ({share(r.alarmsFollowedByMmi3, r.alarms)})</td>
                  <td className="text-right tabular-nums">
                    {r.eventsMmi4 ? `${r.missedMmi4}/${r.eventsMmi4}` : pick('ไม่มีเหตุ', 'none occurred', '无此类事件')}
                  </td>
                </tr>
              );
            }))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-xs text-secondary-ink border-t border-base-300">
        {pick(
          `ทดสอบย้อนหลัง ${testPeriod.years.toFixed(1)} ปี สมมติข้อมูลช้า ${delayMinutes} นาที · แรงสั่นคำนวณจากสูตร ไม่ใช่ค่าที่วัดจริง · แรงสั่นที่รู้สึกได้ในไทยทั้งหมดมาจากแผ่นดินไหวเพียง ${thaiSequences} ชุด และไม่มีอาฟเตอร์ช็อกระดับ 4 ในช่วงนี้ จึงยังสรุปความสามารถจับเหตุแรงในไทยไม่ได้`,
          `${testPeriod.years.toFixed(1)}-year back-test assuming data arrives ${delayMinutes} minutes late. Shaking is modelled, not measured. All felt shaking in Thailand came from only ${thaiSequences} earthquake sequence(s). No aftershock reached MMI 4 in Thailand in this period, so detection of strong shaking there is unproven.`,
          `回测 ${testPeriod.years.toFixed(1)} 年，假设数据延迟 ${delayMinutes} 分钟。震动为模型计算值，并非实测。泰国的有感震动仅来自 ${thaiSequences} 组地震序列。此期间泰国没有达到 4 度的余震，因此尚无法证明当地强震检出能力。`
        )}
      </p>
    </section>
  );
}
