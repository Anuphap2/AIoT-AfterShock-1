import { useSyncExternalStore } from 'react';
import { API_BASE, fetchPushKey, sendPushTest, subscribePush, unsubscribePush } from './api';
import { ApiError } from './errors';

export type PushStatus =
  | 'loading'
  | 'unsupported'
  /** iPhone and iPad only allow alerts for a site added to the home screen. */
  | 'needs-install'
  /** The server has no keys yet, or cannot be reached. */
  | 'unavailable'
  | 'denied'
  | 'off'
  | 'on';

/** Long enough to close the page after pressing the test button. */
export const TEST_DELAY_SEC = 10;
const SAVED_KEY = 'asean_push_v1';

let status: PushStatus = 'loading';
const listeners = new Set<() => void>();
function setStatus(next: PushStatus) {
  if (next === status) return;
  status = next;
  listeners.forEach((run) => run());
}

export function usePushStatus(): PushStatus {
  return useSyncExternalStore(
    (run) => {
      listeners.add(run);
      return () => listeners.delete(run);
    },
    () => status
  );
}

export function keyToBytes(key: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

export function sameKey(current: ArrayBuffer | null | undefined, key: string): boolean {
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = keyToBytes(key);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function support(): 'ok' | 'unsupported' | 'needs-install' {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple && !window.matchMedia('(display-mode: standalone)').matches ? 'needs-install' : 'unsupported';
}

let registered: Promise<ServiceWorkerRegistration> | null = null;
export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  registered ??= navigator.serviceWorker
    .register(`/sw.js?api=${encodeURIComponent(API_BASE)}`)
    .then(() => navigator.serviceWorker.ready)
    .catch((err) => {
      registered = null;
      throw err;
    });
  return registered;
}

interface Target {
  lat: number;
  lon: number;
  lang: string;
}

async function subscribe(target: Target, key: string): Promise<void> {
  const { pushManager } = await registerServiceWorker();
  let sub = await pushManager.getSubscription();
  // A subscription made with old server keys can never receive anything again.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) });
  await subscribePush(sub.toJSON(), target.lat, target.lon, target.lang);
  try {
    localStorage.setItem(SAVED_KEY, signature(sub.endpoint, target));
  } catch {
    // Without storage the page sends the location again on the next visit.
  }
}

const signature = (endpoint: string, t: Target) => [endpoint, t.lat.toFixed(2), t.lon.toFixed(2), t.lang].join('|');

/** Reads the current state, and moves an active subscription to the location and language now in use. */
export async function syncPush(target: Target): Promise<void> {
  const can = support();
  if (can !== 'ok') return setStatus(can);
  try {
    const { pushManager } = await registerServiceWorker();
    if (Notification.permission === 'denied') return setStatus('denied');
    const key = await fetchPushKey();
    if (!key) return setStatus('unavailable');
    const sub = await pushManager.getSubscription();
    if (!sub || Notification.permission !== 'granted') return setStatus('off');
    const saved = localStorage.getItem(SAVED_KEY);
    if (saved !== signature(sub.endpoint, target) || !sameKey(sub.options.applicationServerKey, key)) await subscribe(target, key);
    setStatus('on');
  } catch {
    if (status === 'loading') setStatus('unavailable');
  }
}

/** Call from a click: browsers only show the permission question then. */
export async function enablePush(target: Target): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return setStatus(permission === 'denied' ? 'denied' : 'off');
  const key = await fetchPushKey();
  if (!key) return setStatus('unavailable');
  await subscribe(target, key);
  setStatus('on');
}

export async function disablePush(): Promise<void> {
  const sub = await (await registerServiceWorker()).pushManager.getSubscription();
  if (sub) {
    // First the server, so the stored location goes too. If this fails the button reports it and stays on.
    await unsubscribePush(sub.endpoint);
    await sub.unsubscribe();
  }
  setStatus('off');
}

/** False when this browser is no longer subscribed. */
export async function testPush(target: Target): Promise<boolean> {
  const sub = await (await registerServiceWorker()).pushManager.getSubscription();
  if (!sub) {
    setStatus('off');
    return false;
  }
  try {
    await sendPushTest(sub.toJSON(), TEST_DELAY_SEC);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    // The server dropped this browser; register it again and retry once.
    await subscribePush(sub.toJSON(), target.lat, target.lon, target.lang);
    await sendPushTest(sub.toJSON(), TEST_DELAY_SEC);
  }
  return true;
}
