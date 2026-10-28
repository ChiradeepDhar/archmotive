// The lab terminal. It looks like a shell but runs nothing on any machine: each command is parsed
// against an allow-list and served from the repository's files and the lab runtime. Commands that
// can't work here (servers, packages, commits, other languages) answer with what to use instead.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { changedFiles, unifiedDiff } from "./patch";
import { KEEP, checkNewPath, filesIn, isTestFile } from "./paths";
import { compileRepo, locate } from "./process";
import { LabSession, readManifest } from "./session";
import { formatTestRun, runTests } from "./tests";
import { LabCodeError, type LabFiles } from "./types";

export interface ShellResult {
  output: string;
  exitCode: number;
  /** Files the command changed (null deletes), e.g. `git checkout -- file` or `rm file`. */
  writes?: Record<string, string | null>;
  clear?: boolean;
  /** The command ran the test suite: structured results for the Tests panel. */
  tests?: ReturnType<typeof runTests>;
  /** What the test results mean, for the Tests panel too. */
  notes?: string[];
  /** The panel that does what the command asked for. */
  panel?: "requests" | "tests" | "changes";
}

type Ctx = { files: LabFiles; starting: LabFiles };

const MAX_LINES = 2000;
const MAX_CHARS = 200_000;

const HELP = `This terminal is simulated: commands run against the repository in your browser, never on a server.

  npm test [pattern]        run the test files (optionally only those whose path contains pattern)
  npm run <script>          run a package.json script (test scripts and node scripts)
  node <file> [args]        run a script with the services started (e.g. scripts/demo.ts)
  ls [dir]   tree [dir]     list files
  cat | head | tail <file>  print a file (head and tail take -n N)
  wc [-l] <file>            count lines, words and characters
  grep [-i] [-l] <pattern> [dir]   search the repository (regular expression)
  find [dir] [-name glob]   list files by name
  touch <file>              create an empty file (folders come with it)
  rm [-r] <path>   mv <from> <to>   cp <from> <to>
  git status | diff [path] | checkout -- <path>   your changes, and discarding them
  history   clear   help

The services are already running: send them requests from the Requests panel.
Submit fix freezes your changes as a patch and grades it; there are no commits to make.`;

const SERVICES = "The services are already running in the lab runtime. Send them requests from the Requests panel (its samples come from samples/*.http); it shows the response, the logs and the database rows each request changed.";
const NO_PACKAGES = "Packages can't be installed: the lab runtime has Node's built-ins (node:assert, node:events, node:crypto, node:util) and the @lab/* platform, and nothing else.";
const NO_TSC = "Type checking runs in the editor as you type: a red underline is a TypeScript error, and hovering it shows the message. The lab runtime strips types when it runs code, as tsx does, so a type error alone doesn't fail a run.";
const NO_LINT = "There's no linter or formatter here. Syntax and type problems show as underlines in the editor; npm test runs the suite.";
const NO_COMMITS = "There are no commits here: your changes are tracked as you type (git status, git diff). When your fix is ready, Submit fix freezes the changes as a patch and grades it.";
const NO_REMOTE = "There's no remote repository here. When your fix is ready, Submit fix grades it.";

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

const norm = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
const operands = (args: string[]) => args.filter((a) => a !== "--" && !a.startsWith("-")).map(norm);
const isDir = (files: LabFiles, p: string) => p === "" || p === "." || filesIn(files, p).length > 0;

