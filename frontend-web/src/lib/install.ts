import { useSyncExternalStore } from 'react';

/** Chrome, Edge and Samsung Internet only; missing from the DOM types. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
function setOffer(next: InstallPromptEvent | null) {
  offer = next;
  listeners.forEach((run) => run());
}

/** Call before the first render: the browser sends its offer once and does not repeat it. */
export function listenForInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    setOffer(event as InstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => setOffer(null));
}

/** True while the browser is ready to install the site as an app. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    (run) => {
      listeners.add(run);
      return () => listeners.delete(run);
    },
    () => offer !== null
  );
}

/** Call from a click. The browser accepts each offer once and sends a new one if the user declines. */
export async function installApp(): Promise<void> {
  const current = offer;
  setOffer(null);
  await current?.prompt();
}
