import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthorizationContext, type Authorization } from '../../src/authz/AuthorizationContext';
import { Can, RequirePermission } from '../../src/authz/guards';
import { accessForUser, GUEST_ACCESS, parseAccess, permits, type AccessSnapshot } from '../../src/authz/permissions';

const admin: AccessSnapshot = { userId: 'admin-id', role: 'admin', permissions: ['analytics.read'], status: 'ready' };
const learner: AccessSnapshot = { userId: 'learner-id', role: 'learner', permissions: [], status: 'ready' };
function render(access: AccessSnapshot, child: ReturnType<typeof createElement>) {
  const value: Authorization = { ...access, can: (permission) => permits(access, permission), refresh: () => {} };
  return renderToStaticMarkup(createElement(AuthorizationContext.Provider, { value }, child));
}
describe('RBAC UI guards', () => {
  it('completely omits admin buttons and links for guests, learners and failed role checks', () => {
    const button = createElement(Can, { permission: 'analytics.read', children: createElement('a', { href: '/analytics' }, 'Analytics') });
    for (const access of [GUEST_ACCESS, learner, { ...admin, status: 'loading' as const }, { ...admin, status: 'unavailable' as const }]) expect(render(access, button)).toBe('');
    expect(render(admin, button)).toContain('href="/analytics"');
  });
  it('does not mount the protected page or run its data-fetching code for unauthorized visits', () => {
    const page = vi.fn(() => createElement('section', null, 'Private metrics'));
    const route = createElement(RequirePermission, { permission: 'analytics.read', fallback: createElement('span', null, 'Page not found'), children: createElement(page) });
    expect(render(learner, route)).toBe('<span>Page not found</span>');
    expect(render(GUEST_ACCESS, route)).toBe('<span>Page not found</span>');
    expect(render({ ...admin, status: 'loading' }, route)).not.toContain('Private metrics');
    expect(page).not.toHaveBeenCalled();
    expect(render(admin, route)).toBe('<section>Private metrics</section>');
    expect(page).toHaveBeenCalledTimes(1);
  });
  it('invalidates permissions immediately on sign-out or switching to another account', () => {
    expect(permits(accessForUser(admin, 'learner-id'), 'analytics.read')).toBe(false);
    expect(permits(accessForUser(admin, null), 'analytics.read')).toBe(false);
    expect(permits(accessForUser(admin, 'admin-id'), 'analytics.read')).toBe(true);
  });
  it('rejects malformed roles, permissions and contradictory grants', () => {
    expect(parseAccess({ role: 'admin', permissions: ['analytics.read'] })).toEqual({ role: 'admin', permissions: ['analytics.read'] });
    expect(parseAccess({ email: 'owner@example.test', is_admin: true })).toBeNull();
    expect(parseAccess({ role: 'learner', permissions: ['analytics.read'] })).toBeNull();
    expect(parseAccess({ role: 'admin', permissions: ['*'] })).toBeNull();
    expect(parseAccess({ role: 'superadmin', permissions: ['analytics.read'] })).toBeNull();
  });
});

describe('customer administration permission', () => {
  it('accepts customers.read for the admin only', () => {
    expect(parseAccess({ role: 'admin', permissions: ['analytics.read', 'customers.read'] })).toEqual({ role: 'admin', permissions: ['analytics.read', 'customers.read'] });
    expect(parseAccess({ role: 'learner', permissions: ['customers.read'] })).toBeNull();
    const admin: AccessSnapshot = { userId: 'admin-id', role: 'admin', permissions: ['customers.read'], status: 'ready' };
    expect(permits(admin, 'customers.read')).toBe(true);
    expect(permits(accessForUser(admin, 'someone-else'), 'customers.read')).toBe(false);
  });
});
