/**
 * Sound. Two layers, both offline-safe and precached by the service worker:
 *
 *  1. WAV clips in /public/sounds  — the "expensive" one-shots (win, lose…).
 *  2. A tiny WebAudio synth        — instant, overlapping, zero-latency blips for
 *     UI taps, card slides, chip clinks and dealer draws. A dealer hit fires
 *     every ~750ms from a poll; replaying a single <audio> element would stutter,
 *     so synth voices are what make the table feel live.
 *
 * Every sound respects the mute switch (persisted in localStorage) and the
 * `prefers-reduced-motion`/silent-device case where the context cannot start.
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

/* ─────────────────────────────────────────────── synth (WebAudio) */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Short filtered-noise burst — the physical part of a card or chip sound. */
function noise(
  ac: AudioContext,
  at: number,
  duration: number,
  freq: number,
  q: number,
  gain: number,
): void {
  const frames = Math.max(1, Math.floor(ac.sampleRate * duration));
  const buffer = ac.createBuffer(1, frames, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) {
    // Linear fade keeps the burst from clicking at either end.
    const env = 1 - i / frames;
    data[i] = (Math.random() * 2 - 1) * env * env;
  }
  const src = ac.createBufferSource();
  src.buffer = buffer;

  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;

  const g = ac.createGain();
  g.gain.value = gain;

  src.connect(filter).connect(g).connect(master!);
  src.start(at);
  src.stop(at + duration);
}

/** A pitched blip with an exponential decay — the "UI" part. */
function tone(
  ac: AudioContext,
  at: number,
  type: OscillatorType,
  from: number,
  to: number,
  duration: number,
  gain: number,
): void {
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), at + duration);

  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + duration);

  osc.connect(g).connect(master!);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

export type UiSound =
  | 'tap'
  | 'select'
  | 'bet'
  | 'chips'
  | 'deal'
  | 'turn'
  | 'win'
  | 'lose'
  | 'bust'
  | 'blackjack'
  | 'flip';

/**
 * Fire a synthesized cue. Silently no-ops until the first user gesture has
 * unlocked audio (browser autoplay policy), which is why App.tsx primes it.
 */
export function playUi(cue: UiSound, urgency = 0): void {
  const ac = audio();
  if (!ac || !master) return;
  const t = ac.currentTime + 0.001;

  switch (cue) {
    // Any button in the app. Deliberately soft — it fires a lot.
    case 'tap':
      noise(ac, t, 0.045, 2600, 1.2, 0.16);
      tone(ac, t, 'triangle', 620, 420, 0.05, 0.07);
      break;

    case 'select':
      tone(ac, t, 'triangle', 880, 1180, 0.07, 0.11);
      break;

    // Chips landing on felt + the stake leaving your stack.
    case 'bet':
      noise(ac, t, 0.06, 4200, 0.9, 0.22);
      noise(ac, t + 0.05, 0.09, 2400, 1.1, 0.26);
      tone(ac, t + 0.05, 'sine', 900, 620, 0.1, 0.1);
      break;

    case 'chips':
      for (let i = 0; i < 3; i++) {
        noise(ac, t + i * 0.045, 0.06, 3600 + i * 700, 1.4, 0.14);
      }
      break;

    // Card leaving the shoe: a filtered swish plus a light snap on landing.
    case 'deal':
      noise(ac, t, 0.16, 1500, 0.55, 0.3);
      noise(ac, t + 0.13, 0.05, 5200, 1.6, 0.2);
      break;

    case 'flip':
      noise(ac, t, 0.1, 2800, 0.8, 0.22);
      break;

    // Your clock is ticking.
    case 'turn':
      tone(ac, t, 'sine', 1320, 1320, 0.09, 0.16);
      tone(ac, t + 0.13, 'sine', 1760, 1760, 0.12, 0.14);
      break;

    case 'win':
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(ac, t + i * 0.075, 'triangle', f, f, 0.3, 0.16),
      );
      noise(ac, t + 0.02, 0.3, 5000, 0.7, 0.09);
      break;

    case 'blackjack':
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) =>
        tone(ac, t + i * 0.065, 'square', f, f, 0.34, 0.11),
      );
      noise(ac, t, 0.5, 6000, 0.6, 0.1);
      break;

    case 'lose':
      tone(ac, t, 'sawtooth', 300, 120, 0.34, 0.12);
      tone(ac, t + 0.05, 'sine', 180, 90, 0.4, 0.1);
      break;

    case 'bust':
      noise(ac, t, 0.2, 900, 0.5, 0.24);
      tone(ac, t + 0.02, 'sawtooth', 220, 70, 0.42, 0.14);
      break;
  }

  // Urgency 1–3 adds a soft metronome tick that rises as the clock runs out.
  if (urgency > 0) {
    tone(ac, t + 0.02, 'sine', 1400 + urgency * 220, 1400 + urgency * 220, 0.05, 0.09);
  }
}

/** Unlock both layers. Idempotent; safe to call on every gesture. */
export function unlockSounds(): void {
  if (muted) return;
  audio();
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
