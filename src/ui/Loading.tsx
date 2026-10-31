/** The one loading state, used by routes and workspaces alike: a spinner and what is opening. */
export function Loading({ label = "Opening your practice ground…" }: { label?: string }) {
  return (
    <div className="am-content-loading am-page-loading" role="status">
      <span />
      <p>{label}</p>
    </div>
  );
}
