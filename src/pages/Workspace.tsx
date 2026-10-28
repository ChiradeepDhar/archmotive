import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ExerciseLogicError, RunnerUnavailableError } from "@/engine/client";
import { HANDLER_FILES } from "@/engine/contract";
import type { GradeResult } from "@/engine/grade";
import type { VisualMetric } from "@/engine/judge";
import type { BuiltScenario, ProjectFiles, RunTrace } from "@/engine/types";
import { missionId, type Catalog, type CatalogEntry, type Mission } from "@/content";
import { ContentUnavailableError, loadMission } from "@/content/registry";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { CatalogGate } from "@/ui/ContentState";
import {
  applyRobust,
  applyRun,
  dailySeed,
  dateKey,
  isChapterUnlocked,
  isDrillUnlocked,
  observeConcepts,
  type Celebration,
} from "@/app/progress";
import { regradeRun, runMission } from "@/app/run";
import { db, uid, workspaceKey, type CheckpointRec, type RunRec, type WorkspaceRec } from "@/app/store";
import { Badge, Button, Kbd, cx } from "@/ui/kit";
import { StorageNotice, ThemeToggle } from "@/ui/Layout";
import { MigrationBanner, SyncBadge } from "@/ui/Account";
import { Logo } from "@/ui/kit";
import { useDarkTheme } from "@/ui/useDarkTheme";
import { NotFound } from "./NotFound";
import CodeEditor from "@/workspace/CodeEditor";
import { Brief, type BriefTab } from "@/workspace/Brief";
import { Results, type ResultTab } from "@/workspace/Results";
import { Compare } from "@/workspace/Compare";
import { Coach } from "@/workspace/Coach";
import { Protection } from "@/workspace/Protection";
import { SolutionConfirm, SolutionPanel } from "@/workspace/Solution";
import { SolutionError, forfeited, revealSolution, withReveals, type RevealedSolution } from "@/app/solutions";
import { supabase } from "@/app/supabase";

const FILE_RE = /^src\/[a-z0-9_-]+(\/[a-z0-9_-]+)*\.(js|ts)$/i;
/** The editor/results divider: the share of the height given to the editor. */
const SPLIT_DEFAULT = 0.52;
const SPLIT_MIN = 0.1;
const SPLIT_MAX = 0.9;

export default function Workspace() {
  return (
    <CatalogGate>
      <WorkspaceLoader />
    </CatalogGate>
  );
}

