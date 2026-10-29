import type { ArchitectureNode, ComponentKind } from "../types";

const info: Record<ComponentKind, [string, string, string, string]> = {
  client: [
    "Begins requests and handles user-visible deadlines.",
    "The user can retry or disconnect; a timeout does not prove the server did nothing.",
    "Browser, mobile app, or another service.",
    "Never trust client-supplied identity or prices.",
  ],
  edge: [
    "Routes incoming traffic across healthy destinations.",
    "Bad health checks can remove healthy capacity; a single instance is still a failure point.",
    "Managed load balancer, reverse proxy, or regional gateway.",
    "Do not use routing as a substitute for application authorization.",
  ],
  service: [
    "Enforces business rules and owns a bounded API.",
    "Overload raises queueing delay. Retry storms can turn one failure into many.",
    "A modular monolith before independently deployed services.",
    "Do not split services solely because traffic increased.",
  ],
  database: [
    "Persists authoritative state with explicit constraints.",
    "Replication lag can expose stale reads; promotion can lose unreplicated writes.",
    "Relational storage, document storage, or a specialized index.",
    "Do not assume every replica provides read-after-write consistency.",
  ],
  cache: [
    "Keeps a disposable copy near readers.",
    "Cold misses and simultaneous expiry can overwhelm the database.",
    "In-process cache, shared cache, or no cache until justified.",
    "Do not put the only durable copy or a correctness invariant here.",
  ],
  queue: [
    "Buffers accepted work and decouples producers from workers.",
    "Messages can be redelivered; an unbounded backlog is delayed failure.",
    "Managed task queue or durable event log, depending on replay needs.",
    "Do not promise exactly-once business effects from delivery alone.",
  ],
  worker: [
    "Executes deferred work with retry and idempotency rules.",
    "A crash after a side effect but before acknowledgment can repeat the effect.",
    "Scheduled jobs, task consumers, or synchronous execution for short work.",
    "Avoid retrying permanent validation failures indefinitely.",
  ],
  observer: [
    "Connects user-visible symptoms to traces, metrics, and logs.",
    "Telemetry can be delayed, sampled, or unavailable during an outage.",
    "Managed observability or a maintained open-source stack.",
    "Never log tokens, full personal payloads, or unbounded identifiers as metric labels.",
  ],
};
export function component(
  id: string,
  label: string,
  kind: ComponentKind,
  x: number,
  y: number,
  why: string,
): ArchitectureNode {
  const [purpose, failure, alternatives, avoid] = info[kind];
  return { id, label, kind, x, y, purpose, why, failure, alternatives, avoid };
}
