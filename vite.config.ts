import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import type { Connect, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// `vite preview` serves the same headers as production (public/_headers, block "/*"),
// so CSP problems and scanner findings show up locally and in CI.
function productionHeaders(contentUrl?: string): Record<string, string> {
  const text = readFileSync(
    new URL("./public/_headers", import.meta.url),
    "utf8",
  );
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
  if (contentUrl?.startsWith("https://")) {
    const origin = new URL(contentUrl).origin;
    headers["Content-Security-Policy"] = headers[
      "Content-Security-Policy"
    ].replace(/connect-src ([^;]+);/, `connect-src $1 ${origin};`);
  }
  return headers;
}

// Development and `vite preview` only, never the deployed site: serves the content repository's
// last academy build. The catalog comes from its public output; lesson, template and example bodies
// from its private bundle, which in production are read through the database after sign-in.
function academyContent(): Plugin {
  const root =
    process.env.ACADEMY_CONTENT_DIR ??
    fileURLToPath(
      new URL("../aftermerge-content/dist/academy/", import.meta.url),
    );
  const bundleFile = resolve(root, "..", "academy-private", "bundle.json");
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    if (!req.url?.startsWith("/__academy/")) return next();
    const path = req.url.slice("/__academy/".length).split("?", 1)[0];
    const asset = /^assets\/([a-f0-9]{64})\.(json|txt)$/.exec(path);
    if (path !== "catalog.json" && !asset) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const file = path === "catalog.json" ? resolve(root, path) : bundleFile;
    if (!existsSync(file)) {
      res.statusCode = 404;
      res.end("Build the academy content repository first (npm run build:academy).");
      return;
    }
    let body: string | undefined;
    if (asset) {
      const bundle = JSON.parse(readFileSync(file, "utf8")) as { assets: { sha256: string; body: string }[] };
      body = bundle.assets.find((a) => a.sha256 === asset[1])?.body;
      if (body === undefined) {
        res.statusCode = 404;
        res.end();
        return;
      }
    }
    res.setHeader(
      "Content-Type",
      path.endsWith(".json")
        ? "application/json; charset=utf-8"
        : "text/plain; charset=utf-8",
    );
    res.setHeader("Cache-Control", "no-cache");
    res.end(body ?? readFileSync(file));
  };
  return {
    name: "academy-local-content",
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
  };
}
function contentHeaders(contentUrl?: string): Plugin {
  let output = "dist";
  return {
    name: "academy-content-csp",
    configResolved(config) {
      output = config.build.outDir;
    },
    writeBundle() {
      if (!contentUrl?.startsWith("https://")) return;
      const origin = new URL(contentUrl).origin;
      const text = readFileSync(
        new URL("./public/_headers", import.meta.url),
        "utf8",
      ).replace(/connect-src ([^;]+);/, `connect-src $1 ${origin};`);
      writeFileSync(resolve(output, "_headers"), text);
    },
  };
}

// Development only (dev server and `vite preview`, never the deployed site): with
// VITE_CONTENT_SOURCE=local the app reads exercises from the content repository's last build
// instead of the registry. Answer keys and editorials are stripped, exactly as the registry withholds them.
function localContentRegistry(): Plugin {
  const file =
    process.env.CONTENT_REGISTRY_FILE ??
    fileURLToPath(
      new URL("../aftermerge-content/dist/registry.json", import.meta.url),
    );
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url !== "/__content/registry.json") return next();
    if (!existsSync(file)) {
      res.statusCode = 404;
      return res.end(
        "No registry build. Run `npm test` in aftermerge-content.",
      );
    }
    const reg = JSON.parse(readFileSync(file, "utf8")) as {
      exercises: { solutions?: unknown; editorial?: unknown }[];
    };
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const academyUrl =
    process.env.VITE_ACADEMY_CONTENT_URL ?? env.VITE_ACADEMY_CONTENT_URL;
  if (academyUrl && !/^https:\/\/[^\s"'<>]+$/.test(academyUrl))
    throw new Error(
      "VITE_ACADEMY_CONTENT_URL must be an HTTPS content origin/base path.",
    );
  if (academyUrl) {
    const source = new URL(academyUrl);
    if (source.username || source.password || source.search || source.hash)
      throw new Error(
        "Academy content URL must not contain credentials, a query, or a fragment.",
      );
  }
  return {
    preview: { headers: productionHeaders(academyUrl) },
    plugins: [
      react(),
      tailwindcss(),
      localContentRegistry(),
      academyContent(),
      contentHeaders(academyUrl),
    ],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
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
  };
});
