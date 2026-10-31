-- Read-only usage snapshot for the nightly usage watch (.github/workflows/usage.yml,
-- docs/operations/USAGE_ALERTS.md). Prints one JSON object of sizes and counts: no learner content,
-- email addresses or names.
begin transaction read only;

select json_build_object(
  'measured_at', now(),
  -- What Supabase counts against the plan's database size.
  'database_bytes', pg_database_size(current_database()),
  'learners', (select count(*) from auth.users),
  'largest_tables', (
    select coalesce(json_agg(t order by t.bytes desc), '[]'::json)
    from (
      select n.nspname || '.' || c.relname as name, pg_total_relation_size(c.oid) as bytes
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p', 'm')
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg_toast%'
      order by pg_total_relation_size(c.oid) desc
      limit 8
    ) t
  ),
  -- Cloud storage per account (migration 0015) against the per-account budget.
  'accounts', (
    select json_build_object(
      'measured', count(*),
      'average_bytes', coalesce(round(avg(bytes)), 0),
      'largest_bytes', coalesce(max(bytes), 0))
    from public.account_usage
  ),
  'account_budget_bytes', (select value from ops.limits where name = 'account_bytes'),
  -- Visitor analytics: every accepted event was one call to the `visits` Edge Function. The caps
  -- were constants (50,000 events, 1,000 browsers) until migration 0016 moved them to ops.limits.
  'analytics', (
    select json_build_object(
      'today_events', coalesce(sum(b.accepted) filter (where b.day = d.today), 0),
      'today_browsers', coalesce(sum(b.browsers) filter (where b.day = d.today), 0),
      'month_events', coalesce(sum(b.accepted) filter (where b.day >= date_trunc('month', d.today)::date), 0),
      'events_cap', coalesce((select value from ops.limits where name = 'analytics_events_daily'), 50000),
      'browsers_cap', coalesce((select value from ops.limits where name = 'analytics_browsers_daily'), 1000))
    from (select (now() at time zone 'UTC')::date as today) d
    left join public.analytics_budget b on true
  )
);

commit;
