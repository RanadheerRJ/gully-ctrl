import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ChipStack } from '../../components/ChipStack';
import { CardRow, HandTotal, PlayingCard } from '../../components/PlayingCard';
import { Confetti, useToast } from '../../components/Toast';
import { useAuth } from '../../store/auth';
import { useRoom } from '../../store/room';
import { invokeFn, supabase } from '../../lib/supabase';
import { playSound, vibrate } from '../../lib/sound';
import { formatChips } from '../../lib/format';
import type { BjView } from '../../lib/blackjackTypes';
import type { TableProps } from '../types';
import { RescuePuzzle } from '../../screens/Earn';

const BET_STEPS = [10, 25, 50, 100, 250];

export default function BlackjackTable({ roomId }: TableProps) {
  const toast = useToast();
  const profile = useAuth((s) => s.profile);
  const refreshProfile = useAuth((s) => s.refreshProfile);
  const { view, setView } = useRoom();
  const [busy, setBusy] = useState(false);
  const [bet, setBet] = useState(10);
  const [rescueOpen, setRescueOpen] = useState(false);
  const [burst, setBurst] = useState(0);
  const [now, setNow] = useState(Date.now());
  const lastRoundRef = useRef<string | null>(null);
  const lastChipsRef = useRef<number>(profile?.chips ?? 0);
  const dealingSoundRef = useRef(0);

  const apply = useCallback(
    (next: BjView | null) => {
      setView(next);
      if (!next) return;
      // keep the local profile balance in sync with the server truth
      const chips = next.you?.chips;
      if (typeof chips === 'number') useAuth.getState().applyChips(chips);
    },
    [setView],
  );

  const tick = useCallback(async () => {
    const { data, error } = await invokeFn<{ view: BjView }>('blackjack-action', {
      roomId,
      action: 'tick',
    });
    if (!error && data?.view) apply(data.view);
  }, [roomId, apply]);

  // Poll the authoritative view; the server drives every timer.
  useEffect(() => {
    let alive = true;
    let failures = 0;
    const poll = async () => {
      const { data, error } = await invokeFn<{ view: BjView }>('blackjack-action', {
        roomId,
        action: 'tick',
      });
      if (!alive) return;
      if (!error && data?.view) {
        failures = 0;
        apply(data.view);
        return;
      }
      // Don't fail silently: a table that stops updating with no explanation
      // looks like a frozen app. Surface it once we've missed a few beats.
      failures += 1;
      if (failures === 3) {
        toast.push({
          kind: 'error',
          message: error?.message ?? 'Lost the connection to the table. Retrying…',
        });
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 2200);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => {
      alive = false;
      clearInterval(id);
      clearInterval(clock);
    };
  }, [roomId, apply, toast]);

  const round = view?.round ?? null;
  const you = view?.you;
  const phase = round?.phase ?? 'betting';
  const canBet = phase === 'betting' && view?.room.status === 'playing';
  const isMyTurn = !!you?.is_turn && phase === 'player_turns';
  const isHost = !!you?.is_host && view?.room.status !== 'playing';
  const myBet = you?.bet ?? 0;
  const minBet = view?.room.min_bet ?? 10;
  const maxBet = view?.room.max_bet ?? 500;
  const seats = view?.players ?? [];

  // ── sound + haptics on game events
  useEffect(() => {
    if (!round) return;
    const key = round.id;
    if (lastRoundRef.current !== key) {
      lastRoundRef.current = key;
      dealingSoundRef.current = 0;
    }
    if (phase === 'player_turns' || phase === 'dealer') {
      const cards = (you?.hands?.[0]?.cards.length ?? 0) + (round.dealer_cards.length ?? 0);
      if (cards > dealingSoundRef.current) {
        dealingSoundRef.current = cards;
        playSound('card', 0.45);
      }
    }
    if (phase === 'done') {
      const last = view?.players.find((p) => p.user_id === profile?.id);
      if (last && last.settled) {
        if (last.net > 0) {
          playSound('win');
          vibrate([10, 40, 20, 40, 10]);
          setBurst((b) => b + 1);
        } else if (last.net < 0) {
          playSound('lose', 0.5);
          vibrate(30);
        }
        void refreshProfile();
      }
    }
  }, [phase, round?.id, you?.hands?.[0]?.cards.length, round?.dealer_cards.length]);

  // nudge low-balance players towards a puzzle, exactly like the spec asks
  useEffect(() => {
    if (!profile) return;
    if (profile.chips < minBet && (phase === 'betting' || !myBet)) setRescueOpen(true);
  }, [profile, minBet, phase, myBet]);

  useEffect(() => {
    if (!profile) return;
    if (profile.chips !== lastChipsRef.current) {
      lastChipsRef.current = profile.chips;
    }
  }, [profile]);

  const act = async (action: 'bet' | 'hit' | 'stand' | 'double', amount = 0) => {
    if (busy) return;
    setBusy(true);
    vibrate(8);
    if (action === 'bet') playSound('chip', 0.5);
    const { data, error } = await invokeFn<{ view: BjView }>('blackjack-action', {
      roomId,
      action,
      amount,
    });
    setBusy(false);
    if (error) {
      const friendly: Record<string, string> = {
        insufficient_chips: 'Not enough chips for that.',
        betting_closed: 'Betting closed — next round.',
        not_your_turn: 'Wait for your turn.',
        bet_already_placed: 'You already bet this round.',
        game_not_started: 'The host hasn’t started the game yet.',
        hand_finished: 'That hand is done.',
        not_seated: 'Re-join the table to grab a seat.',
        no_bet_this_round: 'Place a bet first.',
        bet_too_low: `Minimum bet is ${minBet} chips.`,
        bet_too_high: 'That bet is over the table limit.',
        already_doubled: 'You already doubled down.',
        double_first_two_only: 'You can only double on your first two cards.',
        not_dealt_yet: 'Cards are still being dealt.',
        doubled_cannot_hit: 'You doubled — no more cards.',
      };
      toast.push({ kind: 'error', message: friendly[error.code] ?? error.message });
      if (error.code === 'insufficient_chips') setRescueOpen(true);
      return;
    }
    if (data?.view) apply(data.view);
  };

  const startGame = async () => {
    const { error } = await supabaseStart(roomId);
    if (error) toast.push({ kind: 'error', message: error });
    else void tick();
  };

  /** Host only: free a seat between rounds. */
  const kick = async (userId: string, username: string) => {
    if (phase === 'player_turns' || phase === 'dealer') {
      toast.push({ kind: 'info', message: 'Finish this round before removing a player.' });
      return;
    }
    const { error } = await supabase.rpc('kick_player', { p_room: roomId, p_user: userId });
    if (error) {
      toast.push({ kind: 'error', message: error.message });
      return;
    }
    toast.push({ kind: 'success', message: `${username} was removed from the table.` });
    playSound('wrong', 0.4);
    void tick();
  };

  const secondsToDeadline = useMemo(() => {
    if (!round?.deadline) return null;
    return Math.max(0, Math.ceil((new Date(round.deadline).getTime() - now) / 1000));
  }, [round?.deadline, now]);

  const dealerCards = round?.dealer_cards ?? [];
  const dealerTotal = round?.dealer_total ?? 0;
  const myHand = you?.hands?.[0];
  const myCards = myHand?.cards ?? [];
  const myTotal = useMemo(() => {
    if (myCards.length === 0) return 0;
    let t = 0;
    let aces = 0;
    for (const c of myCards) {
      const r = c.slice(0, 1);
      t += r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r);
      if (r === 'A') aces++;
    }
    while (t > 21 && aces > 0) {
      t -= 10;
      aces--;
    }
    return t;
  }, [myCards]);

  const others = seats.filter((p) => p.user_id !== profile?.id);

  return (
    <div className="relative flex min-h-dvh flex-col">
      <Confetti burstKey={burst} chips />
      <RescuePuzzle open={rescueOpen} minBet={minBet} onClose={() => setRescueOpen(false)} />

      {/* ── top bar */}
      <div className="flex items-center justify-between px-3 pt-[calc(var(--safe-top)+0.5rem)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-lg border border-gold/40 px-2 py-1 font-num text-[11px] tracking-widest text-gold">
            {view?.room.code ?? '·····'}
          </span>
          <span className="truncate text-sm text-cream">{view?.room.name ?? 'Blackjack'}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-gold/30 bg-night/70 px-2.5 py-1 font-num text-sm text-gold">
            {formatChips(profile?.chips ?? you?.chips ?? 0)}
          </span>
        </div>
      </div>

      {/* ── felt table */}
      <div className="relative mx-2 mt-2 flex-1 overflow-hidden rounded-[28px] felt-surface">
        <div className="pointer-events-none absolute inset-0 rounded-[28px] border-2 border-gold/25" />
        <div className="pointer-events-none absolute inset-3 rounded-[22px] border border-cream/10" />
        <div className="pointer-events-none absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 text-center opacity-[0.07]">
          <div className="font-display text-4xl leading-none text-cream">BLACKJACK</div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.4em] text-cream">pays 3 to 2</div>
        </div>

        {/* dealer */}
        <div className="relative z-10 flex flex-col items-center pt-4">
          <div className="mb-1 flex items-center gap-2">
            <span className="rounded-full bg-midnight/70 px-2 py-0.5 text-[10px] uppercase tracking-wider text-dusty">
              Dealer
            </span>
            {dealerCards.length > 0 && !round?.dealer_hidden && (
              <HandTotal total={dealerTotal} cards={dealerCards} />
            )}
            {dealerCards.length > 0 && round?.dealer_hidden && (
              <span className="rounded-full bg-midnight/80 px-2 font-num text-xs text-cream ring-1 ring-cream/20">
                {dealerTotal} +
              </span>
            )}
          </div>
          <div className="flex min-h-[84px] items-start">
            <CardRow cards={dealerCards} hidden={!!round?.dealer_hidden && dealerCards.length > 0} size="sm" />
          </div>
        </div>

        {/* other players */}
        <div className="relative z-10 mt-2 grid grid-cols-2 gap-2 px-3 sm:grid-cols-3">
          {others.map((p) => (
            <div
              key={p.user_id}
              className={`rounded-2xl border px-2 py-1.5 ${
                round?.seat_turn === p.seat && phase === 'player_turns'
                  ? 'border-gold bg-gold/10 shadow-glow-gold'
                  : 'border-cream/10 bg-midnight/35'
              } ${p.connected ? '' : 'opacity-50'}`}
            >
              <div className="flex items-center gap-1.5">
                <span className="text-base leading-none">{p.avatar}</span>
                <span className="truncate text-[11px] font-semibold text-cream">{p.username}</span>
                {p.is_host && <span title="Host">👑</span>}
              </div>
              <div className="mt-1 flex min-h-7 items-start">
                <CardRow cards={p.hands[0]?.cards ?? []} size="xs" />
              </div>
              <div className="mt-1 flex items-center justify-between">
                <HandTotal total={p.hand_totals[0] ?? 0} cards={p.hands[0]?.cards ?? []} />
                {p.bet > 0 && <ChipStack amount={p.bet} size={16} />}
              </div>
              {p.settled && p.result && (
                <div
                  className={`mt-1 rounded-md px-1 text-[10px] font-bold uppercase ${
                    p.net > 0 ? 'text-mint' : p.net < 0 ? 'text-chilli' : 'text-dusty'
                  }`}
                >
                  {p.net > 0 ? `+${p.net}` : p.net < 0 ? `${p.net}` : 'push'}
                </div>
              )}
              {isHost && (
                <button
                  type="button"
                  onClick={() => void kick(p.user_id, p.username)}
                  className="mt-1 w-full rounded-md border border-chilli/30 py-0.5 text-[9px] uppercase tracking-wide text-chilli/80 active:bg-chilli/10"
                  aria-label={`Remove ${p.username} from the table`}
                >
                  remove
                </button>
              )}
            </div>
          ))}
        </div>

        {/* my hand */}
        <div className="relative z-10 mt-auto flex flex-col items-center px-3 pb-3 pt-4">
          <div className="mb-1 flex items-center gap-2">
            <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] uppercase tracking-wider text-gold">
              You
            </span>
            {myCards.length > 0 && <HandTotal total={myTotal} cards={myCards} />}
            {myHand?.doubled && (
              <span className="rounded-full bg-bubblegum/25 px-2 text-[10px] font-bold text-bubblegum">
                2× DOUBLE
              </span>
            )}
          </div>
          <div className="flex min-h-[94px] items-end">
            {myCards.length > 0 ? (
              <CardRow cards={myCards} size="md" />
            ) : (
              <div className="flex gap-2 opacity-40">
                <PlayingCard size="md" faceDown deal={false} />
                <PlayingCard size="md" faceDown deal={false} />
              </div>
            )}
          </div>
          {myBet > 0 && (
            <div className="mt-2 flex items-center gap-2 rounded-full bg-midnight/60 px-3 py-1">
              <ChipStack amount={myBet} size={18} label={false} />
              <span className="font-num text-xs text-cream">{myBet} in play</span>
            </div>
          )}
          {you?.settled && phase !== 'betting' && (
            <AnimatePresence>
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className={`mt-2 rounded-xl px-4 py-1.5 font-display text-sm ${
                  (seats.find((p) => p.user_id === profile?.id)?.net ?? 0) > 0
                    ? 'bg-mint text-[#04302A]'
                    : (seats.find((p) => p.user_id === profile?.id)?.net ?? 0) < 0
                      ? 'bg-chilli text-white'
                      : 'bg-dusty text-[#2A2418]'
                }`}
              >
                {(() => {
                  const me = seats.find((p) => p.user_id === profile?.id);
                  if (!me) return null;
                  if (me.net > 0) return `${me.result === 'blackjack' ? 'BLACKJACK! ' : 'YOU WIN '}+${me.net}`;
                  if (me.net < 0) return me.result === 'bust' ? 'BUST' : `−${Math.abs(me.net)}`;
                  return 'PUSH';
                })()}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>

      {/* ── control bar */}
      <div className="pb-[calc(var(--safe-bottom)+0.5rem)] pt-2">
        {view?.room.status === 'waiting' ? (
          <WaitingControls
            isHost={!!you?.is_host}
            onStart={startGame}
            playerCount={seats.length}
            code={view.room.code}
          />
        ) : !profile || profile.chips < minBet ? (
          <div className="px-3">
            <Button full size="lg" onClick={() => setRescueOpen(true)}>
              Out of chips? Solve a puzzle →
            </Button>
          </div>
        ) : canBet && myBet === 0 ? (
          <BetControls
            bet={bet}
            setBet={setBet}
            min={minBet}
            max={Math.min(maxBet, profile.chips)}
            seconds={secondsToDeadline}
            onBet={() => void act('bet', bet)}
            busy={busy}
          />
        ) : canBet && myBet > 0 ? (
          <div className="px-3 text-center">
            <p className="mb-1 font-num text-xs text-dusty">
              Bet placed: {myBet} · waiting for the deal {secondsToDeadline !== null && `(${secondsToDeadline}s)`}
            </p>
            <ChipStack amount={myBet} size={22} />
          </div>
        ) : isMyTurn ? (
          <ActionControls
            onHit={() => void act('hit')}
            onStand={() => void act('stand')}
            onDouble={() => void act('double')}
            canDouble={(myHand?.cards.length ?? 0) === 2 && (profile?.chips ?? 0) >= myBet && !myHand?.doubled}
            busy={busy}
            seconds={secondsToDeadline}
          />
        ) : (
          <div className="px-3 text-center">
            <p className="text-xs text-dusty">
              {phase === 'dealer' || phase === 'payout'
                ? 'Dealer is playing…'
                : phase === 'done'
                  ? 'Round over — next round starting…'
                  : 'Waiting for other players…'}
            </p>
            {phase === 'player_turns' && round && round.seat_turn !== null && (
              <p className="mt-1 font-num text-[11px] text-gold">
                {seats.find((p) => p.seat === round.seat_turn)?.username ?? 'Someone'}&apos;s turn
                {secondsToDeadline !== null && ` · ${secondsToDeadline}s`}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

async function supabaseStart(roomId: string): Promise<{ error: string | null }> {
  const { supabase } = await import('../../lib/supabase');
  const { error } = await supabase.rpc('start_game', { p_room: roomId });
  return { error: error?.message ?? null };
}

function BetControls({
  bet,
  setBet,
  min,
  max,
  seconds,
  onBet,
  busy,
}: {
  bet: number;
  setBet: (n: number) => void;
  min: number;
  max: number;
  seconds: number | null;
  onBet: () => void;
  busy: boolean;
}) {
  const steps = BET_STEPS.filter((s) => s >= min && s <= max);
  const options = steps.length ? steps : [min];
  return (
    <div className="px-3">
      <div className="mb-2 flex items-center justify-between text-[11px] text-dusty">
        <span>Place your bet</span>
        {seconds !== null && <span className="font-num text-gold">{seconds}s left</span>}
      </div>
      <div className="mb-2 flex gap-1.5">
        {options.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setBet(Math.min(s, max))}
            aria-pressed={bet === s}
            className={`min-h-12 flex-1 rounded-xl border-2 font-num text-sm transition ${
              bet === s ? 'border-gold bg-gold text-[#2A1704]' : 'border-cream/20 bg-night/70 text-cream'
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      <Button full size="lg" onClick={onBet} loading={busy} disabled={busy}>
        Bet {bet} chips
      </Button>
    </div>
  );
}

function ActionControls({
  onHit,
  onStand,
  onDouble,
  canDouble,
  busy,
  seconds,
}: {
  onHit: () => void;
  onStand: () => void;
  onDouble: () => void;
  canDouble: boolean;
  busy: boolean;
  seconds: number | null;
}) {
  return (
    <div className="px-3">
      <div className="mb-2 text-center text-[11px] text-gold">
        Your turn {seconds !== null && <span className="font-num">· {seconds}s</span>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button variant="success" size="lg" onClick={onHit} disabled={busy}>
          Hit
        </Button>
        <Button variant="danger" size="lg" onClick={onStand} disabled={busy}>
          Stand
        </Button>
        <Button variant="secondary" size="lg" onClick={onDouble} disabled={busy || !canDouble}>
          2× Double
        </Button>
      </div>
    </div>
  );
}

function WaitingControls({
  isHost,
  onStart,
  playerCount,
  code,
}: {
  isHost: boolean;
  onStart: () => void;
  playerCount: number;
  code: string;
}) {
  const toast = useToast();
  const share = async () => {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}#/room/${code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Gully Ctrl', text: `Join my table! Code ${code}`, url });
        return;
      } catch {
        /* cancelled */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.push({ kind: 'success', message: 'Invite link copied!' });
    } catch {
      toast.push({ kind: 'info', message: url });
    }
  };

  return (
    <div className="px-3">
      <Card className="mb-2 text-center">
        <p className="text-sm text-cream">
          {isHost ? 'Start when your friends are in.' : 'Waiting for the host to start…'}
        </p>
        <p className="mt-1 text-xs text-dusty">
          {playerCount} player{playerCount === 1 ? '' : 's'} seated · up to 6
        </p>
      </Card>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={share}>
          Share code
        </Button>
        <Button onClick={onStart} disabled={!isHost}>
          {isHost ? 'Start game' : 'Host starts'}
        </Button>
      </div>
    </div>
  );
}
