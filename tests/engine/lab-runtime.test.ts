// The repository-lab runtime against a small service: HTTP routing, the database (constraints,
// conditional updates, optimistic transactions), queues with retries, the payment provider's
// webhook timeouts and retries, restarts, the test runner, and diff/patch round trips.
import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { compileRepo } from "@/engine/lab/process";
import { LabSession } from "@/engine/lab/session";
import { formatTestRun, runTests } from "@/engine/lab/tests";
import { applyDiff, changedFiles, unifiedDiff } from "@/engine/lab/patch";
import { LabCodeError, type LabFiles } from "@/engine/lab/types";

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});

const REPO: LabFiles = {
  "package.json": JSON.stringify({ name: "mini", scripts: { test: "vitest run" }, lab: { services: { api: "src/main.ts" }, webhooks: { payments: { path: "/webhooks/payments" } } } }),
  "src/main.ts": `
import { createApp, serve, created, HttpError } from "@lab/http";
import { db } from "@lab/db";
import { queue } from "@lab/queue";
import { email } from "@lab/email";
import { payments } from "@lab/payments";
import { sleep } from "@lab/clock";
import { counter } from "./counter";

export async function start() {
  db.defineTable("seats", { unique: [["slot", "holder"]] });
  const app = createApp();
  app.get("/health", () => ({ ok: true, count: counter.value }));
  app.post("/seats", async (req) => {
    if (!req.body?.holder) throw new HttpError(400, "holder is required");
    return created(await db.insert("seats", { slot: req.body.slot, holder: req.body.holder }));
  });
  // Racy on purpose: read, wait, then write.
  app.post("/tickets/racy", async () => {
    const t = (await db.get("tickets", "t1")) ?? { id: "t1", n: 0 };
    await sleep(10);
    if (t.n === 0) await db.insert("tickets", { id: "t1", n: 1 }).catch(() => null);
    await email.send({ to: "a@example.test", template: "ticket" });
    return { ok: true };
  });
  app.post("/count", async () => {
    await db.transaction(async (tx) => {
      const row = (await tx.get("counters", "c")) ?? { id: "c", n: 0 };
      await sleep(5);
      if (row.n === 0) await tx.insert("counters", { id: "c", n: 1 });
      else await tx.update("counters", "c", { n: row.n + 1 });
    });
    return { ok: true };
  });
  app.post("/pay", async () => payments.createIntent({ amount: 1200, reference: "b1" }));
  app.post("/webhooks/payments", async (req) => {
    if (!payments.verifySignature(req.headers, req.body)) throw new HttpError(401, "bad signature");
    await sleep(4000); // slower than the provider's 3 s timeout
    await email.send({ to: "a@example.test", template: "confirmed", data: { event: req.body.id } });
    return { received: true };
  });
  app.post("/jobs", async (req) => ({ id: await queue.send("work", req.body) }));
  queue.process("work", async (job, meta) => {
    if (job.failTimes >= meta.attempt) throw new Error("try again");
    counter.value++;
  }, { backoffMs: 100 });
  setInterval(() => { counter.ticks++; }, 1000);
  serve(app);
}
`,
  "src/counter.ts": "export const counter = { value: 0, ticks: 0 };\n",
  "tests/seats.test.ts": `
import { describe, it, expect } from "@lab/test";
import { api, world, emails } from "@lab/testing";
describe("seats", () => {
  it("creates a seat", async () => {
    const r = await api.post("/seats", { slot: "s1", holder: "ann" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ slot: "s1", holder: "ann" });
  });
  it("rejects a duplicate holder", async () => {
    await api.post("/seats", { slot: "s1", holder: "ann" });
    const r = await api.post("/seats", { slot: "s1", holder: "ann" });
    expect(r.status).toBe(500);
  });
  it("fails on purpose", async () => {
    expect(1 + 1).toBe(3);
  });
  it("lets time pass", async () => {
    await world.advance(5000);
    expect(emails()).toHaveLength(0);
  });
});
`,
};

const session = (files = REPO, seed = 1) => {
  const s = new LabSession(qjs, files, compileRepo(files), { seed });
  s.boot();
  return s;
};

