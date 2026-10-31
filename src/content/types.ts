import type { KataBody } from "@/engine/kata/types";
import type { ExerciseCode } from "@/engine/judge";
import type { ScenarioMeta } from "@/engine/scenario";
import type { ProjectFiles } from "@/engine/types";

export interface Hint {
  title: string;
  body: string;
}

interface MissionBase {
  id: string;
  title: string;
  concepts: string[];
  /** Honest estimate for someone comfortable with JavaScript. */
  minutes: number;
  incident: string;
  requirements: string[];
  /** The scenario as data. Its build and checks run in the judge, from `code`. */
  scenario: ScenarioMeta;
  code: ExerciseCode;
  hints: Hint[];
  takeaways: string[];
  trackId: string;
  /** Registry revision this copy came from. */
  revision: number;
  premium: boolean;
}

export interface Chapter extends MissionBase {
  kind: "chapter";
  number: number;
  focus: string;
  /** Added to the learner's project when absent. Existing files are never replaced. */
  newFiles: ProjectFiles;
  newFilesNote?: string;
  /** Shown before the chapter is opened. Describes the problem, not the answer. */
  preview: string;
}

export interface Drill extends MissionBase {
  kind: "drill";
  difficulty: 1 | 2 | 3;
  /** Chapter that must be completed first, so the drill never reveals later material. */
  prerequisite: number;
  starter: ProjectFiles;
  /** What changes between daily variations. */
  variation: string;
}

export type Mission = Chapter | Drill;

export type LabLevel = "sde1" | "sde2";

export interface LabEvidence {
  kind: "log" | "data" | "note";
  title: string;
  body: string;
}

/**
 * A repository debugging lab: an incident in a realistic repository. The learner starts from
 * `starting` (published as a content module), and the lab's protected checks (`checksSource`)
 * grade their patch. Not a Mission: it runs on the lab runtime (src/engine/lab), not the simulator.
 */
export interface Lab {
  kind: "lab";
  /** Exercise id, "lab:harbour-duplicate-confirmations". */
  id: string;
  /** "harbour-duplicate-confirmations". */
  slug: string;
  title: string;
  level: LabLevel;
  minutes: number;
  concepts: string[];
  summary: string;
  /** The incident as reported: symptoms and the ask, never the file to change. */
  incident: string;
  evidence: LabEvidence[];
  /** How to reproduce it with the repository's own tools. */
  reproduce: string;
  hints: string[];
  takeaways: string[];
  /** Prompts for the write-up the learner submits with their fix. */
  writeup: Record<"reproduction" | "rootCause" | "fix" | "validation", string>;
  repo: { name: string; title: string; company?: string; files: number; lines: number };
  /** Lab runtime version the content was written against. */
  runtime: number;
  starting: Record<string, string>;
  checksSource: string;
  checks: { id: string; title: string; kind: "reproducer" | "regression" | "variant"; description?: string }[];
  trackId: string;
  revision: number;
  premium: boolean;
}

/**
 * A kata: a short design exercise in TypeScript, JavaScript or Python. Its scenarios are language
 * neutral (src/engine/kata); hidden scenarios and references never reach the browser.
 */
export interface Kata extends KataBody {
  kind: "kata";
  /** Exercise id, "kata:lru-cache". */
  id: string;
  /** "lru-cache". */
  slug: string;
  minutes: number;
  concepts: string[];
  trackId: string;
  revision: number;
  premium: boolean;
}

/** A catalog row: what lists, the dashboard and progress rules need, without the exercise itself. */
export interface CatalogEntry {
  /** Mission id: "ch3" for chapters, "drill:webhook-storm" for drills. */
  id: string;
  /** The id inside the track: "ch3", "webhook-storm". */
  slug: string;
  trackId: string;
  kind: "chapter" | "drill" | "lab" | "kata";
  number: number | null;
  title: string;
  summary: string;
  focus: string | null;
  difficulty: number | null;
  /** Labs only. */
  level: LabLevel | null;
  concepts: string[];
  minutes: number;
  prerequisite: number | null;
  premium: boolean;
  position: number;
  revision: number;
  scenarioId: string;
  scenarioVersion: number;
}

export interface ConceptInfo {
  id: string;
  title: string;
  summary: string;
}

export interface TrackInfo {
  id: string;
  title: string;
  company: string | null;
  summary: string;
}

export interface Catalog {
  tracks: TrackInfo[];
  concepts: ConceptInfo[];
  exercises: CatalogEntry[];
}
