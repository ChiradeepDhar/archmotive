import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useApp } from "@/app/AppContext";
import { PREVIEW_FREE_PLAN } from "@/app/preview";
import { supabase } from "@/app/supabase";
import { fairUseMessage } from "@/content/registry";
import {
  PremiumRequiredError,
  SignInRequiredError,
  contentBase,
  httpAccess,
  readAsset,
  readCatalog,
  readLesson,
  type AssetAccess,
} from "./catalog";
import type { AcademyCatalog, CodeAsset, Lesson, LessonSummary } from "./types";
interface Value {
  catalog: AcademyCatalog | null;
  /** False while the learner is not signed in: lessons show their preview only. */
  canRead: boolean;
  status: "loading" | "ready" | "offline" | "error";
  error: string;
  retry: () => void;
  loadLesson: (entry: LessonSummary) => Promise<Lesson>;
  loadCode: (asset: CodeAsset) => Promise<string>;
}
const Context = createContext<Value | null>(null);

/** A lesson, template or example body, read as the signed-in learner (migration 0013). */
async function rpcAsset(sb: SupabaseClient, sha256: string): Promise<string> {
  const { data, error } = await sb.rpc("academy_asset", { p_sha256: sha256 });
  if (error) {
    if (error.code === "28000") throw new SignInRequiredError();
    if (error.code === "42501") throw new PremiumRequiredError();
    if (error.code === "54000") throw new Error(fairUseMessage(error.hint));
    if (error.code === "P0002") throw new Error("This lesson is not in the current release. Refresh the page to load the latest course.");
    throw new Error("The lesson could not be loaded. Check your connection and try again.");
  }
  if (typeof data !== "string") throw new Error("The lesson could not be loaded.");
  return data;
}
export function AcademyContentProvider({ children }: { children: ReactNode }) {
  const base = useMemo(
    () =>
      contentBase(
        import.meta.env.VITE_ACADEMY_CONTENT_URL,
        window.location.origin,
      ),
    [],
  );
  const { owner, account, cloud } = useApp();
  // Signed-in learners read through the database; a local build without accounts reads the dev
  // server. Signed out (or with an expired session) there is no access: previews only.
  // Depends on who is reading, never on the account object: a new reader would reload the open
  // lesson, and the app re-renders often (sync status, progress).
  const reader = account && !account.expired ? account.id : null;
  const access = useMemo<AssetAccess | null>(() => {
    const sb = supabase();
    if (cloud && sb) return reader ? { owner, fetch: (asset) => rpcAsset(sb, asset.sha256) } : null;
    return base ? httpAccess(base, owner) : null;
  }, [cloud, reader, owner, base]);
  const [catalog, setCatalog] = useState<AcademyCatalog | null>(null),
    [status, setStatus] = useState<Value["status"]>("loading"),
    [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  useEffect(() => {
    let live = true;
    setStatus("loading");
    setError("");
    if (!base) {
      setStatus("error");
      setError("The course library is temporarily unavailable.");
      return;
    }
    void readCatalog(base)
      .then((result) => {
        if (live) {
          setCatalog(result.catalog);
          setStatus(result.offline ? "offline" : "ready");
        }
      })
      .catch((e) => {
        if (live) {
          setStatus("error");
          setError(
            e instanceof Error
              ? e.message
              : "The course library could not be loaded.",
          );
        }
      });
    return () => {
      live = false;
    };
  }, [base, attempt]);
  useEffect(() => {
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);
  const loadLesson = useCallback(
    async (entry: LessonSummary) => {
      if (!base) throw new Error("Course library unavailable.");
      // Previewing the free plan locally (dev only): Premium lessons are refused, as the database refuses them.
      if (PREVIEW_FREE_PLAN && !cloud && entry.access === "premium") throw new PremiumRequiredError();
      try {
        return await readLesson(entry, access);
      } catch (original) {
        if (original instanceof SignInRequiredError || original instanceof PremiumRequiredError) throw original;
        // An open tab may reference a release older than the CDN retention window.
        const latest = await readCatalog(base, true).catch(() => null);
        const replacement = latest?.catalog.lessons.find(
          (l) => l.slug === entry.slug,
        );
        if (
          !latest ||
          latest.offline ||
          !replacement ||
          replacement.sha256 === entry.sha256
        )
          throw original;
        const lesson = await readLesson(replacement, access);
        setCatalog(latest.catalog);
        return lesson;
      }
    },
    [base, access, cloud],
  );
  const loadCode = useCallback(
    (asset: CodeAsset) => {
      if (!base)
        return Promise.reject(new Error("Course library unavailable."));
      return readAsset(asset, access);
    },
    [base, access],
  );
  return (
    <Context.Provider
      value={{ catalog, canRead: !!access, status, error, retry, loadLesson, loadCode }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAcademyContent() {
  const value = useContext(Context);
  if (!value) throw new Error("AcademyContentProvider is required");
  return value;
}
export function useLesson(entry: LessonSummary | undefined) {
  const { loadLesson } = useAcademyContent();
  const [state, setState] = useState<{
    hash: string;
    lesson?: Lesson;
    error?: string;
    locked?: boolean;
    premium?: boolean;
  }>({ hash: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    if (!entry) return;
    // Reloading the lesson already shown (for example after the reader changes) keeps it on screen
    // until the result arrives, instead of flashing the loading state.
    setState((s) => (s.hash === entry.sha256 && s.lesson ? s : { hash: entry.sha256 }));
    void loadLesson(entry)
      .then((lesson) => {
        if (live) setState({ hash: entry.sha256, lesson });
      })
      .catch((e) => {
        if (live)
          setState({
            hash: entry.sha256,
            locked: e instanceof SignInRequiredError,
            premium: e instanceof PremiumRequiredError,
            error:
              e instanceof Error
                ? e.message
                : "The lesson could not be opened.",
          });
      });
    return () => {
      live = false;
    };
  }, [entry?.sha256, loadLesson, attempt]);
  return {
    lesson: state.hash === entry?.sha256 ? state.lesson : undefined,
    error: state.hash === entry?.sha256 ? state.error : undefined,
    locked: state.hash === entry?.sha256 && !!state.locked,
    premium: state.hash === entry?.sha256 && !!state.premium,
    retry: () => setAttempt((a) => a + 1),
  };
}
