import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { Logo } from "@/ui/kit";

/** GitHub sends the browser back here; the Supabase client exchanges the one-time code for a session. */
export function AuthCallback() {
  const { account, cloud } = useApp();
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const providerError = params.get("error_description") ?? params.get("error");
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (account) navigate("/app", { replace: true });
  }, [account, navigate]);

  useEffect(() => {
    const t = window.setTimeout(() => setTimedOut(true), 12_000);
    return () => window.clearTimeout(t);
  }, []);

  const failed = !cloud || providerError || timedOut;
  return (
    <div className="mx-auto max-w-md p-10">
      <Logo className="h-8 w-8" />
      {!failed ? (
        <>
          <h1 className="mt-4 text-xl font-semibold">Signing you in…</h1>
          <p className="mt-2 text-sm text-muted" role="status">
            Finishing sign-in with GitHub. This takes a moment.
          </p>
        </>
      ) : (
        <div role="alert">
          <h1 className="mt-4 text-xl font-semibold">Sign-in did not complete</h1>
          <p className="mt-2 text-sm text-muted">
            {!cloud
              ? "Accounts are not switched on for this deployment."
              : providerError
                ? `GitHub or the sign-in service reported: ${providerError}`
                : "The sign-in took too long or the link expired."}{" "}
            Your work in this browser is unaffected.
          </p>
          <Link to="/app" className="mt-4 inline-block text-sm text-accent underline">
            Back to the dashboard
          </Link>
        </div>
      )}
    </div>
  );
}
