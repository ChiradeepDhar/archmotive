-- Learning documents share the existing owner-scoped, offline-first workspace transport.
-- No new public data access or role grants. Existing size limits and RLS remain in force.
begin;
alter table public.workspaces drop constraint if exists workspaces_key_check;
alter table public.workspaces add constraint workspaces_key_check
  check (key ~ '^(project|drill:[a-z0-9-]{1,48}|lab:[a-z0-9-]{1,60}|academy:[a-z0-9-]{1,64})$');
commit;
