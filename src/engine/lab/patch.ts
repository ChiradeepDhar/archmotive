// Line diffs between a starting repository and the learner's version: Myers' O(ND) algorithm,
// unified output with three lines of context, and an exact apply, so a submission can be frozen
// as a patch and rebuilt from the starting state.
import type { LabFiles } from "./types";

type Op = { kind: "same" | "add" | "del"; line: string };

const lines = (text: string) => (text === "" ? [] : text.replace(/\r\n?/g, "\n").split("\n"));

/** The shortest edit script from a to b. */
export function diffLines(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const v = new Map<number, number>([[1, 0]]);
  const trace: Map<number, number>[] = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v.set(k, x);
      if (x >= n && y >= m) break outer;
    }
  }
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && (vd.get(k - 1) ?? -1) < (vd.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const prevX = vd.get(prevK) ?? 0;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ kind: "same", line: a[--x] });
      y--;
    }
    if (d > 0) {
      if (x === prevX) ops.push({ kind: "add", line: b[--y] });
      else ops.push({ kind: "del", line: a[--x] });
    }
  }
  return ops.reverse();
}

export interface FileChange {
  path: string;
  kind: "added" | "deleted" | "modified";
  added: number;
  removed: number;
}

/** Which files differ between two versions of a repository. */
export function changedFiles(before: LabFiles, after: LabFiles): FileChange[] {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const out: FileChange[] = [];
  for (const path of paths) {
    const a = before[path];
    const b = after[path];
    if (a === b) continue;
    if (a === undefined) out.push({ path, kind: "added", added: lines(b!).length, removed: 0 });
    else if (b === undefined) out.push({ path, kind: "deleted", added: 0, removed: lines(a).length });
    else {
      const ops = diffLines(lines(a), lines(b));
      out.push({ path, kind: "modified", added: ops.filter((o) => o.kind === "add").length, removed: ops.filter((o) => o.kind === "del").length });
    }
  }
  return out;
}

/** A unified diff (git style) of every changed file. */
export function unifiedDiff(before: LabFiles, after: LabFiles, context = 3): string {
  const parts: string[] = [];
  for (const change of changedFiles(before, after)) {
    const a = lines(before[change.path] ?? "");
    const b = lines(after[change.path] ?? "");
    const ops = diffLines(a, b);
    parts.push(`diff --git a/${change.path} b/${change.path}`);
    if (change.kind === "added") parts.push("new file mode 100644");
    if (change.kind === "deleted") parts.push("deleted file mode 100644");
    parts.push(`--- ${change.kind === "added" ? "/dev/null" : `a/${change.path}`}`);
    parts.push(`+++ ${change.kind === "deleted" ? "/dev/null" : `b/${change.path}`}`);
    let ai = 0;
    let bi = 0;
    const tagged = ops.map((o) => {
      const t = { ...o, a: ai, b: bi };
      if (o.kind !== "add") ai++;
      if (o.kind !== "del") bi++;
      return t;
    });
    for (let i = 0; i < tagged.length; ) {
      if (tagged[i].kind === "same") {
        i++;
        continue;
      }
      let start = Math.max(0, i - context);
      let end = i;
      while (end < tagged.length) {
        if (tagged[end].kind !== "same") {
          end++;
          continue;
        }
        let run = 0;
        while (end + run < tagged.length && tagged[end + run].kind === "same") run++;
        if (end + run >= tagged.length || run > context * 2) {
          end = Math.min(tagged.length, end + context);
          break;
        }
        end += run;
      }
      const hunk = tagged.slice(start, end);
      const aCount = hunk.filter((o) => o.kind !== "add").length;
      const bCount = hunk.filter((o) => o.kind !== "del").length;
      const aStart = aCount ? hunk[0].a + 1 : hunk[0].a;
      const bStart = bCount ? hunk[0].b + 1 : hunk[0].b;
      parts.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
      for (const o of hunk) parts.push(`${o.kind === "same" ? " " : o.kind === "add" ? "+" : "-"}${o.line}`);
      i = end;
      start = end;
    }
  }
  return parts.length ? `${parts.join("\n")}\n` : "";
}

/** Applies a unified diff made by `unifiedDiff` to the starting files. Throws if it does not apply exactly. */
export function applyDiff(before: LabFiles, patch: string): LabFiles {
  const out: LabFiles = { ...before };
  if (!patch.trim()) return out;
  const rows = patch.replace(/\n$/, "").split("\n");
  for (let i = 0; i < rows.length; ) {
    const head = /^diff --git a\/(.+) b\/(.+)$/.exec(rows[i]);
    if (!head) throw new Error(`Patch line ${i + 1} is not a file header`);
    const path = head[2];
    i++;
    let mode: "added" | "deleted" | "modified" = "modified";
    if (rows[i]?.startsWith("new file")) (mode = "added"), i++;
    else if (rows[i]?.startsWith("deleted file")) (mode = "deleted"), i++;
    i += 2; // --- and +++
    const source = lines(before[path] ?? "");
    const result: string[] = [];
    let cursor = 0;
    while (i < rows.length && rows[i].startsWith("@@")) {
      const m = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/.exec(rows[i]);
      if (!m) throw new Error(`Bad hunk header in ${path}`);
      const aStart = Number(m[2]) === 0 ? Number(m[1]) : Number(m[1]) - 1;
      while (cursor < aStart) result.push(source[cursor++]);
      i++;
      while (i < rows.length && /^[ +-]/.test(rows[i]) && !rows[i].startsWith("diff --git")) {
        const r = rows[i];
        if (r[0] === "+") result.push(r.slice(1));
        else {
          if (source[cursor] !== r.slice(1)) throw new Error(`Patch does not apply to ${path} at line ${cursor + 1}`);
          if (r[0] === " ") result.push(source[cursor]);
          cursor++;
        }
        i++;
      }
    }
    while (cursor < source.length) result.push(source[cursor++]);
    if (mode === "deleted") delete out[path];
    else out[path] = result.join("\n");
  }
  return out;
}