export function runCommand(qjs: QuickJSWASMModule, line: string, ctx: Ctx): ShellResult {
  const argv = words(line.trim());
  const [cmd, ...args] = argv;
  const done = (output: string, exitCode = 0, extra: Partial<ShellResult> = {}): ShellResult => ({ output: cap(output), exitCode, ...extra });
  if (!cmd) return done("");
  const bare = line.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, "");
  if (/&&|\|\||;/.test(bare)) return done("Run one command at a time: this terminal doesn't chain commands with &&, || or ;.", 2);
  if (/[|>]|(^|\s)</.test(bare)) return done("Pipes and redirects aren't available here. Most commands take a path or a pattern instead, e.g. grep -n webhook src (quote a pattern that contains | or >).", 2);
  try {
    switch (cmd) {
      case "help":
      case "man":
        return done(HELP);
      case "clear":
      case "cls":
        return done("", 0, { clear: true });
      case "pwd":
        return done("/workspace");
      case "cd":
        return args[0] && !isDir(ctx.files, norm(args[0])) && norm(args[0]) !== ".." && norm(args[0]) !== "~"
          ? done(`cd: ${args[0]}: No such directory`, 1)
          : done("This terminal stays at the repository root (/workspace). Pass paths to commands instead, e.g. ls src/services or npm test bookings.");
      case "echo":
        return done(args.join(" "));
      case "whoami":
        return done("learner");
      case "history":
        return done("");
      case "ls":
      case "dir":
        return done(ls(ctx.files, operands(args)[0] ?? ""));
      case "tree":
        return tree(ctx.files, operands(args)[0] ?? "");
      case "cat":
      case "head":
      case "tail":
        return print(ctx.files, cmd, args);
      case "wc":
        return wc(ctx.files, args);
      case "grep":
      case "rg":
        return grep(ctx.files, args);
      case "find":
        return find(ctx.files, args);
      case "touch":
        return touch(ctx, operands(args));
      case "mkdir":
        return operands(args).length
          ? done(`Folders appear when a file is created in them, so there's nothing to create yet. Create the file directly, e.g. touch ${operands(args)[0]}/my-fix.test.ts, or use + New file in the Files tab.`)
          : done("mkdir: name the folder", 1);
      case "rm":
      case "rmdir":
      case "del":
        return rm(ctx, cmd === "rmdir" ? ["-r", ...args] : args);
      case "mv":
      case "cp":
        return move(ctx, operands(args), cmd === "cp");
      case "git":
        return git(ctx, args);
      case "npm":
      case "npx":
      case "pnpm":
      case "yarn":
        return npm(qjs, ctx, cmd, args);
      case "vitest":
      case "jest":
        return test(qjs, ctx, operands(args.filter((a) => a !== "run"))[0] ?? "");
      case "node":
      case "tsx":
      case "ts-node":
        if (args[0] === "-v" || args[0] === "--version") return done("v20.0.0 (simulated: the lab runtime is QuickJS with Node-style modules)");
        if (!args.length) return done(`${cmd}: there's no interactive prompt here. Run a script, e.g. node scripts/demo.ts.`, 1);
        return node(qjs, ctx.files, args);
      case "tsc":
        return done(NO_TSC);
      case "eslint":
      case "prettier":
        return done(NO_LINT);
      case "curl":
      case "wget":
      case "http":
        return done(`There's no network here. ${SERVICES}`, 1, { panel: "requests" });
      case "psql":
      case "sqlite3":
      case "mysql":
      case "redis-cli":
      case "mongosh":
        return done("The database lives inside the lab runtime. The Requests panel shows the rows each request changed, and tests can read the database through @lab/testing.", 1, { panel: "requests" });
      case "docker":
      case "docker-compose":
      case "kubectl":
        return done(`There are no containers here: the services run inside the lab runtime in your browser. ${SERVICES}`, 1, { panel: "requests" });
      case "python":
      case "python3":
      case "pip":
      case "pip3":
      case "go":
      case "java":
      case "ruby":
      case "cargo":
      case "deno":
      case "bun":
        return done(`${cmd}: not available. This repository is TypeScript, and the lab runtime runs it Node-style: node <file> or npm test.`, 127);
      case "vim":
      case "vi":
      case "nano":
      case "emacs":
      case "code":
        return done(`${cmd}: open the file from the Files tab instead. The editor saves as you type.`, 1);
      case "sudo":
      case "su":
      case "chmod":
      case "chown":
        return done(`${cmd}: not needed here. There are no users or permissions in the simulated terminal.`, 1);
      case "exit":
      case "logout":
        return done("This terminal can't be closed. Switch tabs to leave it.");
      default:
        return done(`${cmd}: command not found. This terminal is simulated and knows a fixed set of commands; type help to see them.`, 127);
    }
  } catch (e) {
    return done(e instanceof LabCodeError ? e.message : `Error: ${e instanceof Error ? e.message : String(e)}`, 1);
  }
}

