// The Python kata harness, run by Pyodide: in the browser inside the isolated runner frame
// (public/runner), and in Node for content validation and tests. Same scenario semantics as the
// JavaScript harness: JSON values, integral floats equal integers, True is not 1.
import { kataStatus, type KataRun, type KataScenario, type KataScenarioResult } from "./types";

export const PYTHON_HARNESS = `
import json, sys, io

def __archmotive_norm(v):
    v = json.loads(json.dumps(v))
    def fix(x):
        if isinstance(x, bool) or x is None or isinstance(x, str): return x
        if isinstance(x, float) and x.is_integer(): return int(x)
        if isinstance(x, list): return [fix(i) for i in x]
        if isinstance(x, dict): return {k: fix(i) for k, i in x.items()}
        return x
    return fix(v)

def __archmotive_key(v):
    return json.dumps(v, sort_keys=True)

def __archmotive_run(source, class_name, scenarios_json, output_limit):
    out = io.StringIO()
    saved = sys.stdout
    sys.stdout = out
    def result(**r):
        r["output"] = out.getvalue()[:output_limit]
        return json.dumps(r)
    try:
        ns = {"__name__": "solution"}
        try:
            exec(compile(source, "solution.py", "exec"), ns)
        except SyntaxError as e:
            return result(status="compile_error", message=f"{e.msg} (line {e.lineno})", line=e.lineno, results=[])
        except Exception as e:
            return result(status="failed", message=f"Loading the solution raised {type(e).__name__}: {e}", results=[])
        cls = ns.get(class_name)
        if not isinstance(cls, type):
            return result(status="failed", message=f"Define a class named {class_name}.", results=[])
        results = []
        for sc in json.loads(scenarios_json):
            obj = None
            failed = None
            for i, s in enumerate(sc["steps"]):
                if "new" in s:
                    label = f"{class_name}({', '.join(json.dumps(a) for a in s['new'])})"
                else:
                    label = f"{s['call']}({', '.join(json.dumps(a) for a in s.get('args', []))})"
                try:
                    if "new" in s:
                        obj = cls(*s["new"])
                        continue
                    if obj is None:
                        failed = {"name": sc["name"], "status": "failed", "step": i, "message": "The scenario must construct the class first."}
                        break
                    method = getattr(obj, s["call"], None)
                    if not callable(method):
                        failed = {"name": sc["name"], "status": "failed", "step": i, "message": f"{class_name} has no method {s['call']}."}
                        break
                    got = __archmotive_norm(method(*s.get("args", [])))
                    if "expect" in s and __archmotive_key(got) != __archmotive_key(__archmotive_norm(s["expect"])):
                        failed = {"name": sc["name"], "status": "failed", "step": i, "message": f"{label} returned {json.dumps(got)}, expected {json.dumps(__archmotive_norm(s['expect']))}."}
                        break
                except Exception as e:
                    failed = {"name": sc["name"], "status": "failed", "step": i, "message": f"{label} raised {type(e).__name__}: {e}"}
                    break
            results.append(failed or {"name": sc["name"], "status": "passed"})
        return result(status="ran", results=results)
    finally:
        sys.stdout = saved
`;

/** What the harness returns, before it becomes a KataRun. */
interface HarnessResult {
  status: "ran" | "failed" | "compile_error";
  results: KataScenarioResult[];
  output: string;
  message?: string;
  line?: number;
}

export function toKataRun(raw: string, wallMs: number): KataRun {
  const r = JSON.parse(raw) as HarnessResult;
  if (r.status === "compile_error") return { language: "python", status: "compile_error", scenarios: [], output: r.output, message: r.message, line: r.line, wallMs };
  if (r.status === "failed") return { language: "python", status: "failed", scenarios: [], output: r.output, message: r.message, wallMs };
  return { language: "python", status: kataStatus(r.results), scenarios: r.results, output: r.output, wallMs };
}

/** The minimal Pyodide surface used here (the npm package's PyodideInterface satisfies it). */
export interface PyodideLike {
  runPython(code: string): unknown;
  globals: { get(name: string): (...args: unknown[]) => unknown };
}

/** Runs a Python kata in an already loaded Pyodide. Timeouts are enforced by whoever hosts it. */
export function runPythonKata(pyodide: PyodideLike, input: { source: string; className: string; scenarios: KataScenario[]; outputLimit?: number }): KataRun {
  const started = Date.now();
  pyodide.runPython(PYTHON_HARNESS);
  const run = pyodide.globals.get("__archmotive_run");
  const raw = run(input.source, input.className, JSON.stringify(input.scenarios), input.outputLimit ?? 20_000) as string;
  return toKataRun(raw, Date.now() - started);
}
