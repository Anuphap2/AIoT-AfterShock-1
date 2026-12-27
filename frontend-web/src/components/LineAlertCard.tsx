import { Check, Copy, MapPin, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchLineConfig } from '../lib/api';
import { describeShaking } from '../lib/humanize';
import { useI18n } from '../lib/i18n';
import type { PredictionResult } from '../types';

interface LineAlertCardProps {
  locationLabel: string;
  lat: number;
  lon: number;
  prediction?: PredictionResult | null;
}

// LINE only opens a chat with prepared text on phones.
const ON_PHONE = /Android|iPhone|iPad/i.test(navigator.userAgent);

export function LineAlertCard({ locationLabel, lat, lon, prediction }: LineAlertCardProps) {
  const { lang, pick } = useI18n();
  // undefined = still checking or unreachable, null = the LINE account is not set up yet
  const [accountId, setAccountId] = useState<string | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchLineConfig()
      .then((res) => alive && setAccountId(res.accountId))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // The bot reads this exact text (backend-api/src/services/lineBot.ts).
  const setupText = `ตั้งค่า ${lat.toFixed(2)},${lon.toFixed(2)}`;
  const encodedId = accountId ? encodeURIComponent(accountId) : '';

  // Show a real event only if it would actually be sent; otherwise a made-up one.
  const shown = prediction && prediction.siteImpact.estimatedMmi >= 5 ? prediction : null;
  const sampleMag = shown ? shown.event.mag.toFixed(1) : '6.3';
  const samplePlace = shown ? shown.event.place : pick('แม่ลาว เชียงราย', 'Mae Lao, Chiang Rai', '清莱美老');
  const sampleMmi = shown ? shown.siteImpact.mmiRoman : 'VI';
  const sampleHeadline = shown
    ? describeShaking(shown.siteImpact.estimatedMmi, lang).headline
    : describeShaking(6, lang).headline;

  return (
    <section className="obs-panel p-4 sm:p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Official LINE Brand Rounded Badge */}
          <span
            className="w-11 h-11 rounded-field bg-[#047a34] text-white flex items-center justify-center shrink-0"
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
              {accountId === null && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-base-200 text-secondary-ink">
                  {pick('ยังไม่เปิดให้บริการ', 'Not available yet', '尚未开放')}
                </span>
              )}
            </div>
            {accountId && (
              <p className="text-xs text-secondary-ink mt-1">
                {pick('บัญชี', 'Account', '账号')} <span className="font-data font-semibold">{accountId}</span>
              </p>
            )}
          </div>
        </div>

      </div>

      {/* Settings + Live LINE Message Preview (Flat hairline split — zero nested cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-base-300/60 border-t border-base-300/60 pt-3.5 gap-4">
        {/* Left: what is sent, and how to start */}
        <div className="lg:col-span-6 space-y-3 lg:pr-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-base-content">
              {pick('ทักเตือนเมื่อจุดของคุณอาจสั่นแรง (ระดับ 5 ขึ้นไป)', 'Messages you when your location may shake strongly (level 5+)', '当您的位置可能有强烈震感时（5级以上）主动通知')}
            </p>
            <p className="text-xs text-secondary-ink leading-snug">
              {pick('เหตุที่เบากว่านั้น กด "เช็กตอนนี้" ในแชตได้ตลอด', 'For lighter shaking, tap "เช็กตอนนี้" (check now) in the chat any time.', '较轻的震动可随时在聊天中点击“เช็กตอนนี้”（立即查看）。')}
            </p>
          </div>

          {accountId && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`https://line.me/R/ti/p/${encodedId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="ios-press inline-flex items-center gap-1.5 rounded-full bg-[#047a34] hover:bg-[#03662b] text-white px-4 min-h-11 py-2 text-xs font-bold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {pick('1. เพิ่มเพื่อน', '1. Add friend', '1. 添加好友')}
                </a>
                {ON_PHONE && (
                  <a
                    href={`https://line.me/R/oaMessage/${encodedId}/?${encodeURIComponent(setupText)}`}
                    className="ios-press inline-flex items-center gap-1.5 rounded-full border border-[#047a34] text-[#047A34] dark:text-[#22E06F] px-4 min-h-11 py-2 text-xs font-bold"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {pick('2. ส่งจุดนี้เข้า LINE', '2. Send this location', '2. 发送此位置')}
                  </a>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-secondary-ink leading-snug">
                <span>
                  {ON_PHONE
                    ? pick(
                        `LINE จะเปิดแชตพร้อมข้อความตั้งค่าสำหรับ ${locationLabel} กดส่งเพื่อเริ่มรับแจ้งเตือน`,
                        `LINE opens with a setup message for ${locationLabel}. Send it to start alerts.`,
                        `LINE 将打开并填好 ${locationLabel} 的设置消息，发送后即可接收提醒。`
                      )
                    : pick('2. ส่งข้อความนี้ในแชตเพื่อใช้จุดปัจจุบัน:', '2. Send this in the chat to use the current location:', '2. 在聊天中发送以下内容以使用当前位置：')}
                </span>
                {!ON_PHONE && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(setupText).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1800);
                      }).catch(() => {});
                    }}
                    className="ios-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-base-200 hover:bg-base-300/70 text-base-content font-data font-semibold cursor-pointer transition-colors"
                    title={pick('คลิกเพื่อคัดลอกคำสั่งตั้งค่า', 'Click to copy setup command', '点击复制设置命令')}
                  >
                    <span>{setupText}</span>
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-safe shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-secondary-ink shrink-0" />
                    )}
                  </button>
                )}
              </div>
              <p className="text-xs text-secondary-ink leading-snug">
                {pick('บอตจะขอความยินยอมก่อนเก็บตำแหน่ง', 'The bot asks for consent before storing your location.', '机器人会在保存位置前征求您的同意。')}{' '}
                <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-base-content">
                  {pick('นโยบายความเป็นส่วนตัว', 'Privacy policy', '隐私政策')}
                </a>
              </p>
            </div>
          )}
        </div>

        {/* Right: Clean LINE Flex Message Preview */}
        <div className="lg:col-span-6 pt-3 lg:pt-0 lg:pl-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-secondary-ink">
            <span className="font-semibold">
              {pick('ตัวอย่างข้อความที่จะส่งเข้า LINE', 'LINE Message Preview', 'LINE 推送消息预览')}
            </span>
          </div>

          <div
            className="rounded-2xl overflow-hidden border border-base-300/80 bg-base-200/50"
          >
            <div className="bg-[#047a34] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
              <span>LINE · {pick('แผ่นดินไหวใกล้ฉัน', 'Seismo Monitor', '地震监测')}</span>
              <span className="font-data">MMI {sampleMmi}</span>
            </div>
            <div className="px-3 py-2.5 space-y-1 text-xs">
              <div className="font-bold text-base-content">
                M{sampleMag} · {samplePlace}
              </div>
              <p className="text-xs text-secondary-ink leading-snug">
                {locationLabel}: {sampleHeadline}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
