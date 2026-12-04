-- Admin website: change any player's items, ban accounts, keep a log of what admins did,
-- and a cap on failed sign-ins across all names (on top of the per-name one).

alter table public.players add column banned text;              -- why the account is banned (null = fine)
alter table public.players add column banned_at bigint not null default 0;

create table public.site_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  username text not null,
  action text not null,
  target text
);
alter table public.site_audit enable row level security;
revoke all on public.site_audit from anon, authenticated;

-- Session check that also writes the log line. Returns the admin's name.
create function public.site_act(p_token text, p_action text, p_target text) returns text
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  who := public.site_check(p_token);
  insert into public.site_audit (username, action, target) values (who, left(p_action, 200), left(p_target, 100));
  return who;
end $$;
revoke execute on function public.site_act(text, text, text) from public, anon, authenticated;

-- Sign-in: also stop after 30 failed tries in 15 minutes over all names (someone guessing names).
create or replace function public.site_login(p_user text, p_pass text) returns text
language plpgsql security definer set search_path = '' as $$
declare u public.site_users; tok text;
begin
  if (select count(*) from public.site_login_fails where lower(username) = lower(p_user) and at > now() - interval '15 minutes') >= 8
     or (select count(*) from public.site_login_fails where at > now() - interval '15 minutes') >= 30 then
    raise exception 'Too many tries. Wait 15 minutes.';
  end if;
  select * into u from public.site_users where lower(username) = lower(p_user);
  if u.username is null or u.pass_hash <> extensions.crypt(p_pass, u.pass_hash) then
    -- Returns null instead of raising, so the failed try is kept (an error would roll it back).
    insert into public.site_login_fails (username) values (left(p_user, 60));
    return null;
  end if;
  delete from public.site_login_fails where lower(username) = lower(p_user) or at < now() - interval '1 day';
  delete from public.site_sessions where expires < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.site_sessions values (tok, u.username, now() + interval '12 hours');
  insert into public.site_audit (username, action) values (u.username, 'signed in');
  return tok;
end $$;

-- The list now says who is banned.
create or replace function public.site_players(p_token text) returns jsonb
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
      'banned', pl.banned,
      'items', coalesce((select count(*) from jsonb_object_keys(pl.owned)), 0),
      'lastSeen', greatest(extract(epoch from pr.last_seen)::bigint, coalesce(pl.last_seen, 0))
    ) as x
    from public.profiles pr
    full join public.players pl on pl.uuid = replace(pr.mc_uuid, '-', '')
    where coalesce(pr.name, pl.name) is not null
  ) t), '[]'::jsonb);
end $$;

-- One player's items and what they wear.
create function public.site_items(p_token text, p_uuid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pl public.players;
begin
  perform public.site_check(p_token);
  select * into pl from public.players where uuid = lower(replace(p_uuid, '-', ''));
  return jsonb_build_object('owned', coalesce(pl.owned, '{}'::jsonb), 'equipped', coalesce(pl.equipped, '{}'::jsonb));
end $$;

-- Replace a player's items: p_owned is a list of item ids, p_equipped is {slot: itemId}.
-- Items they keep keep their date; worn items they no longer own come off.
create function public.site_set_items(p_token text, p_uuid text, p_name text, p_owned jsonb, p_equipped jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare u text := lower(replace(p_uuid, '-', '')); old jsonb; owned jsonb := '{}'::jsonb; eq jsonb := '{}'::jsonb; id text; k text; ts bigint := extract(epoch from now())::bigint;
begin
  if u !~ '^[0-9a-f]{32}$' then raise exception 'Bad player id'; end if;
  if jsonb_typeof(p_owned) <> 'array' or jsonb_array_length(p_owned) > 500 then raise exception 'Bad item list'; end if;
  perform public.site_act(p_token, 'set items (' || jsonb_array_length(p_owned) || ')', coalesce(p_name, u));
  select players.owned into old from public.players where uuid = u;
  for id in select jsonb_array_elements_text(p_owned) loop
    if id !~ '^[a-z0-9_]{1,40}$' then raise exception 'Bad item id %', id; end if;
    owned := owned || jsonb_build_object(id, coalesce(old -> id, to_jsonb(ts)));
  end loop;
  if jsonb_typeof(p_equipped) = 'object' then
    for k, id in select key, value from jsonb_each_text(p_equipped) loop
      if k in ('cape', 'hat', 'name', 'trail', 'card') and owned ? id then eq := eq || jsonb_build_object(k, id); end if;
    end loop;
  end if;
  insert into public.players (uuid, name, owned, equipped) values (u, nullif(p_name, ''), owned, eq)
    on conflict (uuid) do update set owned = excluded.owned, equipped = excluded.equipped;
end $$;

-- Ban or unban. A banned player gets no join ticket, is kicked from the server, and can't write in the chat.
create function public.site_ban(p_token text, p_uuid text, p_name text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare u text := lower(replace(p_uuid, '-', '')); r text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if u !~ '^[0-9a-f]{32}$' then raise exception 'Bad player id'; end if;
  perform public.site_act(p_token, case when r is null then 'unban' else 'ban: ' || r end, coalesce(p_name, u));
  insert into public.players (uuid, name, banned, banned_at) values (u, nullif(p_name, ''), left(r, 200), case when r is null then 0 else extract(epoch from now())::bigint end)
    on conflict (uuid) do update set banned = excluded.banned, banned_at = excluded.banned_at;
  update public.profiles set muted_until = case when r is null then null else 'infinity'::timestamptz end
    where replace(mc_uuid, '-', '') = u;
end $$;

-- The last 100 things admins did.
create function public.site_log(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.site_check(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object('at', at, 'who', username, 'action', action, 'target', target) order by id desc)
    from (select * from public.site_audit order by id desc limit 100) t), '[]'::jsonb);
end $$;

-- Existing actions now write to the log too.
create or replace function public.site_set_admin(p_token text, p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_name !~ '^[A-Za-z0-9_]{1,16}$' then raise exception 'That isn''t a Minecraft name'; end if;
  perform public.site_act(p_token, case when p_on then 'make admin' else 'remove admin' end, p_name);
  if p_on then
    insert into public.admin_names (name) values (p_name) on conflict do nothing;
  else
    delete from public.admin_names where lower(name) = lower(p_name);
  end if;
  update public.profiles set admin = p_on where lower(name) = lower(p_name) and not test;
end $$;

create or replace function public.site_mute(p_token text, p_chat_id uuid, p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.site_act(p_token, case when p_minutes > 0 then 'mute ' || p_minutes || ' min' else 'unmute' end,
    (select name from public.profiles where id = p_chat_id));
  update public.profiles set muted_until = case when p_minutes > 0 then now() + make_interval(mins => p_minutes) end where id = p_chat_id;
end $$;

create or replace function public.site_unpause(p_token text, p_uuid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.site_act(p_token, 'unpause', (select coalesce(name, uuid) from public.players where uuid = p_uuid));
  update public.players set paused = null, paused_at = 0 where uuid = p_uuid;
end $$;

revoke execute on function public.site_items(text, text), public.site_set_items(text, text, text, jsonb, jsonb),
  public.site_ban(text, text, text, text), public.site_log(text) from public;
grant execute on function public.site_items(text, text), public.site_set_items(text, text, text, jsonb, jsonb),
  public.site_ban(text, text, text, text), public.site_log(text) to anon, authenticated;
