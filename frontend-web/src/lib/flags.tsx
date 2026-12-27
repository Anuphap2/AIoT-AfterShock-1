import type { ReactNode } from 'react';
import type { UiLang } from './i18n';

export interface RegionFlagInfo {
  code: string;
  countryTh: string;
}

const COUNTRY_NAMES: Record<string, [en: string, zh: string]> = {
  TH: ['Thailand', '泰国'],
  ID: ['Indonesia', '印度尼西亚'],
  PH: ['Philippines', '菲律宾'],
  MM: ['Myanmar', '缅甸'],
  MY: ['Malaysia', '马来西亚'],
  VN: ['Vietnam', '越南'],
  LA: ['Laos', '老挝'],
  KH: ['Cambodia', '柬埔寨'],
  BN: ['Brunei', '文莱'],
  SG: ['Singapore', '新加坡'],
  TL: ['Timor-Leste', '东帝汶'],
  PG: ['Papua New Guinea', '巴布亚新几内亚'],
  TW: ['Taiwan', '台湾'],
  JP: ['Japan', '日本'],
  IN: ['India', '印度'],
  CN: ['China', '中国'],
  ASEAN: ['ASEAN', '东盟'],
};

export function countryName(region: RegionFlagInfo, lang: UiLang): string {
  return lang === 'th' ? region.countryTh : COUNTRY_NAMES[region.code][lang === 'en' ? 0 : 1];
}

const ASEAN_CODES = new Set(['TH', 'ID', 'PH', 'MM', 'MY', 'VN', 'LA', 'KH', 'BN', 'SG', 'TL', 'ASEAN']);

export function isAseanRegion(place: string, lat?: number, lon?: number): boolean {
  const region = detectRegion(place, lat, lon);
  if (!ASEAN_CODES.has(region.code)) return false;
  if (typeof lat === 'number' && typeof lon === 'number') {
    if (lat > 28.5 || lat < -11.0 || lon < 92.0 || lon > 141.0) return false;
    if (lat > 23.5 && lon > 105.5) return false;
    if (lat > 21.5 && lon > 119.0) return false;
    if (lat > 21.5 && lon < 95.0) return false;
    if (lat >= 6.0 && lat <= 14.5 && lon < 94.5) return false;
  }
  return true;
}

export function detectRegion(place: string, lat?: number, lon?: number): RegionFlagInfo {
  const p = (place ?? '').toUpperCase();
  if (p.includes('THAILAND') || p.includes('ไทย') || p.includes('เชียง') || p.includes('แม่ฮ่องสอน') || p.includes('ตาก') || p.includes('กาญจนบุรี') || p.includes('ภูเก็ต') || p.includes('พังงา')) {
    return { code: 'TH', countryTh: 'ไทย' };
  }
  if (p.includes('PAPUA NEW GUINEA') || p.includes('NEW BRITAIN') || p.includes('BOUGAINVILLE')) {
    return { code: 'PG', countryTh: 'ปาปัวนิวกินี' };
  }
  if (p.includes('INDONESIA') || p.includes('SUMATRA') || p.includes('JAVA') || p.includes('SULAWESI') || p.includes('HALMAHERA') || p.includes('MOLUCCA') || p.includes('BANDA') || p.includes('FLORES') || p.includes('SAVU') || p.includes('PAPUA') || p.includes('SERAM') || p.includes('CERAM') || p.includes('TIMOR') || p.includes('BALI') || p.includes('LOMBOK') || p.includes('SUMBAWA') || p.includes('SUMBA') || p.includes('NIAS') || p.includes('MENTAWAI') || p.includes('SUNDA') || p.includes('KEPULAUAN') || p.includes('KALIMANTAN') || p.includes('ACEH') || p.includes('MINAHASSA') || p.includes('MINAHASA') || p.includes('TALAUD') || p.includes('CELEBES')) {
    return { code: 'ID', countryTh: 'อินโดนีเซีย' };
  }
  if (p.includes('PHILIPPINES') || p.includes('LUZON') || p.includes('MINDANAO') || p.includes('MINDORO') || p.includes('VISAYAS') || p.includes('SAMAR') || p.includes('LEYTE') || p.includes('NEGROS') || p.includes('PANAY') || p.includes('PALAWAN') || p.includes('BABUYAN')) {
    return { code: 'PH', countryTh: 'ฟิลิปปินส์' };
  }
  if (p.includes('MYANMAR') || p.includes('BURMA') || p.includes('เมียนมา') || p.includes('พม่า') || p.includes('SAGAING') || p.includes('SHAN')) {
    return { code: 'MM', countryTh: 'เมียนมา' };
  }
  if (p.includes('MALAYSIA') || p.includes('SABAH') || p.includes('SARAWAK')) {
    return { code: 'MY', countryTh: 'มาเลเซีย' };
  }
  if (p.includes('VIETNAM') || p.includes('เวียดนาม')) {
    return { code: 'VN', countryTh: 'เวียดนาม' };
  }
  if (p.includes('LAOS') || p.includes('ลาว')) {
    return { code: 'LA', countryTh: 'ลาว' };
  }
  if (p.includes('TIMOR-LESTE') || p.includes('EAST TIMOR')) {
    return { code: 'TL', countryTh: 'ติมอร์-เลสเต' };
  }
  if (p.includes('PAPUA NEW GUINEA') || p.includes('NEW BRITAIN') || p.includes('BOUGAINVILLE')) {
    return { code: 'PG', countryTh: 'ปาปัวนิวกินี' };
  }
  if (p.includes('TAIWAN')) {
    return { code: 'TW', countryTh: 'ไต้หวัน' };
  }
  if (p.includes('JAPAN') || p.includes('RYUKYU') || p.includes('OKINAWA')) {
    return { code: 'JP', countryTh: 'ญี่ปุ่น' };
  }
  if (p.includes('INDIA') || p.includes('ANDAMAN') || p.includes('NICOBAR')) {
    return { code: 'IN', countryTh: 'อินเดีย' };
  }
  if (p.includes('CHINA') || p.includes('YUNNAN') || p.includes('SICHUAN')) {
    return { code: 'CN', countryTh: 'จีน' };
  }
  if (typeof lat === 'number' && typeof lon === 'number') {
    if (lat >= 5.5 && lat <= 20.5 && lon >= 97.3 && lon <= 105.7) return { code: 'TH', countryTh: 'ไทย' };
    if (lat < 5.5 && lon >= 95 && lon <= 141) return { code: 'ID', countryTh: 'อินโดนีเซีย' };
    if (lat >= 4.5 && lat <= 21 && lon >= 116 && lon <= 127.5) return { code: 'PH', countryTh: 'ฟิลิปปินส์' };
  }
  return { code: 'ASEAN', countryTh: 'อาเซียน' };
}

