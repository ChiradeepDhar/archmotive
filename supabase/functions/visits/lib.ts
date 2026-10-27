export const PAGES = ['/', '/app', '/practice', '/settings', '/premium', '/m/:incident'] as const;
export type AnalyticsPage = typeof PAGES[number];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/** Coarse routes only: never transmit query strings, hashes, exercise IDs or callback URLs. */
export function analyticsPage(path: string): AnalyticsPage | null {
  const pathname = path.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  if (/^\/m\/[^/]+$/.test(pathname)) return '/m/:incident';
  return PAGES.includes(pathname as AnalyticsPage) ? pathname as AnalyticsPage : null;
}

export function parseVisit(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.visitor !== 'string' || !UUID.test(r.visitor) || typeof r.event !== 'string' || !UUID.test(r.event)
    || typeof r.page !== 'string' || !PAGES.includes(r.page as AnalyticsPage) || typeof r.view !== 'boolean') return null;
  return { visitor: r.visitor.toLowerCase(), event: r.event.toLowerCase(), page: r.page as AnalyticsPage, view: r.view };
}

export function visitCors(origin: string | null, allowed = 'https://archmotive.pages.dev'): Record<string, string> | null {
  // Exact production origins only. Local and preview builds do not pollute production metrics.
  if (!origin || !allowed.split(',').map((s) => s.trim()).includes(origin)) return null;
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey', 'Access-Control-Max-Age': '86400', Vary: 'Origin', 'Cache-Control': 'no-store' };
}

export async function visitorHash(visitor: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(visitor));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface CollectorOptions {
  enabled: boolean;
  secret: string;
  allowedOrigins?: string;
  record: (event: { visitor: string; page: AnalyticsPage; event: string; view: boolean }) => Promise<string | null>;
}

/** Platform-independent request boundary, shared with the collector's integration tests. */
export function createVisitsHandler(options: CollectorOptions) {
  return async (req: Request): Promise<Response> => {
    const cors = visitCors(req.headers.get('origin'), options.allowedOrigins);
    const reply = (status: number) => new Response(null, { status, headers: { ...(cors ?? {}), 'Cache-Control': 'no-store', ...(status === 429 ? { 'Retry-After': '30' } : {}) } });
    if (!cors) return reply(403);
    if (req.method === 'OPTIONS') return reply(204);
    if (req.method !== 'POST') return reply(405);
    if (!options.enabled || options.secret.length < 32) return reply(503);
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply(415);
    if (Number(req.headers.get('content-length')) > 1024) return reply(413);
    const reader = req.body?.getReader();
    if (!reader) return reply(400);
    let body = '';
    let bytes = 0;
    const decoder = new TextDecoder();
    let visit: ReturnType<typeof parseVisit>;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 1024) { await reader.cancel(); return reply(413); }
        body += decoder.decode(chunk.value, { stream: true });
      }
      visit = parseVisit(JSON.parse(body + decoder.decode()));
    } catch { return reply(400); }
    if (!visit) return reply(400);
    try {
      const verdict = await options.record({ ...visit, visitor: await visitorHash(visit.visitor, options.secret) });
      return reply(verdict === 'ok' || verdict === 'duplicate' ? 204 : verdict === 'limit' || verdict === 'too_fast' ? 429 : 503);
    } catch { return reply(503); } // Never log bodies, identifiers or database details.
  };
}
