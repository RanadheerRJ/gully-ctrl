/**
 * Tiny sound-effect player. Clips are generated WAVs in /public/sounds and are
 * precached by the service worker, so they work offline too.
 */
export type SoundName = 'card' | 'chip' | 'deal' | 'win' | 'lose' | 'correct' | 'wrong';

const SOURCES: Record<SoundName, string> = {
  card: 'sounds/card.wav',
  chip: 'sounds/chip.wav',
  deal: 'sounds/deal.wav',
  win: 'sounds/win.wav',
  lose: 'sounds/lose.wav',
  correct: 'sounds/correct.wav',
  wrong: 'sounds/wrong.wav',
};

const MUTE_KEY = 'gc.muted';

let muted = readMuted();
const cache = new Map<SoundName, HTMLAudioElement>();
const unlocked = new Set<SoundName>();

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function url(name: SoundName): string {
  return `${import.meta.env.BASE_URL}${SOURCES[name]}`;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent('gc:muted', { detail: value }));
}

export function toggleMuted(): boolean {
  setMuted(!muted);
  return muted;
}

/** Prime the audio elements on the first user gesture (iOS requirement). */
export function unlockSounds(): void {
  if (muted) return;
  (Object.keys(SOURCES) as SoundName[]).forEach((name) => {
    if (unlocked.has(name)) return;
    const el = new Audio(url(name));
    el.preload = 'auto';
    el.volume = 0;
    void el.play().then(
      () => {
        el.pause();
        el.currentTime = 0;
        el.volume = 1;
        cache.set(name, el);
        unlocked.add(name);
      },
      () => {
        cache.set(name, el);
      },
    );
  });
}

export function playSound(name: SoundName, volume = 0.6): void {
  if (muted) return;
  try {
    let el = cache.get(name);
    if (!el) {
      el = new Audio(url(name));
      el.preload = 'auto';
      cache.set(name, el);
    }
    el.volume = volume;
    el.currentTime = 0;
    void el.play().catch(() => {});
  } catch {
    /* audio unsupported — ignore */
  }
}

/** Short haptic tap on supported Android devices; no-op elsewhere. */
export function vibrate(pattern: number | number[] = 12): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
}
