import { RunnerUnavailableError } from "../client";
import type { LabWorkerRequest, LabWorkerResponse } from "./worker";
import type { DevResult } from "./dev";
import type { ShellResult } from "./shell";
import type { VerifyResult } from "./verify";
import type { LabFiles, LabRequest } from "./types";

type Payload = LabWorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

/**
 * Talks to the lab Worker, one message at a time. A watchdog restarts a Worker that stops
 * responding; the running dev server is lost with it and starts again on the next request.
 */
export class LabRunner {
  private worker: Worker | null = null;
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();

  exec(line: string, files: LabFiles, starting: LabFiles): Promise<ShellResult> {
    return this.call({ type: "exec", line, files, starting }, 60_000, (r) => (r.type === "exec" ? r.result : undefined));
  }

  request(files: LabFiles, req: LabRequest): Promise<DevResult> {
    return this.call({ type: "request", files, req }, 30_000, (r) => (r.type === "dev" ? r.result : undefined));
  }

  advance(files: LabFiles, ms: number): Promise<DevResult> {
    return this.call({ type: "advance", files, ms }, 30_000, (r) => (r.type === "dev" ? r.result : undefined));
  }

  status(files: LabFiles): Promise<DevResult> {
    return this.call({ type: "status", files }, 30_000, (r) => (r.type === "dev" ? r.result : undefined));
  }

  reset(): Promise<true> {
    return this.call({ type: "reset" }, 10_000, (r) => (r.type === "ok" ? true : undefined));
  }

  verify(starting: LabFiles, files: LabFiles, checksSource: string): Promise<VerifyResult> {
    return this.call({ type: "verify", starting, files, checksSource }, 180_000, (r) => (r.type === "verify" ? r.result : undefined));
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }

  private call<T>(payload: Payload, timeoutMs: number, pick: (r: LabWorkerResponse) => T | undefined): Promise<T> {
    const task = this.queue.then(() => this.send(payload, timeoutMs, pick));
    this.queue = task.catch(() => undefined);
    return task;
  }

  private send<T>(payload: Payload, timeoutMs: number, pick: (r: LabWorkerResponse) => T | undefined): Promise<T> {
    const worker = (this.worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "archmotive-lab" }));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
      const timer = setTimeout(() => {
        cleanup();
        this.dispose();
        reject(new RunnerUnavailableError("The lab runtime stopped responding and was restarted. Your changes are safe."));
      }, timeoutMs);
      const onMessage = (e: MessageEvent<LabWorkerResponse>) => {
        if (e.data.id !== id) return;
        cleanup();
        const value = pick(e.data);
        if (value !== undefined) resolve(value);
        else reject(new RunnerUnavailableError(`The lab runtime failed: ${e.data.type === "error" ? e.data.message : "unexpected reply"}`));
      };
      const onError = (e: ErrorEvent) => {
        cleanup();
        this.dispose();
        reject(new RunnerUnavailableError(`The lab runtime could not start: ${e.message || "unknown error"}`));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ ...payload, id } as LabWorkerRequest);
    });
  }
}
