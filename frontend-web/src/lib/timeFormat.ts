import type { UiLang } from './i18n';

const UNITS = {
  th: { sec: ' วินาที', min: ' นาที', hr: ' ชม.', hours: ' ชั่วโมง', days: ' วัน', none: 'โอกาส < 50% ภายใน 30 วัน' },
  en: { sec: ' s', min: ' min', hr: ' h', hours: ' h', days: ' days', none: '< 50% chance within 30 days' },
  zh: { sec: ' 秒', min: ' 分钟', hr: ' 小时', hours: ' 小时', days: ' 天', none: '30 天内概率 < 50%' },
};

export const localeOf = (lang: UiLang) => (lang === 'en' ? 'en-US' : lang === 'zh' ? 'zh-CN' : 'th-TH');

export function formatClockTime(ms: number, lang: UiLang): string {
  const text = new Date(ms).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit' });
  return lang === 'th' ? `${text} น.` : text;
}

export function formatThaiDuration(seconds: number, lang: UiLang = 'th'): string {
  const u = UNITS[lang];
  if (!Number.isFinite(seconds) || seconds <= 0) return `0${u.sec}`;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}${u.sec}`;
  }
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins}${u.min} ${secs}${u.sec}` : `${mins}${u.min}`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}${u.hr} ${remMins}${u.min}` : `${hrs}${u.hr}`;
}

export function formatClockMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatWaitHoursThai(hours: number | null, lang: UiLang = 'th'): string {
  const u = UNITS[lang];
  if (hours === null || !Number.isFinite(hours)) {
    return u.none;
  }
  if (hours < 1) {
    return `~${Math.max(1, Math.round(hours * 60))}${u.min}`;
  }
  if (hours < 24) {
    return `~${hours.toFixed(1)}${u.hours}`;
  }
  return `~${(hours / 24).toFixed(1)}${u.days}`;
}

export function formatRangeThaiDuration(minSec: number, maxSec: number, lang: UiLang = 'th'): string {
  if (Math.abs(maxSec - minSec) < 1) {
    return formatThaiDuration(maxSec, lang);
  }
  return `${formatThaiDuration(minSec, lang)} – ${formatThaiDuration(maxSec, lang)}`;
}
