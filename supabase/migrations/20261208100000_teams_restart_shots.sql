-- Teams, team chat, the restart countdown and screenshots in chat.
--
-- Teams: any player creates one (name + Minecraft color) and invites others; only the creator invites and kicks.
-- One team per player, up to 4 players. Teams are public (everyone sees who is in which). Leaving or being kicked
-- starts a 24 h wait before joining or creating another team. A team with nobody left is deleted, with its chat.
-- If the creator leaves, the member who joined first becomes the creator.
-- Each team gets a private chat channel only its members can read (admins too: no exceptions). McLauncherGuard links
-- it with /tc in the game.

-- ---------------------------------------------------------------- tables
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null,
  owner uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index teams_name on public.teams (lower(name));

create table public.team_members (
  player uuid primary key references public.profiles (id) on delete cascade,   -- one team per player
  team uuid not null references public.teams (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index team_members_team on public.team_members (team);

create table public.team_invites (
  team uuid not null references public.teams (id) on delete cascade,
  invitee uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team, invitee)
);
create index team_invites_invitee on public.team_invites (invitee);

-- Leaving or being kicked: no other team until this time.
create table public.team_cooldowns (
  player uuid primary key references public.profiles (id) on delete cascade,
  until timestamptz not null
);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;
alter table public.team_cooldowns enable row level security;
revoke all on public.teams, public.team_members, public.team_invites, public.team_cooldowns from anon;
revoke insert, update, delete on public.teams, public.team_members, public.team_invites, public.team_cooldowns from authenticated;

-- My team (null if none).
create function public.my_team() returns uuid
language sql stable security definer set search_path = '' as $$
  select team from public.team_members where player = (select auth.uid())
$$;
revoke execute on function public.my_team() from public, anon;
grant execute on function public.my_team() to authenticated;

create policy "players read teams" on public.teams for select to authenticated using ((select public.is_player()));
create policy "players read members" on public.team_members for select to authenticated using ((select public.is_player()));
create policy "see own and team invites" on public.team_invites for select to authenticated
  using (invitee = (select auth.uid()) or team = (select public.my_team()));
create policy "see own cooldown" on public.team_cooldowns for select to authenticated using (player = (select auth.uid()));

-- ---------------------------------------------------------------- team chat channels
alter table public.channels add column if not exists team uuid references public.teams (id) on delete cascade;
create unique index if not exists channels_team on public.channels (team) where team is not null;

-- Team channels: members only. Other private channels: admins only. The rest: every player.
create or replace function public.can_read_channel(p_channel text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when c.team is not null then exists (select 1 from public.team_members m where m.team = c.team and m.player = (select auth.uid()))
      else not c.private or public.is_admin()
    end
    from public.channels c where c.id = p_channel), false)
$$;

drop policy if exists "players read channels" on public.channels;
create policy "players read channels" on public.channels for select to authenticated
  using ((select public.is_player()) and public.can_read_channel(id));

-- ---------------------------------------------------------------- screenshots in chat
alter table public.messages add column if not exists image text;
alter table public.messages add constraint messages_image_path
  check (image is null or image ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png)$');

