// Development only: `VITE_PREVIEW_PLAN=free npm run dev` with local content shows the site as a signed-in
// learner without Premium sees it (locks, glimpses, unlock panels), with no account or database. Production
// builds never set it: import.meta.env.DEV is false there, so this is always false.
export const PREVIEW_FREE_PLAN = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_PLAN === "free";

// Development only: `VITE_PREVIEW_PLAN=open npm run dev` shows the site with open access on (migration 0021):
// no locks, Premium labelled "free for now". Like the line above, always false in production builds.
export const PREVIEW_OPEN_ACCESS = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_PLAN === "open";
