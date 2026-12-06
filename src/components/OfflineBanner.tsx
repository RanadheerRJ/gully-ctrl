import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

/** Friendly offline notice + full-screen explanation when the connection drops. */
export function OfflineBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const up = () => {
      setOnline(true);
      setDismissed(false);
    };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return (
    <AnimatePresence>
      {!online && !dismissed && (
        <motion.div
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-4 bg-midnight/97 px-8 text-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="text-6xl">📴</div>
          <h1 className="text-xl text-gold-gradient">You’re offline</h1>
          <p className="max-w-xs text-sm text-dusty">
            Gully Ctrl needs internet to play. Your chips are safe — reconnect and rejoin your
            table.
          </p>
          <button
            type="button"
            className="min-h-11 rounded-xl border-2 border-gold/50 px-5 font-semibold text-gold"
            onClick={() => setDismissed(true)}
          >
            Keep browsing offline
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
