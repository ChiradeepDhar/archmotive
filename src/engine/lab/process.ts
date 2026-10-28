// One running copy of a repository: a QuickJS runtime with the lab kernel and platform, the
// repository's modules, and the bridge to the host-owned world. A restart is a new LabProcess on
// the same world: in-memory state and timers are gone, the database and queues remain.
import type { QuickJSContext, QuickJSRuntime, QuickJSWASMModule } from "quickjs-emscripten-core";
import { compileProject } from "../compile";
import kernelSource from "./guest/kernel.js?raw";
import platformSource from "./guest/platform.js?raw";
import { DEFAULT_QUEUE, LabWorld, SimFailure, sha256, type QueueOptions } from "./world";
import type { LabError, LabFiles, LabLimits, TestCaseResult } from "./types";

export interface CompiledRepo {
  modules: { path: string; code: string }[];
  json: { path: string; text: string }[];
  diagnostics: { file: string; message: string; line?: number; column?: number }[];
}

/** Compiles every source file once; processes evaluate the result. Line numbers are preserved. */
export function compileRepo(files: LabFiles): CompiledRepo {
  const sources = Object.fromEntries(Object.entries(files).filter(([p]) => /\.(ts|js)$/.test(p) && !p.endsWith(".d.ts")));
  const { modules, diagnostics } = compileProject(sources);
  const json = Object.entries(files)
    .filter(([p]) => p.endsWith(".json"))
    .map(([path, text]) => ({ path, text }));
  return { modules, json, diagnostics };
}

export interface TaskState {
  done: boolean;
  ok?: boolean;
  value?: unknown;
  error?: LabError;
}

