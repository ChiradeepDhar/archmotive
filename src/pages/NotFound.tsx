import { Link, isRouteErrorResponse, useRouteError } from "react-router-dom";

export function NotFound() {
  return (
    <div className="am-content-state">
      <span className="am-section-kicker">A DIFFERENT PATH</span>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted">That address does not match anything in AfterMerge.</p>
      <Link to="/app" className="mt-4 inline-block text-sm text-accent underline">
        Go to the dashboard
      </Link>
    </div>
  );
}

export function RouteError() {
  const err = useRouteError();
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : "Unknown error";
  return (
    <div className="am-content-state" role="alert">
      <span className="am-section-kicker">YOUR WORK IS SAFE</span>
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted">
        The page failed to render. Your saved drafts are stored separately and are not affected.
      </p>
      <pre className="mt-3 overflow-auto rounded bg-panel-2 p-3 font-mono text-xs">{message}</pre>
      <a href="/app" className="mt-4 inline-block text-sm text-accent underline">
        Reload the dashboard
      </a>
    </div>
  );
}
