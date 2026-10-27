import type { ReactNode } from "react";

export function PageHeader({ eyebrow, title, description, aside, art = true }: {
  eyebrow: string; title: ReactNode; description: string; aside?: ReactNode; art?: boolean;
}) {
  return <div className="am-page-heading">
    <div className="am-page-heading-copy"><span className="am-page-eyebrow"><i />{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
    {aside && <div className="am-page-heading-aside">{aside}</div>}
    {art && !aside && <div className="am-page-art" aria-hidden="true"><i /><i /><span /><b /></div>}
  </div>;
}

export function StatCard({ label, value, detail, tone = "violet" }: {
  label: string; value: ReactNode; detail: string; tone?: "violet" | "apricot" | "ice";
}) {
  return <div className={`am-stat am-stat-${tone}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small><i aria-hidden="true" /></div>;
}
