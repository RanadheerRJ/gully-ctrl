-- ══════════════════════════════════════════════════════════════════════════════
--  Rooms: create / join / leave / kick / start / heartbeat / chat guard
-- ══════════════════════════════════════════════════════════════════════════════

create or replace function public.create_room(
  p_name        text,
  p_game        text default 'blackjack',
  p_max_players int  default 4,
  p_min_bet     int  default 10,
  p_is_private  boolean default false
) returns public.rooms
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_code text;
  v_row  public.rooms;
  v_try  int := 0;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_max_players not between 2 and 6 then
    raise exception 'max_players must be 2..6' using errcode = '22023';
  end if;
  if p_min_bet < 1 or p_min_bet > 10000 then
    raise exception 'min_bet out of range' using errcode = '22023';
  end if;
  if p_name is null or char_length(trim(p_name)) = 0 then
    raise exception 'room name required' using errcode = '22023';
  end if;

  -- One room per host at a time keeps the lobby readable and limits abuse.
  perform public.bj_cancel_round(r.id, 'host_left')
  from public.rooms r where r.host_id = v_user and r.status <> 'closed';
  update public.rooms set status = 'closed'
   where host_id = v_user and status <> 'closed';

  loop
    v_try := v_try + 1;
    v_code := public.generate_room_code();
    begin
      insert into public.rooms (code, name, game_type, host_id, min_bet, max_bet, max_players, is_private)
      values (v_code, trim(p_name), p_game, v_user, p_min_bet, greatest(p_min_bet * 20, 500), p_max_players, p_is_private)
      returning * into v_row;
      exit;
    exception when unique_violation then
      if v_try >= 12 then raise; end if;
    end;
  end loop;

  insert into public.room_players (room_id, user_id, seat, is_host)
  values (v_row.id, v_user, 0, true);

  return v_row;
end $$;

-- Shared seat allocator (lowest free seat 0..5).
create or replace function public.next_free_seat(p_room uuid, p_max int)
returns smallint language plpgsql security definer set search_path = public as $$
declare s int;
begin
  for s in 0..(p_max - 1) loop
    if not exists (select 1 from public.room_players where room_id = p_room and seat = s) then
      return s::smallint;
    end if;
  end loop;
  return null;
end $$;

create or replace function public.join_room(p_code text)
returns public.rooms
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
  v_seat smallint;
  v_count int;
  v_existing public.room_players;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select * into v_room from public.rooms where code = upper(trim(p_code)) for update;
  if v_room.id is null then raise exception 'room_not_found' using errcode = 'P0002'; end if;
  if v_room.status = 'closed' then raise exception 'room_closed' using errcode = 'P0004'; end if;

  select * into v_existing from public.room_players
   where room_id = v_room.id and user_id = v_user;
  if v_existing.id is not null then
    update public.room_players
       set connected = true, last_seen = now()
     where id = v_existing.id;
    return v_room;   -- reconnect to the existing seat
  end if;

  select count(*) into v_count from public.room_players where room_id = v_room.id;
  if v_count >= v_room.max_players then
    raise exception 'room_full' using errcode = 'P0005';
  end if;

  v_seat := public.next_free_seat(v_room.id, v_room.max_players);
  if v_seat is null then raise exception 'room_full' using errcode = 'P0005'; end if;

  insert into public.room_players (room_id, user_id, seat) values (v_room.id, v_user, v_seat);
  insert into public.room_messages (room_id, user_id, body)
  select v_room.id, v_user, '👋 ' || p.username || ' joined'
  from public.profiles p where p.id = v_user;

  return v_room;
end $$;

