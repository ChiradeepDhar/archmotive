import { FREE_FOR_NOW, useOpenAccess } from "@/app/openAccess";

/** The Premium mark on a lesson: a lock, or "free for now" while open access is on (migration 0021). */
export function PremiumBadge() {
  const openAccess = useOpenAccess();
  return <span className="sd-premium-badge">{openAccess ? FREE_FOR_NOW : "🔒 Premium"}</span>;
}
