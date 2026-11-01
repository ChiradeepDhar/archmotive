// What a learner sees when a problem cannot open here: it is Premium, it needs a free account, today's
// fair-use allowance is used up, or something went wrong. Shared by chapters, drills and labs.
import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { PLANS, PREMIUM_INCLUDES, inr } from "@/app/plans";
import type { CatalogEntry } from "@/content";
import type { ContentUnavailableError } from "@/content/registry";
import { Badge, Button } from "@/ui/kit";

export function ContentGate({ entry, label, back, error, retry }: { entry: CatalogEntry; label: string; back: { to: string; text: string }; error: ContentUnavailableError; retry: () => void }) {
  const { openSignIn } = useApp();
  return (
    <div className={error.reason === "locked" ? "am-content-state am-unlock-state" : "am-content-state text-sm"}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">
        {label}
        {entry.premium && (
          <Badge tone="accent" className="ml-2 align-middle">
            Premium
          </Badge>
        )}
      </p>
      <h1 className="mt-1 text-2xl font-semibold">{entry.title}</h1>
      <p className="mt-3 text-sm">{entry.summary}</p>
      <p className="mt-2 text-xs text-muted">About {entry.minutes} minutes</p>

      {error.reason === "locked" ? (
        <section className="am-unlock" aria-labelledby="unlock-title">
          <h2 id="unlock-title">Unlock this problem with Premium</h2>
          <ul>
            {PREMIUM_INCLUDES.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Link to="/premium" className="am-unlock-cta">
            See Premium plans
          </Link>
          <p className="am-unlock-note">
            One-time passes from {inr(PLANS[0].rupees)}. No auto-renewal. Your free problems and progress stay yours either way.
          </p>
        </section>
      ) : error.reason === "signin" ? (
        <div role="status" className="mt-5 rounded-md border border-line bg-panel p-4">
          <p>{entry.premium ? "Sign in to open this problem. It is part of Premium." : "Sign in to open this problem. It is free with an account."}</p>
          <Button size="sm" variant="primary" className="mt-3" onClick={() => openSignIn("open")}>
            Sign in to open it
          </Button>
        </div>
      ) : (
        <div role="alert" className="mt-5 rounded-md border border-line bg-panel p-4">
          <p>{error.message}</p>
          {error.reason === "update" ? (
            <Button size="sm" variant="primary" className="mt-3" onClick={() => location.reload()}>
              Reload to update
            </Button>
          ) : error.reason !== "missing" && error.reason !== "limit" ? (
            <Button size="sm" className="mt-3" onClick={retry}>
              Try again
            </Button>
          ) : null}
        </div>
      )}
      <Link to={back.to} className="mt-5 inline-block text-sm text-accent underline">
        {back.text}
      </Link>
    </div>
  );
}
