import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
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

export default defineConfig({
  preview: { headers: productionHeaders() },
  plugins: [react(), tailwindcss()],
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
  },
});
