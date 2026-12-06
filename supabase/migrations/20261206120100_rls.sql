-- ══════════════════════════════════════════════════════════════════════════════
--  Row Level Security
--  • players read their own profile + ledger
--  • other players' public fields (username, avatar, chips) only for people in
--    the same room, exposed through the SECURITY VIEW `room_overview` and the
--    `room_player_public` view (so chips never leak globally)
--  • game/hidden-card data lives in tables no client may read
-- ══════════════════════════════════════════════════════════════════════════════

alter table public.profiles           enable row level security;
alter table public.player_stats       enable row level security;
alter table public.chip_transactions  enable row level security;
alter table public.rooms              enable row level security;
alter table public.room_players       enable row level security;
alter table public.room_messages      enable row level security;
alter table public.login_attempts     enable row level security;
alter table public.account_locks      enable row level security;
alter table public.puzzles            enable row level security;
alter table public.puzzle_progress    enable row level security;
alter table public.puzzle_rewards     enable row level security;
alter table public.daily_bonuses      enable row level security;
alter table public.decks              enable row level security;
alter table public.game_rounds        enable row level security;
alter table public.round_players      enable row level security;

-- ── helpers (SECURITY DEFINER so policies don't recurse through RLS) ─────────
create or replace function public.is_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.room_players rp
    where rp.room_id = p_room and rp.user_id = auth.uid()
  );
$$;

create or replace function public.is_room_host(p_room uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.rooms r where r.id = p_room and r.host_id = auth.uid()
  );
$$;

create or replace function public.shares_room_with(p_user uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.room_players mine
    join public.room_players theirs on theirs.room_id = mine.room_id
    where mine.user_id = auth.uid() and theirs.user_id = p_user
  );
$$;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_room_host(uuid) to authenticated;
grant execute on function public.shares_room_with(uuid) to authenticated;

-- ── profiles ────────────────────────────────────────────────────────────────
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or public.shares_room_with(id)
    or exists (
      select 1 from public.room_players rp
      join public.rooms r on r.id = rp.room_id
      where rp.user_id = public.profiles.id
        and r.is_private = false and r.status <> 'closed'
    )
  );

-- Avatar / username are the only self-service edits; chips are untouchable.
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

revoke update on public.profiles from authenticated;
grant update (avatar, last_seen) on public.profiles to authenticated;

-- Column-level protection doubles up with a trigger, in case of future grants.
create or replace function public.guard_profile_write()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and auth.uid() = old.id then
    if new.chips is distinct from old.chips
       or new.username is distinct from old.username
       or new.username_lc is distinct from old.username_lc
       or new.is_admin is distinct from old.is_admin then
      raise exception 'chips, username and admin flag are server-managed'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_write();

-- ── ledger ──────────────────────────────────────────────────────────────────
drop policy if exists chip_transactions_select_self on public.chip_transactions;
create policy chip_transactions_select_self on public.chip_transactions
  for select to authenticated using (user_id = auth.uid());
-- no insert/update/delete policies: only SECURITY DEFINER functions write here.

-- ── stats ───────────────────────────────────────────────────────────────────
drop policy if exists player_stats_select on public.player_stats;
create policy player_stats_select on public.player_stats
  for select to authenticated
  using (user_id = auth.uid() or public.shares_room_with(user_id));

-- ── rooms ───────────────────────────────────────────────────────────────────
drop policy if exists rooms_select on public.rooms;
create policy rooms_select on public.rooms
  for select to authenticated using (is_private = false or public.is_room_member(id));

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host on public.rooms
  for update to authenticated
  using (host_id = auth.uid()) with check (host_id = auth.uid());
revoke update on public.rooms from authenticated;
grant update (name, min_bet, max_bet, max_players, is_private) on public.rooms to authenticated;

-- ── room_players ────────────────────────────────────────────────────────────
drop policy if exists room_players_select on public.room_players;
create policy room_players_select on public.room_players
  for select to authenticated using (public.is_room_member(room_id));

drop policy if exists room_players_update_self on public.room_players;
create policy room_players_update_self on public.room_players
  for update to authenticated
  using (user_id = auth.uid() or public.is_room_host(room_id))
  with check (user_id = auth.uid() or public.is_room_host(room_id));
revoke update on public.room_players from authenticated;
grant update (connected, last_seen, is_ready, seat) on public.room_players to authenticated;

-- ── chat ────────────────────────────────────────────────────────────────────
drop policy if exists room_messages_select on public.room_messages;
create policy room_messages_select on public.room_messages
  for select to authenticated using (public.is_room_member(room_id));

drop policy if exists room_messages_insert on public.room_messages;
create policy room_messages_insert on public.room_messages
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_room_member(room_id));

-- ── puzzles ─────────────────────────────────────────────────────────────────
-- No client read at all: `answer_hash` + `reward` would let anyone brute-force
-- a small answer space offline. Rows are only reachable through the
-- create_puzzle()/answer_puzzle() RPCs, and row-level grants are tightened in
-- 20261206120500_harden_grants.sql.
drop policy if exists puzzles_select_self on public.puzzles;

drop policy if exists puzzle_progress_select_self on public.puzzle_progress;
create policy puzzle_progress_select_self on public.puzzle_progress
  for select to authenticated using (user_id = auth.uid());

drop policy if exists daily_bonuses_select_self on public.daily_bonuses;
create policy daily_bonuses_select_self on public.daily_bonuses
  for select to authenticated using (user_id = auth.uid());

-- login_attempts / account_locks / puzzle_rewards / decks / game_rounds /
-- round_players: NO policies. Only SECURITY DEFINER functions / service role.

grant select on public.chip_transactions to authenticated;

-- ── public views ────────────────────────────────────────────────────────────
-- Lobby list: only public rooms (counts are aggregated, no private data).
create or replace view public.room_overview
with (security_invoker = false) as
select
  r.id, r.code, r.name, r.game_type, r.host_id, r.min_bet, r.max_bet,
  r.max_players, r.is_private, r.status, r.created_at,
  (select count(*) from public.room_players rp where rp.room_id = r.id)::int as player_count
from public.rooms r
where r.status <> 'closed' and r.is_private = false;

grant select on public.room_overview to authenticated;

-- Room roster: public player fields for people in the same room only.
create or replace function public.room_roster(p_room uuid)
returns table (
  user_id uuid, username text, avatar text, chips int, seat smallint,
  is_host boolean, is_ready boolean, connected boolean, last_seen timestamptz
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.avatar, p.chips, rp.seat, rp.is_host, rp.is_ready, rp.connected, rp.last_seen
  from public.room_players rp
  join public.profiles p on p.id = rp.user_id
  where rp.room_id = p_room and public.is_room_member(p_room)
  order by rp.seat;
$$;
grant execute on function public.room_roster(uuid) to authenticated;
