// Guest-side bootstrap evaluated inside QuickJS before any user module.
// It turns the single host bridge into the documented `ctx` API, replaces
// nondeterministic sources (Math.random, Date) and provides a tiny module system.
// Anything here can be overwritten by user code; the source of truth stays on the host.

export function prelude(seed: number): string {
  return `
(function () {
  "use strict";
  const host = globalThis.__host;
  delete globalThis.__host;

  const call = (op, ...args) => {
    const r = JSON.parse(host(op, JSON.stringify(args)));
    if (!r.ok) {
      const e = new Error(r.error.message);
      e.name = "SimulatedServiceError";
      e.code = r.error.code;
      throw e;
    }
    return r.value;
  };

  const fmt = (args) => args.map((a) => {
    if (typeof a === "string") return a;
    try { return JSON.stringify(a); } catch (_) { return String(a); }
  }).join(" ");

  let s = ${seed >>> 0} | 0;
  Math.random = function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const RealDate = Date;
  function SimDate(...a) {
    if (!new.target) return new RealDate(call("clock.now")).toString();
    return a.length ? new RealDate(...a) : new RealDate(call("clock.now"));
  }
  SimDate.now = () => call("clock.now");
  SimDate.UTC = RealDate.UTC;
  SimDate.parse = RealDate.parse;
  SimDate.prototype = RealDate.prototype;
  globalThis.Date = SimDate;

  globalThis.console = Object.freeze({
    log: (...a) => call("log", "info", fmt(a)),
    info: (...a) => call("log", "info", fmt(a)),
    warn: (...a) => call("log", "warn", fmt(a)),
    error: (...a) => call("log", "error", fmt(a)),
  });

  const ctx = Object.freeze({
    db: Object.freeze({
      get: (table, id) => call("db.get", table, id),
      list: (table, where) => call("db.list", table, where === undefined ? null : where),
      put: (table, id, record) => call("db.put", table, id, record),
      delete: (table, id) => call("db.delete", table, id),
      transaction: (fn) => {
        call("db.begin");
        try {
          const out = fn();
          if (out && typeof out.then === "function") {
            throw new Error("db.transaction callbacks must be synchronous in the simulator.");
          }
          call("db.commit");
          return out;
        } catch (e) {
          call("db.rollback");
          throw e;
        }
      },
    }),
    email: Object.freeze({ send: (message) => call("email.send", message) }),
    ledger: Object.freeze({ post: (entry) => call("ledger.post", entry) }),
    payments: Object.freeze({ refund: (request) => call("payments.refund", request) }),
    cache: Object.freeze({
      get: (key) => call("cache.get", key),
      set: (key, value, ttlMs) => call("cache.set", key, value, ttlMs === undefined ? null : ttlMs),
      delete: (key) => call("cache.delete", key),
    }),
    clock: Object.freeze({ now: () => call("clock.now") }),
    ids: Object.freeze({ next: (prefix) => call("ids.next", prefix) }),
    log: (...a) => call("log", "info", fmt(a)),
  });

  const defs = Object.create(null);
  const loaded = Object.create(null);

  const resolve = (from, spec) => {
    if (typeof spec !== "string" || !(spec.startsWith("./") || spec.startsWith("../"))) {
      throw new Error('Cannot import "' + spec + '": packages are not available in the simulator. Import other project files with a relative path.');
    }
    const parts = from.split("/");
    parts.pop();
    for (const seg of spec.split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") parts.pop(); else parts.push(seg);
    }
    const base = parts.join("/");
    for (const candidate of [base, base + ".js", base + ".ts", base + "/index.js", base + "/index.ts"]) {
      if (defs[candidate]) return candidate;
    }
    throw new Error('Cannot find "' + spec + '" from ' + from);
  };

  const load = (path) => {
    if (loaded[path]) return loaded[path].exports;
    if (!defs[path]) throw new Error("Missing module " + path);
    const module = { exports: {} };
    loaded[path] = module;
    defs[path](module.exports, (spec) => load(resolve(path, spec)), module);
    return module.exports;
  };

  const serr = (e) => ({
    name: e && e.name ? String(e.name) : "Error",
    message: e && e.message !== undefined ? String(e.message) : String(e),
    code: e && e.code !== undefined ? String(e.code) : undefined,
    stack: e && e.stack ? String(e.stack).slice(0, 2000) : undefined,
  });

  let settled = null;

  globalThis.__define = (path, fn) => { defs[path] = fn; };

  globalThis.__preload = (path) => {
    try {
      const mod = load(path);
      const names = [];
      for (const k of Object.keys(mod)) if (typeof mod[k] === "function") names.push(k);
      return JSON.stringify({ ok: true, exports: names });
    } catch (e) {
      return JSON.stringify({ ok: false, error: serr(e) });
    }
  };

  globalThis.__invoke = (path, name, inputJson) => {
    settled = null;
    let out;
    try {
      const fn = load(path)[name];
      if (typeof fn !== "function") { settled = { status: "threw", error: { name: "TypeError", message: path + " no longer exports " + name } }; return; }
      out = fn(JSON.parse(inputJson), ctx);
    } catch (e) {
      settled = { status: "threw", error: serr(e) };
      return;
    }
    if (out && typeof out.then === "function") {
      out.then(
        (v) => { settled = { status: "ok", value: v === undefined ? null : v }; },
        (e) => { settled = { status: "threw", error: serr(e) }; },
      );
    } else {
      settled = { status: "ok", value: out === undefined ? null : out };
    }
  };

  globalThis.__settled = () => {
    if (settled === null) return JSON.stringify({ status: "threw", error: { name: "Error", message: "The handler returned a promise that never settled." } });
    try {
      return JSON.stringify(settled);
    } catch (_) {
      return JSON.stringify({ status: "invalid", error: { name: "TypeError", message: "The return value could not be converted to JSON (circular or unsupported value)." } });
    }
  };
})();
`;
}
