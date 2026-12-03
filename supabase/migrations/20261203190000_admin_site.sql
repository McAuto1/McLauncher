-- The admin website (admin-site/, hosted on Vercel): sign in with a name and password, then make players
-- admins, mute them in chat, or unpause them. Everything goes through these functions; the tables stay closed.

create table public.site_users (username text primary key, pass_hash text not null);
create table public.site_sessions (token text primary key, username text not null references public.site_users on delete cascade, expires timestamptz not null);
create table public.site_login_fails (id bigint generated always as identity primary key, username text not null, at timestamptz not null default now());
create index site_login_fails_user on public.site_login_fails (lower(username), at);
create index site_sessions_user on public.site_sessions (username);
alter table public.site_users enable row level security;
alter table public.site_sessions enable row level security;
alter table public.site_login_fails enable row level security;
revoke all on public.site_users, public.site_sessions, public.site_login_fails from anon, authenticated;

-- After setup (not in git):
--   insert into public.site_users values ('<name>', extensions.crypt('<password>', extensions.gen_salt('bf', 10)));

create function public.site_login(p_user text, p_pass text) returns text
language plpgsql security definer set search_path = '' as $$
declare u public.site_users; tok text;
begin
  if (select count(*) from public.site_login_fails where lower(username) = lower(p_user) and at > now() - interval '15 minutes') >= 8 then
    raise exception 'Too many tries. Wait 15 minutes.';
  end if;
  select * into u from public.site_users where lower(username) = lower(p_user);
  if u.username is null or u.pass_hash <> extensions.crypt(p_pass, u.pass_hash) then
    -- Returns null instead of raising, so the failed try is kept (an error would roll it back).
    insert into public.site_login_fails (username) values (p_user);
    return null;
  end if;
  delete from public.site_login_fails where lower(username) = lower(p_user);
  delete from public.site_sessions where expires < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.site_sessions values (tok, u.username, now() + interval '12 hours');
  return tok;
end $$;

create function public.site_check(p_token text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare who text;
begin
  select username into who from public.site_sessions where token = p_token and expires > now();
  if who is null then raise exception 'Signed out. Sign in again.'; end if;
  return who;
end $$;

create function public.site_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.site_sessions where token = p_token;
$$;

-- Everyone McLauncher knows: chat profiles and players of the cases/items API, joined by Minecraft uuid.
create function public.site_players(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  return coalesce((select jsonb_agg(x order by x->>'test', lower(x->>'name')) from (
    select jsonb_build_object(
      'name', coalesce(pr.name, pl.name),
      'uuid', coalesce(pl.uuid, replace(pr.mc_uuid, '-', '')),
      'chatId', pr.id,
      'test', coalesce(pr.test, false),
      'admin', exists (select 1 from public.admin_names a where lower(a.name) = lower(coalesce(pr.name, pl.name))) and not coalesce(pr.test, false),
      'mutedUntil', pr.muted_until,
      'paused', pl.paused,
      'items', coalesce((select count(*) from jsonb_object_keys(pl.owned)), 0),
      'lastSeen', greatest(extract(epoch from pr.last_seen)::bigint, coalesce(pl.last_seen, 0))
    ) as x
    from public.profiles pr
    full join public.players pl on pl.uuid = replace(pr.mc_uuid, '-', '')
    where coalesce(pr.name, pl.name) is not null
  ) t), '[]'::jsonb);
end $$;

create function public.site_set_admin(p_token text, p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  if p_name !~ '^[A-Za-z0-9_]{1,16}$' then raise exception 'That isn''t a Minecraft name'; end if;
  if p_on then
    insert into public.admin_names (name) values (p_name) on conflict do nothing;
  else
    delete from public.admin_names where lower(name) = lower(p_name);
  end if;
  update public.profiles set admin = p_on where lower(name) = lower(p_name) and not test;
end $$;

create function public.site_mute(p_token text, p_chat_id uuid, p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  update public.profiles set muted_until = case when p_minutes > 0 then now() + make_interval(mins => p_minutes) end where id = p_chat_id;
end $$;

create function public.site_unpause(p_token text, p_uuid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  update public.players set paused = null, paused_at = 0 where uuid = p_uuid;
end $$;

revoke execute on function public.site_login(text, text), public.site_check(text), public.site_logout(text), public.site_players(text),
  public.site_set_admin(text, text, boolean), public.site_mute(text, uuid, int), public.site_unpause(text, text) from public;
grant execute on function public.site_login(text, text), public.site_logout(text), public.site_players(text),
  public.site_set_admin(text, text, boolean), public.site_mute(text, uuid, int), public.site_unpause(text, text) to anon, authenticated;
