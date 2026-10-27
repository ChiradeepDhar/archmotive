import type { QuickJSContext, QuickJSWASMModule } from "quickjs-emscripten-core";
import { compileProject } from "./compile";
import { HANDLER_FILES, contractViolation } from "./contract";
import { prelude } from "./prelude";
import {
  DEFAULT_LIMITS,
  type BuiltScenario,
  type ProjectFiles,
  type RunLimits,
  type RunTrace,
  type SimError,
  type Step,
  type StepRecord,
} from "./types";
import { SimWorld } from "./world";

export const RUNNER_VERSION = "qjs-sim-1.0";

type EvalOutcome = { ok: true; value: unknown } | { ok: false; error: SimError };

function evalIn(vm: QuickJSContext, code: string, filename: string): EvalOutcome {
  const result = vm.evalCode(code, filename, { type: "global" });
  if (result.error) {
    const dumped = vm.dump(result.error) as unknown;
    result.error.dispose();
    return { ok: false, error: toSimError(dumped) };
  }
  const value = vm.dump(result.value);
  result.value.dispose();
  return { ok: true, value };
}

function toSimError(dumped: unknown): SimError {
  if (dumped && typeof dumped === "object") {
    const d = dumped as Record<string, unknown>;
    return {
      name: String(d.name ?? "Error"),
      message: String(d.message ?? JSON.stringify(d)),
      code: d.code === undefined ? undefined : String(d.code),
      stack: d.stack === undefined ? undefined : String(d.stack).slice(0, 2000),
    };
  }
  return { name: "Error", message: String(dumped) };
}

const isInterrupt = (e: SimError) => /interrupted/i.test(e.message);
const isOutOfMemory = (e: SimError) => /out of memory/i.test(e.message);

