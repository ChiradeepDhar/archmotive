// Running a repository's test files. Each file gets a fresh world and process, with the services
// started first, as a CI job would; results stream back per test so a stuck test loses nothing.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { compileRepo, locate, type CompiledRepo } from "./process";
import { LabSession } from "./session";
import { LabCodeError, type LabFiles, type LabLimits, type TestFileResult, type TestRun } from "./types";

export const isTestFile = (path: string) => /\.(test|spec)\.(ts|js)$/.test(path);

export function testFiles(files: LabFiles, pattern = ""): string[] {
  const p = pattern.trim().toLowerCase();
  return Object.keys(files)
    .filter(isTestFile)
    .filter((f) => !p || f.toLowerCase().includes(p))
    .sort();
}

export function runTestFile(qjs: QuickJSWASMModule, files: LabFiles, file: string, opts: { repo?: CompiledRepo; filter?: string; seed?: number; limits?: LabLimits } = {}): TestFileResult {
  const repo = opts.repo ?? compileRepo(files);
  let session: LabSession | null = null;
  const result: TestFileResult = { file, status: "passed", tests: [], logs: [] };
  try {
    session = new LabSession(qjs, files, repo, { seed: opts.seed ?? 1, limits: opts.limits });
    session.boot();
    const id = session.proc.runTests(file, opts.filter ?? "");
    try {
      session.wait([id], `the tests in ${file}`);
    } finally {
      result.tests = session.proc.testResults.map((t) => (t.error ? { ...t, error: { ...t.error, ...where(t.error, files, file) } } : t));
    }
    const t = session.proc.tasks.get(id)!;
    if (!t.ok) {
      result.status = "error";
      result.error = { ...t.error!, ...where(t.error!, files, file) };
    }
  } catch (e) {
    result.status = "error";
    result.error = e instanceof LabCodeError ? { name: "Error", ...e.detail, message: e.message } : { name: "Error", message: e instanceof Error ? e.message : String(e) };
  } finally {
    if (session) result.logs = session.world.logs.slice(-200);
    session?.dispose();
  }
  if (result.status !== "error" && result.tests.some((t) => t.status === "failed")) result.status = "failed";
  return result;
}

export function runTests(qjs: QuickJSWASMModule, files: LabFiles, opts: { pattern?: string; filter?: string; seed?: number; limits?: LabLimits; repo?: CompiledRepo } = {}): TestRun {
  const started = Date.now();
  const repo = opts.repo ?? compileRepo(files);
  const results = testFiles(files, opts.pattern).map((f) => runTestFile(qjs, files, f, { ...opts, repo }));
  const all = results.flatMap((r) => r.tests);
  return {
    files: results,
    passed: all.filter((t) => t.status === "passed").length,
    failed: all.filter((t) => t.status === "failed").length + results.filter((r) => r.status === "error").length,
    skipped: all.filter((t) => t.status === "skipped" || t.status === "todo").length,
    wallMs: Date.now() - started,
  };
}

/** Prefers the test file's own line, so a failing expectation points at the test, not the library. */
function where(error: { stack?: string }, files: LabFiles, file: string): { at?: string; line?: number } {
  const own = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)`).exec(error.stack ?? "");
  if (own) return { at: file, line: Number(own[1]) };
  const l = locate(error as never, files);
  return { at: l.file, line: l.line };
}

/** Vitest-style terminal output. */
export function formatTestRun(run: TestRun): string {
  const out: string[] = [];
  for (const f of run.files) {
    const passed = f.tests.filter((t) => t.status === "passed").length;
    if (f.status === "error") {
      out.push(` ✗ ${f.file}`);
      out.push(`   ${f.error?.name ?? "Error"}: ${f.error?.message}`);
      if (f.error?.at) out.push(`     at ${f.error.at}${f.error.line ? `:${f.error.line}` : ""}`);
      continue;
    }
    out.push(` ${f.status === "passed" ? "✓" : "✗"} ${f.file} (${f.tests.length} test${f.tests.length === 1 ? "" : "s"}${f.status === "failed" ? `, ${f.tests.length - passed} failed` : ""})`);
    for (const t of f.tests.filter((x) => x.status === "failed")) {
      out.push(`   ✗ ${t.name}`);
      out.push(`     → ${t.error?.message}`);
      if (t.error?.at) out.push(`       at ${t.error.at}${t.error.line ? `:${t.error.line}` : ""}`);
    }
  }
  const failedFiles = run.files.filter((f) => f.status !== "passed").length;
  out.push("");
  out.push(` Test Files  ${failedFiles ? `${failedFiles} failed | ` : ""}${run.files.length - failedFiles} passed (${run.files.length})`);
  out.push(`      Tests  ${run.failed ? `${run.failed} failed | ` : ""}${run.passed} passed${run.skipped ? ` | ${run.skipped} skipped` : ""} (${run.passed + run.failed + run.skipped})`);
  out.push(`   Duration  ${run.wallMs} ms (simulated time is instant)`);
  return out.join("\n");
}
