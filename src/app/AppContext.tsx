import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  LAST_ACCOUNT_KEY,
  LAST_PROVIDER_KEY,
  MIGRATE_KEY,
  RETURN_KEY,
  enabledProviders,
  isAuthProvider,
  providersFromConfig,
  needsSignIn,
  safeReturnPath,
  session as tabSession,
  type AuthProvider,
  type GateReason,
} from "./auth";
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
import { AUTH_CALLBACK_PATH, fetchAuthSettings, supabase } from "./supabase";
import { fetchUnsolvedReveals, withReveals } from "./solutions";
import { GOOGLE_NONCE_KEY, GOOGLE_STATE_KEY, googleAuthorizeUrl, googleClientId, randomToken, sha256Hex } from "./googleSignIn";
import { SyncEngine, supabaseRemote, type SyncStatus } from "./sync";

export interface Account {
  id: string;
  name: string;
  email?: string;
  /** The session ended without the user signing out (expiry, revoked elsewhere). Their local work stays visible. */
  expired?: boolean;
}

interface AppState {
  /** "guest" when signed out, "u:<user id>" when signed in (or when a session has expired). Scopes every local record. */
  owner: string;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  progress: ProgressRec;
  setProgress: (p: ProgressRec) => Promise<void>;
  reloadProgress: () => Promise<void>;
  persistent: boolean | null;
  /** True once auth state, the first sync and progress for the current owner are in. */
  ready: boolean;
  announce: (message: string) => void;
  /** Whether this build has accounts configured. Without them nothing is gated. */
  cloud: boolean;
  account: Account | null;
  sync: SyncStatus | null;
  syncNow: () => Promise<void>;
  /** Returns true when the action may go ahead; otherwise opens the sign-in dialog and returns false. */
  requireSignIn: (reason: GateReason) => boolean;
  gated: boolean;
  signInPrompt: GateReason | null;
  openSignIn: (reason: GateReason) => void;
  closeSignIn: () => void;
  /** Sign-in providers switched on in Supabase, in the order to offer them. */
  providers: AuthProvider[];
  /** The provider used last on this browser, offered first when signing in again. */
  lastProvider: AuthProvider | null;
  signIn: (opts?: { moveGuestWork?: boolean; provider?: AuthProvider }) => Promise<void>;
  signOut: (opts: { removeLocal: boolean; force?: boolean }) => Promise<{ ok: true } | { ok: false; pending: number }>;
  deleteAccount: () => Promise<void>;
  /** Set after sign-in when this browser holds guest work that could move into the account. */
  migration: { accountHasProject: boolean } | null;
  /** What an automatic move did, shown once. */
  migrationNotice: string[] | null;
  dismissMigrationNotice: () => void;
  migrateGuest: () => Promise<string[]>;
  keepGuestSeparate: () => void;
}

const Ctx = createContext<AppState | null>(null);

function applyTheme(theme: Prefs["theme"]) {
  const dark = theme === "system" ? !window.matchMedia || window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

const keptSeparateKey = (userId: string) => `am.guest-kept-separate.${userId}`;

const local = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Expired-session recovery degrades to signed-out; nothing is lost.
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to remove.
    }
  },
};

function accountFrom(s: Session): Account {
  const meta = s.user.user_metadata as { user_name?: string; full_name?: string; name?: string } | undefined;
  return { id: s.user.id, name: meta?.full_name || meta?.name || meta?.user_name || s.user.email || "Your account", email: s.user.email };
}

const FIRST_SYNC_TIMEOUT_MS = 8000;

