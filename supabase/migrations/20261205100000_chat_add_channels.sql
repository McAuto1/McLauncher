-- Admins add and remove chat channels from McLauncher (the + next to "Channels"). The table stays closed:
-- these two functions are the only way in. Everyone's launcher hears about the change live.

create function public.channel_create(p_name_en text, p_name_es text default null, p_admin_only boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare adm boolean; base text; v_id text; n int := 1;
begin
  select admin and not test into adm from public.profiles where id = (select auth.uid());
  if not coalesce(adm, false) then raise exception 'Only admins can add channels'; end if;
  p_name_en := btrim(coalesce(p_name_en, ''));
  p_name_es := coalesce(nullif(btrim(coalesce(p_name_es, '')), ''), p_name_en);
  if char_length(p_name_en) not between 1 and 24 or char_length(p_name_es) > 24 then
    raise exception 'Channel names are 1 to 24 characters';
  end if;
  base := left(trim(both '-' from regexp_replace(lower(p_name_en), '[^a-z0-9]+', '-', 'g')), 20);
  if base = '' then base := 'channel'; end if;
  v_id := base;
  while exists (select 1 from public.channels where id = v_id) loop
    n := n + 1;
    v_id := base || '-' || n;
  end loop;
  insert into public.channels (id, name_en, name_es, sort, admin_only)
    values (v_id, p_name_en, p_name_es, coalesce((select max(sort) from public.channels), 0) + 1, coalesce(p_admin_only, false));
  return v_id;
end $$;

-- General and News always stay. Removing a channel removes its messages too.
create function public.channel_delete(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare adm boolean;
begin
  select admin and not test into adm from public.profiles where id = (select auth.uid());
  if not coalesce(adm, false) then raise exception 'Only admins can remove channels'; end if;
  if p_id in ('general', 'news') then raise exception 'This channel always stays'; end if;
  delete from public.messages where channel = p_id;
  delete from public.channels where id = p_id;
end $$;

revoke execute on function public.channel_create(text, text, boolean), public.channel_delete(text) from public, anon;
grant execute on function public.channel_create(text, text, boolean), public.channel_delete(text) to authenticated;

alter publication supabase_realtime add table public.channels;
