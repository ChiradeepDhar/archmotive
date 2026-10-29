import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { contentBase, readAsset, readCatalog, readLesson } from "./catalog";
import type { AcademyCatalog, CodeAsset, Lesson, LessonSummary } from "./types";
interface Value {
  catalog: AcademyCatalog | null;
  status: "loading" | "ready" | "offline" | "error";
  error: string;
  retry: () => void;
  loadLesson: (entry: LessonSummary) => Promise<Lesson>;
  loadCode: (asset: CodeAsset) => Promise<string>;
}
const Context = createContext<Value | null>(null);
export function AcademyContentProvider({ children }: { children: ReactNode }) {
  const base = useMemo(
    () =>
      contentBase(
        import.meta.env.VITE_ACADEMY_CONTENT_URL,
        window.location.origin,
      ),
    [],
  );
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
      try {
        return await readLesson(base, entry);
      } catch (original) {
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
        const lesson = await readLesson(base, replacement);
        setCatalog(latest.catalog);
        return lesson;
      }
    },
    [base],
  );
  const loadCode = useCallback(
    (asset: CodeAsset) => {
      if (!base)
        return Promise.reject(new Error("Course library unavailable."));
      return readAsset(base, asset);
    },
    [base],
  );
  return (
    <Context.Provider
      value={{ catalog, status, error, retry, loadLesson, loadCode }}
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
  }>({ hash: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    if (!entry) return;
    setState({ hash: entry.sha256 });
    void loadLesson(entry)
      .then((lesson) => {
        if (live) setState({ hash: entry.sha256, lesson });
      })
      .catch((e) => {
        if (live)
          setState({
            hash: entry.sha256,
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
    retry: () => setAttempt((a) => a + 1),
  };
}