export function AppProvider({ children }: { children: ReactNode }) {
  const sb = supabase();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!sb);
  const [lastAccount, setLastAccount] = useState<Account | null>(() => (sb ? local.get<Account>(LAST_ACCOUNT_KEY) : null));
  const explicitSignOut = useRef(false);

  const sessionUserId = session?.user.id ?? null;
  // The same object until the session or remembered account changes, so effects that depend on it
  // do not re-run on every render.
  const account = useMemo<Account | null>(() => (session ? accountFrom(session) : lastAccount ? { ...lastAccount, expired: true } : null), [session, lastAccount]);
  const owner = account ? ownerForUser(account.id) : OWNER_GUEST;

  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [progress, setProgressState] = useState<ProgressRec>(() => emptyProgress(owner));
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [syncedFor, setSyncedFor] = useState<string | null>(null);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [migration, setMigration] = useState<AppState["migration"]>(null);
  const [migrationNotice, setMigrationNotice] = useState<string[] | null>(null);
  const [signInPrompt, setSignInPrompt] = useState<GateReason | null>(null);
  const [providers, setProviders] = useState<AuthProvider[]>(() => providersFromConfig(import.meta.env.VITE_AUTH_PROVIDERS) ?? ["github"]);
  const [lastProvider, setLastProvider] = useState<AuthProvider | null>(() => {
    const saved = local.get<string>(LAST_PROVIDER_KEY);
    return isAuthProvider(saved) ? saved : null;
  });

  // The providers named at build time are shown at once. Supabase is asked which are actually on
  // only when someone opens sign-in, so visitors who never sign in cause no Auth request (F04).
  // Keeps the account's profile and coarse "last active" time (migration 0017). The server writes at
  // most every 5 minutes; a missing function (migration not applied yet) is ignored.
  useEffect(() => {
    if (!sb || !sessionUserId) return;
    void sb.rpc("touch_profile").then(() => undefined, () => undefined);
  }, [sb, sessionUserId]);
  const settingsAsked = useRef(false);
  useEffect(() => {
    if (!sb || !signInPrompt || settingsAsked.current) return;
    settingsAsked.current = true;
    void fetchAuthSettings().then((settings) => settings && setProviders(enabledProviders(settings)));
  }, [sb, signInPrompt]);
  const [message, setMessage] = useState("");
  const clearTimer = useRef<number>();
  const engine = useRef<SyncEngine | null>(null);

  const announce = useCallback((m: string) => {
    setMessage("");
    window.clearTimeout(clearTimer.current);
    window.setTimeout(() => setMessage(m), 30);
    clearTimer.current = window.setTimeout(() => setMessage(""), 6000);
  }, []);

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

  // Auth state. Other tabs' sign-ins and sign-outs arrive here too (supabase-js shares the session).
  useEffect(() => {
    if (!sb) return;
    let live = true;
    const apply = (s: Session | null) => {
      setSession(s);
      if (s) {
        explicitSignOut.current = false;
        const a = accountFrom(s);
        local.set(LAST_ACCOUNT_KEY, a);
        setLastAccount(a);
      } else if (explicitSignOut.current) {
        local.remove(LAST_ACCOUNT_KEY);
        setLastAccount(null);
      } else {
        // Ended without a sign-out here: another tab signed out (it removed the marker first) or the session expired.
        setLastAccount(local.get<Account>(LAST_ACCOUNT_KEY));
      }
    };
    sb.auth.getSession().then(({ data }) => {
      if (!live) return;
      apply(data.session);
      setAuthReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((_event, s) => apply(s));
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

  // One sync engine per signed-in user. Pages wait for its first pull (and any automatic move of guest work)
  // so a workspace never loads half-synced.
  useEffect(() => {
    if (!sb || !sessionUserId) {
      setSync(null);
      setMigration(null);
      return;
    }
    const userId = sessionUserId;
    const accountOwner = ownerForUser(userId);
    const e = new SyncEngine(supabaseRemote(sb), userId, (s) => {
      setSync(s);
      if (s.state === "synced") void db.getProgress(accountOwner).then(setProgressState);
    });
    engine.current = e;
    let live = true;
    const timeout = window.setTimeout(() => live && setSyncedFor(userId), FIRST_SYNC_TIMEOUT_MS);
    (async () => {
      await e.start();
      if (!live) return;
      const moveAutomatically = tabSession.take(MIGRATE_KEY) === "1";
      const keptSeparate = local.get<string>(keptSeparateKey(userId)) === "1";
      if (await db.hasData(OWNER_GUEST)) {
        if (moveAutomatically) {
          const plan = planGuestMigration(await db.ownerData(OWNER_GUEST), await db.ownerData(accountOwner), accountOwner, Date.now());
          for (const w of plan.workspaces) await db.putWorkspace(w);
          for (const c of plan.checkpoints) await db.putCheckpoint(c);
          for (const r of plan.runs) await db.putRun(r, { keep: 50 });
          await db.putProgress(plan.progress);
          await db.deleteOwner(OWNER_GUEST);
          if (live) setMigrationNotice(plan.summary);
          void e.push();
        } else if (!keptSeparate) {
          const accountHasProject = (await db.ownerData(accountOwner)).runs.some((r) => r.workspaceKey === workspaceKey(accountOwner, "project"));
          if (live) setMigration({ accountHasProject });
        }
      }
      // Solutions opened before solving, possibly on another device, cost this account those points.
      const reveals = await fetchUnsolvedReveals(sb);
      if (live && reveals.length) {
        const p = await db.getProgress(accountOwner);
        const next = withReveals(p, reveals);
        if (next !== p) await db.putProgress({ ...next, updatedAt: Date.now() });
      }
      if (!live) return;
      await reloadProgress();
      window.clearTimeout(timeout);
      setSyncedFor(userId);
    })();
    return () => {
      live = false;
      window.clearTimeout(timeout);
      e.stop();
      if (engine.current === e) engine.current = null;
    };
    // reloadProgress changes with owner, which follows the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, sessionUserId]);

  const gated = needsSignIn({ cloud: !!sb, signedIn: !!session, expired: !session && !!lastAccount });

  // Another tab signed in, or the user came back signed in: the prompt has nothing left to ask.
  useEffect(() => {
    if (!gated && signInPrompt) setSignInPrompt(null);
  }, [gated, signInPrompt]);

  const signIn = useCallback(
    async (opts?: { moveGuestWork?: boolean; provider?: AuthProvider }) => {
      if (!sb) return;
      const provider = opts?.provider ?? (lastProvider && providers.includes(lastProvider) ? lastProvider : providers[0]);
      tabSession.set(RETURN_KEY, safeReturnPath(`${window.location.pathname}${window.location.search}`));
      if (opts?.moveGuestWork) tabSession.set(MIGRATE_KEY, "1");
      local.set(LAST_PROVIDER_KEY, provider);
      setLastProvider(provider);
      const googleId = provider === "google" ? googleClientId() : null;
      if (googleId) {
        // Return to this site rather than Supabase's domain, so Google names this site (googleSignIn.ts).
        const state = randomToken();
        const nonce = randomToken();
        tabSession.set(GOOGLE_STATE_KEY, state);
        tabSession.set(GOOGLE_NONCE_KEY, nonce);
        const url = googleAuthorizeUrl({ clientId: googleId, origin: window.location.origin, state, hashedNonce: await sha256Hex(nonce) });
        window.location.assign(url);
        return;
      }
      const { error } = await sb.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}${AUTH_CALLBACK_PATH}`,
          // Let people with several Google accounts choose, instead of silently using the last one.
          ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
        },
      });
      if (error) throw error;
    },
    [sb, providers, lastProvider],
  );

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
      ready: authReady && loadedFor === owner && (!sessionUserId || syncedFor === sessionUserId),
      announce,
      cloud: !!sb,
      account,
      sync,
      syncNow: async () => {
        await engine.current?.syncNow();
      },
      gated,
      requireSignIn: (reason) => {
        if (!gated) return true;
        setSignInPrompt(lastAccount && !session ? "expired" : reason);
        return false;
      },
      signInPrompt,
      openSignIn: (reason) => setSignInPrompt(reason),
      closeSignIn: () => setSignInPrompt(null),
      providers,
      lastProvider,
      signIn,
      signOut: async ({ removeLocal, force }) => {
        if (!sb) return { ok: true };
        const left = (await engine.current?.flush()) ?? 0;
        if (left > 0 && !force) return { ok: false, pending: left };
        const signedOutOwner = owner;
        explicitSignOut.current = true;
        local.remove(LAST_ACCOUNT_KEY); // first, so other tabs see a deliberate sign-out rather than an expiry
        setLastAccount(null);
        await sb.auth.signOut();
        if (removeLocal) await db.deleteOwner(signedOutOwner);
        // Course content is for signed-in learners: never leave it cached after sign-out.
        else await db.deleteContentPrefix(`academy:${signedOutOwner}:`);
        return { ok: true };
      },
      deleteAccount: async () => {
        if (!sb || !sessionUserId) return;
        const { error } = await sb.rpc("delete_current_user");
        if (error) throw new Error(error.message);
        engine.current?.stop();
        explicitSignOut.current = true;
        local.remove(LAST_ACCOUNT_KEY);
        local.remove(keptSeparateKey(sessionUserId));
        setLastAccount(null);
        await sb.auth.signOut();
        await db.deleteOwner(ownerForUser(sessionUserId));
      },
      migration,
      migrationNotice,
      dismissMigrationNotice: () => setMigrationNotice(null),
      migrateGuest: async () => {
        if (!sessionUserId) return [];
        const accountOwner = ownerForUser(sessionUserId);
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
        if (sessionUserId) local.set(keptSeparateKey(sessionUserId), "1");
        setMigration(null);
      },
    }),
    // account is derived from session and lastAccount, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owner, prefs, progress, reloadProgress, persistent, authReady, loadedFor, syncedFor, sb, session, lastAccount, sync, sessionUserId, migration, migrationNotice, gated, signInPrompt, providers, lastProvider, signIn, announce],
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
