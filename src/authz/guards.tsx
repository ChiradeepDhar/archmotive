import { Fragment, type ReactNode } from 'react';
import { NotFound } from '@/pages/NotFound';
import { useAuthorization } from './AuthorizationContext';
import type { Permission } from './permissions';

export function Can({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useAuthorization();
  return can(permission) ? <>{children}</> : null;
}
export function RequirePermission({ permission, children, fallback = <NotFound /> }: {
  permission: Permission; children: ReactNode; fallback?: ReactNode;
}) {
  const access = useAuthorization();
  if (access.status === 'loading') return <div className="am-content-loading" role="status"><span /><p>Opening page…</p></div>;
  if (!access.can(permission)) return <>{fallback}</>;
  return <Fragment key={access.userId}>{children}</Fragment>;
}
