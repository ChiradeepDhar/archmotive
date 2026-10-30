import { useEffect, useState } from "react";
import { useApp } from "@/app/AppContext";
import { providerNames } from "@/app/auth";
import { db, emptyProgress } from "@/app/store";
import { supabase } from "@/app/supabase";
import { AccountButton, SyncBadge } from "@/ui/Account";
import { Button, Panel } from "@/ui/kit";
import { PageHeader } from "@/ui/PageHeader";
import { AnalyticsPreference } from "@/analytics/AnalyticsPreference";
import { Can } from "@/authz/guards";
import { Link, useLocation } from "react-router-dom";

const ZONES = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

function AccountPanel() {
  const { cloud, account, sync, syncNow, signOut, deleteAccount, announce, providers } = useApp();
  const [removeLocal, setRemoveLocal] = useState(false);
  const [unsynced, setUnsynced] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!cloud) {
    return (
      <p className="text-sm text-muted">
        Accounts are not switched on for this deployment, so everything stays in this browser. Use Export below to keep a copy.
      </p>
    );
  }
  if (!account) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Sign in with {providerNames(providers)} to keep your code, checkpoints and progress in sync across devices. Work you have done here can move into
          your account when you sign in.
        </p>
        <AccountButton />
        <p className="text-xs text-muted">
          Stored in your account: your sign-in provider's user id, your name and email (from Google or GitHub), your code, notes, checkpoints, run summaries and
          progress. Full run details stay on the device that ran them. Archmotive requests no access to your repositories.
        </p>
      </div>
    );
  }

  const doSignOut = async (force: boolean) => {
    setBusy(true);
    const r = await signOut({ removeLocal, force });
    setBusy(false);
    if (!r.ok) setUnsynced(r.pending);
    else announce(removeLocal ? "Signed out and removed this account's data from this device." : "Signed out.");
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <div className="font-medium">{account.name}</div>
          {account.email && <div className="text-xs text-muted">{account.email}</div>}
        </div>
        <SyncBadge className="ml-auto" />
        <Button size="sm" variant="ghost" onClick={() => void syncNow()} disabled={sync?.state === "syncing"}>
          Sync now
        </Button>
      </div>
      {sync?.message && <p className="text-xs text-warn">{sync.message}</p>}

      <div className="rounded-md border border-line p-3">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--am-accent)]" checked={removeLocal} onChange={(e) => setRemoveLocal(e.target.checked)} />
          <span>
            Also remove this account's data from this device
            <span className="block text-xs text-muted">Recommended on shared computers. Your work stays in your account; full run details from this device are lost.</span>
          </span>
        </label>
        {unsynced !== null ? (
          <div role="alert" className="mt-3 rounded-md bg-warn-soft p-2.5 text-xs text-warn">
            {unsynced} change{unsynced > 1 ? "s have" : " has"} not reached your account yet (you may be offline).
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => (setUnsynced(null), void syncNow())}>
                Try syncing again
              </Button>
              <Button size="sm" variant="danger" onClick={() => void doSignOut(true)} disabled={busy}>
                Sign out anyway{removeLocal ? " and lose them" : ""}
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" className="mt-3" onClick={() => void doSignOut(false)} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </Button>
        )}
      </div>

      <div className="rounded-md border border-bad/40 p-3">
        <div className="font-medium text-bad">Delete account</div>
        <p className="mt-1 text-xs text-muted">
          Permanently deletes your account and everything stored in it: code, checkpoints, run summaries and progress. This cannot be undone.
          Export first if you want a copy.
        </p>
        <label className="mt-2 block text-xs" htmlFor="confirm-delete">
          Type <span className="font-mono font-semibold">delete my account</span> to confirm
        </label>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            id="confirm-delete"
            value={confirmDelete}
            onChange={(e) => (setConfirmDelete(e.target.value), setError(null))}
            className="h-8 w-56 rounded-md border border-line bg-panel-2 px-2 text-sm"
            autoComplete="off"
          />
          <Button
            size="sm"
            variant="danger"
            disabled={confirmDelete !== "delete my account" || deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await deleteAccount();
                announce("Your account and its data were deleted.");
              } catch (e) {
                setError(`Deletion failed; nothing was removed. ${e instanceof Error ? e.message : ""}`);
              } finally {
                setDeleting(false);
              }
            }}
          >
            {deleting ? "Deleting…" : "Delete account"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-bad">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(bytes < 1048576 ? 2 : 1)} MB`;

/** Cloud storage used by this account against its allowance (migration 0015). */
function CloudStorage() {
  const { account } = useApp();
  const [usage, setUsage] = useState<{ bytes: number; budget: number } | null>(null);
  useEffect(() => {
    const sb = supabase();
    if (!sb || !account || account.expired) return;
    let live = true;
    void sb.rpc("my_storage").then(({ data }) => {
      const d = data as { bytes?: number; budget?: number } | null;
      if (live && d && typeof d.bytes === "number" && typeof d.budget === "number") setUsage({ bytes: d.bytes, budget: d.budget });
    });
    return () => {
      live = false;
    };
  }, [account]);
  if (!usage) return null;
  const share = Math.min(100, Math.round((usage.bytes / usage.budget) * 100));
  return (
    <div className="text-sm">
      <div className="flex justify-between">
        <span>Cloud storage</span>
        <span className="text-muted">
          {mb(usage.bytes)} of {mb(usage.budget)}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded bg-panel-2" role="progressbar" aria-label="Cloud storage used" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}>
        <div className={share >= 90 ? "h-full bg-bad" : "h-full bg-accent"} style={{ width: `${share}%` }} />
      </div>
      {share >= 90 && <p className="mt-1 text-xs text-muted">Nearly full. Delete checkpoints you no longer need; work that cannot sync stays on this device.</p>}
    </div>
  );
}

export function Settings() {
  const { prefs, setPrefs, owner, account, setProgress, announce } = useApp();
  const { hash } = useLocation();
  useEffect(() => {
    const id = hash.slice(1);
    if (['settings-account', 'settings-preferences', 'settings-data', 'visitor-privacy'].includes(id)) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [hash]);
  const [confirming, setConfirming] = useState(false);

  const exportData = async () => {
    const data = await db.exportAll(owner);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `archmotive-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    announce("Export downloaded.");
  };

  const field = "am-field";
  return (
    <div className="am-app-page am-settings-page">
      <PageHeader eyebrow="YOUR ACCOUNT & PREFERENCES" title={<>Your practice, <em>your way.</em></>} description="Set your rhythm, keep your work in sync, and stay in control of your data." />
      <div className="am-settings-layout">
        <aside className="am-settings-sidebar"><span className="am-section-kicker">SETTINGS</span><nav aria-label="Settings sections"><a href="#settings-account"><span>01</span>Account & sync ↗</a><a href="#settings-preferences"><span>02</span>Your preferences ↗</a><a href="#settings-data"><span>03</span>Your data ↗</a></nav><div className="am-settings-note"><i aria-hidden="true" /><strong>A space that stays yours.</strong><p>Your preferences are saved on this device. Account sync keeps your code and progress with you.</p></div></aside>
        <div className="am-settings-panels">

      <div id="settings-account"><Panel className="am-settings-panel space-y-3">
        <div className="am-settings-section-heading"><span>01 / IDENTITY & SYNC</span><h2>Your account</h2></div>
        <AccountPanel />
        <Can permission="analytics.read"><div className="am-analytics-owner-link"><div><strong>Your site’s audience</strong><p>Private visitor counts, page views and live activity.</p></div><Link to="/analytics" className="am-action-link am-action-secondary">Open analytics <span aria-hidden="true">↗</span></Link></div></Can>
      </Panel></div>

      <div id="settings-preferences"><Panel className="am-settings-panel am-settings-preferences space-y-4">
        <div className="am-settings-section-heading"><span>02 / MAKE IT FEEL LIKE YOU</span><h2>Your preferences</h2></div>
        <p className="text-xs text-muted">Preferences are kept per device.</p>
        <label className="flex items-center justify-between gap-4 text-sm">
          Theme
          <select className={field} value={prefs.theme} onChange={(e) => setPrefs({ theme: e.target.value as typeof prefs.theme })}>
            <option value="system">Follow system</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-4 text-sm">
          Time zone for practice days
          {ZONES.length ? (
            <select className={`${field} max-w-64`} value={prefs.timeZone} onChange={(e) => setPrefs({ timeZone: e.target.value })}>
              {ZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          ) : (
            <input className={field} value={prefs.timeZone} onChange={(e) => setPrefs({ timeZone: e.target.value })} />
          )}
        </label>
        <label className="flex items-center justify-between gap-4 text-sm">
          Weekly practice goal
          <select className={field} value={prefs.weeklyGoal} onChange={(e) => setPrefs({ weeklyGoal: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 7].map((n) => (
              <option key={n} value={n}>
                {n} day{n > 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-4 text-sm">
          Show XP
          <input type="checkbox" checked={prefs.showXp} onChange={(e) => setPrefs({ showXp: e.target.checked })} className="h-4 w-4 accent-[var(--am-accent)]" />
        </label>
      </Panel></div>

      <div id="settings-data"><Panel className="am-settings-panel space-y-3">
        <div className="am-settings-section-heading"><span>03 / KEEP WHAT YOU HAVE BUILT</span><h2>Your data</h2></div>
        <AnalyticsPreference />
        <CloudStorage />
        <p className="text-sm text-muted">Export includes your code, checkpoints, notes, run summaries and progress.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportData}>Export as JSON</Button>
          {!account &&
            (!confirming ? (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                Delete all local data
              </Button>
            ) : (
              <span className="flex items-center gap-2 text-sm">
                Delete code, checkpoints, notes and progress from this browser?
                <Button
                  variant="danger"
                  onClick={async () => {
                    await db.deleteOwner(owner);
                    await setProgress(emptyProgress(owner));
                    setConfirming(false);
                    announce("All local data deleted.");
                  }}
                >
                  Yes, delete
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </span>
            ))}
        </div>
      </Panel></div>
        </div>
      </div>
    </div>
  );
}
