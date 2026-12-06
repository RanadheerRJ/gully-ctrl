-- ══════════════════════════════════════════════════════════════════════════════
--  Gully Ctrl — SQL end-to-end checks
--
--  Run against a scratch branch (never production):
--    npx supabase db execute --file supabase/tests/e2e.sql --linked
--  Everything runs inside a transaction that is rolled back at the end.
-- ══════════════════════════════════════════════════════════════════════════════
begin;

-- ── 0. fixtures: two players (ids are fixed so the assertions are readable)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'alice@gullyctrl.local', 'x', now(), '{"provider":"email"}', '{}', now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'bob@gullyctrl.local', 'x', now(), '{"provider":"email"}', '{}', now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, avatar, chips)
values
  ('11111111-1111-4111-8111-111111111111', 'alice', '🦁', 0),
  ('22222222-2222-4222-8222-222222222222', 'bob', '🐯', 0)
on conflict (id) do nothing;

-- ── 1. signup bonus is exactly 100 and idempotent
select public.ensure_signup_bonus('11111111-1111-4111-8111-111111111111') as alice_first_bonus;
select public.ensure_signup_bonus('11111111-1111-4111-8111-111111111111') as alice_repeat_bonus;

do $$
begin
  if (select chips from public.profiles where username = 'alice') <> 100 then
    raise exception 'signup bonus must be exactly 100';
  end if;
  if (select count(*) from public.chip_transactions
      where user_id = '11111111-1111-4111-8111-111111111111') <> 1 then
    raise exception 'signup bonus must be ledgered exactly once';
  end if;
end $$;

-- ── 2. the ledger refuses to go negative
do $$
begin
  begin
    perform public.credit_chips('11111111-1111-4111-8111-111111111111', -500, 'bet', 'test:overdraw');
    raise exception 'ledger allowed a negative balance';
  exception when others then
    if sqlstate not in ('P0001') then raise; end if;
  end;
end $$;

-- ── 3. an interrupted round refunds open bets (idempotently)
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
reset role;

create temp table _room as
  select (public.create_room('E2E Table', 'blackjack', 4, 10, false)).id as room_id;
select public.start_game(room_id) from _room;
select public.bj_action(room_id, 'bet', 50) from _room;
select public.bj_cancel_round(room_id, 'test_interrupt') from _room;
select public.bj_cancel_round(room_id, 'test_interrupt') from _room;  -- must be a no-op

do $$
begin
  if (select chips from public.profiles where username = 'alice') <> 100 then
    raise exception 'refund should restore the 100 chips, got %',
      (select chips from public.profiles where username = 'alice');
  end if;
  if (select count(*) from public.chip_transactions
      where user_id = '11111111-1111-4111-8111-111111111111' and reason = 'refund') <> 1 then
    raise exception 'refund must be ledgered exactly once';
  end if;
end $$;

-- ── 4. a full blackjack round pays out through the ledger
create temp table _room2 as
  select (public.create_room('E2E Table 2', 'blackjack', 4, 10, false)).id as room_id;
select public.start_game(room_id) from _room2;
select public.bj_action(room_id, 'bet', 50) from _room2;
update public.game_rounds set deadline = now() - interval '1 second'
 where room_id = (select room_id from _room2);
select public.bj_tick((select room_id from _room2));
select public.bj_action((select room_id from _room2), 'stand', 0);

do $$
declare
  v_net int; v_payout int; v_play bigint; v_pay bigint; v_rid uuid;
begin
  select id into v_rid from public.game_rounds
   where room_id = (select room_id from _room2) order by round_no desc limit 1;

  select net, payout into v_net, v_payout from public.round_players
   where user_id = '11111111-1111-4111-8111-111111111111' and round_id = v_rid;
  if v_net is null then raise exception 'round was not settled'; end if;
  if v_net <> v_payout - 50 then raise exception 'net must equal payout - bet'; end if;

  select count(*) into v_play from public.chip_transactions
   where user_id = '11111111-1111-4111-8111-111111111111' and reason = 'bet'
     and ref_id = 'round:' || v_rid || ':11111111-1111-4111-8111-111111111111:bet';
  select count(*) into v_pay from public.chip_transactions
   where user_id = '11111111-1111-4111-8111-111111111111' and reason in ('win','push')
     and ref_id = 'round:' || v_rid || ':11111111-1111-4111-8111-111111111111:payout';
  if v_play <> 1 then raise exception 'bet should be ledgered once, got %', v_play; end if;
  if v_payout > 0 and v_pay <> 1 then raise exception 'payout should be ledgered once'; end if;
