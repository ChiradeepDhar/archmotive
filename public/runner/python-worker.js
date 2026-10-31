// Pyodide worker for the isolated Python runner (see python-runner.js). Pyodide is self-hosted
// under runner/pyodide/ (copied from the pinned npm package at build time), never fetched from a CDN.
var pyodide = null;
self.onmessage = async function (e) {
  var m = e.data;
  if (m.type === "init") {
    try {
      importScripts(m.base + "pyodide/pyodide.js");
      pyodide = await loadPyodide({ indexURL: m.base + "pyodide/" });
      self.postMessage({ type: "ready" });
    } catch (err) {
      self.postMessage({ type: "init-error", message: String((err && err.message) || err) });
    }
    return;
  }
  if (m.type === "run") {
    try {
      var started = performance.now();
      pyodide.runPython(m.harness);
      var raw = pyodide.globals.get("__archmotive_run")(m.source, m.className, JSON.stringify(m.scenarios), m.outputLimit);
      self.postMessage({ type: "result", id: m.id, raw: raw, wallMs: Math.round(performance.now() - started) });
    } catch (err) {
      self.postMessage({ type: "error", id: m.id, message: String((err && err.message) || err) });
    }
  }
};
