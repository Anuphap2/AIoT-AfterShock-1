import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type UiLang = 'th' | 'en' | 'zh';

const STORAGE_KEY = 'asean_ui_lang_v1';

const DICT = {
  th: {
    appName: 'เช็กแผ่นดินไหว',
    live: 'สด',
    cached: 'ข้อมูลเดิม',
    loading: 'กำลังดึงข้อมูล...',
    navLive: 'แผนที่สด',
    navLiveSub: 'เหตุการณ์',
    navForecast: 'โอกาสสั่นซ้ำ & รับมือ',
    navForecastSub: 'ดูแรงสั่นและวิธีปฏิบัติตัว',
    navSim: 'ลองจำลองเหตุ',
    navSimSub: 'ทดลองดูคลื่นและแรงสั่น',
    navIot: 'กล่องเตือน IoT',
    navIotSub: 'จำลองอุปกรณ์ ESP32',
    navBacktest: 'ความแม่นยำระบบ',
    navBacktestSub: 'ผลทดสอบย้อนหลัง',
    day: 'กลางวัน',
    night: 'กลางคืน',
    feltThis: 'ฉันรู้สึกสั่น',
    syncTitle: 'อัปเดตข้อมูลล่าสุด',
    mobileMap: 'แผนที่',
    mobileList: 'รายการ',
    mobileForecast: 'พยากรณ์',
    mobileMore: 'เพิ่มเติม',
    latestQuakes: 'แผ่นดินไหวล่าสุด',
    filter: 'ตัวกรอง',
    clearFilter: 'ล้างตัวกรอง',
    minMag: 'ขนาดขั้นต่ำ',
    all: 'ทั้งหมด',
    radiusAround: 'รัศมีรอบ',
    you: 'คุณ',
    unlimited: 'ไม่จำกัด',
    searchPlacePlaceholder: 'ค้นหาพื้นที่หรือประเทศ (เช่น เชียงใหม่, โตเกียว)...',
    safeNormal: 'ปลอดภัย · ปกติ',
    watch: 'เฝ้าระวัง',
    alertShake: 'สั่นแรง · ระวัง!',
    aftershockChance: 'โอกาสสั่นซ้ำ',
    forecastPageTitle: 'เช็กโอกาสสั่นซ้ำ และควรทำอะไรต่อ',
    whatToDoNow: 'ตอนนี้คุณควรทำอะไรบ้าง?',
    backToMap: 'กลับแผนที่',
    alertSoundBtn: 'ดูคำแนะนำ & เสียงเตือน',
    willAftershockTitle: 'จะมีแผ่นดินไหวตามมาอีกไหม? (ขนาด 4 ขึ้นไป)',
    simPage1: 'ปรับค่าจำลอง',
    simPage2: 'ไทม์ไลน์ 9 จุด',
    simPage3: 'ผลประเมินพื้นที่',
    humanImpactTitle: 'ผลกระทบต่อคนและสิ่งรอบตัว',
    openAlertPopup: 'ทดลองเสียงเตือน & ดูวิธีรับมือ',
  },
  en: {
    appName: 'Seismo Monitor',
    live: 'Live',
    cached: 'Cached',
    loading: 'Loading...',
    navLive: 'Live Map',
    navLiveSub: 'events',
    navForecast: 'Forecast & Safety',
    navForecastSub: 'Aftershock & guidance',
    navSim: 'Simulation',
    navSimSub: 'Test waves & shaking',
    navIot: 'IoT Alert Node',
    navIotSub: 'Virtual ESP32 device',
    navBacktest: 'Model Accuracy',
    navBacktestSub: 'Historical validation',
    day: 'Light',
    night: 'Dark',
    feltThis: 'I Felt This',
    syncTitle: 'Sync latest data',
    mobileMap: 'Map',
    mobileList: 'Feed',
    mobileForecast: 'Forecast',
    mobileMore: 'More',
    latestQuakes: 'Latest Earthquakes',
    filter: 'Filter',
    clearFilter: 'Reset filters',
    minMag: 'Min Magnitude',
    all: 'All',
    radiusAround: 'Radius around',
    you: 'you',
    unlimited: 'Any',
    searchPlacePlaceholder: 'Search city or country (e.g. Tokyo, Bangkok)...',
    safeNormal: 'Safe · Normal',
    watch: 'Watch',
    alertShake: 'Strong Shaking!',
    aftershockChance: 'Aftershock',
    forecastPageTitle: 'Aftershock Forecast & Safety Actions',
    whatToDoNow: 'What should you do right now?',
    backToMap: 'Back to Map',
    alertSoundBtn: 'Safety Alert & Sound',
    willAftershockTitle: 'Chance of M4+ Aftershock',
    simPage1: 'Parameters',
    simPage2: '9-Step Timeline',
    simPage3: 'Site Verdict',
    humanImpactTitle: 'Human & Building Impact',
    openAlertPopup: 'Open Alert & Safety Popup',
  },
  zh: {
    appName: '地震监测',
    live: '实时',
    cached: '缓存',
    loading: '加载中...',
    navLive: '实时地图',
    navLiveSub: '次地震',
    navForecast: '余震预测与应对',
    navForecastSub: '震感评估与安全措施',
    navSim: '地震模拟',
    navSimSub: '模拟波速与震感',
    navIot: 'IoT 警报盒',
    navIotSub: '虚拟 ESP32 设备',
    navBacktest: '模型准确度',
    navBacktestSub: '历史回测结果',
    day: '浅色',
    night: '深色',
    feltThis: '我有震感',
    syncTitle: '刷新最新数据',
    mobileMap: '地图',
    mobileList: '列表',
    mobileForecast: '预测',
    mobileMore: '更多',
    latestQuakes: '最新地震',
    filter: '筛选',
    clearFilter: '重置筛选',
    minMag: '最小震级',
    all: '全部',
    radiusAround: '搜索半径',
    you: '当前位置',
    unlimited: '不限',
    searchPlacePlaceholder: '搜索城市或国家 (例如 东京、曼谷)...',
    safeNormal: '安全 · 正常',
    watch: '注意观察',
    alertShake: '强震警报!',
    aftershockChance: '余震概率',
    forecastPageTitle: '余震概率与安全应对措施',
    whatToDoNow: '现在应该做什么？',
    backToMap: '返回地图',
    alertSoundBtn: '安全提示与警报音',
    willAftershockTitle: '发生 M4+ 余震的概率',
    simPage1: '模拟参数',
    simPage2: '9 步时间线',
    simPage3: '震感评估',
    humanImpactTitle: '对人员与建筑的影响',
    openAlertPopup: '打开警报弹窗与应对指南',
  },
} as const;

