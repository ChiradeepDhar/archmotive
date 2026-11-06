// What a learner sees when a problem cannot open here: it is Premium, it needs a free account, today's
// fair-use allowance is used up, or something went wrong. Shared by chapters, drills and labs.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { FREE_FOR_NOW, useOpenAccess } from "@/app/openAccess";
import { PLANS, PREMIUM_INCLUDES, inr } from "@/app/plans";
import type { CatalogEntry } from "@/content";
import type { ContentUnavailableError } from "@/content/registry";
import { Badge, Button } from "@/ui/kit";

// Widths of the placeholder lines behind the frosted glass: a brief beside an editor.
const BRIEF = [62, 94, 88, 71, 90, 54, 83];
const CODE = [38, 66, 74, 52, 81, 45, 69, 58, 34, 72, 61];

/**
 * A frosted glimpse of the workspace, with what opens it on top. The blurred part is placeholder
 * shapes, never the problem's content: Premium bodies are only sent to learners who may open them.
 */
export function Glimpse({ children }: { children: ReactNode }) {
  return (
    <div className="am-glimpse">
      <div className="am-glimpse-mock" aria-hidden="true">
        <div className="am-glimpse-pane">
          <b />
          {BRIEF.map((w, i) => (
            <i key={i} style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="am-glimpse-pane is-code">
          {CODE.map((w, i) => (
            <i key={i} style={{ width: `${w}%`, marginLeft: `${[0, 1, 2, 2, 1, 2, 3, 2, 1, 1, 0][i] * 6}%` }} />
          ))}
        </div>
      </div>
      <div className="am-glimpse-card">{children}</div>
    </div>
  );
}

/** The unlock panel: what Premium includes and where to get it. */
export function UnlockPanel({ title }: { title: string }) {
  return (
    <section className="am-unlock" aria-labelledby="unlock-title">
      <h2 id="unlock-title">
        <span aria-hidden="true">🔒 </span>
        {title}
      </h2>
      <ul>
        {PREMIUM_INCLUDES.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <Link to="/premium" className="am-unlock-cta">
        See Premium plans
      </Link>
      <p className="am-unlock-note">One-time passes from {inr(PLANS[0].rupees)}. No auto-renewal. Your free problems and progress stay yours either way.</p>
    </section>
  );
}

export function ContentGate({ entry, label, back, error, retry }: { entry: CatalogEntry; label: string; back: { to: string; text: string }; error: ContentUnavailableError; retry: () => void }) {
  const { openSignIn } = useApp();
  // Open access (migration 0021): a Premium problem only needs an account, like a free one.
  const openAccess = useOpenAccess();
  const paid = entry.premium && !openAccess;
  const glimpse = error.reason === "locked" || error.reason === "signin";
  return (
    <div className={glimpse ? "am-content-state am-gate" : "am-content-state text-sm"}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">
        {label}
        {entry.premium && (
          <Badge tone="accent" className="ml-2 align-middle">
            {paid ? "Premium" : FREE_FOR_NOW}
          </Badge>
        )}
      </p>
      <h1 className="mt-1 text-2xl font-semibold">{entry.title}</h1>
      <p className="mt-3 text-sm">{entry.summary}</p>
      <p className="mt-2 text-xs text-muted">About {entry.minutes} minutes</p>

      {error.reason === "locked" ? (
        <Glimpse>
          <UnlockPanel title="Unlock this problem with Premium" />
        </Glimpse>
      ) : error.reason === "signin" ? (
        <Glimpse>
          <section className="am-unlock" role="status" aria-labelledby="signin-title">
            <h2 id="signin-title">{paid ? "A Premium problem" : entry.premium ? "Free for now with an account" : "Free with an account"}</h2>
            <p className="mt-2 text-sm">
              {paid
                ? "Sign in to open this problem. It is part of Premium."
                : entry.premium
                  ? "Sign in to open this problem. It is part of Premium, and free with an account for a limited time."
                  : "Sign in to open this problem. It is free with an account."}
            </p>
            <Button variant="primary" className="mt-4" onClick={() => openSignIn("open")}>
              Sign in to open it
            </Button>
            {paid && (
              <Link to="/premium" className="am-premium-secondary ml-4">
                See Premium plans →
              </Link>
            )}
            <p className="am-unlock-note">Google or GitHub. No card, no trial.</p>
          </section>
        </Glimpse>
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
