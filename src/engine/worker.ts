/// <reference lib="webworker" />
// Dedicated Worker that hosts QuickJS. User code runs inside a QuickJS runtime here,
// never in the page's JavaScript context, and only sees the simulated `ctx` API.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { runScenario } from "./runner";
import type { BuiltScenario, ProjectFiles, RunTrace } from "./types";

export type WorkerRequest = { type: "run"; id: number; files: ProjectFiles; builts: BuiltScenario[] };
export type WorkerResponse =
  | { type: "result"; id: number; traces: RunTrace[] }
  | { type: "error"; id: number; message: string };

let modulePromise: Promise<QuickJSWASMModule> | null = null;
const getModule = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant));

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type !== "run") return;
  try {
    const qjs = await getModule();
    const traces = msg.builts.map((b) => runScenario(qjs, msg.files, b));
    (self as unknown as Worker).postMessage({ type: "result", id: msg.id, traces } satisfies WorkerResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      type: "error",
      id: msg.id,
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