function ls(files: LabFiles, dir: string): string {
  const base = dir === "." ? "" : dir;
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

function tree(files: LabFiles, dir: string): ShellResult {
  const base = dir === "." ? "" : dir;
  const paths = Object.keys(files)
    .filter((p) => !base || p.startsWith(`${base}/`))
    .map((p) => (base ? p.slice(base.length + 1) : p))
    .sort();
  if (!paths.length) return { output: `tree: ${dir}: No such directory`, exitCode: 1 };
  const out = [base || "."];
  const walk = (prefix: string, items: string[]) => {
    const names = [...new Set(items.map((p) => p.split("/")[0]))].sort((a, b) => Number(items.includes(a)) - Number(items.includes(b)) || a.localeCompare(b));
    names.forEach((name, i) => {
      const last = i === names.length - 1;
      const inner = items.filter((p) => p.startsWith(`${name}/`)).map((p) => p.slice(name.length + 1));
      out.push(`${prefix}${last ? "└── " : "├── "}${name}${inner.length ? "/" : ""}`);
      if (inner.length) walk(`${prefix}${last ? "    " : "│   "}`, inner);
    });
  };
  walk("", paths);
  const dirs = new Set(paths.flatMap((p) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))));
  out.push("", `${dirs.size} director${dirs.size === 1 ? "y" : "ies"}, ${paths.length} file${paths.length === 1 ? "" : "s"}`);
  return { output: cap(out.join("\n")), exitCode: 0 };
}

function print(files: LabFiles, cmd: string, args: string[]): ShellResult {
  let n = 10;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-n" && /^\d+$/.test(args[i + 1] ?? "")) n = Number(args[++i]);
    else if (/^-n?\d+$/.test(a)) n = Number(a.replace(/^-n?/, ""));
    else if (!a.startsWith("-")) rest.push(norm(a));
  }
  if (!rest.length) return { output: `${cmd}: give a file name`, exitCode: 1 };
  if (!Number.isFinite(n) || n < 0) return { output: `${cmd}: invalid number of lines`, exitCode: 1 };
  const out: string[] = [];
  let code = 0;
  for (const p of rest) {
    if (!(p in files)) {
      out.push(isDir(files, p) ? `${cmd}: ${p}: Is a directory` : `${cmd}: ${p}: No such file`);
      code = 1;
      continue;
    }
    if (rest.length > 1) out.push(`==> ${p} <==`);
    const lines = files[p].split("\n");
    out.push(cmd === "cat" ? files[p] : (cmd === "head" ? lines.slice(0, n) : lines.slice(Math.max(0, lines.length - n))).join("\n"));
  }
  return { output: cap(out.join("\n")), exitCode: code };
}

function wc(files: LabFiles, args: string[]): ShellResult {
  const onlyLines = args.includes("-l");
  const paths = operands(args);
  if (!paths.length) return { output: "wc: give a file name", exitCode: 1 };
  const out: string[] = [];
  let code = 0;
  for (const p of paths) {
    if (!(p in files)) {
      out.push(`wc: ${p}: No such file`);
      code = 1;
      continue;
    }
    const t = files[p];
    const lines = (t.match(/\n/g) ?? []).length;
    out.push(onlyLines ? `${String(lines).padStart(7)} ${p}` : `${String(lines).padStart(7)} ${String(t.split(/\s+/).filter(Boolean).length).padStart(7)} ${String(t.length).padStart(7)} ${p}`);
  }
  return { output: out.join("\n"), exitCode: code };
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
  const scopes = paths.map(norm).map((s) => (s === "." ? "" : s));
  const hits: string[] = [];
  const names = new Set<string>();
  for (const [path, text] of Object.entries(files).sort()) {
    if (scopes.length && !scopes.some((s) => !s || path === s || path.startsWith(`${s}/`))) continue;
    text.split("\n").forEach((l, i) => {
      if (!re.test(l)) return;
      names.add(path);
      hits.push(`${path}:${i + 1}:${l}`);
    });
  }
  const out = flags.includes("l") ? [...names].join("\n") : hits.join("\n");
  return { output: cap(out), exitCode: hits.length ? 0 : 1 };
}

function find(files: LabFiles, args: string[]): ShellResult {
  let glob = "";
  const dirs: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "-name" || args[i] === "-iname") && args[i + 1]) glob = args[++i];
    else if (args[i] === "-type") i++;
    else if (!args[i].startsWith("-")) dirs.push(norm(args[i]));
  }
  const dir = dirs[0] && dirs[0] !== "." ? dirs[0] : "";
  if (dir && !isDir(files, dir) && !(dir in files)) return { output: `find: ${dir}: No such file or directory`, exitCode: 1 };
  const re = glob ? new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i") : null;
  const found = Object.keys(files)
    .filter((p) => !dir || p === dir || p.startsWith(`${dir}/`))
    .filter((p) => !re || re.test(p.slice(p.lastIndexOf("/") + 1)))
    .sort()
    .map((p) => (dirs[0] === "." || !dirs[0] ? `./${p}` : p));
  return { output: cap(found.join("\n")), exitCode: 0 };
}

