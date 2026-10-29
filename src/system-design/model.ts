/** Versioned, field-level learning documents. Never executable code. */
export interface LearningDocument {
  version: 1;
  fields: Record<string, { at: number; value: unknown }>;
}
export const DOCUMENT_FILE = "academy.json";
export function serializeDocument(doc: LearningDocument): string {
  return JSON.stringify({
    version: 1,
    fields: Object.fromEntries(
      Object.entries(doc.fields).sort(([a], [b]) => a.localeCompare(b)),
    ),
  });
}
export function readDocument(files: Record<string, string>): LearningDocument {
  try {
    const doc = JSON.parse(files[DOCUMENT_FILE] ?? "null");
    if (
      doc?.version !== 1 ||
      !doc.fields ||
      typeof doc.fields !== "object" ||
      Array.isArray(doc.fields)
    )
      throw new Error();
    const fields: LearningDocument["fields"] = {};
    // A guided walkthrough may keep four small fields for each of 40 authored steps.
    // The existing 180 KB document limit remains the overall storage bound.
    for (const [key, item] of Object.entries(doc.fields).slice(0, 250)) {
      const field = item as { at?: unknown; value?: unknown };
      if (
        /^[a-zA-Z0-9-]{1,80}$/.test(key) &&
        typeof field?.at === "number" &&
        Number.isFinite(field.at)
      )
        fields[key] = { at: field.at, value: field.value };
    }
    return { version: 1, fields };
  } catch {
    return { version: 1, fields: {} };
  }
}
export function mergeLearningFiles(
  a: Record<string, string>,
  b: Record<string, string>,
): Record<string, string> {
  const left = readDocument(a),
    right = readDocument(b);
  const fields = { ...left.fields };
  for (const [key, item] of Object.entries(right.fields)) {
    const prev = fields[key];
    // Completion is earned once; notes/bookmarks/answers use the newest field value.
    if (
      key === "completedAt" &&
      typeof item.value === "number" &&
      typeof prev?.value === "number"
    ) {
      fields[key] = {
        at: Math.max(item.at, prev.at),
        value: Math.min(item.value, prev.value),
      };
    } else if (
      !prev ||
      item.at > prev.at ||
      (item.at === prev.at &&
        JSON.stringify(item.value) > JSON.stringify(prev.value))
    )
      fields[key] = item;
  }
  return { [DOCUMENT_FILE]: serializeDocument({ version: 1, fields }) };
}
export function remainingSeconds(
  startedAt: number,
  minutes: number,
  now: number,
): number {
  return Math.max(0, Math.ceil((startedAt + minutes * 60_000 - now) / 1000));
}
