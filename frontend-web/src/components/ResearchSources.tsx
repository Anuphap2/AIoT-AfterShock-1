import { BookOpen, ChevronDown } from 'lucide-react';
import { MathTex } from './MathTex';
import { useI18n } from '../lib/i18n';

type Text = [th: string, en: string, zh: string];
type Paper = { cite: string; doi: string };
type Source = { title: Text; tex: string; plain: Text; numbers: Text; papers: Paper[] };

/** DOIs checked against Crossref on 2026-12-27. Keep the constants in step with backend-api. */
const SOURCES: Source[] = [
  {
    title: ['แรงสั่นที่จุดของคุณ (MMI)', 'Shaking at your location (MMI)', '您所在位置的震动（MMI）'],
    tex: String.raw`\mathrm{MMI} = 2.085 + 1.428M - 1.402\ln\sqrt{R^2 + R_m^2} + 0.078\ln\tfrac{R}{50}`,
    plain: [
      'แผ่นดินไหวยิ่งใหญ่ยิ่งสั่น ยิ่งไกลยิ่งเบา M คือขนาด R คือระยะตรงถึงจุดเกิดเหตุ (กม.) และ Rm = −0.209 + 2.042·e^(M−5) พจน์สุดท้ายใช้เมื่อ R เกิน 50 กม.',
      'Larger quakes shake more and shaking fades with distance. M is magnitude, R the straight-line distance (km), Rm = −0.209 + 2.042·e^(M−5). The last term applies beyond 50 km.',
      '震级越大震动越强，距离越远越弱。M 为震级，R 为震源距（公里），Rm = −0.209 + 2.042·e^(M−5)。最后一项仅用于 50 公里以外。',
    ],
    numbers: [
      'ตัวเลขทุกตัวในสูตรมาจากงานวิจัย ส่วนค่าปรับตามชนิดดิน (0.72) และค่าบวกแอ่งกรุงเทพฯ (+0.25) ทีมตั้งเอง ยังไม่ได้สอบเทียบกับสถานีวัดในไทย',
      'Every number in the formula is from the paper. The soil factor (0.72) and the Bangkok basin term (+0.25) were set by the team and are not calibrated against Thai stations.',
      '公式中的系数均来自论文。土壤系数（0.72）和曼谷盆地修正（+0.25）由团队设定，尚未用泰国台站校准。',
    ],
    papers: [
      { cite: 'Allen, Wald & Worden (2012), J. Seismology 16, 409–433', doi: '10.1007/s10950-012-9278-7' },
      { cite: 'Wald & Allen (2007), BSSA 97, 1379–1395 (Vs30)', doi: '10.1785/0120060267' },
    ],
  },
  {
    title: ['เวลาที่คลื่นมาถึง', 'Wave arrival time', '地震波到达时间'],
    tex: String.raw`t_P,\ t_S = \mathrm{AK135}(R_{\mathrm{epi}},\ \mathrm{depth})`,
    plain: [
      'เปิดตารางเวลาเดินทางของคลื่น P และ S ผ่านชั้นต่าง ๆ ของโลก ตามระยะทางและความลึก',
      'Looks up how long P and S waves take to cross the layers of the Earth for a given distance and depth.',
      '按距离与深度查表，得到 P 波和 S 波穿过地球各层所需时间。',
    ],
    numbers: [
      'ความเร็วคลื่นมาจากแบบจำลอง AK135 ที่ตีพิมพ์แล้ว ทีมสร้างตารางเอง และคลาดจากโปรแกรม TauP เฉลี่ยราว 0.1 วินาที',
      'Wave speeds come from the published AK135 model. The team built the table; it differs from TauP by about 0.1 s on average.',
      '波速来自已发表的 AK135 模型；查询表由团队生成，与 TauP 平均相差约 0.1 秒。',
    ],
    papers: [{ cite: 'Kennett, Engdahl & Buland (1995), Geophys. J. Int. 122, 108–124', doi: '10.1111/j.1365-246X.1995.tb03540.x' }],
  },
  {
    title: ['อาฟเตอร์ช็อกลดลงตามเวลา', 'Aftershocks fade with time', '余震随时间衰减'],
    tex: String.raw`\lambda(t) = \frac{10^{\,a + b(M_{\mathrm{main}} - m)}}{(t + c)^p}, \quad P = 1 - e^{-N}`,
    plain: [
      'หลังเหตุหลัก อาฟเตอร์ช็อกเกิดถี่ในช่วงแรกแล้วค่อย ๆ ลดลง เหตุหลักยิ่งใหญ่ยิ่งมีมาก N คือจำนวนที่คาดในช่วงเวลานั้น',
      'Aftershocks are frequent at first and then thin out. Larger mainshocks have more of them. N is the number expected in the window.',
      '主震后余震先密后疏，主震越大余震越多。N 为该时段的期望次数。',
    ],
    numbers: [
      'บนบกใช้ค่าเริ่มต้นตาม Reasenberg–Jones (a = −1.67, b = 0.91, p = 1.08, c = 0.05) เขตมุดตัวใช้ค่าที่ทีมปรับ (a = −2.15, p = 0.81) จากนั้นปรับ a ตามอาฟเตอร์ช็อกที่พบจริง',
      'Crustal defaults follow Reasenberg–Jones (a = −1.67, b = 0.91, p = 1.08, c = 0.05). Subduction zones use team-adjusted values (a = −2.15, p = 0.81). The value of a is then updated with the aftershocks observed.',
      '陆地默认值依据 Reasenberg–Jones（a = −1.67, b = 0.91, p = 1.08, c = 0.05）；俯冲带采用团队调整值（a = −2.15, p = 0.81）。之后按实际余震更新 a。',
    ],
    papers: [
      { cite: 'Reasenberg & Jones (1989), Science 243, 1173–1176', doi: '10.1126/science.243.4895.1173' },
      { cite: 'Utsu, Ogata & Matsu’ura (1995), J. Phys. Earth 43, 1–33', doi: '10.4294/jpe1952.43.1' },
      { cite: 'Gutenberg & Richter (1944), BSSA 34, 185–188', doi: '10.1785/BSSA0340040185' },
      { cite: 'Page et al. (2016), BSSA 106, 2290–2301', doi: '10.1785/0120160073' },
    ],
  },
  {
    title: ['อาฟเตอร์ช็อกกระตุ้นลูกต่อไป (Spatial ETAS)', 'Aftershocks trigger more (Spatial ETAS)', '余震触发余震（Spatial ETAS）'],
    tex: String.raw`\lambda = \mu + \sum_i \frac{K\,10^{\alpha(M_i-4)}}{(t-t_i+c)^p}\cdot\frac{s_i}{\pi(r_i^2+s_i)^2}`,
    plain: [
      'ทุกเหตุที่เกิดแล้วเพิ่มโอกาสให้เหตุถัดไป ยิ่งเพิ่งเกิด ยิ่งใกล้ และยิ่งใหญ่ ยิ่งเพิ่มมาก โดย s = D·e^(γ(M−4))',
      'Every past quake raises the chance of the next. Recent, close and large ones count more. Here s = D·e^(γ(M−4)).',
      '每次地震都会提高后续发生的概率；越近期、越近、越大，影响越大。其中 s = D·e^(γ(M−4))。',
    ],
    numbers: [
      'รูปสมการมาจากงานวิจัย ส่วนค่า K, α, c, p, D, γ คำนวณจากแผ่นดินไหวในอาเซียนที่เราใช้เทรน (เช่น p = 1.22)',
      'The form of the equation is published. K, α, c, p, D and γ were fitted to our ASEAN training catalogue (for example p = 1.22).',
      '方程形式来自论文；K、α、c、p、D、γ 由我们的东盟训练目录拟合（例如 p = 1.22）。',
    ],
    papers: [{ cite: 'Ogata (1998), Ann. Inst. Stat. Math. 50, 379–402', doi: '10.1023/A:1003403601725' }],
  },
  {
    title: ['สัดส่วนลูกเล็กต่อลูกใหญ่ (b-positive)', 'Small-to-large ratio (b-positive)', '大小震比例（b-positive）'],
    tex: String.raw`b = \frac{\log_{10} e}{\overline{\Delta M} - (\Delta M_c - 0.05)}, \quad \Delta M \ge \Delta M_c = 0.2`,
    plain: [
      'วัดว่าช่วงนี้มีลูกใหญ่บ่อยกว่าปกติหรือไม่ โดยใช้เฉพาะคู่ที่ลูกหลังใหญ่กว่าลูกก่อน จึงทนต่อการที่ลูกเล็กตกหล่นหลังเหตุใหญ่',
      'Checks whether large quakes are unusually common. It uses only pairs where the later quake is larger, so it tolerates small quakes missing from the catalogue.',
      '判断大震是否比平常更多；仅使用后一次大于前一次的配对，因此不易受小震漏记影响。',
    ],
    numbers: [
      'วิธีคำนวณมาจากงานวิจัย ส่วนระยะและช่วงเวลาที่ใช้นับ (100 และ 250 กม., 30 วัน) ทีมเลือกเอง',
      'The method is published. The counting areas and period (100 and 250 km, 30 days) were chosen by the team.',
      '方法来自论文；统计范围与时段（100 与 250 公里、30 天）由团队选定。',
    ],
    papers: [{ cite: 'van der Elst (2021), JGR Solid Earth 126, e2020JB021027', doi: '10.1029/2020JB021027' }],
  },
  {
    title: ['ขนาดรอยเลื่อนและลูกใหญ่สุด', 'Rupture length and largest aftershock', '破裂长度与最大余震'],
    tex: String.raw`L = 10^{-2.44 + 0.59M}, \quad M_{\max} \approx M_{\mathrm{main}} - 1.2`,
    plain: [
      'เหตุยิ่งใหญ่ รอยเลื่อนใต้ดินยิ่งแตกยาว จึงใช้กำหนดเขตเฝ้าระวัง ส่วนอาฟเตอร์ช็อกลูกใหญ่สุดมักเล็กกว่าเหตุหลักราว 1.2 แต่ไม่ใช่เพดาน',
      'Larger quakes break longer faults, which sets the watch area. The largest aftershock is usually about 1.2 smaller than the mainshock, but that is not a cap.',
      '地震越大，地下破裂越长，据此划定监测范围。最大余震通常比主震小约 1.2 级，但并非上限。',
    ],
    numbers: [
      'ตัวเลขในสูตรมาจากงานวิจัย ส่วนเขตเฝ้าระวัง 1.5 เท่าของความยาว และอย่างน้อย 15 กม. เป็นค่าที่โครงงานเลือก',
      'The numbers in the formulas are published. The watch area of 1.5 times that length, at least 15 km, is a project choice.',
      '公式系数来自论文；监测范围取该长度的 1.5 倍且不小于 15 公里，为本项目的选择。',
    ],
    papers: [
      { cite: 'Wells & Coppersmith (1994), BSSA 84, 974–1002', doi: '10.1785/BSSA0840040974' },
      { cite: 'Båth (1965), Tectonophysics 2, 483–514', doi: '10.1016/0040-1951(65)90003-X' },
    ],
  },
  {
    title: ['รวมเป็นเปอร์เซ็นต์ความเสี่ยง (LogReg-55)', 'Combined into one probability (LogReg-55)', '合成为一个概率（LogReg-55）'],
    tex: String.raw`p = \frac{1}{1 + e^{-(w_0 + w_1x_1 + \dots + w_{55}x_{55})}}, \quad \mathrm{Brier} = \frac{1}{N}\sum (p_i - y_i)^2`,
    plain: [
      'นำข้อมูล 55 อย่างมาถ่วงน้ำหนัก แล้วแปลงเป็นโอกาส 0–100% ค่า Brier ใช้วัดว่าเปอร์เซ็นต์ที่บอกตรงกับความจริงแค่ไหน',
      'Weighs 55 inputs and turns them into a 0–100% chance. The Brier score measures how close those chances are to what happened.',
      '对 55 项输入加权并转换为 0–100% 的概率；Brier 分数衡量概率与实际结果的接近程度。',
    ],
    numbers: [
      'น้ำหนักเรียนรู้จากแผ่นดินไหวจริง 5,159 เหตุ ส่วนกฎเตือน เช่น เสียงดังที่ MMI 4+ และเตือนทันทีที่ M5.8+ ทีมกำหนดแล้วทดสอบย้อนหลัง ไม่ได้มาจากงานวิจัยโดยตรง',
      'The weights were learned from 5,159 real earthquakes. Alert rules, such as sound at MMI 4+ and an immediate alert from M5.8, were set by the team and back-tested; they are not taken from a paper.',
      '权重由 5,159 次真实地震学习得到。预警规则（如 MMI 4+ 鸣响、M5.8 起立即预警）由团队设定并回测，并非直接来自论文。',
    ],
    papers: [{ cite: 'Brier (1950), Monthly Weather Review 78, 1–3', doi: '10.1175/1520-0493(1950)078<0001:VOFEIT>2.0.CO;2' }],
  },
];

