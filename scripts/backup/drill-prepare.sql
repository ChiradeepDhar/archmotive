-- Prepares an empty Postgres database for a restore drill: the Supabase roles that policies and
-- grants name, and the auth.uid() function that policies call. Auth tables come from the dump.
-- Runs only against the drill's throwaway database (never production).

-- pg_dump 17 recreates the public schema when it is selected, so the empty default one goes first.
drop schema if exists public cascade;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'content_publisher'] loop
    if not exists (select from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
