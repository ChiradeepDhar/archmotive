// A lab session: one world and the process currently running the repository, driven as a
// discrete-event simulation. Guest code runs until every promise is waiting; then the clock jumps
// to the next due event (a timer, a queued job, a provider webhook) and work continues. Concurrent
// requests interleave at their awaits, provider timeouts and retries happen in simulated time,
// and the result is the same on every run with the same seed.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { LabProcess, locate, type CompiledRepo, type TaskState } from "./process";
import { LabWorld, SimFailure, type QueueMessage } from "./world";
import { LAB_LIMITS, LabCodeError, type LabFiles, type LabLimits, type LabManifest, type LabRequest, type LabResponse } from "./types";

/** 2026-06-01T09:00:00Z: a fixed start, so dates in a repository's output are reproducible. */
export const LAB_EPOCH = Date.UTC(2026, 5, 1, 9);

export function readManifest(files: LabFiles): LabManifest {
  let pkg: { lab?: Partial<LabManifest>; scripts?: Record<string, string> } = {};
  try {
    pkg = JSON.parse(files["package.json"] ?? "{}");
  } catch {
    throw new LabCodeError("package.json is not valid JSON.", { name: "SyntaxError", message: "package.json is not valid JSON", at: "package.json" });
  }
  const services = pkg.lab?.services ?? {};
  if (!Object.keys(services).length) throw new LabCodeError('package.json needs a "lab.services" entry, such as { "api": "src/main.ts" }.');
  return { services, webhooks: pkg.lab?.webhooks, env: pkg.lab?.env ?? {}, scripts: pkg.scripts ?? {} };
}

export class LabSession {
  readonly world: LabWorld;
  proc!: LabProcess;
  readonly manifest: LabManifest;
  private wallDeadline = Number.POSITIVE_INFINITY;

  constructor(
    private readonly qjs: QuickJSWASMModule,
    readonly files: LabFiles,
    readonly repo: CompiledRepo,
    opts: { seed?: number; limits?: LabLimits; manifest?: LabManifest } = {},
    readonly limits: LabLimits = opts.limits ?? LAB_LIMITS,
  ) {
    this.manifest = opts.manifest ?? readManifest(files);
    this.world = new LabWorld(opts.seed ?? 1, LAB_EPOCH, this.manifest.env ?? {}, limits);
    if (repo.diagnostics.length) {
      const d = repo.diagnostics[0];
      throw new LabCodeError(`${d.file}${d.line ? `:${d.line}` : ""}: ${d.message}`, { name: "SyntaxError", message: d.message, at: d.file, line: d.line });
    }
    this.spawn();
  }

  private spawn() {
    this.proc = new LabProcess(this.qjs, this.world, this.repo, this.limits);
    this.proc.pending = () => this.pendingWork();
    this.proc.nextEventAt = () => this.nextEventAt();
  }

  /** Starts every service: requires each entry and awaits its `start()` (migrations, workers, routes). */
  boot(entries = Object.values(this.manifest.services)) {
    const id = this.proc.boot(entries);
    this.wait([id], `starting ${entries.join(", ")}`);
    const t = this.proc.tasks.get(id)!;
    if (!t.ok) throw this.codeError(`The service failed to start: ${t.error?.message}`, t.error);
  }

  /** A process restart: memory and timers are lost; the database, queues and provider are not. */
  restart() {
    this.proc.dispose();
    this.spawn();
    for (const m of this.allMessages()) if (m.state === "inflight") Object.assign(m, { state: "ready", running: [] });
    for (const d of this.world.deliveries) if (d.state === "inflight") Object.assign(d, { state: "timed_out" });
    this.boot();
  }

  dispose() {
    this.proc.dispose();
  }

  // ------------------------------------------------------------------ driving the world
  request(req: LabRequest): LabResponse {
    return this.concurrent([req])[0];
  }

  /** Starts every request at once, so they interleave at their awaits, and returns their responses in order. */
  concurrent(reqs: LabRequest[]): LabResponse[] {
    const ids = this.withWall(() => reqs.map((r) => this.proc.dispatch(r.service ?? "api", { method: r.method, path: r.path, body: r.body ?? null, headers: r.headers ?? {} })));
    this.wait(ids, reqs.map((r) => `${r.method} ${r.path}`).join(", "));
    return ids.map((id) => {
      const t = this.proc.tasks.get(id)!;
      if (!t.ok) return { status: 500, body: { error: "internal", message: t.error?.message ?? "The request failed" }, headers: {} };
      return normaliseResponse(t.value);
    });
  }