function touch(ctx: Ctx, paths: string[]): ShellResult {
  if (!paths.length) return { output: "touch: name the file, e.g. touch tests/regressions/my-fix.test.ts", exitCode: 1 };
  const next = { ...ctx.files };
  const writes: Record<string, string> = {};
  const out: string[] = [];
  let code = 0;
  for (const p of paths) {
    if (p in next) continue;
    const check = checkNewPath(p, next);
    if (check.error) {
      out.push(`touch: ${p}: ${check.error}`);
      code = 1;
      continue;
    }
    next[check.path] = writes[check.path] = "";
    out.push(`created ${check.path}${check.note ? `\n  ${check.note}` : ""}`);
  }
  return { output: out.join("\n"), exitCode: code, writes: Object.keys(writes).length ? writes : undefined };
}

function rm(ctx: Ctx, args: string[]): ShellResult {
  const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a));
  const targets = operands(args);
  if (!targets.length) return { output: "rm: name what to remove, e.g. rm tests/regressions/old.test.ts", exitCode: 1 };
  const writes: Record<string, null> = {};
  const out: string[] = [];
  let code = 0;
  const refuse = (msg: string) => (out.push(msg), (code = 1));
  for (const t of targets) {
    if (t === "" || t === "." || t === "*" || t === "/") {
      refuse("rm: refusing to remove the whole repository. Remove files or folders by name.");
      continue;
    }
    const paths = t in ctx.files ? [t] : filesIn(ctx.files, t);
    if (!paths.length) {
      refuse(`rm: ${t}: No such file or directory`);
      continue;
    }
    if (!(t in ctx.files) && !recursive) {
      refuse(`rm: ${t}: is a directory (use rm -r ${t})`);
      continue;
    }
    for (const p of paths) {
      if (KEEP.has(p)) refuse(`rm: ${p}: kept, because the services can't start without it`);
      else writes[p] = null;
    }
    const removed = paths.filter((p) => !KEEP.has(p));
    if (removed.length) out.push(t in ctx.files ? `removed ${t}` : `removed ${t}/ (${removed.length} file${removed.length === 1 ? "" : "s"})`);
  }
  if (Object.keys(writes).some((p) => p in ctx.starting)) out.push("Starting files can be brought back with git checkout -- <path>.");
  return { output: out.join("\n"), exitCode: code, writes: Object.keys(writes).length ? writes : undefined };
}

function move(ctx: Ctx, args: string[], copy: boolean): ShellResult {
  const name = copy ? "cp" : "mv";
  if (args.length !== 2) return { output: `${name}: give a source and a destination, e.g. ${name} src/a.ts src/b.ts`, exitCode: 1 };
  const [from, toArg] = args;
  const sources = from in ctx.files ? [from] : filesIn(ctx.files, from);
  if (!sources.length) return { output: `${name}: ${from}: No such file or directory`, exitCode: 1 };
  if (!copy && sources.some((p) => KEEP.has(p))) return { output: `mv: ${from}: kept in place, because the services can't start without it`, exitCode: 1 };
  // Into an existing folder keeps the name, as in a shell.
  const to = isDir(ctx.files, toArg) && !(from === toArg) ? `${toArg}/${from.slice(from.lastIndexOf("/") + 1)}` : toArg;
  if (to === from || to.startsWith(`${from}/`)) return { output: `${name}: can't ${copy ? "copy" : "move"} ${from} onto itself`, exitCode: 1 };
  const next: LabFiles = { ...ctx.files };
  if (!copy) for (const p of sources) delete next[p];
  const writes: Record<string, string | null> = {};
  for (const p of sources) {
    const dest = p === from ? to : `${to}/${p.slice(from.length + 1)}`;
    const check = checkNewPath(dest, next);
    if (check.error) return { output: `${name}: ${dest}: ${check.error}`, exitCode: 1 };
    next[check.path] = ctx.files[p];
    writes[check.path] = ctx.files[p];
    if (!copy) writes[p] = null;
  }
  const n = sources.length;
  return { output: `${copy ? "copied" : "moved"} ${from} → ${to}${n > 1 ? ` (${n} files)` : ""}${!copy ? "\nImports of the old path don't change; search for them (grep) and update them." : ""}`, exitCode: 0, writes };
}

