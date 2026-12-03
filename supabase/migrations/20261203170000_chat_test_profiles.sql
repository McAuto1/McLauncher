-- Test profiles: made-up players an admin can switch to on their own PC. They are real chat accounts
-- (they post, DM and show up for everyone) with a Test tag. Only the mc-auth function creates them.
alter table public.profiles add column test boolean not null default false;
alter table public.profiles add column owner uuid references public.profiles (id) on delete cascade;
create index profiles_owner on public.profiles (owner);

-- Game chat shows test profiles as "Name (Test)".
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
    where m.id > after_id and m.channel = 'general' and m.source = 'launcher' order by m.id limit 50;
end $$;
revoke execute on function public.bridge_poll(text, bigint) from public;
grant execute on function public.bridge_poll(text, bigint) to anon, authenticated;