export type I18nKey = keyof typeof DICT.th;

interface I18nContextValue {
  lang: UiLang;
  setLang: (lang: UiLang) => void;
  t: (key: I18nKey) => string;
  pick: <T,>(th: T, en: T, zh: T) => T;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'th',
  setLang: () => {},
  t: (key) => DICT.th[key],
  pick: (th) => th,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UiLang>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'th' || saved === 'en' || saved === 'zh') return saved;
    } catch {
      // ignore
    }
    return 'th';
  });

  const setLang = (next: UiLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (lang !== 'zh' || document.getElementById('font-zh')) return;
    const link = document.createElement('link');
    link.id = 'font-zh';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;600;700&display=swap';
    document.head.append(link);
  }, [lang]);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    document.title =
      lang === 'en'
        ? 'Seismo Monitor · ASEAN Seismic & Aftershock Monitor'
        : lang === 'zh'
          ? '地震监测 · 东盟地震与余震实时监控'
          : 'เช็กแผ่นดินไหว · ASEAN Seismic & Aftershock Monitor';
  }, [lang]);

  const t = (key: I18nKey) => DICT[lang][key];
  const pick = <T,>(th: T, en: T, zh: T): T => (lang === 'en' ? en : lang === 'zh' ? zh : th);

  return <I18nContext.Provider value={{ lang, setLang, t, pick }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, pick } = useI18n();
  const items: Array<{ code: UiLang; label: string }> = [
    { code: 'th', label: 'TH' },
    { code: 'en', label: 'EN' },
    { code: 'zh', label: '中文' },
  ];

  if (compact) {
    const nextMap: Record<UiLang, UiLang> = { th: 'en', en: 'zh', zh: 'th' };
    return (
      <button
        type="button"
        onClick={() => setLang(nextMap[lang])}
        aria-label={`${lang === 'zh' ? '中文' : lang.toUpperCase()} · ${pick('เปลี่ยนภาษา', 'Change language', '切换语言')}`}
        className="ios-press h-11 min-w-11 px-2.5 rounded-full bg-base-200/85 border border-base-300/70 text-xs font-bold text-base-content cursor-pointer"
      >
        {lang === 'zh' ? '中文' : lang.toUpperCase()}
      </button>
    );
  }

  return (
    <div className="ios-segmented w-full" role="group" aria-label={pick('เลือกภาษา', 'Choose language', '选择语言')}>
      {items.map((item) => (
        <button
          key={item.code}
          type="button"
          data-active={lang === item.code}
          onClick={() => setLang(item.code)}
          className="ios-segmented-item flex-1 text-center text-xs py-1"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
