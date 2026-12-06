import { create } from 'zustand';
import { KEYS, getLocal, setLocal } from '../lib/storage';

export function introSeen(): boolean {
  return getLocal(KEYS.introSeen) === '1';
}

interface PrefsState {
  introDone: boolean;
  markIntroDone: () => void;
  showIntro: () => void;
}

export const usePrefs = create<PrefsState>((set) => ({
  introDone: introSeen(),
  markIntroDone: () => {
    setLocal(KEYS.introSeen, '1');
    set({ introDone: true });
  },
  // Re-opens the carousel without losing the "seen" flag (Profile → Show intro again).
  showIntro: () => set({ introDone: false }),
}));
