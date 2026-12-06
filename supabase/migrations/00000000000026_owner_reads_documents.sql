-- The household's owner reads every document in it, chosen or not (the
-- owner of the app's decision, `docs/BACKLOG.md` until now). A document kept
-- to its writer alone is in the writer's own cabinet, which cannot be shared
-- (migration 6), so it stays theirs.
--
-- Reading is all it adds. Changing a document, its links or its file stays
-- with its writer and those chosen (`reads_document`, migration 25): the
-- insert and update policies and `can_place_document` keep asking it, so an
-- owner left out can neither overwrite the row nor upload at its file's id
-- and name it in a row of their own. Only the read policies ask
-- `sees_document`, which adds the owner.
begin;

create function private.sees_document(cabinet uuid, writer uuid, readers text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.reads_document(writer, readers) or private.is_cabinet_owner(cabinet);
$$;

revoke all on function private.sees_document(uuid, uuid, text) from public, anon;
grant execute on function private.sees_document(uuid, uuid, text) to authenticated;

drop policy documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated
  using (private.can_read_cabinet(cabinet_id) and private.sees_document(cabinet_id, created_by, readers));

-- A link is read beside a document its reader sees (the select policy follows
-- the one above by itself), and changed only by one the document was chosen for.
drop policy document_links_update on public.document_links;
create policy document_links_update on public.document_links for update to authenticated
  using (
    private.can_write_cabinet(cabinet_id)
    and exists (
      select 1 from public.documents d
       where d.cabinet_id = document_links.cabinet_id and d.id = document_links.document_id
         and private.reads_document(d.created_by, d.readers)
    )
  )
  with check (private.can_write_cabinet(cabinet_id));

-- A device pulls what changed after its cursor (src/sync/engine.ts), and the
-- owner's cursor is already past the documents kept from them until now, so
-- those rows and their links are stamped once, to be pulled again. Only
-- `updated_at` moves, so this is no bulk change of data (docs/RELEASE.md):
-- nothing in the rows changes, and a device with an edit still to send keeps it.
update public.documents d set updated_at = pg_catalog.now()
 where d.readers is not null
   and d.deleted_at is null
   and d.created_by is distinct from (select c.owner_id from public.cabinets c where c.id = d.cabinet_id);

update public.document_links l set updated_at = pg_catalog.now()
 where l.deleted_at is null
   and exists (
     select 1 from public.documents d
      where d.cabinet_id = l.cabinet_id and d.id = l.document_id
        and d.readers is not null
        and d.deleted_at is null
        and d.created_by is distinct from (select c.owner_id from public.cabinets c where c.id = d.cabinet_id)
   );

commit;
