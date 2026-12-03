-- McLauncher's web API (advent cases, items, wardrobe, friends' cards, join tickets) on Supabase,
-- so it works without the Minecraft server. Served by the mcl-api function. Only that function
-- (service role) touches these tables: RLS is on with no policies.

-- Each player's items, opened doors, bonus cases and equipped cosmetics (was one JSON file per player).
create table public.players (
  uuid text primary key,                       -- Minecraft uuid, no dashes, lower case
  name text,
  last_seen bigint not null default 0,         -- epoch seconds
  owned jsonb not null default '{}'::jsonb,    -- itemId -> won at (epoch seconds)
  doors jsonb not null default '{}'::jsonb,    -- "2026-12-14" -> itemId
  bonus jsonb not null default '{}'::jsonb,    -- caseId -> unopened count
  equipped jsonb not null default '{}'::jsonb, -- slot -> itemId
  paused text,                                 -- why the account is paused (null = fine)
  paused_at bigint not null default 0
);
create index players_name on public.players (lower(name));

create table public.api_sessions (
  token text primary key,
  uuid text not null,
  name text not null,
  admin boolean not null default false,
  expires timestamptz not null
);
create index api_sessions_expires on public.api_sessions (expires);

create table public.api_nonces (nonce text primary key, created_at timestamptz not null default now());

-- Season and secrets. ticket_secret must match ticket-secret in McLauncherGuard's config.yml.
create table public.settings (key text primary key, value text not null);
insert into public.settings (key, value) values
  ('season_year', '2026'), ('advent_start', '12-14'), ('advent_days', '28'), ('timezone', 'Europe/Madrid');
-- After setup (not in git): insert into public.settings values ('ticket_secret', '<same as the plugin>');

alter table public.players enable row level security;
alter table public.api_sessions enable row level security;
alter table public.api_nonces enable row level security;
alter table public.settings enable row level security;
revoke all on public.players, public.api_sessions, public.api_nonces, public.settings from anon, authenticated;

-- Open a case in one step, so two clicks can't open the same door twice.
create function public.api_open_commit(p_uuid text, p_door text, p_bonus text, p_item text, p_now bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.players;
begin
  select * into d from public.players where uuid = p_uuid for update;
  if d.uuid is null then return 'missing'; end if;
  if p_door is not null then
    if d.doors ? p_door then return 'opened'; end if;
    update public.players set doors = doors || jsonb_build_object(p_door, p_item),
      owned = case when owned ? p_item then owned else owned || jsonb_build_object(p_item, p_now) end
      where uuid = p_uuid;
  else
    if coalesce((d.bonus ->> p_bonus)::int, 0) <= 0 then return 'none'; end if;
    update public.players set bonus = bonus || jsonb_build_object(p_bonus, (d.bonus ->> p_bonus)::int - 1),
      owned = case when owned ? p_item then owned else owned || jsonb_build_object(p_item, p_now) end
      where uuid = p_uuid;
  end if;
  return 'ok';
end $$;
revoke execute on function public.api_open_commit(text, text, text, text, bigint) from public, anon, authenticated;
