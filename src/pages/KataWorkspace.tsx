import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { useContent } from "@/app/ContentContext";
import { applyKataResult } from "@/app/progress";
import { db, workspaceKey } from "@/app/store";
import type { Kata } from "@/content";
import { ContentUnavailableError, loadKata } from "@/content/registry";
import { KataRunner } from "@/engine/kata/client";
import { KATA_FILE, KATA_LANGUAGES, KATA_LANGUAGE_LABEL, type KataLanguage, type KataRun } from "@/engine/kata/types";
import { CatalogGate } from "@/ui/ContentState";
import { Badge, Button, Logo, StatusIcon, cx } from "@/ui/kit";
import { StorageNotice, ThemeToggle } from "@/ui/Layout";
import { Loading } from "@/ui/Loading";
import { Markdown } from "@/ui/Markdown";
import { useDarkTheme } from "@/ui/useDarkTheme";
import CodeEditor from "@/workspace/CodeEditor";
import { NotFound } from "./NotFound";

const LANGUAGE_KEY = "am.kata.language";

export default function KataWorkspace() {
  return (
    <CatalogGate>
      <KataLoader />
    </CatalogGate>
  );
}

function KataLoader() {
  const { kataSlug = "" } = useParams();
  const { entry, source } = useContent();
  const { ready } = useApp();
  const e = entry(`kata:${kataSlug}`);
  const [loaded, setLoaded] = useState<{ key: string; kata?: Kata; error?: string } | null>(null);
  const key = e ? `${e.id}@${e.revision}` : "";
  useEffect(() => {
    if (!e || !source || !ready) return;
    let live = true;
    loadKata(source, e).then(
      (kata) => live && setLoaded({ key, kata }),
      (err) => live && setLoaded({ key, error: err instanceof ContentUnavailableError ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source, ready]);
  if (!e || e.kind !== "kata") return <NotFound />;
  if (!ready) return <Loading />;
  if (loaded?.key === key && loaded.error)
    return (
      <div className="am-content-state text-sm" role="alert">
        <h1 className="text-2xl font-semibold">{e.title}</h1>
        <p className="mt-3">{loaded.error}</p>
        <Link to="/practice?kind=kata" className="mt-4 inline-block text-accent underline">
          Back to the katas
        </Link>
      </div>
    );
  if (loaded?.key !== key || !loaded.kata) return <Loading label={`Opening ${e.title}…`} />;
  return <KataInner key={key} kata={loaded.kata} />;
}

function KataInner({ kata }: { kata: Kata }) {
  const { owner, progress, setProgress, prefs, announce, requireSignIn } = useApp();
  const dark = useDarkTheme();
  const wsKey = workspaceKey(owner, "kata", kata.slug);
  const runner = useMemo(() => new KataRunner(), []);
  useEffect(() => () => runner.dispose(), [runner]);

  const [language, setLanguage] = useState<KataLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANGUAGE_KEY) as KataLanguage | null;
      return saved && KATA_LANGUAGES.includes(saved) ? saved : "typescript";
    } catch {
      return "typescript";
    }
  });
  // One draft per language: switching language never overwrites work.
  const [drafts, setDrafts] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    db.getWorkspace(wsKey).then((w) => live && setDrafts(w?.files ?? {}));
    return () => {
      live = false;
    };
  }, [wsKey]);
  const file = KATA_FILE[language];
  const code = drafts?.[file] ?? kata.starters[language];
  const saveTimer = useRef(0);
  const write = (text: string) => {
    setDrafts((d) => ({ ...(d ?? {}), [file]: text }));
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      setDrafts((d) => {
        if (d) void db.putWorkspace({ key: wsKey, owner, kind: "kata", drillId: kata.slug, files: d, activeFile: file, seed: 1, note: "", updatedAt: Date.now() });
        return d;
      });
    }, 500);
  };
  const choose = (next: KataLanguage) => {
    setLanguage(next);
    try {
      localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      // A convenience only.
    }
  };

  const [run, setRun] = useState<KataRun | null>(null);
  const [busy, setBusy] = useState(false);
  const solved = progress.katas?.[kata.slug]?.status === "completed";
  const go = async () => {
    if (!requireSignIn("run")) return;
    setBusy(true);
    try {
      const result = await runner.run({ language, source: code, className: kata.className, scenarios: kata.tests });
      setRun(result);
      if (result.status === "passed") {
        const applied = applyKataResult(await db.getProgress(owner), kata, true, Date.now(), prefs.timeZone);
        await setProgress(applied.progress);
        if (applied.completed) announce(applied.completed.forfeited ? "Every scenario passes. No points: the solution was viewed first." : `Every scenario passes. +${applied.completed.xp} XP (practice).`);
      }
    } finally {
      setBusy(false);
    }
  };
  const byName = new Map(run?.scenarios.map((s) => [s.name, s]) ?? []);

  if (drafts === null) return <Loading label={`Opening ${kata.title}…`} />;
  return (
    <div className="am-workspace flex h-screen min-w-0 flex-col overflow-x-hidden">
      <header className="am-workspace-header flex shrink-0 items-center gap-3 overflow-x-auto border-b border-line bg-panel px-3">
        <Link to="/practice?kind=kata" className="flex items-center gap-2" aria-label="Back to the katas">
          <Logo />
        </Link>
        <div className="min-w-0">
          <div className="truncate text-[11px] text-muted">Kata · {kata.minutes} min · TypeScript, JavaScript or Python</div>
          <h1 className="truncate text-sm font-semibold leading-tight">{kata.title}</h1>
        </div>
        {solved && <Badge tone="ok">Passed</Badge>}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <label htmlFor="kata-language" className="sr-only">
            Language
          </label>
          <select id="kata-language" value={language} onChange={(e) => choose(e.target.value as KataLanguage)} className="h-8 rounded-md border border-line bg-panel-2 px-2 text-xs">
            {KATA_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {KATA_LANGUAGE_LABEL[l]}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" onClick={() => write(kata.starters[language])} disabled={busy}>
            Reset to starter
          </Button>
          <Button size="sm" variant="primary" onClick={() => void go()} disabled={busy}>
            {busy ? (language === "python" && !run ? "Starting Python…" : "Running…") : "Run scenarios"}
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <StorageNotice />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="flex max-h-[45vh] shrink-0 flex-col overflow-auto border-b border-line bg-panel p-4 text-sm lg:max-h-none lg:w-[380px] lg:border-b-0 lg:border-r" aria-label="The kata">
          <Markdown source={kata.prompt} />
          <h2 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">API: {kata.className}</h2>
          <ul className="mt-1 space-y-1.5">
            {kata.api.map((m) => (
              <li key={m.name}>
                <code className="font-mono text-xs">{m.signature}</code>
                <div className="text-xs text-muted">{m.description}</div>
              </li>
            ))}
          </ul>
          <h2 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Scenarios</h2>
          <ul className="mt-1 space-y-1">
            {kata.tests.map((t) => {
              const r = byName.get(t.name);
              return (
                <li key={t.name} className="flex items-start gap-1.5 text-xs">
                  <StatusIcon status={r ? (r.status === "passed" ? "passed" : "failed") : "idle"} />
                  <span>{t.name}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">These run in your browser. Server-verified grading uses further scenarios you do not see.</p>
        </aside>
        <div className="flex min-h-[420px] min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-[3]">
            <CodeEditor path={file} value={code} onChange={write} dark={dark} diagnostics={run?.line && run.status === "compile_error" ? [{ file, line: run.line, message: run.message ?? "Syntax error" }] : []} onRun={() => void go()} />
          </div>
          <section className="min-h-0 flex-[2] overflow-auto border-t border-line bg-panel p-3 text-xs" aria-live="polite" aria-label="Results">
            {!run && <p className="text-muted">Run the scenarios to see results. Python starts the first time you run it (about 10 MB, then cached).</p>}
            {run && (
              <>
                <p className={cx("font-medium", run.status === "passed" ? "text-ok" : "text-bad")}>
                  {run.status === "passed"
                    ? `All ${run.scenarios.length} scenarios pass (${KATA_LANGUAGE_LABEL[run.language]}, ${run.wallMs} ms).`
                    : run.status === "compile_error"
                      ? `It does not compile${run.line ? ` (line ${run.line})` : ""}: ${run.message}`
                      : run.status === "timeout"
                        ? run.message
                        : run.status === "platform_error"
                          ? `The runner had a problem, not your code: ${run.message}`
                          : run.message ?? `${run.scenarios.filter((s) => s.status === "passed").length} of ${run.scenarios.length} scenarios pass.`}
                </p>
                <ul className="mt-2 space-y-1.5">
                  {run.scenarios
                    .filter((s) => s.status === "failed")
                    .map((s) => (
                      <li key={s.name}>
                        <span className="font-medium">{s.name}</span>
                        <div className="text-bad">{s.message}</div>
                      </li>
                    ))}
                </ul>
                {run.output && (
                  <pre className="mt-3 max-h-40 overflow-auto rounded-md bg-panel-2 p-2 font-mono text-[11px]" aria-label="Printed output">
                    {run.output}
                  </pre>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