/** Where a failure happened in the repository, from a QuickJS stack. */
export function locate(error: LabError | undefined, files: LabFiles): { file?: string; line?: number } {
  const text = `${error?.stack ?? ""}`;
  for (const m of text.matchAll(/\(?([A-Za-z0-9_./-]+\.(?:ts|js)):(\d+)/g)) if (m[1] in files) return { file: m[1], line: Number(m[2]) };
  return {};
}

export class LabProcess {
  private rt: QuickJSRuntime;
  private vm: QuickJSContext;
  private nextTask = 1;
  readonly tasks = new Map<number, TaskState>();
  /** Called when a task finishes; used by the session for queue acks and webhook replies. */
  readonly onDone = new Map<number, (t: TaskState) => void>();
  readonly timers = new Map<number, { dueAt: number; repeatMs: number }>();
  readonly workers = new Map<string, QueueOptions>();
  testResults: TestCaseResult[] = [];
  testFile = "";
  private deadline = Number.POSITIVE_INFINITY;
  interrupted = false;
  disposed = false;

  constructor(
    qjs: QuickJSWASMModule,
    readonly world: LabWorld,
    readonly repo: CompiledRepo,
    private readonly limits: LabLimits,
  ) {
    this.rt = qjs.newRuntime();
    this.rt.setMemoryLimit(limits.memoryBytes);
    this.rt.setMaxStackSize(limits.stackBytes);
    this.rt.setInterruptHandler(() => {
      if (Date.now() > this.deadline) this.interrupted = true;
      return this.interrupted;
    });
    this.vm = this.rt.newContext();
    const host = this.vm.newFunction("__host", (opH, argsH) => this.vm.newString(this.handle(this.vm.getString(opH), this.vm.getString(argsH))));
    this.vm.setProp(this.vm.global, "__host", host);
    host.dispose();
    const seed = this.vm.newNumber(world.seed >>> 0);
    this.vm.setProp(this.vm.global, "__seed", seed);
    seed.dispose();
    this.withDeadline(() => {
      this.evalOrThrow(kernelSource, "lab:kernel");
      this.evalOrThrow(platformSource, "lab:platform");
      for (const j of repo.json) this.evalOrThrow(`__json(${JSON.stringify(j.path)}, ${JSON.stringify(j.text)});`, j.path);
      for (const m of repo.modules) this.evalOrThrow(m.code, m.path);
    });
  }

  /** Runs host-side work with the wall-clock budget armed, so a runaway loop in guest code is stopped. */
  withDeadline<T>(fn: () => T, ms = this.limits.wallMs): T {
    const outer = this.deadline;
    this.deadline = Math.min(outer, Date.now() + ms);
    try {
      return fn();
    } finally {
      this.deadline = outer;
    }
  }

  setDeadline(at: number) {
    this.deadline = at;
  }

  private evalOrThrow(code: string, filename: string) {
    const r = this.vm.evalCode(code, filename, { type: "global" });
    if (r.error) {
      const e = this.vm.dump(r.error) as LabError;
      r.error.dispose();
      if (this.interrupted) throw new SimFailure(`Stopped: the code ran longer than ${this.limits.wallMs} ms without pausing. Look for an endless loop.`, "TIMEOUT", "TimeoutError");
      throw Object.assign(new SimFailure(String(e?.message ?? e), String(e?.code ?? "ERR"), String(e?.name ?? "Error")), { stack: e?.stack });
    }
    r.value.dispose();
  }

  private start(expr: (id: number) => string, onDone?: (t: TaskState) => void): number {
    const id = this.nextTask++;
    this.tasks.set(id, { done: false });
    if (onDone) this.onDone.set(id, onDone);
    this.evalOrThrow(expr(id), "lab:host");
    return id;
  }

  boot(entries: string[]) {
    return this.start((id) => `__lab.boot(${id}, ${JSON.stringify(entries)})`);
  }

  dispatch(service: string, req: unknown, onDone?: (t: TaskState) => void) {
    return this.start((id) => `__lab.dispatch(${id}, ${JSON.stringify(service)}, ${JSON.stringify(req)})`, onDone);
  }

  deliver(queue: string, msg: unknown, onDone?: (t: TaskState) => void) {
    return this.start((id) => `__lab.deliver(${id}, ${JSON.stringify(queue)}, ${JSON.stringify(msg)})`, onDone);
  }

  runTests(path: string, filter: string) {
    this.testFile = path;
    this.testResults = [];
    return this.start((id) => `__lab.tests(${id}, ${JSON.stringify(path)}, ${JSON.stringify(filter)})`);
  }

  run(path: string, exportName: string | null, args: unknown[] = []) {
    return this.start((id) => `__lab.run(${id}, ${JSON.stringify(path)}, ${JSON.stringify(exportName)}, ${JSON.stringify(args)})`);
  }

  fire(timerId: number) {
    const t = this.timers.get(timerId);
    if (!t) return;
    if (t.repeatMs) t.dueAt += t.repeatMs;
    else this.timers.delete(timerId);
    this.evalOrThrow(`__lab.fire(${timerId})`, "lab:timer");
  }

  /** Runs every queued promise continuation. */
  runJobs() {
    for (let guard = 0; guard < 100_000 && this.rt.hasPendingJob(); guard++) {
      const r = this.rt.executePendingJobs(512);
      if (r.error) {
        const e = this.vm.dump(r.error) as LabError;
        r.error.dispose();
        if (this.interrupted) throw new SimFailure(`Stopped: the code ran longer than ${this.limits.wallMs} ms without pausing. Look for an endless loop.`, "TIMEOUT", "TimeoutError");
        if (/out of memory/i.test(String(e?.message))) throw new SimFailure(`The repository ran out of memory (${this.limits.memoryBytes / 1024 / 1024} MB).`, "OOM", "MemoryError");
        this.world.log("error", `Unhandled error: ${e?.message ?? e}`);
      }
    }
  }

  nextTimerAt(): number | null {
    let next: number | null = null;
    for (const t of this.timers.values()) if (next === null || t.dueAt < next) next = t.dueAt;
    return next;
  }

  dueTimers(now: number): number[] {
    return [...this.timers.entries()]
      .filter(([, t]) => t.dueAt <= now)
      .sort((a, b) => a[1].dueAt - b[1].dueAt || a[0] - b[0])
      .map(([id]) => id);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // A runtime stopped mid-call may refuse a clean disposal; the Worker is recycled if needed.
    }
  }

  // ------------------------------------------------------------------ host bridge
  private handle(op: string, argsJson: string): string {
    try {
      const args = JSON.parse(argsJson) as unknown[];
      return JSON.stringify({ ok: true, value: this.op(op, args) ?? null });
    } catch (e) {
      const err: LabError = e instanceof SimFailure ? e.info() : { name: "Error", message: e instanceof Error ? e.message : String(e) };
      return JSON.stringify({ ok: false, error: err });
    }
  }

  private op(op: string, a: unknown[]): unknown {
    const w = this.world;
    const tx = (i: number) => (a[i] === null || a[i] === undefined ? null : Number(a[i]));
    switch (op) {
      case "clock.now":
        return w.clock;
      case "log":
        w.log(a[0] as "info" | "warn" | "error", String(a[1]));
        return null;
      case "config.get":
        return w.config[String(a[0])] ?? null;
      case "timer.set":
        this.timers.set(Number(a[0]), { dueAt: w.clock + Number(a[1]), repeatMs: Number(a[2]) || 0 });
        return null;
      case "timer.clear":
        this.timers.delete(Number(a[0]));
        return null;
      case "task.done": {
        const t: TaskState = { done: true, ok: !!a[1], ...(a[1] ? { value: a[2] } : { error: a[2] as LabError }) };
        const id = Number(a[0]);
        this.tasks.set(id, t);
        this.onDone.get(id)?.(t);
        this.onDone.delete(id);
        return null;
      }
      case "test.result": {
        const r = a[0] as Omit<TestCaseResult, "file">;
        this.testResults.push({ ...r, file: this.testFile });
        return null;
      }
      case "crypto.sha256":
        return sha256(String(a[0]));
      case "db.define":
        w.define(String(a[0]), (a[1] ?? {}) as { unique?: string[][] });
        return null;
      case "db.begin":
        return w.begin();
      case "db.commit":
        w.commit(Number(a[0]));
        return null;
      case "db.rollback":
        w.rollback(Number(a[0]));
        return null;
      case "db.insert":
        return w.insert(String(a[0]), a[1] as Record<string, unknown>, tx(2));
      case "db.get":
        return w.get(String(a[0]), String(a[1]), tx(2));
      case "db.find":
        return w.find(String(a[0]), (a[1] ?? null) as Record<string, unknown> | null, (a[2] ?? null) as { orderBy?: string }, tx(3));
      case "db.update":
        return w.update(String(a[0]), String(a[1]), (a[2] ?? {}) as Record<string, unknown>, (a[3] ?? null) as { where?: Record<string, unknown> }, tx(4));
      case "db.delete":
        return w.delete(String(a[0]), String(a[1]), (a[2] ?? null) as { where?: Record<string, unknown> }, tx(3));
      case "db.count":
        return w.count(String(a[0]), (a[1] ?? null) as Record<string, unknown> | null, tx(2));
      case "queue.send":
        return w.send(String(a[0]), a[1], (a[2] ?? null) as { delayMs?: number; key?: string });
      case "queue.process": {
        const o = (a[1] ?? {}) as Partial<QueueOptions>;
        this.workers.set(String(a[0]), { ...DEFAULT_QUEUE, ...Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "number" && v > 0)) });
        return null;
      }
      case "queue.stats":
        return w.queueStats(String(a[0]));
      case "email.send":
        return w.sendEmail((a[0] ?? {}) as Record<string, unknown>);
      case "payments.createIntent":
        return w.createIntent((a[0] ?? {}) as Record<string, unknown>);
      case "payments.getIntent":
        return w.getIntent(String(a[0]));
      case "payments.cancelIntent":
        return w.cancelIntent(String(a[0]));
      case "payments.refund":
        return w.refund(String(a[0]), (a[1] ?? {}) as { amount?: unknown; idempotencyKey?: unknown });
      case "payments.verify": {
        const headers = (a[0] ?? {}) as Record<string, string>;
        const sig = Object.entries(headers).find(([k]) => k.toLowerCase() === "x-provider-signature")?.[1];
        return sig === w.signature(a[1]);
      }
      // Test helpers (@lab/testing): the world as a test harness sees it.
      case "world.pending":
        return this.pending();
      case "world.nextEventIn": {
        const next = this.nextEventAt?.();
        return next === null || next === undefined ? null : Math.max(1, next - w.clock);
      }
      case "world.insert":
        return w.insert(String(a[0]), a[1] as Record<string, unknown>, null);
      case "world.rows":
        return w.rows(String(a[0]), (a[1] ?? null) as Record<string, unknown> | null);
      case "world.row":
        return w.get(String(a[0]), String(a[1]), null);
      case "world.emails": {
        const f = (a[0] ?? null) as Record<string, unknown> | null;
        return w.emails.filter((e) => !f || Object.entries(f).every(([k, v]) => Object.is((e as unknown as Record<string, unknown>)[k], v)));
      }
      case "provider.pay":
        return w.settle(String(a[0]), "succeeded");
      case "provider.fail":
        return w.settle(String(a[0]), "failed");
      case "provider.redeliver": {
        const e = w.events.get(String(a[0]));
        if (!e) throw new SimFailure(`No such event: ${a[0]}`, "resource_missing", "ProviderError");
        w.schedule(e.id, 1 + w.deliveries.filter((d) => d.eventId === e.id).length, w.clock);
        return null;
      }
      case "provider.intents":
        return [...w.intents.values()];
      case "provider.deliveries":
        return w.deliveries.filter((d) => !a[0] || d.eventId === a[0]);
      default:
        throw new SimFailure(`Unknown runtime operation ${op}`, "ENOSYS");
    }
  }

  /** Set by the session: outstanding work the test harness can wait for, and when it is next due. */
  pending: () => number = () => 0;
  nextEventAt?: () => number | null;
}
