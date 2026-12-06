-- Three log levels:
--   #public-logs    everyone. Everything that gives no gameplay edge.
--   #private-logs   admins. More detail, but no coordinates or locations.
--   #critical-logs  admins, and only after typing the critical-logs password. Full detail (coordinates...).
--                   Each opening, wrong password and password change is posted in #public-logs, so everyone knows.
-- The password is set on the admin website. It is stored hashed (bcrypt); nobody can read it back.

alter table public.channels add column if not exists locked boolean not null default false;

insert into public.channels (id, name_en, name_es, sort, admin_only, private, system, locked) values
  ('critical-logs', 'Critical logs', 'Registros críticos', 92, true, true, true, true)
on conflict (id) do update set admin_only = true, private = true, system = true, locked = true;

create table if not exists public.vault (
  id int primary key default 1 check (id = 1),
  pass_hash text not null,
  set_at timestamptz not null default now()
);
create table if not exists public.vault_unlocks (
  player uuid primary key references public.profiles (id) on delete cascade,
  until timestamptz not null
);
create table if not exists public.vault_fails (
  id bigint generated always as identity primary key,
  player uuid not null,
  at timestamptz not null default now()
);
alter table public.vault enable row level security;
alter table public.vault_unlocks enable row level security;
alter table public.vault_fails enable row level security;
revoke all on public.vault, public.vault_unlocks, public.vault_fails from anon, authenticated;

-- Team channels: members only. Locked channels: admins who opened them with the password (for 15 minutes).
-- Other private channels: admins only. The rest: every player.
create or replace function public.can_read_channel(p_channel text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when c.team is not null then exists (select 1 from public.team_members m where m.team = c.team and m.player = (select auth.uid()))
      when c.locked then public.is_admin()
        and exists (select 1 from public.vault_unlocks u where u.player = (select auth.uid()) and u.until > now())
      else not c.private or public.is_admin()
    end
    from public.channels c where c.id = p_channel), false)
$$;

create or replace function public.vault_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select name from public.profiles where id = (select auth.uid())), 'Someone')
$$;
revoke execute on function public.vault_name() from public, anon, authenticated;

-- Is a password set, and until when is #critical-logs open for me?
create or replace function public.vault_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins'; end if;
  return jsonb_build_object(
    'set', exists (select 1 from public.vault),
    'until', (select until from public.vault_unlocks where player = (select auth.uid()) and until > now()));
end $$;

-- Open #critical-logs for 15 minutes. Wrong passwords don't raise (that would undo the log line): they return ok=false.
create or replace function public.vault_open(p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); h text; fails int; v_until timestamptz;
begin
  if not public.is_admin() then raise exception 'Only admins'; end if;
  select pass_hash into h from public.vault where id = 1;
  if h is null then return jsonb_build_object('ok', false, 'error', 'unset'); end if;
  select count(*) into fails from public.vault_fails where player = me and at > now() - interval '1 hour';
  if fails >= 5 then return jsonb_build_object('ok', false, 'error', 'wait'); end if;
  if h <> extensions.crypt(coalesce(p_password, ''), h) then
    insert into public.vault_fails (player) values (me);
    perform public.log_insert('public-logs', public.vault_name() || ' typed a wrong password for #critical-logs.');
    perform public.log_insert('private-logs', public.vault_name() || ' typed a wrong password for #critical-logs (' || (fails + 1) || ' in the last hour, 5 allowed).');
    return jsonb_build_object('ok', false, 'error', 'wrong', 'left', 4 - fails);
  end if;
  v_until := now() + interval '15 minutes';
  insert into public.vault_unlocks (player, until) values (me, v_until)
    on conflict (player) do update set until = excluded.until;
  perform public.log_insert('public-logs', public.vault_name() || ' opened #critical-logs (only for a critical server problem). It closes at '
    || to_char(v_until at time zone 'UTC', 'HH24:MI') || ' UTC.');
  perform public.log_insert('private-logs', public.vault_name() || ' opened #critical-logs until ' || to_char(v_until at time zone 'UTC', 'HH24:MI') || ' UTC.');
  perform public.log_insert('critical-logs', public.vault_name() || ' opened this channel until ' || to_char(v_until at time zone 'UTC', 'HH24:MI') || ' UTC.');
  return jsonb_build_object('ok', true, 'until', v_until);
