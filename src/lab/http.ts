// Sample requests in a repository's samples/*.http files (the format REST clients use):
//   ### Title
//   METHOD /path
//   Header: value
//
//   { "json": "body" }
import type { LabRequest } from "@/engine/lab/types";

export interface SampleRequest {
  title: string;
  file: string;
  request: LabRequest;
  /** The body as written, for editing before sending. */
  bodyText: string;
}

const METHOD = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)/i;

export function parseHttpFile(file: string, text: string): SampleRequest[] {
  const out: SampleRequest[] = [];
  for (const block of text.replace(/\r\n?/g, "\n").split(/^###/m)) {
    const lines = block.split("\n");
    const title = lines.shift()?.trim() ?? "";
    const start = lines.findIndex((l) => METHOD.test(l.trim()));
    if (start < 0) continue;
    const [, method, path] = METHOD.exec(lines[start].trim())!;
    const headers: Record<string, string> = {};
    let i = start + 1;
    for (; i < lines.length && lines[i].trim(); i++) {
      const h = /^([\w-]+):\s*(.*)$/.exec(lines[i].trim());
      if (h) headers[h[1].toLowerCase()] = h[2];
    }
    const bodyText = lines.slice(i).join("\n").trim();
    let body: unknown = null;
    if (bodyText) {
      try {
        body = JSON.parse(bodyText);
      } catch {
        body = bodyText;
      }
    }
    out.push({ title: title || `${method.toUpperCase()} ${path}`, file, request: { method: method.toUpperCase(), path, headers, body }, bodyText });
  }
  return out;
}

export function sampleRequests(files: Record<string, string>): SampleRequest[] {
  return Object.keys(files)
    .filter((p) => p.endsWith(".http"))
    .sort()
    .flatMap((p) => parseHttpFile(p, files[p]));
}
