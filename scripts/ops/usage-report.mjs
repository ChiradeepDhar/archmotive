// Turns the nightly usage snapshot (scripts/ops/usage.sql) into a report and one alert level for
// the usage watch (.github/workflows/usage.yml, docs/operations/USAGE_ALERTS.md).
//
//   node scripts/ops/usage-report.mjs <snapshot.json> <issue-body.md>
//
// Environment: ARTIFACT_BYTES (GitHub artifact storage in use), OWNER (GitHub login to notify),
// GITHUB_STEP_SUMMARY and GITHUB_OUTPUT (set by Actions), and after a plan upgrade
// USAGE_DB_LIMIT_MB, USAGE_FUNCTION_CALLS_MONTH and USAGE_GITHUB_STORAGE_MB.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Free-plan limits as of October 2026 (Supabase Free, GitHub Free). Decimal MB, so alerts come a little early. */
export const FREE_PLAN = {
  databaseBytes: 500e6,
  functionCallsPerMonth: 500_000,
  githubStorageBytes: 500e6,
};
export const NOTICE = 0.6;
export const URGENT = 0.8;
const RANK = { ok: 0, notice: 1, urgent: 2 };

const mb = (bytes) => `${(bytes / 1e6).toFixed(bytes < 10e6 ? 2 : 1)} MB`;
// Account sizes in the units Settings shows learners (1 MB = 1,048,576 bytes), so 8 MB reads as 8.
const accountMb = (bytes) => `${(bytes / 1048576).toFixed(bytes < 1048576 ? 2 : 1)} MB`;
const count = (n) => Math.round(n).toLocaleString("en-US");
const levelOf = (share) => (share >= URGENT ? "urgent" : share >= NOTICE ? "notice" : "ok");

/** Limits from the environment (after an upgrade), else the free plan. */
export function limitsFrom(env) {
  const number = (v) => (v && Number(v) > 0 ? Number(v) : null);
  return {
    databaseBytes: (number(env.USAGE_DB_LIMIT_MB) ?? FREE_PLAN.databaseBytes / 1e6) * 1e6,
    functionCallsPerMonth: number(env.USAGE_FUNCTION_CALLS_MONTH) ?? FREE_PLAN.functionCallsPerMonth,
    githubStorageBytes: (number(env.USAGE_GITHUB_STORAGE_MB) ?? FREE_PLAN.githubStorageBytes / 1e6) * 1e6,
  };
}

/**
 * Compares a snapshot with the limits. Each check has a share of its limit and a level; the
 * overall level is the worst of them. artifactBytes is null when GitHub storage was not measured.
 */
export function assess(snapshot, { limits = FREE_PLAN, artifactBytes = null } = {}) {
  const at = new Date(snapshot.measured_at);
  const monthStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
  const daysInMonth = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsedDays = Math.max(1, (at.getTime() - monthStart) / 86_400_000);
  const projected = (snapshot.analytics.month_events / elapsedDays) * daysInMonth;

  const checks = [
    {
      id: "database",
      label: "Database size",
      used: mb(snapshot.database_bytes),
      limit: mb(limits.databaseBytes),
      share: snapshot.database_bytes / limits.databaseBytes,
      action: "Run the Stage 4 retention job if it is not scheduled, look at the largest tables below, and plan the move to Supabase Pro before 80%.",
    },
    {
      id: "function-calls",
      label: "Edge Function calls this month (visitor analytics, projected; a lower bound)",
      used: count(projected),
      limit: count(limits.functionCallsPerMonth),
      share: projected / limits.functionCallsPerMonth,
      action: "Lower `analytics_events_daily` in `ops.limits` (migration 0016), or plan the move to Supabase Pro. Check the exact count on Supabase's Usage page.",
    },
  ];
  if (snapshot.account_budget_bytes) {
    checks.push({
      id: "largest-account",
      label: "Largest account's cloud storage",
      used: accountMb(snapshot.accounts.largest_bytes),
      limit: accountMb(snapshot.account_budget_bytes),
      share: snapshot.accounts.largest_bytes / snapshot.account_budget_bytes,
      action: "A learner is close to their cloud limit; new saves will stay on their device. Raise `account_bytes` in `ops.limits` if the database has room.",
    });
  }
  if (artifactBytes !== null) {
    checks.push({
      id: "github-storage",
      label: "GitHub artifact storage (snapshot)",
      used: mb(artifactBytes),
      limit: mb(limits.githubStorageBytes),
      share: artifactBytes / limits.githubStorageBytes,
      action: "Shorten artifact retention (`retention-days` in `backup.yml` and `security.yml`), or delete old artifacts.",
    });
  }
  for (const c of checks) c.level = levelOf(c.share);
  const worst = checks.reduce((w, c) => (RANK[c.level] > RANK[w.level] || (RANK[c.level] === RANK[w.level] && c.share > w.share) ? c : w));
  const level = worst.level;
  const title = level === "ok" ? "Usage is within the free plan" : `Usage alert: ${worst.label.split(" (")[0].toLowerCase()} at ${Math.round(worst.share * 100)}% of the limit`;
  return { level, title, checks, projected };
}

/** Markdown for the run summary and the alert issue. */
export function render(snapshot, result, { owner = null } = {}) {
  const day = new Date(snapshot.measured_at).toISOString().slice(0, 10);
  const word = { ok: "OK", notice: "Notice (60%+)", urgent: "**Urgent (80%+)**" };
  const a = snapshot.analytics;
  const lines = [
    `<!-- usage-watch level=${result.level} -->`,
    ...(owner && result.level !== "ok" ? [`@${owner}`, ""] : []),
    `## Usage watch, ${day} (UTC)`,
    "",
    "| Check | Used | Limit | Share | Status |",
    "|---|---|---|---|---|",
    ...result.checks.map((c) => `| ${c.label} | ${c.used} | ${c.limit} | ${Math.round(c.share * 100)}% | ${word[c.level]} |`),
    "",
    `Learners: ${count(snapshot.learners)}. Accounts with cloud data: ${count(snapshot.accounts.measured)}, average ${accountMb(snapshot.accounts.average_bytes)}.`,
    `Visitor analytics today: ${count(a.today_events)} of ${count(a.events_cap)} events and ${count(a.today_browsers)} of ${count(a.browsers_cap)} browsers${a.today_events >= a.events_cap || a.today_browsers >= a.browsers_cap ? " (cap reached: collection paused until midnight UTC, by design)" : ""}.`,
    "",
    "Largest tables: " + snapshot.largest_tables.map((t) => `\`${t.name}\` ${mb(t.bytes)}`).join(", ") + ".",
  ];
  const alerts = result.checks.filter((c) => c.level !== "ok");
  if (alerts.length) {
    lines.push("", "### What to do", "", ...alerts.map((c) => `- **${c.label}:** ${c.action}`));
  }
  lines.push(
    "",
    "Not measured here: data sent out (egress) and the exact Edge Function count, on Supabase's organization **Usage** page; GitHub Actions minutes, at https://github.com/settings/billing/usage. See `docs/operations/USAGE_ALERTS.md`.",
  );
  return `${lines.join("\n")}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [snapshotPath, issuePath] = process.argv.slice(2);
  const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const artifactBytes = process.env.ARTIFACT_BYTES ? Number(process.env.ARTIFACT_BYTES) : null;
  const result = assess(snapshot, { limits: limitsFrom(process.env), artifactBytes });
  const body = render(snapshot, result, { owner: process.env.OWNER || null });
  if (issuePath) writeFileSync(issuePath, body);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `level=${result.level}\ntitle=${result.title}\n`);
  console.log(`${result.level}: ${result.title}`);
}
