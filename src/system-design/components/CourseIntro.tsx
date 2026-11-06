// The top of the HLD and LLD pages: the course at a glance, the three steps, and how every problem is
// broken down (docs/ACADEMY_FORMAT.md). The problem library follows it.
import { Link } from "react-router-dom";
import { useOpenAccess } from "@/app/openAccess";
import { lessonPath } from "../catalog";
import { problemMatches } from "../pilot-model";
import type { AcademyCatalog } from "../types";

const BREAKDOWN = {
  HLD: [
    ["Frame the problem", "What it must do, the scale it must hold, and what we leave out."],
    ["Contracts and data", "The API a client calls, the data it touches, numbers you can say aloud."],
    ["First working design", "One step per requirement, until every requirement is met."],
    ["Deep dives", "The hard questions, answered at SDE-1, SDE-2 and SDE-3 depth."],
    ["Failure drill", "What breaks, how far the damage spreads, and what the system does next."],
    ["Final design", "The whole picture, and a 60-second way to say it."],
    ["Levels and follow-ups", "What each level is expected to show, and where interviewers push next."],
  ],
  LLD: [
    ["Frame the problem", "Use cases first, and what is out of scope, before any class exists."],
    ["Invariants first", "The promises the model must never break. They decide the design."],
    ["Entities and responsibilities", "The nouns that matter, and the one job each one owns."],
    ["Class diagram", "Relationships, cardinalities and the interfaces between them."],
    ["Patterns that earn their place", "The patterns we use for a reason, and the ones we skip."],
    ["Working code", "A complete, runnable slice of the core flow. No pseudo-code."],
    ["Run and test", "The tests an interviewer tries first, and why they pass."],
    ["Concurrency and failure", "Where threads collide, and how the model stays correct."],
  ],
} as const;

const EXAMPLE = { HLD: "url-shortener", LLD: "parking-lot" } as const;

const FAQ = {
  HLD: [
    ["How is this different from LLD?", "High-level design is about services, data and traffic: what talks to what, and what happens at scale or under failure. Low-level design is about classes and code inside one service."],
    ["What is free?", "Every foundation lesson and the URL shortener case study, with a free account. Premium opens every case study as it is released."],
    ["Why are some problems marked Coming soon?", "Their question, variants and recommended foundations are ready; the full walkthrough is still being written. Bookmark them and they will be waiting."],
  ],
  LLD: [
    ["How is this different from HLD?", "Low-level design is the inside of one service: classes, invariants, concurrency and working code. High-level design is the system around it."],
    ["What is free?", "Every foundation lesson and the parking lot case study, with complete Java 17 code, with a free account. Premium opens every case study as it is released."],
    ["Which language is used?", "Reference implementations are in Java 17 today; the reasoning applies to any object-oriented language."],
  ],
} as const;

export function CourseIntro({ catalog, track }: { catalog: AcademyCatalog; track: "HLD" | "LLD" }) {
  const lessons = catalog.lessons.filter((l) => l.track === track);
  const foundations = lessons.filter((l) => l.type === "Foundation");
  const studies = lessons.filter((l) => l.type === "Case study");
  const problems = (catalog.problems ?? []).filter((p) => problemMatches(p, { type: track }));
  const ready = problems.filter((p) => p.status !== "planned").length;
  const example = catalog.lessons.find((l) => l.slug === EXAMPLE[track]);
  const steps = BREAKDOWN[track];
  return (
    <section className="sd-course" aria-labelledby="course-title">
      <span className="sd-section-label">{track === "HLD" ? "HIGH-LEVEL DESIGN" : "LOW-LEVEL DESIGN"}</span>
      <h1 id="course-title">
        {track === "HLD" ? "Design systems the way" : "Turn requirements into code"}
        <br />
        <em>{track === "HLD" ? "a senior engineer explains them." : "an interviewer trusts."}</em>
      </h1>
      <p className="sd-course-lede">
        {track === "HLD"
          ? "A clear method, the building blocks behind it, and real interview problems broken down the same way every time, so you always know where you are."
          : "Invariants, objects and patterns used for a reason, then real machine-coding problems built from a blank file to running, tested code."}
      </p>
      <dl className="sd-course-counts">
        <div>
          <dt>Case studies ready</dt>
          <dd>{studies.length}</dd>
        </div>
        <div>
          <dt>Foundation lessons</dt>
          <dd>{foundations.length}</dd>
        </div>
        <div>
          <dt>Problems in the library</dt>
          <dd>
            {problems.length}
            <small> · {ready} with a walkthrough</small>
          </dd>
        </div>
      </dl>

      <ol className="sd-course-path">
        <li>
          <span>01</span>
          <h2>See the method once</h2>
          <p>Read one complete case study end to end. It is free.</p>
          {example && <Link to={lessonPath(example)}>Start with {example.title.replace(/^Design an? /, "the ")} →</Link>}
        </li>
        <li>
          <span>02</span>
          <h2>Build your toolkit</h2>
          <p>{foundations.length} short foundation lessons, each tied to a decision you will make.</p>
          <Link to={`/system-design?area=learn&track=${track}`}>Open the foundations →</Link>
        </li>
        <li>
          <span>03</span>
          <h2>Practise real problems</h2>
          <p>Interview questions by area. Each one is broken down the same way.</p>
          <a href="#problem-library">Browse the library ↓</a>
        </li>
      </ol>

      <div className="sd-course-breakdown">
        <span className="sd-section-label">HOW EVERY {track} PROBLEM IS BROKEN DOWN</span>
        <ol>
          {steps.map(([title, text]) => (
            <li key={title}>
              <strong>{title}</strong>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>

      {!!foundations.length && (
        <div className="sd-course-toolkit">
          <span className="sd-section-label">YOUR TOOLKIT · {foundations.length} READY</span>
          <div>
            {foundations.map((l) => (
              <Link key={l.slug} to={lessonPath(l)}>
                {l.title}
                <small>{l.minutes} min</small>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function CourseFaq({ track }: { track: "HLD" | "LLD" }) {
  // Open access (migration 0021): say so where learners ask what is free.
  const openAccess = useOpenAccess();
  return (
    <section className="sd-course-faq" aria-labelledby="course-faq">
      <span id="course-faq" className="sd-section-label">
        QUESTIONS
      </span>
      {FAQ[track].map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>
            {a}
            {openAccess && q === "What is free?" ? " For a limited time, every Premium case study is free with an account too." : ""}
          </p>
        </details>
      ))}
    </section>
  );
}