-- Posting: log channels are for the server only; team channels for their members; images only from your own folder.
create or replace function public.before_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; recent int; last_body text; sys boolean; v_team uuid;
begin
  new.body := btrim(new.body);
  if coalesce(current_setting('mcl.log', true), '') = '1' then
    new.source := 'log';
    new.image := null;
    new.created_at := now();
    if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
    return new;
  end if;
  new.body := public.clean_text(new.body);
  if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
  select system, team into sys, v_team from public.channels where id = new.channel;
  if coalesce(sys, false) then raise exception 'Only the server posts here'; end if;
  if coalesce(current_setting('mcl.bridge', true), '') = '1' then
    new.source := 'game';
    new.image := null;
    new.created_at := now();
    return new;
  end if;
  select * into p from public.profiles where id = (select auth.uid());
  if p.id is null then raise exception 'Sign in to McLauncher first'; end if;
  if p.muted_until is not null and p.muted_until > now() then raise exception 'You are muted for now'; end if;
  if v_team is not null and not exists (select 1 from public.team_members where team = v_team and player = p.id) then
    raise exception 'Only team members post here';
  end if;
  if (select admin_only from public.channels where id = new.channel) and not p.admin then
    raise exception 'Only admins post here';
  end if;
  if new.image is not null and split_part(new.image, '/', 1) <> p.id::text then raise exception 'Bad image'; end if;
  select count(*) into recent from public.messages where author = p.id and created_at > now() - interval '10 seconds';
  if recent >= 5 then raise exception 'Slow down a little'; end if;
  select body into last_body from public.messages where author = p.id and created_at > now() - interval '30 seconds' order by id desc limit 1;
  if new.image is null and last_body is not null and lower(last_body) = lower(new.body) then raise exception 'You just sent that'; end if;
  new.author := p.id;
  new.author_mc := p.mc_uuid;
  new.author_name := p.name;
  new.source := 'launcher';
  new.created_at := now();
  update public.profiles set last_seen = now() where id = p.id;
  return new;
end $$;
revoke execute on function public.before_message() from public, anon, authenticated;

