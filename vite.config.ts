import { defineConfig } from "vitest/config";
import type { Connect, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// `vite preview` serves the same headers as production (public/_headers, block "/*"),
// so CSP problems and scanner findings show up locally and in CI.
function productionHeaders(): Record<string, string> {
  const text = readFileSync(new URL("./public/_headers", import.meta.url), "utf8");
  const headers: Record<string, string> = {};
  let inRoot = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      inRoot = line.trim() === "/*";
      continue;
    }
    const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (inRoot && m) headers[m[1]] = m[2].trim();
  }
  return headers;
}

// Development only (dev server and `vite preview`, never the deployed site): with
// VITE_CONTENT_SOURCE=local the app reads exercises from the content repository's last build
// instead of the registry. Answer keys and editorials are stripped, exactly as the registry withholds them.
function localContentRegistry(): Plugin {
  const file = process.env.CONTENT_REGISTRY_FILE ?? fileURLToPath(new URL("../aftermerge-content/dist/registry.json", import.meta.url));
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url !== "/__content/registry.json") return next();
    if (!existsSync(file)) {
      res.statusCode = 404;
      return res.end("No registry build. Run `npm test` in aftermerge-content.");
    }
    const reg = JSON.parse(readFileSync(file, "utf8")) as { exercises: { solutions?: unknown; editorial?: unknown }[] };
    for (const e of reg.exercises) {
      delete e.solutions;
      delete e.editorial;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(reg));
  };
  return {
    name: "aftermerge-local-content",
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
  };
}

export default defineConfig({
  preview: { headers: productionHeaders() },
  plugins: [react(), tailwindcss(), localContentRegistry()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  worker: { format: "es" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
    // Each database test file builds a fresh PostgreSQL with every migration; under a parallel run
    // that setup can exceed the 10 s default.
    hookTimeout: 60000,
  },
});
