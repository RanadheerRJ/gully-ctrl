import { AnimatePresence, motion } from 'framer-motion';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export type ToastKind = 'info' | 'success' | 'error' | 'gold';
export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

const ToastCtx = createContext<{ push: (t: Omit<ToastItem, 'id'>) => void }>({ push: () => {} });

export function useToast() {
  return useContext(ToastCtx);
}

const kindStyles: Record<ToastKind, string> = {
  info: 'border-cream/20 bg-night-2',
  success: 'border-mint/50 bg-[#0E3A31]',
  error: 'border-chilli/50 bg-[#3A1118]',
  gold: 'border-gold/60 bg-[#3A2A0C]',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = ++seq.current;
    setItems((cur) => [...cur.slice(-2), { ...t, id }]);
    const dur = t.duration ?? 3200;
    if (dur > 0) setTimeout(() => setItems((cur) => cur.filter((i) => i.id !== id)), dur);
  }, []);

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-[calc(var(--safe-top)+0.6rem)]">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border px-4 py-3 text-sm text-cream shadow-lg ${kindStyles[t.kind]}`}
              initial={{ opacity: 0, y: -16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.97 }}
            >
              <span className="flex-1">{t.message}</span>
              {t.actionLabel && (
                <button
                  type="button"
                  className="min-h-9 rounded-lg bg-gold px-3 font-semibold text-[#2A1704]"
                  onClick={() => {
                    t.onAction?.();
                    setItems((cur) => cur.filter((i) => i.id !== t.id));
                  }}
                >
                  {t.actionLabel}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/** Lightweight confetti + chip shower for correct answers and big wins. */
export function Confetti({ burstKey, chips = false }: { burstKey: number; chips?: boolean }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        i,
        x: Math.random() * 100,
        delay: Math.random() * 0.35,
        rot: Math.random() * 720 - 360,
        dur: 1.1 + Math.random() * 0.9,
        color: ['#F5B335', '#FF7A1A', '#2EC4A0', '#E64A9B', '#FFF4DC'][i % 5]!,
        emoji: ['🪙', '💸', '🎉', '✨'][i % 4]!,
      })),
    [burstKey],
  );
  useEffect(() => {}, [burstKey]);
  if (!burstKey) return null;
  return (
    <div key={burstKey} className="pointer-events-none fixed inset-0 z-[55] overflow-hidden">
      {pieces.map((p) => (
        <motion.span
          key={p.i}
          className="absolute top-0 select-none"
          style={{ left: `${p.x}%`, fontSize: chips ? 20 : 14 }}
          initial={{ y: -40, opacity: 1, rotate: 0 }}
          animate={{ y: '105vh', opacity: [1, 1, 0.9, 0], rotate: p.rot }}
          transition={{ duration: p.dur, delay: p.delay, ease: 'easeIn' }}
        >
          {chips ? p.emoji : (
            <span
              className="block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: p.color }}
            />
          )}
        </motion.span>
      ))}
    </div>
  );
}
