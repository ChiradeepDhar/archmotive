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

/** A catalog row: what lists, the dashboard and progress rules need, without the exercise itself. */
export interface CatalogEntry {
  /** Mission id: "ch3" for chapters, "drill:webhook-storm" for drills. */
  id: string;
  /** The id inside the track: "ch3", "webhook-storm". */
  slug: string;
  trackId: string;
  kind: "chapter" | "drill";
  number: number | null;
  title: string;
  summary: string;
  focus: string | null;
  difficulty: number | null;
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
