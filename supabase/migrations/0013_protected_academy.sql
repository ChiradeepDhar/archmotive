-- Protected System Design Academy content.
--
-- Lesson bodies, playground templates and code examples are stored here, privately, by content
-- hash. Visitors read only the public catalog (titles, summaries and a short preview of each
-- lesson), which stays on the static content site. Full content is returned only to signed-in
-- learners, through public.academy_asset(), and only when it belongs to the current release or to
-- one retired in the last 30 days, so an open tab keeps working while a new release rolls out.
--
-- The publisher (content_publisher) adds assets and releases, and activates a release through
-- public.academy_activate_release(), which refuses a release whose assets are not all stored. It
-- cannot delete or rewrite anything. Postgres itself checks that each body matches its hash.

create table public.academy_assets (
  sha256     text        primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  kind       text        not null check (kind in ('lesson', 'template', 'example')),
  body       text        not null check (octet_length(body) <= 786432),
  bytes      int         not null check (bytes > 0),
  created_at timestamptz not null default now(),
  constraint academy_assets_hash_matches check (encode(sha256(convert_to(body, 'UTF8')), 'hex') = sha256),
  constraint academy_assets_bytes_match check (octet_length(body) = bytes)
);

create table public.academy_releases (
  revision     text        primary key check (revision ~ '^[0-9a-f]{64}$'),
  -- The public catalog this release was published with (the same JSON the content site serves).
  catalog      jsonb       not null check (jsonb_typeof(catalog) = 'object' and pg_column_size(catalog) <= 1572864),
  asset_hashes text[]      not null check (cardinality(asset_hashes) between 1 and 5000),
  created_at   timestamptz not null default now(),
  activated_at timestamptz,
  retired_at   timestamptz
);
-- At most one current release.
create unique index academy_releases_one_current on public.academy_releases ((true)) where activated_at is not null and retired_at is null;
create index academy_releases_assets_idx on public.academy_releases using gin (asset_hashes);

alter table public.academy_assets enable row level security;
alter table public.academy_releases enable row level security;
revoke all on public.academy_assets, public.academy_releases from public, anon, authenticated;

-- The publisher adds and reads back; it never updates or deletes.
grant select, insert on public.academy_assets, public.academy_releases to content_publisher;
create policy "Publisher adds academy assets" on public.academy_assets for insert to content_publisher with check (true);
create policy "Publisher reads academy assets" on public.academy_assets for select to content_publisher using (true);
create policy "Publisher adds inactive academy releases" on public.academy_releases for insert to content_publisher
  with check (activated_at is null and retired_at is null);
create policy "Publisher reads academy releases" on public.academy_releases for select to content_publisher using (true);

-- Makes a release current, retiring the previous one, only if every asset it lists is stored.
-- Re-activating a retired release is a rollback. Activating the current release changes nothing.
create function public.academy_activate_release(p_revision text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  rel public.academy_releases;
  missing int;
begin
  select * into rel from public.academy_releases where revision = p_revision for update;
  if rel.revision is null then
    raise exception 'no such academy release' using errcode = 'P0002';
  end if;
  if rel.activated_at is not null and rel.retired_at is null then
    return;
  end if;
  select count(*) into missing
  from unnest(rel.asset_hashes) h
  where not exists (select 1 from public.academy_assets a where a.sha256 = h);
  if missing > 0 then
    raise exception 'academy release % is missing % stored asset(s)', left(p_revision, 12), missing using errcode = '23503';
  end if;
  update public.academy_releases set retired_at = now() where activated_at is not null and retired_at is null;
  update public.academy_releases set activated_at = now(), retired_at = null where revision = p_revision;
end;
$$;
revoke all on function public.academy_activate_release(text) from public, anon, authenticated;
grant execute on function public.academy_activate_release(text) to content_publisher;

-- One lesson, template or example, for a signed-in learner.
create function public.academy_asset(p_sha256 text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  b text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to read the full lesson.' using errcode = '28000';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'unknown academy content' using errcode = 'P0002';
  end if;
  select a.body into b
  from public.academy_assets a
  where a.sha256 = p_sha256
    and exists (
      select 1 from public.academy_releases r
      where r.asset_hashes @> array[p_sha256]
        and r.activated_at is not null
        and (r.retired_at is null or r.retired_at > now() - interval '30 days')
    );
  if b is null then
    raise exception 'unknown academy content' using errcode = 'P0002';
  end if;
  return b;
end;
$$;
revoke all on function public.academy_asset(text) from public, anon;
grant execute on function public.academy_asset(text) to authenticated;
