import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Button } from './Button';
import { InstallButton, InstallInstructions } from './InstallCard';
import { detectPlatform, subscribeInstall, canInstallPrompt, isStandalone } from '../lib/install';
import { KEYS, setLocal } from '../lib/storage';

const SLIDES = 5;

export function Intro({ onDone }: { onDone: (opts: { skipped: boolean }) => void }) {
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState(1);
  const [installed, setInstalled] = useState(isStandalone());
  const touchX = useRef<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeInstall(() => setInstalled(isStandalone())), []);

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES - 1, next));
    setDir(clamped > index ? 1 : -1);
    setIndex(clamped);
  };

  const finish = (skipped: boolean) => {
    setLocal(KEYS.introSeen, '1');
    onDone({ skipped });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(index + 1);
    if (e.key === 'ArrowLeft') go(index - 1);
  };
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const platform = detectPlatform();

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-midnight/95 backdrop-blur-md">
      <div className="flex items-center justify-between px-4 pt-[calc(var(--safe-top)+0.75rem)]">
        <div className="flex gap-1.5" role="tablist" aria-label="Intro progress">
          {Array.from({ length: SLIDES }, (_, i) => (
            <button
              key={i}
              role="tab"
              aria-selected={i === index}
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => go(i)}
              className={`h-2 rounded-full transition-all ${
                i === index ? 'w-7 bg-gold' : 'w-2 bg-cream/25'
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => finish(true)}
          className="min-h-11 px-2 text-sm font-semibold text-dusty underline decoration-gold/40 underline-offset-4"
        >
          Skip
        </button>
      </div>

      <div
        ref={wrapRef}
        className="relative flex-1 overflow-hidden"
        onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          if (touchX.current == null) return;
          const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1));
        }}
      >
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={index}
            custom={dir}
            initial={{ x: dir * 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: dir * -60, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 30 }}
            className="absolute inset-0 flex flex-col items-center justify-center px-5 pb-4 text-center"
          >
            <Slide index={index} platform={platform} installed={installed} />
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="px-4 pb-[calc(var(--safe-bottom)+1rem)]">
        <div className="flex gap-3">
          {index > 0 && (
            <Button variant="secondary" size="lg" onClick={() => go(index - 1)} className="px-5">
              Back
            </Button>
          )}
          {index < SLIDES - 1 ? (
            <Button size="lg" full onClick={() => go(index + 1)}>
              Next →
            </Button>
          ) : (
            <Button size="lg" full onClick={() => finish(false)}>
              Let’s play
            </Button>
          )}
        </div>
        {index === SLIDES - 1 && platform !== 'ios' && canInstallPrompt() ? (
          <p className="mt-2 text-center text-xs text-dusty">
            Tip: you can also install later from your Profile.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => finish(true)}
            className="mx-auto mt-2 block min-h-11 px-4 text-sm text-dusty"
          >
            {index === SLIDES - 1 ? 'Maybe later' : 'Skip intro'}
          </button>
        )}
      </div>
    </div>
  );
}

function Art({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mb-6 flex h-40 w-full max-w-xs items-center justify-center rounded-[28px] border border-gold/20 bg-gradient-to-b from-night/80 to-midnight shadow-card">
      <div className="absolute inset-0 rounded-[28px] opacity-60 [background-image:radial-gradient(circle_at_50%_30%,rgba(245,179,53,0.16),transparent_60%)]" />
      {children}
    </div>
  );
}

function Slide({
  index,
  platform,
  installed,
}: {
  index: number;
  platform: ReturnType<typeof detectPlatform>;
  installed: boolean;
}) {
  if (index === 0) {
    return (
      <>
        <Art>
          <div className="relative flex items-end gap-1">
            <span className="animate-float-up text-5xl">🂡</span>
            <span className="text-6xl">🎰</span>
            <span className="text-5xl">🃏</span>
          </div>
        </Art>
        <h1 className="text-balance text-2xl text-gold-gradient">Welcome to Gully Ctrl</h1>
        <p className="mt-2 max-w-xs text-balance text-sm text-dusty">
          Play casino-style games with your friends in private rooms. Share a code, sit at the
          table, and let the cards fall.
        </p>
      </>
    );
  }
  if (index === 1) {
    return (
      <>
        <Art>
          <div className="text-center">
            <div className="font-num text-5xl font-bold text-gold">100</div>
            <div className="text-xs uppercase tracking-widest text-dusty">free chips</div>
            <div className="mt-3 flex justify-center gap-1 text-2xl">🪙🪙🪙</div>
          </div>
        </Art>
        <h1 className="text-2xl text-gold-gradient">Free chips, always</h1>
        <p className="mt-2 max-w-xs text-balance text-sm text-dusty">
          You start with 100 chips. Run dry? Solve a quick maths puzzle or grab your daily bonus —
          you’re never stuck.
        </p>
      </>
    );
  }
  if (index === 2) {
    return (
      <>
        <Art>
          <div className="rounded-2xl border-2 border-dashed border-gold/50 bg-midnight/70 px-6 py-3">
            <div className="font-num text-2xl tracking-[0.3em] text-gold">7KQ2M</div>
            <div className="mt-1 text-[10px] uppercase tracking-widest text-dusty">room code</div>
          </div>
        </Art>
        <h1 className="text-2xl text-gold-gradient">Create or join a room</h1>
        <p className="mt-2 max-w-xs text-balance text-sm text-dusty">
          Share a 5-letter code or link. Up to 6 friends per table — starting with Blackjack, with
          more games on the way.
        </p>
      </>
    );
  }
  if (index === 3) {
    return (
      <>
        <Art>
          <div className="text-center">
            <div className="text-5xl">🎉</div>
            <div className="mt-2 inline-block rounded-full border border-mint/50 bg-mint/10 px-3 py-1 text-xs text-mint">
              Play money · 18+ · Play responsibly
            </div>
          </div>
        </Art>
        <h1 className="text-2xl text-gold-gradient">Just for fun</h1>
        <p className="mt-2 max-w-xs text-balance text-sm text-dusty">
          Chips are play money with <strong className="text-cream">no real-world value</strong>.
          Nothing to buy, nothing to cash out. Play for the banter, not the bank.
        </p>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-3 text-2xl text-gold-gradient">Install the app</h1>
      <div className="w-full max-w-xs rounded-[20px] border border-gold/25 bg-night/80 p-4 text-left">
        {platform !== 'ios' && <InstallButton full className="mb-3" />}
        <div className="text-sm text-cream/90">
          <InstallInstructions compact />
        </div>
      </div>
      {installed && <p className="mt-3 text-xs text-mint">Already installed — nice one.</p>}
    </>
  );
}
