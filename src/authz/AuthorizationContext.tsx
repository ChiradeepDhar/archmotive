import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '@/app/AppContext';
import { supabase } from '@/app/supabase';
import { accessForUser, GUEST_ACCESS, parseAccess, permits, type AccessSnapshot, type Permission } from './permissions';

export interface Authorization extends AccessSnapshot {
  can: (permission: Permission) => boolean;
  refresh: () => void;
}
/**
 * How long a role and permission snapshot is reused before focus, visibility or reconnect refreshes
 * it. The UI only uses it to show or hide owner tools; the server checks permissions on every call.
 */
export const ACCESS_STALE_MS = 10 * 60_000;
export const AuthorizationContext = createContext<Authorization>({ ...GUEST_ACCESS, can: () => false, refresh: () => {} });

export function AuthorizationProvider({ children }: { children: ReactNode }) {
  const { account, cloud } = useApp();
  const userId = cloud && account && !account.expired ? account.id : null;
  const [snapshot, setSnapshot] = useState<AccessSnapshot>(GUEST_ACCESS);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => {
    setSnapshot((old) => ({ ...old, permissions: [], status: 'loading' }));
    setRevision((n) => n + 1);
  }, []);
  useEffect(() => {
    const sb = supabase();
    if (!sb || !userId) return;
    let live = true;
    let busy = false;
    let loadedAt = 0;
    let controller: AbortController | null = null;
    const load = async (force = false) => {
      if (busy || document.visibilityState !== 'visible') return;
      if (!force && Date.now() - loadedAt < ACCESS_STALE_MS) return;
      busy = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 8000);
      try {
        const { data, error } = await sb.rpc('current_access').abortSignal(controller.signal);
        const access = error ? null : parseAccess(data);
        if (access) loadedAt = Date.now();
        if (live) setSnapshot(access ? { userId, ...access, status: 'ready' } : { userId, role: 'learner', permissions: [], status: 'unavailable' });
      } catch {
        if (live) setSnapshot({ userId, role: 'learner', permissions: [], status: 'unavailable' });
      } finally { window.clearTimeout(timeout); busy = false; }
    };
    const update = () => { void load(); };
    void load(true);
    const timer = window.setInterval(update, ACCESS_STALE_MS);
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    document.addEventListener('visibilitychange', update);
    return () => { live = false; controller?.abort(); window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('online', update); document.removeEventListener('visibilitychange', update); };
  }, [userId, revision]);
  const access = accessForUser(snapshot, userId);
  const value = useMemo<Authorization>(() => ({ ...access, can: (permission) => permits(access, permission), refresh }), [access, refresh]);
  return <AuthorizationContext.Provider value={value}>{children}</AuthorizationContext.Provider>;
}
export const useAuthorization = () => useContext(AuthorizationContext);
