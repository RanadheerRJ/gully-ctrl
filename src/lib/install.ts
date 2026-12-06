/**
 * Install-prompt plumbing for the PWA.
 *
 * - Chromium fires `beforeinstallprompt`; we keep the event and show our own button.
 * - Safari/iOS has no event: we detect it and show manual Share → Add to Home Screen steps.
 * - In-app browsers (Instagram, WhatsApp, …) can't install at all: we tell the user
 *   to open the link in Safari/Chrome first.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let deferred: BeforeInstallPromptEvent | null = null;
let installedFlag =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    // iOS Safari
    (navigator as unknown as { standalone?: boolean }).standalone === true);

function notify() {
  listeners.forEach((l) => l());
}

export function initInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    deferred = null;
    notify();
  });
  const mq = window.matchMedia?.('(display-mode: standalone)');
  mq?.addEventListener?.('change', () => {
    installedFlag = !!mq.matches;
    notify();
  });
}

export function subscribeInstall(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function canInstallPrompt(): boolean {
  return !!deferred && !installedFlag;
}

export function isStandalone(): boolean {
  return installedFlag;
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const ev = deferred;
  await ev.prompt();
  const choice = await ev.userChoice;
  if (choice.outcome === 'accepted') {
    installedFlag = true;
    deferred = null;
    notify();
  }
  return choice.outcome;
}

export type Platform = 'ios' | 'android' | 'desktop' | 'other';

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPad|iPhone|iPod/.test(ua) || iPadOS) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows|Macintosh|Linux|CrOS/.test(ua)) return 'desktop';
  return 'other';
}

export type BrowserKind = 'safari' | 'chrome' | 'firefox' | 'edge' | 'inapp' | 'other';

const IN_APP_RE =
  /(Instagram|FBAN|FBAV|FB_IAB|Line\/|WhatsApp|Snapchat|Twitter|MicroMessenger|Pinterest|TikTok|musical_ly|BytedanceWebview)/i;

export function detectBrowser(): BrowserKind {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (IN_APP_RE.test(ua)) return 'inapp';
  if (/EdgA?|Edg\//.test(ua)) return 'edge';
  if (/CriOS|Chrome|Chromium/.test(ua) && !/OPR|SamsungBrowser/.test(ua)) return 'chrome';
  if (/FxiOS|Firefox/.test(ua)) return 'firefox';
  if (/Safari/.test(ua) && /Version\//.test(ua)) return 'safari';
  return 'other';
}

export function isiOSChrome(): boolean {
  return detectPlatform() === 'ios' && /CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
}

/** True when the current browser can't install, and the user must switch browsers. */
export function needsBrowserSwitch(): boolean {
  const b = detectBrowser();
  return b === 'inapp' || (detectPlatform() === 'ios' && b !== 'safari');
}