function git(ctx: Ctx, args: string[]): ShellResult {
  const [sub, ...rest] = args;
  if (sub === "status") {
    const changes = changedFiles(ctx.starting, ctx.files);
    if (!changes.length) return { output: "On branch fix\nnothing to commit, working tree clean", exitCode: 0 };
    return { output: ["On branch fix", "Changes:", ...changes.map((c) => `  ${c.kind.padEnd(9)} ${c.path} (+${c.added} -${c.removed})`)].join("\n"), exitCode: 0 };
  }
  if (sub === "diff") {
    const only = operands(rest);
    const inScope = (p: string) => !only.length || only.some((o) => o === "" || o === "." || p === o || p.startsWith(`${o}/`));
    const pick = (f: LabFiles) => Object.fromEntries(Object.entries(f).filter(([p]) => inScope(p)));
    if (rest.includes("--stat")) {
      const changes = changedFiles(pick(ctx.starting), pick(ctx.files));
      return { output: changes.map((c) => ` ${c.path} | +${c.added} -${c.removed}`).join("\n") || "", exitCode: 0 };
    }
    return { output: cap(unifiedDiff(pick(ctx.starting), pick(ctx.files)) || ""), exitCode: 0 };
  }
  if (sub === "checkout" || sub === "restore") {
    const paths = operands(rest);
    if (!paths.length) return { output: `git ${sub}: name the file to restore, e.g. git checkout -- src/app.ts (or . for everything)`, exitCode: 1 };
    const changes = changedFiles(ctx.starting, ctx.files).map((c) => c.path);
    const writes: Record<string, string | null> = {};
    const out: string[] = [];
    for (const p of paths) {
      const all = p === "" || p === ".";
      const hit = changes.filter((c) => all || c === p || c.startsWith(`${p}/`));
      if (!hit.length) {
        out.push(p in ctx.files || isDir(ctx.files, p) || p in ctx.starting ? `${p}: no changes` : `error: pathspec '${p}' did not match any file`);
        continue;
      }
      for (const c of hit) {
        writes[c] = c in ctx.starting ? ctx.starting[c] : null;
        out.push(c in ctx.starting ? `Restored ${c}` : `Removed ${c} (it is not in the starting code)`);
      }
    }
    return { output: out.join("\n"), exitCode: 0, writes: Object.keys(writes).length ? writes : undefined };
  }
  if (sub === "log" || sub === "show") return { output: "commit 0000000 (HEAD -> fix)\n    The repository as the incident started", exitCode: 0 };
  if (sub === "branch") return { output: "* fix", exitCode: 0 };
  if (sub === "add") return { output: NO_COMMITS, exitCode: 0 };
  if (sub === "commit" || sub === "stash" || sub === "reset" || sub === "rebase" || sub === "merge" || sub === "cherry-pick" || sub === "switch") return { output: NO_COMMITS, exitCode: 1, panel: "changes" };
  if (sub === "push" || sub === "pull" || sub === "fetch" || sub === "clone" || sub === "remote") return { output: NO_REMOTE, exitCode: 1 };
  return { output: `git ${sub ?? ""}: not available here. Try git status, git diff or git checkout -- <file>.`, exitCode: 1 };
}

