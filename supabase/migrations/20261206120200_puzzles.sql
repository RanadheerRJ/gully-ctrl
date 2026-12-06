-- ══════════════════════════════════════════════════════════════════════════════
--  Puzzles (server-generated, server-checked) + daily bonus + stats/leaderboard
-- ══════════════════════════════════════════════════════════════════════════════

-- Answer hash: sha256(secret || puzzle_id || answer). The secret lives in a
-- dedicated table with no grants, so answers can never be brute-forced by
-- reading `puzzles` from an old (potentially cached) client.
create table if not exists public.app_secrets (
  name  text primary key,
  value text not null
);
insert into public.app_secrets (name, value)
values ('puzzle_pepper', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;

create or replace function public.secret(p_name text)
returns text language sql stable security definer set search_path = public
as $$ select value from public.app_secrets where name = p_name; $$;
revoke all on function public.secret(text) from public, anon, authenticated;

create or replace function public.puzzle_hash(p_id uuid, p_answer int)
returns text language sql stable security definer set search_path = public
as $$
  select encode(
    extensions.digest(public.secret('puzzle_pepper') || p_id::text || ':' || p_answer::text, 'sha256'),
    'hex'
  );
$$;

-- ────────────────────────────────────────────────────────────── generation
grant execute on function public.secret(text) to service_role;
grant execute on function public.puzzle_hash(uuid,int) to service_role;

-- Issues a fresh puzzle. The answer is generated and hashed inside Postgres and
-- is never returned to the client. OUT columns are out_-prefixed to avoid
-- shadowing table columns in the body.
create or replace function public.create_puzzle(p_difficulty smallint default 1)
returns table (
  out_id uuid, out_question text, out_kind text,
  out_difficulty smallint, out_reward int, out_streak int, out_seconds int
)
language plpgsql security definer set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_uid       uuid;
  v_kind      text;
  v_a int; v_b int; v_c int; v_op text;
  v_question  text;
  v_answer    int;
  v_reward    int;
  v_streak    int;
  v_rowcount  int;
  v_seconds   int;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_difficulty not between 1 and 3 then
    raise exception 'difficulty must be 1..3' using errcode = '22023';
  end if;

  perform 1 from public.profiles pr where pr.id = v_user;
  if not found then
    raise exception 'profile missing' using errcode = 'P0002';
  end if;

  -- Anti-abuse: max 30 rewarded puzzles / hour, 1.2s between puzzles.
  select count(*) into v_rowcount
  from public.puzzles pz
  where pz.user_id = v_user and pz.correct and pz.created_at > now() - interval '1 hour';
  if v_rowcount >= 30 then
    raise exception 'hourly_limit' using errcode = '42901';
  end if;

  select pp.streak into v_streak from public.puzzle_progress pp where pp.user_id = v_user;
  if coalesce(v_streak, 0) > 0 and exists (
    select 1 from public.puzzle_progress pp
    where pp.user_id = v_user and pp.last_puzzle_at > now() - interval '1.2 seconds'
  ) then
    raise exception 'cooldown' using errcode = '42902';
  end if;

  if p_difficulty = 1 then
    v_kind := (array['add','sub','missing'])[1 + floor(random() * 3)::int];
    v_a := 2 + floor(random() * 18)::int;
    v_b := 2 + floor(random() * 18)::int;
  elsif p_difficulty = 2 then
    v_kind := (array['add','sub','mul','missing','div'])[1 + floor(random() * 5)::int];
    v_a := 3 + floor(random() * 28)::int;
    v_b := 3 + floor(random() * 12)::int;
  else
    v_kind := (array['mul','two_step','div'])[1 + floor(random() * 3)::int];
    v_a := 4 + floor(random() * 16)::int;
    v_b := 3 + floor(random() * 9)::int;
    v_c := 2 + floor(random() * 25)::int;
  end if;

  if v_kind = 'add' then
    if p_difficulty = 1 then v_a := v_a % 10; v_b := v_b % 10; end if;
    v_question := v_a || ' + ' || v_b;
    v_answer := v_a + v_b;

  elsif v_kind = 'sub' then
    if v_a < v_b then v_c := v_a; v_a := v_b; v_b := v_c; end if;
    if v_a = v_b then v_a := v_a + 1; end if;
    v_question := v_a || ' − ' || v_b;
    v_answer := v_a - v_b;

  elsif v_kind = 'mul' then
    v_b := least(v_b, 9);
    if p_difficulty = 3 then v_a := least(v_a, 12); end if;
    v_question := v_a || ' × ' || v_b;
    v_answer := v_a * v_b;

  elsif v_kind = 'div' then
    v_b := least(greatest(v_b, 2), 9);
    v_answer := 2 + floor(random() * 9)::int;
    v_a := v_b * v_answer;
    v_question := v_a || ' ÷ ' || v_b;

  elsif v_kind = 'missing' then
    v_op := (array['+','-','×'])[1 + floor(random() * case when p_difficulty = 1 then 2 else 3 end)::int];
    if v_op = '×' then
      v_b := least(v_b, 9);
      v_answer := v_a;
      v_question := (v_a * v_b) || ' ÷ ' || v_b || ' = ?';
      v_kind := 'div';
    elsif v_op = '+' then
      v_answer := v_b;
      v_question := v_a || ' + ? = ' || (v_a + v_b);
    else
      if v_a < v_b then v_c := v_a; v_a := v_b; v_b := v_c; end if;
      v_answer := v_b;
      v_question := v_a || ' − ? = ' || (v_a - v_b);
    end if;

  else -- two_step
    v_b := least(v_b, 9);
    v_question := v_a || ' × ' || v_b || ' + ' || v_c;
    v_answer := v_a * v_b + v_c;
  end if;

  v_reward := case p_difficulty when 1 then 10 when 2 then 25 else 50 end;
  v_seconds := case p_difficulty when 1 then 25 when 2 then 20 else 18 end;

  insert into public.puzzles
    (user_id, kind, difficulty, question, answer_hash, reward, streak_before, expires_at)
  values
    (v_user, v_kind, p_difficulty, v_question, '', v_reward, coalesce(v_streak, 0),
     now() + make_interval(secs => v_seconds))
  returning puzzles.id into v_uid;

  update public.puzzles set answer_hash = public.puzzle_hash(v_uid, v_answer) where id = v_uid;

  insert into public.puzzle_progress (user_id, streak, last_puzzle_at)
  values (v_user, 0, now())
  on conflict (user_id) do update set last_puzzle_at = now(), updated_at = now();

  return query select v_uid, v_question, v_kind, p_difficulty, v_reward, coalesce(v_streak, 0), v_seconds;
end $$;

-- Checks an answer exactly once and awards chips (with the streak bonus) through
-- the ledger. Prices: Easy 10, Medium 25, Hard 50; streak +10% per correct,
-- capped at +50%.
create or replace function public.answer_puzzle(p_id uuid, p_answer int)
returns table (out_correct boolean, out_reward int, out_streak int, out_chips int, out_bonus int)
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_p    public.puzzles%rowtype;
  v_ok   boolean;
  v_base int;
  v_bonus int;
  v_total int;
  v_streak int;
  v_chips int;
  v_rewards int;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- Atomic claim: one answer only, only before expiry.
  update public.puzzles pz
     set answered = true
   where pz.id = p_id and pz.user_id = v_user and pz.answered = false and pz.expires_at > now()
  returning * into v_p;

  if v_p.id is null then
    raise exception 'puzzle_unavailable' using errcode = 'P0003';
  end if;

  v_ok := public.puzzle_hash(v_p.id, coalesce(p_answer, 0)) = v_p.answer_hash;
  update public.puzzles pz set correct = v_ok where pz.id = v_p.id;

  if not v_ok then
    insert into public.puzzle_progress (user_id, streak, best_streak, last_puzzle_at)
    values (v_user, 0, 0, now())
    on conflict (user_id) do update set streak = 0, last_puzzle_at = now(), updated_at = now();
    select pr.chips into v_chips from public.profiles pr where pr.id = v_user;
    return query select false, 0, 0, v_chips, 0;
    return;
  end if;

  insert into public.puzzle_progress (user_id, streak, best_streak, last_puzzle_at)
  values (v_user, 1, 1, now())
  on conflict (user_id) do update
    set streak = public.puzzle_progress.streak + 1,
        best_streak = greatest(public.puzzle_progress.best_streak,
                               public.puzzle_progress.streak + 1),
        last_puzzle_at = now(),
        updated_at = now()
  returning puzzle_progress.streak into v_streak;

  v_base := v_p.reward;
  v_bonus := least(50, greatest(0, (v_streak - 1)) * 10);
  v_total := v_base + floor(v_base * v_bonus / 100.0)::int;

  select count(*) into v_rewards
  from public.chip_transactions ct
  where ct.user_id = v_user and ct.reason = 'puzzle_reward'
    and ct.created_at > now() - interval '1 hour';
  if v_rewards >= 30 then
    raise exception 'hourly_limit' using errcode = '42901';
  end if;

  v_chips := public.credit_chips(v_user, v_total, 'puzzle_reward', v_p.id::text);

  return query select true, v_total, v_streak, v_chips, v_bonus;
end $$;

revoke all on function public.create_puzzle(smallint) from public, anon;
revoke all on function public.answer_puzzle(uuid, int) from public, anon;
grant execute on function public.create_puzzle(smallint) to authenticated;
grant execute on function public.answer_puzzle(uuid, int) to authenticated;

-- ────────────────────────────────────────────────────────────── daily bonus
create or replace function public.claim_daily_bonus()
returns table (amount int, chips int, next_at timestamptz, streak int)
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_last timestamptz;
  v_days int;
  v_amount int;
  v_chips int;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select max(claimed_at) into v_last from public.daily_bonuses where user_id = v_user;
  if v_last is not null and v_last > now() - interval '24 hours' then
    raise exception 'daily_taken' using errcode = '42903';
  end if;

  -- consecutive-day streak: 50 base, +10/day up to 100
  select count(*) + 1 into v_days
  from public.daily_bonuses
  where user_id = v_user and claimed_at > now() - interval '48 hours';

  v_amount := least(100, 50 + (greatest(v_days, 1) - 1) * 10);

  v_chips := public.credit_chips(v_user, v_amount, 'daily_bonus', 'daily:' || to_char(now(), 'YYYY-MM-DD'));
  insert into public.daily_bonuses (user_id, amount) values (v_user, v_amount);

  return query select v_amount, v_chips, now() + interval '24 hours', greatest(v_days, 1);
end $$;
grant execute on function public.claim_daily_bonus() to authenticated;

-- ────────────────────────────────────────────────────────────── stats & boards
create or replace function public.record_round_stats(
  p_user uuid, p_result text, p_net int
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.player_stats (user_id, rounds_played, rounds_won, rounds_lost, rounds_pushed, blackjacks, biggest_win, updated_at)
  values (
    p_user, 1,
    case when p_result in ('win','blackjack') then 1 else 0 end,
    case when p_result in ('lose','bust') then 1 else 0 end,
    case when p_result = 'push' then 1 else 0 end,
    case when p_result = 'blackjack' then 1 else 0 end,
    case when p_net > 0 then p_net else 0 end,
    now()
  )
  on conflict (user_id) do update set
    rounds_played = player_stats.rounds_played + 1,
    rounds_won    = player_stats.rounds_won + case when p_result in ('win','blackjack') then 1 else 0 end,
    rounds_lost   = player_stats.rounds_lost + case when p_result in ('lose','bust') then 1 else 0 end,
    rounds_pushed = player_stats.rounds_pushed + case when p_result = 'push' then 1 else 0 end,
    blackjacks    = player_stats.blackjacks + case when p_result = 'blackjack' then 1 else 0 end,
    biggest_win   = greatest(player_stats.biggest_win, case when p_net > 0 then p_net else 0 end),
    updated_at    = now();
end $$;
revoke all on function public.record_round_stats(uuid, text, int) from public, anon, authenticated;

-- Leaderboards (public fields only).
create or replace function public.leaderboard_chips(p_limit int default 25)
returns table (rank int, user_id uuid, username text, avatar text, chips int)
language sql stable security definer set search_path = public
as $$
  select row_number() over (order by p.chips desc, p.created_at asc)::int, p.id, p.username, p.avatar, p.chips
  from public.profiles p
  order by p.chips desc, p.created_at asc
  limit least(greatest(p_limit, 1), 100);
$$;

create or replace function public.leaderboard_week(p_limit int default 25)
returns table (rank int, user_id uuid, username text, avatar text, biggest_win int, won_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select row_number() over (order by max(ct.amount) desc)::int,
         p.id, p.username, p.avatar, max(ct.amount)::int, max(ct.created_at)
  from public.chip_transactions ct
  join public.profiles p on p.id = ct.user_id
  where ct.reason in ('win','puzzle_reward')
    and ct.amount > 0
    and ct.created_at > now() - interval '7 days'
  group by p.id, p.username, p.avatar
  order by max(ct.amount) desc
  limit least(greatest(p_limit, 1), 100);
$$;

grant execute on function public.leaderboard_chips(int) to authenticated, anon;
grant execute on function public.leaderboard_week(int) to authenticated, anon;

create or replace function public.my_stats()
returns table (rounds_played int, rounds_won int, rounds_lost int, rounds_pushed int, blackjacks int, biggest_win int, win_rate numeric)
language plpgsql stable security definer set search_path = public
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return query
    select coalesce(s.rounds_played,0), coalesce(s.rounds_won,0), coalesce(s.rounds_lost,0),
           coalesce(s.rounds_pushed,0), coalesce(s.blackjacks,0), coalesce(s.biggest_win,0),
           case when coalesce(s.rounds_played,0) = 0 then 0
                else round(100.0 * s.rounds_won / s.rounds_played, 1) end
    from (select 1) d
    left join public.player_stats s on s.user_id = v_user;
end $$;
grant execute on function public.my_stats() to authenticated;