  /** Lets simulated time pass, running everything that falls due. */
  advance(ms: number) {
    const target = this.world.clock + Math.max(0, ms);
    this.withWall(() => {
      for (;;) {
        this.proc.runJobs();
        if (this.fireDue()) continue;
        const next = this.nextEventAt();
        if (next === null || next > target) break;
        this.world.clock = next;
      }
      this.world.clock = target;
      this.proc.runJobs();
    });
  }

  /** Runs until no queued job or webhook is outstanding, then lets pollers settle. */
  drain(opts: { maxMs?: number; settleMs?: number } = {}) {
    const end = this.world.clock + (opts.maxMs ?? 10 * 60 * 1000);
    while (this.pendingWork() > 0) {
      const next = this.nextEventAt();
      if (next === null || next > end) break;
      this.advance(Math.max(1, next - this.world.clock));
    }
    this.advance(opts.settleMs ?? 10_000);
  }

  /** Drives the simulation until these tasks finish. Throws if they wait on something that never comes. */
  wait(ids: number[], what: string, simMs = this.limits.simMs) {
    const start = this.world.clock;
    const done = () => ids.every((id) => this.proc.tasks.get(id)?.done);
    this.withWall(() => {
      for (;;) {
        this.proc.runJobs();
        if (done()) return;
        if (this.fireDue()) continue;
        const next = this.nextEventAt();
        if (next === null) throw new LabCodeError(`Stuck: ${what} is waiting for something that never happens (a promise that never settles, or a job with no worker).`);
        if (next - start > simMs) throw new LabCodeError(`Stuck: ${what} was still waiting after ${Math.round(simMs / 60000)} minutes of simulated time.`);
        this.world.clock = next;
      }
    });
  }

  private withWall<T>(fn: () => T): T {
    const outer = this.wallDeadline;
    if (outer === Number.POSITIVE_INFINITY) this.proc.interrupted = false;
    const deadline = Math.min(outer, Date.now() + this.limits.wallMs);
    this.wallDeadline = deadline;
    this.proc.setDeadline(deadline);
    try {
      const result = fn();
      // QuickJS lets guest code catch the interrupt, so a stopped loop can look like an ordinary error.
      if (this.proc.interrupted) throw new SimFailure(`Stopped: the code ran longer than ${this.limits.wallMs} ms without pausing. Look for an endless loop.`, "TIMEOUT", "TimeoutError");
      return result;
    } catch (e) {
      if (e instanceof SimFailure && e.code === "TIMEOUT") throw new LabCodeError(e.message, { name: "TimeoutError", message: e.message });
      if (e instanceof SimFailure && e.code === "OOM") throw new LabCodeError(e.message, { name: "MemoryError", message: e.message });
      throw e;
    } finally {
      this.wallDeadline = outer;
      this.proc.setDeadline(outer);
    }
  }

  private checkWall() {
    if (Date.now() > this.wallDeadline) throw new LabCodeError(`Stopped after ${this.limits.wallMs} ms: the simulation did not finish. Look for a timer that keeps rescheduling itself without doing work.`);
  }

  // ------------------------------------------------------------------ scheduling
  private allMessages(): QueueMessage[] {
    return [...this.world.queues.values()].flat();
  }

  /** Queued jobs and webhook deliveries still to happen. Repeating timers (pollers) are not counted. */
  pendingWork(): number {
    const jobs = this.allMessages().filter((m) => (m.state === "ready" || m.state === "inflight") && this.proc.workers.has(m.queue)).length;
    const hooks = this.world.deliveries.filter((d) => d.state === "scheduled" || d.state === "inflight").length;
    return jobs + hooks;
  }

  nextEventAt(): number | null {
    const times: number[] = [];
    const t = this.proc.nextTimerAt();
    if (t !== null) times.push(t);
    for (const [queue, list] of this.world.queues) {
      const opts = this.proc.workers.get(queue);
      if (!opts) continue;
      const running = list.reduce((n, m) => n + m.running.length, 0);
      for (const m of list) {
        if (m.state === "ready" && running < opts.concurrency) times.push(m.dueAt);
        for (const r of m.running) times.push(r.visibleUntil);
      }
    }
    for (const d of this.world.deliveries) {
      if (d.state === "scheduled") times.push(d.dueAt);
      if (d.state === "inflight") times.push((d.startedAt ?? 0) + this.world.provider.webhookTimeoutMs);
    }
    return times.length ? Math.max(this.world.clock, Math.min(...times)) : null;
  }

