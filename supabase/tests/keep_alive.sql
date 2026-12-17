-- The heartbeat: `keepalive.yml` calls keep_alive_beat() with the
-- publishable key; no client role reads or writes the table itself.
begin;

set local role postgres;
set local search_path = extensions, public, pg_catalog;

select extensions.plan(8);

-- SQLSTATE, not message text, under whichever role is active.
create function pg_temp.exec_sqlstate(command text)
returns text
language plpgsql
as $$
begin
  execute command;
  return null;
exception when others then
  return sqlstate;
end $$;

-- The linked project already has the workflow's row; the test sets its own.
delete from public.keep_alive;
insert into public.keep_alive (id, pinged_at) values (1, now() - interval '2 hours');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.keep_alive'::regclass),
  'keep_alive has row-level security on'
);

set local role anon;
select is(pg_temp.exec_sqlstate($$select * from public.keep_alive$$), '42501', 'a signed-out request cannot read it');
select lives_ok($$select public.keep_alive_beat()$$, 'but beats with the publishable key');
set local role postgres;
select ok(
  (select pinged_at > now() - interval '1 minute' from public.keep_alive where id = 1),
  'and a two-hour-old beat moves'
);

update public.keep_alive set pinged_at = now() - interval '10 minutes' where id = 1;
set local role anon;
select public.keep_alive_beat();
set local role postgres;
select ok(
  (select pinged_at < now() - interval '9 minutes' from public.keep_alive where id = 1),
  'a ten-minute-old beat stays, so a flood writes one row an hour'
);

set local role authenticated;
select is(pg_temp.exec_sqlstate($$select * from public.keep_alive$$), '42501', 'a signed-in request cannot read it');
select is(pg_temp.exec_sqlstate($$insert into public.keep_alive (id) values (2)$$), '42501', 'or write it');
select is(pg_temp.exec_sqlstate($$select public.keep_alive_beat()$$), '42501', 'or beat: the app never calls it');

select * from extensions.finish();
rollback;
