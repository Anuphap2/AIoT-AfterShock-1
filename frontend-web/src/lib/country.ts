export type CountryCode =
  | 'TH'
  | 'ID'
  | 'PH'
  | 'MM'
  | 'VN'
  | 'LA'
  | 'KH'
  | 'MY'
  | 'SG'
  | 'TL'
  | 'PG'
  | 'JP'
  | 'TW'
  | 'IN'
  | 'CN'
  | 'BD'
  | 'NP'
  | 'XX';

export interface CountryInfo {
  code: CountryCode;
  nameTh: string;
  nameEn: string;
}

const COUNTRY_MAP: Record<CountryCode, CountryInfo> = {
  TH: { code: 'TH', nameTh: 'ไทย', nameEn: 'Thailand' },
  ID: { code: 'ID', nameTh: 'อินโดนีเซีย', nameEn: 'Indonesia' },
  PH: { code: 'PH', nameTh: 'ฟิลิปปินส์', nameEn: 'Philippines' },
  MM: { code: 'MM', nameTh: 'เมียนมา', nameEn: 'Myanmar' },
  VN: { code: 'VN', nameTh: 'เวียดนาม', nameEn: 'Vietnam' },
  LA: { code: 'LA', nameTh: 'ลาว', nameEn: 'Laos' },
  KH: { code: 'KH', nameTh: 'กัมพูชา', nameEn: 'Cambodia' },
  MY: { code: 'MY', nameTh: 'มาเลเซีย', nameEn: 'Malaysia' },
  SG: { code: 'SG', nameTh: 'สิงคโปร์', nameEn: 'Singapore' },
  TL: { code: 'TL', nameTh: 'ติมอร์-เลสเต', nameEn: 'Timor-Leste' },
  PG: { code: 'PG', nameTh: 'ปาปัวนิวกินี', nameEn: 'Papua New Guinea' },
  JP: { code: 'JP', nameTh: 'ญี่ปุ่น', nameEn: 'Japan' },
  TW: { code: 'TW', nameTh: 'ไต้หวัน', nameEn: 'Taiwan' },
  IN: { code: 'IN', nameTh: 'อินเดีย', nameEn: 'India' },
  CN: { code: 'CN', nameTh: 'จีน', nameEn: 'China' },
  BD: { code: 'BD', nameTh: 'บังกลาเทศ', nameEn: 'Bangladesh' },
  NP: { code: 'NP', nameTh: 'เนปาล', nameEn: 'Nepal' },
  XX: { code: 'XX', nameTh: 'ไม่ระบุประเทศ', nameEn: 'Regional' },
};

const KEYWORDS: Array<[RegExp, CountryCode]> = [
  [/thailand|bangkok|chiang mai|chiang rai|phuket|mae hong son|kanchanaburi|nan\b|lampang|tak\b|ประเทศไทย|เชียงใหม่|เชียงราย|แม่ฮ่องสอน|กาญจนบุรี|ตาก|น่าน|ลำปาง|ภูเก็ต|กรุงเทพ|สุราษฎร์|กระบี่|สงขลา|เลย|อุบล|พะเยา|แพร่/i, 'TH'],
  [/indonesia|sumatra|java|sulawesi|papua|halmahera|molucca|banda sea|savu sea|flores|lombok|bali|timor sea|seram|kalimantan|nias|mentawai|sumbawa|alor|irian|ceram|maluku|ternate|ambon|kupang|jakarta|อินโดนีเซีย/i, 'ID'],
  [/philippines|mindanao|luzon|visayas|samar|leyte|panay|mindoro|palawan|batanes|babuyan|davao|manila|cebu|sulu|bohol|surigao|catanduanes|ฟิลิปปินส์/i, 'PH'],
  [/myanmar|burma|mandalay|yangon|sagaing|shan\b|rakhine|kachin|bago|เมียนมา|พม่า/i, 'MM'],
  [/vietnam|hanoi|ho chi minh|da nang|dien bien|son la|kon tum|เวียดนาม/i, 'VN'],
  [/\blaos\b|vientiane|xayaburi|sainyabuli|luang prabang|ลาว/i, 'LA'],
  [/cambodia|phnom penh|กัมพูชา/i, 'KH'],
  [/malaysia|sabah|sarawak|borneo|penang|kuala lumpur|มาเลเซีย/i, 'MY'],
  [/singapore|สิงคโปร์/i, 'SG'],
  [/timor-leste|east timor|dili|ติมอร์/i, 'TL'],
  [/papua new guinea|new britain|bougainville|lae|madang|ปาปัว/i, 'PG'],
  [/japan|ryukyu|okinawa|honshu|kyushu|hokkaido|ญี่ปุ่น/i, 'JP'],
  [/taiwan|taipei|hualien|taitung|ไต้หวัน/i, 'TW'],
  [/nicobar|andaman|\bindia\b|assam|manipur|nagaland|mizoram|อินเดีย/i, 'IN'],
  [/china|yunnan|sichuan|guangxi|guangdong|tibet|xizang|จีน/i, 'CN'],
  [/bangladesh|dhaka|chittagong|บังกลาเทศ/i, 'BD'],
  [/nepal|kathmandu|เนปาล/i, 'NP'],
];

export function detectCountry(place: string, lat?: number, lon?: number): CountryInfo {
  const p = (place || '').trim();
  for (const [re, code] of KEYWORDS) {
    if (re.test(p)) return COUNTRY_MAP[code];
  }

  // Fallback rough coordinate box only when text gives no match
  if (typeof lat === 'number' && typeof lon === 'number') {
    if (lat >= 5.6 && lat <= 20.5 && lon >= 97.3 && lon <= 105.7) return COUNTRY_MAP.TH;
    if (lat >= -11 && lat <= 6 && lon >= 95 && lon <= 141) return COUNTRY_MAP.ID;
    if (lat >= 4.5 && lat <= 21 && lon >= 117 && lon <= 127) return COUNTRY_MAP.PH;
    if (lat >= 10 && lat <= 28 && lon >= 92 && lon <= 101) return COUNTRY_MAP.MM;
    if (lat >= 8 && lat <= 23.5 && lon >= 102 && lon <= 109.5) return COUNTRY_MAP.VN;
  }

  return COUNTRY_MAP.XX;
}
