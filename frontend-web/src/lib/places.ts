import type { UiLang } from './i18n';

/** Labels the app itself writes in Thai. Names typed or searched by the user are left as they are. */
const PLACE_NAMES: Record<string, [en: string, zh: string]> = {
  'กรุงเทพฯ': ['Bangkok', '曼谷'],
  'เชียงใหม่': ['Chiang Mai', '清迈'],
  'ภูเก็ต': ['Phuket', '普吉'],
  'โตเกียว': ['Tokyo', '东京'],
  'ตำแหน่งปัจจุบัน (GPS)': ['Current location (GPS)', '当前位置 (GPS)'],
  'จุดที่ปักบนแผนที่': ['Pinned location', '地图标记点'],
  'แม่ลาว เชียงราย': ['Mae Lao, Chiang Rai', '清莱美老'],
  'กาญจนบุรี': ['Kanchanaburi', '北碧府'],
  'มัณฑะเลย์ เมียนมา': ['Mandalay, Myanmar', '缅甸曼德勒'],
  'สุมาตรา อินโดฯ': ['Sumatra, Indonesia', '印尼苏门答腊'],
  'โตเกียว ญี่ปุ่น': ['Tokyo, Japan', '日本东京'],
  'แม่ลาว M6.3': ['Mae Lao M6.3', '美老 M6.3'],
  'แม่ทา M6.2': ['Mae Tha M6.2', '美塔 M6.2'],
  'สะกาย M7.7': ['Sagaing M7.7', '实皆 M7.7'],
  'อันดามัน M7.0': ['Andaman M7.0', '安达曼 M7.0'],
  'อ.แม่ลาว จ.เชียงราย (จำลองเหตุการณ์ปี 2557)': ['Mae Lao, Chiang Rai (2014 event, simulated)', '清莱美老（模拟 2014 年地震）'],
  'แนวรอยเลื่อนแม่ทา จ.เชียงใหม่ (จำลอง)': ['Mae Tha Fault, Chiang Mai (simulated)', '清迈美塔断层（模拟）'],
  'แนวรอยเลื่อนสะกาย เมียนมา (จำลอง)': ['Sagaing Fault, Myanmar (simulated)', '缅甸实皆断层（模拟）'],
  'หมู่เกาะอันดามัน-สุมาตราตอนเหนือ (จำลอง)': ['Andaman–North Sumatra (simulated)', '安达曼–苏门答腊北部（模拟）'],
};

const PREFIXES: Array<[RegExp, en: string, zh: string]> = [
  [/^พิกัด (?=[-\d])/, 'Coordinates ', '坐标 '],
  [/^หมุด (?=[-\d])/, 'Pin ', '标记 '],
  [/^จุดจำลอง (?=\()/, 'Simulated point ', '模拟点 '],
];

export function placeName(name: string, lang: UiLang): string {
  if (lang === 'th') return name;
  const known = PLACE_NAMES[name];
  if (known) return known[lang === 'en' ? 0 : 1];
  for (const [prefix, en, zh] of PREFIXES) {
    if (prefix.test(name)) return name.replace(prefix, lang === 'en' ? en : zh);
  }
  return name;
}