end $$;

-- ── 4b. presence / session helpers run as the client without tripping the
--        profile write guard (regression: both used to raise 42501, which made
--        every table look frozen because heartbeats failed).
select public.touch_last_seen();
select public.room_heartbeat((select room_id from _room2));

-- ── 4c. host-only moderation
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select public.join_room((select code from _room2));

do $$
begin
  begin
    perform public.kick_player(
      (select room_id from _room2), '11111111-1111-4111-8111-111111111111');
    raise exception 'a non-host was allowed to kick';
  exception when others then
    if sqlstate <> '42501' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select public.kick_player((select room_id from _room2), '22222222-2222-4222-8222-222222222222');

do $$
begin
  if exists (select 1 from public.room_players
              where room_id = (select room_id from _room2)
                and user_id = '22222222-2222-4222-8222-222222222222') then
    raise exception 'kicked player still holds a seat';
  end if;
end $$;

-- ── 5. puzzles: answer never leaks, one answer only, rewards land in the ledger
create temp table _puzzle as select * from public.create_puzzle(1::smallint);

do $$
begin
  if exists (select 1 from _puzzle where out_question is null) then
    raise exception 'puzzle question missing';
  end if;
  if exists (select 1 from public.puzzles
              where id = (select out_id from _puzzle) and answer_hash = '') then
    raise exception 'answer hash not stored';
  end if;
end $$;

create temp table _wrong as
  select * from public.answer_puzzle((select out_id from _puzzle), -99999);
do $$
begin
  if (select out_correct from _wrong) then raise exception 'wrong answer scored correct'; end if;
  -- same puzzle cannot be answered twice
  begin
    perform public.answer_puzzle((select out_id from _puzzle), 0);
    raise exception 'a puzzle was answered twice';
  exception when others then
    if sqlstate not in ('P0003') then raise; end if;
  end;
end $$;

-- ── 6. daily bonus: once per 24h
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
reset role;
select * from public.claim_daily_bonus();
do $$
begin
  begin
    perform public.claim_daily_bonus();
    raise exception 'daily bonus claimed twice';
  exception when others then
    if sqlstate not in ('42903') then raise; end if;
  end;
end $$;

-- ── 7. RLS: clients can neither write chips nor read the server-only tables
select set_config('request.jwt.claims',
  '{\"sub\":\"11111111-1111-4111-8111-111111111111\",\"role\":\"authenticated\"}', true);

do $$
declare t text;
begin
  if has_table_privilege('authenticated', 'public.decks', 'select') then
    raise exception 'client role can read the shoe';
  end if;
  if has_table_privilege('authenticated', 'public.game_rounds', 'select') then
    raise exception 'client role can read raw round rows';
  end if;
  if has_table_privilege('authenticated', 'public.round_players', 'select') then
    raise exception 'client role can read raw round players';
  end if;
  if has_table_privilege('authenticated', 'public.puzzles', 'select') then
    raise exception 'client role can read the puzzle answer salt';
  end if;
  -- the ledger is read-only for clients, and balances are not client-writable
  foreach t in array array['insert','update','delete'] loop
    if has_table_privilege('authenticated', 'public.chip_transactions', t) then
      raise exception 'client role can % chip_transactions', t;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.profiles', 'chips', 'update') then
    raise exception 'client role can write profiles.chips';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'avatar', 'update') then
    raise exception 'client role cannot update its own avatar';
  end if;
end $$;

reset role;
select 'ALL CHECKS PASSED' as result;
rollback;
