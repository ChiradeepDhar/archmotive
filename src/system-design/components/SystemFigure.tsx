// A designed architecture figure, drawn from data: each component has an icon for its kind, paths are
// coloured by what they carry (write, read, background, failure), and numbered steps tell the story.
// Colours come from the site's tokens, so the figure follows the light and dark themes.
import { useId, type ReactNode } from "react";
import type { Diagram, FigureNodeKind, FigurePathStyle, SystemFigureSpec } from "../types";

const NODE_W = 156;
const NODE_H = 60;
const LEGEND: Record<FigurePathStyle, string> = {
  write: "Write path",
  read: "Read path",
  async: "Background",
  fail: "Failure",
  plain: "Connection",
};

const ICONS: Record<FigureNodeKind, ReactNode> = {
  user: (
    <>
      <circle cx="8" cy="5" r="3" />
      <path d="M2 15c0-3.3 2.7-5.2 6-5.2s6 1.9 6 5.2" />
    </>
  ),
  client: (
    <>
      <rect x="2" y="2.5" width="12" height="8.5" rx="1.2" />
      <path d="M0.5 13.5h15" />
    </>
  ),
  edge: (
    <>
      <circle cx="8" cy="8" r="6.5" />
      <ellipse cx="8" cy="8" rx="2.8" ry="6.5" />
      <path d="M1.5 8h13" />
    </>
  ),
  service: (
    <>
      <rect x="2" y="1.5" width="12" height="5.5" rx="1" />
      <rect x="2" y="9" width="12" height="5.5" rx="1" />
      <path d="M4.5 4.2h.01M4.5 11.7h.01" />
    </>
  ),
  worker: (
    <>
      <circle cx="8" cy="8" r="2.4" />
      <path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4l1.6 1.6M11 11l1.6 1.6M3.4 12.6L5 11M11 5l1.6-1.6" />
    </>
  ),
  database: (
    <>
      <ellipse cx="8" cy="3.5" rx="6" ry="2.2" />
      <path d="M2 3.5v9c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2v-9M2 8c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2" />
    </>
  ),
  cache: <path d="M9.2 1L3 9.2h4.3L6.6 15 13 6.6H8.6z" />,
  queue: (
    <>
      <rect x="1.5" y="3" width="13" height="10" rx="1.2" />
      <path d="M5.5 3v10M9.5 3v10" />
    </>
  ),
  store: (
    <>
      <ellipse cx="8" cy="4" rx="6" ry="2" />
      <path d="M2 4l1.4 9.2C3.6 14.3 5.6 15 8 15s4.4-.7 4.6-1.8L14 4" />
    </>
  ),
  external: <path d="M4.5 13h7.8a3.2 3.2 0 0 0 .3-6.4A4.6 4.6 0 0 0 3.8 7.2 2.9 2.9 0 0 0 4.5 13z" />,
  observer: <path d="M2 14V9M6 14V4M10 14V7M14 14V2" />,
};

function wrap(label: string, max = 16): string[] {
  const words = label.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > max) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

/** Where the line from a box's centre towards (tx, ty) leaves the box. */
function exit(cx: number, cy: number, tx: number, ty: number, w = NODE_W / 2 + 4, h = NODE_H / 2 + 4) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const scale = 1 / Math.max(Math.abs(dx) / w, Math.abs(dy) / h);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

