import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Card, SectionTitle } from '../components/Card';
import { BalancePill } from '../components/BalancePill';
import { Confetti, useToast } from '../components/Toast';
import { useAuth } from '../store/auth';
import { invokeFn } from '../lib/supabase';
import { playSound, vibrate } from '../lib/sound';
import { formatChips } from '../lib/format';
import { getLocal, setLocal } from '../lib/storage';

type Difficulty = 1 | 2 | 3;

interface Puzzle {
  id: string;
  question: string;
  kind: string;
  reward: number;
  streak: number;
  seconds: number;
}

interface AnswerResult {
  correct: boolean;
  reward: number;
  streak: number;
  chips: number;
  bonus: number;
}

interface DailyResult {
  amount: number;
  chips: number;
  next_at: string;
  streak: number;
}

const TIERS: { d: Difficulty; label: string; reward: number; hint: string }[] = [
  { d: 1, label: 'Easy', reward: 10, hint: 'quick adds & subs' },
  { d: 2, label: 'Medium', reward: 25, hint: 'mix it up' },
  { d: 3, label: 'Hard', reward: 50, hint: 'two-step maths' },
];

const NEXT_DAILY_KEY = 'gc.daily.next';

export default function Earn() {
  const profile = useAuth((s) => s.profile);
  const refresh = useAuth((s) => s.refreshProfile);

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)]">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-xl text-cream">Earn chips</h1>
        <BalancePill to="/earn" />
      </header>

      {!profile ? (
        <Card className="text-center">
          <p className="mb-3 text-sm text-dusty">Log in to start earning chips.</p>
          <Link to="/login">
            <Button>Log in</Button>
          </Link>
        </Card>
      ) : (
        <div className="space-y-4">
          <DailyBonus />
          <PuzzleCard />
          <Card className="border-cream/10 bg-night/60 text-xs leading-relaxed text-dusty">
            <p className="mb-1 font-semibold text-cream/80">Good to know</p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Puzzles are generated on the server — no peeking, no shortcuts.</li>
              <li>Max 30 puzzle rewards an hour. Streak bonus: +10% per correct in a row (max +50%).</li>
              <li>New accounts start with 100 chips; the daily bonus tops you up every 24h.</li>
              <li>Chips are play money. They have no real-world value.</li>
            </ul>
          </Card>
        </div>
      )}
      <div className="h-6" />
      <button type="button" className="sr-only" onClick={() => void refresh()}>
        refresh
      </button>
    </div>
  );
}

function DailyBonus() {
  const toast = useToast();
  const refresh = useAuth((s) => s.refreshProfile);
  const [busy, setBusy] = useState(false);
  const [nextAt, setNextAt] = useState<number | null>(() => {
    const raw = getLocal(NEXT_DAILY_KEY);
    return raw ? Number(raw) : null;
  });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const claim = async () => {
    setBusy(true);
    const { data, error } = await invokeFn<DailyResult>('daily-bonus', {});
    setBusy(false);
    if (error || !data) {
      if (error?.code === 'daily_taken') {
        toast.push({ kind: 'info', message: error.message });
      } else {
        toast.push({ kind: 'error', message: error?.message ?? 'Could not claim the bonus.' });
      }
      return;
    }
    const next = new Date(data.next_at).getTime();
    setNextAt(next);
    setLocal(NEXT_DAILY_KEY, String(next));
    await refresh();
    playSound('win');
    toast.push({ kind: 'success', message: `+${data.amount} chips! Day ${data.streak} streak.` });
  };

  const available = !nextAt || nextAt <= now;
  const hours = nextAt ? Math.max(0, Math.floor((nextAt - now) / 3600000)) : 0;
  const mins = nextAt ? Math.max(0, Math.floor(((nextAt - now) % 3600000) / 60000)) : 0;

  return (
    <Card glow className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-6 -top-8 text-7xl opacity-15">🎁</div>
      <SectionTitle>Daily bonus</SectionTitle>
      <p className="mb-3 text-sm text-dusty">
        Free chips every 24 hours — claim daily for an extra 10 per consecutive day (up to 100).
      </p>
      <Button full onClick={claim} loading={busy} disabled={!available || busy} variant={available ? 'primary' : 'secondary'}>
        {available ? 'Claim 50+ chips' : `Next in ${hours}h ${mins}m`}
      </Button>
    </Card>
  );
}