/** Resolves the exercise from the catalog, checks it is unlocked, then loads it (cached after the first time). */
function WorkspaceLoader() {
  const { missionId: id = "" } = useParams();
  const { entry, source } = useContent();
  const { progress, ready } = useApp();
  const e = entry(id);
  const unlocked = !!e && (e.kind === "chapter" ? isChapterUnlocked(progress, e.number!) : isDrillUnlocked(progress, e));
  const [loaded, setLoaded] = useState<{ key: string; mission?: Mission; error?: ContentUnavailableError } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = e ? `${e.id}@${e.revision}` : "";

  useEffect(() => {
    if (!e || !source || !ready || !unlocked) return;
    let live = true;
    loadMission(source, e).then(
      (mission) => live && setLoaded({ key, mission }),
      (err) => live && setLoaded({ key, error: err instanceof ContentUnavailableError ? err : new ContentUnavailableError(String(err), "broken") }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source, ready, unlocked, attempt]);

  if (!e) return <NotFound />;
  if (!ready) return <div className="p-8 text-sm text-muted">Loading…</div>;
  if (!unlocked) return <Locked entry={e} />;
  if (loaded?.key === key && loaded.error) return <ExerciseProblem entry={e} error={loaded.error} retry={() => setAttempt((a) => a + 1)} />;
  if (loaded?.key !== key || !loaded.mission) return <div role="status" className="p-8 text-sm text-muted">Opening {e.title}…</div>;
  return <WorkspaceInner key={key} mission={loaded.mission} />;
}

function ExerciseProblem({ entry, error, retry }: { entry: CatalogEntry; error: ContentUnavailableError; retry: () => void }) {
  return (
    <div className="am-content-state text-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{entry.kind === "chapter" ? `Chapter ${entry.number}` : "Drill"}</p>
      <h1 className="mt-1 text-2xl font-semibold">{entry.title}</h1>
      <p className="mt-3">{entry.summary}</p>
      <div role="alert" className="mt-5 rounded-md border border-line bg-panel p-4">
        <p>{error.message}</p>
        {error.reason === "locked" ? (
          <Link to="/premium" className="mt-3 inline-block text-accent underline">
            See what Premium includes
          </Link>
        ) : error.reason === "update" ? (
          <Button size="sm" variant="primary" className="mt-3" onClick={() => location.reload()}>
            Reload to update
          </Button>
        ) : error.reason !== "missing" ? (
          <Button size="sm" className="mt-3" onClick={retry}>
            Try again
          </Button>
        ) : null}
      </div>
      <Link to="/practice" className="mt-5 inline-block text-accent underline">
        Back to the practice library
      </Link>
    </div>
  );
}

function Locked({ entry }: { entry: CatalogEntry }) {
  const { gated, openSignIn } = useApp();
  const content = useContent();
  const needs = content.entry(`ch${entry.kind === "chapter" ? entry.number! - 1 : entry.prerequisite}`);
  return (
    <div className="am-content-state">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{entry.kind === "chapter" ? `Chapter ${entry.number}` : "Daily drill"}</p>
      <h1 className="mt-1 text-2xl font-semibold">{entry.title}</h1>
      <p className="mt-3 text-sm">{entry.summary}</p>
      <p className="mt-4 text-sm text-muted">
        Opens after you complete chapter {needs?.number}: {needs?.title}. This keeps each situation building on code you have already written.
      </p>
      {gated && (
        <div className="mt-5 rounded-md border border-line bg-panel p-4 text-sm">
          <p>Already completed it? Your progress is in your account.</p>
          <Button size="sm" variant="primary" className="mt-3" onClick={() => openSignIn("progress")}>
            Sign in to continue
          </Button>
        </div>
      )}
      <Link to={needs ? `/m/${needs.id}` : "/app"} className="mt-5 inline-block text-sm text-accent underline">
        Go to chapter {needs?.number}
      </Link>
    </div>
  );
}

interface Shown {
  trace: RunTrace;
  result: GradeResult;
  metrics?: VisualMetric[] | null;
  built?: BuiltScenario;
  fromHistory?: number;
}

function WorkspaceInner({ mission }: { mission: Mission }) {
  const { owner, progress, setProgress, prefs, announce, ready, requireSignIn, syncNow, account, cloud } = useApp();
  const content = useContent();
  const catalog = content.catalog as Catalog;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const mId = missionId(mission);
  const isChapter = mission.kind === "chapter";
  const wsKey = isChapter ? workspaceKey(owner, "project") : workspaceKey(owner, "drill", mission.id);
  const dark = useDarkTheme();

  const [ws, setWs] = useState<WorkspaceRec | null>(null);
  const wsRef = useRef<WorkspaceRec | null>(null);
  wsRef.current = ws;
  const [addedNote, setAddedNote] = useState<string>();
  const [saveState, setSaveState] = useState<"saved" | "unsaved" | "saving" | "error">("saved");
  const [running, setRunning] = useState<false | "run" | "stress">(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [runnerError, setRunnerError] = useState<string | null>(null);
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const [summaryHidden, setSummaryHidden] = useState(false);
  useEffect(() => setSummaryHidden(false), [celebrations]);
  const [stress, setStress] = useState<{ passed: number; total: number; failedSeeds: number[] } | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointRec[]>([]);
  const [runs, setRuns] = useState<RunRec[]>([]);
  const [allRuns, setAllRuns] = useState<RunRec[]>([]);
  const [briefTab, setBriefTab] = useState<BriefTab>("brief");
  const [resultTab, setResultTab] = useState<ResultTab>("checks");
  const [compare, setCompare] = useState<{ before: { label: string; files: ProjectFiles }; after: { label: string; files: ProjectFiles } } | null>(null);
  const [cpLabel, setCpLabel] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<string | null>(null);
  const [newFileError, setNewFileError] = useState<string | null>(null);
  const [solution, setSolution] = useState<RevealedSolution | null>(null);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [solutionAsk, setSolutionAsk] = useState(false);
  const [solutionBusy, setSolutionBusy] = useState(false);
  const [solutionError, setSolutionError] = useState<string | null>(null);
  const [briefOpen, setBriefOpen] = useState(true);
  const [split, setSplit] = useState(SPLIT_DEFAULT);
  const splitHost = useRef<HTMLDivElement>(null);
  const sessionFirst = useRef<Map<string, string> | null>(null);

  const refreshLists = useCallback(async () => {
    const [cps, rs] = await Promise.all([db.checkpoints(wsKey), db.runs(wsKey)]);
    setCheckpoints(cps);
    setRuns(rs.filter((r) => r.missionId === mId));
    setAllRuns(await db.allRuns(owner));
  }, [wsKey, mId, owner]);

  // Load or create the workspace. Chapters add their new files only when absent.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    (async () => {
      const now = Date.now();
      let w = await db.getWorkspace(wsKey);
      const seedParam = Number(params.get("seed"));
      if (!w) {
        w = {
          key: wsKey,
          owner,
          kind: isChapter ? "project" : "drill",
          drillId: isChapter ? undefined : mission.id,
          files: isChapter ? {} : { ...mission.starter },
          seed: isChapter ? 1 : seedParam || dailySeed(dateKey(now, prefs.timeZone), mission.id),
          updatedAt: now,
        };
      } else if (!isChapter && seedParam && seedParam !== w.seed) {
        w = { ...w, seed: seedParam };
      }
      if (isChapter) {
        const offered = Object.keys(mission.newFiles);
        const added = offered.filter((f) => !(f in w!.files));
        if (added.length) {
          w = { ...w, files: { ...w.files, ...Object.fromEntries(added.map((f) => [f, mission.newFiles[f]])) }, activeFile: added[0] };
          if (mission.number > 1) setAddedNote(mission.newFilesNote ?? `Added ${added.join(", ")}.`);
        } else if (offered.length && mission.number > 1) {
          setAddedNote(`This chapter usually adds ${offered.join(", ")}. Your project already has it, so your version was kept.`);
        }
      }
      if (!w.activeFile || !(w.activeFile in w.files)) w = { ...w, activeFile: Object.keys(w.files).sort()[0] };
      await db.putWorkspace(w);
      const p = await db.getProgress(owner);
      const entry = isChapter ? p.chapters[mission.number] : p.drills[mission.id];
      if (!entry) {
        const next = structuredClone(p);
        if (isChapter) next.chapters[mission.number] = { status: "in_progress", startedAt: now };
        else next.drills[mission.id] = { status: "in_progress", startedAt: now };
        await setProgress(next);
      }
      const rs = (await db.runs(wsKey)).filter((r) => r.missionId === mId);
      if (!live) return;
      setWs(w);
      const latest = rs.find((r) => r.trace);
      if (latest?.trace && latest.scenarioVersion === mission.scenario.version) {
        const o = await regradeRun(mission, latest.trace).catch(() => null);
        if (live && o) setShown({ trace: o.trace, result: o.result, metrics: o.metrics, built: o.built, fromHistory: latest.createdAt });
      }
      refreshLists();
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, wsKey]);

  // Debounced draft save. The in-memory draft is the source of truth until the write succeeds.
  useEffect(() => {
    if (!ws || saveState !== "unsaved") return;
    const t = window.setTimeout(async () => {
      setSaveState("saving");
      try {
        await db.putWorkspace(ws);
        setSaveState((s) => (s === "saving" ? "saved" : s));
      } catch {
        setSaveState("error");
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [ws, saveState]);

  const update = (patch: Partial<WorkspaceRec>) => {
    setWs((w) => (w ? { ...w, ...patch, updatedAt: Date.now() } : w));
    setSaveState("unsaved");
  };
  const setFile = (path: string, value: string) => setWs((w) => (w ? { ...w, files: { ...w.files, [path]: value }, updatedAt: Date.now() } : w));

  const flush = async () => {
    if (!wsRef.current) return;
    try {
      await db.putWorkspace(wsRef.current);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  const doRun = useCallback(async () => {
    const w = wsRef.current;
    if (!w || running) return;
    if (!requireSignIn("run")) return;
    await flush();
    setRunning("run");
    setRunnerError(null);
    setStress(null);
    setCompare(null);
    try {
      const [o] = await runMission(mission, w.files, [w.seed]);
      const prev = (await db.runs(wsKey)).find((r) => r.missionId === mId);
      const rec: RunRec = {
        id: uid("run"),
        owner,
        workspaceKey: wsKey,
        missionId: mId,
        scenarioId: mission.scenario.id,
        scenarioVersion: mission.scenario.version,
        seed: w.seed,
        runnerVersion: o.trace.runnerVersion,
        createdAt: Date.now(),
        verdict: o.result.verdict,
        runStatus: o.result.runStatus,
        passed: o.result.passed,
        total: o.result.total,
        checks: o.result.checks.map(({ id, status, concepts, title }) => ({ id, status, concepts, title })),
        files: w.files,
        trace: o.trace,
      };
      await db.putRun(rec);
      const p = await db.getProgress(owner);
      const applied = applyRun(p, mission, prev, o.result, rec.createdAt, prefs.timeZone, catalog);
      await setProgress(applied.progress);
      if (!sessionFirst.current) sessionFirst.current = new Map(o.result.checks.map((c) => [c.title, c.status]));
      setShown({ trace: o.trace, result: o.result, metrics: o.metrics, built: o.built });
      setCelebrations(applied.celebrations);
      if (o.result.verdict === "error") setResultTab("checks");
      const fix = applied.celebrations.find((c) => c.kind === "fix");
      announce(`${o.result.headline}${fix && fix.kind === "fix" ? ` Fixed: ${fix.checks.join(", ")}.` : ""}`);
      refreshLists();
    } catch (e) {
      setRunnerError(
        e instanceof RunnerUnavailableError
          ? e.message
          : e instanceof ExerciseLogicError
            ? `${e.message} This is a problem with the exercise, not your code. Your draft is safe.`
            : `The runner failed unexpectedly: ${String(e)}. Your draft is safe.`,
      );
      announce("The run could not complete. Your draft is safe.");
    } finally {
      setRunning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mission, running, wsKey, mId, owner, prefs.timeZone, requireSignIn, catalog]);

  const doStress = async () => {
    const w = wsRef.current;
    if (!w || running) return;
    if (!requireSignIn("variations")) return;
    await flush();
    setRunning("stress");
    setRunnerError(null);
    const seeds = isChapter ? [1, 2, 3, 4, 5] : [w.seed, w.seed + 101, w.seed + 202, w.seed + 303, w.seed + 404];
    try {
      const outs = await runMission(mission, w.files, seeds);
      const failedSeeds = outs.filter((o) => o.result.verdict !== "passed").map((o) => o.trace.seed);
      setStress({ passed: outs.length - failedSeeds.length, total: outs.length, failedSeeds });
      const worst = outs.find((o) => o.result.verdict !== "passed");
      if (worst) setShown({ trace: worst.trace, result: worst.result, metrics: worst.metrics, built: worst.built });
      if (!failedSeeds.length && isChapter) {
        const r = applyRobust(await db.getProgress(owner), mission, Date.now());
        if (r.awarded) await setProgress(r.progress);
      }
      announce(`Passed ${outs.length - failedSeeds.length} of ${outs.length} variations.`);
    } catch (e) {
      setRunnerError(e instanceof RunnerUnavailableError || e instanceof ExerciseLogicError ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const saveCheckpoint = async (label: string, auto = false, files = wsRef.current?.files) => {
    if (!files) return;
    await db.putCheckpoint({ id: uid("cp"), owner, workspaceKey: wsKey, label, files, auto, missionId: mId, createdAt: Date.now() });
    await refreshLists();
    if (!auto) announce(`Checkpoint "${label}" saved.`);
  };

  const restore = async (cp: CheckpointRec) => {
    if (!ws || !requireSignIn("restore")) return;
    await saveCheckpoint(`Before restoring "${cp.label}"`, true);
    update({ files: cp.files, activeFile: Object.keys(cp.files).sort()[0] });
    announce(`Restored "${cp.label}". Your previous code was saved as an automatic checkpoint.`);
  };

  const resettable = isChapter ? Object.keys(mission.newFiles) : Object.keys(ws?.files ?? {});
  const reset = async () => {
    if (!ws || !requireSignIn("reset")) return;
    await saveCheckpoint("Before reset", true);
    if (isChapter) update({ files: { ...ws.files, ...mission.newFiles } });
    else update({ files: { ...mission.starter }, activeFile: Object.keys(mission.starter).sort()[0] });
    announce("Reset to the starting code. Your previous code was saved as an automatic checkpoint.");
  };

  const addFile = () => {
    const name = (newFile ?? "").trim();
    const path = name.startsWith("src/") ? name : `src/${name}`;
    if (!FILE_RE.test(path)) return setNewFileError("Use a name like helpers.js or lib/keys.ts (letters, digits, - or _).");
    if (ws && path in ws.files) return setNewFileError("That file already exists.");
    update({ files: { ...ws!.files, [path]: `// ${path}\n` }, activeFile: path });
    setNewFile(null);
    setNewFileError(null);
  };
  // Running or comparing takes the lower pane back from the solution.
  useEffect(() => {
    if (shown || compare) setSolutionOpen(false);
  }, [shown, compare]);

  const solved = isChapter ? progress.chapters[mission.number]?.status === "completed" : progress.drills[mission.id]?.status === "completed";
  const solutionForfeit = forfeited(progress, mId);

  // Opening a solution: before solving, ask first, because the exercise then awards no points.
  const openSolution = async (confirmed: boolean) => {
    if (!requireSignIn("solution")) return;
    if (solution) return (setSolutionOpen(true), setCompare(null));
    if (!solved && !solutionForfeit && !confirmed) return (setSolutionError(null), setSolutionAsk(true));
    const sb = supabase();
    if (!sb) return;
    setSolutionBusy(true);
    setSolutionError(null);
    try {
      // A pass made on this device must reach the server first, or it would count as an unsolved reveal.
      if (solved) await syncNow().catch(() => undefined);
      const s = await revealSolution(sb, mId);
      if (!s.solvedBefore) await setProgress(withReveals(await db.getProgress(owner), [{ exerciseId: mId, at: Date.parse(s.revealedAt) || Date.now() }]));
      setSolution(s);
      setSolutionAsk(false);
      setSolutionOpen(true);
      setCompare(null);
    } catch (e) {
      const message = e instanceof SolutionError ? e.message : "The solution could not be loaded. Try again.";
      if (solutionAsk) setSolutionError(message);
      else announce(message);
    } finally {
      setSolutionBusy(false);
    }
  };

  const handlerFiles = new Set(Object.values(HANDLER_FILES));
  const removeFile = async (path: string) => {
    if (!ws || handlerFiles.has(path)) return;
    await saveCheckpoint(`Before deleting ${path}`, true);
    const files = { ...ws.files };
    delete files[path];
    update({ files, activeFile: Object.keys(files).sort()[0] });
  };

  // Resizable editor/results split, also adjustable with the keyboard.
  const onSplitPointer = (e: React.PointerEvent) => {
    const host = splitHost.current;
    if (!host) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      setSplit(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, (ev.clientY - r.top) / r.height)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        doRun();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doRun]);

  const completed = celebrations.find((c) => c.kind === "completed");
  const fixes = celebrations.find((c) => c.kind === "fix");
  const milestones = celebrations.filter((c) => c.kind === "milestone");
  const nextChapter = isChapter ? content.entry(`ch${mission.number + 1}`) : undefined;
  const observations = useMemo(() => observeConcepts(allRuns, catalog), [allRuns, catalog]);

  const files = ws ? Object.keys(ws.files).sort() : [];
  const active = ws?.activeFile && ws.files[ws.activeFile] !== undefined ? ws.activeFile : files[0];
  const title = isChapter ? `Chapter ${mission.number} of ${content.chapters.length}` : "Daily drill";
  const saveText = { saved: "Saved on this device", unsaved: "Unsaved changes", saving: "Saving…", error: "Not saved — storage failed. Your draft is kept in this tab." }[saveState];

  return (
    <div className="am-workspace flex h-screen min-w-0 flex-col overflow-x-hidden">
      <header className="am-workspace-header flex shrink-0 items-center gap-3 overflow-x-auto border-b border-line bg-panel px-3">
        <Link to="/app" className="flex items-center gap-2" aria-label="Back to dashboard">
          <Logo />
        </Link>
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted">{title}</div>
          <h1 className="truncate text-sm font-semibold leading-tight">{mission.title}</h1>
        </div>
        <span className={cx("hidden text-[11px] md:inline", saveState === "error" ? "text-bad" : "text-muted")} aria-live="polite">
          {saveText}
        </span>
        <SyncBadge className="hidden lg:inline-flex" />
        {!isChapter && ws && <Badge>variation {ws.seed}</Badge>}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {cpLabel === null ? (
            <Button size="sm" variant="ghost" onClick={() => requireSignIn("checkpoint") && setCpLabel(`Checkpoint ${checkpoints.filter((c) => !c.auto).length + 1}`)} disabled={!ws}>
              Save checkpoint
            </Button>
          ) : (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (cpLabel.trim()) saveCheckpoint(cpLabel.trim());
                setCpLabel(null);
              }}
            >
              <label className="sr-only" htmlFor="cp-label">
                Checkpoint name
              </label>
              <input id="cp-label" autoFocus value={cpLabel} onChange={(e) => setCpLabel(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setCpLabel(null)} className="h-7 w-40 rounded border border-line bg-panel-2 px-2 text-xs" />
              <Button size="sm" type="submit">
                Save
              </Button>
            </form>
          )}
          {cloud && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openSolution(false)}
              disabled={solutionBusy}
              aria-label={solved ? "Solution (solved: viewing costs nothing)" : solutionForfeit ? "Solution (already viewed)" : "Solution (viewing before solving forfeits this exercise's points)"}
              title={solved ? "You've solved this. Viewing the solution costs nothing." : solutionForfeit ? "You've viewed this solution. This exercise awards no points." : "Viewing the solution before solving means this exercise awards no points."}
            >
              <span aria-hidden="true">{solved ? "✓" : solutionForfeit ? "◐" : "🔒"}</span> Solution
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={reset} disabled={!ws || resettable.length === 0} title={resettable.length ? "Restore the starting code (your current code is checkpointed first)" : "This chapter added no files. Restore a checkpoint instead."}>
            Reset
          </Button>
          <Button size="sm" variant="secondary" onClick={doStress} disabled={!ws || !!running} title="Run five seeded variations of this scenario">
            {running === "stress" ? "Running 5…" : "Try 5 variations"}
          </Button>
          <Button size="sm" variant="primary" onClick={doRun} disabled={!ws || !!running} aria-keyshortcuts="Control+Enter">
            {running === "run" ? "Running…" : "Run scenario"} <Kbd>Ctrl ⏎</Kbd>
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <StorageNotice />
      <MigrationBanner />
      <div className="border-b border-line bg-warn-soft px-3 py-1.5 text-xs text-warn lg:hidden">Editing is designed for screens at least 1024 px wide. You can read the brief and results here.</div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {briefOpen && (
          <aside className="am-workspace-brief max-h-[45vh] shrink-0 border-b border-line bg-panel lg:max-h-none lg:w-[360px] lg:border-b-0 lg:border-r" aria-label="Mission brief">
            <Brief
              mission={mission}
              tab={briefTab}
              onTab={setBriefTab}
              addedNote={addedNote}
              note={ws?.note ?? ""}
              onNote={(v) => update({ note: v })}
              checkpoints={checkpoints}
              runs={runs}
              onRestore={restore}
              onCompare={(cp) => requireSignIn("compare") && setCompare({ before: { label: cp.label, files: cp.files }, after: { label: "Current draft", files: ws!.files } })}
              coach={<Coach mission={mission} revision={mission.revision} files={ws?.files ?? {}} shown={shown} />}
              onOpenRun={async (r) => {
                if (r.scenarioVersion !== mission.scenario.version) return announce("That run used an older scenario version and cannot be regraded.");
                if (!r.trace) return announce("This run happened on another device; its full details stay there. The summary is in your history.");
                try {
                  const o = await regradeRun(mission, r.trace);
                  setShown({ trace: o.trace, result: o.result, metrics: o.metrics, built: o.built, fromHistory: r.createdAt });
                  setCompare(null);
                } catch (e) {
                  announce(e instanceof Error ? e.message : "That run could not be re-graded.");
                }
              }}
            />
          </aside>
        )}

        <div ref={splitHost} className="am-workspace-main flex min-h-[520px] min-w-0 flex-1 flex-col">
          <div style={{ height: `${split * 100}%` }} className="flex min-h-0 flex-col">
            <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2 py-1" role="tablist" aria-label="Project files">
              <button className="mr-1 rounded px-1.5 py-0.5 text-xs text-muted hover:bg-panel-2" onClick={() => setBriefOpen(!briefOpen)} aria-pressed={briefOpen} aria-label={briefOpen ? "Hide brief" : "Show brief"}>
                {briefOpen ? "⟨" : "⟩"}
              </button>
              {files.map((f) => (
                <span key={f} className={cx("group flex items-center rounded", f === active ? "bg-panel-2" : "")}>
                  <button role="tab" aria-selected={f === active} onClick={() => update({ activeFile: f })} className={cx("px-2 py-0.5 font-mono text-xs", f === active ? "text-ink" : "text-muted hover:text-ink")}>
                    {f.replace(/^src\//, "")}
                  </button>
                  {!handlerFiles.has(f) && (
                    <button onClick={() => removeFile(f)} className="px-1 text-xs text-muted opacity-0 hover:text-bad focus:opacity-100 group-hover:opacity-100" aria-label={`Delete ${f}`}>
                      ×
                    </button>
                  )}
                </span>
              ))}
              {newFile === null ? (
                <button onClick={() => setNewFile("")} className="rounded px-2 py-0.5 text-xs text-muted hover:bg-panel-2 hover:text-ink">
                  + file
                </button>
              ) : (
                <form className="flex items-center gap-1" onSubmit={(e) => (e.preventDefault(), addFile())}>
                  <label htmlFor="new-file" className="sr-only">
                    New file name
                  </label>
                  <input id="new-file" autoFocus placeholder="helpers.js" value={newFile} onChange={(e) => (setNewFile(e.target.value), setNewFileError(null))} onKeyDown={(e) => e.key === "Escape" && setNewFile(null)} aria-invalid={!!newFileError} aria-describedby="new-file-error" className="h-6 w-32 rounded border border-line bg-panel-2 px-1.5 font-mono text-xs" />
                  <Button size="sm" type="submit">
                    Add
                  </Button>
                  {newFileError && (
                    <span id="new-file-error" role="alert" className="text-[11px] text-bad">
                      {newFileError}
                    </span>
                  )}
                </form>
              )}
            </div>
            <div className="min-h-0 flex-1">
              {ws && active ? (
                <CodeEditor
                  path={active}
                  value={ws.files[active]}
                  onChange={(v) => {
                    setFile(active, v);
                    setSaveState("unsaved");
                  }}
                  dark={dark}
                  diagnostics={shown?.trace.diagnostics ?? []}
                  onRun={doRun}
                />
              ) : (
                <div className="p-4 text-xs text-muted">Loading project…</div>
              )}
            </div>
          </div>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize editor and results"
            aria-valuenow={Math.round(split * 100)}
            aria-valuemin={SPLIT_MIN * 100}
            aria-valuemax={SPLIT_MAX * 100}
            tabIndex={0}
            title="Drag to resize. Double-click to reset."
            onPointerDown={onSplitPointer}
            onDoubleClick={() => setSplit(SPLIT_DEFAULT)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") setSplit((s) => Math.max(SPLIT_MIN, s - 0.05));
              if (e.key === "ArrowDown") setSplit((s) => Math.min(SPLIT_MAX, s + 0.05));
            }}
            className="h-2 shrink-0 cursor-row-resize touch-none border-y border-line bg-panel-2 hover:bg-accent-soft"
          />

          {/* The results pane scrolls as a whole, so a long run summary never squeezes the results out of view. */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-panel">
            {solutionOpen && solution ? (
              <SolutionPanel
                title={mission.title}
                solution={solution}
                starting={isChapter ? mission.newFiles : mission.starter}
                mine={ws?.files ?? {}}
                forfeit={solutionForfeit}
                dark={dark}
                onApply={async (files) => {
                  if (!ws || !requireSignIn("reset")) return;
                  await saveCheckpoint("Before using the solution", true);
                  const next = { ...ws.files, ...files };
                  update({ files: next, activeFile: Object.keys(files).sort().find((f) => ws.files[f] !== files[f]) ?? ws.activeFile });
                  setSolutionOpen(false);
                  announce("The solution is in your project. Your previous code is saved as an automatic checkpoint. Run the scenario to complete the exercise.");
                }}
                onClose={() => setSolutionOpen(false)}
              />
            ) : compare ? (
              <Compare mission={mission} seed={ws?.seed ?? 1} before={compare.before} after={compare.after} dark={dark} onClose={() => setCompare(null)} />
            ) : (
              <>
                {runnerError && (
                  <div role="alert" className="m-3 rounded-md border border-warn/40 bg-warn-soft p-2.5 text-xs text-warn">
                    {runnerError}
                  </div>
                )}
                {(fixes || completed || milestones.length > 0 || stress) && summaryHidden && (
                  <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-xs text-muted">
                    {completed ? `${isChapter ? "Chapter" : "Drill"} complete.` : "Run summary hidden."}
                    <button type="button" className="text-accent underline" onClick={() => setSummaryHidden(false)}>
                      Show summary
                    </button>
                  </div>
                )}
                {(fixes || completed || milestones.length > 0 || stress) && !summaryHidden && (
                  <div className="relative shrink-0 space-y-2 border-b border-line p-3 pr-16">
                    <button type="button" className="absolute right-3 top-2.5 rounded px-1.5 py-0.5 text-xs text-muted hover:bg-panel-2 hover:text-ink" onClick={() => setSummaryHidden(true)} aria-label="Hide the run summary">
                      Hide
                    </button>
                    {stress && (
                      <div className={cx("rounded-md p-2.5 text-xs", stress.failedSeeds.length ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok")}>
                        Passed {stress.passed} of {stress.total} seeded variations.
                        {stress.failedSeeds.length ? ` Failing seeds: ${stress.failedSeeds.join(", ")}; the first failure is shown below.` : isChapter ? (solutionForfeit ? " Robust. No points: the solution was viewed first." : " Robust: +25 XP the first time.") : ""}
                      </div>
                    )}
                    {fixes && fixes.kind === "fix" && !completed && (
                      <div className="am-pop rounded-md bg-ok-soft p-2.5 text-xs text-ok">
                        <span className="font-semibold">Progress.</span> Now passing: {fixes.checks.join(", ")}.
                      </div>
                    )}
                    {completed && completed.kind === "completed" && (
                      <div className="am-pop rounded-md border border-ok/40 bg-ok-soft p-3 text-sm">
                        <div className="font-semibold text-ok">
                          {completed.anticipated ? "Your implementation already handled this situation." : `${isChapter ? "Chapter" : "Drill"} complete.`}
                          {prefs.showXp && <span className="ml-2 text-xs font-normal">{completed.forfeited ? "0 XP · solution viewed" : `+${completed.xp} XP`}</span>}
                        </div>
                        <div className="mt-2 grid gap-3 text-xs text-ink md:grid-cols-3">
                          <div>
                            <div className="font-medium">What improved</div>
                            <ul className="mt-0.5 list-disc pl-4 text-muted">
                              {[...(sessionFirst.current ?? new Map())].filter(([, s]) => s !== "passed").map(([t]) => (
                                <li key={t}>{t}</li>
                              ))}
                              {[...(sessionFirst.current ?? new Map())].every(([, s]) => s === "passed") && <li>Every check passed on your first run here.</li>}
                            </ul>
                          </div>
                          <div>
                            <div className="font-medium">Still uncertain</div>
                            <ul className="mt-0.5 list-disc pl-4 text-muted">
                              {mission.concepts
                                .map((c) => observations.find((o) => o.concept === c)!)
                                .filter((o) => o && o.passedIn.length <= 1)
                                .map((o) => (
                                  <li key={o.concept}>{o.title}: observed in one scenario so far.</li>
                                ))}
                              <li>{mission.scenario.limitations[0]}</li>
                            </ul>
                          </div>
                          <div>
                            <div className="font-medium">Takeaways</div>
                            <ul className="mt-0.5 list-disc pl-4 text-muted">
                              {mission.takeaways.map((t) => (
                                <li key={t}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {nextChapter && (
                            <Button size="sm" variant="primary" onClick={() => navigate(`/m/${nextChapter.id}`)}>
                              Next: chapter {nextChapter.number}, {nextChapter.title}
                            </Button>
                          )}
                          <Button size="sm" onClick={() => requireSignIn("checkpoint") && setCpLabel(`${mission.title} — passing`)}>
                            Save a checkpoint
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => navigate("/app?stopped=1")}>
                            Stop here for today
                          </Button>
                        </div>
                        {nextChapter && <p className="mt-2 text-xs text-muted">Coming up: {nextChapter.summary}</p>}
                      </div>
                    )}
                    {milestones.map((m) => (
                      <div key={m.kind === "milestone" ? m.id : ""} className="text-xs text-accent">
                        Milestone: {m.kind === "milestone" ? m.label : ""}
                      </div>
                    ))}
                  </div>
                )}
                {shown ? (
                  <div className="flex min-h-[340px] flex-1 flex-col">
                    {shown.fromHistory && (
                      <div className="border-b border-line px-3 py-1 text-[11px] text-muted">
                        Showing your run from {new Date(shown.fromHistory).toLocaleString()}. Run again to see the current draft.
                      </div>
                    )}
                    <Results
                      trace={shown.trace}
                      result={shown.result}
                      tab={resultTab}
                      onTab={setResultTab}
                      coverage={mission.scenario.covers}
                      limitations={mission.scenario.limitations}
                      built={shown.built}
                      metrics={shown.metrics}
                      onOpenFile={(f) => ws && f in ws.files && update({ activeFile: f })}
                    />
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted">
                    <p>Run the scenario to see what this code does in production-like conditions.</p>
                    <p className="text-xs">
                      {mission.scenario.covers.length} situations · {mission.scenario.checks.length} checks · runs locally in your browser
                    </p>
                    <Button variant="primary" onClick={doRun} disabled={!ws || !!running}>
                      {running ? "Running…" : "Run scenario"}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <Protection userId={account && !account.expired ? account.id : null} announce={announce} />
      {solutionAsk && <SolutionConfirm title={mission.title} busy={solutionBusy} error={solutionError} onCancel={() => setSolutionAsk(false)} onConfirm={() => void openSolution(true)} />}
    </div>
  );
}
