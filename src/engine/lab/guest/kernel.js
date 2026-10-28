// The lab runtime's kernel, evaluated inside QuickJS before any repository code. It turns the single
// host bridge into a small Node-like environment: CommonJS modules with Node resolution, simulated
// time (Date, timers), seeded randomness, console, and the task protocol the host uses to run
// requests, queue jobs, scripts and test files. The host owns all state; anything here can be
// overwritten by repository code without reaching the host's records.
(function () {
  "use strict";
  var host = globalThis.__host;
  delete globalThis.__host;
  var SEED = globalThis.__seed >>> 0;
  delete globalThis.__seed;

  function errorInfo(e) {
    if (e && typeof e === "object") {
      return { name: String(e.name || "Error"), message: String(e.message === undefined ? e : e.message), code: e.code === undefined ? undefined : String(e.code), stack: e.stack ? String(e.stack).slice(0, 4000) : undefined };
    }
    return { name: "Error", message: String(e) };
  }

  function call(op) {
    var args = Array.prototype.slice.call(arguments, 1);
    var r = JSON.parse(host(op, JSON.stringify(args)));
    if (!r.ok) {
      var e = new Error(r.error.message);
      e.name = r.error.name || "Error";
      if (r.error.code) e.code = r.error.code;
      throw e;
    }
    return r.value;
  }

  // ------------------------------------------------------------------ determinism
  var s = SEED | 0;
  Math.random = function () {
    s = (s + 0x6d2b79f5) | 0;
    var t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  var RealDate = Date;
  function SimDate() {
    var a = Array.prototype.slice.call(arguments);
    if (!new.target) return new RealDate(call("clock.now")).toString();
    if (a.length) return new (Function.prototype.bind.apply(RealDate, [null].concat(a)))();
    return new RealDate(call("clock.now"));
  }
  SimDate.now = function () { return call("clock.now"); };
  SimDate.UTC = RealDate.UTC;
  SimDate.parse = RealDate.parse;
  SimDate.prototype = RealDate.prototype;
  globalThis.Date = SimDate;

  function fmt(args) {
    return args.map(function (a) {
      if (typeof a === "string") return a;
      if (a instanceof Error) return a.stack || a.name + ": " + a.message;
      try { return JSON.stringify(a); } catch (_) { return String(a); }
    }).join(" ");
  }
  globalThis.console = {
    log: function () { call("log", "info", fmt(Array.prototype.slice.call(arguments))); },
    info: function () { call("log", "info", fmt(Array.prototype.slice.call(arguments))); },
    debug: function () { call("log", "info", fmt(Array.prototype.slice.call(arguments))); },
    warn: function () { call("log", "warn", fmt(Array.prototype.slice.call(arguments))); },
    error: function () { call("log", "error", fmt(Array.prototype.slice.call(arguments))); },
  };

  // ------------------------------------------------------------------ timers (simulated time)
  var timers = new Map();
  var nextTimer = 1;
  function addTimer(fn, ms, args, repeat) {
    if (typeof fn !== "function") throw new TypeError("Timer callback must be a function");
    var id = nextTimer++;
    var delay = Math.max(0, Number(ms) || 0);
    timers.set(id, { fn: fn, args: args, repeat: repeat ? Math.max(1, delay) : 0 });
    call("timer.set", id, delay, repeat ? Math.max(1, delay) : 0);
    return id;
  }
  function clearTimer(id) {
    if (timers.delete(id)) call("timer.clear", id);
  }
  globalThis.setTimeout = function (fn, ms) { return addTimer(fn, ms, Array.prototype.slice.call(arguments, 2), false); };
  globalThis.setInterval = function (fn, ms) { return addTimer(fn, ms, Array.prototype.slice.call(arguments, 2), true); };
  globalThis.setImmediate = function (fn) { return addTimer(fn, 0, Array.prototype.slice.call(arguments, 1), false); };
  globalThis.clearTimeout = clearTimer;
  globalThis.clearInterval = clearTimer;
  globalThis.clearImmediate = clearTimer;
  if (typeof globalThis.queueMicrotask !== "function") globalThis.queueMicrotask = function (fn) { Promise.resolve().then(fn); };

  // ------------------------------------------------------------------ modules
  var defs = Object.create(null);
  var builtins = Object.create(null);
  var cache = Object.create(null);
  globalThis.__define = function (path, fn) { defs[path] = fn; };
  globalThis.__json = function (path, text) { defs[path] = function (exports, require, module) { module.exports = JSON.parse(text); }; };
  globalThis.__builtin = function (name, fn) { builtins[name] = fn; };

  function dirname(p) { var i = p.lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); }
  function normalise(p) {
    var out = [];
    p.split("/").forEach(function (part) {
      if (!part || part === ".") return;
      if (part === "..") out.pop();
      else out.push(part);
    });
    return out.join("/");
  }
  function moduleError(message) {
    var e = new Error(message);
    e.code = "MODULE_NOT_FOUND";
    return e;
  }
  function resolve(from, spec) {
    var bare = spec.indexOf("node:") === 0 ? spec.slice(5) : spec;
    if (builtins[spec]) return "builtin:" + spec;
    if (builtins["node:" + bare]) return "builtin:node:" + bare;
    if (spec[0] !== "." && spec[0] !== "/") {
      throw moduleError('Package "' + spec + '" isn\'t available in the lab runtime. Repositories can use @lab/* and Node built-ins (assert, events, crypto, util).');
    }
    var base = normalise(spec[0] === "/" ? spec : dirname(from) + "/" + spec);
    var stripped = base.replace(/\.(js|mjs|cjs)$/, "");
    var candidates = [base, stripped + ".ts", stripped + ".js", base + ".json", base + "/index.ts", base + "/index.js"];
    for (var i = 0; i < candidates.length; i++) if (defs[candidates[i]]) return candidates[i];
    throw moduleError("Cannot find module '" + spec + "' from '" + (from || "the entry point") + "'");
  }
  function load(id) {
    if (cache[id]) return cache[id].exports;
    var module = { exports: {}, id: id };
    cache[id] = module;
    var fn = id.indexOf("builtin:") === 0 ? builtins[id.slice(8)] : defs[id];
    if (!fn) throw moduleError("Cannot find module '" + id + "'");
    var from = id.indexOf("builtin:") === 0 ? "" : id;
    try {
      fn(module.exports, function (spec) { return load(resolve(from, spec)); }, module);
    } catch (e) {
      delete cache[id];
      throw e;
    }
    return module.exports;
  }

  // ------------------------------------------------------------------ tasks
  function report(id, run) {
    var p;
    try { p = Promise.resolve(run()); } catch (e) { p = Promise.reject(e); }
    p.then(
      function (v) { call("task.done", id, true, v === undefined ? null : v); },
      function (e) { call("task.done", id, false, errorInfo(e)); }
    );
  }

  var services = Object.create(null);
  var workers = Object.create(null);

  globalThis.__lab = {
    call: call,
    errorInfo: errorInfo,
    load: function (path) { return load(resolve("", path[0] === "/" ? path : "/" + path)); },
    services: services,
    workers: workers,
    boot: function (id, entries) {
      report(id, async function () {
        for (var i = 0; i < entries.length; i++) {
          var m = load(resolve("", "/" + entries[i]));
          var start = typeof m.start === "function" ? m.start : typeof m.default === "function" ? m.default : null;
          if (start) await start();
        }
        return Object.keys(services);
      });
    },
    dispatch: function (id, service, req) {
      report(id, function () {
        var handler = services[service];
        if (!handler) throw new Error('No service named "' + service + '" is running. Start it with serve(app, "' + service + '").');
        return handler(req);
      });
    },
    deliver: function (id, queue, msg) {
      report(id, function () {
        var w = workers[queue];
        if (!w) throw new Error('No worker processes "' + queue + '"');
        return w(msg.payload, { id: msg.id, attempt: msg.attempt, queue: queue, key: msg.key });
      });
    },
    fire: function (timerId) {
      var t = timers.get(timerId);
      if (!t) return;
      if (!t.repeat) timers.delete(timerId);
      try {
        var r = t.fn.apply(null, t.args);
        if (r && typeof r.then === "function") r.then(null, function (e) { call("log", "error", "Unhandled error in timer: " + fmt([e])); });
      } catch (e) {
        call("log", "error", "Unhandled error in timer: " + fmt([e]));
      }
    },
    tests: function (id, path, filter) {
      report(id, async function () {
        load(resolve("", "/" + path));
        if (typeof globalThis.__lab.runTests !== "function") throw new Error(path + " does not import @lab/test");
        return globalThis.__lab.runTests(filter || "");
      });
    },
    run: function (id, path, exportName, args) {
      report(id, function () {
        var m = load(resolve("", "/" + path));
        var fn = exportName && typeof m[exportName] === "function" ? m[exportName] : typeof m.main === "function" ? m.main : typeof m.default === "function" ? m.default : null;
        return fn ? fn.apply(null, args || []) : null;
      });
    },
  };
})();
