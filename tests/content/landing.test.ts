import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { CHAPTERS, DRILLS } from "@/content";
import { CHAPTER_CATALOG, DAILY_DRILL_COUNT } from "@/content/catalog";
import { CHAPTER_NEW_FILES, REFERENCE } from "@/content/booking/code";
import { buildScenario } from "@/engine/scenario";
import { runScenario } from "@/engine/runner";
import { INCIDENT_PREVIEW } from "@/landing/scene-data";

let qjs: QuickJSWASMModule;
beforeAll(async () => { qjs = await newQuickJSWASMModule(); });

describe("public homepage content", () => {
  it("matches the available curriculum", () => {
    expect(CHAPTERS.map(({ number, id, title, focus, minutes }) => ({ number, id, title, focus, minutes }))).toEqual(CHAPTER_CATALOG);
    expect(DAILY_DRILL_COUNT).toBe(DRILLS.length);
  });

  it("shows the actual first overbooking and corrected rejection, under the same conditions", () => {
    const chapter = CHAPTERS[0];
    expect(chapter.scenario.id).toBe(INCIDENT_PREVIEW.scenarioId);
    expect(chapter.scenario.version).toBe(INCIDENT_PREVIEW.version);
    const scenario = buildScenario(chapter.scenario, INCIDENT_PREVIEW.seed);
    const starter = runScenario(qjs, CHAPTER_NEW_FILES[1], scenario);
    const fixed = runScenario(qjs, REFERENCE, scenario);
    expect(starter.status).toBe("completed");
    expect(fixed.status).toBe("completed");
    const countAccepted = (trace: typeof starter) => trace.steps.slice(0, 3).reduce((sum, step) => {
      const result = step.value as { ok?: boolean } | undefined;
      return sum + (result?.ok ? (step.input as { seats: number }).seats : 0);
    }, 0);
    expect(countAccepted(starter)).toBe(INCIDENT_PREVIEW.starterAccepted);
    expect(countAccepted(fixed)).toBe(INCIDENT_PREVIEW.correctedAccepted);
    INCIDENT_PREVIEW.requests.forEach((request, index) => {
      expect(starter.steps[index].stepId).toBe(request.stepId);
      expect(starter.steps[index].label).toContain(request.customer);
      expect(starter.steps[index].input).toMatchObject({ seats: request.seats });
    });
    expect(fixed.steps[2].value).toMatchObject({ ok: false, error: INCIDENT_PREVIEW.correctedError });
    expect(starter.steps[2].value).toMatchObject({ ok: true, status: "held" });
    expect(Object.values(scenario.seedState.slots ?? {}).some((slot) => (slot as { capacity: number }).capacity === INCIDENT_PREVIEW.capacity)).toBe(true);
  });
});
