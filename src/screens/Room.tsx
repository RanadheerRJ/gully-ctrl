import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Button } from '../components/Button';
import { IconButton } from '../components/Button';
import { Avatar } from '../components/Avatar';
import { useToast } from '../components/Toast';
import { getGame } from '../games/registry';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { playSound, isMuted, toggleMuted } from '../lib/sound';
import { getLocal, setLocal, KEYS } from '../lib/storage';
import type { ChatMessage } from '../lib/types';

const QUICK = ['🔥', '😂', '💀', '👏', '🤑'];

export default function Room() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const profile = useAuth((s) => s.profile);
  const ready = useAuth((s) => s.ready);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [gameType, setGameType] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [Table, setTable] = useState<React.ComponentType<{ roomId: string }> | null>(null);

  // ── join on mount (or whenever auth becomes ready)
  useEffect(() => {
    if (!ready || !code) return;
    if (!profile) return; // the guard below sends guests to login
    let cancelled = false;
    const join = async () => {
      const { data, error: err } = await supabase.rpc('join_room', { p_code: code });
      if (cancelled) return;
      if (err) {
        const map: Record<string, string> = {
          room_not_found: 'No room with that code. Check the link and try again.',
          room_full: 'That table is full.',
          room_closed: 'That room has closed.',
        };
        setError(map[err.message] ?? err.message);
        return;
      }
      const room = (Array.isArray(data) ? data[0] : data) as { id: string; game_type: string };
      setRoomId(room.id);
      setGameType(room.game_type);
      setJoined(true);
      setLocal(KEYS.lastRoom, code!);
      const plugin = getGame(room.game_type);
      if (plugin) {
        const mod = await plugin.table();
        if (!cancelled) setTable(() => mod.default);
      }
    };
    void join();
    return () => {
      cancelled = true;
    };
  }, [ready, code, profile]);

  // leave explicitly when unmounting (seat is freed; host passes on)
  useEffect(() => {
    if (!roomId) return;
    const leave = () => {
      void supabase.rpc('leave_room', { p_room: roomId });
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [roomId]);

  if (!isSupabaseConfigured) {
    return <RoomMessage emoji="⚙️" title="Supabase not configured" body="Add your project keys to play online." />;
  }

  useRoomPresence(roomId);

  if (ready && !profile) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="text-5xl">🎟️</div>
        <h1 className="text-xl text-gold-gradient">Log in to take a seat</h1>
        <p className="max-w-xs text-sm text-dusty">
          You were invited to room <span className="font-num text-gold">{code}</span>.
        </p>
        <Link to="/login">
          <Button size="lg">Log in</Button>
        </Link>
        <Link to="/register" className="text-sm text-dusty underline underline-offset-4">
          Create a nickname — get 100 chips
        </Link>
      </div>
    );
  }

  if (error) {
    return (
      <RoomMessage
        emoji="🚪"
        title="Can’t join this table"
        body={error}
        action={
          <Button onClick={() => navigate('/lobby')} size="lg">
            Back to lobby
          </Button>
        }
      />
    );
  }

  return (
    <div className="relative min-h-dvh">
      <div className="flex items-center justify-between px-3 pt-[calc(var(--safe-top)+0.25rem)]">
        <IconButton label="Back to lobby" onClick={() => navigate('/lobby')} className="h-9 w-9">
          ←
        </IconButton>
        <div className="flex items-center gap-2">
          <IconButton
            label={muted ? 'Unmute sounds' : 'Mute sounds'}
            onClick={() => {
              toggleMuted();
              setMutedState(isMuted());
            }}
            className="h-9 w-9"
          >
            {muted ? '🔇' : '🔊'}
          </IconButton>
          <IconButton label="Open chat" onClick={() => setChatOpen(true)} className="h-9 w-9">
            💬
          </IconButton>
          <Avatar avatar={profile?.avatar} size={34} label={profile?.username} />
        </div>
      </div>

      {!joined || !roomId || !Table ? (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-gold/30 border-t-gold" />
          <p className="text-sm text-dusty">Taking your seat…</p>
        </div>
      ) : (
        <Table roomId={roomId} />
      )}

      <ChatSheet open={chatOpen} onClose={() => setChatOpen(false)} roomId={roomId} gameType={gameType} />
    </div>
  );
}

