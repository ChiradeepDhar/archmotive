// The platform a lab repository runs on, as built-in modules: @lab/* stand in for the HTTP framework,
// database, queue, email and payment provider a real service would use, and node:* cover the small
// part of Node the repositories need. Every effect goes to the host, which owns the records the
// checks read. Evaluated inside QuickJS after the kernel.
(function () {
  "use strict";
  var lab = globalThis.__lab;
  var call = lab.call;
  var def = globalThis.__builtin;
  var yieldValue = function (v) { return Promise.resolve().then(function () { return v; }); };
  var op = function () {
    try { return yieldValue(call.apply(null, arguments)); } catch (e) { return Promise.reject(e); }
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // ---------------------------------------------------------------- @lab/clock, @lab/log, @lab/config
  def("@lab/clock", function (exports) {
    exports.now = function () { return call("clock.now"); };
    exports.isoNow = function () { return new Date(call("clock.now")).toISOString(); };
    exports.sleep = sleep;
  });

  def("@lab/log", function (exports) {
    var line = function (level) {
      return function (message, fields) { call("log", level, fields === undefined ? String(message) : String(message) + " " + JSON.stringify(fields)); };
    };
    exports.log = { info: line("info"), warn: line("warn"), error: line("error"), debug: line("info") };
  });

  def("@lab/config", function (exports) {
    exports.config = function (name, fallback) {
      var v = call("config.get", name);
      return v === null || v === undefined ? fallback : v;
    };
  });

  // ---------------------------------------------------------------- @lab/http
  def("@lab/http", function (exports) {
    function HttpError(status, message, code) {
      var e = new Error(message);
      Object.setPrototypeOf(e, HttpError.prototype);
      e.name = "HttpError";
      e.status = status;
      e.code = code || (status === 404 ? "not_found" : status === 409 ? "conflict" : status === 400 ? "invalid_request" : "error");
      return e;
    }
    HttpError.prototype = Object.create(Error.prototype);
    HttpError.prototype.constructor = HttpError;

    var RESPONSE = "__labResponse";
    function json(body, status, headers) { var r = { status: status || 200, body: body === undefined ? null : body, headers: headers || {} }; r[RESPONSE] = true; return r; }

    function compile(path) {
      var keys = [];
      var source = "^" + path.replace(/\/+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\:/g, ":").replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, function (_, k) { keys.push(k); return "([^/]+)"; }) + "/?$";
      return { re: new RegExp(source), keys: keys };
    }

    function createApp() {
      var routes = [];
      var middleware = [];
      var errorHandler = null;
      var app = {};
      ["get", "post", "put", "patch", "delete"].forEach(function (m) {
        app[m] = function (path, handler) {
          var c = compile(path);
          routes.push({ method: m.toUpperCase(), path: path, re: c.re, keys: c.keys, handler: handler });
          return app;
        };
      });
      app.use = function (fn) { middleware.push(fn); return app; };
      app.onError = function (fn) { errorHandler = fn; return app; };
      app.routes = function () { return routes.map(function (r) { return r.method + " " + r.path; }); };
      app.handle = async function (raw) {
        var url = String(raw.path || "/");
        var q = url.indexOf("?");
        var query = {};
        if (q >= 0) url.slice(q + 1).split("&").forEach(function (kv) { if (!kv) return; var i = kv.indexOf("="); query[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = i < 0 ? "" : decodeURIComponent(kv.slice(i + 1)); });
        var path = q >= 0 ? url.slice(0, q) : url;
        var headers = {};
        Object.keys(raw.headers || {}).forEach(function (k) { headers[k.toLowerCase()] = String(raw.headers[k]); });
        var req = { method: String(raw.method || "GET").toUpperCase(), path: path, query: query, headers: headers, body: raw.body === undefined ? null : raw.body, params: {} };
        var toResponse = function (v) { return v && v[RESPONSE] ? { status: v.status, body: v.body, headers: v.headers } : { status: v === undefined || v === null ? 204 : 200, body: v === undefined ? null : v, headers: {} }; };
        try {
          var route = null;
          var allowed = false;
          for (var i = 0; i < routes.length && !route; i++) {
            var m = routes[i].re.exec(path);
            if (!m) continue;
            allowed = true;
            if (routes[i].method !== req.method) continue;
            route = routes[i];
            route.keys.forEach(function (k, j) { req.params[k] = decodeURIComponent(m[j + 1]); });
          }
          if (!route) throw HttpError(allowed ? 405 : 404, allowed ? "Method not allowed" : "No route for " + req.method + " " + path);
          var index = -1;
          var next = function () {
            index++;
            if (index < middleware.length) return Promise.resolve(middleware[index](req, next));
            return Promise.resolve(route.handler(req));
          };
          return toResponse(await next());
        } catch (e) {
          if (errorHandler) {
            try { return toResponse(await errorHandler(e, req)); } catch (e2) { e = e2; }
          }
          if (e && e.name === "HttpError") return { status: e.status, body: { error: e.code, message: e.message }, headers: {} };
          console.error("Unhandled error in " + req.method + " " + path + ": " + (e && e.message !== undefined ? (e.name || "Error") + ": " + e.message + (e.code ? " (" + e.code + ")" : "") + (e.stack ? "\n" + e.stack : "") : String(e)));
          return { status: 500, body: { error: "internal", message: "Internal server error" }, headers: {} };
        }
      };
      return app;
    }

    exports.createApp = createApp;
    exports.HttpError = HttpError;
    exports.json = json;
    exports.created = function (body) { return json(body, 201); };
    exports.accepted = function (body) { return json(body, 202); };
    exports.noContent = function () { return json(null, 204); };
    exports.serve = function (app, name) { lab.services[name || "api"] = function (req) { return app.handle(req); }; };
  });

  // ---------------------------------------------------------------- @lab/db
  def("@lab/db", function (exports) {
    function api(tx) {
      return {
        insert: function (table, row) { return op("db.insert", table, row, tx); },
        get: function (table, id) { return op("db.get", table, String(id), tx); },
        find: function (table, where, opts) { return op("db.find", table, where || null, opts || null, tx); },
        findOne: function (table, where) { return op("db.find", table, where || null, { limit: 1 }, tx).then(function (rows) { return rows[0] || null; }); },
        update: function (table, id, patch, opts) { return op("db.update", table, String(id), patch, opts || null, tx); },
        delete: function (table, id, opts) { return op("db.delete", table, String(id), opts || null, tx); },
        count: function (table, where) { return op("db.count", table, where || null, tx); },
      };
    }
    var db = api(null);
    db.defineTable = function (name, opts) { call("db.define", name, opts || {}); };
    db.transaction = async function (fn) {
      var id = call("db.begin");
      try {
        var result = await fn(api(id));
        call("db.commit", id);
        await yieldValue(null);
        return result;
      } catch (e) {
        try { call("db.rollback", id); } catch (_) {}
        throw e;
      }
    };
    exports.db = db;
    exports.isUniqueViolation = function (e) { return !!e && e.code === "23505"; };
    exports.isSerializationFailure = function (e) { return !!e && e.code === "40001"; };
  });

  // ---------------------------------------------------------------- @lab/queue
  def("@lab/queue", function (exports) {
    exports.queue = {
      send: function (name, payload, opts) { return op("queue.send", name, payload === undefined ? null : payload, opts || null); },
      process: function (name, handler, opts) {
        if (typeof handler !== "function") throw new TypeError("queue.process needs a handler function");
        lab.workers[name] = handler;
        call("queue.process", name, opts || {});
      },
      stats: function (name) { return call("queue.stats", name); },
    };
  });

  // ---------------------------------------------------------------- @lab/email, @lab/payments
  def("@lab/email", function (exports) {
    exports.email = {
      send: async function (message) {
        await sleep(call("config.get", "__emailLatencyMs") || 150);
        return call("email.send", message);
      },
    };
  });

  def("@lab/payments", function (exports) {
    var latency = function () { return sleep(call("config.get", "__providerLatencyMs") || 300); };
    exports.payments = {
      createIntent: async function (input) { await latency(); return call("payments.createIntent", input); },
      getIntent: async function (id) { await latency(); return call("payments.getIntent", id); },
      cancelIntent: async function (id) { await latency(); return call("payments.cancelIntent", id); },
      refund: async function (intentId, input) { await latency(); return call("payments.refund", intentId, input || {}); },
      verifySignature: function (headers, body) { return call("payments.verify", headers || {}, body); },
    };
  });

  // ---------------------------------------------------------------- @lab/testing (test files only)
  def("@lab/testing", function (exports) {
    function client(service) {
      var send = function (method, path, body, opts) {
        var handler = lab.services[service || "api"];
        if (!handler) return Promise.reject(new Error('No service named "' + (service || "api") + '" is running'));
        return handler({ method: method, path: path, body: body === undefined ? null : body, headers: (opts && opts.headers) || {} });
      };
      return {
        get: function (path, opts) { return send("GET", path, null, opts); },
        post: function (path, body, opts) { return send("POST", path, body, opts); },
        put: function (path, body, opts) { return send("PUT", path, body, opts); },
        patch: function (path, body, opts) { return send("PATCH", path, body, opts); },
        delete: function (path, opts) { return send("DELETE", path, null, opts); },
      };
    }
    exports.api = client("api");
    exports.service = client;
    exports.world = {
      advance: sleep,
      drain: async function (opts) {
        var maxMs = (opts && opts.maxMs) || 600000;
        var settle = (opts && opts.settleMs) === undefined ? 10000 : opts.settleMs;
        var end = call("clock.now") + maxMs;
        while (call("world.pending") > 0) {
          if (call("clock.now") >= end) throw new Error("world.drain(): work was still pending after " + maxMs + " ms of simulated time");
          await sleep(Math.max(1, call("world.nextEventIn") || 1000));
        }
        if (settle) await sleep(settle);
      },
      now: function () { return call("clock.now"); },
    };
    exports.fixtures = {
      insert: function (table, row) { return call("world.insert", table, row); },
      rows: function (table, where) { return call("world.rows", table, where || null); },
      row: function (table, id) { return call("world.row", table, String(id)); },
    };
    exports.emails = function (filter) { return call("world.emails", filter || null); };
    exports.provider = {
      pay: function (intentId) { return call("provider.pay", intentId, null); },
      fail: function (intentId) { return call("provider.fail", intentId); },
      redeliver: function (eventId) { return call("provider.redeliver", eventId); },
      intents: function () { return call("provider.intents"); },
      deliveries: function (eventId) { return call("provider.deliveries", eventId || null); },
    };
  });

  // ---------------------------------------------------------------- @lab/test
  def("@lab/test", function (exports) {
    var root = { name: "", tests: [], children: [], before: [], after: [], beforeEach: [], afterEach: [], parent: null };
    var current = root;
    lab.testRoot = function () { return root; };
    exports.describe = function (name, fn) {
      var suite = { name: String(name), tests: [], children: [], before: [], after: [], beforeEach: [], afterEach: [], parent: current };
      current.children.push(suite);
      var prev = current;
      current = suite;
      try { fn(); } finally { current = prev; }
    };
    var add = function (mode) {
      return function (name, fn) { current.tests.push({ name: String(name), fn: fn, mode: mode }); };
    };
    exports.it = add("run");
    exports.test = exports.it;
    exports.it.skip = add("skip");
    exports.it.only = add("only");
    exports.it.todo = function (name) { current.tests.push({ name: String(name), fn: null, mode: "todo" }); };
    exports.test.skip = exports.it.skip;
    exports.test.only = exports.it.only;
    exports.test.todo = exports.it.todo;
    exports.beforeAll = function (fn) { current.before.push(fn); };
    exports.afterAll = function (fn) { current.after.push(fn); };
    exports.beforeEach = function (fn) { current.beforeEach.push(fn); };
    exports.afterEach = function (fn) { current.afterEach.push(fn); };

    // ---- expect
    var show = function (v) {
      if (typeof v === "string") return JSON.stringify(v);
      if (v === undefined) return "undefined";
      if (typeof v === "function") return "[Function]";
      if (v instanceof Error) return v.name + ": " + v.message;
      try { var s = JSON.stringify(v); return s.length > 300 ? s.slice(0, 300) + "…" : s; } catch (_) { return String(v); }
    };
    var equal = function (a, b, strict) {
      if (Object.is(a, b)) return true;
      if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
      if (Array.isArray(a) !== Array.isArray(b)) return false;
      var ka = Object.keys(a).filter(function (k) { return strict || a[k] !== undefined; });
      var kb = Object.keys(b).filter(function (k) { return strict || b[k] !== undefined; });
      if (ka.length !== kb.length) return false;
      return ka.every(function (k) { return Object.prototype.hasOwnProperty.call(b, k) && equal(a[k], b[k], strict); });
    };
    var matches = function (actual, expected) {
      if (expected && typeof expected === "object" && !Array.isArray(expected)) {
        if (!actual || typeof actual !== "object") return false;
        return Object.keys(expected).every(function (k) { return matches(actual[k], expected[k]); });
      }
      if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every(function (e, i) { return matches(actual[i], e); });
      return equal(actual, expected, false);
    };
    function AssertionError(message) { var e = new Error(message); e.name = "AssertionError"; return e; }
    function build(actual, negate) {
      var check = function (pass, message) {
        if (negate ? pass : !pass) throw AssertionError((negate ? "expected not: " : "") + message);
      };
      var m = {
        toBe: function (e) { check(Object.is(actual, e), "expected " + show(actual) + " to be " + show(e)); },
        toEqual: function (e) { check(equal(actual, e, false), "expected " + show(actual) + " to equal " + show(e)); },
        toStrictEqual: function (e) { check(equal(actual, e, true), "expected " + show(actual) + " to strictly equal " + show(e)); },
        toMatchObject: function (e) { check(matches(actual, e), "expected " + show(actual) + " to match " + show(e)); },
        toContain: function (e) { check(actual != null && (typeof actual === "string" ? actual.indexOf(e) >= 0 : Array.prototype.some.call(actual, function (x) { return Object.is(x, e); })), "expected " + show(actual) + " to contain " + show(e)); },
        toContainEqual: function (e) { check(Array.isArray(actual) && actual.some(function (x) { return equal(x, e, false); }), "expected " + show(actual) + " to contain an item equal to " + show(e)); },
        toHaveLength: function (n) { check(actual != null && actual.length === n, "expected length " + n + ", got " + (actual == null ? show(actual) : actual.length) + " (" + show(actual) + ")"); },
        toHaveProperty: function (k, v) { var has = actual != null && Object.prototype.hasOwnProperty.call(actual, k); check(has && (arguments.length < 2 || equal(actual[k], v, false)), "expected " + show(actual) + " to have property " + k + (arguments.length < 2 ? "" : " = " + show(v))); },
        toBeTruthy: function () { check(!!actual, "expected " + show(actual) + " to be truthy"); },
        toBeFalsy: function () { check(!actual, "expected " + show(actual) + " to be falsy"); },
        toBeNull: function () { check(actual === null, "expected " + show(actual) + " to be null"); },
        toBeUndefined: function () { check(actual === undefined, "expected " + show(actual) + " to be undefined"); },
        toBeDefined: function () { check(actual !== undefined, "expected value to be defined"); },
        toBeGreaterThan: function (n) { check(actual > n, "expected " + show(actual) + " to be greater than " + n); },
        toBeGreaterThanOrEqual: function (n) { check(actual >= n, "expected " + show(actual) + " to be at least " + n); },
        toBeLessThan: function (n) { check(actual < n, "expected " + show(actual) + " to be less than " + n); },
        toBeLessThanOrEqual: function (n) { check(actual <= n, "expected " + show(actual) + " to be at most " + n); },
        toThrow: function (e) {
          var threw = false, err;
          try { actual(); } catch (x) { threw = true; err = x; }
          var ok = threw && (e === undefined || (typeof e === "string" ? String(err && err.message).indexOf(e) >= 0 : e instanceof RegExp ? e.test(String(err && err.message)) : true));
          check(ok, threw ? "expected the error " + show(err) + " to match " + show(String(e)) : "expected the function to throw");
        },
      };
      return m;
    }
    exports.expect = function (actual) {
      var m = build(actual, false);
      m.not = build(actual, true);
      var settle = function (rejects) {
        var wrap = {};
        Object.keys(m).filter(function (k) { return k !== "not"; }).forEach(function (k) {
          wrap[k] = function () {
            var args = arguments;
            return Promise.resolve(actual).then(
              function (v) { if (rejects) throw AssertionError("expected the promise to reject, but it resolved with " + show(v)); return build(v, false)[k].apply(null, args); },
              function (e) {
                if (!rejects) throw AssertionError("expected the promise to resolve, but it rejected with " + show(e));
                if (k === "toThrow") { var msg = String(e && e.message); var x = args[0]; if (x !== undefined && !(typeof x === "string" ? msg.indexOf(x) >= 0 : x instanceof RegExp ? x.test(msg) : true)) throw AssertionError("expected the rejection " + show(e) + " to match " + show(String(x))); return; }
                return build(e, false)[k].apply(null, args);
              }
            );
          };
        });
        return wrap;
      };
      m.resolves = settle(false);
      m.rejects = settle(true);
      return m;
    };

    // ---- running a file's tests (called by the host through __lab.runTests)
    lab.runTests = async function (filter) {
      var only = false;
      (function scan(s) { s.tests.forEach(function (t) { if (t.mode === "only") only = true; }); s.children.forEach(scan); })(root);
      var hooks = function (s, kind) { var out = []; for (var x = s; x; x = x.parent) out = x[kind].concat(out); return out; };
      var afterHooks = function (s) { var out = []; for (var x = s; x; x = x.parent) out = out.concat(x.afterEach); return out; };
      var title = function (s, name) { var parts = [name]; for (var x = s; x && x.name; x = x.parent) parts.unshift(x.name); return parts.join(" › "); };
      async function runSuite(s) {
        for (var b = 0; b < s.before.length; b++) await s.before[b]();
        for (var i = 0; i < s.tests.length; i++) {
          var t = s.tests[i];
          var full = title(s, t.name);
          if (t.mode === "skip" || t.mode === "todo" || (only && t.mode !== "only") || (filter && full.toLowerCase().indexOf(filter.toLowerCase()) < 0)) {
            call("test.result", { name: full, status: t.mode === "todo" ? "todo" : "skipped" });
            continue;
          }
          var started = call("clock.now");
          try {
            var be = hooks(s, "beforeEach");
            for (var j = 0; j < be.length; j++) await be[j]();
            await t.fn();
            var ae = afterHooks(s);
            for (var k = 0; k < ae.length; k++) await ae[k]();
            call("test.result", { name: full, status: "passed", simMs: call("clock.now") - started });
          } catch (e) {
            call("test.result", { name: full, status: "failed", error: lab.errorInfo(e), simMs: call("clock.now") - started });
          }
        }
        for (var c = 0; c < s.children.length; c++) await runSuite(s.children[c]);
        for (var a = 0; a < s.after.length; a++) await s.after[a]();
      }
      await runSuite(root);
      return null;
    };
  });

  // ---------------------------------------------------------------- node built-ins
  def("node:assert", function (exports, require, module) {
    var fail = function (message, def) { var e = new Error(message || def); e.name = "AssertionError"; e.code = "ERR_ASSERTION"; throw e; };
    var deep = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    function assert(v, message) { if (!v) fail(message, "The expression evaluated to a falsy value"); }
    assert.ok = assert;
    assert.equal = function (a, b, m) { if (a != b) fail(m, JSON.stringify(a) + " == " + JSON.stringify(b)); };
    assert.strictEqual = function (a, b, m) { if (!Object.is(a, b)) fail(m, "Expected " + JSON.stringify(a) + " to strictly equal " + JSON.stringify(b)); };
    assert.notStrictEqual = function (a, b, m) { if (Object.is(a, b)) fail(m, "Expected values to differ: " + JSON.stringify(a)); };
    assert.deepStrictEqual = function (a, b, m) { if (!deep(a, b)) fail(m, "Expected " + JSON.stringify(a) + " to deeply equal " + JSON.stringify(b)); };
    assert.deepEqual = assert.deepStrictEqual;
    assert.throws = function (fn, m) { try { fn(); } catch (_) { return; } fail(typeof m === "string" ? m : null, "Missing expected exception"); };
    assert.rejects = async function (p, m) { try { await (typeof p === "function" ? p() : p); } catch (_) { return; } fail(typeof m === "string" ? m : null, "Missing expected rejection"); };
    assert.fail = function (m) { fail(m, "Failed"); };
    module.exports = assert;
  });

  def("node:events", function (exports, require, module) {
    function EventEmitter() { this._events = Object.create(null); }
    EventEmitter.prototype.on = function (n, fn) { (this._events[n] = this._events[n] || []).push(fn); return this; };
    EventEmitter.prototype.addListener = EventEmitter.prototype.on;
    EventEmitter.prototype.once = function (n, fn) { var self = this; var w = function () { self.off(n, w); return fn.apply(self, arguments); }; w.listener = fn; return this.on(n, w); };
    EventEmitter.prototype.off = function (n, fn) { var l = this._events[n]; if (l) this._events[n] = l.filter(function (x) { return x !== fn && x.listener !== fn; }); return this; };
    EventEmitter.prototype.removeListener = EventEmitter.prototype.off;
    EventEmitter.prototype.removeAllListeners = function (n) { if (n === undefined) this._events = Object.create(null); else delete this._events[n]; return this; };
    EventEmitter.prototype.emit = function (n) { var l = (this._events[n] || []).slice(); var args = Array.prototype.slice.call(arguments, 1); var self = this; l.forEach(function (fn) { fn.apply(self, args); }); return l.length > 0; };
    EventEmitter.prototype.listenerCount = function (n) { return (this._events[n] || []).length; };
    module.exports = EventEmitter;
    module.exports.EventEmitter = EventEmitter;
  });

  def("node:crypto", function (exports) {
    var hex = function (n) { var s = ""; for (var i = 0; i < n; i++) s += Math.floor(Math.random() * 256).toString(16).padStart(2, "0"); return s; };
    exports.randomUUID = function () {
      var h = hex(16);
      return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-" + ((parseInt(h[16], 16) & 3) | 8).toString(16) + h.slice(17, 20) + "-" + h.slice(20, 32);
    };
    exports.randomBytes = function (n) { var h = hex(n); return { toString: function () { return h; } }; };
    exports.createHash = function (algorithm) {
      if (String(algorithm).toLowerCase() !== "sha256") throw new Error("Only sha256 is available in the lab runtime");
      var chunks = [];
      var h = { update: function (s) { chunks.push(typeof s === "string" ? s : JSON.stringify(s)); return h; }, digest: function () { return call("crypto.sha256", chunks.join("")); } };
      return h;
    };
  });

  def("node:util", function (exports) {
    exports.format = function () { return Array.prototype.map.call(arguments, function (a) { return typeof a === "string" ? a : JSON.stringify(a); }).join(" "); };
    exports.inspect = function (v) { try { return JSON.stringify(v, null, 2); } catch (_) { return String(v); } };
    exports.isDeepStrictEqual = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
  });
})();
