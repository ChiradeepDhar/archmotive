import type { Architecture } from "./types";
const kinds = new Set([
  "client",
  "edge",
  "service",
  "database",
  "cache",
  "queue",
  "worker",
  "observer",
]);
/** Treat imported JSON and restored browser storage as untrusted input. */
export function validArchitecture(value: unknown): value is Architecture {
  if (!value || typeof value !== "object") return false;
  const graph = value as Architecture;
  if (
    !Array.isArray(graph.nodes) ||
    !Array.isArray(graph.edges) ||
    !Array.isArray(graph.path) ||
    graph.nodes.length > 40 ||
    graph.edges.length > 100
  )
    return false;
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (
      !n ||
      typeof n.id !== "string" ||
      n.id.length > 100 ||
      ids.has(n.id) ||
      !kinds.has(n.kind) ||
      !Number.isFinite(n.x) ||
      !Number.isFinite(n.y) ||
      Math.abs(n.x) > 100000 ||
      Math.abs(n.y) > 100000
    )
      return false;
    if (
      [n.label, n.purpose, n.why, n.failure, n.alternatives, n.avoid].some(
        (s) => typeof s !== "string" || s.length > 2000,
      )
    )
      return false;
    if (
      n.group !== undefined &&
      (typeof n.group !== "string" || n.group.length > 80)
    )
      return false;
    ids.add(n.id);
  }
  const edgeIds = new Set<string>();
  for (const e of graph.edges) {
    if (
      !e ||
      typeof e.id !== "string" ||
      e.id.length > 100 ||
      edgeIds.has(e.id) ||
      !ids.has(e.source) ||
      !ids.has(e.target) ||
      typeof e.label !== "string" ||
      e.label.length > 120 ||
      (e.async !== undefined && typeof e.async !== "boolean")
    )
      return false;
    edgeIds.add(e.id);
  }
  return graph.path.every((id) => typeof id === "string" && edgeIds.has(id));
}
