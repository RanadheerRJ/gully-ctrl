import { create } from 'zustand';
import type { BjView } from '../lib/blackjackTypes';

interface RoomState {
  view: BjView | null;
  setView: (v: BjView | null) => void;
  optimisticBet: number;
  setOptimisticBet: (n: number) => void;
}

export const useRoom = create<RoomState>((set) => ({
  view: null,
  setView: (view) => set({ view }),
  optimisticBet: 0,
  setOptimisticBet: (optimisticBet) => set({ optimisticBet }),
}));
