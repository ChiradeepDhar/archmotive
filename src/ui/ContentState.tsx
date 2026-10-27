import type { ReactNode } from "react";
import { useContent } from "@/app/ContentContext";
import { Button } from "./kit";

/** Renders children once the catalog is available; otherwise explains why it is not. */
export function CatalogGate({ children }: { children: ReactNode }) {
  const { catalog, status, error, retry } = useContent();
  if (catalog) return <>{children}</>;
  if (status === "loading") return <div role="status" className="am-content-loading"><span /><p>Preparing your practice ground…</p></div>;
  return (
    <div className="am-content-state text-sm">
      <span className="am-section-kicker">YOUR PRACTICE GROUND</span>
      <h1 className="text-lg font-semibold">{status === "unconfigured" ? "No exercises in this build" : "Exercises could not be loaded"}</h1>
      <p className="mt-2 text-muted">
        {status === "unconfigured"
          ? "The practice library has not been connected to this deployment yet. Your saved work remains on this device."
          : navigator.onLine
            ? `The exercise registry did not respond (${error ?? "unknown error"}). Your code and progress on this device are safe.`
            : "You are offline, and exercises have not been loaded on this device before. Connect once and they stay available offline."}
      </p>
      {status !== "unconfigured" && (
        <Button className="mt-4" size="sm" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** A quiet note while the catalog shown is this device's cached copy. */
export function OfflineCatalogNote() {
  const { status } = useContent();
  if (status !== "offline") return null;
  return (
    <div role="status" className="border-b border-line bg-warn-soft px-4 py-1.5 text-xs text-warn">
      Offline: showing exercises saved on this device. New ones appear when you reconnect.
    </div>
  );
}
