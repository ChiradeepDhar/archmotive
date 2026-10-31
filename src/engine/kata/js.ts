// The JavaScript and TypeScript kata runtime: the learner's module and the scenario harness run in
// a fresh QuickJS runtime with a wall-clock deadline, a memory limit and no host APIs at all (no
// network, storage or DOM), so it is safe to run in the page's worker and on a server alike.
import { shouldInterruptAfterDeadline, type QuickJSWASMModule } from "quickjs-emscripten-core";
import { transform } from "sucrase";
import { KATA_LIMITS, kataStatus, type KataLimits, type KataRun, type KataScenario, type KataScenarioResult } from "./types";

// Runs inside QuickJS. Plain ES2020; no imports.
const HARNESS = `
function __sort(v) {
  if (Array.isArray(v)) return v.map(__sort);
  if (v && typeof v === "object") { var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = __sort(v[k]); }); return o; }
  return v;
}
function __norm(v) { return v === undefined ? null : JSON.parse(JSON.stringify(v)); }
function __show(v) { return JSON.stringify(v); }
function __runAll(Cls, className, scenarios) {
  return scenarios.map(function (sc) {
    var obj = null;
    for (var i = 0; i < sc.steps.length; i++) {
      var s = sc.steps[i];
      var label = s.new !== undefined ? "new " + className + "(" + s.new.map(__show).join(", ") + ")" : s.call + "(" + (s.args || []).map(__show).join(", ") + ")";
      try {
        if (s.new !== undefined) { obj = new Cls(...s.new); continue; }
        if (!obj) return { name: sc.name, status: "failed", step: i, message: "The scenario must construct the class first." };
        if (typeof obj[s.call] !== "function") return { name: sc.name, status: "failed", step: i, message: className + " has no method " + s.call + "." };
        var got = __norm(obj[s.call].apply(obj, s.args || []));
        if ("expect" in s && JSON.stringify(__sort(got)) !== JSON.stringify(__sort(__norm(s.expect))))
          return { name: sc.name, status: "failed", step: i, message: label + " returned " + __show(got) + ", expected " + __show(__norm(s.expect)) + "." };
      } catch (e) {
        return { name: sc.name, status: "failed", step: i, message: label + " threw " + ((e && e.name) || "Error") + ": " + ((e && e.message) || String(e)) };
      }
    }
    return { name: sc.name, status: "passed" };
  });
}
`;

export interface JsKataInput {
  language: "typescript" | "javascript";
  source: string;
  className: string;
  scenarios: KataScenario[];
  limits?: KataLimits;
}

export function runJsKata(qjs: QuickJSWASMModule, input: JsKataInput): KataRun {
  const started = Date.now();
  const limits = input.limits ?? KATA_LIMITS;
  const done = (r: Omit<KataRun, "language" | "wallMs">): KataRun => ({ language: input.language, wallMs: Date.now() - started, ...r });

  let code: string;
  try {
    code = transform(input.source, {
      transforms: input.language === "typescript" ? ["typescript", "imports"] : ["imports"],
      filePath: input.language === "typescript" ? "solution.ts" : "solution.js",
      production: true,
      disableESTransforms: true,
    }).code;
  } catch (e) {
    const err = e as { message?: string; loc?: { line: number } };
    return done({ status: "compile_error", scenarios: [], output: "", message: String(err.message ?? e).replace(/^Error transforming [^:]+:\s*/, ""), line: err.loc?.line });
  }

  const rt = qjs.newRuntime();
  rt.setMemoryLimit(limits.memoryBytes);
  rt.setMaxStackSize(1024 * 1024);
  const deadline = Date.now() + limits.wallMs;
  rt.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  const vm = rt.newContext();
  const output: string[] = [];
  let outputChars = 0;
  try {
    const log = vm.newFunction("__log", (h) => {
      const line = vm.getString(h);
      if (outputChars < limits.outputChars) output.push(line.slice(0, limits.outputChars - outputChars));
      outputChars += line.length + 1;
    });
    vm.setProp(vm.global, "__log", log);
    log.dispose();
    const prelude = `var console = { log: function () { __log(Array.prototype.map.call(arguments, String).join(" ")); } }; console.error = console.warn = console.info = console.log;
var exports = {}; var module = { exports: exports };`;
    const loaded = vm.evalCode(`${prelude}\n(function (exports, module) {${code}\n})(exports, module);`, "solution.js");
    if (loaded.error) {
      const err = vm.dump(loaded.error) as { name?: string; message?: string };
      loaded.error.dispose();
      if (Date.now() >= deadline) return done({ status: "timeout", scenarios: [], output: output.join("\n"), message: `Stopped after ${limits.wallMs} ms while loading the solution.` });
      return done({ status: "failed", scenarios: [], output: output.join("\n"), message: `Loading the solution threw ${err?.name ?? "Error"}: ${err?.message ?? String(err)}` });
    }
    loaded.value.dispose();
    const program = `${HARNESS}
(function () {
  var Cls = module.exports[${JSON.stringify(input.className)}] || exports[${JSON.stringify(input.className)}];
  if (typeof Cls !== "function") return JSON.stringify({ missing: true });
  return JSON.stringify({ results: __runAll(Cls, ${JSON.stringify(input.className)}, ${JSON.stringify(input.scenarios)}) });
})()`;
    const ran = vm.evalCode(program, "harness.js");
    if (ran.error) {
      const err = vm.dump(ran.error) as { message?: string };
      ran.error.dispose();
      if (Date.now() >= deadline || /interrupted/i.test(String(err?.message)))
        return done({ status: "timeout", scenarios: [], output: output.join("\n"), message: `Stopped after ${limits.wallMs} ms. Look for a loop that never ends.` });
      if (/out of memory/i.test(String(err?.message)))
        return done({ status: "failed", scenarios: [], output: output.join("\n"), message: "The solution used more than the memory limit." });
      return done({ status: "platform_error", scenarios: [], output: output.join("\n"), message: `The harness failed: ${err?.message ?? String(err)}` });
    }
    const parsed = JSON.parse(vm.getString(ran.value)) as { missing?: boolean; results?: KataScenarioResult[] };
    ran.value.dispose();
    if (parsed.missing) return done({ status: "failed", scenarios: [], output: output.join("\n"), message: `Export a class named ${input.className}.` });
    const scenarios = parsed.results ?? [];
    return done({ status: kataStatus(scenarios), scenarios, output: output.join("\n") });
  } finally {
    vm.dispose();
    rt.dispose();
  }
}
