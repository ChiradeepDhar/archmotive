// Grading a repository-lab submission. A pure function of the starting repository, the learner's
// files and the lab's checks, so it can run in the browser today and on a server later unchanged.
//
// 1. Freeze: the submission is the patch from the starting state; the graded files are rebuilt
//    from that patch, and its SHA-256 identifies it.
// 2. Incident fixed: the reproducer checks pass.
// 3. Existing behaviour kept: the regression checks and the repository's original tests pass.
// 4. Holds on unseen variants: every reproducer and variant check passes on other seeds.
// 5. Regression test proves it: a test the learner added or changed fails on the starting code
//    and passes with the fix.
// Problems in the platform (a broken check, an unexpected exception) are reported separately and
// never as a wrong answer.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { ChecksError, LabChecks, type CheckOutcome } from "./checks";
import { applyDiff, changedFiles, unifiedDiff } from "./patch";
import { compileRepo } from "./process";
import { LabSession } from "./session";
import { isTestCode, isTestFile } from "./paths";
import { runTests } from "./tests";
import { LabCodeError, type LabFiles, type TestRun } from "./types";
import { sha256 } from "./world";

export type CriterionId = "fixed" | "kept" | "variants" | "proven";

export interface Criterion {
  id: CriterionId;
  title: string;
  status: "passed" | "failed";
  summary: string;
  checks: CheckOutcome[];
}

export interface VerifyResult {
  verdict: "passed" | "failed" | "platform_error";
  criteria: Criterion[];
  patch: string;
  patchSha256: string;
  changed: { path: string; kind: string; added: number; removed: number }[];
  tests?: { original: TestRun; proofOnStart?: TestRun; proofOnFix?: TestRun };
  platformError?: string;
  update?: boolean;
  wallMs: number;
}

const TITLES: Record<CriterionId, string> = {
  fixed: "Incident fixed",
  kept: "Existing behaviour kept",
  variants: "Holds on unseen variants",
  proven: "Regression test proves it",
};

export function verifyLab(qjs: QuickJSWASMModule, input: { starting: LabFiles; files: LabFiles; checksSource: string }): VerifyResult {
  const started = Date.now();
  const patch = unifiedDiff(input.starting, input.files);
  const result: VerifyResult = { verdict: "failed", criteria: [], patch, patchSha256: sha256(patch), changed: changedFiles(input.starting, input.files), wallMs: 0 };
  let checks: LabChecks | null = null;
  try {
    const graded = applyDiff(input.starting, patch);
    const repo = compileRepo(graded);
    checks = LabChecks.open(qjs, input.checksSource);
    const meta = checks.meta();
    const lab = checks;

    const runCheck = (id: string, seed: number): CheckOutcome => {
      const check = meta.checks.find((c) => c.id === id)!;
      let session: LabSession | null = null;
      try {
        session = new LabSession(qjs, graded, repo, { seed });
        session.boot();
        return lab.run(check, seed, session);
      } catch (e) {
        if (e instanceof LabCodeError) return { id, title: check.title, kind: check.kind, seed, status: "failed", message: e.message, notes: [] };
        throw e;
      } finally {
        session?.dispose();
      }
    };
    const criterion = (id: CriterionId, outcomes: CheckOutcome[], extra?: { ok: boolean; summary: string }): Criterion => {
      const failed = outcomes.filter((o) => o.status === "failed");
      const ok = failed.length === 0 && (extra?.ok ?? true);
      const summary = extra && !extra.ok ? extra.summary : failed.length ? `${failed.length} of ${outcomes.length} check${outcomes.length === 1 ? "" : "s"} failed: ${failed[0].title}.` : (extra?.summary ?? `${outcomes.length} check${outcomes.length === 1 ? "" : "s"} passed.`);
      return { id, title: TITLES[id], status: ok ? "passed" : "failed", summary, checks: outcomes };
    };

    const byKind = (k: string) => meta.checks.filter((c) => c.kind === k);
    const fixed = byKind("reproducer").map((c) => runCheck(c.id, meta.baseSeed));

    // Application code from one version, test code (tests and their helpers) from another.
    const mix = (app: LabFiles, tests: LabFiles) => ({
      ...Object.fromEntries(Object.entries(app).filter(([p]) => !isTestCode(p))),
      ...Object.fromEntries(Object.entries(tests).filter(([p]) => isTestCode(p))),
    });

    // The repository's own tests, with their helpers, in their starting versions: editing a test or a helper does not excuse the code.
    const original = runTests(qjs, mix(graded, input.starting));
    const kept = byKind("regression").map((c) => runCheck(c.id, meta.baseSeed));

    const variants = meta.variantSeeds.flatMap((seed) => [...byKind("reproducer"), ...byKind("variant")].map((c) => runCheck(c.id, seed)));

    // Proof: the learner's new or changed tests, with their helpers, must fail on the starting
    // application code and pass on theirs. A test that fails on the starting code only because it
    // imports a file the fix adds proves nothing about the bug.
    const proofFiles = result.changed.filter((c) => c.kind !== "deleted" && isTestFile(c.path)).map((c) => c.path);
    let proof: { ok: boolean; summary: string };
    let proofOnStart: TestRun | undefined;
    let proofOnFix: TestRun | undefined;
    if (!proofFiles.length) {
      proof = { ok: false, summary: "Add or change a test (a *.test.ts file) that fails on the starting code and passes with your fix." };
    } else {
      const only = (files: LabFiles) => Object.fromEntries(Object.entries(files).filter(([p]) => !isTestFile(p) || proofFiles.includes(p)));
      proofOnStart = runTests(qjs, only(mix(input.starting, graded)));
      proofOnFix = runTests(qjs, only(graded));
      const unloadable = proofOnStart.files.filter((f) => f.status === "error" && /Cannot find module/.test(f.error?.message ?? ""));
      const failsOnStart = proofOnStart.failed - unloadable.length > 0;
      const passesOnFix = proofOnFix.failed === 0 && proofOnFix.passed > 0;
      const one = proofFiles.length === 1;
      proof = {
        ok: failsOnStart && passesOnFix,
        summary: !failsOnStart
          ? unloadable.length
            ? `${unloadable.map((f) => f.file).join(", ")} can't load on the starting code (${unloadable[0].error?.message}), so it doesn't show the bug. Test the behaviour through code that exists before your fix: the API, services or workers.`
            : `Your test${one ? "" : "s"} (${proofFiles.join(", ")}) also pass${one ? "es" : ""} on the starting code, so ${one ? "it does" : "they do"} not catch the bug.`
          : !passesOnFix
            ? `Your test${one ? "" : "s"} still fail${one ? "s" : ""} with your fix.`
            : `${proofFiles.join(", ")} fails on the starting code and passes with your fix.`,
      };
    }

    const keptExtra = original.failed ? { ok: false, summary: `${original.failed} of the repository's original tests fail with your change.` } : { ok: true, summary: `${kept.length} checks and ${original.passed} of the repository's tests passed.` };
    result.criteria = [criterion("fixed", fixed), criterion("kept", kept, keptExtra), criterion("variants", variants), criterion("proven", [], proof)];
    result.tests = { original, proofOnStart, proofOnFix };
    result.verdict = result.criteria.every((c) => c.status === "passed") ? "passed" : "failed";
  } catch (e) {
    result.verdict = "platform_error";
    result.update = e instanceof ChecksError && e.kind === "update";
    result.platformError = e instanceof Error ? e.message : String(e);
  } finally {
    checks?.dispose();
    result.wallMs = Date.now() - started;
  }
  return result;
}
