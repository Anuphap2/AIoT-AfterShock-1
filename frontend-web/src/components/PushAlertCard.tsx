import { Bell, BellOff, BellRing, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { friendlyError, type LocalizedText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { installApp, useCanInstall } from '../lib/install';
import { disablePush, enablePush, TEST_DELAY_SEC, testPush, usePushStatus } from '../lib/push';

interface PushAlertCardProps {
  locationLabel: string;
  lat: number;
  lon: number;
}

/** Turns on alerts that this browser shows even when the site is closed. */
export function PushAlertCard({ locationLabel, lat, lon }: PushAlertCardProps) {
  const { lang, pick } = useI18n();
  const status = usePushStatus();
  const canInstall = useCanInstall();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LocalizedText | null>(null);
  const [testIn, setTestIn] = useState<number | null>(null);

  useEffect(() => {
    if (!testIn) return;
    const timer = window.setTimeout(() => setTestIn(testIn - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [testIn]);

  const run = async (action: () => Promise<void>, failed: LocalizedText) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      // DOMException: the browser itself refused, so the network is not the reason.
      setError(err instanceof DOMException ? failed : friendlyError(err, failed));
    } finally {
      setBusy(false);
    }
  };

  const on = status === 'on';
  const help =
    status === 'needs-install'
      ? pick(
          'บน iPhone และ iPad ให้กดปุ่มแชร์ใน Safari เลือก "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดเว็บจากไอคอนนั้นเพื่อเปิดรับแจ้งเตือน (iOS 16.4 ขึ้นไป)',
          'On iPhone and iPad, tap Share in Safari, choose "Add to Home Screen", then open the site from that icon to turn on alerts (iOS 16.4 or later).',
          '在 iPhone 和 iPad 上，请在 Safari 中点按“分享”，选择“添加到主屏幕”，再从该图标打开网站以开启通知（iOS 16.4 及以上）。'
        )
      : status === 'unsupported'
        ? pick(
            'เบราว์เซอร์นี้รับแจ้งเตือนไม่ได้ ลองเปิดเว็บใน Chrome, Edge หรือ Firefox',
            'This browser cannot receive alerts. Open the site in Chrome, Edge or Firefox.',
            '此浏览器无法接收通知，请使用 Chrome、Edge 或 Firefox 打开。'
          )
        : status === 'denied'
          ? pick(
              'เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้อยู่ กดไอคอนหน้าที่อยู่เว็บ อนุญาตการแจ้งเตือน แล้วโหลดหน้าใหม่',
              'Your browser is blocking notifications from this site. Allow them from the icon next to the address, then reload.',
              '浏览器已屏蔽本站通知。请点击网址旁的图标允许通知，然后刷新页面。'
            )
          : status === 'unavailable'
            ? pick(
                'ตอนนี้เปิดรับแจ้งเตือนไม่ได้ ลองใหม่ภายหลัง',
                'Alerts cannot be turned on right now. Try again later.',
                '目前无法开启通知，请稍后再试。'
              )
            : on
              ? pick(
                  `จะเตือนเมื่อ ${locationLabel} อาจรู้สึกสั่น (ระดับ 4 ขึ้นไป) แม้ปิดหน้าเว็บนี้อยู่`,
                  `You will be alerted when ${locationLabel} may feel shaking (level 4+), even with this site closed.`,
                  `当 ${locationLabel} 可能有震感（4 级以上）时会通知您，即使已关闭本站。`
                )
              : pick(
                  `เตือนบนเครื่องนี้เมื่อ ${locationLabel} อาจรู้สึกสั่น (ระดับ 4 ขึ้นไป) แม้ปิดหน้าเว็บอยู่`,
                  `Alerts this device when ${locationLabel} may feel shaking (level 4+), even with the site closed.`,
                  `当 ${locationLabel} 可能有震感（4 级以上）时通知此设备，即使已关闭本站。`
                );

  return (
    <section id="push-alerts" className="obs-panel p-4 sm:p-5 scroll-mt-4" aria-labelledby="push-alerts-title">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-start gap-3 min-w-0 flex-1 basis-72">
          <span className={on ? 'icon-tile bg-brand text-white' : 'icon-tile'} aria-hidden="true">
            {on ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
          </span>
          <div className="min-w-0">
            <h2 id="push-alerts-title" className="font-bold text-base text-base-content leading-tight">
              {on
                ? pick('เปิดรับการแจ้งเตือนอยู่', 'Alerts are on', '通知已开启')
                : pick('แจ้งเตือนแผ่นดินไหวบนเครื่องนี้', 'Earthquake alerts on this device', '在此设备接收地震通知')}
            </h2>
            <p className="text-sm text-secondary-ink mt-1 leading-relaxed max-w-[62ch]">{help}</p>
          </div>
        </div>

        {(status === 'off' || status === 'loading') && (
          <button
            type="button"
            disabled={busy || status === 'loading'}
            onClick={() =>
              void run(
                () => enablePush({ lat, lon, lang }),
                ['เปิดรับการแจ้งเตือนไม่สำเร็จ', 'Could not turn on alerts.', '无法开启通知。']
              )
            }
            className="ios-press btn btn-primary min-h-11 rounded-full px-5 max-sm:w-full"
          >
            <Bell className="w-4 h-4" />
            {busy
              ? pick('กำลังเปิด...', 'Turning on...', '正在开启...')
              : pick('เปิดรับการแจ้งเตือน', 'Turn on alerts', '开启通知')}
          </button>
        )}

        {on && (
          <div className="flex items-center gap-2 max-sm:w-full">
            <button
              type="button"
              disabled={busy || Boolean(testIn)}
              onClick={() =>
                void run(
                  async () => {
                    if (await testPush({ lat, lon, lang })) setTestIn(TEST_DELAY_SEC);
                  },
                  ['ส่งแจ้งเตือนทดสอบไม่สำเร็จ', 'Could not send the test alert.', '无法发送测试通知。']
                )
              }
              className="ios-press btn min-h-11 rounded-full px-5 bg-base-200 border-0 max-sm:flex-1 tabular-nums"
            >
              {testIn
                ? pick(`ส่งใน ${testIn} วิ`, `Sending in ${testIn}s`, `${testIn} 秒后发送`)
                : pick('ทดสอบแจ้งเตือน', 'Send a test', '测试通知')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(disablePush, ['ปิดการแจ้งเตือนไม่สำเร็จ', 'Could not turn off alerts.', '无法关闭通知。'])
              }
              className="ios-press btn btn-ghost min-h-11 rounded-full px-4 text-secondary-ink"
            >
              <BellOff className="w-4 h-4" />
              {pick('ปิด', 'Turn off', '关闭')}
            </button>
          </div>
        )}
      </div>

      <p className="text-xs text-secondary-ink mt-3 sm:pl-14 leading-relaxed" role="status">
        {testIn !== null
          ? testIn > 0
            ? pick('ปิดหน้านี้ได้เลย แล้วรอแจ้งเตือนเด้งขึ้นมา', 'You can close this page now and wait for the alert.', '现在可以关闭此页面，等待通知弹出。')
            : pick(
                'ส่งแล้ว ถ้าไม่เห็น ตรวจว่าระบบไม่ได้เปิดโหมดห้ามรบกวน',
                'Sent. If nothing appeared, check that Do Not Disturb is off.',
                '已发送。若未看到通知，请检查是否开启了勿扰模式。'
              )
          : (status === 'off' || on) && (
              <>
                {pick(
                  'แจ้งเตือนมาหลังมีข้อมูลเหตุการณ์แล้ว ไม่ใช่ก่อนเกิดแผ่นดินไหว เราเก็บตำแหน่งแบบปัดเศษราว 1 กม. และลบเมื่อคุณปิดแจ้งเตือน',
                  'Alerts arrive after an earthquake is reported, not before it. We store your location rounded to about 1 km and delete it when you turn alerts off.',
                  '通知在地震信息发布后送达，并非提前预报。我们仅保存约 1 公里精度的位置，关闭通知后即删除。'
                )}{' '}
                <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-2 text-base-content">
                  {pick('นโยบายความเป็นส่วนตัว', 'Privacy policy', '隐私政策')}
                </a>
              </>
            )}
      </p>
      {error && <p role="alert" className="text-sm font-semibold tone-critical-text mt-2 sm:pl-14">{pick(...error)}</p>}
      {canInstall && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mt-4 pt-4 border-t border-base-300/70 sm:pl-14">
          <p className="text-sm text-secondary-ink leading-relaxed min-w-0 flex-1 basis-60">
            {pick(
              'ติดตั้งเป็นแอป เปิดจากหน้าจอหลักได้โดยไม่ต้องเข้าเบราว์เซอร์',
              'Install it as an app and open it from your home screen.',
              '安装为应用，可直接从主屏幕打开。'
            )}
          </p>
          <button
            type="button"
            onClick={() => void installApp().catch(() => {})}
            className="ios-press btn min-h-11 rounded-full px-5 bg-base-200 border-0 max-sm:w-full"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {pick('ติดตั้งแอป', 'Install app', '安装应用')}
          </button>
        </div>
      )}
    </section>
  );
}
