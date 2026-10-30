#!/usr/bin/env bash
# Database backup, restore drill and verification record. Used by .github/workflows/backup.yml.
#
#   backup.sh dump    SOURCE_URL PASSPHRASE OUT_DIR   -> OUT_DIR/backup.tar.gpg (+ .sha256)
#   backup.sh drill   DRILL_URL  PASSPHRASE OUT_DIR   -> restores OUT_DIR/backup.tar.gpg, writes OUT_DIR/drill.json
#   backup.sh record  SOURCE_URL OUT_DIR RUN_URL      -> one row in ops.backup_verifications
#
# The dump holds the application schemas (public, ops) and the Auth tables that own learner data
# (auth.users, auth.identities). It is encrypted before it is uploaded anywhere, and the drill
# restores the encrypted archive itself, so a passing drill proves the stored backup works.
# Nothing here prints row contents or connection strings.
set -euo pipefail

PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
psql_() { "$PG_BIN/psql" -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }

# Exact row counts of every application table, plus the Auth tables, as one JSON object.
COUNTS_SQL="
select coalesce(json_object_agg(t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text::bigint), '{}')
from (
  select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname in ('public', 'ops')
  union all select 'auth.users' where to_regclass('auth.users') is not null
  union all select 'auth.identities' where to_regclass('auth.identities') is not null
) s;"
# What must survive a restore besides rows: row-level security, policies and functions.
SHAPE_SQL="
select json_build_object(
  'policies', (select count(*) from pg_policies where schemaname in ('public', 'ops')),
  'rls_tables', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity),
  'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'ops'))
);"

dump() {
  local url="$1" pass="$2" out="$3" work
  work="$(mktemp -d)"
  mkdir -p "$out"
  local before after shape version
  before="$(psql_ "$url" -c "$COUNTS_SQL")"
  shape="$(psql_ "$url" -c "$SHAPE_SQL")"
  version="$(psql_ "$url" -c "show server_version")"
  "$PG_BIN/pg_dump" "$url" --format=custom --no-owner --no-privileges --schema=public --schema=ops --file="$work/app.dump"
  "$PG_BIN/pg_dump" "$url" --format=custom --no-owner --no-privileges --table=auth.users --table=auth.identities --file="$work/auth.dump"
  after="$(psql_ "$url" -c "$COUNTS_SQL")"
  jq -n --argjson before "$before" --argjson after "$after" --argjson shape "$shape" --arg version "$version" \
    '{created_at: (now | todate), server_version: $version, counts_before: $before, counts_after: $after, shape: $shape}' > "$work/manifest.json"
  tar -C "$work" -cf "$work/backup.tar" app.dump auth.dump manifest.json
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 \
    --output "$out/backup.tar.gpg" "$work/backup.tar" <<< "$pass"
  sha256sum "$out/backup.tar.gpg" | cut -d' ' -f1 > "$out/backup.sha256"
  rm -rf "$work"
  echo "Backup: $(stat -c %s "$out/backup.tar.gpg") encrypted bytes, $(jq 'length' <<< "$after") tables."
}

drill() {
  local url="$1" pass="$2" out="$3" work status="verified" detail=""
  work="$(mktemp -d)"
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 --decrypt \
    --output "$work/backup.tar" "$out/backup.tar.gpg" <<< "$pass"
  tar -C "$work" -xf "$work/backup.tar"
  psql_ "$url" -f "$(dirname "$0")/drill-prepare.sql"
  "$PG_BIN/pg_restore" --dbname="$url" --no-owner --no-privileges --no-comments --exit-on-error "$work/auth.dump"
  "$PG_BIN/pg_restore" --dbname="$url" --no-owner --no-privileges --no-comments --exit-on-error "$work/app.dump"
  local restored shape
  restored="$(psql_ "$url" -c "$COUNTS_SQL")"
  shape="$(psql_ "$url" -c "$SHAPE_SQL")"
  # A table whose count did not change during the dump must match exactly; one that changed
  # (a learner was saving) must fall between its counts before and after.
  local problems
  problems="$(jq -r --argjson restored "$restored" --argjson shape "$shape" '
    [ (.counts_before | to_entries[]) as $e
      | (.counts_after[$e.key] // $e.value) as $a
      | ($restored[$e.key]) as $r
      | if $r == null then "\($e.key): missing after restore"
        elif $e.value == $a and $r != $a then "\($e.key): \($r) rows restored, \($a) expected"
        elif $r < ([$e.value, $a] | min) or $r > ([$e.value, $a] | max) then "\($e.key): \($r) rows restored, outside \($e.value)..\($a)"
        else empty end ]
    + [ .shape | to_entries[] | select($shape[.key] != .value) | "\(.key): \($shape[.key]) after restore, \(.value) in production" ]
    | join("; ")' "$work/manifest.json")"
  if [ -n "$problems" ]; then status="failed"; detail="$problems"; fi
  jq -n --arg status "$status" --arg detail "$detail" --argjson tables "$restored" '{status: $status, detail: $detail, tables: $tables}' > "$out/drill.json"
  rm -rf "$work"
  echo "Restore drill: $status${detail:+ ($detail)}"
  [ "$status" = "verified" ]
}

record() {
  local url="$1" out="$2" run_url="${3:-}"
  if [ "$(psql_ "$url" -c "select to_regclass('ops.backup_verifications') is not null")" != "t" ]; then
    echo "::warning::ops.backup_verifications does not exist yet (apply migration 0012), so this drill was not recorded."
    return 0
  fi
  psql_ "$url" \
    -v sha="$(cat "$out/backup.sha256")" -v bytes="$(stat -c %s "$out/backup.tar.gpg")" \
    -v tables="$(jq -c .tables "$out/drill.json")" -v status="$(jq -r .status "$out/drill.json")" \
    -v detail="$(jq -r .detail "$out/drill.json" | cut -c1-2000)" -v run_url="$run_url" <<'SQL'
insert into ops.backup_verifications (dump_sha256, dump_bytes, tables, status, detail, run_url)
values (:'sha', :'bytes'::bigint, :'tables'::jsonb, :'status', nullif(:'detail', ''), nullif(:'run_url', ''));
SQL
  echo "Recorded the drill result in ops.backup_verifications."
}

cmd="${1:-}"; shift || true
case "$cmd" in
  dump) dump "$@" ;;
  drill) drill "$@" ;;
  record) record "$@" ;;
  *) echo "usage: backup.sh dump|drill|record ..." >&2; exit 2 ;;
esac