function PuzzleCard() {
  const toast = useToast();
  const refresh = useAuth((s) => s.refreshProfile);
  const [difficulty, setDifficulty] = useState<Difficulty>(1);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [loading, setLoading] = useState(false);
  const [entry, setEntry] = useState('');
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [shake, setShake] = useState(false);
  const [burst, setBurst] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const startedAt = useRef(0);

  const load = useCallback(
    async (d: Difficulty) => {
      setLoading(true);
      setResult(null);
      setEntry('');
      const { data, error } = await invokeFn<{ puzzle: Puzzle }>('puzzle-new', { difficulty: d });
      setLoading(false);
      if (error || !data?.puzzle) {
        if (error?.code === 'cooldown') {
          setTimeout(() => void load(d), 1500);
          return;
        }
        toast.push({ kind: 'error', message: error?.message ?? 'Could not load a puzzle.' });
        return;
      }
      setPuzzle(data.puzzle);
      setRemaining(data.puzzle.seconds);
      startedAt.current = Date.now();
    },
    [toast],
  );

  // timer
  useEffect(() => {
    if (!puzzle || result) return;
    const t = setInterval(() => {
      const left = Math.max(0, puzzle.seconds - Math.floor((Date.now() - startedAt.current) / 1000));
      setRemaining(left);
      if (left === 0) {
        clearInterval(t);
        setPuzzle(null);
        toast.push({ kind: 'info', message: 'Time’s up! Try another one.' });
      }
    }, 250);
    return () => clearInterval(t);
  }, [puzzle, result, toast]);

  const submit = async () => {
    if (!puzzle || entry.length === 0 || loading) return;
    setLoading(true);
    const { data, error } = await invokeFn<AnswerResult>('puzzle-answer', {
      id: puzzle.id,
      answer: Number(entry),
    });
    setLoading(false);
    if (error || !data) {
      toast.push({ kind: 'error', message: error?.message ?? 'Could not check that.' });
      return;
    }
    setResult(data);
    if (data.correct) {
      playSound('correct');
      vibrate([10, 40, 10]);
      setBurst((b) => b + 1);
      await refresh();
    } else {
      playSound('wrong');
      vibrate(60);
      setShake(true);
      setTimeout(() => setShake(false), 450);
    }
  };

  const press = (d: string) => {
    vibrate(8);
    if (d === 'del') setEntry((e) => e.slice(0, -1));
    else if (d === 'clr') setEntry('');
    else if (d === '-' && entry.length === 0) setEntry('-');
    else if (/\d/.test(d)) setEntry((e) => (e.length < 5 ? e + d : e));
  };

  const ring = useMemo(() => {
    const pct = puzzle ? remaining / puzzle.seconds : 0;
    const r = 52;
    const c = 2 * Math.PI * r;
    return { r, c, offset: c * (1 - pct) };
  }, [remaining, puzzle]);

  return (
    <Card className={shake ? 'animate-shake' : ''}>
      <Confetti burstKey={burst} chips />
      <SectionTitle>Maths puzzle</SectionTitle>

      <div className="mb-3 grid grid-cols-3 gap-2">
        {TIERS.map((t) => (
          <button
            key={t.d}
            type="button"
            onClick={() => {
              setDifficulty(t.d);
              setPuzzle(null);
              setResult(null);
            }}
            aria-pressed={difficulty === t.d}
            className={`rounded-xl border-2 p-2 text-center transition ${
              difficulty === t.d ? 'border-gold bg-gold/10' : 'border-cream/10 bg-night-2'
            }`}
          >
            <span className="block text-sm font-semibold text-cream">{t.label}</span>
            <span className="block font-num text-xs text-gold">+{t.reward}</span>
            <span className="mt-0.5 block text-[9px] uppercase tracking-wide text-dusty">{t.hint}</span>
          </button>
        ))}
      </div>

      {!puzzle && (
        <Button full onClick={() => void load(difficulty)} loading={loading}>
          {result ? 'Another one →' : 'Start puzzle'}
        </Button>
      )}

      <AnimatePresence mode="wait">
        {puzzle && !result && (
          <motion.div
            key={puzzle.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col items-center"
          >
            <div className="relative mb-2 h-32 w-32">
              <svg width="128" height="128" viewBox="0 0 128 128" className="-rotate-90">
                <circle cx="64" cy="64" r={ring.r} fill="none" stroke="rgba(255,244,220,0.1)" strokeWidth="8" />
                <circle
                  cx="64"
                  cy="64"
                  r={ring.r}
                  fill="none"
                  stroke={remaining <= 5 ? '#E63946' : '#F5B335'}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ring.c}
                  strokeDashoffset={ring.offset}
                  style={{ transition: 'stroke-dashoffset 0.25s linear' }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-num text-3xl font-bold text-cream">{puzzle.question}</span>
                <span className="font-num text-xs text-dusty">= ?</span>
              </div>
            </div>
            <div className="mb-2 flex items-center gap-2 text-xs text-dusty">
              <span className="font-num">{remaining}s</span>
              <span>·</span>
              <span className="text-gold">+{puzzle.reward} chips</span>
              {puzzle.streak > 0 && <span className="text-mint">🔥 {puzzle.streak} streak</span>}
            </div>

            <div
              aria-live="polite"
              className={`mb-3 flex h-14 w-full items-center justify-center rounded-xl border-2 bg-midnight font-num text-3xl ${
                entry ? 'border-gold/50 text-cream' : 'border-cream/10 text-dusty/40'
              }`}
            >
              {entry || '—'}
            </div>

            <div className="grid w-full max-w-xs grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '0', 'del'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => press(k === 'del' ? 'del' : k)}
                  aria-label={k === 'del' ? 'Delete' : k}
                  className="min-h-14 rounded-xl border border-cream/10 bg-night-2 font-num text-xl text-cream active:scale-95 active:bg-night-2/70"
                >
                  {k === 'del' ? '⌫' : k}
                </button>
              ))}
            </div>

            <Button full size="lg" className="mt-3" onClick={submit} loading={loading} disabled={!entry}>
              Submit
            </Button>
            <button
              type="button"
              onClick={() => {
                setPuzzle(null);
                setEntry('');
              }}
              className="mt-2 min-h-11 text-xs text-dusty underline underline-offset-4"
            >
              Skip this one
            </button>
          </motion.div>
        )}

        {result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="py-4 text-center"
          >
            <div className="text-5xl">{result.correct ? '🎉' : '😬'}</div>
            <h3 className={`mt-2 text-xl ${result.correct ? 'text-mint' : 'text-chilli'}`}>
              {result.correct ? `+${result.reward} chips!` : 'Not quite'}
            </h3>
            {result.correct && result.bonus > 0 && (
              <p className="mt-1 text-sm text-gold">
                🔥 {result.streak} in a row · +{result.bonus}% streak bonus
              </p>
            )}
            {!result.correct && <p className="mt-1 text-sm text-dusty">Streak reset. Shake it off!</p>}
            <p className="mt-1 font-num text-xs text-dusty">Balance {formatChips(result.chips)}</p>
            <Button full size="lg" className="mt-4" onClick={() => void load(difficulty)}>
              {result.correct ? 'Keep the streak going →' : 'Try again'}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

/** Full-screen nudge shown when a player cannot afford the table minimum. */
export function RescuePuzzle({ open, minBet, onClose }: { open: boolean; minBet: number; onClose: () => void }) {
  const profile = useAuth((s) => s.profile);
  useEffect(() => {
    if (!open) return;
    playSound('chip', 0.4);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col bg-midnight/97"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="flex items-center justify-between px-4 pt-[calc(var(--safe-top)+0.75rem)]">
            <h2 className="text-lg text-gold-gradient">Out of chips?</h2>
            <button type="button" onClick={onClose} className="min-h-11 px-3 text-sm text-dusty underline underline-offset-4">
              Later
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-6">
            <p className="mb-3 text-center text-sm text-dusty">
              Solve a quick easy puzzle and jump right back in — the table minimum is{' '}
              <span className="font-num text-cream">{minBet}</span> chips.
              {profile && (
                <>
                  {' '}
                  You have <span className="font-num text-cream">{profile.chips}</span>.
                </>
              )}
            </p>
            <RescueInner onClose={onClose} minBet={minBet} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function RescueInner({ onClose, minBet }: { onClose: () => void; minBet: number }) {
  const profile = useAuth((s) => s.profile);
  const refresh = useAuth((s) => s.refreshProfile);
  const toast = useToast();
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [entry, setEntry] = useState('');
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);
  const [shake, setShake] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const { data, error } = await invokeFn<{ puzzle: Puzzle }>('puzzle-new', { difficulty: 1 });
    setBusy(false);
    if (error || !data?.puzzle) {
      if (error?.code === 'cooldown') {
        setTimeout(() => void load(), 1600);
        return;
      }
      toast.push({ kind: 'error', message: error?.message ?? 'Could not load a puzzle.' });
      return;
    }
    setPuzzle(data.puzzle);
    setEntry('');
  }, [toast]);

  useEffect(() => {
    if (!puzzle) void load();
  }, [puzzle, load]);

  const submit = async () => {
    if (!puzzle || !entry) return;
    setBusy(true);
    const { data, error } = await invokeFn<AnswerResult>('puzzle-answer', {
      id: puzzle.id,
      answer: Number(entry),
    });
    setBusy(false);
    if (error || !data) {
      toast.push({ kind: 'error', message: error?.message ?? 'Could not check that.' });
      return;
    }
    if (data.correct) {
      playSound('correct');
      setBurst((b) => b + 1);
      await refresh();
      toast.push({ kind: 'success', message: `+${data.reward} chips — back in the game!` });
      setPuzzle(null);
      if ((profile?.chips ?? 0) + data.reward >= minBet) onClose();
    } else {
      playSound('wrong');
      setShake(true);
      setTimeout(() => setShake(false), 450);
      toast.push({ kind: 'error', message: 'Wrong one — try again.' });
      setPuzzle(null);
    }
  };

  return (
    <Card className={`mx-auto max-w-md ${shake ? 'animate-shake' : ''}`}>
      <Confetti burstKey={burst} chips />
      {puzzle ? (
        <div className="text-center">
          <div className="mb-2 font-num text-4xl font-bold text-cream">{puzzle.question}</div>
          <div className="mb-3 text-sm text-gold">+{puzzle.reward} chips</div>
          <input
            aria-label="Your answer"
            value={entry}
            onChange={(e) => setEntry(e.target.value.replace(/[^\d-]/g, '').slice(0, 5))}
            inputMode="numeric"
            className="mb-3 min-h-14 w-full rounded-xl border-2 border-gold/40 bg-midnight text-center font-num text-3xl text-cream focus:border-gold focus:outline-none"
            placeholder="?"
          />
          <Button full size="lg" onClick={submit} loading={busy} disabled={!entry}>
            Answer
          </Button>
        </div>
      ) : (
        <div className="py-8 text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-gold/30 border-t-gold" />
          <p className="text-sm text-dusty">Fetching a quick puzzle…</p>
        </div>
      )}
    </Card>
  );
}
