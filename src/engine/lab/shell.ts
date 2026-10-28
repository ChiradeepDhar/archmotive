// The lab terminal. It looks like a shell but runs nothing on any machine: each command is parsed
// against an allow-list and served from the repository's files and the lab runtime.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { changedFiles, unifiedDiff } from "./patch";
import { compileRepo, locate } from "./process";
import { LabSession, readManifest } from "./session";
import { formatTestRun, runTests } from "./tests";
import { LabCodeError, type LabFiles } from "./types";

export interface ShellResult {
  output: string;
  exitCode: number;
  /** Files the command changed (null deletes), e.g. `git checkout -- file`. */
  writes?: Record<string, string | null>;
  clear?: boolean;
  /** The command ran the test suite: structured results for the Tests panel. */
  tests?: ReturnType<typeof runTests>;
}

const MAX_LINES = 2000;
const MAX_CHARS = 200_000;

const HELP = `This terminal is simulated: commands run against the repository in your browser, never on a server.

  npm test [pattern]        run the test files (optionally only those whose path contains pattern)
  npm run <script>          run a package.json script (test scripts and node scripts)
  node <file> [args]        run a script with the services started (e.g. scripts/reproduce.ts)
  ls [dir]                  list files
  cat <file>                print a file
  grep [-i] <pattern> [dir] search the repository (regular expression)
  git status                files you changed
  git diff [file]           your changes as a patch
  git checkout -- <file>    discard your changes to a file
  clear                     clear the screen`;

/** Splits a command line into words, honouring quotes. */
export function words(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3]));
  return out;
}

const cap = (text: string) => {
  let lines = text.split("\n");
  let truncated = false;
  if (lines.length > MAX_LINES) (lines = lines.slice(0, MAX_LINES)), (truncated = true);
  let out = lines.join("\n");
  if (out.length > MAX_CHARS) (out = out.slice(0, MAX_CHARS)), (truncated = true);
  return truncated ? `${out}\n… output truncated` : out;
};