describe("lab runtime", () => {
  it("routes requests and maps errors to status codes", () => {
    const s = session();
    expect(s.request({ method: "GET", path: "/health" })).toMatchObject({ status: 200, body: { ok: true, count: 0 } });
    expect(s.request({ method: "POST", path: "/seats", body: {} })).toMatchObject({ status: 400, body: { error: "invalid_request" } });
    expect(s.request({ method: "GET", path: "/nope" }).status).toBe(404);
    expect(s.request({ method: "DELETE", path: "/health" }).status).toBe(405);
    s.dispose();
  });

  it("enforces unique constraints and records changes", () => {
    const s = session();
    expect(s.request({ method: "POST", path: "/seats", body: { slot: "a", holder: "x" } }).status).toBe(201);
    const dup = s.request({ method: "POST", path: "/seats", body: { slot: "a", holder: "x" } });
    expect(dup.status).toBe(500);
    expect(s.world.logs.some((l) => /duplicate key value violates unique constraint "seats_slot_holder_key"/.test(l.text))).toBe(true);
    expect(s.world.rows("seats")).toHaveLength(1);
    s.dispose();
  });

  it("interleaves concurrent requests at their awaits, so races are real", () => {
    const s = session();
    s.concurrent([{ method: "POST", path: "/tickets/racy" }, { method: "POST", path: "/tickets/racy" }]);
    expect(s.world.emails).toHaveLength(2);
    s.dispose();
  });

  it("serialises conflicting transactions: one commits, the other fails", () => {
    const s = session();
    const [a, b] = s.concurrent([{ method: "POST", path: "/count" }, { method: "POST", path: "/count" }]);
    expect([a.status, b.status].sort()).toEqual([200, 500]);
    expect(s.world.rows("counters")).toEqual([{ id: "c", n: 1 }]);
    s.dispose();
  });

  it("retries a webhook the service answers too slowly, so the handler runs twice", () => {
    const s = session();
    const intent = s.request({ method: "POST", path: "/pay" }).body as { id: string };
    s.world.settle(intent.id, "succeeded");
    s.drain();
    const deliveries = s.world.deliveries.map((d) => [d.attempt, d.state]);
    expect(deliveries[0]).toEqual([1, "timed_out"]);
    expect(deliveries.find(([n]) => n === 2)).toBeTruthy();
    expect(s.world.emails.filter((e) => e.template === "confirmed").length).toBeGreaterThanOrEqual(2);
    s.dispose();
  });

  it("retries failed jobs with backoff and keeps the queue in the world across a restart", () => {
    const s = session();
    s.request({ method: "POST", path: "/jobs", body: { failTimes: 2 } });
    s.drain();
    expect(s.world.queueStats("work")).toMatchObject({ done: 1, dead: 0 });
    expect(s.request({ method: "GET", path: "/health" }).body).toMatchObject({ count: 1 });
    s.restart();
    expect(s.request({ method: "GET", path: "/health" }).body).toMatchObject({ count: 0 });
    expect(s.world.queueStats("work")).toMatchObject({ done: 1 });
    s.dispose();
  });

  it("is deterministic for a seed", () => {
    const run = () => {
      const s = session(REPO, 7);
      s.concurrent([{ method: "POST", path: "/tickets/racy" }, { method: "POST", path: "/count" }]);
      s.drain();
      const out = JSON.stringify([s.world.clock, s.world.emails, s.world.changes]);
      s.dispose();
      return out;
    };
    expect(run()).toBe(run());
  });

  it("stops a runaway loop instead of hanging", () => {
    const files = { ...REPO, "src/counter.ts": "export const counter = { value: 0, ticks: 0 };\nexport function spin() { for (;;) {} }\n", "src/main.ts": REPO["src/main.ts"].replace('app.get("/health"', 'app.get("/spin", () => { require("./counter").spin(); });\n  app.get("/health"') };
    const s = session(files);
    expect(() => s.request({ method: "GET", path: "/spin" })).toThrow(LabCodeError);
    s.dispose();
  });

  it("reports a missing package clearly", () => {
    const files = { ...REPO, "src/counter.ts": 'import express from "express";\nexport const counter = { value: 0, app: express };\n' };
    expect(() => session(files)).toThrow(/express" isn't available in the lab runtime/);
  });
});

describe("test runner", () => {
  it("runs test files in fresh worlds and reports each test with its line", () => {
    const run = runTests(qjs, REPO);
    expect(run.passed).toBe(3);
    expect(run.failed).toBe(1);
    const failed = run.files[0].tests.find((t) => t.status === "failed")!;
    expect(failed.name).toBe("seats › fails on purpose");
    expect(failed.error).toMatchObject({ message: "expected 2 to be 3", at: "tests/seats.test.ts", line: 16 });
    const text = formatTestRun(run);
    expect(text).toContain("✗ seats › fails on purpose");
    expect(text).toContain("Tests  1 failed | 3 passed (4)");
  });
});

describe("patches", () => {
  it("round-trips any change set", () => {
    const after = { ...REPO, "src/counter.ts": "export const counter = { value: 1, ticks: 0 };\n// changed\n", "src/new.ts": "export const x = 1;\n" } as LabFiles;
    delete after["tests/seats.test.ts"];
    const patch = unifiedDiff(REPO, after);
    expect(applyDiff(REPO, patch)).toEqual(after);
    expect(changedFiles(REPO, after).map((c) => [c.path, c.kind])).toEqual([
      ["src/counter.ts", "modified"],
      ["src/new.ts", "added"],
      ["tests/seats.test.ts", "deleted"],
    ]);
  });

  it("round-trips random edits", () => {
    let seed = 42;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    for (let trial = 0; trial < 60; trial++) {
      const a = Array.from({ length: rnd(40) }, () => `line ${rnd(8)}`);
      const b = [...a];
      for (let k = rnd(6); k >= 0; k--) {
        const at = rnd(b.length + 1);
        if (rnd(2) && b.length) b.splice(at % b.length, 1);
        else b.splice(at, 0, `new ${rnd(5)}`);
      }
      const before = { "f.ts": a.join("\n") };
      const after = { "f.ts": b.join("\n") };
      expect(applyDiff(before, unifiedDiff(before, after))).toEqual(after);
    }
  });
});
