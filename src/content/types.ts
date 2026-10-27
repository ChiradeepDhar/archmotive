import type { ConceptId, ScenarioDef } from "@/engine/scenario";
import type { ProjectFiles } from "@/engine/types";

export interface Hint {
  title: string;
  body: string;
}

interface MissionBase {
  id: string;
  title: string;
  concepts: ConceptId[];
  /** Honest estimate for someone comfortable with JavaScript. */
  minutes: number;
  incident: string;
  requirements: string[];
  scenario: ScenarioDef;
  hints: Hint[];
  takeaways: string[];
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
