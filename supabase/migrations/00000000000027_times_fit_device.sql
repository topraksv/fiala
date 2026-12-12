-- A time no device can read. A pull refuses a whole page holding a `_at`
-- value `Date.parse` cannot read (`src/kit/sync/rows.ts`): the cursor must
-- not move past a row that did not land. Postgres takes 'infinity', BC and
-- five-digit years and prints them in forms the device refuses, so one such
-- value from any member (a viewer's own `seen_at`, an editor's `created_at`
-- or `deleted_at`) stopped that table's pull, and every table after it, for
-- every member of the household. The server stops taking them, in every timestamptz
-- column the app syncs. The floor is 1970, before which no device clock
-- writes, since years below 1000 print with leading zeros no phone's engine
-- was measured to read. Rejected: skipping the row on the device, which loses
-- it behind the cursor.
do $$
declare
  c record;
begin
  for c in
    select table_name, column_name from information_schema.columns
     where table_schema = 'public' and data_type = 'timestamp with time zone'
       and table_name in ('settings', 'cabinets', 'cabinet_members', 'people', 'locations', 'tags', 'products',
                          'product_tags', 'packages', 'package_moves', 'package_changes', 'documents',
                          'document_links', 'dose_plans', 'dose_logs')
  loop
    execute format(
      'alter table public.%I add constraint %I check (%I >= ''1970-01-01 00:00:00+00'' and %I < ''10000-01-01 00:00:00+00'')',
      c.table_name, c.column_name || '_fits_device', c.column_name, c.column_name);
  end loop;
end;
$$;
