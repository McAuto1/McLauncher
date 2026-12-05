-- Admin log channels: #public-logs (everyone reads) and #private-logs (only admins read).
-- Only the Minecraft server (through the bridge secret) and the admin site write to them. Nobody can post or delete there.

alter table public.channels
  add column if not exists private boolean not null default false,
  add column if not exists system boolean not null default false;

insert into public.channels (id, name_en, name_es, sort, admin_only, private, system) values
  ('public-logs', 'Public logs', 'Registros públicos', 90, true, false, true),
  ('private-logs', 'Private logs', 'Registros privados', 91, true, true, true)
on conflict (id) do update set private = excluded.private, system = excluded.system, admin_only = true;

alter table public.messages drop constraint if exists messages_source_check;
alter table public.messages add constraint messages_source_check check (source in ('launcher', 'game', 'log'));

-- A real admin (test profiles don't count).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select admin and not test from public.profiles where id = (select auth.uid())), false)
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Can the signed-in player read this channel? (security definer: the private flag itself is hidden from players)
create or replace function public.can_read_channel(p_channel text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select not c.private from public.channels c where c.id = p_channel), false) or public.is_admin()
$$;
revoke execute on function public.can_read_channel(text) from public, anon;
grant execute on function public.can_read_channel(text) to authenticated;

drop policy if exists "players read channels" on public.channels;
create policy "players read channels" on public.channels for select to authenticated
  using ((select public.is_player()) and (not private or (select public.is_admin())));

drop policy if exists "players read messages" on public.messages;
create policy "players read messages" on public.messages for select to authenticated
  using ((select public.is_player()) and public.can_read_channel(channel));

-- Posting: log channels are for the server only.
create or replace function public.before_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; recent int; last_body text; sys boolean;
begin
  new.body := btrim(new.body);
  if coalesce(current_setting('mcl.log', true), '') = '1' then
    new.source := 'log';
    new.created_at := now();
    if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
    return new;
  end if;
  new.body := public.clean_text(new.body);
  if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
  select system into sys from public.channels where id = new.channel;
  if coalesce(sys, false) then raise exception 'Only the server posts here'; end if;
  if coalesce(current_setting('mcl.bridge', true), '') = '1' then
    new.source := 'game';
    new.created_at := now();
    return new;
  end if;
  select * into p from public.profiles where id = (select auth.uid());
  if p.id is null then raise exception 'Sign in to McLauncher first'; end if;
  if p.muted_until is not null and p.muted_until > now() then raise exception 'You are muted for now'; end if;
  if (select admin_only from public.channels where id = new.channel) and not p.admin then
    raise exception 'Only admins post here';
  end if;
  select count(*) into recent from public.messages where author = p.id and created_at > now() - interval '10 seconds';
  if recent >= 5 then raise exception 'Slow down a little'; end if;
  select body into last_body from public.messages where author = p.id and created_at > now() - interval '30 seconds' order by id desc limit 1;
  if last_body is not null and lower(last_body) = lower(new.body) then raise exception 'You just sent that'; end if;
  new.author := p.id;
  new.author_mc := p.mc_uuid;
  new.author_name := p.name;
  new.source := 'launcher';
  new.created_at := now();
  update public.profiles set last_seen = now() where id = p.id;
  return new;
end $$;
revoke execute on function public.before_message() from public, anon, authenticated;

