/// <reference lib="webworker" />
// Dedicated worker for JavaScript and TypeScript katas: QuickJS with no host APIs, off the page's
// main thread. The client terminates it if a run overstays its deadline.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { runJsKata, type JsKataInput } from "./js";
import type { KataRun } from "./types";

export type KataWorkerRequest = { id: number; input: JsKataInput };
export type KataWorkerResponse = { id: number; run: KataRun } | { id: number; error: string };

let modulePromise: Promise<QuickJSWASMModule> | null = null;
const getModule = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant));

self.onmessage = async (e: MessageEvent<KataWorkerRequest>) => {
  const { id, input } = e.data;
  try {
    (self as unknown as Worker).postMessage({ id, run: runJsKata(await getModule(), input) } satisfies KataWorkerResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies KataWorkerResponse);
  }
};
