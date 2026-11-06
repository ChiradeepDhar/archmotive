// Open access (migration 0021): a temporary switch, owned by the site owner, that opens every Premium
// lesson and practice item to every signed-in learner. The database decides what opens; the site reads
// the same switch only so it stops drawing locks on what the database will serve anyway. Turning the
// switch off brings every lock back on the next page load, with no deploy.
import { useEffect, useState } from "react";
import { PREVIEW_OPEN_ACCESS } from "./preview";
import { supabase } from "./supabase";

/** How Premium content is labelled while the switch is on. */
export const FREE_FOR_NOW = "Premium · free for now";

let known: boolean | undefined = PREVIEW_OPEN_ACCESS ? true : undefined;
let pending: Promise<boolean> | undefined;

/**
 * Whether open access is on. Read once per page load. When it cannot be read (no cloud, the
 * migration not applied yet, offline) the answer is off: locks are the safe default, and the
 * database refuses Premium bodies to learners without an entitlement either way.
 */
export function loadOpenAccess(): Promise<boolean> {
  if (known !== undefined) return Promise.resolve(known);
  const sb = supabase();
  if (!sb) return Promise.resolve((known = false));
  pending ??= Promise.resolve(sb.from("site_flags").select("enabled").eq("name", "open_access").maybeSingle()).then(
    ({ data, error }) => {
      if (error) throw error;
      return (known = data?.enabled === true);
    },
  ).catch(() => {
    pending = undefined; // try again on the next page that asks
    return false;
  });
  return pending;
}

/** Open access for rendering: false until the switch has been read. */
export function useOpenAccess(): boolean {
  const [open, setOpen] = useState(known ?? false);
  useEffect(() => {
    let live = true;
    void loadOpenAccess().then((value) => {
      if (live) setOpen(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return open;
}