function RoomMessage({
  emoji,
  title,
  body,
  action,
}: {
  emoji: string;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="text-5xl">{emoji}</div>
      <h1 className="text-xl text-gold-gradient">{title}</h1>
      <p className="max-w-xs text-sm text-dusty">{body}</p>
      {action ?? (
        <Link to="/lobby">
          <Button>Back to lobby</Button>
        </Link>
      )}
    </div>
  );
}

function ChatSheet({
  open,
  onClose,
  roomId,
  gameType,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string | null;
  gameType: string | null;
}) {
  const toast = useToast();
  const profile = useAuth((s) => s.profile);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const lastSent = useRef(0);

  const load = useCallback(async () => {
    if (!roomId) return;
    const { data } = await supabase
      .from('room_messages')
      .select('id, room_id, user_id, body, created_at')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(40);
    if (!data) return;
    const rows = (data as Omit<ChatMessage, 'username'>[]).reverse();
    const ids = [...new Set(rows.map((r) => r.user_id))];
    let names: Record<string, string> = {};
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('id, username').in('id', ids);
      names = Object.fromEntries((people ?? []).map((p) => [p.id, p.username]));
    }
    setMessages(rows.map((r) => ({ ...r, username: names[r.user_id] ?? 'Player' })));
  }, [roomId]);

  useEffect(() => {
    if (!open || !roomId) return;
    void load();
    const channel = supabase
      .channel(`chat:${roomId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'room_messages', filter: `room_id=eq.${roomId}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [open, roomId, load]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open]);

  const send = async (body: string) => {
    if (!roomId || !body.trim() || sending) return;
    const now = Date.now();
    if (now - lastSent.current < 1600) {
      toast.push({ kind: 'info', message: 'One message at a time 🙂' });
      return;
    }
    lastSent.current = now;
    setSending(true);
    const { error } = await supabase.from('room_messages').insert({
      room_id: roomId,
      user_id: profile?.id,
      body: body.trim().slice(0, 240),
    });
    setSending(false);
    if (error) {
      toast.push({ kind: 'error', message: 'Could not send. Slow down a bit.' });
      return;
    }
    setText('');
    playSound('chip', 0.25);
    void load();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-40 flex flex-col justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-midnight/70 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            className="relative flex max-h-[80dvh] flex-col rounded-t-[24px] border-t-2 border-gold/40 bg-night pb-[var(--safe-bottom)]"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          >
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="text-base text-cream">Table chat</h2>
              <IconButton label="Close chat" onClick={onClose} className="h-9 w-9">
                ✕
              </IconButton>
            </div>
            <div ref={listRef} className="no-scrollbar flex-1 overflow-y-auto px-4">
              {messages.length === 0 && <p className="py-6 text-center text-sm text-dusty">Say hi 👋</p>}
              <ul className="space-y-2 pb-2">
                {messages.map((m) => {
                  const mine = m.user_id === profile?.id;
                  return (
                    <li key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm ${
                          mine ? 'bg-gold/20 text-cream' : 'bg-night-2 text-cream/90'
                        }`}
                      >
                        {!mine && <div className="text-[10px] text-gold">{m.username}</div>}
                        <div className={m.body.length <= 3 ? 'text-2xl' : ''}>{m.body}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="px-3 pb-2">
              <div className="mb-2 flex justify-center gap-2">
                {QUICK.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void send(q)}
                    className="min-h-11 min-w-11 rounded-full border border-cream/15 bg-night-2 text-xl active:scale-95"
                    aria-label={`Send ${q}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(text);
                }}
              >
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value.slice(0, 240))}
                  placeholder="Message the table…"
                  aria-label="Chat message"
                  className="min-h-12 flex-1 rounded-xl border-2 border-cream/15 bg-night-2 px-3 text-sm text-cream focus:border-gold focus:outline-none"
                />
                <Button type="submit" disabled={!text.trim() || sending}>
                  Send
                </Button>
              </form>
            </div>
            <p className="px-4 pb-2 text-center text-[10px] text-dusty/70">
              {gameType ? `${gameType} table · ` : ''}play money only · be kind
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Keeps the seat alive while the tab is open (60s reconnect window). */
export function useRoomPresence(roomId: string | null) {
  useEffect(() => {
    if (!roomId) return;
    const beat = () => void supabase.rpc('room_heartbeat', { p_room: roomId });
    beat();
    const id = setInterval(beat, 12000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [roomId]);
}

export function rememberLastRoom(code: string) {
  setLocal(KEYS.lastRoom, code);
}

export function lastRoom(): string | null {
  return getLocal(KEYS.lastRoom);
}
