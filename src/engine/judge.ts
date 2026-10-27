// The judge runs an exercise's own logic (scenario build, checks, replay metrics) inside QuickJS.
// Exercises are published data, not part of the app bundle, and the CSP forbids eval, so this is
// the only way their code runs. It gets a runtime of its own, separate from the learner's, and
// only ever sees JSON: the learner's code cannot reach the checks, and the checks cannot reach the page.
import type { QuickJSContext, QuickJSRuntime, QuickJSWASMModule } from "quickjs-emscripten-core";
import { transform } from "sucrase";
import judgeRuntimeSource from "./judge-runtime.ts?raw";
import { JUDGE_API_VERSION } from "./judge-runtime";
import { CHECK_FAILURE_PREFIX } from "./grade";
import type { CheckEval, ScenarioBuild, ScenarioMeta } from "./scenario";
import type { BuiltScenario, RunTrace } from "./types";

/** An exercise's logic as published: CommonJS module sources. */
export interface ExerciseCode {
  /** The judge API version the content was built against. */
  judgeApi: number;
  /** Shared modules (such as the track kit), keyed by the name the entry requires them with. */
  modules: Record<string, string>;
  /** The exercise module. Exports `scenario` and, optionally, `visualMetrics(view)`. */
  entry: string;
}

export interface JudgeLimits {
  memoryBytes: number;
  stackBytes: number;
  /** Per call: one build, one evaluation or one metrics pass. */
  callMs: number;
}

/** Content is trusted, so the limits only stop a broken exercise from hanging the Worker. */
export const JUDGE_LIMITS: JudgeLimits = { memoryBytes: 64 * 1024 * 1024, stackBytes: 1024 * 1024, callMs: 3000 };

/** The exercise itself is broken or too new for this app. Never caused by the learner's code. */
export class JudgeError extends Error {
  constructor(
    message: string,
    readonly kind: "update" | "content" = "content",
  ) {
    super(message);
  }
}

/** A replay gauge computed by the exercise for each run, such as seats held against capacity. */
export interface VisualMetric {
  /** Step sequence number the value applies from. */
  seq: number;
  id: string;
  label: string;
  value: number;
  max?: number;
  tone?: "ok" | "warn" | "bad";
}

const EXERCISE_MODULE = "@exercise";
const RUNTIME_MODULE = "aftermerge:judge";

let runtimeCjs: string | null = null;
const judgeRuntime = () =>
  (runtimeCjs ??= transform(judgeRuntimeSource, {
    transforms: ["typescript", "imports"],
    production: true,
    disableESTransforms: true,
  }).code);

const LOADER = `(function () {
  var defs = Object.create(null), cache = Object.create(null);
  globalThis.__define = function (name, fn) { defs[name] = fn; };
  globalThis.require = function require(name) {
    if (cache[name]) return cache[name].exports;
    var fn = defs[name];
    if (!fn) throw new Error("Unknown module: " + name);
    var module = { exports: {} };
    cache[name] = module;
    fn(module.exports, require, module);
    return module.exports;
  };
})();`;

// Mirrors the host-side grade(): same error text when a check throws, so both paths agree exactly.
const DRIVER = `globalThis.__judge = (function () {
  var J = require(${JSON.stringify(RUNTIME_MODULE)});
  var mod = require(${JSON.stringify(EXERCISE_MODULE)});
  var def = mod && mod.scenario;
  if (!def || typeof def.build !== "function" || !Array.isArray(def.checks))
    throw new Error("The exercise module must export a scenario with build() and checks.");
  var metrics = typeof mod.visualMetrics === "function" ? mod.visualMetrics : null;
  var view = function (t, b) { return new J.TraceView(JSON.parse(t), JSON.parse(b)); };
  return {
    meta: function () {
      return JSON.stringify({
        id: def.id, version: def.version, title: def.title, requiredHandlers: def.requiredHandlers,
        checks: def.checks.map(function (c) {
          return { id: c.id, title: c.title, rule: c.rule, concepts: c.concepts, explanation: c.explanation };
        }),
        covers: def.covers, limitations: def.limitations,
      });
    },
    build: function (seed) { return JSON.stringify(def.build(seed)); },
    evaluate: function (t, b) {
      var v = view(t, b);
      return JSON.stringify(def.checks.map(function (c) {
        try { return c.evaluate(v); }
        catch (e) { return { passed: false, summary: ${JSON.stringify(CHECK_FAILURE_PREFIX)} + (e instanceof Error ? e.message : String(e)) }; }
      }));
    },
    metrics: function (t, b) { return metrics ? JSON.stringify(metrics(view(t, b))) : "null"; },
  };
})();`;

