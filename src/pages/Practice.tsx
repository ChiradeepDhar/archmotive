import { useState } from "react";
import { Link } from "react-router-dom";
import { CONCEPTS, CONCEPT_IDS, DRILLS, chapterByNumber } from "@/content";
import type { ConceptId } from "@/engine/scenario";
import { useApp } from "@/app/AppContext";
import { isDrillUnlocked } from "@/app/progress";
import { Badge, Panel } from "@/ui/kit";

export function Practice() {
  const { progress } = useApp();
  const [concept, setConcept] = useState<ConceptId | "all">("all");
  const [status, setStatus] = useState<"all" | "open" | "completed">("all");
  const [maxMinutes, setMaxMinutes] = useState(30);
  const [difficulty, setDifficulty] = useState<0 | 1 | 2 | 3>(0);

  const list = DRILLS.filter((d) => concept === "all" || d.concepts.includes(concept))
    .filter((d) => d.minutes <= maxMinutes)
    .filter((d) => !difficulty || d.difficulty === difficulty)
    .filter((d) => {
      const done = progress.drills[d.id]?.status === "completed";
      return status === "all" || (status === "completed" ? done : !done);
    });
  const unlocked = list.filter((d) => isDrillUnlocked(progress, d));
  const locked = list.filter((d) => !isDrillUnlocked(progress, d));

  const select = "h-8 rounded-md border border-line bg-panel px-2 text-sm";
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Practice library</h1>
      <p className="mt-1 text-sm text-muted">Short incidents in a sister team's service. Each drill unlocks after the chapter that teaches its concept.</p>
      <div className="mt-5 flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1">
          Concept
          <select className={select} value={concept} onChange={(e) => setConcept(e.target.value as ConceptId | "all")}>
            <option value="all">All concepts</option>
            {CONCEPT_IDS.map((c) => (
              <option key={c} value={c}>
                {CONCEPTS[c].title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Difficulty
          <select className={select} value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value) as 0 | 1 | 2 | 3)}>
            <option value={0}>Any</option>
            <option value={1}>Warm-up</option>
            <option value={2}>Standard</option>
            <option value={3}>Tricky</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Time
          <select className={select} value={maxMinutes} onChange={(e) => setMaxMinutes(Number(e.target.value))}>
            <option value={30}>Any length</option>
            <option value={10}>10 minutes or less</option>
            <option value={15}>15 minutes or less</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Status
          <select className={select} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">All</option>
            <option value="open">Not completed</option>
            <option value="completed">Completed</option>
          </select>
        </label>
      </div>

      <ul className="mt-6 grid gap-3 md:grid-cols-2">
        {unlocked.map((d) => (
          <li key={d.id}>
            <Panel className="h-full p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="font-medium">{d.title}</h2>
                  <p className="mt-1 text-xs text-muted">{d.incident}</p>
                </div>
                {progress.drills[d.id]?.status === "completed" && <Badge tone="ok">done</Badge>}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                {d.concepts.map((c) => (
                  <Badge key={c} tone="accent">
                    {CONCEPTS[c].title}
                  </Badge>
                ))}
                <Badge>{d.minutes} min</Badge>
                <Badge>{["", "warm-up", "standard", "tricky"][d.difficulty]}</Badge>
                <Link to={`/m/drill:${d.id}`} className="ml-auto text-sm text-accent underline">
                  Open
                </Link>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
      {unlocked.length === 0 && <p className="mt-6 text-sm text-muted">No unlocked drills match these filters.</p>}

      {locked.length > 0 && (
        <>
          <h2 className="mt-10 text-sm font-semibold">Not unlocked yet ({locked.length})</h2>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {locked.map((d) => (
              <li key={d.id}>
                {d.title} · unlocks after chapter {d.prerequisite}, {chapterByNumber(d.prerequisite)?.title}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
