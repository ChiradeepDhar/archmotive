-- AfterMerge content registry: exercises are served as data, not shipped in the app bundle.
--
-- Read side: anyone may list published exercises and read free exercise content. Premium content
-- needs an entitlement (has_premium(), completed in 0003). Answer keys (exercise_solutions) are never
-- readable by browsers: only server-side functions using the service role read them.
--
-- Write side: content is published from the aftermerge-content repository's CI through the
-- least-privilege content_publisher role. It can add content and update catalog rows. It cannot
-- rewrite or delete a published version, and it has no access to learner data.

-- Concept taxonomy (shared across tracks).
create table public.concepts (
  id       text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  title    text not null check (length(title) between 1 and 80),
  summary  text not null check (length(summary) <= 300),
  position int  not null default 0
);

create table public.tracks (
  id         text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  title      text not null check (length(title) between 1 and 120),
  company    text check (length(company) <= 80),
  summary    text not null check (length(summary) <= 1000),
  position   int  not null default 0,
  published  boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Shared code modules (track kits), content-addressed and immutable.
create table public.content_modules (
  hash       text primary key check (hash ~ '^[0-9a-f]{64}$'),
  kind       text not null check (kind in ('kit')),
  name       text not null check (name ~ '^[a-z0-9-]{1,40}$'),
  source     text not null check (octet_length(source) <= 1048576),
  created_at timestamptz not null default now()
);

-- array_to_string is not marked immutable, which generated columns require; for text[] it is.
create function public.exercise_search_text(title text, summary text, concepts text[], tags text[])
returns text language sql immutable parallel safe set search_path = '' as $$
  select title || ' ' || summary || ' ' || pg_catalog.array_to_string(concepts, ' ') || ' ' || pg_catalog.array_to_string(tags, ' ')
$$;

-- The catalog: one row per exercise, pointing at its current published version.
create table public.exercises (
  id               text primary key check (id ~ '^[a-z0-9][a-z0-9:/-]{0,79}$'),
  track_id         text not null references public.tracks(id),
  kind             text not null check (kind in ('chapter', 'drill')),
  number           int  check (number between 1 and 999),
  title            text not null check (length(title) between 1 and 120),
  summary          text not null check (length(summary) <= 1000),
  focus            text check (length(focus) <= 200),
  difficulty       smallint check (difficulty between 1 and 3),
  concepts         text[] not null default '{}' check (cardinality(concepts) <= 12),
  tags             text[] not null default '{}' check (cardinality(tags) <= 20),
  minutes          smallint not null check (minutes between 1 and 240),
  prerequisite     int  check (prerequisite between 1 and 999),
  premium          boolean not null default false,
  position         int  not null default 0,
  current_revision int,
  current_hash     text check (current_hash ~ '^[0-9a-f]{64}$'),
  scenario_id      text check (scenario_id ~ '^[a-z0-9][a-z0-9.-]{0,119}$'),
  scenario_version int,
  published        boolean not null default false,
  updated_at       timestamptz not null default now(),
  search           tsvector generated always as
                   (to_tsvector('english'::regconfig, public.exercise_search_text(title, summary, concepts, tags))) stored
);
create index exercises_search on public.exercises using gin (search);
create index exercises_track_position on public.exercises (track_id, position, id);
create index exercises_concepts on public.exercises using gin (concepts);

-- Every published revision is kept, so a saved run can always be re-graded against the exact
-- scenario it ran against. Revisions are append-only.
create table public.exercise_versions (
  exercise_id      text not null references public.exercises(id),
  revision         int  not null check (revision >= 1),
  hash             text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  scenario_version int  not null check (scenario_version >= 1),
  judge_api        int  not null check (judge_api >= 1),
  kit_hash         text not null references public.content_modules(hash),
  body             jsonb not null check (octet_length(body::text) <= 524288),
  scenario_source  text not null check (octet_length(scenario_source) <= 262144),
  created_at       timestamptz not null default now(),
  primary key (exercise_id, revision)
);

-- Answer keys for editorials and the AI coach. Server-side only.
create table public.exercise_solutions (
  exercise_id text not null,
  revision    int  not null,
  files       jsonb not null check (octet_length(files::text) <= 524288),
  primary key (exercise_id, revision),
  foreign key (exercise_id, revision) references public.exercise_versions(exercise_id, revision)
);

-- Whether the caller holds an active premium entitlement. Always false until 0003 adds entitlements.
create or replace function public.has_premium() returns boolean
language sql stable security definer set search_path = '' as $$ select false $$;

alter table public.concepts           enable row level security;
alter table public.tracks             enable row level security;
alter table public.content_modules    enable row level security;
alter table public.exercises          enable row level security;
alter table public.exercise_versions  enable row level security;
alter table public.exercise_solutions enable row level security;

-- Browsers: read-only, published content only. Nothing at all on solutions.
revoke all on public.concepts, public.tracks, public.content_modules, public.exercises,
              public.exercise_versions, public.exercise_solutions from anon, authenticated;
grant select on public.concepts, public.tracks, public.content_modules, public.exercises,
                public.exercise_versions to anon, authenticated;

create policy "Concepts are public" on public.concepts for select to anon, authenticated using (true);
create policy "Published tracks are public" on public.tracks for select to anon, authenticated using (published);
create policy "Kits are public" on public.content_modules for select to anon, authenticated using (true);
create policy "Published exercises are listed" on public.exercises for select to anon, authenticated using (published);
create policy "Free content is public; premium content needs an entitlement" on public.exercise_versions
  for select to anon, authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_id and e.published and (not e.premium or (select public.has_premium()))
  ));

revoke all on function public.has_premium() from public;
grant execute on function public.has_premium() to anon, authenticated;
revoke all on function public.exercise_search_text(text, text, text[], text[]) from public, anon, authenticated;

-- The publisher. Created without a password: the owner sets one in the SQL editor
-- (alter role content_publisher with password '...') and stores it only as a CI secret.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'content_publisher') then
    create role content_publisher login noinherit;
  end if;
end $$;

grant usage on schema public to content_publisher;
grant select, insert, update on public.concepts, public.tracks, public.exercises to content_publisher;
grant select, insert on public.content_modules, public.exercise_versions, public.exercise_solutions to content_publisher;
grant execute on function public.exercise_search_text(text, text, text[], text[]) to content_publisher;

create policy "Publisher manages concepts" on public.concepts for all to content_publisher using (true) with check (true);
create policy "Publisher manages tracks" on public.tracks for all to content_publisher using (true) with check (true);
create policy "Publisher manages exercises" on public.exercises for all to content_publisher using (true) with check (true);
create policy "Publisher reads modules" on public.content_modules for select to content_publisher using (true);
create policy "Publisher adds modules" on public.content_modules for insert to content_publisher with check (true);
create policy "Publisher reads versions" on public.exercise_versions for select to content_publisher using (true);
create policy "Publisher adds versions" on public.exercise_versions for insert to content_publisher with check (true);
create policy "Publisher reads solutions" on public.exercise_solutions for select to content_publisher using (true);
create policy "Publisher adds solutions" on public.exercise_solutions for insert to content_publisher with check (true);
