import { useEffect, useRef, useState, type ReactNode } from "react";
import { GATE_COPY, PROVIDER_LABEL, type AuthProvider } from "@/app/auth";
import { useApp } from "@/app/AppContext";
import { Button, Logo } from "./kit";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Wraps the app so it is inert (unreachable by keyboard, mouse and screen readers) while the dialog is open. */
export function GateBoundary({ children }: { children: ReactNode }) {
  const { signInPrompt } = useApp();
  return (
    <>
      <div className="contents" {...(signInPrompt ? { inert: "", "aria-hidden": true } : {})}>
        {children}
      </div>
      <SignInDialog />
    </>
  );
}

export function SignInDialog() {
  const { signInPrompt, closeSignIn, signIn, account, providers, lastProvider } = useApp();
  const panel = useRef<HTMLDivElement>(null);
  const restoreTo = useRef<Element | null>(null);
  const [busy, setBusy] = useState<AuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Remember what had focus, move focus into the dialog, and give it back on close.
  useEffect(() => {
    if (!signInPrompt) return;
    restoreTo.current = document.activeElement;
    setError(null);
    setBusy(null);
    const t = window.setTimeout(() => panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(), 0);
    return () => {
      window.clearTimeout(t);
      const el = restoreTo.current as HTMLElement | null;
      if (el && document.contains(el)) el.focus();
    };
  }, [signInPrompt]);

  if (!signInPrompt) return null;
  const copy = GATE_COPY[signInPrompt];
  const expired = signInPrompt === "expired" && account?.expired;
  // The provider used last on this browser comes first, so signing in again is one click.
  const ordered = lastProvider && providers.includes(lastProvider) ? [lastProvider, ...providers.filter((p) => p !== lastProvider)] : providers;
  const names = ordered.map((p) => PROVIDER_LABEL[p]).join(" or ");

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeSignIn();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const start = async (provider: AuthProvider) => {
    if (!navigator.onLine) {
      setOnline(false);
      return;
    }
    setBusy(provider);
    setError(null);
    try {
      await signIn({ moveGuestWork: true, provider });
      // The browser is now leaving for the provider's sign-in page.
    } catch (e) {
      setBusy(null);
      setError(`Sign-in could not start: ${e instanceof Error ? e.message : String(e)}. Your work here is unaffected.`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onMouseDown={(e) => e.target === e.currentTarget && closeSignIn()}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-title"
        aria-describedby="signin-body"
        onKeyDown={onKeyDown}
        className="am-pop w-full max-w-md rounded-xl border border-line bg-panel p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <Logo className="h-8 w-8" />
          <h2 id="signin-title" className="text-lg font-semibold">
            {copy.title}
          </h2>
        </div>
        <p id="signin-body" className="mt-3 text-sm text-muted">
          {expired ? `Your work is still on this device. Sign in again as ${account?.name} to keep running scenarios and syncing.` : copy.body}
        </p>
        {!expired && (
          <ul className="mt-4 space-y-2 text-sm">
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ok">
                ✓
              </span>
              Free. No card, no trial.
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ok">
                ✓
              </span>
              Code you typed on this device is kept and moves into your account.
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="text-ok">
                ✓
              </span>
              {names} shares only your name and email. AfterMerge gets no access to your repositories, mail or files.
            </li>
          </ul>
        )}
        {!online && (
          <p role="alert" className="mt-4 rounded-md bg-warn-soft p-2.5 text-xs text-warn">
            You appear to be offline. Connect to the internet to sign in; your work stays on this device.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 rounded-md bg-bad-soft p-2.5 text-xs text-bad">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={closeSignIn} disabled={!!busy}>
            Not now
          </Button>
          {ordered.map((provider, i) => (
            <Button
              key={provider}
              variant={i === 0 ? "primary" : "secondary"}
              {...(i === 0 ? { "data-autofocus": true } : {})}
              onClick={() => void start(provider)}
              disabled={!!busy || !online}
            >
              {busy === provider
                ? `Opening ${PROVIDER_LABEL[provider]}…`
                : expired && i === 0
                  ? `Sign in again with ${PROVIDER_LABEL[provider]}`
                  : `Continue with ${PROVIDER_LABEL[provider]}`}
            </Button>
          ))}
        </div>
        <p className="mt-4 text-[11px] text-muted">
          Reading missions and editing code never needs an account.{" "}
          <a href="/privacy" className="underline" onClick={closeSignIn}>
            How we handle your data
          </a>
        </p>
      </div>
    </div>
  );
}
