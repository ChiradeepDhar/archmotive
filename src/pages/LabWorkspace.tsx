import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { LEVEL_LABEL, type CatalogEntry, type Lab } from "@/content";
import { ContentUnavailableError, loadLab } from "@/content/registry";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { applyLabResult } from "@/app/progress";
import { SolutionError, forfeited, revealSolution, withReveals, type RevealedSolution } from "@/app/solutions";
import { db, uid, workspaceKey } from "@/app/store";
import { supabase } from "@/app/supabase";
import { RunnerUnavailableError } from "@/engine/client";
import { LabRunner } from "@/engine/lab/client";
import type { DevResult } from "@/engine/lab/dev";
import { changedFiles } from "@/engine/lab/patch";
import { DELETED, KEEP, checkNewPath, filesIn, withOverlay } from "@/engine/lab/paths";
import { LAB_RUNTIME_VERSION, type LabRequest, type TestRun } from "@/engine/lab/types";
import type { VerifyResult } from "@/engine/lab/verify";
import { ChangesPanel } from "@/lab/ChangesPanel";
import { DeleteDialog } from "@/lab/DeleteDialog";
import { FileTree } from "@/lab/FileTree";
import { IncidentBrief } from "@/lab/IncidentBrief";
import { LabResults } from "@/lab/LabResults";
import { RepoSearch } from "@/lab/RepoSearch";
import { RequestsPanel } from "@/lab/RequestsPanel";
import { SubmitDialog, type Writeup } from "@/lab/SubmitDialog";
import { Terminal, type TerminalEntry } from "@/lab/Terminal";
import { TestsPanel } from "@/lab/TestsPanel";
import { MigrationBanner, SyncBadge } from "@/ui/Account";
import { CatalogGate } from "@/ui/ContentState";
import { Badge, Button, Logo, Tabs, cx } from "@/ui/kit";
import { StorageNotice, ThemeToggle } from "@/ui/Layout";
import { useDarkTheme } from "@/ui/useDarkTheme";
import CodeEditor, { disposeLabModels, onOpenDefinition, syncLabModels } from "@/workspace/CodeEditor";
import { Protection } from "@/workspace/Protection";
import { SolutionConfirm, SolutionPanel } from "@/workspace/Solution";
import { NotFound } from "./NotFound";

const SPLIT_DEFAULT = 0.55;
const TEST_TEMPLATE = `import { describe, expect, it } from "@lab/test";
import { api, emails, provider, world } from "@lab/testing";

describe("the incident", () => {
  it("does not happen again", async () => {
    // Arrange the situation from the incident, then assert what must hold.
  });
});
`;

const local = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private windows may refuse storage; this is only a convenience.
    }
  },
};

export default function LabWorkspace() {
  return (
    <CatalogGate>
      <LabLoader />
    </CatalogGate>
  );
}

