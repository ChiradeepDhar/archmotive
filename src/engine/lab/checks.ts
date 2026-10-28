// Protected checks for repository labs run in their own QuickJS runtime, apart from the
// repository's: they drive the service from outside (requests, time, provider events, restarts)
// and read only host-owned records. The repository's code cannot reach them or their verdicts.
import type { QuickJSContext, QuickJSRuntime, QuickJSWASMModule } from "quickjs-emscripten-core";
import type { LabSession } from "./session";
import { LabCodeError, LAB_RUNTIME_VERSION } from "./types";

export type CheckKind = "reproducer" | "regression" | "variant";

export interface CheckMeta {
  id: string;
  title: string;
  kind: CheckKind;
  /** What the check proves, shown with the result. */
  description?: string;
}

export interface ChecksMeta {
  runtime: number;
  baseSeed: number;
  variantSeeds: number[];
  checks: CheckMeta[];
}

export interface CheckOutcome {
  id: string;
  title: string;
  kind: CheckKind;
  seed: number;
  status: "passed" | "failed";
  message?: string;
  notes: string[];
}

/** The checks themselves are broken or too new: never the learner's fault. */
export class ChecksError extends Error {
  constructor(
    message: string,
    readonly kind: "update" | "content" = "content",
  ) {
    super(message);
  }
}

const KERNEL = `
(function () {
  "use strict";
  var host = globalThis.__check; delete globalThis.__check;
  function call(op) {
    var r = JSON.parse(host(op, JSON.stringify(Array.prototype.slice.call(arguments, 1))));
    if (!r.ok) { var e = new Error(r.error.message); e.name = r.error.name; e.kind = r.error.kind; throw e; }
    return r.value;
  }
  function CheckFailure(message) { var e = new Error(message); e.name = "CheckFailure"; return e; }
  var show = function (v) { try { return JSON.stringify(v); } catch (_) { return String(v); } };
  var notes = [];
  var lab = {
    get seed() { return call("seed"); },
    random: function () { return call("random"); },
    pick: function (list) { return list[Math.floor(call("random") * list.length)]; },
    request: function (method, path, body, opts) { return call("request", { method: method, path: path, body: body === undefined ? null : body, headers: (opts && opts.headers) || {}, service: opts && opts.service }); },
    concurrent: function (reqs) { return call("concurrent", reqs.map(function (r) { return Array.isArray(r) ? { method: r[0], path: r[1], body: r[2] === undefined ? null : r[2] } : r; })); },
    advance: function (ms) { call("advance", ms); },
    drain: function (opts) { call("drain", opts || {}); },
    restart: function () { call("restart"); },
    now: function () { return call("now"); },
    rows: function (table, where) { return call("rows", table, where || null); },
    row: function (table, id) { return call("row", table, String(id)); },
    insert: function (table, row) { return call("insert", table, row); },
    emails: function (filter) { return call("emails", filter || null); },
    logs: function () { return call("logs"); },
    configure: function (cfg) { call("configure", cfg || {}); },
    provider: {
      pay: function (intentId) { return call("provider.pay", intentId); },
      fail: function (intentId) { return call("provider.fail", intentId); },
      redeliver: function (eventId) { call("provider.redeliver", eventId); },
      intents: function () { return call("provider.intents"); },
      events: function () { return call("provider.events"); },
      deliveries: function (eventId) { return call("provider.deliveries", eventId || null); },
    },
    note: function (text) { notes.push(String(text)); },
    expect: function (cond, message) { if (!cond) throw CheckFailure(message); },
    equal: function (actual, expected, message) {
      if (show(actual) !== show(expected)) throw CheckFailure(message + " (expected " + show(expected) + ", got " + show(actual) + ")");
    },
    fail: function (message) { throw CheckFailure(message); },
  };
  var defs = Object.create(null);
  var cache = Object.create(null);
  defs["@lab/check"] = function (exports) { exports.defineChecks = function (d) { return d; }; };
  function load(name) {
    if (cache[name]) return cache[name].exports;
    var m = { exports: {} };
    cache[name] = m;
    if (!defs[name]) throw new Error("Checks may only require @lab/check, not " + name);
    defs[name](m.exports, load, m);
    return m.exports;
  }
  globalThis.__module = function (fn) { defs["@checks"] = fn; };
  globalThis.__checks = {
    meta: function () {
      var d = load("@checks");
      d = d && d.default ? d.default : d;
      return JSON.stringify({
        runtime: d.runtime || 1,
        baseSeed: d.baseSeed || 1,
        variantSeeds: d.variantSeeds || [],
        checks: (d.checks || []).map(function (c) { return { id: c.id, title: c.title, kind: c.kind, description: c.description }; }),
      });
    },
    run: function (id) {
      var d = load("@checks");
      d = d && d.default ? d.default : d;
      var c = (d.checks || []).filter(function (x) { return x.id === id; })[0];
      notes = [];
      try {
        c.run(lab);
        return JSON.stringify({ status: "passed", notes: notes });
      } catch (e) {
        if (e && e.name === "CheckFailure") return JSON.stringify({ status: "failed", message: e.message, notes: notes });
        if (e && e.kind === "code") return JSON.stringify({ status: "failed", message: e.message, notes: notes });
        return JSON.stringify({ status: "error", message: (e && e.message) || String(e), notes: notes });
      }
    },
  };
})();
`;

export class LabChecks {
  private constructor(
    private readonly rt: QuickJSRuntime,
    private readonly vm: QuickJSContext,
    private session: LabSession | null,
    private rng: () => number,
  ) {}

