-- ══════════════════════════════════════════════════════════════════════════════
--  Fix: answering a puzzle always failed with
--    'invalid reference to FROM-clause entry for table "puzzle_progress"'
--
--  `answer_puzzle` inserted into `public.puzzle_progress AS pp` and then wrote
--  `on conflict (user_id) do update set streak = puzzle_progress.streak + 1`.
--  Postgres does NOT let the ON CONFLICT target be referenced through the
--  INSERT's alias — only the table's real name resolves there. Because the
--  function body is only parsed at run time (plpgsql), this shipped green and
--  every answer 500'd, so no chips were ever awarded.
--
--  Fix: drop the useless aliases and reference the table by name, which is the
--  only form valid in both branches. Behaviour is otherwise unchanged.
--
--  This file re-creates the three functions that touch `puzzle_progress` so the
--  repo and the database agree. It is idempotent (`create or replace`).
-- ══════════════════════════════════════════════════════════════════════════════

-- ────────────────────────────────────────────────────────────── create_puzzle
create or replace function public.create_puzzle(p_difficulty smallint)
returns table (
  out_id uuid, out_question text, out_kind text,
  out_difficulty smallint, out_reward int, out_streak int, out_seconds int
)
language plpgsql security definer set search_path = public
as $$
declare
  v_user     uuid := auth.uid();
  v_streak   int;
  v_rewards  int;
  v_last     timestamptz;
  v_kind     text;
  v_question text;
  v_answer   int;
  v_a        int;
  v_b        int;
  v_c        int;
  v_reward   int;
  v_seconds  int;
  v_uid      uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- 30 rewarded puzzles per rolling hour.
  select count(*) into v_rewards
  from public.chip_transactions ct
  where ct.user_id = v_user and ct.reason = 'puzzle_reward'
    and ct.created_at > now() - interval '1 hour';
  if v_rewards >= 30 then
    raise exception 'hourly_limit' using errcode = '42901';
  end if;

  select pp.streak, pp.last_puzzle_at into v_streak, v_last
  from public.puzzle_progress pp where pp.user_id = v_user;

  -- 1.2s cooldown between puzzles.
  if v_last is not null and v_last > now() - interval '1.2 seconds' then
    raise exception 'cooldown' using errcode = '42902';
  end if;

  v_a := 2 + floor(random() * 12)::int;
  v_b := 2 + floor(random() * 12)::int;
  v_c := 2 + floor(random() * 20)::int;

  v_kind := case p_difficulty when 1 then 'add' when 2 then 'sub' else 'two_step' end;

  if p_difficulty = 1 then
    v_question := v_a || ' + ' || v_b;
    v_answer := v_a + v_b;
  elsif p_difficulty = 2 then
    -- keep the subtraction positive so the answer is never negative
    if v_b > v_a then
      v_c := v_a; v_a := v_b; v_b := v_c;
    end if;
    v_question := v_a || ' − ' || v_b;
    v_answer := v_a - v_b;
  else
    v_b := least(v_b, 9);
    v_question := v_a || ' × ' || v_b || ' + ' || v_c;
    v_answer := v_a * v_b + v_c;
  end if;

  v_reward  := case p_difficulty when 1 then 10 when 2 then 25 else 50 end;
  v_seconds := case p_difficulty when 1 then 25 when 2 then 20 else 18 end;

  insert into public.puzzles
    (user_id, kind, difficulty, question, answer_hash, reward, streak_before, expires_at)
  values
    (v_user, v_kind, p_difficulty, v_question, '', v_reward, coalesce(v_streak, 0),
     now() + make_interval(secs => v_seconds))
  returning id into v_uid;

  update public.puzzles set answer_hash = public.puzzle_hash(v_uid, v_answer) where id = v_uid;

  insert into public.puzzle_progress (user_id, streak, last_puzzle_at)
  values (v_user, 0, now())
  on conflict (user_id) do update set last_puzzle_at = now(), updated_at = now();

  return query select v_uid, v_question, v_kind, p_difficulty, v_reward, coalesce(v_streak, 0), v_seconds;
end $$;

-- ────────────────────────────────────────────────────────────── answer_puzzle
create or replace function public.answer_puzzle(p_id uuid, p_answer int)
returns table (out_correct boolean, out_reward int, out_streak int, out_chips int, out_bonus int)
language plpgsql security definer set search_path = public
as $$
declare
  v_user    uuid := auth.uid();
  v_p       public.puzzles%rowtype;
  v_ok      boolean;
  v_base    int;
  v_bonus   int;
  v_total   int;
  v_streak  int;
  v_chips   int;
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
  update public.puzzles set correct = v_ok where id = v_p.id;

  -- ── wrong answer: streak resets, no chips
  if not v_ok then
    insert into public.puzzle_progress (user_id, streak, best_streak, last_puzzle_at)
    values (v_user, 0, 0, now())
    on conflict (user_id) do update
      set streak = 0, last_puzzle_at = now(), updated_at = now();

    select pr.chips into v_chips from public.profiles pr where pr.id = v_user;
    return query select false, 0, 0, v_chips, 0;
    return;
  end if;

  -- ── correct: bump the streak. The target table must be named in full here;
  --    the INSERT's alias is NOT in scope inside ON CONFLICT DO UPDATE.
  insert into public.puzzle_progress (user_id, streak, best_streak, last_puzzle_at)
  values (v_user, 1, 1, now())
  on conflict (user_id) do update
    set streak = public.puzzle_progress.streak + 1,
        best_streak = greatest(public.puzzle_progress.best_streak,
                               public.puzzle_progress.streak + 1),
        last_puzzle_at = now(),
        updated_at = now()
  returning puzzle_progress.streak into v_streak;

  v_base  := v_p.reward;
  v_bonus := least(50, greatest(0, v_streak - 1) * 10);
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

-- ────────────────────────────────────────────────────────────── grants
revoke all on function public.create_puzzle(smallint) from public, anon;
revoke all on function public.answer_puzzle(uuid, int) from public, anon;
grant execute on function public.create_puzzle(smallint) to authenticated;
grant execute on function public.answer_puzzle(uuid, int) to authenticated;
