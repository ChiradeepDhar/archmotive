export const PERMISSIONS = ['analytics.read', 'customers.read'] as const;
/** Granted to the admin role only; a response giving one to anyone else is rejected. */
const ADMIN_ONLY: readonly Permission[] = ['analytics.read', 'customers.read'];
export type Permission = typeof PERMISSIONS[number];
export type AppRole = 'guest' | 'learner' | 'admin';
export type AccessStatus = 'loading' | 'ready' | 'unavailable';
export interface AccessSnapshot {
  userId: string | null;
  role: AppRole;
  permissions: readonly Permission[];
  status: AccessStatus;
}
export const GUEST_ACCESS: AccessSnapshot = { userId: null, role: 'guest', permissions: [], status: 'ready' };

/** Only the server supplies roles; storage, profile metadata and email are ignored. */
export function parseAccess(value: unknown): Pick<AccessSnapshot, 'role' | 'permissions'> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if ((r.role !== 'admin' && r.role !== 'learner') || !Array.isArray(r.permissions)
    || !r.permissions.every((p: unknown) => typeof p === 'string' && PERMISSIONS.includes(p as Permission))) return null;
  if (r.role !== 'admin' && r.permissions.some((p) => ADMIN_ONLY.includes(p as Permission))) return null;
  return { role: r.role, permissions: [...new Set(r.permissions)] as Permission[] };
}
export function permits(access: AccessSnapshot, permission: Permission): boolean {
  return access.status === 'ready' && access.userId !== null && access.role !== 'guest' && access.permissions.includes(permission);
}
export function accessForUser(snapshot: AccessSnapshot, userId: string | null): AccessSnapshot {
  if (!userId) return GUEST_ACCESS;
  return snapshot.userId === userId ? snapshot : { userId, role: 'learner', permissions: [], status: 'loading' };
}
