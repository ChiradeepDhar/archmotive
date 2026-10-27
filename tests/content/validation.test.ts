import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { grade } from "@/engine/grade";
import { runScenario } from "@/engine/runner";
import { buildScenario, type ScenarioDef } from "@/engine/scenario";
import type { ProjectFiles } from "@/engine/types";
import { CHAPTERS, DRILLS } from "@/content";
import { ALTERNATIVE, REFERENCE, VARIANTS } from "@/content/booking/code";
import { CHAPTER_EXPECTED_FAILURES, DRILL_EXPECTED_FAILURES, VALIDATION_SEEDS } from "@/content/booking/validation";
import { validateMission } from "@/content/validate";

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});

const run = (files: ProjectFiles, def: ScenarioDef, seed: number) => {
  const built = buildScenario(def, seed);
  const trace = runScenario(qjs, files, built);
  return { trace, result: grade(def, trace, built) };
};

const failing = (r: ReturnType<typeof run>) => r.result.checks.filter((c) => c.status !== "passed").map((c) => `${c.id}: ${c.summary}`);
const failingIds = (r: ReturnType<typeof run>) => r.result.checks.filter((c) => c.status === "failed").map((c) => c.id);

describe("scenario definitions are structurally valid", () => {
  it.each([...CHAPTERS, ...DRILLS].map((m) => [m.id, m] as const))("%s", (_id, m) => {
    expect(validateMission(m)).toEqual([]);
  });
  it("check ids are unique across the track", () => {
    const ids = [...CHAPTERS, ...DRILLS].flatMap((m) => m.scenario.checks.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("has at least 14 daily drills", () => {
    expect(DRILLS.length).toBeGreaterThanOrEqual(14);
  });
});

describe.each(CHAPTERS.map((c) => [c.number, c] as const))("chapter %i", (n, ch) => {
  it.each(VALIDATION_SEEDS)("reference passes (seed %i)", (seed) => {
    const r = run(REFERENCE, ch.scenario, seed);
    expect(r.trace.status).toBe("completed");
    expect(failing(r)).toEqual([]);
  });

  it.each(VALIDATION_SEEDS)("alternative implementation passes (seed %i)", (seed) => {
    const r = run(ALTERNATIVE, ch.scenario, seed);
    expect(r.trace.status).toBe("completed");
    expect(failing(r)).toEqual([]);
  });

  for (const [variant, expected] of Object.entries(CHAPTER_EXPECTED_FAILURES[n])) {
    it(`${variant} fails for the intended reasons`, () => {
      for (const seed of VALIDATION_SEEDS.slice(0, 4)) {
        const r = run({ ...REFERENCE, ...VARIANTS[variant] }, ch.scenario, seed);
        expect(r.trace.status, `seed ${seed}`).toBe("completed");
        expect(failingIds(r), `seed ${seed}`).toEqual(expect.arrayContaining(expected));
      }
    });
  }

  it("is deterministic: same code and seed give the same trace", () => {
    const a = run(REFERENCE, ch.scenario, 7).trace;
    const b = run(REFERENCE, ch.scenario, 7).trace;
    expect({ ...a, wallMs: 0 }).toEqual({ ...b, wallMs: 0 });
  });
});

describe.each(DRILLS.map((d) => [d.id, d] as const))("drill %s", (id, drill) => {
  it("reference and alternative pass on every validated seed", () => {
    for (const seed of VALIDATION_SEEDS) {
      for (const [name, files] of [["reference", REFERENCE], ["alternative", ALTERNATIVE]] as const) {
        const r = run(files, drill.scenario, seed);
        expect(r.trace.status, `${name} seed ${seed}`).toBe("completed");
        expect(failing(r), `${name} seed ${seed}`).toEqual([]);
      }
    }
  });

  it("starter fails for the intended reasons on every validated seed", () => {
    for (const seed of VALIDATION_SEEDS) {
      const r = run(drill.starter, drill.scenario, seed);
      expect(r.trace.status, `seed ${seed}`).toBe("completed");
      expect(failingIds(r), `seed ${seed}`).toEqual(expect.arrayContaining(DRILL_EXPECTED_FAILURES[id]));
    }
  });

  it("variations change the scenario structure, not only names", () => {
    const shapes = new Set(
      VALIDATION_SEEDS.map((seed) =>
        JSON.stringify(buildScenario(drill.scenario, seed).steps.map((s) => [s.id, s.kind, s.kind === "call" ? s.handler : "", s.kind === "call" ? JSON.stringify((s.input as { seats?: unknown })?.seats ?? null) : ""])) +
          JSON.stringify(buildScenario(drill.scenario, seed).faults.length) +
          JSON.stringify(Object.values(buildScenario(drill.scenario, seed).seedState.slots ?? {})),
      ),
    );
    expect(shapes.size).toBeGreaterThan(1);
  });
});

// A saved result records the scenario version it ran against. If a scenario's fixtures or
// rules change without a version bump, earlier results would silently change meaning.
describe("scenario fingerprints match their version", () => {
  const file = new URL("./fingerprints.json", import.meta.url);
  const recorded: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const current: Record<string, string> = {};
  for (const m of [...CHAPTERS, ...DRILLS]) {
    const def = m.scenario;
    const material = JSON.stringify({
      builds: [1, 2, 3].map((s) => buildScenario(def, s)),
      checks: def.checks.map((c) => [c.id, c.rule, c.concepts]),
      handlers: def.requiredHandlers,
    });
    current[`${def.id}@${def.version}`] = createHash("sha256").update(material).digest("hex").slice(0, 16);
  }
  if (process.env.UPDATE_FINGERPRINTS) writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);

  it.each(Object.keys(current))("%s", (key) => {
    expect(recorded[key], `No fingerprint recorded for ${key}. If you created or versioned this scenario, run: npm run content:fingerprint`).toBeDefined();
    expect(current[key], `${key} changed without a version bump. Increase its version, then run npm run content:fingerprint.`).toBe(recorded[key]);
  });
});
