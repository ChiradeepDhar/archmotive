import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/app/supabase";
import { Badge, Button, Panel } from "@/ui/kit";
import { PageHeader } from "@/ui/PageHeader";

/** A row of public.admin_customers (migration 0017). */
interface Customer {
  id: string;
  email: string | null;
  joined: string;
  last_sign_in: string | null;
  last_active: string | null;
  display_name: string | null;
  providers: string[];
  premium: boolean;
  xp: number;
  solved: number;
  storage_bytes: number;
}
type Detail = Customer & { role: string; entitlement: { plan: string; source: string; valid_until: string | null } | null; reveals: number; lab_submissions: number; workspaces: number };

const PAGE = 25;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const kb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/**
 * Owner-only customer list. Every list and detail request is checked on the server
 * (customers.read) and written to the audit log; this page only shows what the server returns.
 */
export function AdminCustomers() {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Customer[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const load = useCallback(async (q: string, after: Customer | null) => {
    const sb = supabase();
    if (!sb) return setError("Accounts are not configured for this deployment.");
    setBusy(true);
    setError(null);
    const { data, error: e } = await sb.rpc("admin_customers", { p_query: q || null, p_after_joined: after?.joined ?? null, p_after_id: after?.id ?? null, p_limit: PAGE });
    setBusy(false);
    if (e) return setError(e.code === "42501" ? "You do not have permission to view customers." : "Customers could not be loaded. Try again.");
    const page = (data ?? []) as Customer[];
    setRows((current) => (after ? [...current, ...page] : page));
    setMore(page.length === PAGE);
  }, []);

  useEffect(() => {
    void load("", null);
  }, [load]);

  const open = async (id: string) => {
    const sb = supabase();
    if (!sb) return;
    const { data, error: e } = await sb.rpc("admin_customer", { p_user: id });
    if (e) return setError("That customer could not be loaded.");
    setDetail(data as Detail);
  };

  return (
    <div className="am-app-page am-customers-page">
      <PageHeader eyebrow="OWNER" title="Customers" description="Accounts, their activity and access. Every lookup is recorded in the audit log." art={false} />
      <Panel className="space-y-3">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query.trim(), null);
          }}
        >
          <label htmlFor="customer-search" className="sr-only">
            Search by email or name
          </label>
          <input id="customer-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by email or name" className="h-9 min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-3 text-sm" />
          <Button type="submit" disabled={busy}>
            Search
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="am-library-scroll">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Customers, newest first</caption>
            <thead>
              <tr className="text-xs text-muted">
                <th scope="col">Account</th>
                <th scope="col">Joined</th>
                <th scope="col">Last active</th>
                <th scope="col">Access</th>
                <th scope="col">XP</th>
                <th scope="col">Solved</th>
                <th scope="col">Storage</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <th scope="row" className="py-2 font-normal">
                    <button type="button" className="text-left text-accent underline-offset-2 hover:underline" onClick={() => void open(c.id)}>
                      {c.display_name ?? c.email ?? c.id.slice(0, 8)}
                    </button>
                    <div className="text-xs text-muted">
                      {c.email} · {c.providers.join(", ") || "no provider"}
                    </div>
                  </th>
                  <td>{when(c.joined)}</td>
                  <td>{when(c.last_active ?? c.last_sign_in)}</td>
                  <td>{c.premium ? <Badge tone="ok">Premium</Badge> : <span className="text-muted">Free</span>}</td>
                  <td>{c.xp.toLocaleString()}</td>
                  <td>{c.solved}</td>
                  <td>{kb(c.storage_bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && !busy && !error && <p className="text-sm text-muted">No customers match.</p>}
        {more && (
          <Button variant="secondary" disabled={busy} onClick={() => void load(query.trim(), rows[rows.length - 1])}>
            {busy ? "Loading…" : "Load more"}
          </Button>
        )}
      </Panel>
      {detail && (
        <Panel className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">{detail.display_name ?? detail.email}</h2>
            <Button variant="ghost" onClick={() => setDetail(null)}>
              Close
            </Button>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
            {(
              [
                ["Email", detail.email ?? "—"],
                ["Account id", detail.id],
                ["Role", detail.role],
                ["Joined", when(detail.joined)],
                ["Last sign-in", when(detail.last_sign_in)],
                ["Last active", when(detail.last_active)],
                ["Sign-in providers", detail.providers.join(", ") || "—"],
                ["Access", detail.entitlement ? `${detail.entitlement.plan} (${detail.entitlement.source}${detail.entitlement.valid_until ? `, until ${when(detail.entitlement.valid_until)}` : ""})` : "Free"],
                ["XP", detail.xp.toLocaleString()],
                ["Exercises solved (practice)", String(detail.solved)],
                ["Solutions viewed", String(detail.reveals)],
                ["Lab submissions", String(detail.lab_submissions)],
                ["Saved workspaces", String(detail.workspaces)],
                ["Cloud storage", kb(detail.storage_bytes)],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="break-all">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
    </div>
  );
}
