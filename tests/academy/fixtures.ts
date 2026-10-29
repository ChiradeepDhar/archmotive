import { createHash } from "node:crypto";
import type {
  AcademyCatalog,
  Architecture,
  Lesson,
  LessonSummary,
} from "@/system-design/types";
import { component } from "@/system-design/components/component-catalog";
export const graph: Architecture = {
  nodes: [
    component("client", "Client", "client", 0, 0, "Caller"),
    component("app", "Service", "service", 250, 0, "Business rules"),
    component("db", "Database", "database", 500, 0, "Durability"),
    component("cache", "Lookup cache", "cache", 250, 150, "Repeated reads"),
  ],
  edges: [
    { id: "request", source: "client", target: "app", label: "request" },
    { id: "read", source: "app", target: "db", label: "read" },
  ],
  path: ["request", "read"],
};
export const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const foundation: Lesson = {
  slug: "request-journey",
  title: "Follow one request",
  summary: "Network and request boundaries",
  track: "HLD",
  type: "Foundation",
  level: "Beginner",
  minutes: 20,
  tags: ["HTTP"],
  prerequisites: [],
  outcomes: ["Trace a request"],
  sections: [
    {
      id: "contract",
      title: "Define the contract",
      paragraphs: ["A request can have an uncertain outcome."],
    },
  ],
  quiz: [
    {
      id: "check",
      prompt: "What does a timeout prove?",
      options: ["No effect", "No response observed"],
      answer: 1,
      explanation:
        "The caller did not observe a response; an effect may still have committed.",
    },
  ],
  questions: [
    {
      id: "theory",
      level: "SDE2",
      prompt: "How should a repeat request behave?",
      answer: [
        "Return the existing committed result for the same operation identity.",
      ],
      trap: "Assuming no effect after a timeout.",
      followUp: "What happens across a restart?",
    },
  ],
  glossary: [
    { term: "Deadline", definition: "The latest useful completion time." },
  ],
};
export const lessons: Lesson[] = [
  foundation,
  {
    ...foundation,
    slug: "url-shortener",
    title: "Design a URL shortener",
    summary: "An API with hot reads",
    type: "Case study",
    prerequisites: ["request-journey"],
    architecture: graph,
    evolved: graph,
  },
  {
    ...foundation,
    slug: "parking-lot",
    title: "Design a parking lot",
    track: "LLD",
    type: "Case study",
    tags: ["Java"],
  },
  {
    ...foundation,
    slug: "scale-from-zero",
    title: "Scale from zero",
    type: "Case study",
    prerequisites: ["request-journey"],
    stages: [
      {
        title: "Start with one server",
        pressure: "Initial load",
        change: "One server",
        benefit: "Simple",
        cost: "One failure domain",
        question: "What fails?",
        added: ["app"],
        graph: {
          nodes: graph.nodes.slice(0, 2),
          edges: graph.edges.slice(0, 1),
          path: ["request"],
        },
      },
      {
        title: "Give data its own home",
        pressure: "Durability",
        change: "Database",
        benefit: "Durable state",
        cost: "Network",
        question: "What times out?",
        added: ["db"],
        graph,
      },
    ],
  },
];
export const assets = new Map<string, string>();
export const catalog: AcademyCatalog = {
  schemaVersion: 1,
  revision: hash("fixture"),
  roadmap: [],
  lessons: lessons.map((lesson) => {
    const body = JSON.stringify(lesson),
      sha256 = hash(body),
      path = `assets/${sha256}.json`;
    assets.set(path, body);
    const {
      sections,
      quiz,
      questions,
      glossary,
      architecture,
      evolved,
      stages,
      ...metadata
    } = lesson;
    return {
      ...metadata,
      path,
      sha256,
      bytes: Buffer.byteLength(body),
      questionCount: questions?.length ?? 0,
      wordCount: 100,
    } as LessonSummary;
  }),
};
export const fixtureFetch = async (input: RequestInfo | URL) => {
  const path = new URL(String(input)).pathname.replace(/^\/__academy\//, "");
  const body =
    path === "catalog.json" ? JSON.stringify(catalog) : assets.get(path);
  return new Response(body ?? "Missing", {
    status: body ? 200 : 404,
    headers: { "Content-Type": "application/json" },
  });
};
