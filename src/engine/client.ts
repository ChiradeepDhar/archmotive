import type { WorkerRequest, WorkerResponse } from "./worker";
import type { BuiltScenario, ProjectFiles, RunTrace } from "./types";

/** The Worker itself failed or stopped responding. Distinct from any result of user code. */
export class RunnerUnavailableError extends Error {}

/** The runner interface the UI depends on. A hosted runner can implement the same shape later. */
export interface ScenarioRunner {
  run(files: ProjectFiles, builts: BuiltScenario[]): Promise<RunTrace[]>;
}

/**
 * Runs scenarios in a dedicated Worker. A watchdog terminates a Worker that stops
 * responding (for example a WebAssembly hang) and a fresh one is created on the next run.
 */
export class WorkerRunner implements ScenarioRunner {
  private worker: Worker | null = null;
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private watchdogMs = (n: number) => 8000 + n * 4000) {}

  run(files: ProjectFiles, builts: BuiltScenario[]): Promise<RunTrace[]> {
    const task = this.queue.then(() => this.runNow(files, builts));
    this.queue = task.catch(() => undefined);
    return task;
  }

  private spawn(): Worker {
    return new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "aftermerge-runner" });
  }

  private recycle() {
    this.worker?.terminate();
    this.worker = null;
  }

  private runNow(files: ProjectFiles, builts: BuiltScenario[]): Promise<RunTrace[]> {
    const worker = (this.worker ??= this.spawn());
    const id = this.nextId++;
    return new Promise<RunTrace[]>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
      const timer = setTimeout(() => {
        cleanup();
        this.recycle();
        reject(new RunnerUnavailableError("The runner stopped responding and was restarted. Your draft is safe."));
      }, this.watchdogMs(builts.length));
      const onMessage = (e: MessageEvent<WorkerResponse>) => {
        if (e.data.id !== id) return;
        cleanup();
        if (e.data.type === "result") resolve(e.data.traces);
        else {
          this.recycle();
          reject(new RunnerUnavailableError(`The runner failed: ${e.data.message}`));
        }
      };
      const onError = (e: ErrorEvent) => {
        cleanup();
        this.recycle();
        reject(new RunnerUnavailableError(`The runner could not start: ${e.message || "unknown error"}`));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ type: "run", id, files, builts } satisfies WorkerRequest);
    });
  }
}
