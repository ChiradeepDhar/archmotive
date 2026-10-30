// Writes dist/release.json after a build: which commit is deployed and which database migration it
// expects, so a deployment can be checked against production (the post-deploy smoke check reads it).
// Contains no secrets: only the commit, the build time and file names.
import { readdirSync, writeFileSync } from "node:fs";

const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort();
const manifest = {
  commit: process.env.GITHUB_SHA ?? "local",
  builtAt: new Date().toISOString(),
  migration: migrations.at(-1)?.replace(/\.sql$/, "") ?? null,
};
writeFileSync(new URL("../dist/release.json", import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`release.json: ${manifest.commit.slice(0, 12)}, expects migration ${manifest.migration}`);
