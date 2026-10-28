// The lab's "running server": one session that lives across requests from the Requests panel, the
// way a local dev server does. It restarts with a fresh world whenever the files change.
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { compileRepo } from "./process";
import { LabSession } from "./session";
import { LabCodeError, type LabDbChange, type LabEmail, type LabFiles, type LabLog, type LabRequest, type LabResponse } from "./types";
import { sha256 } from "./world";

export interface DevResult {
  response?: LabResponse;
  /** What happened since the previous call. */
  logs: LabLog[];
  changes: LabDbChange[];
  emails: LabEmail[];
  clock: number;
  /** The server (re)started for this call: the files changed or it was reset. */
  started: boolean;
  error?: string;
  tables?: { name: string; rows: Record<string, unknown>[] }[];
}

export class DevServer {
  private session: LabSession | null = null;
  private key = "";
  private seen = { logs: 0, changes: 0, emails: 0 };

  constructor(private readonly qjs: QuickJSWASMModule) {}

  private ensure(files: LabFiles): boolean {
    const key = sha256(JSON.stringify(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))));
    if (this.session && key === this.key) return false;
    this.reset();
    const s = new LabSession(this.qjs, files, compileRepo(files), { seed: 1 });
    this.session = s;
    this.key = key;
    s.boot();
    return true;
  }

  private collect(started: boolean, extra: Partial<DevResult> = {}): DevResult {
    const w = this.session!.world;
    const out: DevResult = {
      logs: w.logs.slice(this.seen.logs),
      changes: w.changes.slice(this.seen.changes),
      emails: w.emails.slice(this.seen.emails),
      clock: w.clock,
      started,
      tables: w.tableNames().map((name) => ({ name, rows: w.rows(name).slice(0, 200) })),
      ...extra,
    };
    this.seen = { logs: w.logs.length, changes: w.changes.length, emails: w.emails.length };
    return out;
  }

  private guard(files: LabFiles, fn: (s: LabSession) => Partial<DevResult>): DevResult {
    let started = false;
    try {
      started = this.ensure(files);
      return this.collect(started, fn(this.session!));
    } catch (e) {
      const message = e instanceof LabCodeError ? e.message : `The lab runtime failed: ${e instanceof Error ? e.message : String(e)}`;
      if (this.session) return this.collect(started, { error: message });
      return { logs: [], changes: [], emails: [], clock: 0, started, error: message };
    }
  }

  request(files: LabFiles, req: LabRequest): DevResult {
    return this.guard(files, (s) => ({ response: s.request(req) }));
  }

  /** Lets simulated time pass on the running server (workers, retries, scheduled jobs). */
  advance(files: LabFiles, ms: number): DevResult {
    return this.guard(files, (s) => (s.advance(ms), {}));
  }

  status(files: LabFiles): DevResult {
    return this.guard(files, () => ({}));
  }

  reset() {
    this.session?.dispose();
    this.session = null;
    this.key = "";
    this.seen = { logs: 0, changes: 0, emails: 0 };
  }
}
