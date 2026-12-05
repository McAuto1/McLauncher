-- The watchdog warning trusts the player count the launcher sends, so name who triggered it in #private-logs
-- (a troll could otherwise post a fake "server is online" warning every 30 minutes while the server is off).
create or replace function public.log_watchdog(p_online int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare last timestamptz; who text;
begin
  if not public.is_player() or coalesce(p_online, 0) < 1 or p_online > 500 then return false; end if;
  select at into last from public.server_heartbeat where id = 1;
  if last is null or last > now() - interval '3 minutes' then return false; end if;
  if exists (select 1 from public.messages where channel = 'public-logs' and source = 'log'
             and body like 'Warning: the server is online%' and created_at > now() - interval '30 minutes') then
    return false;
  end if;
  select name into who from public.profiles where id = (select auth.uid());
  perform public.log_insert('public-logs', 'Warning: the server is online with ' || p_online
    || ' player(s), but the admin log stopped reporting ' || floor(extract(epoch from now() - last) / 60)
    || ' min ago. McLauncherGuard may have been removed, turned off or changed.');
  perform public.log_insert('private-logs', 'Warning: McLauncher of ' || coalesce(who, '?') || ' saw the server online with '
    || p_online || ' player(s), but the last heartbeat was at ' || to_char(last, 'YYYY-MM-DD HH24:MI')
    || ' UTC. If the server was really off, this report is fake.');
  return true;
end $$;
revoke execute on function public.log_watchdog(int) from public, anon;
grant execute on function public.log_watchdog(int) to authenticated;
