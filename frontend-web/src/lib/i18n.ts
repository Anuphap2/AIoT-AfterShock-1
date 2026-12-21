export type AppLang = 'th' | 'en' | 'id' | 'my';

export const LANG_OPTIONS: Array<{ code: AppLang; label: string; native: string; flagCode: string }> = [
  { code: 'th', label: 'ไทย', native: 'ภาษาไทย', flagCode: 'TH' },
  { code: 'en', label: 'EN', native: 'English', flagCode: 'ASEAN' },
  { code: 'id', label: 'ID', native: 'Bahasa Indonesia', flagCode: 'ID' },
  { code: 'my', label: 'MY', native: 'မြန်မာ', flagCode: 'MM' },
];

const STORAGE_KEY = 'asean_app_lang_v1';

export function loadSavedLang(): AppLang {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v === 'th' || v === 'en' || v === 'id' || v === 'my') return v;
  } catch {
    // ignore
  }
  return 'th';
}

export function saveLang(lang: AppLang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

type DictKey =
  | 'appTitle'
  | 'liveStatus'
  | 'cachedStatus'
  | 'loadingStatus'
  | 'navLive'
  | 'navForecast'
  | 'navForecastSub'
  | 'navSim'
  | 'navSimSub'
  | 'navIot'
  | 'navIotSub'
  | 'navBacktest'
  | 'navBacktestSub'
  | 'eventsSuffix'
  | 'settingsTitle'
  | 'languageLabel'
  | 'themeLabel'
  | 'locationLabel'
  | 'changeLocation'
  | 'backToMap'
  | 'forecastHeading'
  | 'alertButton'
  | 'tabMap'
  | 'tabList'
  | 'tabForecast'
  | 'tabMore';

const DICT: Record<AppLang, Record<DictKey, string>> = {
  th: {
    appTitle: 'เช็กแผ่นดินไหว',
    liveStatus: 'สด',
    cachedStatus: 'ข้อมูลเดิม',
    loadingStatus: 'กำลังดึงข้อมูล...',
    navLive: 'แผนที่สด',
    navForecast: 'โอกาสสั่นซ้ำ & รับมือ',
    navForecastSub: 'แรงสั่นและวิธีปฏิบัติตัว',
    navSim: 'ลองจำลองเหตุ',
    navSimSub: 'ทดลองคลื่นและแรงสั่น',
    navIot: 'กล่องเตือน IoT',
    navIotSub: 'อุปกรณ์ ESP32',
    navBacktest: 'ความแม่นยำระบบ',
    navBacktestSub: 'ผลทดสอบย้อนหลัง',
    eventsSuffix: 'เหตุ',
    settingsTitle: 'ตั้งค่า',
    languageLabel: 'ภาษา (Language)',
    themeLabel: 'ธีมหน้าจอ',
    locationLabel: 'ตำแหน่งของฉัน',
    changeLocation: 'ค้นหา / เปลี่ยนพื้นที่',
    backToMap: 'กลับแผนที่',
    forecastHeading: 'เช็กโอกาสสั่นซ้ำ และควรทำอะไรต่อ',
    alertButton: 'ดูคำแนะนำ & เสียงเตือน',
    tabMap: 'แผนที่',
    tabList: 'รายการ',
    tabForecast: 'รับมือ',
    tabMore: 'เพิ่มเติม',
  },
  en: {
    appTitle: 'Seismo Monitor',
    liveStatus: 'Live',
    cachedStatus: 'Cached',
    loadingStatus: 'Loading...',
    navLive: 'Live Map',
    navForecast: 'Aftershock & Guide',
    navForecastSub: 'Shaking & safety steps',
    navSim: 'Simulation',
    navSimSub: 'Test waves & shaking',
    navIot: 'IoT Alert Node',
    navIotSub: 'ESP32 hardware',
    navBacktest: 'Model Accuracy',
    navBacktestSub: 'Back-test results',
    eventsSuffix: 'events',
    settingsTitle: 'Settings',
    languageLabel: 'Language',
    themeLabel: 'Appearance',
    locationLabel: 'My Location',
    changeLocation: 'Search / Change place',
    backToMap: 'Back to Map',
    forecastHeading: 'Aftershock Forecast & Safety Guide',
    alertButton: 'Alert & Sound Guide',
    tabMap: 'Map',
    tabList: 'Feed',
    tabForecast: 'Guide',
    tabMore: 'More',
  },
  id: {
    appTitle: 'Pantau Gempa',
    liveStatus: 'Langsung',
    cachedStatus: 'Data lama',
    loadingStatus: 'Memuat...',
    navLive: 'Peta Langsung',
    navForecast: 'Susulan & Panduan',
    navForecastSub: 'Guncangan & langkah aman',
    navSim: 'Simulasi',
    navSimSub: 'Uji gelombang P/S',
    navIot: 'Perangkat IoT',
    navIotSub: 'ESP32 Node',
    navBacktest: 'Akurasi Model',
    navBacktestSub: 'Hasil uji historis',
    eventsSuffix: 'kejadian',
    settingsTitle: 'Pengaturan',
    languageLabel: 'Bahasa',
    themeLabel: 'Tema Tampilan',
    locationLabel: 'Lokasi Saya',
    changeLocation: 'Cari / Ubah lokasi',
    backToMap: 'Kembali ke Peta',
    forecastHeading: 'Prakiraan Gempa Susulan & Langkah Aman',
    alertButton: 'Peringatan & Suara',
    tabMap: 'Peta',
    tabList: 'Daftar',
    tabForecast: 'Panduan',
    tabMore: 'Lainnya',
  },
  my: {
    appTitle: 'ငလျင်စောင့်ကြည့်',
    liveStatus: 'တိုက်ရိုက်',
    cachedStatus: 'သိမ်းထားပြီး',
    loadingStatus: 'ဖွင့်နေသည်...',
    navLive: 'တိုက်ရိုက်မြေပုံ',
    navForecast: 'နောက်ဆက်တွဲ & လမ်းညွှန်',
    navForecastSub: 'လှုပ်ခတ်မှုနှင့် ကာကွယ်နည်း',
    navSim: 'စမ်းသပ်ပုံစံ',
    navSimSub: 'လှိုင်းနှင့် လှုပ်ခတ်မှု',
    navIot: 'IoT စက်',
    navIotSub: 'ESP32 Node',
    navBacktest: 'တိကျမှုစစ်ဆေး',
    navBacktestSub: 'နောက်ကြောင်းစမ်းသပ်မှု',
    eventsSuffix: 'ကြိမ်',
    settingsTitle: 'ဆက်တင်များ',
    languageLabel: 'ဘာသာစကား',
    themeLabel: 'အပြင်အဆင်',
    locationLabel: 'ကျွန်ုပ်၏တည်နေရာ',
    changeLocation: 'နေရာရှာ / ပြောင်းမည်',
    backToMap: 'မြေပုံသို့ပြန်',
    forecastHeading: 'နောက်ဆက်တွဲငလျင်နှင့် ကာကွယ်ရေးလမ်းညွှန်',
    alertButton: 'သတိပေးချက်နှင့် အသံ',
    tabMap: 'မြေပုံ',
    tabList: 'စာရင်း',
    tabForecast: 'လမ်းညွှန်',
    tabMore: 'အခြား',
  },
};

export function tr(lang: AppLang, key: DictKey): string {
  return DICT[lang][key] ?? DICT.th[key];
}
