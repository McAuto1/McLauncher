create or replace function public.before_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; recent int; last_body text;
begin
  new.body := public.clean_text(btrim(new.body));
  if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
  -- Game chat from the McLauncherGuard bridge keeps its own author and skips the player checks.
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

create or replace function public.before_dm() returns trigger
language plpgsql security definer set search_path = '' as $$
declare recent int; last_body text;
begin
  new.body := public.clean_text(btrim(new.body));
  if char_length(new.body) = 0 then raise exception 'Empty message'; end if;
  new.created_at := now();
  new.read_at := null;
  select count(*) into recent from public.dms where sender = new.sender and created_at > now() - interval '10 seconds';
  if recent >= 8 then raise exception 'Slow down a little'; end if;
  select body into last_body from public.dms where sender = new.sender and recipient = new.recipient
    and created_at > now() - interval '30 seconds' order by id desc limit 1;
  if last_body is not null and lower(last_body) = lower(new.body) then raise exception 'You just sent that'; end if;
  update public.profiles set last_seen = now() where id = new.sender;
  return new;
end $$;

create or replace function public.bridge_post(secret text, mc_uuid text, name text, body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare new_id bigint;
begin
  if not exists (select 1 from public.bridge_secrets b where b.secret = bridge_post.secret) then raise exception 'Bad bridge secret'; end if;
  perform set_config('mcl.bridge', '1', true);
  insert into public.messages (channel, author, author_mc, author_name, body, source)
    values ('general', (select id from public.profiles p where p.mc_uuid = bridge_post.mc_uuid), bridge_post.mc_uuid, left(bridge_post.name, 16), left(bridge_post.body, 500), 'game')
    returning id into new_id;
  perform set_config('mcl.bridge', '', true);
  return new_id;
end $$;
revoke execute on function public.before_message(), public.before_dm() from public, anon, authenticated;
revoke execute on function public.is_player() from public, anon;
grant execute on function public.is_player() to authenticated;

-- After setup (not in git): a starting word list, and the bridge secret for McLauncherGuard's config.
--   insert into public.banned_words (word) values ('...'), ...;
--   insert into public.bridge_secrets (secret) values (encode(gen_random_bytes(24), 'hex')) returning secret;
