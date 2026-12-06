import { registerSW as registerViteSW } from 'virtual:pwa-register';

type UpdateListener = (reload: () => void) => void;

const listeners = new Set<UpdateListener>();
let updateReady: (() => void) | null = null;

function notify() {
  if (updateReady) listeners.forEach((l) => l(updateReady!));
}

/**
 * Registers the Workbox service worker in prompt mode: a new version is never
 * activated behind the user's back — we show a toast and let them refresh.
 */
export function registerSW(): void {
  if (import.meta.env.DEV) return;
  try {
    const updateSW = registerViteSW({
      immediate: false,
      onNeedRefresh() {
        updateReady = () => void updateSW(true);
        notify();
      },
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('gc:offline-ready'));
      },
    });
  } catch {
    // No SW support (or dev build) — the app works fine without it.
  }
}

export function onNeedRefresh(l: UpdateListener): () => void {
  listeners.add(l);
  if (updateReady) l(updateReady);
  return () => listeners.delete(l);
}