-- Team channels go away with their team, not by hand. Admins can't delete inside a team chat they can't read.
create or replace function public.channel_delete(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only admins can remove channels'; end if;
  if p_id in ('general', 'news') or exists (select 1 from public.channels where id = p_id and (system or team is not null)) then
    raise exception 'This channel always stays';
  end if;
  delete from public.messages where channel = p_id;
  delete from public.channels where id = p_id;
end $$;

create or replace function public.delete_message(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages; c public.channels;
begin
  select * into m from public.messages where id = p_id;
  if m.id is null or m.deleted_at is not null then return; end if;
  select * into c from public.channels where id = m.channel;
  if c.system then raise exception 'Log lines can''t be deleted'; end if;
  if not ((public.is_admin() and c.team is null) or (m.author = (select auth.uid()) and m.created_at > now() - interval '5 minutes')) then
    raise exception 'You can only delete your messages in the first 5 minutes';
  end if;
  update public.messages set deleted_at = now(), body = '-', image = null where id = p_id;
end $$;

-- ---------------------------------------------------------------- team rules
create function public.team_check_name(p_name text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  p_name := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  if char_length(p_name) not between 2 and 16 then raise exception 'Team names are 2 to 16 characters'; end if;
  if p_name !~ '^[A-Za-z0-9 _-]+$' then raise exception 'Team names use letters, numbers, spaces, _ and -'; end if;
  if public.clean_text(p_name) <> p_name then raise exception 'Pick another team name'; end if;
  return p_name;
end $$;

create function public.team_check_color(p_color text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_color not in ('red', 'gold', 'yellow', 'green', 'aqua', 'blue', 'light_purple', 'dark_red', 'dark_green',
                     'dark_aqua', 'dark_blue', 'dark_purple', 'white', 'gray') then
    raise exception 'Pick one of the team colors';
  end if;
  return p_color;
end $$;

-- Not in a team and not waiting after leaving one.
create function public.team_free(p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare wait timestamptz;
begin
  if exists (select 1 from public.team_members where player = p_player) then raise exception 'Leave your team first'; end if;
  select until into wait from public.team_cooldowns where player = p_player and until > now();
  if wait is not null then
    raise exception 'You can join a team again in % h', ceil(extract(epoch from wait - now()) / 3600);
  end if;
end $$;

create function public.team_create(p_name text, p_color text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_name text; v_id uuid;
begin
  if not public.is_player() then raise exception 'Sign in first'; end if;
  perform public.team_free(me);
  v_name := public.team_check_name(p_name);
  if exists (select 1 from public.teams where lower(name) = lower(v_name)) then raise exception 'That team name is taken'; end if;
  insert into public.teams (name, color, owner) values (v_name, public.team_check_color(p_color), me) returning id into v_id;
  insert into public.team_members (player, team) values (me, v_id);
  delete from public.team_invites where invitee = me;
  insert into public.channels (id, name_en, name_es, sort, admin_only, private, system, team)
    values ('team-' || v_id, v_name, v_name, 50, false, true, false, v_id);
  return v_id;
end $$;

create function public.team_set_color(p_color text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.teams set color = public.team_check_color(p_color) where owner = (select auth.uid());
  if not found then raise exception 'Only the team creator can do that'; end if;
end $$;

create function public.team_invite(p_player uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_team uuid;
begin
  select id into v_team from public.teams where owner = me;
  if v_team is null then raise exception 'Only the team creator can invite'; end if;
  if not exists (select 1 from public.profiles where id = p_player) or p_player = me then raise exception 'No such player'; end if;
  if exists (select 1 from public.team_members where player = p_player and team = v_team) then return 'member'; end if;
  if exists (select 1 from public.team_invites where team = v_team and invitee = p_player) then return 'already'; end if;
  if (select count(*) from public.team_members where team = v_team) >= 4 then raise exception 'The team is full (4 players)'; end if;
  if (select count(*) from public.team_invites where team = v_team) >= 10 then raise exception 'Too many invites waiting'; end if;
  insert into public.team_invites (team, invitee) values (v_team, p_player);
  return 'sent';
end $$;

create function public.team_cancel_invite(p_player uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.team_invites where invitee = p_player and team = (select id from public.teams where owner = (select auth.uid()));
$$;

create function public.team_decline(p_team uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.team_invites where team = p_team and invitee = (select auth.uid());
$$;

create function public.team_accept(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not exists (select 1 from public.team_invites where team = p_team and invitee = me) then raise exception 'That invite is gone'; end if;
  perform public.team_free(me);
  perform 1 from public.teams where id = p_team for update;
  if (select count(*) from public.team_members where team = p_team) >= 4 then raise exception 'The team is full (4 players)'; end if;
  insert into public.team_members (player, team) values (me, p_team);
  delete from public.team_invites where invitee = me;
end $$;

create function public.team_leave() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  delete from public.team_members where player = me;
  if not found then raise exception 'You aren''t in a team'; end if;
  insert into public.team_cooldowns (player, until) values (me, now() + interval '24 hours')
    on conflict (player) do update set until = excluded.until;
end $$;

create function public.team_kick(p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); v_team uuid;
begin
  select id into v_team from public.teams where owner = me;
  if v_team is null then raise exception 'Only the team creator can kick'; end if;
  if p_player = me then raise exception 'Leave the team instead'; end if;
  delete from public.team_members where player = p_player and team = v_team;
  if not found then raise exception 'They aren''t in your team'; end if;
  insert into public.team_cooldowns (player, until) values (p_player, now() + interval '24 hours')
    on conflict (player) do update set until = excluded.until;
end $$;

-- After anyone leaves (left, kicked, account deleted): a new creator if needed, and an empty team goes away.
create function public.team_after_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
declare next_owner uuid;
begin
  if not exists (select 1 from public.teams where id = old.team) then return null; end if;
  select player into next_owner from public.team_members where team = old.team order by joined_at, player limit 1;
  if next_owner is null then
    delete from public.messages where channel = 'team-' || old.team;
    delete from public.channels where team = old.team;
    delete from public.teams where id = old.team;
  else
    -- The creator left (or their account is gone): whoever joined first takes over.
    update public.teams set owner = next_owner
      where id = old.team and (owner is null or owner = old.player or owner not in (select player from public.team_members where team = old.team));
  end if;
  return null;
end $$;
create trigger team_after_leave after delete on public.team_members for each row execute function public.team_after_leave();

revoke execute on function public.team_check_name(text), public.team_check_color(text), public.team_free(uuid),
  public.team_after_leave() from public, anon, authenticated;
revoke execute on function public.team_create(text, text), public.team_set_color(text), public.team_invite(uuid),
  public.team_cancel_invite(uuid), public.team_decline(uuid), public.team_accept(uuid), public.team_leave(), public.team_kick(uuid) from public, anon;
grant execute on function public.team_create(text, text), public.team_set_color(text), public.team_invite(uuid),
  public.team_cancel_invite(uuid), public.team_decline(uuid), public.team_accept(uuid), public.team_leave(), public.team_kick(uuid) to authenticated;

-- ---------------------------------------------------------------- McLauncherGuard (bridge secret)
create function public.bridge_ok(p_secret text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = p_secret) then raise exception 'Bad bridge secret'; end if;
end $$;
revoke execute on function public.bridge_ok(text) from public, anon, authenticated;

-- Every team with its members' Minecraft uuids (no dashes), for tab colors, /tc and the team HUD. Test profiles left out.
create function public.bridge_teams(secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bridge_ok(secret);
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'members',
      (select coalesce(jsonb_agg(jsonb_build_object('uuid', replace(lower(p.mc_uuid), '-', ''), 'name', p.name) order by m.joined_at), '[]'::jsonb)
         from public.team_members m join public.profiles p on p.id = m.player where m.team = t.id and not p.test)))
    from public.teams t), '[]'::jsonb);
end $$;

-- /tc in the game: into the player's team chat. Returns the team id, or null if they have no team.
create function public.bridge_team_post(secret text, mc_uuid text, body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_team uuid;
begin
  perform public.bridge_ok(secret);
  select * into p from public.profiles x where replace(lower(x.mc_uuid), '-', '') = replace(lower(bridge_team_post.mc_uuid), '-', '') and not x.test;
  if p.id is null then return null; end if;
  select team into v_team from public.team_members where player = p.id;
  if v_team is null then return null; end if;
  perform set_config('mcl.bridge', '1', true);
  insert into public.messages (channel, author, author_mc, author_name, body, source)
    values ('team-' || v_team, p.id, p.mc_uuid, p.name, left(bridge_team_post.body, 500), 'game');
  perform set_config('mcl.bridge', '', true);
  return v_team;
end $$;

-- Team chat written in McLauncher, for teammates in the game. after_id < 0: just the newest id.
create function public.bridge_team_poll(secret text, after_id bigint)
returns table (id bigint, team uuid, author_name text, body text)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bridge_ok(secret);
  if after_id < 0 then
    return query select coalesce(max(m.id), 0), null::uuid, ''::text, ''::text from public.messages m;
    return;
  end if;
  return query select m.id, c.team, m.author_name, case when m.image is not null and m.body = '' then '[image]' else m.body end
    from public.messages m join public.channels c on c.id = m.channel
    where m.id > after_id and c.team is not null and m.source = 'launcher' and m.deleted_at is null order by m.id limit 50;
end $$;

-- ---------------------------------------------------------------- restart countdown
-- The server says when it restarts (/mclauncher restart <minutes>); McLauncher shows the countdown.
create table public.server_state (
  id int primary key default 1 check (id = 1),
  restart_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.server_state (id) values (1);
alter table public.server_state enable row level security;
revoke all on public.server_state from anon;
revoke insert, update, delete on public.server_state from authenticated;
create policy "players read server state" on public.server_state for select to authenticated using ((select public.is_player()));

create function public.bridge_restart(secret text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bridge_ok(secret);
  update public.server_state set restart_at = p_at, updated_at = now() where id = 1;
end $$;

revoke execute on function public.bridge_teams(text), public.bridge_team_post(text, text, text), public.bridge_team_poll(text, bigint),
  public.bridge_restart(text, timestamptz) from public;
grant execute on function public.bridge_teams(text), public.bridge_team_post(text, text, text), public.bridge_team_poll(text, bigint),
  public.bridge_restart(text, timestamptz) to anon, authenticated;

-- ---------------------------------------------------------------- screenshot storage
-- Public bucket (the picture is posted for every player anyway); names are random. Each player uploads only into
-- their own folder (their chat id). Up to 8 MB, JPEG or PNG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('shots', 'shots', true, 8388608, array['image/jpeg', 'image/png'])
  on conflict (id) do nothing;
create policy "players upload own shots" on storage.objects for insert to authenticated
  with check (bucket_id = 'shots' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_player()));

-- ---------------------------------------------------------------- live updates
alter publication supabase_realtime add table public.teams, public.team_members, public.team_invites, public.server_state;
