import { useState } from "react";
import { useApp } from "@/app/AppContext";
import { db, emptyProgress } from "@/app/store";
import { Button, Panel } from "@/ui/kit";

const ZONES = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

export function Settings() {
  const { prefs, setPrefs, owner, setProgress, announce } = useApp();
  const [confirming, setConfirming] = useState(false);

  const exportData = async () => {
    const data = await db.exportAll(owner);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aftermerge-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    announce("Export downloaded.");
  };

  const field = "h-9 rounded-md border border-line bg-panel px-2 text-sm";
  return (
    <div className="mx-auto max-w-2xl space-y-5 px-5 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <Panel className="space-y-4 p-5">
        <h2 className="text-sm font-semibold">Preferences</h2>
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
      </Panel>

      <Panel className="space-y-3 p-5">
        <h2 className="text-sm font-semibold">Account</h2>
        <p className="text-sm text-muted">
          This pilot keeps everything in this browser. GitHub sign-in and cloud sync are not switched on for this deployment yet, so nothing leaves your device.
        </p>
      </Panel>

      <Panel className="space-y-3 p-5">
        <h2 className="text-sm font-semibold">Your data</h2>
        <p className="text-sm text-muted">Export includes your code, checkpoints, notes, run summaries and progress.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportData}>Export as JSON</Button>
          {!confirming ? (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Delete all local data
            </Button>
          ) : (
            <span className="flex items-center gap-2 text-sm">
              Delete code, checkpoints, notes and progress from this browser?
              <Button
                variant="danger"
                onClick={async () => {
                  await db.clearAll();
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
          )}
        </div>
      </Panel>
    </div>
  );
}
