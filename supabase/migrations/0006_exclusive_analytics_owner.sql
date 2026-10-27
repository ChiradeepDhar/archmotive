-- Exactly one analytics owner. Email is used only by a trusted operator to resolve an
-- existing, confirmed GitHub account; all subsequent authorization uses its immutable
-- Supabase user ID. No browser-supplied email or editable profile metadata grants access.
begin;

do $$
begin
  if (select count(*) from public.analytics_admins) > 1 then
    raise exception 'Retain only the intended analytics owner before applying migration 0006';
  end if;
end $$;
create unique index analytics_single_owner on public.analytics_admins ((true));

create function public.analytics_set_owner_by_email(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  matches uuid[];
  owner_id uuid;
begin
  if p_email is null or length(trim(p_email)) = 0 or length(p_email) > 320 then
    raise exception 'A unique confirmed GitHub account is required' using errcode = '22023';
  end if;
  select array_agg(u.id) into matches from auth.users u
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
    and (u.raw_app_meta_data ->> 'provider' = 'github'
      or coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'github');
  if coalesce(cardinality(matches), 0) <> 1 then
    raise exception 'A unique confirmed GitHub account is required' using errcode = '22023';
  end if;
  owner_id := matches[1];
  lock table public.analytics_admins in share row exclusive mode;
  delete from public.analytics_admins where user_id <> owner_id;
  insert into public.analytics_admins (user_id) values (owner_id) on conflict (user_id) do nothing;
  return owner_id;
end $$;
revoke all on function public.analytics_set_owner_by_email(text) from public, anon, authenticated;
grant execute on function public.analytics_set_owner_by_email(text) to service_role;

commit;
