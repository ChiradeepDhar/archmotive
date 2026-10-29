import { describe, it, expect } from "vitest";
import { readDocument, serializeDocument } from "@/system-design/model";
import {
  capacityEstimate,
  problemMatches,
  problemProgressId,
  validExperience,
  validProblems,
} from "@/system-design/pilot-model";
import { experience, reference, planned, pilotCatalog } from "./pilot-fixtures";
describe("academy pilot contracts", () => {
  it("restores every field of a forty-step guided session while reading legacy documents", () => {
    const fields = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) =>
        ["note", "hint", "choice", "reveal"].map((name) => [
          `${name}-step-${i}`,
          { at: 1, value: `saved-${i}` },
        ]),
      ).flat(),
    );
    const restored = readDocument({
      "academy.json": serializeDocument({ version: 1, fields }),
    });
    expect(Object.keys(restored.fields)).toHaveLength(160);
    expect(restored.fields["note-step-39"].value).toBe("saved-39");
    expect(
      readDocument({
        "academy.json":
          '{"version":1,"fields":{"bookmark":{"at":1,"value":true}}}',
      }).fields.bookmark.value,
    ).toBe(true);
  });
  it("preserves advanced variants, aliases and stable progress keys", () => {
    expect(problemMatches(reference, { q: "TinyURL", level: "SDE3" })).toBe(
      true,
    );
    expect(problemMatches(reference, { level: "SDE2" })).toBe(false);
    expect(problemProgressId(reference)).toBe("lesson-url-shortener");
    expect(problemProgressId(planned)).toBe("lesson-rate-limiter");
  });
  it("computes units, write ratio and storage without dividing by zero", () => {
    expect(capacityEstimate(experience.capacity)).toEqual({
      daily: 864000,
      averageQps: 10,
      peakQps: 50,
      writes: 86400,
      readWriteRatio: 9,
      storageGB: 2.592,
      peakMBps: 0.05,
    });
    expect(
      capacityEstimate({ ...experience.capacity, writePercent: 0 })
        .readWriteRatio,
    ).toBeNull();
  });
  it("rejects incomplete, unsafe and broken content before rendering", () => {
    expect(validExperience(experience)).toBe(true);
    expect(
      validExperience({
        ...experience,
        steps: [{ ...experience.steps[0], snapshot: "missing" }],
      }),
    ).toBe(false);
    expect(validExperience({ ...experience, failures: [] })).toBe(false);
    expect(
      validProblems(
        pilotCatalog.problems,
        pilotCatalog.collections,
        pilotCatalog.lessons,
      ),
    ).toBe(true);
    expect(
      validProblems([null], pilotCatalog.collections, pilotCatalog.lessons),
    ).toBe(false);
    expect(
      validProblems(
        [{ ...planned, lessonSlug: "url-shortener" }],
        pilotCatalog.collections,
        pilotCatalog.lessons,
      ),
    ).toBe(false);
    expect(
      validProblems(
        [{ ...reference, related: ["broken"] }],
        pilotCatalog.collections,
        pilotCatalog.lessons,
      ),
    ).toBe(false);
  });
});