const wrap = (name: string, source: string) =>
  `__define(${JSON.stringify(name)}, function (exports, require, module) {${source}\n});`;

export class Judge {
  private deadline = Number.POSITIVE_INFINITY;
  private timedOut = false;
  private cachedMeta: ScenarioMeta | null = null;

  private constructor(
    private readonly rt: QuickJSRuntime,
    private readonly vm: QuickJSContext,
    private readonly limits: JudgeLimits,
  ) {}

  static open(qjs: QuickJSWASMModule, code: ExerciseCode, limits: JudgeLimits = JUDGE_LIMITS): Judge {
    if (!Number.isInteger(code.judgeApi) || code.judgeApi < 1) throw new JudgeError("The exercise does not declare a judge API version.");
    if (code.judgeApi > JUDGE_API_VERSION)
      throw new JudgeError("This exercise needs a newer version of Archmotive. Reload the page to update.", "update");
    const rt = qjs.newRuntime();
    rt.setMemoryLimit(limits.memoryBytes);
    rt.setMaxStackSize(limits.stackBytes);
    const judge = new Judge(rt, rt.newContext(), limits);
    rt.setInterruptHandler(() => {
      if (Date.now() <= judge.deadline) return false;
      judge.timedOut = true;
      return true;
    });
    try {
      judge.exec(LOADER, "archmotive:loader");
      judge.exec(wrap(RUNTIME_MODULE, judgeRuntime()), RUNTIME_MODULE);
      for (const [name, source] of Object.entries(code.modules)) judge.exec(wrap(name, source), name);
      judge.exec(wrap(EXERCISE_MODULE, code.entry), EXERCISE_MODULE);
      judge.exec(DRIVER, "archmotive:driver");
    } catch (e) {
      judge.dispose();
      throw e;
    }
    return judge;
  }

  meta(): ScenarioMeta {
    return (this.cachedMeta ??= this.call("__judge.meta()") as ScenarioMeta);
  }

  /** Same shape and key order as buildScenario(), so a scenario builds identically on either side. */
  build(seed: number): BuiltScenario {
    if (!Number.isSafeInteger(seed)) throw new JudgeError(`Seed must be an integer, got ${seed}.`);
    const m = this.meta();
    const b = this.call(`__judge.build(${seed})`) as ScenarioBuild;
    return { scenarioId: m.id, scenarioVersion: m.version, seed, requiredHandlers: m.requiredHandlers, ...b };
  }

  evaluate(trace: RunTrace, built: BuiltScenario): CheckEval[] {
    return this.callWith("__judge.evaluate", trace, built) as CheckEval[];
  }

  /** Replay gauges for this run, or null when the exercise defines none. */
  metrics(trace: RunTrace, built: BuiltScenario): VisualMetric[] | null {
    return this.callWith("__judge.metrics", trace, built) as VisualMetric[] | null;
  }

  dispose() {
    this.vm.dispose();
    this.rt.dispose();
  }

  private callWith(fn: string, trace: RunTrace, built: BuiltScenario): unknown {
    const t = this.vm.newString(JSON.stringify(trace));
    const b = this.vm.newString(JSON.stringify(built));
    this.vm.setProp(this.vm.global, "__t", t);
    this.vm.setProp(this.vm.global, "__b", b);
    t.dispose();
    b.dispose();
    try {
      return this.call(`${fn}(__t, __b)`);
    } finally {
      this.exec("delete globalThis.__t; delete globalThis.__b;", "archmotive:cleanup");
    }
  }

  private call(code: string): unknown {
    return JSON.parse(String(this.exec(code, "archmotive:call")));
  }

  private exec(code: string, filename: string): unknown {
    this.deadline = Date.now() + this.limits.callMs;
    this.timedOut = false;
    const result = this.vm.evalCode(code, filename, { type: "global" });
    this.deadline = Number.POSITIVE_INFINITY;
    if (result.error) {
      const err = this.vm.dump(result.error) as { name?: string; message?: string } | string;
      result.error.dispose();
      const message = typeof err === "object" && err ? `${err.name ?? "Error"}: ${err.message ?? ""}` : String(err);
      if (this.timedOut || /interrupted/i.test(message))
        throw new JudgeError(`The exercise logic did not finish within ${this.limits.callMs} ms (${filename}).`);
      if (/out of memory/i.test(message))
        throw new JudgeError(`The exercise logic exceeded ${this.limits.memoryBytes / 1024 / 1024} MB (${filename}).`);
      throw new JudgeError(`The exercise logic failed in ${filename}: ${message}`);
    }
    const value = this.vm.dump(result.value);
    result.value.dispose();
    return value;
  }
}