function npm(qjs: QuickJSWASMModule, ctx: Ctx, cmd: string, args: string[]): ShellResult {
  let [sub, ...rest] = args;
  if (sub === "-v" || sub === "--version") return { output: "10.0.0 (simulated)", exitCode: 0 };
  if (cmd === "npx" || (cmd === "pnpm" && sub === "dlx")) {
    if (cmd === "pnpm") [sub, ...rest] = rest;
    if (sub === "vitest" || sub === "jest") return test(qjs, ctx, operands(rest.filter((a) => a !== "run"))[0] ?? "");
    if (sub === "tsx" || sub === "ts-node") return node(qjs, ctx.files, rest);
    if (sub === "tsc") return { output: NO_TSC, exitCode: 0 };
    if (sub === "eslint" || sub === "prettier") return { output: NO_LINT, exitCode: 0 };
    return { output: `npx ${sub ?? ""}: only vitest and tsx are available here. ${NO_PACKAGES}`, exitCode: 127 };
  }
  if (!sub) return { output: cmd === "npm" ? HELP : "Dependencies are already installed in the lab runtime.", exitCode: 0 };
  if (sub === "help") return { output: HELP, exitCode: 0 };
  if (sub === "t" || sub === "test") return test(qjs, ctx, operands(rest)[0] ?? "");
  if (["install", "i", "ci", "add", "update", "upgrade", "uninstall", "remove"].includes(sub)) {
    const packages = operands(rest);
    return packages.length || sub === "add" ? { output: NO_PACKAGES, exitCode: 1 } : { output: "Dependencies are already installed in the lab runtime.", exitCode: 0 };
  }
  if (["ls", "list", "outdated", "audit"].includes(sub)) return { output: `No packages to list. ${NO_PACKAGES}`, exitCode: 0 };
  const scripts = readManifest(ctx.files).scripts;
  if (sub === "start" && !scripts.start) return { output: SERVICES, exitCode: 0, panel: "requests" };
  if (sub === "run" || sub === "run-script") [sub, ...rest] = rest;
  else if (!(sub in scripts) && sub !== "start") return { output: `${cmd} ${sub}: not available here. Try npm test or npm run <script>.`, exitCode: 1 };
  if (!sub) return { output: Object.entries(scripts).map(([k, v]) => `  ${k}\n    ${v}`).join("\n") || "No scripts in package.json.", exitCode: 0 };
  const script = scripts[sub];
  if (!script) {
    const known = Object.keys(scripts);
    const why = /^(dev|start|serve|watch)$/.test(sub) ? SERVICES : /^(build|compile)$/.test(sub) ? "There's no build step: the lab runtime compiles TypeScript as it runs." : /^(lint|format|typecheck|check|tsc)$/.test(sub) ? NO_LINT : "";
    return { output: [`npm error Missing script: "${sub}"`, known.length ? `Scripts in package.json: ${known.join(", ")}` : "", why].filter(Boolean).join("\n"), exitCode: 1, panel: /^(dev|start|serve|watch)$/.test(sub) ? "requests" : undefined };
  }
  const parts = words(script);
  if (parts[0] === "vitest" || parts[0] === "jest" || (parts[0] === "npx" && parts[1] === "vitest")) return test(qjs, ctx, operands(rest)[0] ?? "");
  if (["node", "tsx", "ts-node"].includes(parts[0])) return node(qjs, ctx.files, [...parts.slice(1), ...rest.filter((a) => a !== "--")]);
  if (parts[0] === "tsc") return { output: NO_TSC, exitCode: 0 };
  return { output: `This script runs "${parts[0]}", which isn't available in the lab terminal.`, exitCode: 1 };
}

function test(qjs: QuickJSWASMModule, ctx: Ctx, pattern: string): ShellResult {
  const run = runTests(qjs, ctx.files, { pattern });
  const changes = changedFiles(ctx.starting, ctx.files).filter((c) => c.kind !== "deleted");
  const notes: string[] = [];
  // New .ts/.js files under tests/ that npm test skips, because of their name.
  const skipped = changes.filter((c) => c.kind === "added" && c.path.startsWith("tests/") && /\.(ts|js)$/.test(c.path) && !isTestFile(c.path)).map((c) => c.path);
  if (skipped.length) notes.push(`Not run: ${skipped.join(", ")}. npm test runs only files ending in .test.ts or .test.js; other files run when a test imports them.`);
  if (!pattern && run.files.length && !run.failed && !changes.some((c) => isTestFile(c.path)))
    notes.push("All of the repository's existing tests pass: none of them covers the incident, which is how it reached production. Reproduce it, then add a test that fails now and passes with your fix, e.g. tests/regressions/my-fix.test.ts.");
  if (!run.files.length) return { output: [pattern ? `No test files match "${pattern}".` : "No test files found.", ...notes].join("\n"), exitCode: 1, notes };
  return { output: [formatTestRun(run), ...notes.map((n) => `\n Note: ${n}`)].join(""), exitCode: run.failed ? 1 : 0, tests: run, notes };
}

function node(qjs: QuickJSWASMModule, files: LabFiles, args: string[]): ShellResult {
  const file = norm(args[0] ?? "");
  if (!file) return { output: "node: give a script, e.g. node scripts/demo.ts", exitCode: 1 };
  if (!(file in files)) return { output: `node: cannot find ${args[0]}`, exitCode: 1 };
  if (Object.values(readManifest(files).services).includes(file)) return { output: `${file} is a service entry point. ${SERVICES}`, exitCode: 0, panel: "requests" };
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
