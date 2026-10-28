import type { ReactNode } from "react";

// A deliberately small Markdown renderer for editorials written in the content repo: ## and ###
// headings, paragraphs, "-" and "1." lists, fenced code (also indented under a list item),
// `inline code` and **bold**. It builds React elements, never HTML strings, so nothing in the
// text can become markup.

export type Block =
  | { kind: "heading"; level: 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "steps"; start: number; items: string[] }
  | { kind: "code"; lang: string; text: string };

const FENCE = /^(\s*)```(\w*)\s*$/;
const FENCE_END = /^\s*```\s*$/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  let steps: { start: number; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "paragraph", text: para.join(" ") });
    if (list) blocks.push({ kind: "list", items: list });
    if (steps) blocks.push({ kind: "steps", ...steps });
    para = [];
    list = null;
    steps = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const indent = fence[1].length;
      const body: string[] = [];
      for (i++; i < lines.length && !FENCE_END.test(lines[i]); i++) {
        const lead = lines[i].length - lines[i].trimStart().length;
        body.push(lines[i].slice(Math.min(indent, lead)));
      }
      blocks.push({ kind: "code", lang: fence[2], text: body.join("\n") });
      continue;
    }
    const heading = /^(#{2,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length as 2 | 3, text: heading[2].trim() });
      continue;
    }
    const step = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (step) {
      if (para.length || list) flush();
      (steps ??= { start: Number(step[1]), items: [] }).items.push(step[2]);
      continue;
    }
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (para.length || steps) flush();
      (list ??= []).push(item[1]);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const open = list ?? steps?.items;
    if (open && /^\s{2,}\S/.test(line)) {
      open[open.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (list || steps) flush();
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** `code` and **bold** inside a line of text. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined ? <code key={m.index} className="rounded bg-panel-2 px-1 font-mono text-[0.92em]">{m[1]}</code> : <strong key={m.index}>{m[2]}</strong>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={className}>
      {parseMarkdown(source).map((b, i) => {
        switch (b.kind) {
          case "heading":
            return b.level === 2 ? (
              <h3 key={i} className="mt-5 text-sm font-semibold first:mt-0">
                {inline(b.text)}
              </h3>
            ) : (
              <h4 key={i} className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">
                {inline(b.text)}
              </h4>
            );
          case "paragraph":
            return (
              <p key={i} className="mt-2 text-sm leading-relaxed">
                {inline(b.text)}
              </p>
            );
          case "list":
            return (
              <ul key={i} className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                {b.items.map((t, j) => (
                  <li key={j}>{inline(t)}</li>
                ))}
              </ul>
            );
          case "steps":
            return (
              <ol key={i} start={b.start} className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-accent">
                {b.items.map((t, j) => (
                  <li key={j}>{inline(t)}</li>
                ))}
              </ol>
            );
          case "code":
            return (
              <pre key={i} className="mt-2 overflow-x-auto rounded-md border border-line bg-panel-2 p-3 font-mono text-xs leading-relaxed">
                <code>{b.text}</code>
              </pre>
            );
        }
      })}
    </div>
  );
}
