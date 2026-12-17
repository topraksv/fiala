-- The heartbeat without the service-role key. `keepalive.yml` held that key,
-- which bypasses every policy, to touch one row; a leak from a public
-- repository's Actions would have opened every table. The workflow now calls
-- this function with the publishable key every client already ships, so the
-- only thing that key gains is a beat.
--
-- It moves the row only when it is an hour old: anyone holding the
-- publishable key can call it, and a flood of calls then writes at most one
-- row an hour. A call that writes nothing is still a request to the database,
-- which is what keeps a free project from pausing. Signed-in clients get no
-- grant: the app never calls it.
--
-- Rejected: an anon SELECT policy on `keep_alive` (the table stays closed to
-- every client role), a shared-secret argument (a new secret only the owner
-- can set) and calling an existing anon RPC (it spends the feedback quota).
begin;

create function definers.keep_alive_beat()
returns void language sql security definer set search_path = ''
as $$
  insert into public.keep_alive (id) values (1)
  on conflict (id) do update set pinged_at = now()
  where public.keep_alive.pinged_at < now() - interval '1 hour'
$$;

create function public.keep_alive_beat()
returns void language sql security invoker set search_path = ''
as $$ select definers.keep_alive_beat() $$;

revoke all on function definers.keep_alive_beat() from public, anon, authenticated, service_role;
revoke all on function public.keep_alive_beat() from public, anon, authenticated, service_role;
grant execute on function definers.keep_alive_beat() to anon;
grant execute on function public.keep_alive_beat() to anon;

commit;