-- Internal: write one log line.
create or replace function public.log_insert(p_channel text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare new_id bigint;
begin
  if not exists (select 1 from public.channels where id = p_channel and system) then raise exception 'Not a log channel'; end if;
  perform set_config('mcl.log', '1', true);
  insert into public.messages (channel, author, author_mc, author_name, body, source)
    values (p_channel, null, '', 'Server', left(p_body, 500), 'log') returning id into new_id;
  perform set_config('mcl.log', '', true);
  return new_id;
end $$;
revoke execute on function public.log_insert(text, text) from public, anon, authenticated;

-- The Minecraft server's McLauncherGuard writes log lines with the bridge secret.
create or replace function public.bridge_log(secret text, p_channel text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_log.secret) then raise exception 'Bad bridge secret'; end if;
  return public.log_insert(p_channel, p_body);
end $$;
revoke execute on function public.bridge_log(text, text, text) from public;
grant execute on function public.bridge_log(text, text, text) to anon, authenticated;

-- Log lines can't be deleted, and the log channels can't be removed.
create or replace function public.delete_message(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages; adm boolean;
begin
  select * into m from public.messages where id = p_id;
  if m.id is null or m.deleted_at is not null then return; end if;
  if exists (select 1 from public.channels where id = m.channel and system) then raise exception 'Log lines can''t be deleted'; end if;
  select admin and not test into adm from public.profiles where id = (select auth.uid());
  if not coalesce(adm, false) and not (m.author = (select auth.uid()) and m.created_at > now() - interval '5 minutes') then
    raise exception 'You can only delete your messages in the first 5 minutes';
  end if;
  update public.messages set deleted_at = now(), body = '-' where id = p_id;
end $$;

create or replace function public.channel_delete(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare adm boolean;
begin
  select admin and not test into adm from public.profiles where id = (select auth.uid());
  if not coalesce(adm, false) then raise exception 'Only admins can remove channels'; end if;
  if p_id in ('general', 'news') or exists (select 1 from public.channels where id = p_id and system) then
    raise exception 'This channel always stays';
  end if;
  delete from public.messages where channel = p_id;
  delete from public.channels where id = p_id;
end $$;

-- Block direct edits of log rows (the API has no update grant for messages, but be explicit).
create or replace function public.protect_logs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.channels where id = old.channel and system) then raise exception 'Log lines can''t be changed'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists protect_logs on public.messages;
create trigger protect_logs before update or delete on public.messages for each row execute function public.protect_logs();
revoke execute on function public.protect_logs() from public, anon, authenticated;

-- The admin site's actions (items, bans...) go to both log channels too.
create or replace function public.site_audit_to_logs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare line text;
begin
  line := new.username || ' (admin site): ' || new.action || coalesce(' → ' || new.target, '');
  perform public.log_insert('public-logs', line);
  perform public.log_insert('private-logs', line);
  return new;
end $$;
drop trigger if exists site_audit_to_logs on public.site_audit;
create trigger site_audit_to_logs after insert on public.site_audit for each row execute function public.site_audit_to_logs();
revoke execute on function public.site_audit_to_logs() from public, anon, authenticated;

-- Heartbeat: the plugin checks in every minute. If players are on the server but it stops checking in
-- (plugin removed, disabled or pointed elsewhere), any McLauncher that sees the server online reports it.
create table if not exists public.server_heartbeat (
  id int primary key default 1 check (id = 1),
  at timestamptz not null default now(),
  info jsonb not null default '{}'::jsonb
);
alter table public.server_heartbeat enable row level security;
revoke all on public.server_heartbeat from anon, authenticated;

create or replace function public.bridge_heartbeat(secret text, p_info jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare prev jsonb;
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_heartbeat.secret) then raise exception 'Bad bridge secret'; end if;
  select info into prev from public.server_heartbeat where id = 1;
  insert into public.server_heartbeat (id, at, info) values (1, now(), coalesce(p_info, '{}'::jsonb))
    on conflict (id) do update set at = now(), info = coalesce(p_info, '{}'::jsonb);
  return coalesce(prev, '{}'::jsonb);
end $$;
revoke execute on function public.bridge_heartbeat(text, jsonb) from public;
grant execute on function public.bridge_heartbeat(text, jsonb) to anon, authenticated;

-- Called by McLauncher when the server's status shows players online. Reports at most once every 30 minutes.
create or replace function public.log_watchdog(p_online int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare last timestamptz;
begin
  if not public.is_player() or coalesce(p_online, 0) < 1 then return false; end if;
  select at into last from public.server_heartbeat where id = 1;
  if last is null or last > now() - interval '3 minutes' then return false; end if;
  if exists (select 1 from public.messages where channel = 'public-logs' and source = 'log'
             and body like 'Warning: the server is online%' and created_at > now() - interval '30 minutes') then
    return false;
  end if;
  perform public.log_insert('public-logs', 'Warning: the server is online with ' || p_online
    || ' player(s), but the admin log stopped reporting ' || floor(extract(epoch from now() - last) / 60)
    || ' min ago. McLauncherGuard may have been removed, turned off or changed.');
  perform public.log_insert('private-logs', 'Warning: the server is online with ' || p_online
    || ' player(s) but the last heartbeat was at ' || to_char(last, 'YYYY-MM-DD HH24:MI') || ' UTC.');
  return true;
end $$;
revoke execute on function public.log_watchdog(int) from public, anon;
grant execute on function public.log_watchdog(int) to authenticated;
