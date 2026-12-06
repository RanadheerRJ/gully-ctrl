-- ─────────────────────────────────────────────────────────────────────────────
--  Harden privileges.
--
--  Supabase grants ALL on every table in `public` to `anon`/`authenticated` by
--  default (via the `postgres` role's default ACL). RLS then decides which ROWS
--  a client can touch — but table-level grants decide which COLUMNS and which
--  VERBS are reachable at all, and they also decide whether RLS is consulted.
--  Three consequences of leaving the defaults in place:
--
--    * `puzzles.answer_hash` is selectable by its owner → the hash *and* the
--      reward are readable, and because the pepper is a stored constant the
--      small answer space can be brute-forced offline for every puzzle.
--    * `chip_transactions … update` reaches a row trigger instead of being
--      forbidden; a trigger is a weaker guarantee than a missing grant.
--    * `round_players` / `game_rounds` are wide open should a policy ever be
--      added by mistake, and `decks` (the shoe) sits under the same blanket.
--
--  This migration replaces the blanket grants with an explicit, minimum
--  surface: read-only views of your own data plus the RPCs that run as
--  SECURITY DEFINER. Everything the game needs happens inside those functions.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Reset the surface for both client roles.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated;
revoke execute on all functions in schema public from public;

-- 2. Client-readable columns only.
--    Own ledger / bonus / puzzle history (RLS pins each to auth.uid()).
grant select on public.chip_transactions,
                public.daily_bonuses,
                public.puzzle_progress,
                public.player_stats
  to authenticated;

--    NB: `puzzles` gets NO grant at all — not even for your own rows. The
--    answer pepper is a stored constant, so `answer_hash` + `reward` is enough
--    to brute-force a small answer space. Puzzle rows are only ever read
--    through `create_puzzle()` / `answer_puzzle()`, and puzzle history is
--    reconstructed from the ledger (`reason = 'puzzle_reward'`).

--    Profiles: read (RLS limits to self / room-mates) and update your avatar.
--    `chips`, `username`, `is_admin` are simply not in the grant, so a direct
--    write fails with 42501 before RLS or the guard trigger is even involved.
grant select on public.profiles to authenticated;
grant update (avatar, last_seen) on public.profiles to authenticated;

--    Rooms: hosts may rename / re-limit their table; everything else (status,
--    host hand-off, game_state) is server-managed inside SECURITY DEFINER fns.
grant select on public.rooms to authenticated;
grant update (name, max_players, min_bet, max_bet, is_private) on public.rooms to authenticated;
grant select on public.room_overview to authenticated;

--    Seats + chat. Seat/host changes go through join/leave/kick/start RPCs —
--    a client may only flip its own ready flag.
grant select on public.room_players, public.room_messages to authenticated;
grant update (is_ready) on public.room_players to authenticated;
grant insert (room_id, user_id, body) on public.room_messages to authenticated;

--    Server-only tables — no grants at all: decks, game_rounds, round_players,
--    login_attempts, account_locks, puzzle_rewards, app_secrets, enums' helpers.

-- 3. The RPCs the client is allowed to call.
grant execute on function
  public.ensure_signup_bonus(uuid),
  public.create_puzzle(smallint),
  public.answer_puzzle(uuid, integer),
  public.claim_daily_bonus(),
  public.my_stats(),
  public.my_rounds(integer),
  public.leaderboard_chips(integer),
  public.leaderboard_week(integer),
  public.create_room(text, text, integer, integer, boolean),
  public.join_room(text),
  public.leave_room(uuid),
  public.kick_player(uuid, uuid),
  public.room_heartbeat(uuid),
  public.room_roster(uuid),
  public.start_game(uuid),
  public.bj_view(uuid),
  public.bj_tick(uuid),
  public.bj_action(uuid, text, integer),
  -- RLS helpers referenced from policies; policies themselves run as the table
  -- owner, but the client also calls these for quick UI checks.
  public.is_room_member(uuid),
  public.is_room_host(uuid),
  public.shares_room_with(uuid),
  public.touch_last_seen()
  to authenticated;

-- 4. Realtime needs the replication identity for chat/lobby, not data access.
alter table public.room_messages replica identity full;
alter table public.rooms replica identity full;

comment on column public.puzzles.answer_hash is
  'sha256(pepper || id || answer). Never granted to clients: the pepper is a stored constant, so exposing the hash would allow offline brute force of a small answer space.';
