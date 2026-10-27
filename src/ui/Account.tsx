import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { Button, cx } from "./kit";

const initials = (name: string) =>
  name
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

export function SyncBadge({ className }: { className?: string }) {
  const { sync, account } = useApp();
  if (!account || !sync) return null;
  const view = {
    idle: { dot: "bg-muted", text: "Connecting…" },
    syncing: { dot: "bg-accent animate-pulse", text: "Syncing…" },
    synced: { dot: "bg-ok", text: "Synced" },
    offline: { dot: "bg-warn", text: "Offline, saved here" },
    error: { dot: "bg-bad", text: "Sync problem" },
  }[sync.state];
  const detail =
    sync.message ??
    (sync.lastSyncedAt ? `Last synced ${new Date(sync.lastSyncedAt).toLocaleTimeString()}` : undefined) ??
    (sync.pending ? `${sync.pending} change(s) waiting` : undefined);
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[11px] text-muted", className)} title={detail} aria-live="polite">
      <span className={cx("h-2 w-2 rounded-full", view.dot)} aria-hidden="true" />
      {view.text}
      {sync.pending > 0 && sync.state !== "syncing" ? ` (${sync.pending})` : ""}
    </span>
  );
}

export function AccountButton() {
  const { cloud, account, signIn, announce, openSignIn } = useApp();
  const [busy, setBusy] = useState(false);
  if (!cloud) return null;
  if (account?.expired) {
    return (
      <Button size="sm" variant="secondary" onClick={() => openSignIn("expired")} title={`Session ended for ${account.name}`}>
        <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
        Sign in again
      </Button>
    );
  }
  if (!account) {
    return (
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await signIn();
          } catch (e) {
            announce(`Sign-in could not start: ${e instanceof Error ? e.message : String(e)}`);
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening GitHub…" : "Sign in with GitHub"}
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <SyncBadge className="hidden md:inline-flex" />
      <Link
        to="/settings"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent"
        aria-label={`Account settings for ${account.name}`}
        title={account.name}
      >
        {initials(account.name)}
      </Link>
    </span>
  );
}

/** Offered once after sign-in when this browser holds work from before signing in. */
export function MigrationBanner() {
  const { migration, migrateGuest, keepGuestSeparate, announce, migrationNotice, dismissMigrationNotice } = useApp();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[] | null>(null);
  if (migrationNotice) {
    return (
      <div role="status" className="border-b border-ok/40 bg-ok-soft px-4 py-2.5 text-sm text-ok">
        <span className="font-medium">Signed in. Your work from this device is now in your account.</span> {migrationNotice.join(" ")}
        <button className="ml-3 text-xs underline" onClick={dismissMigrationNotice}>
          Dismiss
        </button>
      </div>
    );
  }
  if (done) {
    return (
      <div role="status" className="border-b border-ok/40 bg-ok-soft px-4 py-2.5 text-sm text-ok">
        <span className="font-medium">Your earlier work is now in your account.</span> {done.join(" ")}
        <button className="ml-3 text-xs underline" onClick={() => setDone(null)}>
          Dismiss
        </button>
      </div>
    );
  }
  if (!migration) return null;
  return (
    <div role="region" aria-label="Work from before you signed in" className="border-b border-info/40 bg-info-soft px-4 py-3 text-sm text-ink">
      <p>
        <span className="font-medium">This browser has work from before you signed in.</span>{" "}
        {migration.accountHasProject
          ? "Your account already has a project, so it stays as it is; the earlier code will be added as a checkpoint you can restore. Progress and history are combined."
          : "Move it into your account to keep it in sync across devices. Progress and history are combined."}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const summary = await migrateGuest();
              setDone(summary);
              announce("Your earlier work was moved into your account.");
            } catch (e) {
              announce(`Moving your work failed; nothing was deleted. ${e instanceof Error ? e.message : ""}`);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Moving…" : "Move it into my account"}
        </Button>
        <Button size="sm" variant="ghost" onClick={keepGuestSeparate} disabled={busy}>
          Keep it separate on this device
        </Button>
      </div>
    </div>
  );
}
