import { Bell, CheckCircle2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { describeShaking } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import type { PredictionResult } from '../types';

interface LineAlertCardProps {
  locationLabel: string;
  prediction?: PredictionResult | null;
}

type LineMmiThreshold = 3 | 4 | 5;

interface LinePref {
  enabled: boolean;
  minMmi: LineMmiThreshold;
}

const STORAGE_KEY = 'asean_line_alert_pref_v1';

function loadPref(): LinePref {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LinePref>;
      return {
        enabled: Boolean(parsed.enabled),
        minMmi: parsed.minMmi === 3 || parsed.minMmi === 4 || parsed.minMmi === 5 ? parsed.minMmi : 4,
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, minMmi: 4 };
}

function savePref(pref: LinePref) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // ignore
  }
}

export function LineAlertCard({ locationLabel, prediction }: LineAlertCardProps) {
  const { lang, pick } = useI18n();
  const [pref, setPref] = useState<LinePref>(() => loadPref());
  const [previewSent, setPreviewSent] = useState(false);

  const updatePref = (next: LinePref) => {
    setPref(next);
    savePref(next);
  };

  const sampleMag = prediction ? prediction.event.mag.toFixed(1) : '5.8';
  const samplePlace = prediction ? prediction.event.place : pick('แม่ลาว เชียงราย', 'Mae Lao, Chiang Rai', '清莱美老');
  const sampleMmi = prediction ? prediction.siteImpact.mmiRoman : 'IV';
  const sampleHeadline = prediction
    ? describeShaking(prediction.siteImpact.estimatedMmi, lang).headline
    : pick('พื้นที่ของคุณอาจรู้สึกสั่นชัดเจน', 'Noticeable shaking likely in your area', '您所在区域可能有明显震感');

  return (
    <section className="obs-panel p-4 sm:p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Official LINE Brand Rounded Badge */}
          <span
            className="w-11 h-11 rounded-[14px] bg-[#06C755] text-white flex items-center justify-center shadow-[0_8px_18px_-6px_rgba(6,199,85,0.55)] shrink-0"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current">
              <path d="M12 3C6.48 3 2 6.58 2 11c0 2.54 1.48 4.8 3.8 6.27-.14.52-.54 1.98-.62 2.29-.1.38.14.37.29.27.12-.08 1.93-1.31 2.71-1.84.88.24 1.83.37 2.82.37 5.52 0 10-3.58 10-8s-4.48-8-10-8Zm-3.6 9.8H6.2a.6.6 0 0 1-.6-.6V8.6a.6.6 0 0 1 1.2 0v3h1.6a.6.6 0 0 1 0 1.2Zm1.95-.6a.6.6 0 0 1-1.2 0V8.6a.6.6 0 0 1 1.2 0v3.6Zm4.85 0a.6.6 0 0 1-.42.57.62.62 0 0 1-.18.03.6.6 0 0 1-.48-.24l-1.92-2.61v2.25a.6.6 0 0 1-1.2 0V8.6a.6.6 0 0 1 1.08-.36L14 10.85V8.6a.6.6 0 0 1 1.2 0v3.6Zm3.2-2.4a.6.6 0 0 1 0 1.2h-1.4v.6h1.4a.6.6 0 0 1 0 1.2h-2a.6.6 0 0 1-.6-.6V8.6a.6.6 0 0 1 .6-.6h2a.6.6 0 0 1 0 1.2h-1.4v.6h1.4Z" />
            </svg>
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-base text-base-content leading-tight">
                {pick('แจ้งเตือนแผ่นดินไหวผ่าน LINE', 'LINE Earthquake Alerts', 'LINE 地震预警通知')}
              </h2>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-[#06C755]/15 text-[#04963F] dark:text-[#22E06F]">
                <Sparkles className="w-3 h-3" />
                {pick('เตรียมเชื่อมต่อ LINE OA', 'LINE OA Ready', '预留 LINE OA 接口')}
              </span>
            </div>
            <p className="text-xs text-secondary-ink mt-0.5">
              {pick(
                `รับข้อความเตือนด่วนเข้าแชต LINE เมื่อมีแรงสั่นกระทบพื้นที่ ${locationLabel} (ยังไม่เชื่อม API จริง)`,
                `Receive instant LINE alerts when shaking impacts ${locationLabel} (UI preview — API not connected yet)`,
                `当震感影响 ${locationLabel} 时通过 LINE 接收预警（前端预留界面，暂未接入 API）`
              )}
            </p>
          </div>
        </div>

        {/* Enable Toggle */}
        <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
          <span className="text-xs font-semibold text-secondary-ink">
            {pref.enabled
              ? pick('เปิดไว้ (จำลอง)', 'Enabled (Mock)', '已开启 (模拟)')
              : pick('ปิดอยู่', 'Off', '已关闭')}
          </span>
          <input
            type="checkbox"
            checked={pref.enabled}
            onChange={(e) => updatePref({ ...pref, enabled: e.target.checked })}
            className="toggle toggle-sm checked:bg-[#06C755] checked:border-[#06C755] checked:text-white"
            aria-label="เปิดรับแจ้งเตือนผ่าน LINE"
          />
        </label>
      </div>

      {/* Settings + Live LINE Message Preview (Flat hairline split — zero nested cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-base-300/60 border-t border-base-300/60 pt-3.5 gap-4">
        {/* Left: Threshold & Trigger Rules */}
        <div className="lg:col-span-6 space-y-3 lg:pr-4">
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-base-content">
              {pick('ส่งแจ้งเตือนเมื่อแรงสั่นถึงระดับ', 'Notify when shaking reaches', '触发预警烈度阈值')}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { mmi: 3 as const, title: 'MMI ≥ III', sub: pick('เริ่มรู้สึก', 'Light', '轻微') },
                  { mmi: 4 as const, title: 'MMI ≥ IV', sub: pick('สั่นชัด', 'Noticeable', '明显') },
                  { mmi: 5 as const, title: 'MMI ≥ V', sub: pick('สั่นแรง', 'Strong', '强烈') },
                ] as const
              ).map((opt) => {
                const active = pref.minMmi === opt.mmi;
                return (
                  <button
                    key={opt.mmi}
                    type="button"
                    onClick={() => updatePref({ ...pref, minMmi: opt.mmi })}
                    className={`ios-press py-2 px-2 rounded-xl text-center border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#06C755] text-white border-[#06C755] shadow-sm'
                        : 'bg-base-200/75 text-base-content border-transparent hover:bg-base-200'
                    }`}
                  >
                    <div className="font-data text-xs font-bold">{opt.title}</div>
                    <div className={`text-[10px] ${active ? 'text-white/90' : 'text-secondary-ink'}`}>
                      {opt.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPreviewSent(true);
                window.setTimeout(() => setPreviewSent(false), 3200);
              }}
              className="ios-press inline-flex items-center gap-1.5 rounded-full bg-[#06C755] hover:bg-[#05b34c] text-white px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              {pick('ดูตัวอย่างข้อความเข้า LINE', 'Preview LINE Alert', '预览 LINE 警报消息')}
            </button>

            {previewSent && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#04963F] dark:text-[#22E06F]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {pick('แสดงตัวอย่างแล้ว (รอเชื่อม LINE API)', 'Preview ready (API pending)', '已预览（待接入 API）')}
              </span>
            )}
          </div>
        </div>

        {/* Right: Clean LINE Flex Message Preview */}
        <div className="lg:col-span-6 pt-3 lg:pt-0 lg:pl-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-secondary-ink">
            <span className="font-semibold">
              {pick('ตัวอย่างข้อความที่จะส่งเข้า LINE', 'LINE Message Preview', 'LINE 推送消息预览')}
            </span>
            <span className="font-data">LINE Flex · Mock</span>
          </div>

          <div
            className={`rounded-2xl overflow-hidden border transition-all ${
              previewSent
                ? 'border-[#06C755] ring-2 ring-[#06C755]/30'
                : 'border-base-300/80'
            } bg-base-200/50`}
          >
            <div className="bg-[#06C755] text-white px-3 py-1.5 flex items-center justify-between text-[11px] font-bold">
              <span>LINE · {pick('เช็กแผ่นดินไหว', 'Seismo Monitor', '地震监测')}</span>
              <span className="font-data">MMI {sampleMmi}</span>
            </div>
            <div className="px-3 py-2.5 space-y-1 text-xs">
              <div className="font-bold text-base-content">
                M{sampleMag} · {samplePlace}
              </div>
              <p className="text-[11.5px] text-secondary-ink leading-snug">
                {locationLabel}: {sampleHeadline}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
