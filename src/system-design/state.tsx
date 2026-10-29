import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useApp } from "@/app/AppContext";
import {
  db,
  onWorkspaceChange,
  remoteWorkspaceKey,
  workspaceKey,
  type WorkspaceRec,
} from "@/app/store";
import {
  DOCUMENT_FILE,
  readDocument,
  serializeDocument,
  type LearningDocument,
} from "./model";

type Documents = Record<string, LearningDocument>;
interface AcademyState {
  ready: boolean;
  error: string;
  get: <T>(id: string, field: string, fallback: T) => T;
  save: (id: string, patch: Record<string, unknown>) => Promise<boolean>;
}
const Context = createContext<AcademyState | null>(null);
export function AcademyProvider({ children }: { children: ReactNode }) {
  const { owner, ready: appReady } = useApp();
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    documents: Documents;
  } | null>(null);
  const [error, setError] = useState("");
  const documents = useRef<Documents>({});
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let live = true;
    documents.current = {};
    setSnapshot(null);
    setError("");
    if (!appReady) return;
    let revision = 0;
    const load = async () => {
      const ticket = ++revision;
      try {
        const rows = await db.allWorkspaces(owner);
        if (!live || ticket !== revision) return;
        const next: Documents = {};
        for (const row of rows)
          if (row.kind === "academy")
            next[remoteWorkspaceKey(row.key).slice(8)] = readDocument(
              row.files,
            );
        documents.current = next;
        setSnapshot({ owner, documents: next });
      } catch {
        if (live)
          setError(
            "Your saved learning could not be opened. Refresh to retry.",
          );
      }
    };
    void load();
    const unsubscribe = onWorkspaceChange((changedOwner) => {
      if (changedOwner === owner) void queue.current.then(load);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [owner, appReady]);
  const save = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      if (
        !/^[a-z0-9-]{1,64}$/.test(id) ||
        !snapshot ||
        snapshot.owner !== owner
      )
        return false;
      const targetOwner = owner;
      const at = Date.now();
      const task = async () => {
        // Capture ownership at dispatch; switching accounts cannot redirect an in-flight write.
        const key = workspaceKey(targetOwner, "academy", id);
        const existing = await db.getWorkspace(key);
        const doc = readDocument(existing?.files ?? {});
        for (const [field, value] of Object.entries(patch))
          doc.fields[field] = {
            at: Math.max(at, (doc.fields[field]?.at ?? 0) + 1),
            value,
          };
        const text = serializeDocument(doc);
        if (new TextEncoder().encode(text).length > 180_000)
          throw new Error(
            "This saved design is too large. Remove some components or shorten your notes.",
          );
        const record: WorkspaceRec = {
          key,
          owner: targetOwner,
          kind: "academy",
          files: { [DOCUMENT_FILE]: text },
          seed: 1,
          updatedAt: Math.max(at, (existing?.updatedAt ?? 0) + 1),
        };
        await db.putWorkspace(record);
        if (currentOwner.current === targetOwner) {
          documents.current = { ...documents.current, [id]: doc };
          setSnapshot({ owner: targetOwner, documents: documents.current });
          setError("");
        }
      };
      const result = queue.current.then(task);
      queue.current = result.catch(() => {});
      try {
        await result;
        return true;
      } catch (e) {
        if (currentOwner.current === targetOwner)
          setError(
            e instanceof Error
              ? e.message
              : "Could not save this change. Please try again.",
          );
        return false;
      }
    },
    [owner, snapshot],
  );
  const ready = appReady && snapshot?.owner === owner;
  const get = <T,>(id: string, field: string, fallback: T): T =>
    ready
      ? ((snapshot.documents[id]?.fields[field]?.value as T) ?? fallback)
      : fallback;
  return (
    <Context.Provider value={{ ready, error, get, save }}>
      {children}
    </Context.Provider>
  );
}
export function useAcademy() {
  const state = useContext(Context);
  if (!state) throw new Error("AcademyProvider is required");
  return state;
}
