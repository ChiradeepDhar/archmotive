# Application roles and permissions

Archmotive uses a central, server-managed role model. Analytics is the first protected feature.

| Role | Personal practice | Analytics navigation / button | Analytics page / report |
| --- | --- | --- | --- |
| Guest | Existing guest behavior | Absent | Denied |
| Learner (default for signed-in users) | Existing signed-in behavior | Absent | Denied |
| Admin (exactly one account) | Existing signed-in behavior | Visible | Requires `analytics.read` |

`public.user_roles` assigns an application role to a Supabase user UUID. `public.role_permissions` maps roles to permissions; only admin has `analytics.read`. A database constraint permits at most one admin, and another prevents granting analytics access to learners. Unassigned accounts default to learner, so there is no signup trigger or profile field that could accidentally grant admin.

`current_access()` returns only the authenticated caller's role and permissions. `has_permission()` enforces protected queries and row-level policies against the current database role. Roles are not copied into long-lived JWT claims, so revocation takes effect on the next backend request without waiting for token renewal. This uses the role/permission table approach described in [Supabase's RBAC guide](https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac), with live database checks instead of a custom claims hook.

## Frontend behavior

- `AuthorizationProvider` is the shared access source. It obtains roles from the backend; email, local storage and user-editable metadata do not authorize anything.
- `Can` renders a protected link or button only when its permission is granted. Unauthorized users receive no placeholder, disabled control or hidden element in the DOM.
- `RequirePermission` wraps the route outside its lazy-loaded page. Unauthorized users see the generic not-found view, and the analytics component and its report requests never start.
- Pending, missing and failed access checks deny access. A switch to another account or sign-out invalidates permissions synchronously. Revalidation runs on focus/reconnection/visibility and every minute while visible; a rejected analytics request clears its report and invalidates access immediately.
- No admin management page or self-promotion endpoint is exposed to app users. Admin access does not grant access to other learners' private code or notes.

## Deployment

Apply migrations through `0007_application_rbac.sql` in order. `0007` migrates an existing analytics owner to admin and removes the former analytics membership table/functions. Do not edit or rerun previously applied migrations.

If no admin is assigned, a trusted operator runs `set_application_admin` once with the owner's verified GitHub email. It resolves exactly one confirmed GitHub-backed Auth account, pins the role to that account's UUID, and demotes any previous admin transactionally. A personal command is prepared in the Git-ignored `.private/activate-analytics-owner.sql`. It is not shipped in the frontend. Ordinary users, including the application admin through the browser, cannot call this bootstrap function or write role/permission tables.

Future protected features should add a permission, assign it to the relevant role in a migration, use `Can` and `RequirePermission`, and enforce it in the backend. Avoid new feature-specific role tables or browser email checks.
