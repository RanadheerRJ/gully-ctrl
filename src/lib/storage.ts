/** localStorage helpers that never throw (Safari private mode, disabled storage…). */
export function getLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function getJSON<T>(key: string, fallback: T): T {
  const raw = getLocal(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setJSON(key: string, value: unknown): void {
  setLocal(key, JSON.stringify(value));
}

export const KEYS = {
  introSeen: 'gc.intro.seen',
  introSeenProfile: 'gc.intro.seen.profile',
  installReminder: 'gc.install.reminder',
  sessions: 'gc.sessions',
  lastRoom: 'gc.lastRoom',
  muted: 'gc.muted',
} as const;

/** Increment and return the number of app launches (used for re-nudging install). */
export function bumpSessionCount(): number {
  const now = Date.now();
  const raw = getLocal(KEYS.sessions);
  const prev = raw ? Number(raw) : 0;
  const next = Number.isFinite(prev) ? prev + 1 : 1;
  setLocal(KEYS.sessions, `${next}|${now}`);
  return next;
}

export function sessionCount(): number {
  const raw = getLocal(KEYS.sessions);
  if (!raw) return 0;
  const [n] = raw.split('|');
  return Number(n) || 0;
}

/** Should we gently remind an iOS/Android user to install? (3rd session, max once a week.) */
export function shouldRemindInstall(): boolean {
  if (getLocal(KEYS.introSeen) !== '1') return false;
  const reminder = getJSON<{ at: number; sessions: number }>(KEYS.installReminder, {
    at: 0,
    sessions: 0,
  });
  const week = 7 * 24 * 60 * 60 * 1000;
  if (Date.now() - reminder.at < week) return false;
  return sessionCount() >= 3 && reminder.sessions < 4;
}

export function markInstallReminderShown(): void {
  const reminder = getJSON<{ at: number; sessions: number }>(KEYS.installReminder, {
    at: 0,
    sessions: 0,
  });
  setJSON(KEYS.installReminder, { at: Date.now(), sessions: reminder.sessions + 1 });
}