const norm = (p: string) => p.replace(/^\.\//, "").replace(/\/+$/, "");

export function runCommand(qjs: QuickJSWASMModule, line: string, ctx: { files: LabFiles; starting: LabFiles }): ShellResult {
  const argv = words(line.trim());
  const [cmd, ...args] = argv;
  const done = (output: string, exitCode = 0, extra: Partial<ShellResult> = {}): ShellResult => ({ output: cap(output), exitCode, ...extra });
  if (!cmd) return done("");
  try {
    switch (cmd) {
      case "help":
        return done(HELP);
      case "clear":
        return done("", 0, { clear: true });
      case "pwd":
        return done("/workspace");
      case "echo":
        return done(args.join(" "));
      case "ls":
        return done(ls(ctx.files, args.filter((a) => !a.startsWith("-"))[0] ?? ""));
      case "cat": {
        if (!args[0]) return done("cat: give a file name", 1);
        const p = norm(args[0]);
        return p in ctx.files ? done(ctx.files[p]) : done(`cat: ${args[0]}: No such file`, 1);
      }
      case "grep":
      case "rg":
        return grep(ctx.files, args);
      case "git":
        return git(ctx, args);
      case "npm":
      case "npx":
      case "pnpm":
      case "yarn":
        return npm(qjs, ctx, cmd, args);
      case "vitest":
        return test(qjs, ctx.files, args.filter((a) => a !== "run" && !a.startsWith("-"))[0] ?? "");
      case "node":
      case "tsx":
      case "ts-node":
        return node(qjs, ctx.files, args);
      default:
        return done(`${cmd}: command not found. This terminal is simulated; type help to see what it can do.`, 127);
    }
  } catch (e) {
    return done(e instanceof LabCodeError ? e.message : `Error: ${e instanceof Error ? e.message : String(e)}`, 1);
  }
}

function ls(files: LabFiles, dir: string): string {
  const base = norm(dir);
  const prefix = base ? `${base}/` : "";
  const entries = new Set<string>();
  for (const p of Object.keys(files)) {
    if (!p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    const slash = rest.indexOf("/");
    entries.add(slash < 0 ? rest : `${rest.slice(0, slash)}/`);
  }
  if (!entries.size) return base in files ? base : `ls: ${dir}: No such file or directory`;
  return [...entries].sort((a, b) => Number(!a.endsWith("/")) - Number(!b.endsWith("/")) || a.localeCompare(b)).join("\n");
}

function grep(files: LabFiles, args: string[]): ShellResult {
  const flags = args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join("");
  const rest = args.filter((a) => !/^-[a-zA-Z]+$/.test(a));
  const [pattern, ...paths] = rest;
  if (!pattern) return { output: "grep: give a pattern", exitCode: 2 };
  let re: RegExp;
  try {
    re = new RegExp(pattern, flags.includes("i") ? "i" : "");
  } catch {
    return { output: `grep: invalid pattern ${pattern}`, exitCode: 2 };
  }
  const scopes = paths.map(norm);
  const hits: string[] = [];
  const names = new Set<string>();
  for (const [path, text] of Object.entries(files).sort()) {
    if (scopes.length && !scopes.some((s) => path === s || path.startsWith(`${s}/`))) continue;
    text.split("\n").forEach((l, i) => {
      if (!re.test(l)) return;
      names.add(path);
      hits.push(`${path}:${i + 1}:${l}`);
    });
  }
  const out = flags.includes("l") ? [...names].join("\n") : hits.join("\n");
  return { output: cap(out), exitCode: hits.length ? 0 : 1 };
}

function git(ctx: { files: LabFiles; starting: LabFiles }, args: string[]): ShellResult {
  const [sub, ...rest] = args;
  if (sub === "status") {
    const changes = changedFiles(ctx.starting, ctx.files);
    if (!changes.length) return { output: "On branch fix\nnothing to commit, working tree clean", exitCode: 0 };
    return { output: ["On branch fix", "Changes:", ...changes.map((c) => `  ${c.kind.padEnd(9)} ${c.path} (+${c.added} -${c.removed})`)].join("\n"), exitCode: 0 };
  }
  if (sub === "diff") {
    const only = rest.filter((a) => !a.startsWith("-")).map(norm);
    const pick = (f: LabFiles) => (only.length ? Object.fromEntries(Object.entries(f).filter(([p]) => only.includes(p))) : f);
    return { output: cap(unifiedDiff(pick(ctx.starting), pick(ctx.files)) || ""), exitCode: 0 };
  }
  if (sub === "checkout" || sub === "restore") {
    const paths = rest.filter((a) => a !== "--" && !a.startsWith("-")).map(norm);
    if (!paths.length) return { output: `git ${sub}: name the file to restore, e.g. git checkout -- src/app.ts`, exitCode: 1 };
    const writes: Record<string, string | null> = {};
    for (const p of paths) writes[p] = p in ctx.starting ? ctx.starting[p] : null;
    return { output: paths.map((p) => (p in ctx.starting ? `Restored ${p}` : `Removed ${p} (it is not in the starting code)`)).join("\n"), exitCode: 0, writes };
  }
  if (sub === "log") return { output: "commit 0000000 (HEAD -> fix)\n    The repository as the incident started", exitCode: 0 };
  return { output: `git ${sub ?? ""}: not available here. Try git status, git diff or git checkout -- <file>.`, exitCode: 1 };
}

function npm(qjs: QuickJSWASMModule, ctx: { files: LabFiles; starting: LabFiles }, cmd: string, args: string[]): ShellResult {
  let [sub, ...rest] = args;
  if (cmd === "npx") {
    if (sub === "vitest") return test(qjs, ctx.files, rest.filter((a) => a !== "run" && !a.startsWith("-"))[0] ?? "");
    if (sub === "tsx" || sub === "ts-node") return node(qjs, ctx.files, rest);
    return { output: `npx ${sub ?? ""}: only vitest and tsx are available here.`, exitCode: 127 };
  }
  if (sub === "t" || sub === "test") return test(qjs, ctx.files, rest.filter((a) => a !== "--" && !a.startsWith("-"))[0] ?? "");
  if (sub === "install" || sub === "i" || sub === "ci") return { output: "Dependencies are already installed in the lab runtime.", exitCode: 0 };
  if (sub !== "run" && sub !== "run-script") return { output: `${cmd} ${sub ?? ""}: not available here. Try npm test or npm run <script>.`, exitCode: 1 };
  [sub, ...rest] = rest;
  const scripts = readManifest(ctx.files).scripts;
  if (!sub) return { output: Object.entries(scripts).map(([k, v]) => `  ${k}\n    ${v}`).join("\n") || "No scripts in package.json.", exitCode: 0 };
  const script = scripts[sub];
  if (!script) return { output: `npm error Missing script: "${sub}"`, exitCode: 1 };
  const parts = words(script);
  if (parts[0] === "vitest" || (parts[0] === "npx" && parts[1] === "vitest")) return test(qjs, ctx.files, rest.filter((a) => a !== "--")[0] ?? "");
  if (["node", "tsx", "ts-node"].includes(parts[0])) return node(qjs, ctx.files, [...parts.slice(1), ...rest.filter((a) => a !== "--")]);
  return { output: `This script runs "${parts[0]}", which isn't available in the lab terminal.`, exitCode: 1 };
}

function test(qjs: QuickJSWASMModule, files: LabFiles, pattern: string): ShellResult {
  const run = runTests(qjs, files, { pattern });
  if (!run.files.length) return { output: pattern ? `No test files match "${pattern}".` : "No test files found.", exitCode: 1 };
  return { output: formatTestRun(run), exitCode: run.failed ? 1 : 0, tests: run };
}

function node(qjs: QuickJSWASMModule, files: LabFiles, args: string[]): ShellResult {
  const file = norm(args[0] ?? "");
  if (!file) return { output: "node: give a script, e.g. node scripts/reproduce.ts", exitCode: 1 };
  if (!(file in files)) return { output: `node: cannot find ${args[0]}`, exitCode: 1 };
  const session = new LabSession(qjs, files, compileRepo(files), { seed: 1 });
  try {
    session.boot();
    const bootLogs = session.world.logs.length;
    const id = session.proc.run(file, null, args.slice(1));
    let failure: string | null = null;
    try {
      session.wait([id], `node ${file}`);
      const t = session.proc.tasks.get(id)!;
      if (!t.ok) {
        const at = locate(t.error, files);
        failure = `${t.error?.name ?? "Error"}: ${t.error?.message}${at.file ? `\n    at ${at.file}:${at.line}` : ""}`;
      }
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    const out = session.world.logs.slice(bootLogs).map((l) => (l.level === "info" ? l.text : `${l.level === "warn" ? "warn" : "error"}: ${l.text}`));
    if (failure) out.push(failure);
    return { output: out.join("\n"), exitCode: failure ? 1 : 0 };
  } finally {
    session.dispose();
  }
}
