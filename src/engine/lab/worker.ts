/// <reference lib="webworker" />
// Dedicated Worker for repository labs. Repository code, its tests and the lab's checks all run
// in QuickJS runtimes here, never in the page. The worker keeps one running dev server for the
// Requests panel between messages.
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { DevServer, type DevResult } from "./dev";
import { runCommand, type ShellResult } from "./shell";
import { verifyLab, type VerifyResult } from "./verify";
import type { LabFiles, LabRequest } from "./types";

export type LabWorkerRequest =
  | { type: "exec"; id: number; line: string; files: LabFiles; starting: LabFiles }
  | { type: "request"; id: number; files: LabFiles; req: LabRequest }
  | { type: "advance"; id: number; files: LabFiles; ms: number }
  | { type: "status"; id: number; files: LabFiles }
  | { type: "reset"; id: number }
  | { type: "verify"; id: number; starting: LabFiles; files: LabFiles; checksSource: string };

export type LabWorkerResponse =
  | { type: "exec"; id: number; result: ShellResult }
  | { type: "dev"; id: number; result: DevResult }
  | { type: "verify"; id: number; result: VerifyResult }
  | { type: "ok"; id: number }
  | { type: "error"; id: number; message: string };

let modulePromise: Promise<QuickJSWASMModule> | null = null;
const getModule = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant));
let dev: DevServer | null = null;

const reply = (msg: LabWorkerResponse) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<LabWorkerRequest>) => {
  const msg = e.data;
  try {
    const qjs = await getModule();
    dev ??= new DevServer(qjs);
    switch (msg.type) {
      case "exec":
        return reply({ type: "exec", id: msg.id, result: runCommand(qjs, msg.line, { files: msg.files, starting: msg.starting }) });
      case "request":
        return reply({ type: "dev", id: msg.id, result: dev.request(msg.files, msg.req) });
      case "advance":
        return reply({ type: "dev", id: msg.id, result: dev.advance(msg.files, msg.ms) });
      case "status":
        return reply({ type: "dev", id: msg.id, result: dev.status(msg.files) });
      case "reset":
        dev.reset();
        return reply({ type: "ok", id: msg.id });
      case "verify":
        return reply({ type: "verify", id: msg.id, result: verifyLab(qjs, { starting: msg.starting, files: msg.files, checksSource: msg.checksSource }) });
    }
  } catch (err) {
    reply({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
