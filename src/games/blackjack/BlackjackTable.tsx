import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ChipStack } from '../../components/ChipStack';
import { CardRow, HandTotal, PlayingCard } from '../../components/PlayingCard';
import { Confetti, useToast } from '../../components/Toast';
import { useAuth } from '../../store/auth';
import { useRoom } from '../../store/room';
import { invokeFn, supabase } from '../../lib/supabase';
import { playSound, playUi, vibrate } from '../../lib/sound';
import { formatChips } from '../../lib/format';
import type { BjView } from '../../lib/blackjackTypes';
import type { TableProps } from '../types';
import { RescuePuzzle } from '../../screens/Earn';
import { Dealer, type DealerMood } from './Dealer';
import { PotTicker } from './Pot';

/** Chip denominations offered at the table, smallest first. */
const BET_STEPS = [2, 5, 10, 25, 50, 100, 250];
/** How often we ask the server for the authoritative table. */
const POLL_MS = 1200;
/** Watchdog: flip a stuck table forward if the poll cannot reach the server. */
const STALL_MS = 8000;
/** Hard local floor for a decision, even if the server clock drifts. */
const TURN_GRACE_MS = 7000;
/** Empty for this long and the server closes the room. */
const ROOM_IDLE_MS = 2 * 60_000;

export default function BlackjackTable({ roomId }: TableProps) {
  const toast = useToast();
  const reduced = useReducedMotion();
  const profile = useAuth((s) => s.profile);
  const refreshProfile = useAuth((s) => s.refreshProfile);
  const { view, setView } = useRoom();
  const [busy, setBusy] = useState(false);
  const [bet, setBet] = useState(2);
  const [rescueOpen, setRescueOpen] = useState(false);
  const [burst, setBurst] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [seated, setSeated] = useState(1);
  const [stalled, setStalled] = useState(false);

  // ── refs that let the poll react to changes without re-subscribing
  const lastRoundRef = useRef<string | null>(null);
  const dealtRef = useRef({ mine: 0, dealer: 0, others: 0 });
  const moodRef = useRef<DealerMood>('idle');
  const turnKeyRef = useRef<string | null>(null);
  const settlementRef = useRef<string | null>(null);
  const lastChipsRef = useRef<number>(profile?.chips ?? 0);
  const lastSyncRef = useRef(Date.now());
  const kickedRef = useRef(false);
  // Deadlines are absolute server timestamps. A phone whose clock is a minute
  // fast would otherwise think its turn expired on arrival and auto-stand.
  const skewRef = useRef(0);

  const apply = useCallback(
    (next: BjView | null) => {
      setView(next);
      if (!next) return;
      if (next.server_time) {
        skewRef.current = Date.now() - new Date(next.server_time).getTime();
      }
      const chips = next.you?.chips;
      if (typeof chips === 'number') useAuth.getState().applyChips(chips);
    },
    [setView],
  );

  const call = useCallback(
    async (action: 'tick' | 'bet' | 'hit' | 'stand' | 'double', amount = 0) => {
      const { data, error } = await invokeFn<{ view: BjView }>('blackjack-action', {
        roomId,
        action,
        amount,
      });
      return { view: data?.view ?? null, error };
    },
    [roomId],
  );

  /* ────────────────────────────────────────── polling */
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
        lastSyncRef.current = Date.now();
        setStalled(false);
        apply(data.view);
        return;
      }
      failures += 1;
      if (failures === 3) {
        toast.push({
          kind: 'error',
          message: error?.message ?? 'Lost the connection to the table. Retrying…',
        });
      }
      // A table that stops moving looks like a frozen app. After a few missed
      // beats we say so and offer a nudge the player can trust.
      if (Date.now() - lastSyncRef.current > STALL_MS) setStalled(true);
    };
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 120);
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
  const minBet = view?.room.min_bet ?? 2;
  const maxBet = view?.room.max_bet ?? 500;
  const seats = view?.players ?? [];
  const others = seats.filter((p) => p.user_id !== profile?.id);

  /* ────────────────────────────────────────── sound + haptics + dealer mood */
  useEffect(() => {
    if (!round) return;

    // new round → reset the counters that drive "a card just appeared"
    if (lastRoundRef.current !== round.id) {
      lastRoundRef.current = round.id;
      dealtRef.current = { mine: 0, dealer: 0, others: 0 };
      moodRef.current = 'idle';
    }

    const mine = you?.hands?.[0]?.cards.length ?? 0;
    const dealer = round.dealer_cards.length ?? 0;
    const theirCards = others.reduce((n, p) => n + (p.hands[0]?.cards.length ?? 0), 0);

    // Deal a card for each new card anywhere on the felt. Playing a burst of
    // swishes (one per card, staggered) is what makes a deal sound like a deal.
    const newMine = Math.max(0, mine - dealtRef.current.mine);
    const newDealer = Math.max(0, dealer - dealtRef.current.dealer);
    const newOthers = Math.max(0, theirCards - dealtRef.current.others);
    const fresh = newMine + newDealer + newOthers;

    if (fresh > 0 && phase !== 'betting') {
      for (let i = 0; i < Math.min(fresh, 6); i++) {
        window.setTimeout(() => playUi('deal'), i * 120);
      }
      vibrate(6);
      // The dealer's own draws get a heavier, closer sound than the deal.
      if (newDealer > 0 && phase === 'dealer') {
        window.setTimeout(() => playUi('flip'), 90);
        vibrate([8, 30, 8]);
      }
    }
    dealtRef.current = { mine, dealer, others: theirCards };

    // Dealer mood drives the 3D figure.
    if (phase === 'dealer') moodRef.current = 'drawing';
    else if (phase === 'payout') moodRef.current = 'reveal';
    else if (phase === 'player_turns' && dealer > 0 && round.dealer_hidden)
      moodRef.current = 'idle';
    else if (phase === 'betting') moodRef.current = 'dealing';
    else moodRef.current = 'idle';

    // Your turn: a two-note chime + a haptic nudge, once per turn.
    const turnKey = `${round.id}:${round.seat_turn}:${phase}`;
    if (isMyTurn && turnKeyRef.current !== turnKey) {
      turnKeyRef.current = turnKey;
      playUi('turn');
      vibrate([12, 60, 12]);
    }

    // Settlement: one celebration or one groan per round, never both.
    if (phase === 'done' && settlementRef.current !== round.id) {
      settlementRef.current = round.id;
      const me = seats.find((p) => p.user_id === profile?.id);
      if (me?.settled) {
        if (me.result === 'blackjack') {
          playUi('blackjack');
          playSound('win', 0.55);
          vibrate([10, 40, 20, 40, 10, 40, 20]);
          setBurst((b) => b + 1);
        } else if (me.net > 0) {
          playUi('win');
          playSound('win', 0.45);
          vibrate([10, 40, 20, 40, 10]);
          setBurst((b) => b + 1);
        } else if (me.result === 'bust') {
          playUi('bust');
          vibrate(35);
        } else if (me.net < 0) {
          playUi('lose');
          vibrate(25);
        }
        void refreshProfile();
      }
    }
  }, [
    phase,
    round?.id,
    round?.seat_turn,
    you?.hands?.[0]?.cards.length,
    round?.dealer_cards.length,
    isMyTurn,
    others,
    seats,
    profile?.id,
    refreshProfile,
  ]);

  /* ────────────────────────────────────────── turn clock ticks */
  const serverNow = now - skewRef.current;
  const secondsToDeadline = useMemo(() => {
    if (!round?.deadline) return null;
    return Math.max(0, Math.ceil((new Date(round.deadline).getTime() - serverNow) / 1000));
  }, [round?.deadline, serverNow]);

  useEffect(() => {
    if (!isMyTurn || secondsToDeadline === null) return;
    if (secondsToDeadline <= 3 && secondsToDeadline > 0) playUi('turn', 3 - secondsToDeadline + 1);
  }, [isMyTurn, secondsToDeadline]);

  /* ────────────────────────────────────────── local safety net */
  // The server enforces the clock, but if the network blips mid-turn the player
  // would sit frozen while everyone else waits. Stand locally, once.
  const guardedTurnRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isMyTurn || secondsToDeadline === null) return;
    const elapsed = round?.deadline ? Date.now() - (new Date(round.deadline).getTime() - 9000) : 0;
    if (elapsed < TURN_GRACE_MS) return;
    const key = `${round?.id}:${round?.seat_turn}`;
    if (guardedTurnRef.current === key) return;
    guardedTurnRef.current = key;
    void call('stand');
  }, [isMyTurn, secondsToDeadline, round?.deadline, round?.id, round?.seat_turn, call, serverNow]);

  /* ────────────────────────────────────────── presence + idle cleanup */
  useEffect(() => {
    let alive = true;
    const beat = async () => {
      const { data } = await supabase.rpc('room_heartbeat', { p_room: roomId });
      void data;
      if (!alive) return;
      // The database closes a room two minutes after the last sign of life.
      // Tell the player before it happens so they do not lose a bet to silence.
    };
    void beat();
    const beatId = setInterval(() => void beat(), 12000);

    // If the host closed the room (idle cleanup), show it rather than freezing.
    const watch = setInterval(async () => {
      const { data } = await supabase.from('rooms').select('status').eq('id', roomId).maybeSingle();
      if (!alive || !data) return;
      if (data.status === 'closed' && !kickedRef.current) {
        kickedRef.current = true;
        toast.push({
          kind: 'info',
          message: 'This table closed after two quiet minutes.',
          actionLabel: 'Lobby',
          onAction: () => {
            window.location.hash = '#/lobby';
          },
        });
      }
    }, 20000);

    return () => {
      alive = false;
      clearInterval(beatId);
      clearInterval(watch);
    };
  }, [roomId, toast]);

  // Track how many people are actually watching, for the idle notice.
  useEffect(() => {
    const live = seats.filter((p) => p.connected).length;
    setSeated(Math.max(1, live));
  }, [seats]);

  /* ────────────────────────────────────────── low balance rescue */
  useEffect(() => {
    if (!profile) return;
    if (profile.chips < minBet && (phase === 'betting' || !myBet)) setRescueOpen(true);
  }, [profile, minBet, phase, myBet]);

  useEffect(() => {
    if (!profile) return;
    if (profile.chips !== lastChipsRef.current) lastChipsRef.current = profile.chips;
  }, [profile]);

  /* ────────────────────────────────────────── actions */
  const act = async (action: 'bet' | 'hit' | 'stand' | 'double', amount = 0) => {
    if (busy) return;
    setBusy(true);
    vibrate(8);
    // Optimistic feedback: the sound lands with the tap, not with the round trip.
    if (action === 'bet') {
      playUi('bet');
      playUi('chips');
    }
    if (action === 'hit' || action === 'double') playUi('deal');
    if (action === 'stand') playUi('select');

    const { view: next, error } = await call(action, amount);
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
      playUi('lose');
      toast.push({ kind: 'error', message: friendly[error.code] ?? error.message });
      if (error.code === 'insufficient_chips') setRescueOpen(true);
      return;
    }
    if (next) apply(next);
  };

  const startGame = async () => {
    const { error } = await supabase.rpc('start_game', { p_room: roomId });
    if (error) toast.push({ kind: 'error', message: error.message });
    else {
      // Opening a table deserves its own fanfare.
      playUi('turn');
      playUi('chips');
      const { view: next } = await call('tick');
      if (next) apply(next);
    }
  };

  const [deckFlourish, setDeckFlourish] = useState(false);
  const shuffle = () => {
    setDeckFlourish(true);
    playUi('deal');
    playUi('flip');
    vibrate([6, 24, 6, 24, 6]);
    window.setTimeout(() => setDeckFlourish(false), 900);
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
    const { view: next } = await call('tick');
    if (next) apply(next);
  };

  const myHand = you?.hands?.[0];
  const myCards = myHand?.cards ?? [];
  const myTotal = useMemo(() => handTotal(myCards), [myCards]);
  const dealerCards = round?.dealer_cards ?? [];

  const mood: DealerMood =
    phase === 'done'
      ? dealerCards.length > 0
        ? 'reveal'
        : 'idle'
      : phase === 'dealer'
        ? 'drawing'
        : phase === 'betting'
          ? 'dealing'
          : 'idle';

  const heldCard =
    phase === 'dealer' && dealerCards.length > 0 ? dealerCards[dealerCards.length - 1] : undefined;

  const bettingEndsAt = round?.deadline ? new Date(round.deadline).getTime() : null;
  const bettingLeft = bettingEndsAt
    ? Math.max(0, Math.ceil((bettingEndsAt - serverNow) / 1000))
    : null;

  return (
    <div className="relative flex min-h-dvh flex-col">
      <Confetti burstKey={burst} chips />
      <RescuePuzzle open={rescueOpen} minBet={minBet} onClose={() => setRescueOpen(false)} />

      {/* ── top bar */}
      <div className="flex items-center justify-between gap-2 px-3 pt-[calc(var(--safe-top)+0.5rem)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-lg border border-gold/40 px-2 py-1 font-num text-[11px] tracking-widest text-gold">
            {view?.room.code ?? '·····'}
          </span>
          <span className="truncate text-sm text-cream">{view?.room.name ?? 'Blackjack'}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PotTicker pot={view?.pot?.pot ?? 0} last24h={view?.pot?.last_24h} />
          <span className="rounded-full border border-gold/30 bg-night/70 px-2.5 py-1 font-num text-sm text-gold">
            {formatChips(profile?.chips ?? you?.chips ?? 0)}
          </span>
        </div>
      </div>

      {stalled && (
        <div className="mx-3 mt-1 rounded-lg border border-marigold/50 bg-marigold/10 px-2 py-1 text-[11px] text-cream">
          Table is quiet — retrying…{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              playUi('tap');
              void call('tick');
            }}
          >
            nudge it
          </button>
        </div>
      )}

      {/* ── felt table */}
      <div className="relative mx-2 mt-2 flex-1 overflow-hidden rounded-[28px] felt-surface">
        <div className="pointer-events-none absolute inset-0 rounded-[28px] border-2 border-gold/25" />
        <div className="pointer-events-none absolute inset-3 rounded-[22px] border border-cream/10" />
        <div className="pointer-events-none absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 text-center opacity-[0.06]">
          <div className="font-display text-4xl leading-none text-cream">BLACKJACK</div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.4em] text-cream">pays 3 to 2</div>
        </div>

        {/* ── the dealer's end of the table */}
        <div className="relative z-10 flex items-start justify-center gap-3 px-3 pt-2">
          <div className="flex flex-col items-center">
            <span className="mb-1 rounded-full bg-midnight/70 px-2 py-0.5 text-[10px] uppercase tracking-wider text-dusty">
              Dealer
            </span>
            <div className="flex items-end gap-1">
              <Dealer mood={mood} card={heldCard} />
            </div>
          </div>

          <div className="flex min-h-[96px] flex-col items-center justify-center pt-6">
            <div className="flex items-center gap-1.5">
              <CardRow
                cards={dealerCards}
                hidden={!!round?.dealer_hidden && dealerCards.length > 0}
                size="sm"
              />
            </div>
            {dealerCards.length > 0 && (
              <div className="mt-1 flex items-center gap-1">
                {round?.dealer_hidden ? (
                  <span className="rounded-full bg-midnight/80 px-2 font-num text-xs text-cream ring-1 ring-cream/20">
                    {round.dealer_total ?? 0} +
                  </span>
                ) : (
                  <HandTotal total={round?.dealer_total ?? 0} cards={dealerCards} />
                )}
                {phase === 'dealer' && (
                  <motion.span
                    className="rounded-full bg-gold/20 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-gold"
                    animate={{ opacity: [1, 0.35, 1] }}
                    transition={{ duration: 1.1, repeat: Infinity }}
                  >
                    drawing
                  </motion.span>
                )}
              </div>
            )}
            {/* shoe + the shuffle tap */}
            <button
              type="button"
              onClick={shuffle}
              aria-label="Shuffle sound"
              className="mt-2 flex items-center gap-1 rounded-md border border-gold/20 bg-midnight/40 px-2 py-1 text-[9px] uppercase tracking-wider text-dusty active:scale-95"
            >
              <motion.span
                animate={deckFlourish ? { rotate: [0, 18, -14, 0], y: [0, -3, 0] } : {}}
                transition={{ duration: 0.8 }}
                className="inline-block"
              >
                🂠
              </motion.span>
              6 decks
            </button>
          </div>
        </div>

        {/* ── felt pot: every chip staked this round */}
        {round && (round.felt ?? 0) > 0 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative z-10 mx-auto mt-1 flex w-fit items-center gap-2 rounded-full border border-gold/25 bg-midnight/55 px-3 py-1"
          >
            <ChipStack amount={round.felt ?? 0} size={16} label={false} />
            <span className="font-num text-[11px] text-cream">
              {formatChips(round.felt ?? 0)} on the felt
            </span>
          </motion.div>
        )}

        {/* ── other players */}
        <div className="relative z-10 mt-2 grid grid-cols-2 gap-2 px-3 sm:grid-cols-3">
          {others.map((p) => {
            const active = round?.seat_turn === p.seat && phase === 'player_turns';
            return (
              <div
                key={p.user_id}
                className={`rounded-2xl border px-2 py-1.5 transition ${
                  active
                    ? 'border-gold bg-gold/10 shadow-glow-gold'
                    : 'border-cream/10 bg-midnight/35'
                } ${p.connected ? '' : 'opacity-50'}`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-base leading-none">{p.avatar}</span>
                  <span className="truncate text-[11px] font-semibold text-cream">
                    {p.username}
                  </span>
                  {p.is_host && <span title="Host">👑</span>}
                </div>
                <div className="mt-1 flex min-h-7 items-start">
                  <CardRow cards={p.hands[0]?.cards ?? []} size="xs" />
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <HandTotal total={p.hand_totals[0] ?? 0} cards={p.hands[0]?.cards ?? []} />
                  {p.bet > 0 && <ChipStack amount={p.bet} size={16} />}
                </div>
                {active && <TurnTimer deadline={round?.deadline ?? null} now={now} compact />}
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
            );
          })}
        </div>

        {/* ── my hand */}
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
                  if (me.net > 0)
                    return `${me.result === 'blackjack' ? 'BLACKJACK! ' : 'YOU WIN '}+${me.net}`;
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
            seated={seated}
            code={view.room.code}
            now={now}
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
            seconds={bettingLeft}
            onBet={() => void act('bet', bet)}
            busy={busy}
          />
        ) : canBet && myBet > 0 ? (
          <div className="px-3 text-center">
            <p className="mb-1 font-num text-xs text-dusty">
              Bet placed: {myBet} · dealing in {bettingLeft ?? 0}s
            </p>
            <ChipStack amount={myBet} size={22} />
          </div>
        ) : isMyTurn ? (
          <ActionControls
            onHit={() => void act('hit')}
            onStand={() => void act('stand')}
            onDouble={() => void act('double')}
            canDouble={
              (myHand?.cards.length ?? 0) === 2 &&
              (profile?.chips ?? 0) >= myBet &&
              !myHand?.doubled
            }
            busy={busy}
            seconds={secondsToDeadline}
            reduced={!!reduced}
          />
        ) : (
          <div className="px-3 text-center">
            <p className="text-xs text-dusty">
              {phase === 'dealer'
                ? 'Dealer is drawing…'
                : phase === 'payout'
                  ? 'Paying out…'
                  : phase === 'done'
                    ? 'Round over — next hand shortly…'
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

/** Best total for a hand, aces flexed — local mirror of bj_total for the UI. */
function handTotal(cards: string[]): number {
  if (cards.length === 0) return 0;
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const r = c.slice(0, 1);
    total += r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r);
    if (r === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

/** A shrinking ring + countdown for whoever is on the clock. */
function TurnTimer({
  deadline,
  now,
  compact,
}: {
  deadline: string | null;
  now: number;
  compact?: boolean;
}) {
  const total = 9000;
  const left = deadline ? Math.max(0, new Date(deadline).getTime() - now) : 0;
  const pct = Math.max(0, Math.min(1, left / total));
  const urgent = left <= 3000;
  const size = compact ? 22 : 40;
  const stroke = compact ? 2.5 : 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <div className="flex items-center justify-center gap-1">
      <span className="relative inline-flex" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(245,241,227,0.15)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={urgent ? '#E63946' : '#F5B335'}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - pct)}
            style={{ transition: 'stroke-dashoffset 120ms linear' }}
          />
        </svg>
        <span
          className={`absolute inset-0 flex items-center justify-center font-num ${
            compact ? 'text-[9px]' : 'text-xs'
          } ${urgent ? 'text-chilli' : 'text-cream'}`}
        >
          {Math.ceil(left / 1000)}
        </span>
      </span>
    </div>
  );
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
  const options = BET_STEPS.filter((s) => s >= min && s <= max);
  const chips = options.length ? options : [min];

  return (
    <div className="px-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-dusty">
        <span>Place your bet · min {min}</span>
        {seconds !== null && (
          <span className={`font-num ${seconds <= 5 ? 'text-chilli' : 'text-gold'}`}>
            {seconds}s left
          </span>
        )}
      </div>

      {/* chip buttons, small to large — tapping one plays the chip sound */}
      <div className="mb-2 flex items-end justify-center gap-1.5">
        {chips.map((s) => {
          const active = bet === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => {
                setBet(Math.min(s, max));
                playUi('chips');
                vibrate(6);
              }}
              aria-pressed={active}
              className={`flex flex-col items-center gap-1 rounded-xl px-1 py-1 transition ${
                active ? 'scale-105' : 'opacity-70 active:scale-95'
              }`}
            >
              <ChipStack amount={s} size={active ? 34 : 26} label={false} />
              <span className={`font-num text-[10px] ${active ? 'text-gold' : 'text-dusty'}`}>
                {s}
              </span>
            </button>
          );
        })}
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
  reduced,
}: {
  onHit: () => void;
  onStand: () => void;
  onDouble: () => void;
  canDouble: boolean;
  busy: boolean;
  seconds: number | null;
  reduced: boolean;
}) {
  const remaining = seconds ?? 0;
  const urgent = remaining <= 3;

  return (
    <div className="px-3">
      <div className="mb-2 flex items-center justify-center gap-2">
        <motion.span
          className={`text-[11px] font-bold uppercase tracking-wider ${
            urgent ? 'text-chilli' : 'text-gold'
          }`}
          animate={urgent && !reduced ? { scale: [1, 1.08, 1] } : {}}
          transition={{ duration: 0.7, repeat: Infinity }}
        >
          Your turn
        </motion.span>
        {seconds !== null && <span className="font-num text-[11px] text-dusty">{seconds}s</span>}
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
  seated,
  code,
  now,
}: {
  isHost: boolean;
  onStart: () => void;
  playerCount: number;
  seated: number;
  code: string;
  now: number;
}) {
  const toast = useToast();
  const [since] = useState(() => Date.now());
  const idleLeft = Math.max(0, Math.ceil((ROOM_IDLE_MS - (now - since)) / 1000));

  const share = async () => {
    playUi('chips');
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
          {playerCount} seated of 6 · {seated} connected
        </p>
        {idleLeft < ROOM_IDLE_MS / 1000 && (
          <p className="mt-1 text-[10px] text-dusty/70">
            An empty table closes itself after 2 quiet minutes.
          </p>
        )}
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
