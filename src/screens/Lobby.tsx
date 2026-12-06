import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { Chip } from '../components/ChipStack';
import { Card } from '../components/Card';
import { Modal } from '../components/Modal';
import { BalancePill } from '../components/BalancePill';
import { GAMES } from '../games/registry';
import { supabase } from '../lib/supabase';
import { PotTicker } from '../games/blackjack/Pot';
import { useAuth } from '../store/auth';
import { useToast } from '../components/Toast';
import { formatChips } from '../lib/format';
import type { Room } from '../lib/types';

export default function Lobby() {
  const profile = useAuth((s) => s.profile);
  const navigate = useNavigate();
  const toast = useToast();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [pot, setPot] = useState<{ pot: number; last_24h: number } | null>(null);

  const load = useCallback(async () => {
    // Sweep dead tables first: the database closes anything that has been quiet
    // for two minutes, so an abandoned room never lingers in this list.
    void supabase.rpc('sweep_rooms');
    const [{ data }, potRes] = await Promise.all([
      supabase
        .from('room_overview')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
      supabase.rpc('casino_pot'),
    ]);
    if (data) setRooms(data as Room[]);
    if (potRes.data) setPot(potRes.data as { pot: number; last_24h: number });
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const channel = supabase
      .channel('lobby')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => void load())
      .subscribe();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      void supabase.removeChannel(channel);
      clearInterval(timer);
    };
  }, [load]);

  const join = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean.length !== 5) {
      toast.push({ kind: 'error', message: 'Room codes are 5 characters.' });
      return;
    }
    navigate(`/room/${clean}`);
  };

  if (!profile) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="text-5xl">🚪</div>
        <h1 className="text-xl text-gold-gradient">Sign in to enter the lobby</h1>
        <Link to="/login">
          <Button>Login</Button>
        </Link>
        <Link to="/register" className="text-sm text-dusty underline">
          New here? Create a nickname
        </Link>
      </div>
    );
  }

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)]">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-xl text-cream">Lobby</h1>
        <div className="flex items-center gap-2">
          <Link to="/pot" aria-label="See the casino pot">
            <motion.div whileTap={{ scale: 0.94 }}>
              <PotTicker pot={pot?.pot ?? 0} last24h={pot?.last_24h} />
            </motion.div>
          </Link>
          <BalancePill />
        </div>
      </header>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <Button onClick={() => setCreateOpen(true)}>+ Create room</Button>
        <Button variant="secondary" onClick={() => join(joinCode)}>
          Join code
        </Button>
      </div>

      <div className="relative mb-4 flex gap-2">
        <input
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 5))}
          placeholder="7KQ2M"
          aria-label="Room code"
          inputMode="text"
          autoCapitalize="characters"
          className="min-h-12 w-full rounded-xl border-2 border-cream/15 bg-night-2 px-4 font-num text-lg tracking-[0.3em] text-cream placeholder:text-dusty/50 focus:border-gold focus:outline-none"
        />
        <Button onClick={() => join(joinCode)}>Join</Button>
      </div>

      {loading ? (
        <ul className="space-y-2" aria-busy="true" aria-label="Loading tables">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="h-[68px] animate-pulse rounded-2xl border border-cream/10 bg-night/50"
            />
          ))}
        </ul>
      ) : rooms.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-2 text-center text-sm text-dusty">
          <span className="text-4xl">🪑</span>
          <p>No tables open yet. Create one and share the code.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rooms.map((room) => (
            <li key={room.id}>
              <Link to={`/room/${room.code}`}>
                <Card className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-cream">{room.name}</span>
                      {room.is_private && <span className="text-xs text-dusty">🔒</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-dusty">
                      <span>{room.game_type}</span>
                      <span>·</span>
                      <span>min {formatChips(room.min_bet)}</span>
                      <span>·</span>
                      <span className="font-num">{room.code}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-num text-sm text-gold">
                      {room.player_count}/{room.max_players}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-dusty">
                      {room.status === 'waiting' ? 'open' : room.status}
                    </div>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <CreateRoomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(code) => {
          setCreateOpen(false);
          navigate(`/room/${code}`);
        }}
      />

      <div className="mt-8 text-center">
        <p className="text-xs text-dusty">Play money only · No real-world value · 18+</p>
      </div>
    </div>
  );
}

function CreateRoomSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (code: string) => void;
}) {
  const toast = useToast();
  const [gameId, setGameId] = useState(GAMES[0]?.id ?? 'blackjack');
  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [minBet, setMinBet] = useState(2);
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const game = GAMES.find((g) => g.id === gameId);

  const create = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('create_room', {
      p_name: name.trim() || `${useAuth.getState().profile?.username ?? 'Gully'}'s table`,
      p_game: gameId,
      p_max_players: maxPlayers,
      p_min_bet: minBet,
      p_is_private: isPrivate,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    toast.push({ kind: 'success', message: 'Room created — share the code!' });
    onCreated((row as { code: string }).code);
  };

  return (
    <Modal open={open} onClose={onClose} title="Create a room">
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs uppercase tracking-wider text-dusty">Game</label>
          <div className="grid grid-cols-2 gap-2">
            {GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGameId(g.id)}
                className={`rounded-xl border-2 p-2 text-left text-sm ${
                  gameId === g.id ? 'border-gold bg-gold/10' : 'border-cream/10 bg-night-2'
                }`}
              >
                <span className="mr-1">{g.emoji}</span>
                {g.name}
                {GAMES.length === 1 && (
                  <span className="ml-1 rounded bg-mint/15 px-1 text-[10px] text-mint">soon+</span>
                )}
              </button>
            ))}
          </div>
          {game && <p className="mt-1 text-xs text-dusty">{game.blurb}</p>}
        </div>

        <div>
          <label
            htmlFor="room-name"
            className="mb-1 block text-xs uppercase tracking-wider text-dusty"
          >
            Table name
          </label>
          <input
            id="room-name"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 32))}
            placeholder="Chai & Cards"
            className="min-h-12 w-full rounded-xl border-2 border-cream/15 bg-night-2 px-3 text-cream placeholder:text-dusty/50 focus:border-gold focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="mb-1 block text-xs uppercase tracking-wider text-dusty">Players</span>
            <div className="flex gap-1">
              {[2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMaxPlayers(n)}
                  aria-pressed={maxPlayers === n}
                  className={`h-11 flex-1 rounded-lg border font-num text-sm ${
                    maxPlayers === n
                      ? 'border-gold bg-gold text-[#2A1704]'
                      : 'border-cream/15 bg-night-2'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between">
              <span className="text-xs uppercase tracking-wider text-dusty">Min bet</span>
              <span className="font-num text-xs text-cream">
                {formatChips(minBet)}–{formatChips(minBet * 20)} chips a hand
              </span>
            </div>
            <div className="flex gap-1">
              {[2, 5, 10, 25, 50, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMinBet(n)}
                  aria-pressed={minBet === n}
                  aria-label={`Minimum bet ${n} chips`}
                  className={`flex h-12 flex-1 flex-col items-center justify-center rounded-xl border-2 ${
                    minBet === n
                      ? 'border-gold bg-gold text-[#2A1704]'
                      : 'border-cream/15 bg-night-2 text-dusty'
                  }`}
                >
                  <Chip denom={n} size={22} />
                  <span className="mt-0.5 font-num text-[11px] leading-none">{n}</span>
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-dusty">
              Everyone starts each hand at this stake. Bigger minimums, bigger swings.
            </p>
          </div>
        </div>

        <label className="flex items-center justify-between rounded-xl border border-cream/10 bg-night-2 p-3">
          <span className="text-sm">
            Private room{' '}
            <span className="block text-xs text-dusty">Only people with the code can join</span>
          </span>
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setPrivate(e.target.checked)}
            className="h-6 w-6 accent-gold"
          />
        </label>

        {error && <p className="text-sm text-chilli">{error}</p>}
        <Button full size="lg" onClick={create} loading={busy}>
          Create room
        </Button>
      </div>
    </Modal>
  );
}
