import type { UiLang } from './i18n';

export const hours = [1 / 60, 3 / 60, 5 / 60, 15 / 60, .5, 1, 6, 12, 24];

export function timeLabel(hour: number, lang: UiLang = 'th') {
  const [min, hr] = lang === 'en' ? [' min', ' h'] : lang === 'zh' ? [' 分钟', ' 小时'] : [' นาที', ' ชม.'];
  const minutes = Math.round(hour * 60);
  if (minutes < 60) return minutes + min;
  const remainder = minutes % 60;
  return Math.floor(minutes / 60) + hr + (remainder ? ' ' + remainder + min : '');
}

export const watchLabels: Record<'MONITOR' | 'WATCH' | 'ELEVATED', [th: string, en: string, zh: string]> = {
  MONITOR: ['ปกติ · ติดตามทั่วไป', 'Normal · routine monitoring', '正常 · 常规监测'],
  WATCH: ['เฝ้าระวัง (ยังไม่ส่งเสียงเตือน)', 'Watch (no sound yet)', '关注（暂不鸣响）'],
  ELEVATED: ['เฝ้าระวังสูง · แจ้งเตือน', 'High watch · alerting', '高度关注 · 发出提醒'],
};