create or replace function public.leave_room(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_next uuid;
  v_was_host boolean;
  v_remaining int;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.room_players where room_id = p_room and user_id = v_user) then
    return;
  end if;

  select is_host into v_was_host from public.room_players where room_id = p_room and user_id = v_user;
  if v_was_host is null then return; end if;

  delete from public.room_players where room_id = p_room and user_id = v_user;

  select count(*) into v_remaining from public.room_players where room_id = p_room;

  if v_was_host then
    select user_id into v_next from public.room_players
     where room_id = p_room order by joined_at limit 1;
    if v_next is not null then
      update public.room_players set is_host = true where room_id = p_room and user_id = v_next;
      update public.rooms set host_id = v_next where id = p_room;
    end if;
  end if;

  if v_remaining = 0 then
    perform public.bj_cancel_round(p_room, 'table_empty');
    update public.rooms set status = 'closed' where id = p_room;
  end if;
end $$;

create or replace function public.kick_player(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_room_host(p_room) then
    raise exception 'host_only' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'cannot kick yourself' using errcode = '22023';
  end if;
  delete from public.room_players where room_id = p_room and user_id = p_user;
end $$;

-- Heartbeat + presence. Marks others as disconnected after 20s of silence.
create or replace function public.room_heartbeat(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.room_players where room_id = p_room and user_id = auth.uid()
  ) then
    return;   -- kicked or never seated: nothing to beat
  end if;

  update public.room_players
     set last_seen = now(), connected = true
   where room_id = p_room and user_id = auth.uid();

  -- Presence sweep. It runs inside a SECURITY DEFINER function and is the
  -- server's own bookkeeping, so it opts out of the profile write guard with
  -- the same GUC the ledger uses (the guard otherwise rejects the
  -- `profiles.last_seen` update below, which would break presence for the
  -- whole table).
  perform set_config('gc.internal_write', '1', true);
  update public.profiles set last_seen = now() where id = auth.uid();
  perform set_config('gc.internal_write', '0', true);

  update public.room_players
     set connected = false
   where room_id = p_room and user_id <> auth.uid()
     and last_seen < now() - interval '45 seconds';

  -- 90s gives a phone that slept / lost signal a real chance to come back.
  delete from public.room_players
   where room_id = p_room and user_id <> auth.uid()
     and last_seen < now() - interval '90 seconds'
     and exists (select 1 from public.rooms r where r.id = p_room and r.status = 'waiting');
end $$;

create or replace function public.start_game(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_room_host(p_room) then
    raise exception 'host_only' using errcode = '42501';
  end if;
  update public.rooms set status = 'playing' where id = p_room;
  perform public.bj_ensure_round(p_room);
end $$;

-- Chat rate limit: 1 message / 1.5s, 20 / minute.
create or replace function public.guard_chat()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  select count(*) into v_count from public.room_messages
   where user_id = new.user_id and created_at > now() - interval '60 seconds';
  if v_count >= 20 then
    raise exception 'slow down a little' using errcode = '42904';
  end if;
  select count(*) into v_count from public.room_messages
   where user_id = new.user_id and created_at > now() - interval '1.5 seconds';
  if v_count >= 1 then
    raise exception 'slow down a little' using errcode = '42904';
  end if;
  return new;
end $$;

drop trigger if exists room_messages_rate on public.room_messages;
create trigger room_messages_rate before insert on public.room_messages
  for each row execute function public.guard_chat();

revoke all on function public.create_room(text, text, int, int, boolean) from public, anon;
revoke all on function public.join_room(text) from public, anon;
revoke all on function public.leave_room(uuid) from public, anon;
revoke all on function public.kick_player(uuid, uuid) from public, anon;
revoke all on function public.room_heartbeat(uuid) from public, anon;
revoke all on function public.start_game(uuid) from public, anon;

grant execute on function public.create_room(text, text, int, int, boolean) to authenticated;
grant execute on function public.join_room(text) to authenticated;
grant execute on function public.leave_room(uuid) to authenticated;
grant execute on function public.kick_player(uuid, uuid) to authenticated;
grant execute on function public.room_heartbeat(uuid) to authenticated;
grant execute on function public.start_game(uuid) to authenticated;
