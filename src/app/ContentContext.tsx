import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { chaptersOf, conceptTitle, drillsOf, type Catalog, type CatalogEntry } from "@/content";
import { cachedCatalog, contentSource, fetchCatalog, type ContentSource } from "@/content/registry";

export type CatalogStatus = "loading" | "ready" | "offline" | "error" | "unconfigured";

interface ContentValue {
  source: ContentSource | null;
  catalog: Catalog | null;
  /** "offline": showing the copy cached on this device because the registry could not be reached. */
  status: CatalogStatus;
  error: string | null;
  retry: () => void;
  entry: (missionId: string) => CatalogEntry | undefined;
  chapters: CatalogEntry[];
  drills: CatalogEntry[];
  conceptTitle: (id: string) => string;
  /** Starts loading the catalog; called by useContent(), so pages that never read it never fetch it. */
  want: () => void;
}

const Ctx = createContext<ContentValue | null>(null);

/**
 * The catalog: shown from this device's cache at once, then refreshed from the registry. Nothing is
 * read until a page asks for it, so the homepage and pages that do not list exercises make no
 * registry requests (finding F04).
 */
export function ContentProvider({ children }: { children: ReactNode }) {
  const source = useMemo(() => contentSource(), []);
  const [wanted, setWanted] = useState(false);
  const want = useCallback(() => setWanted(true), []);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [status, setStatus] = useState<CatalogStatus>(source ? "loading" : "unconfigured");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!source || !wanted) return;
    let live = true;
    (async () => {
      const cached = await cachedCatalog(source).catch(() => undefined);
      if (live && cached) setCatalog(cached);
      try {
        const fresh = await fetchCatalog(source);
        if (!live) return;
        setCatalog(fresh);
        setStatus("ready");
        setError(null);
      } catch (e) {
        if (!live) return;
        setStatus(cached ? "offline" : "error");
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [source, wanted, attempt]);

  useEffect(() => {
    if (!wanted) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry, wanted]);

  const value = useMemo<ContentValue>(() => {
    const byId = new Map((catalog?.exercises ?? []).map((e) => [e.id, e]));
    return {
      source,
      catalog,
      status,
      error,
      retry,
      entry: (id) => byId.get(id),
      chapters: catalog ? chaptersOf(catalog) : [],
      drills: catalog ? drillsOf(catalog) : [],
      conceptTitle: (id) => conceptTitle(catalog, id),
      want,
    };
  }, [source, catalog, status, error, retry, want]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useContent(): ContentValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useContent must be used inside ContentProvider");
  const { want } = v;
  useEffect(want, [want]);
  return v;
}