end $$;

create or replace function public.vault_close() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins'; end if;
  if exists (select 1 from public.vault_unlocks where player = (select auth.uid()) and until > now()) then
    perform public.log_insert('public-logs', public.vault_name() || ' closed #critical-logs.');
    perform public.log_insert('critical-logs', public.vault_name() || ' closed this channel.');
  end if;
  delete from public.vault_unlocks where player = (select auth.uid());
end $$;

revoke execute on function public.vault_status(), public.vault_open(text), public.vault_close() from public, anon;
grant execute on function public.vault_status(), public.vault_open(text), public.vault_close() to authenticated;

-- Admin website: set or change the password (at least 8 characters). Everyone who had it open is closed out.
create or replace function public.site_set_vault_password(p_token text, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare had boolean := exists (select 1 from public.vault);
begin
  perform public.site_check(p_token);
  if char_length(coalesce(p_password, '')) < 8 then raise exception 'Use at least 8 characters.'; end if;
  insert into public.vault (id, pass_hash, set_at) values (1, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now())
    on conflict (id) do update set pass_hash = excluded.pass_hash, set_at = now();
  delete from public.vault_unlocks;
  delete from public.vault_fails;
  perform public.site_act(p_token, case when had then 'changed the #critical-logs password' else 'set the #critical-logs password' end, null);
end $$;
revoke execute on function public.site_set_vault_password(text, text) from public;
grant execute on function public.site_set_vault_password(text, text) to anon, authenticated;

create or replace function public.site_vault_set(p_token text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  return exists (select 1 from public.vault);
end $$;
revoke execute on function public.site_vault_set(text) from public;
grant execute on function public.site_vault_set(text) to anon, authenticated;

-- Admin website actions: all three log channels.
create or replace function public.site_audit_to_logs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare line text;
begin
  line := new.username || ' (admin site): ' || new.action || coalesce(' → ' || new.target, '');
  perform public.log_insert('public-logs', line);
  perform public.log_insert('private-logs', line);
  perform public.log_insert('critical-logs', line);
  return new;
end $$;

-- ---------------------------------------------------------------- team changes in #public-logs
-- Teams are public anyway (Teams tab, colored names in the game), so this gives nobody an edge.
create or replace function public.team_label(p_player uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select name || case when test then ' (Test)' else '' end from public.profiles where id = p_player), 'Someone')
$$;
revoke execute on function public.team_label(uuid) from public, anon, authenticated;

create or replace function public.team_log_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if tg_op = 'INSERT' then
    select name into t from public.teams where id = new.team;
    -- The creator's own row comes with the team: "made team" covers it.
    if exists (select 1 from public.teams where id = new.team and owner = new.player and created_at > now() - interval '5 seconds') then return new; end if;
    perform public.log_insert('public-logs', public.team_label(new.player) || ' joined team ' || coalesce(t, '?') || '.');
    return new;
  end if;
  select name into t from public.teams where id = old.team;
  if t is null then return old; end if;
  if old.player = (select auth.uid()) then
    perform public.log_insert('public-logs', public.team_label(old.player) || ' left team ' || t || '.');
  else
    perform public.log_insert('public-logs', public.team_label(old.player) || ' was removed from team ' || t || '.');
  end if;
  return old;
end $$;
revoke execute on function public.team_log_member() from public, anon, authenticated;
drop trigger if exists a_team_log_member on public.team_members;
create trigger a_team_log_member after insert or delete on public.team_members for each row execute function public.team_log_member();

create or replace function public.team_log_team() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_insert('public-logs', public.team_label(new.owner) || ' made team ' || new.name || '.');
    return new;
  end if;
  perform public.log_insert('public-logs', 'Team ' || old.name || ' is gone (no players left).');
  return old;
end $$;
revoke execute on function public.team_log_team() from public, anon, authenticated;
drop trigger if exists team_log_team on public.teams;
create trigger team_log_team after insert or delete on public.teams for each row execute function public.team_log_team();
