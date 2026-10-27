import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { planGuestMigration } from "./merge";
import {
  OWNER_GUEST,
  db,
  emptyProgress,
  loadPrefs,
  ownerForUser,
  savePrefs,
  storage,
  workspaceKey,
  type Prefs,
  type ProgressRec,
} from "./store";
import { AUTH_CALLBACK_PATH, supabase } from "./supabase";
import { SyncEngine, supabaseRemote, type SyncStatus } from "./sync";

export interface Account {
  id: string;
  name: string;
  email?: string;
}

interface AppState {
  /** "guest" when signed out, "u:<user id>" when signed in. Scopes every local record. */
  owner: string;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  progress: ProgressRec;
  setProgress: (p: ProgressRec) => Promise<void>;
  reloadProgress: () => Promise<void>;
  persistent: boolean | null;
  /** True once auth state and progress for the current owner have been read. */
  ready: boolean;
  announce: (message: string) => void;
  /** Whether this build has cloud sync configured. */
  cloud: boolean;
  account: Account | null;
  sync: SyncStatus | null;
  syncNow: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: (opts: { removeLocal: boolean; force?: boolean }) => Promise<{ ok: true } | { ok: false; pending: number }>;
  deleteAccount: () => Promise<void>;
  /** Set after sign-in when this browser holds guest work that could move into the account. */
  migration: { accountHasProject: boolean } | null;
  migrateGuest: () => Promise<string[]>;
  keepGuestSeparate: () => void;
}

const Ctx = createContext<AppState | null>(null);

function applyTheme(theme: Prefs["theme"]) {
  const dark = theme === "system" ? !window.matchMedia || window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

const keptSeparateKey = (userId: string) => `am.guest-kept-separate.${userId}`;

function accountFrom(session: Session | null): Account | null {
  if (!session) return null;
  const meta = session.user.user_metadata as { user_name?: string; full_name?: string; name?: string } | undefined;
  return { id: session.user.id, name: meta?.full_name || meta?.name || meta?.user_name || session.user.email || "Your account", email: session.user.email };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const sb = supabase();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!sb);
  const userId = session?.user.id ?? null;
  const owner = userId ? ownerForUser(userId) : OWNER_GUEST;

  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [progress, setProgressState] = useState<ProgressRec>(() => emptyProgress(owner));
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [migration, setMigration] = useState<AppState["migration"]>(null);
  const [message, setMessage] = useState("");
  const clearTimer = useRef<number>();
  const engine = useRef<SyncEngine | null>(null);

  useEffect(() => {
    applyTheme(prefs.theme);
    if (prefs.theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [prefs.theme]);

  useEffect(() => {
    storage().then((s) => setPersistent(s.persistent));
  }, []);

  useEffect(() => {
    if (!sb) return;
    let live = true;
    sb.auth.getSession().then(({ data }) => {
      if (!live) return;
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [sb]);

  const reloadProgress = useCallback(async () => {
    setProgressState(await db.getProgress(owner));
    setLoadedFor(owner);
  }, [owner]);

  useEffect(() => {
    if (authReady) void reloadProgress();
  }, [authReady, reloadProgress]);

  // One sync engine per signed-in user.
  useEffect(() => {
    if (!sb || !userId) {
      setSync(null);
      setMigration(null);
      return;
    }
    const e = new SyncEngine(supabaseRemote(sb), userId, (s) => {
      setSync(s);
      if (s.state === "synced") void db.getProgress(ownerForUser(userId)).then(setProgressState);
    });
    engine.current = e;
    let live = true;
    (async () => {
      await e.start();
      if (!live) return;
      await reloadProgress();
      let keptSeparate = false;
      try {
        keptSeparate = localStorage.getItem(keptSeparateKey(userId)) === "1";
      } catch {
        // Without storage the offer simply shows again next time.
      }
      if (!keptSeparate && (await db.hasData(OWNER_GUEST))) {
        const accountHasProject = !!(await db.getWorkspace(workspaceKey(ownerForUser(userId), "project")));
        if (live) setMigration({ accountHasProject });
      }
    })();
    return () => {
      live = false;
      e.stop();
      if (engine.current === e) engine.current = null;
    };
    // reloadProgress changes with owner, which changes with userId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, userId]);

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
        await db.putProgress({ ...p, updatedAt: Date.now() });
      },
      reloadProgress,
      persistent,
      ready: authReady && loadedFor === owner,
      announce: (m) => {
        setMessage("");
        window.clearTimeout(clearTimer.current);
        window.setTimeout(() => setMessage(m), 30);
        clearTimer.current = window.setTimeout(() => setMessage(""), 6000);
      },
      cloud: !!sb,
      account: accountFrom(session),
      sync,
      syncNow: async () => {
        await engine.current?.syncNow();
      },
      signIn: async () => {
        if (!sb) return;
        const { error } = await sb.auth.signInWithOAuth({
          provider: "github",
          options: { redirectTo: `${window.location.origin}${AUTH_CALLBACK_PATH}` },
        });
        if (error) throw error;
      },
      signOut: async ({ removeLocal, force }) => {
        if (!sb || !userId) return { ok: true };
        const left = (await engine.current?.flush()) ?? 0;
        if (left > 0 && !force) return { ok: false, pending: left };
        const accountOwner = ownerForUser(userId);
        await sb.auth.signOut();
        if (removeLocal) await db.deleteOwner(accountOwner);
        return { ok: true };
      },
      deleteAccount: async () => {
        if (!sb || !userId) return;
        const { error } = await sb.rpc("delete_current_user");
        if (error) throw new Error(error.message);
        const accountOwner = ownerForUser(userId);
        engine.current?.stop();
        await sb.auth.signOut();
        await db.deleteOwner(accountOwner);
        try {
          localStorage.removeItem(keptSeparateKey(userId));
        } catch {
          // Nothing else to clean up.
        }
      },
      migration,
      migrateGuest: async () => {
        if (!userId) return [];
        const accountOwner = ownerForUser(userId);
        const plan = planGuestMigration(await db.ownerData(OWNER_GUEST), await db.ownerData(accountOwner), accountOwner, Date.now());
        for (const w of plan.workspaces) await db.putWorkspace(w);
        for (const c of plan.checkpoints) await db.putCheckpoint(c);
        for (const r of plan.runs) await db.putRun(r, { keep: 50 });
        await db.putProgress(plan.progress);
        await db.deleteOwner(OWNER_GUEST);
        setMigration(null);
        await reloadProgress();
        void engine.current?.push();
        return plan.summary;
      },
      keepGuestSeparate: () => {
        if (userId) {
          try {
            localStorage.setItem(keptSeparateKey(userId), "1");
          } catch {
            // The offer may reappear; harmless.
          }
        }
        setMigration(null);
      },
    }),
    [owner, prefs, progress, reloadProgress, persistent, authReady, loadedFor, sb, session, sync, userId, migration],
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
