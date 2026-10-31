// Archmotive's Python runner. It is loaded in a frame sandboxed with allow-scripts only, so its
// origin is opaque: the learner's code cannot read the site's storage, cookies or session. Pyodide
// runs in a worker inside this frame; a run that overstays its deadline gets the worker terminated
// and a fresh one is started for the next run. The parent answers "runner-ready" with a private
// MessagePort, accepted once and only from the parent window; runs and results use that port only.
(function () {
  "use strict";
  // Run only when isolated. Loaded any other way (framed without the sandbox, or opened directly),
  // it would share the site's origin and storage, so it does nothing at all.
  if (self.origin !== "null" || parent === self) return;
  var base = new URL(".", location.href).href;
  var worker = null;
  var ready = null;
  var nextId = 1;

  function startWorker() {
    ready = fetch(base + "python-worker.js")
      .then(function (r) {
        if (!r.ok) throw new Error("runner files unavailable");
        return r.text();
      })
      .then(function (source) {
        worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
        return new Promise(function (resolve, reject) {
          worker.onmessage = function (e) {
            if (e.data && e.data.type === "ready") resolve();
            else if (e.data && e.data.type === "init-error") reject(new Error(e.data.message));
          };
          worker.onerror = function (e) { reject(new Error(e.message || "worker error")); };
          worker.postMessage({ type: "init", base: base });
        });
      });
    ready.catch(function () { stopWorker(); });
    return ready;
  }

  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
    ready = null;
  }

  var port = null;

  function reply(message) {
    port.postMessage(message);
  }

  window.addEventListener("message", function (event) {
    if (event.source !== parent || port || !event.data || event.data.type !== "connect" || !event.ports || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = onRun;
  });

  function onRun(event) {
    var m = event.data;
    if (!m || m.type !== "run" || typeof m.nonce !== "string" || typeof m.source !== "string" || typeof m.harness !== "string") return;
    (ready || startWorker()).then(
      function () {
        var id = nextId++;
        var timer = setTimeout(function () {
          stopWorker();
          reply({ type: "result", nonce: m.nonce, timeout: true });
        }, Math.max(100, Math.min(Number(m.timeoutMs) || 3000, 30000)));
        var current = worker;
        current.onmessage = function (e) {
          if (!e.data || e.data.id !== id) return;
          clearTimeout(timer);
          if (e.data.type === "result") reply({ type: "result", nonce: m.nonce, raw: e.data.raw, wallMs: e.data.wallMs });
          else reply({ type: "result", nonce: m.nonce, error: e.data.message || "run failed" });
        };
        current.postMessage({ type: "run", id: id, harness: m.harness, source: m.source, className: String(m.className), scenarios: m.scenarios, outputLimit: Number(m.outputLimit) || 20000 });
      },
      function (err) {
        reply({ type: "result", nonce: m.nonce, error: "Python could not be loaded: " + (err && err.message ? err.message : String(err)) });
      }
    );
  }

  // Carries no data: the parent answers with the port.
  parent.postMessage({ type: "runner-ready" }, "*");
})();