  static open(qjs: QuickJSWASMModule, source: string): LabChecks {
    const rt = qjs.newRuntime();
    rt.setMemoryLimit(64 * 1024 * 1024);
    rt.setMaxStackSize(1024 * 1024);
    const vm = rt.newContext();
    const checks = new LabChecks(rt, vm, null, () => 0);
    const host = vm.newFunction("__check", (opH, argsH) => vm.newString(checks.handle(vm.getString(opH), vm.getString(argsH))));
    vm.setProp(vm.global, "__check", host);
    host.dispose();
    checks.eval(KERNEL, "lab:checks");
    checks.eval(`__module(function (exports, require, module) {${source}\n});`, "lab:checks-module");
    const meta = checks.meta();
    if (meta.runtime > LAB_RUNTIME_VERSION) throw new ChecksError("This lab needs a newer version of Archmotive. Reload the page to update.", "update");
    return checks;
  }

  private eval(code: string, filename: string): string {
    const r = this.vm.evalCode(code, filename, { type: "global" });
    if (r.error) {
      const e = this.vm.dump(r.error) as { message?: string };
      r.error.dispose();
      throw new ChecksError(`The lab's checks failed to load: ${e?.message ?? e}`);
    }
    const v = this.vm.dump(r.value);
    r.value.dispose();
    return String(v);
  }

  meta(): ChecksMeta {
    return JSON.parse(this.eval("__checks.meta()", "lab:checks")) as ChecksMeta;
  }

  /** Runs one check against a started session. */
  run(check: CheckMeta, seed: number, session: LabSession): CheckOutcome {
    this.session = session;
    let s = seed >>> 0 || 1;
    this.rng = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    try {
      const r = JSON.parse(this.eval(`__checks.run(${JSON.stringify(check.id)})`, "lab:checks")) as { status: "passed" | "failed" | "error"; message?: string; notes: string[] };
      if (r.status === "error") throw new ChecksError(`Check "${check.title}" is broken: ${r.message}`);
      return { id: check.id, title: check.title, kind: check.kind, seed, status: r.status, message: r.message, notes: r.notes };
    } finally {
      this.session = null;
    }
  }

  dispose() {
    try {
      this.vm.dispose();
      this.rt.dispose();
    } catch {
      // nothing to recover
    }
  }

  private handle(op: string, argsJson: string): string {
    try {
      return JSON.stringify({ ok: true, value: this.op(op, JSON.parse(argsJson) as unknown[]) ?? null });
    } catch (e) {
      // A problem in the repository (stuck, too slow, crashed on start) fails the check, with its message.
      const kind = e instanceof LabCodeError ? "code" : "host";
      return JSON.stringify({ ok: false, error: { name: e instanceof Error ? e.name : "Error", message: e instanceof Error ? e.message : String(e), kind } });
    }
  }

  private op(op: string, a: unknown[]): unknown {
    const s = this.session;
    if (!s) throw new Error("No session");
    const w = s.world;
    switch (op) {
      case "seed":
        return w.seed;
      case "random":
        return this.rng();
      case "now":
        return w.clock;
      case "request":
        return s.request(a[0] as never);
      case "concurrent":
        return s.concurrent(a[0] as never);
      case "advance":
        s.advance(Number(a[0]));
        return null;
      case "drain":
        s.drain((a[0] ?? {}) as never);
        return null;
      case "restart":
        s.restart();
        return null;
      case "rows":
        return w.rows(String(a[0]), (a[1] ?? null) as never);
      case "row":
        return w.get(String(a[0]), String(a[1]), null);
      case "insert":
        return w.insert(String(a[0]), a[1] as never, null);
      case "emails": {
        const f = (a[0] ?? null) as Record<string, unknown> | null;
        return w.emails.filter((e) => !f || Object.entries(f).every(([k, v]) => Object.is((e as unknown as Record<string, unknown>)[k], v)));
      }
      case "logs":
        return w.logs;
      case "configure": {
        const c = (a[0] ?? {}) as Record<string, number | boolean>;
        if (c.emailLatencyMs !== undefined) w.config.__emailLatencyMs = Number(c.emailLatencyMs);
        if (c.providerLatencyMs !== undefined) w.config.__providerLatencyMs = Number(c.providerLatencyMs);
        if (c.emailFailures !== undefined) w.emailFailures = Number(c.emailFailures);
        if (c.webhookTimeoutMs !== undefined) w.provider.webhookTimeoutMs = Number(c.webhookTimeoutMs);
        if (c.webhookDelayMs !== undefined) w.provider.webhookDelayMs = Number(c.webhookDelayMs);
        if (c.duplicateDeliveries !== undefined) w.provider.duplicateDeliveries = !!c.duplicateDeliveries;
        return null;
      }
      case "provider.pay":
        return w.settle(String(a[0]), "succeeded");
      case "provider.fail":
        return w.settle(String(a[0]), "failed");
      case "provider.redeliver": {
        const id = String(a[0]);
        w.schedule(id, 1 + w.deliveries.filter((d) => d.eventId === id).length, w.clock);
        return null;
      }
      case "provider.intents":
        return [...w.intents.values()];
      case "provider.events":
        return [...w.events.values()];
      case "provider.deliveries":
        return w.deliveries.filter((d) => !a[0] || d.eventId === a[0]);
      default:
        throw new Error(`Unknown check operation ${op}`);
    }
  }
}