  /** Starts everything due now. True if anything started. */
  private fireDue(): boolean {
    this.checkWall();
    const now = this.world.clock;
    let fired = false;
    for (const id of this.proc.dueTimers(now)) {
      this.proc.fire(id);
      fired = true;
    }
    if (fired) return true;
    if (this.deliverJobs(now)) return true;
    return this.deliverWebhooks(now);
  }

  private deliverJobs(now: number): boolean {
    let started = false;
    for (const [queue, list] of this.world.queues) {
      const opts = this.proc.workers.get(queue);
      if (!opts) continue;
      // Visibility timeout: a job still running when its lease expires is handed out again.
      for (const m of list) {
        for (const r of [...m.running]) {
          if (r.visibleUntil <= now && !this.proc.tasks.get(r.taskId)?.done) {
            m.running = m.running.filter((x) => x !== r);
            m.state = "ready";
            m.dueAt = now;
            this.world.log("warn", `queue ${queue}: job ${m.id} was still running after ${opts.visibilityMs} ms; delivering it again`);
          }
        }
      }
      let running = list.reduce((n, m) => n + m.running.length, 0);
      for (const m of list) {
        if (running >= opts.concurrency) break;
        if (m.state !== "ready" || m.dueAt > now) continue;
        m.attempts++;
        m.state = "inflight";
        const msg = { id: m.id, payload: m.payload, attempt: m.attempts, key: m.key };
        const taskId = this.proc.deliver(queue, msg, (t) => this.jobDone(m, opts, taskId, t));
        if (!this.proc.tasks.get(taskId)?.done) m.running.push({ taskId, visibleUntil: now + opts.visibilityMs });
        running++;
        started = true;
      }
    }
    return started;
  }

  private jobDone(m: QueueMessage, opts: { maxAttempts: number; backoffMs: number }, taskId: number, t: TaskState) {
    m.running = m.running.filter((r) => r.taskId !== taskId);
    if (m.state === "done" || m.state === "dead") return;
    if (t.ok) {
      m.state = "done";
      return;
    }
    m.lastError = t.error?.message;
    this.world.log("error", `queue ${m.queue}: job ${m.id} failed (attempt ${m.attempts}): ${t.error?.message}`);
    if (m.running.length) return;
    if (m.attempts >= opts.maxAttempts) {
      m.state = "dead";
      return;
    }
    m.state = "ready";
    m.dueAt = this.world.clock + opts.backoffMs * 2 ** (m.attempts - 1);
  }

  private deliverWebhooks(now: number): boolean {
    const w = this.world;
    let started = false;
    for (const d of w.deliveries) {
      if (d.state === "inflight" && (d.startedAt ?? 0) + w.provider.webhookTimeoutMs <= now) {
        d.state = "timed_out";
        this.retryWebhook(d);
        started = true;
      }
    }
    for (const d of [...w.deliveries]) {
      if (d.state !== "scheduled" || d.dueAt > now) continue;
      const hook = this.manifest.webhooks?.payments;
      const e = w.events.get(d.eventId)!;
      if (!hook) {
        d.state = "rejected";
        continue;
      }
      d.state = "inflight";
      d.startedAt = now;
      const body = { id: e.id, type: e.type, created: e.created, data: e.data };
      const headers = { "content-type": "application/json", "x-provider-signature": w.signature(body), "x-provider-attempt": String(d.attempt) };
      d.taskId = this.proc.dispatch(hook.service ?? "api", { method: "POST", path: hook.path, body, headers }, (t) => {
        const res = t.ok ? normaliseResponse(t.value) : { status: 500 };
        if (d.state !== "inflight") return; // the provider already gave up on this attempt
        d.status = res.status;
        if (res.status >= 200 && res.status < 300) d.state = "acked";
        else {
          d.state = "rejected";
          this.retryWebhook(d);
        }
      });
      started = true;
    }
    return started;
  }

  private retryWebhook(d: { eventId: string; attempt: number }) {
    const delays = this.world.provider.retryDelaysMs;
    if (d.attempt > delays.length) return;
    this.world.schedule(d.eventId, d.attempt + 1, this.world.clock + delays[d.attempt - 1]);
  }

  // ------------------------------------------------------------------ helpers
  codeError(message: string, error?: TaskState["error"]): LabCodeError {
    const where = locate(error, this.files);
    return new LabCodeError(message, error ? { ...error, at: where.file, line: where.line } : undefined);
  }
}

export function normaliseResponse(v: unknown): LabResponse {
  const r = (v ?? {}) as Partial<LabResponse>;
  return { status: Number(r.status) || 200, body: r.body === undefined ? null : r.body, headers: (r.headers ?? {}) as Record<string, string> };
}