/** Where each equation and constant comes from: published, fitted to our data, or chosen by the team. */
export function ResearchSources() {
  const { pick } = useI18n();
  return (
    <details className="group obs-panel overflow-hidden">
      <summary className="cursor-pointer select-none px-5 py-3.5 flex items-center justify-between gap-2 list-none font-bold text-sm text-base-content">
        <span className="inline-flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-primary" />
          {pick('ที่มาของสมการและงานวิจัยอ้างอิง', 'Where the equations come from', '公式来源与参考文献')}
        </span>
        <ChevronDown className="w-4 h-4 text-secondary-ink transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-5 pb-5 border-t border-base-300/70">
        <p className="py-3 text-xs text-secondary-ink leading-relaxed">
          {pick(
            'สมการหลักมาจากงานวิจัยที่ตีพิมพ์แล้ว แต่การนำมารวมกันและกฎเตือนเป็นของโครงงานนี้ ซึ่งยังไม่ได้ผ่านการประเมินจากผู้เชี่ยวชาญภายนอก',
            'The core equations are published research. Combining them, and the alert rules, are this project’s own work and have not been reviewed by outside experts.',
            '核心公式来自已发表的研究；其组合方式与预警规则为本项目自行设计，尚未经外部专家评审。'
          )}
        </p>
        <ol className="divide-y divide-base-300/70">
          {SOURCES.map((s) => (
            <li key={s.tex} className="py-4 space-y-2 text-xs leading-relaxed text-secondary-ink">
              <h4 className="font-bold text-[13px] text-base-content">{pick(...s.title)}</h4>
              <MathTex tex={s.tex} />
              <p>{pick(...s.plain)}</p>
              <p>
                <strong className="text-base-content">{pick('ที่มาของตัวเลข:', 'Where the numbers come from:', '数值来源：')}</strong>{' '}
                {pick(...s.numbers)}
              </p>
              <ul>
                {s.papers.map((paper) => (
                  <li key={paper.doi}>
                    <a
                      href={`https://doi.org/${encodeURI(paper.doi)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center min-h-11 sm:min-h-8 text-primary underline underline-offset-2"
                    >
                      {paper.cite}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