export default function SystemFigure({ diagram }: { diagram: Diagram & { system: SystemFigureSpec } }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const spec = diagram.system;
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const styles = [...new Set(spec.edges.map((e) => e.style ?? "plain"))];
  const steps = spec.edges
    .filter((e) => e.step)
    .sort((a, b) => a.step! - b.step!)
    .map((e) => `${e.step}. ${byId.get(e.from)?.label} → ${byId.get(e.to)?.label}${e.label ? `: ${e.label}` : ""}`);
  return (
    <figure className="sd-sysfig">
      <div className="sd-diagram-toolbar">
        <strong>{diagram.title}</strong>
      </div>
      <div className="sd-sysfig-scroll">
        <svg
          viewBox={`0 0 ${spec.width} ${spec.height}`}
          role="img"
          aria-label={`${diagram.title}. ${diagram.caption}`}
          style={{ minWidth: Math.min(spec.width, 640) }}
        >
          <defs>
            {(["write", "read", "async", "fail", "plain"] as const).map((s) => (
              <marker key={s} id={`${uid}-${s}`} className={`sf-arrow is-${s}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0L10 5L0 10z" />
              </marker>
            ))}
          </defs>
          {spec.groups?.map((g) => (
            <g key={g.label} className={`sf-group is-${g.tone ?? "plain"}`}>
              <rect x={g.x} y={g.y} width={g.w} height={g.h} rx="16" />
              <text x={g.x + 14} y={g.y + 20}>
                {g.label.toUpperCase()}
              </text>
            </g>
          ))}
          {spec.edges.map((e, i) => {
            const a = byId.get(e.from)!;
            const b = byId.get(e.to)!;
            const style = e.style ?? "plain";
            const bend = e.bend ?? 0;
            // A bend moves the curve's control point sideways from the straight line.
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const cx = mx + (-(b.y - a.y) / len) * bend;
            const cy = my + ((b.x - a.x) / len) * bend;
            const start = exit(a.x, a.y, bend ? cx : b.x, bend ? cy : b.y);
            const end = exit(b.x, b.y, bend ? cx : a.x, bend ? cy : a.y);
            const d = bend ? `M${start.x},${start.y} Q${cx},${cy} ${end.x},${end.y}` : `M${start.x},${start.y} L${end.x},${end.y}`;
            const lx = bend ? (start.x + 2 * cx + end.x) / 4 : (start.x + end.x) / 2;
            const ly = bend ? (start.y + 2 * cy + end.y) / 4 : (start.y + end.y) / 2;
            // A step number sits inside the label's pill, at its left end, so the two never overlap;
            // an edge with a step but no label shows the number alone at its midpoint.
            const textW = e.label ? e.label.length * 6.9 : 0;
            const pad = e.step ? 30 : 10;
            const pillW = e.label ? textW + pad + 10 : 0;
            const pillX = lx - pillW / 2;
            return (
              <g key={i} className={`sf-edge is-${style}`}>
                <path d={d} markerEnd={`url(#${uid}-${style})`} />
                {e.label && (
                  <g className="sf-edge-label">
                    <rect x={pillX} y={ly - 12} width={pillW} height="24" rx="12" />
                    <text x={pillX + pad} y={ly + 4}>
                      {e.label}
                    </text>
                  </g>
                )}
                {e.step && (
                  <g className="sf-step">
                    <circle cx={e.label ? pillX + 13 : lx} cy={ly} r="10" />
                    <text x={e.label ? pillX + 13 : lx} y={ly + 4} textAnchor="middle">
                      {e.step}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {spec.nodes.map((n) => {
            const lines = wrap(n.label);
            const cylinder = n.kind === "database" || n.kind === "store";
            const x = n.x - NODE_W / 2;
            const y = n.y - NODE_H / 2;
            return (
              <g key={n.id} className={`sf-node is-${n.kind}`}>
                {cylinder ? (
                  <>
                    <path d={`M${x},${y + 9} v${NODE_H - 18} a${NODE_W / 2},9 0 0 0 ${NODE_W},0 v-${NODE_H - 18}`} className="sf-body" />
                    <ellipse cx={n.x} cy={y + 9} rx={NODE_W / 2} ry="9" className="sf-body" />
                  </>
                ) : (
                  <rect x={x} y={y} width={NODE_W} height={NODE_H} rx="12" className="sf-body" />
                )}
                <g className="sf-icon" transform={`translate(${x + 12},${n.y - 8})`}>
                  {ICONS[n.kind]}
                </g>
                {lines.map((line, i) => (
                  <text key={line} x={x + 36} y={n.y + (i - (lines.length - 1) / 2) * 15 + (n.sub ? -4 : 4)} className="sf-label">
                    {line}
                  </text>
                ))}
                {n.sub && (
                  <text x={x + 36} y={n.y + (lines.length - 1) * 7.5 + 13} className="sf-sub">
                    {n.sub}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="sd-sysfig-legend" aria-hidden="true">
        {styles.map((s) => (
          <span key={s} className={`is-${s}`}>
            <i />
            {LEGEND[s]}
          </span>
        ))}
      </div>
      <figcaption>{diagram.caption}</figcaption>
      {steps.length > 0 && (
        <details>
          <summary>Steps as text</summary>
          <ol className="sd-sysfig-steps">
            {steps.map((s) => (
              <li key={s}>{s.replace(/^\d+\. /, "")}</li>
            ))}
          </ol>
        </details>
      )}
    </figure>
  );
}
