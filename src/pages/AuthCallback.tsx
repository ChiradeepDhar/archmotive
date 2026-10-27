import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { MIGRATE_KEY, RETURN_KEY, safeReturnPath, session } from "@/app/auth";
import { Logo } from "@/ui/kit";

/** The sign-in provider (Google or GitHub) sends the browser back here; the Supabase client exchanges the one-time code for a session. */
export function AuthCallback() {
  const { account, cloud } = useApp();
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const providerError = params.get("error_description") ?? params.get("error");
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    // An expired account is still "known" before the new session arrives; wait for a live one.
    if (account && !account.expired) navigate(safeReturnPath(session.take(RETURN_KEY)), { replace: true });
  }, [account, navigate]);

  useEffect(() => {
    const t = window.setTimeout(() => setTimedOut(true), 12_000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    // A declined or failed sign-in must not leave consent to move guest work behind for a later, different sign-in.
    if (providerError || timedOut) session.take(MIGRATE_KEY);
  }, [providerError, timedOut]);

  const failed = !cloud || providerError || timedOut;
  return (
    <div className="am-content-state">
      <Logo className="h-8 w-8" />
      {!failed ? (
        <>
          <h1 className="mt-4 text-xl font-semibold">Signing you in…</h1>
          <p className="mt-2 text-sm text-muted" role="status">
            Finishing sign-in. This takes a moment.
          </p>
        </>
      ) : (
        <div role="alert">
          <h1 className="mt-4 text-xl font-semibold">Sign-in did not complete</h1>
          <p className="mt-2 text-sm text-muted">
            {!cloud
              ? "Accounts are not switched on for this deployment."
              : providerError
                ? `The sign-in provider reported: ${providerError}`
                : "The sign-in took too long or the link expired."}{" "}
            Your work in this browser is unaffected.
          </p>
          <Link to={safeReturnPath(session.get(RETURN_KEY))} className="mt-4 inline-block text-sm text-accent underline">
            Back to where you were
          </Link>
        </div>
      )}
    </div>
  );
}
