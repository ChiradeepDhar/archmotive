// Runs katas for the page. JavaScript and TypeScript run in a QuickJS worker; Python runs in
// Pyodide inside an isolated frame (public/runner/python.html, sandboxed with an opaque origin, so
// the learner's Python cannot read this site's storage, cookies or session, and its network is
// limited by the runner's own CSP). Both are terminated if they overstay their deadline.
import { PYTHON_HARNESS, toKataRun } from "./python";
import { KATA_LIMITS, type KataLanguage, type KataRun, type KataScenario } from "./types";
import type { KataWorkerRequest, KataWorkerResponse } from "./worker";

export interface KataInput {
  language: KataLanguage;
  source: string;
  className: string;
  scenarios: KataScenario[];
}

const failed = (language: KataLanguage, status: KataRun["status"], message: string): KataRun => ({ language, status, scenarios: [], output: "", message, wallMs: 0 });

class JsRunner {
  private worker: Worker | null = null;
  private nextId = 1;
  run(input: KataInput & { language: "typescript" | "javascript" }): Promise<KataRun> {
    const worker = (this.worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "archmotive-kata" }));
    const id = this.nextId++;
    return new Promise((resolve) => {
      // QuickJS stops itself at the deadline; this is the backstop if the worker itself hangs.
      const watchdog = window.setTimeout(() => {
        this.dispose();
        resolve(failed(input.language, "timeout", `Stopped after ${KATA_LIMITS.wallMs} ms. Look for a loop that never ends.`));
      }, KATA_LIMITS.wallMs + 4000);
      const onMessage = (e: MessageEvent<KataWorkerResponse>) => {
        if (e.data.id !== id) return;
        window.clearTimeout(watchdog);
        worker.removeEventListener("message", onMessage);
        resolve("run" in e.data ? e.data.run : failed(input.language, "platform_error", `The runner failed: ${e.data.error}`));
      };
      worker.addEventListener("message", onMessage);
      worker.postMessage({ id, input } satisfies KataWorkerRequest);
    });
  }
  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}

/** First use downloads Python (about 10 MB, then cached by the browser). */
class PythonRunner {
  private frame: HTMLIFrameElement | null = null;
  private ready: Promise<HTMLIFrameElement> | null = null;

  private ensure(): Promise<HTMLIFrameElement> {
    return (this.ready ??= new Promise((resolve, reject) => {
      const frame = document.createElement("iframe");
      frame.src = "/runner/python.html";
      // allow-scripts without allow-same-origin: an opaque origin, isolated from this site.
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("aria-hidden", "true");
      frame.title = "Python runner";
      frame.style.display = "none";
      const timer = window.setTimeout(() => {
        window.removeEventListener("message", onReady);
        reject(new Error("The Python runner did not start."));
      }, 20_000);
      const onReady = (e: MessageEvent) => {
        if (e.source !== frame.contentWindow || e.data?.type !== "runner-ready") return;
        window.clearTimeout(timer);
        window.removeEventListener("message", onReady);
        resolve(frame);
      };
      window.addEventListener("message", onReady);
      document.body.append(frame);
      this.frame = frame;
    }));
  }

  async run(input: KataInput): Promise<KataRun> {
    let frame: HTMLIFrameElement;
    try {
      frame = await this.ensure();
    } catch (e) {
      this.dispose();
      return failed("python", "platform_error", e instanceof Error ? e.message : String(e));
    }
    const nonce = crypto.randomUUID();
    return new Promise((resolve) => {
      // Loading Python the first time is not part of the run's deadline; the runner starts the
      // run's own timer once the interpreter is ready. This only catches a runner that never answers.
      const backstop = window.setTimeout(() => finish(failed("python", "platform_error", "The Python runner did not answer.")), 120_000);
      const onMessage = (e: MessageEvent) => {
        const m = e.data as { type?: string; nonce?: string; raw?: string; wallMs?: number; timeout?: boolean; error?: string };
        if (e.source !== frame.contentWindow || m?.type !== "result" || m.nonce !== nonce) return;
        if (m.timeout) finish(failed("python", "timeout", `Stopped after ${KATA_LIMITS.wallMs} ms. Look for a loop that never ends.`));
        else if (m.error) finish(failed("python", "platform_error", `The Python runner failed: ${m.error}`));
        else finish(toKataRun(m.raw ?? "{}", m.wallMs ?? 0));
      };
      const finish = (run: KataRun) => {
        window.clearTimeout(backstop);
        window.removeEventListener("message", onMessage);
        resolve(run);
      };
      window.addEventListener("message", onMessage);
      // The frame's origin is opaque ("null"), so there is no narrower target origin to name.
      frame.contentWindow?.postMessage(
        { type: "run", nonce, harness: PYTHON_HARNESS, source: input.source, className: input.className, scenarios: input.scenarios, timeoutMs: KATA_LIMITS.wallMs, outputLimit: KATA_LIMITS.outputChars },
        "*",
      );
    });
  }

  dispose() {
    this.frame?.remove();
    this.frame = null;
    this.ready = null;
  }
}

export class KataRunner {
  private js = new JsRunner();
  private python = new PythonRunner();
  run(input: KataInput): Promise<KataRun> {
    return input.language === "python" ? this.python.run(input) : this.js.run({ ...input, language: input.language });
  }
  dispose() {
    this.js.dispose();
    this.python.dispose();
  }
}
