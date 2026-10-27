import type { WorkerRequest, WorkerResponse } from "./worker";
import type { ExerciseOutcome } from "./exercise";
import type { ExerciseCode } from "./judge";
import type { BuiltScenario, ProjectFiles, RunTrace } from "./types";

/** The Worker itself failed or stopped responding. Distinct from any result of user code. */
export class RunnerUnavailableError extends Error {}

/** The exercise's own logic failed, or needs a newer app. Never caused by the learner's code. */
export class ExerciseLogicError extends Error {
  constructor(
    message: string,
    readonly kind: "update" | "content",
  ) {
    super(message);
  }
}

/** The runner interface the UI depends on. A hosted runner can implement the same shape later. */
export interface ScenarioRunner {
  run(files: ProjectFiles, builts: BuiltScenario[]): Promise<RunTrace[]>;
  runExercise(files: ProjectFiles, code: ExerciseCode, seeds: number[]): Promise<ExerciseOutcome[]>;
  regrade(code: ExerciseCode, trace: RunTrace): Promise<ExerciseOutcome>;
}

type Payload =
  | { type: "run"; files: ProjectFiles; builts: BuiltScenario[] }
  | { type: "run-exercise"; files: ProjectFiles; code: ExerciseCode; seeds: number[] }
  | { type: "regrade"; code: ExerciseCode; trace: RunTrace };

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
    return this.enqueue({ type: "run", files, builts }, builts.length, (r) => (r.type === "result" ? r.traces : undefined));
  }

  runExercise(files: ProjectFiles, code: ExerciseCode, seeds: number[]): Promise<ExerciseOutcome[]> {
    return this.enqueue({ type: "run-exercise", files, code, seeds }, seeds.length, (r) => (r.type === "exercise-result" ? r.outcomes : undefined));
  }

  regrade(code: ExerciseCode, trace: RunTrace): Promise<ExerciseOutcome> {
    return this.enqueue({ type: "regrade", code, trace }, 1, (r) => (r.type === "exercise-result" ? r.outcomes[0] : undefined));
  }

  private enqueue<T>(payload: Payload, n: number, pick: (r: WorkerResponse) => T | undefined): Promise<T> {
    const task = this.queue.then(() => this.send(payload, n, pick));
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

  private send<T>(payload: Payload, n: number, pick: (r: WorkerResponse) => T | undefined): Promise<T> {
    const worker = (this.worker ??= this.spawn());
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
      const timer = setTimeout(() => {
        cleanup();
        this.recycle();
        reject(new RunnerUnavailableError("The runner stopped responding and was restarted. Your draft is safe."));
      }, this.watchdogMs(n));
      const onMessage = (e: MessageEvent<WorkerResponse>) => {
        if (e.data.id !== id) return;
        cleanup();
        const value = pick(e.data);
        if (value !== undefined) resolve(value);
        else if (e.data.type === "judge-error") reject(new ExerciseLogicError(e.data.message, e.data.kind));
        else {
          this.recycle();
          reject(new RunnerUnavailableError(`The runner failed: ${e.data.type === "error" ? e.data.message : "unexpected reply"}`));
        }
      };
      const onError = (e: ErrorEvent) => {
        cleanup();
        this.recycle();
        reject(new RunnerUnavailableError(`The runner could not start: ${e.message || "unknown error"}`));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ ...payload, id } as WorkerRequest);
    });
  }
}