function LabLoader() {
  const { labSlug = "" } = useParams();
  const { entry, source } = useContent();
  const { ready } = useApp();
  const e = entry(`lab:${labSlug}`);
  const [loaded, setLoaded] = useState<{ key: string; lab?: Lab; error?: ContentUnavailableError } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = e ? `${e.id}@${e.revision}` : "";

  useEffect(() => {
    if (!e || !source || !ready) return;
    let live = true;
    loadLab(source, e).then(
      (lab) => live && setLoaded({ key, lab }),
      (err) => live && setLoaded({ key, error: err instanceof ContentUnavailableError ? err : new ContentUnavailableError(String(err), "broken") }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source, ready, attempt]);

  if (!e || e.kind !== "lab") return <NotFound />;
  if (!ready) return <div className="p-8 text-sm text-muted">Loading…</div>;
  if (loaded?.key === key && loaded.error) return <LabProblem entry={e} error={loaded.error} retry={() => setAttempt((a) => a + 1)} />;
  if (loaded?.key !== key || !loaded.lab) return <div role="status" className="p-8 text-sm text-muted">Opening {e.title}…</div>;
  return <LabInner key={key} lab={loaded.lab} />;
}

function LabProblem({ entry, error, retry }: { entry: CatalogEntry; error: ContentUnavailableError; retry: () => void }) {
  return (
    <div className="am-content-state text-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">Repository lab</p>
      <h1 className="mt-1 text-2xl font-semibold">{entry.title}</h1>
      <div role="alert" className="mt-5 rounded-md border border-line bg-panel p-4">
        <p>{error.message}</p>
        {error.reason === "update" ? (
          <Button size="sm" variant="primary" className="mt-3" onClick={() => location.reload()}>
            Reload to update
          </Button>
        ) : error.reason !== "missing" && error.reason !== "locked" ? (
          <Button size="sm" className="mt-3" onClick={retry}>
            Try again
          </Button>
        ) : null}
      </div>
      <Link to="/practice?kind=lab" className="mt-5 inline-block text-accent underline">
        Back to the repository labs
      </Link>
    </div>
  );
}

type LeftTab = "incident" | "files" | "search";
type BottomTab = "terminal" | "requests" | "tests" | "changes" | "results";

function LabInner({ lab }: { lab: Lab }) {
  const { owner, progress, setProgress, prefs, announce, requireSignIn, account, cloud, syncNow } = useApp();
  const dark = useDarkTheme();
  const wsKey = workspaceKey(owner, "lab", lab.slug);
  const store = `am.lab:${owner}:${lab.slug}`;
  const runner = useMemo(() => new LabRunner(), []);
  useEffect(() => () => runner.dispose(), [runner]);

  // ---------------------------------------------------------------- files: the starting repository plus your changes
  const [overlay, setOverlay] = useState<Record<string, string> | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ line: number; at: number } | undefined>();
  const [saveState, setSaveState] = useState<"saved" | "unsaved" | "error">("saved");
  const files = useMemo(() => withOverlay(lab.starting, overlay ?? {}), [lab.starting, overlay]);
  const paths = useMemo(() => Object.keys(files).sort(), [files]);
  const changes = useMemo(() => changedFiles(lab.starting, files), [lab.starting, files]);
  const changed = useMemo(() => new Set(changes.map((c) => c.path)), [changes]);

  useEffect(() => {
    let live = true;
    db.getWorkspace(wsKey).then((w) => {
      if (!live) return;
      setOverlay(w?.files ?? {});
      const have = withOverlay(lab.starting, w?.files ?? {});
      const first = w?.activeFile && w.activeFile in have ? w.activeFile : "README.md" in have ? "README.md" : Object.keys(have).sort()[0];
      setTabs([first]);
      setActive(first);
    });
    return () => {
      live = false;
    };
  }, [wsKey, lab.starting]);

  const saveTimer = useRef(0);
  useEffect(() => {
    if (overlay === null) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      db.putWorkspace({ key: wsKey, owner, kind: "lab", drillId: lab.slug, files: overlay, activeFile: active ?? undefined, seed: 1, note: "", updatedAt: Date.now() }).then(
        () => setSaveState("saved"),
        () => setSaveState("error"),
      );
    }, 500);
    return () => window.clearTimeout(saveTimer.current);
  }, [overlay, active, wsKey, owner, lab.slug]);

  /** Changes files; null deletes one (a starting file is marked deleted, a file you created is dropped). */
  const writeFiles = useCallback(
    (writes: Record<string, string | null>) => {
      setSaveState("unsaved");
      setOverlay((o) => {
        const next = { ...(o ?? {}) };
        for (const [path, text] of Object.entries(writes)) {
          if (text === lab.starting[path]) delete next[path];
          else if (text !== null) next[path] = text;
          else if (path in lab.starting) next[path] = DELETED;
          else delete next[path];
        }
        return next;
      });
    },
    [lab.starting],
  );

  const open = useCallback((path: string, line?: number) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
    if (line) setReveal({ line, at: Date.now() });
  }, []);
  const closeTab = (path: string) => {
    const rest = tabs.filter((t) => t !== path);
    setTabs(rest);
    if (active === path) setActive(rest[rest.length - 1] ?? null);
  };
  // A deleted file's tab closes with it.
  useEffect(() => {
    if (overlay === null) return;
    setTabs((t) => (t.every((p) => p in files) ? t : t.filter((p) => p in files)));
    setActive((a) => (a === null || a in files ? a : (tabs.filter((p) => p in files).pop() ?? null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, overlay]);

  // Monaco: every source file is a model, so navigation works across the repository.
  useEffect(() => {
    if (overlay !== null) syncLabModels(files);
  }, [files, overlay]);
  useEffect(() => onOpenDefinition(open), [open]);
  useEffect(() => () => disposeLabModels({ ...lab.starting }), [lab.starting]);

  // ---------------------------------------------------------------- layout
  const [left, setLeft] = useState<LeftTab>("incident");
  const [bottom, setBottom] = useState<BottomTab>("terminal");
  const [split, setSplit] = useState(SPLIT_DEFAULT);
  const splitHost = useRef<HTMLDivElement>(null);
  const onSplitPointer = (e: React.PointerEvent) => {
    const host = splitHost.current;
    if (!host) return;
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      setSplit(Math.min(0.9, Math.max(0.1, (ev.clientY - r.top) / r.height)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ---------------------------------------------------------------- active time (shown with a submission)
  const [activeMs, setActiveMs] = useState(() => local.get<number>(`${store}:activeMs`, 0));
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus()) setActiveMs((ms) => ms + 1000);
    }, 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    local.set(`${store}:activeMs`, activeMs);
  }, [store, activeMs]);
  const clock = `${Math.floor(activeMs / 60000)}:${String(Math.floor((activeMs % 60000) / 1000)).padStart(2, "0")}`;

  // ---------------------------------------------------------------- terminal, tests and requests
  const [entries, setEntries] = useState<TerminalEntry[]>([]);
  const [busy, setBusy] = useState<false | "terminal" | "requests" | "submit">(false);
  const [testRun, setTestRun] = useState<{ run: TestRun; notes: string[] } | null>(null);
  const [dev, setDev] = useState<DevResult | null>(null);
  const failed = (e: unknown) => (e instanceof RunnerUnavailableError ? e.message : `The lab runtime failed: ${e instanceof Error ? e.message : String(e)}`);

  const runCommand = async (command: string) => {
    if (!requireSignIn("run")) return;
    const id = Date.now();
    if (/^history\s*$/.test(command)) {
      const past = entries.map((e) => e.command);
      return setEntries((list) => [...list.slice(-49), { id, command, output: past.map((c, i) => `${String(i + 1).padStart(5)}  ${c}`).join("\n"), exitCode: 0 }]);
    }
    setEntries((list) => [...list.slice(-49), { id, command, output: "", exitCode: null }]);
    setBusy("terminal");
    try {
      const r = await runner.exec(command, files, lab.starting);
      setEntries((list) => list.map((e) => (e.id === id ? { ...e, output: r.output, exitCode: r.exitCode, panel: r.panel } : e)));
      if (r.clear) setEntries([]);
      if (r.writes) writeFiles(r.writes);
      if (r.tests) setTestRun({ run: r.tests, notes: r.notes ?? [] });
    } catch (e) {
      setEntries((list) => list.map((x) => (x.id === id ? { ...x, output: failed(e), exitCode: 1 } : x)));
    } finally {
      setBusy(false);
    }
  };

  const runTests = async () => {
    setBottom("tests");
    await runCommand("npm test");
  };

  const devCall = async (fn: () => Promise<DevResult>) => {
    if (!requireSignIn("run")) return;
    setBusy("requests");
    try {
      setDev(await fn());
    } catch (e) {
      setDev({ logs: [], changes: [], emails: [], clock: 0, started: false, error: failed(e) });
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- hints
  const [hintsShown, setHintsShown] = useState(() => local.get<number>(`${store}:hints`, 0));
  useEffect(() => {
    local.set(`${store}:hints`, hintsShown);
  }, [store, hintsShown]);

  // ---------------------------------------------------------------- submitting
  const solved = progress.labs?.[lab.slug]?.status === "completed";
  const [writeup, setWriteup] = useState<Writeup>(() => local.get<Writeup>(`${store}:writeup`, { reproduction: "", rootCause: "", fix: "", validation: "" }));
  useEffect(() => {
    local.set(`${store}:writeup`, writeup);
  }, [store, writeup]);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [result, setResult] = useState<{ verify: VerifyResult; submittedAt: number | null } | null>(null);

  const submit = async (w: Writeup) => {
    if (!requireSignIn("run")) return;
    setBusy("submit");
    try {
      const verify = await runner.verify(lab.starting, files, lab.checksSource);
      let submittedAt: number | null = null;
      const sb = supabase();
      if (sb && account && !account.expired && verify.verdict !== "platform_error") {
        const criteria = verify.criteria.map((c) => ({ id: c.id, status: c.status, summary: c.summary, failed: c.checks.filter((o) => o.status === "failed").slice(0, 5).map((o) => ({ id: o.id, seed: o.seed, message: o.message })) }));
        const { error } = await sb.from("lab_submissions").insert({
          id: uid("sub"),
          lab_id: lab.id,
          revision: lab.revision,
          patch: verify.patch,
          patch_sha256: verify.patchSha256,
          verdict: verify.verdict,
          criteria,
          writeup: w,
          active_ms: Math.min(activeMs, 864_000_000),
          runtime_version: `lab-${LAB_RUNTIME_VERSION}`,
        });
        if (error) announce(`Graded, but the submission could not be saved: ${error.message}`);
        else submittedAt = Date.now();
      }
      setResult({ verify, submittedAt });
      setSubmitOpen(false);
      setBottom("results");
      if (verify.verdict === "passed") {
        const applied = applyLabResult(await db.getProgress(owner), lab, true, Date.now(), prefs.timeZone);
        await setProgress(applied.progress);
        if (applied.completed) announce(applied.completed.forfeited ? "Incident fixed. No points: the solution was viewed first." : `Incident fixed. +${applied.completed.xp} XP.`);
      }
    } catch (e) {
      announce(failed(e));
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- solution
  const [solution, setSolution] = useState<RevealedSolution | null>(null);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [solutionAsk, setSolutionAsk] = useState(false);
  const [solutionBusy, setSolutionBusy] = useState(false);
  const [solutionError, setSolutionError] = useState<string | null>(null);
  const solutionForfeit = forfeited(progress, lab.id);
  const openSolution = async (confirmed: boolean) => {
    if (!requireSignIn("solution")) return;
    if (solution) return setSolutionOpen(true);
    if (!solved && !solutionForfeit && !confirmed) return (setSolutionError(null), setSolutionAsk(true));
    const sb = supabase();
    if (!sb) return;
    setSolutionBusy(true);
    setSolutionError(null);
    try {
      if (solved) await syncNow().catch(() => undefined);
      const s = await revealSolution(sb, lab.id);
      if (!s.solvedBefore) await setProgress(withReveals(await db.getProgress(owner), [{ exerciseId: lab.id, at: Date.parse(s.revealedAt) || Date.now() }]));
      setSolution(s);
      setSolutionAsk(false);
      setSolutionOpen(true);
    } catch (e) {
      const message = e instanceof SolutionError ? e.message : "The solution could not be loaded. Try again.";
      if (solutionAsk) setSolutionError(message);
      else announce(message);
    } finally {
      setSolutionBusy(false);
    }
  };

  // ---------------------------------------------------------------- new and deleted files
  const [newFile, setNewFile] = useState<string | null>(null);
  const [newFileError, setNewFileError] = useState<string | null>(null);
  const newFileCheck = newFile === null ? null : checkNewPath(newFile, files);
  const addFile = (path = newFile ?? "") => {
    const check = checkNewPath(path, files);
    if (check.error) return setNewFileError(check.error);
    writeFiles({ [check.path]: /\.(test|spec)\.(ts|js)$/.test(check.path) ? TEST_TEMPLATE : "" });
    setNewFile(null);
    setNewFileError(null);
    open(check.path);
  };

  const [deleting, setDeleting] = useState<{ path: string; folder: boolean } | null>(null);
  const deletingPaths = deleting ? (deleting.folder ? filesIn(files, deleting.path) : [deleting.path]).filter((p) => !KEEP.has(p)) : [];
  const confirmDelete = () => {
    writeFiles(Object.fromEntries(deletingPaths.map((p) => [p, null])));
    announce(deletingPaths.length === 1 ? `Deleted ${deletingPaths[0]}.` : `Deleted ${deleting?.path}/ (${deletingPaths.length} files).`);
    setDeleting(null);
  };

  if (overlay === null) return <div role="status" className="p-8 text-sm text-muted">Opening {lab.title}…</div>;
  const bottomTabs: { id: BottomTab; label: string }[] = [
    { id: "terminal", label: "Terminal" },
    { id: "requests", label: "Requests" },
    { id: "tests", label: testRun ? `Tests ${testRun.run.passed}/${testRun.run.passed + testRun.run.failed}` : "Tests" },
    { id: "changes", label: `Changes${changes.length ? ` (${changes.length})` : ""}` },
    ...(result ? [{ id: "results" as const, label: result.verify.verdict === "passed" ? "Results ✓" : "Results" }] : []),
  ];

  return (
    <div className="am-workspace flex h-screen min-w-0 flex-col overflow-x-hidden">
      <header className="am-workspace-header flex shrink-0 items-center gap-3 overflow-x-auto border-b border-line bg-panel px-3">
        <Link to="/practice?kind=lab" className="flex items-center gap-2" aria-label="Back to the repository labs">
          <Logo />
        </Link>
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted">
            Repository lab · {LEVEL_LABEL[lab.level]} · {lab.repo.title}
          </div>
          <h1 className="truncate text-sm font-semibold leading-tight">{lab.title}</h1>
        </div>
        <span className={cx("hidden text-[11px] md:inline", saveState === "error" ? "text-bad" : "text-muted")} aria-live="polite">
          {saveState === "saved" ? "Saved on this device" : saveState === "unsaved" ? "Unsaved changes" : "Not saved: storage failed"}
        </span>
        <SyncBadge className="hidden lg:inline-flex" />
        {solved && <Badge tone="ok">Fixed</Badge>}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-[11px] text-muted" title="Time with this lab open and in focus, measured in your browser">
            ⏱ {clock}
          </span>
          {cloud && (
            <Button size="sm" variant="ghost" onClick={() => void openSolution(false)} disabled={solutionBusy} title={solved ? "You've fixed this. Viewing the solution costs nothing." : "Viewing the solution before solving means this lab awards no points."}>
              <span aria-hidden="true">{solved ? "✓" : solutionForfeit ? "◐" : "🔒"}</span> Solution
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => void runTests()} disabled={!!busy}>
            Run tests
          </Button>
          <Button size="sm" variant="primary" onClick={() => requireSignIn("run") && setSubmitOpen(true)} disabled={!!busy}>
            {busy === "submit" ? "Grading…" : "Submit fix"}
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <StorageNotice />
      <MigrationBanner />
      <div className="border-b border-line bg-warn-soft px-3 py-1.5 text-xs text-warn lg:hidden">Labs are designed for screens at least 1024 px wide. You can read the incident and the code here.</div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="am-workspace-brief flex max-h-[45vh] shrink-0 flex-col border-b border-line bg-panel lg:max-h-none lg:w-[340px] lg:border-b-0 lg:border-r" aria-label="Incident and repository">
          <div className="border-b border-line px-2 py-1.5">
            <Tabs
              label="Incident and repository"
              value={left}
              onChange={setLeft}
              tabs={[
                { id: "incident", label: "Incident" },
                { id: "files", label: `Files (${paths.length})` },
                { id: "search", label: "Search" },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {left === "incident" && <IncidentBrief lab={lab} hintsShown={hintsShown} onShowHint={() => setHintsShown((n) => n + 1)} solved={solved} />}
            {left === "files" && (
              <div className="p-1">
                {newFile === null ? (
                  <button type="button" onClick={() => setNewFile("tests/regressions/")} className="m-1 rounded px-2 py-0.5 text-xs text-muted hover:bg-panel-2 hover:text-ink">
                    + New file
                  </button>
                ) : (
                  <form className="m-1 space-y-1" onSubmit={(e) => (e.preventDefault(), addFile())}>
                    <label htmlFor="lab-new-file" className="text-[11px] text-muted">
                      New file path. Folders in the path are created with it.
                    </label>
                    <input
                      id="lab-new-file"
                      autoFocus
                      value={newFile}
                      onChange={(e) => (setNewFile(e.target.value), setNewFileError(null))}
                      onKeyDown={(e) => e.key === "Escape" && setNewFile(null)}
                      placeholder="tests/regressions/my-fix.test.ts"
                      spellCheck={false}
                      className="h-7 w-full rounded border border-line bg-panel-2 px-2 font-mono text-xs"
                      aria-invalid={!!newFileError}
                      aria-describedby="lab-new-file-help"
                    />
                    <div id="lab-new-file-help" aria-live="polite">
                      {newFileError ? (
                        <p role="alert" className="text-[11px] text-bad">
                          {newFileError}
                        </p>
                      ) : (
                        newFileCheck?.note && <p className={cx("text-[11px]", newFileCheck.suggest ? "text-warn" : "text-muted")}>{newFileCheck.note}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" type="submit">
                        Create
                      </Button>
                      {!newFileError && newFileCheck?.suggest && !checkNewPath(newFileCheck.suggest, files).error && (
                        <Button size="sm" type="button" variant="secondary" onClick={() => addFile(newFileCheck.suggest)}>
                          Create {newFileCheck.suggest.slice(newFileCheck.suggest.lastIndexOf("/") + 1)}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" type="button" onClick={() => setNewFile(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
                <FileTree
                  paths={paths}
                  active={active}
                  changed={changed}
                  keep={KEEP}
                  onOpen={(p) => open(p)}
                  onNewFile={(dir) => (setNewFile(`${dir}/`), setNewFileError(null))}
                  onDelete={(path, folder) => (KEEP.has(path) ? announce(`${path} stays: the services can't start without it.`) : setDeleting({ path, folder }))}
                />
              </div>
            )}
            {left === "search" && <RepoSearch files={files} onOpen={open} />}
          </div>
        </aside>

        <div ref={splitHost} className="am-workspace-main flex min-h-[520px] min-w-0 flex-1 flex-col">
          <div style={{ height: `${split * 100}%` }} className="flex min-h-0 flex-col">
            <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line bg-panel px-2 py-1" role="tablist" aria-label="Open files">
              {tabs.map((t) => (
                <span key={t} className={cx("group flex items-center rounded", t === active ? "bg-panel-2" : "")}>
                  <button role="tab" aria-selected={t === active} onClick={() => setActive(t)} title={t} className={cx("px-2 py-0.5 font-mono text-xs", t === active ? "text-ink" : "text-muted hover:text-ink")}>
                    {t.slice(t.lastIndexOf("/") + 1)}
                    {changed.has(t) && <span className="ml-1 text-accent">•</span>}
                  </button>
                  <button onClick={() => closeTab(t)} className="px-1 text-xs text-muted opacity-0 hover:text-ink focus:opacity-100 group-hover:opacity-100" aria-label={`Close ${t}`}>
                    ×
                  </button>
                </span>
              ))}
              {active && <span className="ml-auto truncate pl-3 font-mono text-[11px] text-muted">{active}</span>}
            </div>
            <div className="min-h-0 flex-1">
              {active && files[active] !== undefined ? (
                <CodeEditor path={active} value={files[active]} onChange={(v) => writeFiles({ [active]: v })} dark={dark} diagnostics={[]} onRun={() => void runTests()} reveal={reveal} />
              ) : (
                <div className="p-4 text-xs text-muted">Open a file from the Files tab, or search the repository.</div>
              )}
            </div>
          </div>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize editor and tools"
            aria-valuenow={Math.round(split * 100)}
            aria-valuemin={10}
            aria-valuemax={90}
            tabIndex={0}
            title="Drag to resize. Double-click to reset."
            onPointerDown={onSplitPointer}
            onDoubleClick={() => setSplit(SPLIT_DEFAULT)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") setSplit((s) => Math.max(0.1, s - 0.05));
              if (e.key === "ArrowDown") setSplit((s) => Math.min(0.9, s + 0.05));
            }}
            className="h-2 shrink-0 cursor-row-resize touch-none border-y border-line bg-panel-2 hover:bg-accent-soft"
          />

          <div className="flex min-h-0 flex-1 flex-col bg-panel">
            {solutionOpen && solution ? (
              <SolutionPanel
                title={lab.title}
                solution={solution}
                starting={lab.starting}
                mine={files}
                forfeit={solutionForfeit}
                dark={dark}
                onApply={async (sol) => {
                  writeFiles(sol);
                  setSolutionOpen(false);
                  announce("The solution is in the repository. Run the tests, then submit with your own write-up.");
                }}
                onClose={() => setSolutionOpen(false)}
              />
            ) : (
              <>
                <div className="flex shrink-0 items-center border-b border-line px-2 py-1">
                  <Tabs label="Tools" value={bottom} onChange={setBottom} tabs={bottomTabs} />
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  {bottom === "terminal" && <Terminal entries={entries} busy={busy === "terminal"} onRun={(c) => void runCommand(c)} onClear={() => setEntries([])} onPanel={setBottom} />}
                  {bottom === "requests" && (
                    <RequestsPanel
                      files={files}
                      busy={busy === "requests"}
                      result={dev}
                      onSend={(req: LabRequest) => void devCall(() => runner.request(files, req))}
                      onAdvance={(ms) => void devCall(() => runner.advance(files, ms))}
                      onReset={() => void devCall(async () => (await runner.reset(), runner.status(files)))}
                    />
                  )}
                  {bottom === "tests" && <TestsPanel run={testRun?.run ?? null} notes={testRun?.notes ?? []} busy={busy === "terminal"} onRun={() => void runTests()} onOpen={open} />}
                  {bottom === "changes" && <ChangesPanel starting={lab.starting} files={files} dark={dark} onRevert={(p) => (p in lab.starting ? writeFiles({ [p]: lab.starting[p] }) : setDeleting({ path: p, folder: false }))} />}
                  {bottom === "results" && result && <LabResults result={result.verify} submittedAt={result.submittedAt} writeupRecorded={result.submittedAt !== null} />}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <Protection userId={account && !account.expired ? account.id : null} announce={announce} />
      {submitOpen && <SubmitDialog lab={lab} draft={writeup} changedCount={changes.length} busy={busy === "submit"} onDraft={setWriteup} onCancel={() => setSubmitOpen(false)} onSubmit={(w) => void submit(w)} />}
      {deleting && deletingPaths.length > 0 && <DeleteDialog target={deleting} paths={deletingPaths} starting={lab.starting} onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />}
      {solutionAsk && <SolutionConfirm title={lab.title} lab busy={solutionBusy} error={solutionError} onCancel={() => setSolutionAsk(false)} onConfirm={() => void openSolution(true)} />}
    </div>
  );
}
