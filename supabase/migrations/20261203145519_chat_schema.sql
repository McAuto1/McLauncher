-- McLauncher chat. Applied to the Supabase project "McLauncher" (clyucqcuhfajuomuefoh).

-- Players: one row per Minecraft account that signed in to McLauncher chat. Only the mc-auth function writes here.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  mc_uuid text not null unique,
  name text not null,
  admin boolean not null default false,
  muted_until timestamptz,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

-- Names allowed to be chat admins (set on sign-in).
create table public.admin_names (name text primary key);
insert into public.admin_names (name) values ('YesDrip');

create table public.channels (
  id text primary key,
  name_en text not null,
  name_es text not null,
  sort int not null default 0,
  admin_only boolean not null default false
);
insert into public.channels (id, name_en, name_es, sort, admin_only) values
  ('news', 'News', 'Noticias', 0, true),
  ('general', 'General', 'General', 1, false),
  ('builds', 'Builds', 'Construcciones', 2, false),
  ('trades', 'Trades', 'Intercambios', 3, false),
  ('help', 'Help', 'Ayuda', 4, false);

create table public.messages (
  id bigint generated always as identity primary key,
  channel text not null references public.channels (id),
  author uuid references public.profiles (id) on delete set null,
  author_mc text not null,
  author_name text not null,
  body text not null check (char_length(body) between 1 and 500),
  source text not null default 'launcher' check (source in ('launcher', 'game')),
  created_at timestamptz not null default now()
);
create index messages_channel_id on public.messages (channel, id desc);
create index messages_author_time on public.messages (author, created_at desc);

create table public.dms (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender <> recipient)
);
create index dms_pair on public.dms (least(sender, recipient), greatest(sender, recipient), id desc);
create index dms_unread on public.dms (recipient) where read_at is null;
create index dms_sender_time on public.dms (sender, created_at desc);

-- Words replaced with *** in every message. Admins edit this table from the dashboard.
create table public.banned_words (word text primary key);

-- One-time codes for the Minecraft sign-in (the mc-auth function only).
create table public.auth_challenges (server_id text primary key, created_at timestamptz not null default now());

-- Game chat bridge: the McLauncherGuard plugin proves itself with this secret.
create table public.bridge_secrets (secret text primary key, created_at timestamptz not null default now());

alter table public.profiles enable row level security;
alter table public.admin_names enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.dms enable row level security;
alter table public.banned_words enable row level security;
alter table public.auth_challenges enable row level security;
alter table public.bridge_secrets enable row level security;

-- Only players with a profile (made by mc-auth) can read or write anything.
create function public.is_player() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()))
$$;

create policy "players read profiles" on public.profiles for select to authenticated using ((select public.is_player()));
create policy "players read channels" on public.channels for select to authenticated using ((select public.is_player()));
create policy "players read messages" on public.messages for select to authenticated using ((select public.is_player()));
create policy "players post messages" on public.messages for insert to authenticated
  with check (author = (select auth.uid()) and (select public.is_player()));
create policy "read own dms" on public.dms for select to authenticated
  using ((select auth.uid()) in (sender, recipient));
create policy "send dms" on public.dms for insert to authenticated
  with check (sender = (select auth.uid()) and (select public.is_player()));
create policy "mark dms read" on public.dms for update to authenticated
  using (recipient = (select auth.uid())) with check (recipient = (select auth.uid()));

-- Clients may only touch read_at on a DM, nothing else.
revoke update on public.dms from authenticated, anon;
grant update (read_at) on public.dms to authenticated;
revoke all on public.profiles, public.admin_names, public.banned_words, public.auth_challenges, public.bridge_secrets from anon;
revoke insert, update, delete on public.profiles, public.channels from authenticated;
revoke all on public.admin_names, public.banned_words, public.auth_challenges, public.bridge_secrets from authenticated;

-- Word filter: whole words, any case, replaced with stars.
create function public.clean_text(t text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare w text;
begin
  for w in select word from public.banned_words loop
    t := regexp_replace(t, '\m' || regexp_replace(w, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M', repeat('*', char_length(w)), 'gi');
  end loop;
  return t;
end $$;

-- Replaced by the next migration (kept so the history matches the project).
create function public.before_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  return new;
end $$;
create trigger before_message before insert on public.messages for each row execute function public.before_message();

create function public.before_dm() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  return new;
end $$;
create trigger before_dm before insert on public.dms for each row execute function public.before_dm();

-- Game chat bridge (called by the plugin with the bridge secret, no player sign-in).
create function public.bridge_post(secret text, mc_uuid text, name text, body text) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  return 0;
end $$;

create function public.bridge_poll(secret text, after_id bigint)
returns table (id bigint, author_name text, body text)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_poll.secret) then raise exception 'Bad bridge secret'; end if;
  if after_id < 0 then
    return query select coalesce(max(m.id), 0), ''::text, ''::text from public.messages m;
    return;
  end if;
  return query select m.id, m.author_name, m.body from public.messages m
    where m.id > after_id and m.channel = 'general' and m.source = 'launcher' order by m.id limit 50;
end $$;

revoke execute on function public.bridge_post(text, text, text, text), public.bridge_poll(text, bigint) from public;
grant execute on function public.bridge_post(text, text, text, text), public.bridge_poll(text, bigint) to anon, authenticated;
revoke execute on function public.clean_text(text), public.before_message(), public.before_dm() from public, anon, authenticated;

-- Live updates
alter publication supabase_realtime add table public.messages, public.dms;
