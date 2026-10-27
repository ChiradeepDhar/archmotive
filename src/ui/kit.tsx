import type { ButtonHTMLAttributes, ReactNode } from "react";

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      {...rest}
      className={cx(
        "am-ui-button inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-sm",
        variant === "primary" && "bg-accent text-accent-ink hover:brightness-110",
        variant === "secondary" && "border border-line bg-panel text-ink hover:bg-panel-2",
        variant === "ghost" && "text-muted hover:bg-panel-2 hover:text-ink",
        variant === "danger" && "border border-bad/40 text-bad hover:bg-bad-soft",
        className,
      )}
    />
  );
}

export type Tone = "ok" | "bad" | "warn" | "info" | "neutral" | "accent";

const toneClass: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok",
  bad: "bg-bad-soft text-bad",
  warn: "bg-warn-soft text-warn",
  info: "bg-info-soft text-info",
  neutral: "bg-panel-2 text-muted",
  accent: "bg-accent-soft text-accent",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("am-ui-badge inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-4", toneClass[tone], className)}>{children}</span>;
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("am-ui-panel rounded-lg border border-line bg-panel", className)}>{children}</section>;
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx("am-ui-tabs flex items-center gap-1", className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            const i = tabs.findIndex((x) => x.id === value);
            const next = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
            if (next < 0) return;
            e.preventDefault();
            onChange(tabs[next].id);
            e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}
          tabIndex={value === t.id ? 0 : -1}
          className={cx(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            value === t.id ? "bg-panel-2 text-ink" : "text-muted hover:text-ink",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-panel-2 px-1 font-mono text-[10px] text-muted">{children}</kbd>;
}

export function StatusIcon({ status }: { status: "passed" | "failed" | "not_evaluated" | "running" | "idle" }) {
  const label = { passed: "Passed", failed: "Failed", not_evaluated: "Not evaluated", running: "Running", idle: "Not run" }[status];
  return (
    <span
      role="img"
      aria-label={label}
      className={cx(
        "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
        status === "passed" && "bg-ok text-panel",
        status === "failed" && "bg-bad text-panel",
        status === "not_evaluated" && "border border-line text-muted",
        status === "running" && "animate-pulse bg-accent",
        status === "idle" && "border border-line",
      )}
    >
      {status === "passed" ? "✓" : status === "failed" ? "×" : status === "not_evaluated" ? "–" : ""}
    </span>
  );
}

export function Json({ value, className }: { value: unknown; className?: string }) {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? "undefined";
  } catch {
    text = String(value);
  }
  return <pre className={cx("overflow-auto whitespace-pre-wrap break-words rounded bg-panel-2 p-2 font-mono text-[11px] leading-relaxed text-ink", className)}>{text}</pre>;
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cx("h-6 w-6", className)}>
      <rect width="32" height="32" rx="7" className="fill-ink" />
      <path d="M9.5 23.5v-7.5a6.5 6.5 0 0 1 13 0v7.5M9.5 18.5h13" fill="none" stroke="var(--am-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
