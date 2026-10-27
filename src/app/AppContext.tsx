import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OWNER_GUEST, db, emptyProgress, loadPrefs, savePrefs, storage, type Prefs, type ProgressRec } from "./store";

interface AppState {
  owner: string;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  progress: ProgressRec;
  setProgress: (p: ProgressRec) => Promise<void>;
  reloadProgress: () => Promise<void>;
  persistent: boolean | null;
  /** True once progress has been read from storage. */
  ready: boolean;
  announce: (message: string) => void;
}

const Ctx = createContext<AppState | null>(null);

function applyTheme(theme: Prefs["theme"]) {
  const dark = theme === "system" ? !window.matchMedia || window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function AppProvider({ children }: { children: ReactNode }) {
  const owner = OWNER_GUEST;
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [progress, setProgressState] = useState<ProgressRec>(() => emptyProgress(owner));
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const clearTimer = useRef<number>();

  useEffect(() => {
    applyTheme(prefs.theme);
    if (prefs.theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [prefs.theme]);

  const reloadProgress = useCallback(async () => {
    setProgressState(await db.getProgress(owner));
    setReady(true);
  }, [owner]);

  useEffect(() => {
    storage().then((s) => setPersistent(s.persistent));
    reloadProgress();
  }, [reloadProgress]);

  const value = useMemo<AppState>(
    () => ({
      owner,
      prefs,
      setPrefs: (p) =>
        setPrefsState((cur) => {
          const next = { ...cur, ...p };
          savePrefs(next);
          return next;
        }),
      progress,
      setProgress: async (p) => {
        setProgressState(p);
        await db.putProgress(p);
      },
      reloadProgress,
      persistent,
      ready,
      announce: (m) => {
        setMessage("");
        window.clearTimeout(clearTimer.current);
        window.setTimeout(() => setMessage(m), 30);
        clearTimer.current = window.setTimeout(() => setMessage(""), 6000);
      },
    }),
    [owner, prefs, progress, reloadProgress, persistent, ready],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="sr-only" role="status" aria-live="polite">
        {message}
      </div>
    </Ctx.Provider>
  );
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
