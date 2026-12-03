-- Friends with requests, live status (presence), and deleting chat messages.

-- ---------------------------------------------------------------- presence
-- activity: what McLauncher reports (heartbeat every ~45 s; stale after 2 minutes = offline).
-- lgs_at: the last time the La Gran Serie server itself saw the player online (McLauncherGuard reports it),
-- so nobody can play there without friends seeing it, whatever their launcher says.
-- dnd: do not disturb. Still shows what they're doing, it only silences message sounds on their side.
alter table public.profiles
  add column activity text not null default 'offline' check (activity in ('offline', 'launcher', 'minecraft', 'lgs')),
  add column dnd boolean not null default false,
  add column seen_at timestamptz,
  add column lgs_at timestamptz;

create function public.presence_ping(p_activity text, p_dnd boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_activity not in ('offline', 'launcher', 'minecraft', 'lgs') then raise exception 'Bad activity'; end if;
  update public.profiles
    set activity = p_activity, dnd = coalesce(p_dnd, false),
        seen_at = case when p_activity = 'offline' then null else now() end,
        last_seen = now()
    where id = (select auth.uid());
end $$;

-- Called by McLauncherGuard every 30 s with the Minecraft uuids of everyone on the server.
create function public.bridge_online(secret text, uuids text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_online.secret) then raise exception 'Bad bridge secret'; end if;
  update public.profiles set lgs_at = now(), last_seen = now()
    where replace(mc_uuid, '-', '') = any (select replace(lower(u), '-', '') from unnest(uuids) u);
end $$;

-- ---------------------------------------------------------------- friends
create table public.friends (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create index friends_addressee on public.friends (addressee);
alter table public.friends enable row level security;
create policy "see own friends" on public.friends for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
revoke insert, update, delete on public.friends from authenticated, anon;

-- Send a request. If they already asked you, this accepts theirs instead.
create function public.friend_request(p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not public.is_player() then raise exception 'Sign in first'; end if;
  if p_to = me or not exists (select 1 from public.profiles where id = p_to) then raise exception 'No such player'; end if;
  if exists (select 1 from public.friends where (requester = me and addressee = p_to) or (requester = p_to and addressee = me and accepted)) then
    return 'already';
  end if;
  if exists (select 1 from public.friends where requester = p_to and addressee = me) then
    update public.friends set accepted = true where requester = p_to and addressee = me;
    return 'accepted';
  end if;
  if (select count(*) from public.friends where requester = me and not accepted) >= 30 then raise exception 'Too many requests waiting'; end if;
  insert into public.friends (requester, addressee) values (me, p_to);
  return 'sent';
end $$;

create function public.friend_accept(p_from uuid) returns void
language sql security definer set search_path = '' as $$
  update public.friends set accepted = true where requester = p_from and addressee = (select auth.uid());
$$;

-- Decline, cancel, or unfriend: removes the link either way.
create function public.friend_remove(p_other uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friends
  where (requester = (select auth.uid()) and addressee = p_other) or (requester = p_other and addressee = (select auth.uid()));
$$;

-- ---------------------------------------------------------------- deleting messages
-- Your own message within 5 minutes; admins any channel message, any time. The text is wiped.
alter table public.messages add column deleted_at timestamptz;
alter table public.dms add column deleted_at timestamptz;

create function public.delete_message(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages; adm boolean;
begin
  select * into m from public.messages where id = p_id;
  if m.id is null or m.deleted_at is not null then return; end if;
  select admin and not test into adm from public.profiles where id = (select auth.uid());
  if not coalesce(adm, false) and not (m.author = (select auth.uid()) and m.created_at > now() - interval '5 minutes') then
    raise exception 'You can only delete your messages in the first 5 minutes';
  end if;
  update public.messages set deleted_at = now(), body = '-' where id = p_id;
end $$;

create function public.delete_dm(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.dms set deleted_at = now(), body = '-'
    where id = p_id and sender = (select auth.uid()) and deleted_at is null and created_at > now() - interval '5 minutes';
  if not found then raise exception 'You can only delete your messages in the first 5 minutes'; end if;
end $$;

-- The game chat no longer relays deleted messages.
create or replace function public.bridge_poll(secret text, after_id bigint)
returns table (id bigint, author_name text, body text)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_poll.secret) then raise exception 'Bad bridge secret'; end if;
  if after_id < 0 then
    return query select coalesce(max(m.id), 0), ''::text, ''::text from public.messages m;
    return;
  end if;
  return query select m.id, m.author_name || case when coalesce(p.test, false) then ' (Test)' else '' end, m.body
    from public.messages m left join public.profiles p on p.id = m.author
    where m.id > after_id and m.channel = 'general' and m.source = 'launcher' and m.deleted_at is null order by m.id limit 50;
end $$;

revoke execute on function public.presence_ping(text, boolean), public.bridge_online(text, text[]), public.friend_request(uuid),
  public.friend_accept(uuid), public.friend_remove(uuid), public.delete_message(bigint), public.delete_dm(bigint) from public;
grant execute on function public.presence_ping(text, boolean), public.friend_request(uuid), public.friend_accept(uuid),
  public.friend_remove(uuid), public.delete_message(bigint), public.delete_dm(bigint) to authenticated;
grant execute on function public.bridge_online(text, text[]) to anon, authenticated;

-- Live updates for status and friend requests.
alter publication supabase_realtime add table public.profiles, public.friends;
