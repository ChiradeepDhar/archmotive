export type Track = "HLD" | "LLD";
export type Level = "Beginner" | "Intermediate" | "Advanced";
export type ComponentKind =
  | "client"
  | "edge"
  | "service"
  | "database"
  | "cache"
  | "queue"
  | "worker"
  | "observer";
export type ArchitectureNode = {
  id: string;
  label: string;
  kind: ComponentKind;
  x: number;
  y: number;
  purpose: string;
  why: string;
  failure: string;
  alternatives: string;
  avoid: string;
  group?: string;
};
export interface ArchitectureEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  async?: boolean;
}
export interface Architecture {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  path: string[];
}
export interface Stage {
  title: string;
  pressure: string;
  change: string;
  benefit: string;
  cost: string;
  question: string;
  graph: Architecture;
  added: string[];
}
/** A figure is either Mermaid source or a designed system figure (data, drawn by SystemFigure). */
export interface Diagram {
  id: string;
  title: string;
  /** Mermaid source (sequence, state, entity diagrams). */
  source?: string;
  /** A designed architecture figure: icons, coloured paths, numbered steps. */
  system?: SystemFigureSpec;
  caption: string;
}
export type FigureNodeKind =
  | "user"
  | "client"
  | "edge"
  | "service"
  | "worker"
  | "database"
  | "cache"
  | "queue"
  | "store"
  | "external"
  | "observer";
/** write: the creation path · read: the redirect path · async: background work · fail: what goes wrong. */
export type FigurePathStyle = "write" | "read" | "async" | "fail" | "plain";
export interface SystemFigureSpec {
  width: number;
  height: number;
  /** Positions are node centres, in the figure's own units. */
  nodes: { id: string; label: string; sub?: string; kind: FigureNodeKind; x: number; y: number }[];
  edges: { from: string; to: string; label?: string; step?: number; style?: FigurePathStyle; bend?: number }[];
  groups?: { label: string; x: number; y: number; w: number; h: number; tone?: "write" | "read" | "async" | "data" | "plain" }[];
}
export interface Section {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
  callout?: { title: string; text: string };
  diagram?: Diagram;
  table?: { headers: string[]; rows: string[][] };
  code?: { language: string; text: string };
  // The Archmotive lesson format. Every field is optional, so older lessons render unchanged.
  /** The numbered part this section belongs to ("Frame the problem"); consecutive sections share its heading. */
  part?: string;
  /** What it is and why it matters, in a sentence or two, before anything else. */
  oneLiner?: string;
  /** What the interviewer actually says at this point, shown as their line in the conversation. */
  asks?: string;
  /** What the reader can now do, said plainly, to mark progress through the lesson. */
  checkpoint?: string;
  /** What this design deliberately leaves out. */
  notInScope?: string[];
  /** A question to think about before reading on, and our answer, shown on request. */
  yourMove?: { prompt: string; take: string };
  /**
   * The same question answered at each level, each with where that answer stops being enough. A rung
   * can be a full approach: a title, explanation paragraphs and its own figure.
   */
  ladder?: { level: EngineeringLevel; title?: string; answer: string; detail?: string[]; figure?: Diagram; breaks?: string }[];
  /** Numbered figures shown after the section text, in order. */
  figures?: Diagram[];
  /** Where candidates slip. */
  trap?: string;
  /** How real systems handle it. */
  inProduction?: string;
  /** One or two sentences to say out loud in the interview. */
  sayIt?: string;
  /** Practice exercises that recreate this failure in code. */
  breakIt?: string[];
}
export interface KnowledgeCheck {
  id: string;
  prompt: string;
  options: string[];
  answer: number;
  explanation: string;
}
export interface Lesson {
  slug: string;
  title: string;
  summary: string;
  track: Track;
  type: "Foundation" | "Case study";
  level: Level;
  minutes: number;
  tags: string[];
  prerequisites: string[];
  outcomes: string[];
  sections: Section[];
  quiz: KnowledgeCheck[];
  architecture?: Architecture;
  evolved?: Architecture;
  stages?: Stage[];
  java?: boolean;
  examples?: CodeAsset[];
  questions?: InterviewQuestion[];
  glossary?: { term: string; definition: string }[];
  references?: { title: string; url: string }[];
  experience?: ProblemExperience;
  /** "premium" needs an entitlement (migration 0019); a lesson without it is free with an account. */
  access?: "free" | "premium";
  /** Practice exercise ids that put the lesson to work, shown as "Practise this". */
  practice?: string[];
}
export interface CodeAsset {
  name: string;
  language: string;
  path: string;
  sha256: string;
  bytes: number;
}
export interface InterviewQuestion {
  id: string;
  level: "SDE1" | "SDE2" | "SDE3";
  prompt: string;
  answer: string[];
  followUp: string;
  trap: string;
}
export type LessonSummary = Pick<
  Lesson,
  | "slug"
  | "title"
  | "summary"
  | "track"
  | "type"
  | "level"
  | "minutes"
  | "tags"
  | "prerequisites"
  | "outcomes"
  | "java"
  | "access"
  | "practice"
> & {
  path: string;
  sha256: string;
  bytes: number;
  questionCount: number;
  wordCount: number;
  /** The opening of the first section, readable without signing in. */
  preview?: LessonPreview;
  /** Section titles, public so a locked lesson can show what it covers. */
  outline?: string[];
};
export interface LessonPreview {
  title: string;
  paragraphs: string[];
}
export interface AcademyCatalog {
  schemaVersion: 1;
  revision: string;
  lessons: LessonSummary[];
  roadmap: RoadmapItem[];
  problems?: DesignProblem[];
  collections?: { id: string; title: string; description: string }[];
  templates?: (Pick<CodeAsset, "path" | "sha256" | "bytes"> & {
    id: string;
    title: string;
  })[];
}
export interface RoadmapItem {
  title: string;
  track: Track;
  level: Level;
  category: "Foundation" | "Case study";
}

export type EngineeringLevel = "SDE1" | "SDE2" | "SDE3";
export interface DesignProblem {
  id: string;
  title: string;
  summary: string;
  type: "HLD" | "LLD" | "Hybrid";
  level: EngineeringLevel;
  domain: string;
  difficulty: Level;
  minutes: number;
  concepts: string[];
  prerequisites: string[];
  related: string[];
  aliases: string[];
  collections: string[];
  variants: {
    id: string;
    title: string;
    level: EngineeringLevel;
    focus: string;
  }[];
  status: "planned" | "reference" | "lesson";
  lessonSlug?: string;
}
export interface InterviewStep {
  id: string;
  title: string;
  snapshot: string;
  dialogue: { speaker: "Interviewer" | "Candidate"; text: string }[];
  reasoning: string;
  decision: string;
  alternative: string;
  tradeoff: string;
  tip: string;
  task: string;
  hint: string;
  choices: { label: string; feedback: string }[];
}
export interface ProblemExperience {
  version: 1;
  prompt: string;
  opening: string;
  scope: string[];
  nonGoals: string[];
  requirements: { name: string; target: string; why: string }[];
  clarifications: { question: string; answer: string; why: string }[];
  capacity: {
    users: number;
    requests: number;
    peak: number;
    writePercent: number;
    bytes: number;
    retentionDays: number;
    note: string;
  };
  snapshots: {
    id: string;
    title: string;
    graph: Architecture;
    explanation: string;
  }[];
  steps: InterviewStep[];
  failures: {
    id: string;
    title: string;
    question: string;
    hint: string;
    answer: string;
    snapshot: string;
  }[];
  decisions: {
    question: string;
    choice: string;
    alternative: string;
    tradeoff: string;
  }[];
  summary: string;
}