export function CountryFlag({
  code,
  className = 'w-6 h-4',
}: {
  code: string;
  className?: string;
}): ReactNode {
  const cls = `${className} rounded-[4px] overflow-hidden shrink-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14)] inline-block`;
  switch (code) {
    case 'TH':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#ED1C24" />
          <rect y="2.67" width="24" height="10.67" fill="#FFFFFF" />
          <rect y="5.33" width="24" height="5.33" fill="#241D4F" />
        </svg>
      );
    case 'ID':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="8" fill="#CE1126" />
          <rect y="8" width="24" height="8" fill="#FFFFFF" />
        </svg>
      );
    case 'PH':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="8" fill="#0038A8" />
          <rect y="8" width="24" height="8" fill="#CE1126" />
          <polygon points="0,0 11,8 0,16" fill="#FFFFFF" />
          <circle cx="4" cy="8" r="2.2" fill="#FCD116" />
        </svg>
      );
    case 'MM':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="5.33" fill="#FECB00" />
          <rect y="5.33" width="24" height="5.34" fill="#34B233" />
          <rect y="10.67" width="24" height="5.33" fill="#EA2839" />
          <polygon points="12,3.4 13.3,7.3 17.4,7.3 14.1,9.7 15.3,13.6 12,11.2 8.7,13.6 9.9,9.7 6.6,7.3 10.7,7.3" fill="#FFFFFF" />
        </svg>
      );
    case 'MY':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect y="0" width="24" height="2" fill="#CC0001" />
          <rect y="4" width="24" height="2" fill="#CC0001" />
          <rect y="8" width="24" height="2" fill="#CC0001" />
          <rect y="12" width="24" height="2" fill="#CC0001" />
          <rect width="12" height="9" fill="#010066" />
          <circle cx="5.2" cy="4.5" r="2.6" fill="#FFCC00" />
          <circle cx="6.2" cy="4.5" r="2.1" fill="#010066" />
        </svg>
      );
    case 'VN':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#DA251D" />
          <polygon points="12,3.2 13.3,7.1 17.4,7.1 14.1,9.5 15.3,13.4 12,11 8.7,13.4 9.9,9.5 6.6,7.1 10.7,7.1" fill="#FFFF00" />
        </svg>
      );
    case 'LA':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#CE1126" />
          <rect y="4" width="24" height="8" fill="#002868" />
          <circle cx="12" cy="8" r="3" fill="#FFFFFF" />
        </svg>
      );
    case 'JP':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#FFFFFF" />
          <circle cx="12" cy="8" r="4.5" fill="#BC002D" />
        </svg>
      );
    case 'TW':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#FE0000" />
          <rect width="12" height="8.5" fill="#000095" />
          <circle cx="6" cy="4.25" r="2.2" fill="#FFFFFF" />
        </svg>
      );
    case 'IN':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="5.33" fill="#FF9933" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.67" width="24" height="5.33" fill="#138808" />
          <circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" strokeWidth="0.9" />
        </svg>
      );
    case 'CN':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#DE2910" />
          <polygon points="5,2.5 5.8,5 8.4,5 6.3,6.5 7.1,9 5,7.5 2.9,9 3.7,6.5 1.6,5 4.2,5" fill="#FFDE00" />
        </svg>
      );
    case 'PG':
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <polygon points="0,0 24,0 24,16" fill="#CE1126" />
          <polygon points="0,0 0,16 24,16" fill="#000000" />
          <circle cx="17" cy="5" r="2.2" fill="#FCD116" />
          <circle cx="6" cy="11" r="1" fill="#FFFFFF" />
          <circle cx="8.5" cy="12.5" r="0.8" fill="#FFFFFF" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 16" className={cls} aria-hidden="true">
          <rect width="24" height="16" fill="#0038A8" />
          <circle cx="12" cy="8" r="5" fill="#CE1126" stroke="#FFFFFF" strokeWidth="1.2" />
          <circle cx="12" cy="8" r="2" fill="#FCD116" />
        </svg>
      );
  }
}