function lineFrom(e: SimError, file: string): number | undefined {
  const text = `${e.message}\n${e.stack ?? ""}`;
  const m = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)`).exec(text);
  return m ? Number(m[1]) : undefined;
}

/**
 * Runs one built scenario against a project inside a fresh QuickJS runtime.
 * The host owns all simulated state; user code reaches it only through `ctx`.
 * Returns raw observations. Grading happens elsewhere.
 */
export function runScenario(
  qjs: QuickJSWASMModule,
  files: ProjectFiles,
  built: BuiltScenario,
  limits: RunLimits = DEFAULT_LIMITS,
): RunTrace {
  const started = Date.now();
  const trace: RunTrace = {
    runnerVersion: RUNNER_VERSION,
    scenarioId: built.scenarioId,
    scenarioVersion: built.scenarioVersion,
    seed: built.seed,
    status: "completed",
    diagnostics: [],
    contractErrors: [],
    steps: [],
    effects: [],
    finalState: {},
    logsTruncated: false,
    wallMs: 0,
  };
  const finish = (patch: Partial<RunTrace> = {}): RunTrace => {
    Object.assign(trace, patch);
    trace.wallMs = Date.now() - started;
    return trace;
  };

  const { modules, diagnostics } = compileProject(files);
  if (diagnostics.length) return finish({ status: "compile_error", diagnostics });

  const handlerFiles = [...new Set(built.requiredHandlers.map((h) => HANDLER_FILES[h]))];
  const missing = handlerFiles.filter((f) => !(f in files));
  if (missing.length) {
    return finish({
      status: "contract_error",
      contractErrors: missing.map((f) => {
        const names = built.requiredHandlers.filter((h) => HANDLER_FILES[h] === f).join(", ");
        return `This scenario needs ${f} (exporting ${names}), but the project has no such file.`;
      }),
    });
  }

  const world = new SimWorld(built, limits);
  const runDeadline = started + limits.totalMs;
  let stepDeadline = Number.POSITIVE_INFINITY;
  let timedOut = false;

  const rt = qjs.newRuntime();
  rt.setMemoryLimit(limits.memoryBytes);
  rt.setMaxStackSize(limits.stackBytes);
  rt.setInterruptHandler(() => {
    if (world.abort) return true;
    if (Date.now() > Math.min(stepDeadline, runDeadline)) {
      timedOut = true;
      return true;
    }
    return false;
  });
  const vm = rt.newContext();

  try {
    const hostFn = vm.newFunction("__host", (opH, argsH) =>
      vm.newString(world.dispatch(vm.getString(opH), vm.getString(argsH))),
    );
    vm.setProp(vm.global, "__host", hostFn);
    hostFn.dispose();

    const boot = evalIn(vm, prelude(built.seed), "archmotive:prelude");
    if (!boot.ok) return finish({ status: "runner_error", runnerError: `Prelude failed: ${boot.error.message}` });

    for (const mod of modules) {
      stepDeadline = Date.now() + limits.perStepMs;
      const r = evalIn(vm, mod.code, mod.path);
      if (!r.ok) {
        return finish({
          status: "compile_error",
          diagnostics: [{ file: mod.path, message: `${r.error.name}: ${r.error.message}`, line: lineFrom(r.error, mod.path) }],
        });
      }
    }

    const exportsByFile: Record<string, string[]> = {};
    for (const file of handlerFiles) {
      stepDeadline = Date.now() + limits.perStepMs;
      const r = evalIn(vm, `__preload(${JSON.stringify(file)})`, "archmotive:loader");
      if (!r.ok) {
        if (timedOut || isInterrupt(r.error))
          return finish({ status: "limit_exceeded", limit: { kind: "time", message: `Loading ${file} took longer than ${limits.perStepMs} ms. Look for a loop at the top level of the file.` } });
        if (isOutOfMemory(r.error))
          return finish({ status: "limit_exceeded", limit: { kind: "memory", message: `Loading ${file} exceeded the ${limits.memoryBytes / 1024 / 1024} MB memory limit.` } });
        return finish({ status: "runner_error", runnerError: r.error.message });
      }
      const parsed = JSON.parse(String(r.value)) as { ok: boolean; exports?: string[]; error?: SimError };
      if (!parsed.ok) return finish({ status: "load_error", loadError: { ...(parsed.error as SimError), file } });
      exportsByFile[file] = parsed.exports ?? [];
    }

    const contractErrors = built.requiredHandlers
      .filter((h) => !exportsByFile[HANDLER_FILES[h]]?.includes(h))
      .map((h) => `${HANDLER_FILES[h]} must export a function named ${h}.`);
    if (contractErrors.length) return finish({ status: "contract_error", contractErrors });

    const queue: { step: Step; attempt: number }[] = built.steps.map((step) => ({ step, attempt: 1 }));
    for (let i = 0; i < queue.length; i++) {
      if (trace.steps.length >= limits.maxSteps) {
        return finish({ status: "limit_exceeded", limit: { kind: "events", message: `The scenario exceeded ${limits.maxSteps} executed steps (including redeliveries).` } });
      }
      const { step, attempt } = queue[i];
      const rec: StepRecord = {
        seq: trace.steps.length + 1,
        stepId: step.id,
        attempt,
        kind: step.kind,
        label: step.label,
        at: world.clock,
        status: "ok",
        effects: [],
        dbChanges: [],
        cacheOps: [],
        logs: [],
        ops: { dbReads: 0, dbWrites: 0, cacheHits: 0, cacheMisses: 0 },
        faultsInjected: [],
      };
      if (step.kind === "advance") {
        world.clock += step.ms;
        rec.status = "advanced";
        trace.steps.push(rec);
        continue;
      }
      rec.handler = step.handler;
      rec.input = step.kind === "call" ? step.input : step.event;
      if (step.kind === "call") {
        rec.actor = step.actor;
        rec.probe = step.probe;
      }

      world.beginStep(rec);
      stepDeadline = Date.now() + limits.perStepMs;
      const file = HANDLER_FILES[step.handler];
      const invoked = evalIn(
        vm,
        `__invoke(${JSON.stringify(file)}, ${JSON.stringify(step.handler)}, ${JSON.stringify(JSON.stringify(rec.input))})`,
        "archmotive:invoke",
      );
      let failure: SimError | undefined = invoked.ok ? undefined : invoked.error;
      for (let guard = 0; !failure && guard < 1000 && rt.hasPendingJob(); guard++) {
        const jobs = rt.executePendingJobs(256);
        if (jobs.error) {
          failure = toSimError(vm.dump(jobs.error));
          jobs.error.dispose();
        }
      }
      world.endStep();

      if (world.abort) {
        rec.status = "limit";
        trace.steps.push(rec);
        return finish({ status: "limit_exceeded", limit: { kind: world.abort.kind, message: world.abort.message, stepId: step.id } });
      }
      if (failure && (timedOut || isInterrupt(failure))) {
        rec.status = "limit";
        trace.steps.push(rec);
        return finish({
          status: "limit_exceeded",
          limit: { kind: "time", message: `${step.handler} ran longer than ${limits.perStepMs} ms during "${step.label}". Look for an infinite loop or unbounded recursion.`, stepId: step.id },
        });
      }
      if (failure && isOutOfMemory(failure)) {
        rec.status = "limit";
        trace.steps.push(rec);
        return finish({ status: "limit_exceeded", limit: { kind: "memory", message: `${step.handler} exceeded the memory limit during "${step.label}".`, stepId: step.id } });
      }
      if (failure) return finish({ status: "runner_error", runnerError: failure.message });

      const settledRes = evalIn(vm, "__settled()", "archmotive:settle");
      if (!settledRes.ok) return finish({ status: "runner_error", runnerError: settledRes.error.message });
      const raw = String(settledRes.value);
      if (raw.length > limits.maxValueBytes) {
        rec.status = "invalid";
        rec.contractNote = `The return value is ${raw.length} bytes; responses are limited to ${limits.maxValueBytes} bytes.`;
      } else {
        const settled = JSON.parse(raw) as { status: "ok" | "threw" | "invalid"; value?: unknown; error?: SimError };
        // QuickJS reports exhaustion as a catchable error; after it the runtime is not trustworthy, so stop.
        if (settled.status === "threw" && settled.error && isOutOfMemory(settled.error)) {
          rec.status = "limit";
          trace.steps.push(rec);
          return finish({ status: "limit_exceeded", limit: { kind: "memory", message: `${step.handler} exceeded the ${limits.memoryBytes / 1024 / 1024} MB memory limit during "${step.label}".`, stepId: step.id } });
        }
        rec.status = settled.status;
        rec.value = settled.value;
        rec.error = settled.error;
        if (settled.status === "ok") {
          const note = contractViolation(step.handler, settled.value);
          if (note) {
            rec.status = "invalid";
            rec.contractNote = note;
          }
        }
      }

      if (step.kind === "deliver") {
        const acked = rec.status === "ok" && (rec.value as { ack?: unknown }).ack === true;
        if (!acked) {
          if (rec.status === "ok") rec.status = "nack";
          const max = step.maxAttempts ?? 4;
          if (attempt < max) {
            const at = Math.min(queue.length, i + 1 + (step.retryAfter ?? 2));
            queue.splice(at, 0, { step, attempt: attempt + 1 });
            rec.redelivery = "scheduled";
          } else {
            rec.redelivery = "exhausted";
          }
        }
      }

      world.clock += built.tickMs;
      trace.steps.push(rec);
    }

    return finish({ effects: world.effects, finalState: world.db, logsTruncated: world.logsTruncated });
  } catch (e) {
    return finish({ status: "runner_error", runnerError: e instanceof Error ? e.message : String(e) });
  } finally {
    trace.effects = world.effects;
    trace.finalState = world.db;
    trace.logsTruncated = world.logsTruncated;
    try {
      vm.dispose();
      rt.dispose();
    } catch {
      // A runtime that hit a limit may refuse clean disposal; the Worker is recycled by the client.
    }
  }
}
