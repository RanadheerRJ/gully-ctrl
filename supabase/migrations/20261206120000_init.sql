-- ══════════════════════════════════════════════════════════════════════════════
--  Gully Ctrl — core schema
--  • every chip mutation goes through append-only ledger + SECURITY DEFINER fns
--  • RLS on every table; clients can never write chips or game outcomes
-- ══════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto with schema extensions;

-- ────────────────────────────────────────────────────────────── enums
do $$ begin
  create type public.tx_reason as enum (
    'signup_bonus', 'puzzle_reward', 'bet', 'win', 'push', 'daily_bonus', 'refund', 'streak_bonus', 'adjustment'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.room_status as enum ('waiting', 'playing', 'closed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.room_action as enum ('join', 'leave', 'kick', 'start', 'rejoin');
exception when duplicate_object then null; end $$;

-- ────────────────────────────────────────────────────────────── tables

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique
                check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  username_lc   text generated always as (lower(username)) stored unique,
  avatar        text not null default '🦁',
  chips         integer not null default 100 check (chips >= 0),
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);

-- derived lifetime stats (maintained by the blackjack engine)
create table if not exists public.player_stats (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  rounds_played  integer not null default 0,
  rounds_won     integer not null default 0,
  rounds_lost    integer not null default 0,
  rounds_pushed  integer not null default 0,
  blackjacks     integer not null default 0,
  biggest_win    integer not null default 0,
  updated_at     timestamptz not null default now()
);

create table if not exists public.chip_transactions (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  amount        integer not null check (amount <> 0),
  reason        public.tx_reason not null,
  ref_id        text,
  balance_after integer not null check (balance_after >= 0),
  created_at    timestamptz not null default now()
);
create index if not exists chip_transactions_user_idx
  on public.chip_transactions (user_id, created_at desc);
-- A user can only ever be paid once per reference (round payout / daily bonus / puzzle).
create unique index if not exists chip_transactions_unique_ref
  on public.chip_transactions (user_id, reason, ref_id)
  where ref_id is not null;

create table if not exists public.rooms (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9]{5}$'),
  name          text not null check (char_length(name) between 1 and 40),
  game_type     text not null default 'blackjack' check (game_type ~ '^[a-z_]{2,24}$'),
  host_id       uuid not null references public.profiles (id) on delete cascade,
  min_bet       integer not null default 10 check (min_bet >= 1),
  max_bet       integer not null default 500 check (max_bet >= min_bet),
  max_players   integer not null default 4 check (max_players between 2 and 6),
  is_private    boolean not null default false,
  status        public.room_status not null default 'waiting',
  game_state    jsonb not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists rooms_public_idx on public.rooms (is_private, created_at desc);

create table if not exists public.room_players (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  seat        smallint not null check (seat between 0 and 5),
  is_host     boolean not null default false,
  is_ready    boolean not null default false,
  connected   boolean not null default true,
  joined_at   timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  unique (room_id, user_id),
  unique (room_id, seat)
);

create table if not exists public.room_messages (
  id          bigserial primary key,
  room_id     uuid not null references public.rooms (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 240),
  created_at  timestamptz not null default now()
);
create index if not exists room_messages_room_idx on public.room_messages (room_id, created_at desc);

-- ────────────────────────────────────────────────────────────── auth brute-force
create table if not exists public.login_attempts (
  id          bigserial primary key,
  username_lc text not null,
  ip          text not null default '',
  ok          boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists login_attempts_user_idx
  on public.login_attempts (username_lc, created_at desc);
create index if not exists login_attempts_ip_idx
  on public.login_attempts (ip, created_at desc);

create table if not exists public.account_locks (
  username_lc  text primary key,
  locked_until timestamptz not null,
  fails        integer not null default 0,
  updated_at   timestamptz not null default now()
);

-- ────────────────────────────────────────────────────────────── puzzles
create table if not exists public.puzzles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('add','sub','mul','div','missing','two_step')),
  difficulty    smallint not null check (difficulty between 1 and 3),
  question      text not null,
  answer_hash   text not null,
  reward        integer not null check (reward between 1 and 200),
  answered      boolean not null default false,
  correct       boolean,
  -- anti-abuse metadata, snapshotted when the puzzle is issued
  streak_before integer not null default 0,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create index if not exists puzzles_user_idx on public.puzzles (user_id, created_at desc);

create table if not exists public.puzzle_progress (
  user_id          uuid primary key references public.profiles (id) on delete cascade,
  streak           integer not null default 0,
  best_streak      integer not null default 0,
  last_puzzle_at   timestamptz,
  updated_at       timestamptz not null default now()
);

create table if not exists public.puzzle_rewards (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  hour_bucket  timestamptz not null default date_trunc('hour', now()),
  reward_count integer not null default 0,
  updated_at   timestamptz not null default now()
);

create table if not exists public.daily_bonuses (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  claimed_at  timestamptz not null default now(),
  amount      integer not null,
  primary key (user_id, claimed_at)
);

-- ────────────────────────────────────────────────────────────── blackjack
create table if not exists public.decks (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  cards         text[] not null,
  cursor        integer not null default 0,
  penetration   numeric not null default 0.75,
  shuffled_at   timestamptz not null default now()
);
create index if not exists decks_room_idx on public.decks (room_id, shuffled_at desc);

create table if not exists public.game_rounds (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null references public.rooms (id) on delete cascade,
  round_no       integer not null,
  phase          text not null default 'betting'
                 check (phase in ('betting','dealing','player_turns','dealer','payout','done','cancelled')),
  dealer_cards   text[] not null default '{}',
  dealer_hidden  boolean not null default true,
  dealer_total   integer,
  shoe_remaining integer,
  seat_turn      smallint,
  deadline       timestamptz,
  created_at     timestamptz not null default now(),
  finished_at    timestamptz,
  unique (room_id, round_no)
);
create index if not exists game_rounds_room_idx on public.game_rounds (room_id, round_no desc);

create table if not exists public.round_players (
  id           uuid primary key default gen_random_uuid(),
  round_id     uuid not null references public.game_rounds (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  seat         smallint not null,
  bet          integer not null check (bet > 0),
  hands        jsonb not null default '[]',
  total_bet    integer not null default 0,
  result       text check (result in ('win','lose','push','blackjack','bust','surrender')),
  payout       integer not null default 0,
  net          integer not null default 0,
  doubled      boolean not null default false,
  acted        boolean not null default false,
  settled      boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (round_id, user_id)
);

-- ────────────────────────────────────────────────────────────── helpers
-- NB: `guard_profile_write` treats a self-update from an authenticated session
-- as a client write and rejects it unless the internal-write GUC is set. Any
-- server-side function that touches profiles must therefore be plpgsql and
-- raise the flag around the update — including this one.
create or replace function public.touch_last_seen()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('gc.internal_write', '1', true);
  update public.profiles set last_seen = now() where id = auth.uid();
  perform set_config('gc.internal_write', '0', true);
end $$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists rooms_touch on public.rooms;
create trigger rooms_touch before update on public.rooms
  for each row execute function public.set_updated_at();

-- code generator: no ambiguous chars (0/O, 1/I)
create or replace function public.generate_room_code()
returns text language plpgsql as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..5 loop
    result := result || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return result;
end $$;

-- ────────────────────────────────────────────────────────────── chip ledger
-- The ONLY way balances change. Locks the profile row, enforces no-negative,
-- writes an append-only ledger row, returns the new balance.
create or replace function public.credit_chips(
  p_user    uuid,
  p_amount  integer,
  p_reason  public.tx_reason,
  p_ref     text default null
) returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_balance integer;
  v_exists  boolean;
begin
  if p_amount = 0 then
    raise exception 'amount must be non-zero' using errcode = '22023';
  end if;

  select chips into v_balance from public.profiles where id = p_user for update;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  -- Idempotency: same (user, reason, ref) is only ever applied once.
  if p_ref is not null then
    select exists(
      select 1 from public.chip_transactions
      where user_id = p_user and reason = p_reason and ref_id = p_ref
    ) into v_exists;
    if v_exists then
      return v_balance;
    end if;
  end if;

  if v_balance + p_amount < 0 then
    raise exception 'insufficient chips' using errcode = 'P0001';
  end if;

  v_balance := v_balance + p_amount;

  perform set_config('gc.internal_write', '1', true);
  update public.profiles set chips = v_balance, last_seen = now() where id = p_user;
  perform set_config('gc.internal_write', '0', true);

  insert into public.chip_transactions (user_id, amount, reason, ref_id, balance_after)
  values (p_user, p_amount, p_reason, p_ref, v_balance);

  return v_balance;
end $$;

revoke all on function public.credit_chips(uuid, integer, public.tx_reason, text)
  from public, anon, authenticated;
grant execute on function public.credit_chips(uuid, integer, public.tx_reason, text) to service_role;

-- Ledger integrity: rows are immutable.
create or replace function public.forbid_ledger_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'chip ledger is append-only' using errcode = '42501';
end $$;

drop trigger if exists chip_transactions_no_update on public.chip_transactions;
create trigger chip_transactions_no_update before update or delete on public.chip_transactions
  for each row execute function public.forbid_ledger_mutation();

-- Grant a signup bonus exactly once (also repairs older accounts).
create or replace function public.ensure_signup_bonus(p_user uuid)
returns integer language plpgsql security definer set search_path = public
as $$
declare v_have boolean;
begin
  select exists(select 1 from public.chip_transactions where user_id = p_user and reason = 'signup_bonus')
    into v_have;
  if v_have then
    return (select chips from public.profiles where id = p_user);
  end if;
  return public.credit_chips(p_user, 100, 'signup_bonus', 'signup');
end $$;
