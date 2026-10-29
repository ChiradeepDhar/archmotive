import type {
  DesignProblem,
  ProblemExperience,
  Lesson,
} from "@/system-design/types";
import { lessons, graph, hash, catalog } from "./fixtures";
export const experience: ProblemExperience = {
  version: 1,
  prompt: "Design a recoverable reservation.",
  opening: "Clarify ownership first.",
  scope: ["Hold one resource"],
  nonGoals: ["Global writes"],
  requirements: [
    {
      name: "Correctness",
      target: "One owner",
      why: "Avoid a conflicting claim.",
    },
  ],
  clarifications: [
    { question: "Exact resources?", answer: "Yes.", why: "We need ownership." },
  ],
  capacity: {
    users: 86400,
    requests: 10,
    peak: 5,
    writePercent: 10,
    bytes: 1000,
    retentionDays: 30,
    note: "Illustrative inputs",
  },
  snapshots: [
    {
      id: "initial",
      title: "Initial claim",
      graph,
      explanation: "One authority",
    },
    {
      id: "recovery",
      title: "Recovery boundary",
      graph: { ...graph, nodes: graph.nodes.slice(0, 3) },
      explanation: "Resolve ambiguity",
    },
  ],
  steps: [
    {
      id: "scope",
      title: "Clarify ownership",
      snapshot: "initial",
      dialogue: [
        { speaker: "Interviewer", text: "What is the invariant?" },
        { speaker: "Candidate", text: "One active owner per resource." },
      ],
      reasoning: "The store serializes claims.",
      decision: "Use an authoritative write.",
      alternative: "A versioned conditional update.",
      tradeoff: "Contention requires bounded retries.",
      tip: "Trace the race.",
      task: "Choose the authority.",
      hint: "Who can reject the second claim?",
      choices: [
        {
          label: "Cache check only",
          feedback:
            "Unsafe because checking a cache does not atomically claim ownership.",
        },
        {
          label: "Transactional claim",
          feedback:
            "Defensible when checking and claiming share the authoritative transaction.",
        },
      ],
    },
    {
      id: "recovery",
      title: "Recover a timeout",
      snapshot: "recovery",
      dialogue: [
        { speaker: "Interviewer", text: "The response was lost." },
        {
          speaker: "Candidate",
          text: "Reconcile the original operation identity.",
        },
      ],
      reasoning: "A timeout does not prove failure.",
      decision: "Reuse identity.",
      alternative: "Query status.",
      tradeoff: "Recovery may take time.",
      tip: "Name the uncertainty.",
      task: "Record a recovery policy.",
      hint: "Do not invent a new charge.",
      choices: [
        { label: "New operation", feedback: "Can repeat the business effect." },
        {
          label: "Same identity",
          feedback:
            "Permits safe lookup and retry under the specified contract.",
        },
      ],
    },
  ],
  failures: [
    {
      id: "timeout",
      title: "Response lost",
      question: "What is known?",
      hint: "Only the response is missing.",
      answer: "Reconcile the same operation.",
      snapshot: "recovery",
    },
  ],
  decisions: [
    {
      question: "Where is authority?",
      choice: "Store",
      alternative: "Versioned updates",
      tradeoff: "Wait or retry",
    },
  ],
  summary: "A bounded, authoritative design.",
};
export const pilotLesson: Lesson = { ...lessons[1], experience };
export const reference: DesignProblem = {
  id: "url-shortener",
  title: "URL shortener",
  summary: "Create and resolve links.",
  type: "HLD",
  level: "SDE1",
  domain: "Web",
  difficulty: "Beginner",
  minutes: 50,
  concepts: ["Uniqueness"],
  prerequisites: ["request-journey"],
  related: ["rate-limiter"],
  aliases: ["TinyURL"],
  collections: ["essential"],
  variants: [
    { id: "basic", title: "TinyURL", level: "SDE1", focus: "One region." },
    {
      id: "global",
      title: "Global short links",
      level: "SDE3",
      focus: "Cross-region ownership.",
    },
  ],
  status: "reference",
  lessonSlug: "url-shortener",
};
export const planned: DesignProblem = {
  ...reference,
  id: "rate-limiter",
  title: "Rate limiter",
  aliases: ["Token bucket"],
  related: ["url-shortener"],
  status: "planned",
  lessonSlug: undefined,
};
export const pilotCatalog = {
  ...catalog,
  problems: [reference, planned],
  collections: [
    {
      id: "essential",
      title: "Essential problems",
      description: "A flexible path.",
    },
  ],
  lessons: catalog.lessons.map((l) =>
    l.slug === pilotLesson.slug
      ? {
          ...l,
          path: `assets/${hash(JSON.stringify(pilotLesson))}.json`,
          sha256: hash(JSON.stringify(pilotLesson)),
          bytes: Buffer.byteLength(JSON.stringify(pilotLesson)),
        }
      : l,
  ),
};
export const pilotFetch = async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("catalog.json"))
    return new Response(JSON.stringify(pilotCatalog));
  const entry = pilotCatalog.lessons.find((l) => url.endsWith(l.path));
  const body =
    entry?.slug === pilotLesson.slug
      ? pilotLesson
      : lessons.find((l) => l.slug === entry?.slug);
  return body
    ? new Response(JSON.stringify(body))
    : new Response("missing", { status: 404 });
};
