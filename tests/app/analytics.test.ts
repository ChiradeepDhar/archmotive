import { describe, expect, it, vi } from 'vitest';
import { analyticsPage, createVisitsHandler, parseVisit, secondsUntilUtcMidnight, visitCors, visitorHash } from '../../supabase/functions/visits/lib';
import { analyticsOptedOut, browserId, privacySignal, VISITOR_KEY } from '../../src/analytics/tracker';

const id = '12345678-1234-4234-8234-123456789abc';
describe('visitor measurement boundaries', () => {
  it('reduces workspace URLs and excludes private pages and auth tokens', () => {
    expect(analyticsPage('/m/customer-incident?code=private#notes')).toBe('/m/:incident');
    expect(analyticsPage('/practice?q=private')).toBe('/practice');
    expect(analyticsPage('/system-design/hld/ticket-booking?step=2')).toBe('/system-design');
    expect(analyticsPage('/system-design')).toBe('/system-design');
    expect(analyticsPage('/lab/harbour-duplicate-confirmations')).toBe('/lab/:lab');
    expect(analyticsPage('/lab/a/b')).toBeNull();
    expect(analyticsPage('/analytics')).toBeNull();
    expect(analyticsPage('/auth/callback?access_token=secret')).toBeNull();
    expect(analyticsPage('/unknown/customer@example.com')).toBeNull();
    expect(parseVisit({ visitor: id, event: id, page: '/practice?q=secret', view: true })).toBeNull();
  });
  it('accepts only validated event IDs, booleans and coarse page names', () => {
    expect(parseVisit({ visitor: id, event: id, page: '/', view: true })).toEqual({ visitor: id, event: id, page: '/', view: true });
    expect(parseVisit({ visitor: 'bad', event: id, page: '/', view: true })).toBeNull();
    expect(parseVisit({ visitor: id, event: id, page: '/', view: 'true' })).toBeNull();
  });
  it('allows exact production origins, excluding lookalikes and previews by default', () => {
    expect(visitCors('https://archmotive.pages.dev')).not.toBeNull();
    for (const origin of [null, 'https://archmotive.pages.dev.evil.test', 'http://archmotive.pages.dev', 'http://localhost:5173', 'https://branch.archmotive.pages.dev']) expect(visitCors(origin)).toBeNull();
  });
  it('respects privacy signals and fails closed when storage is blocked', () => {
    expect(privacySignal({ doNotTrack: '1' })).toBe(true);
    expect(privacySignal({ doNotTrack: null, globalPrivacyControl: true })).toBe(true);
    expect(privacySignal({ doNotTrack: null })).toBe(false);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(analyticsOptedOut(blocked)).toBe(true);
    expect(browserId(blocked, () => id)).toBeNull();
  });
  it('reuses a persistent browser ID across views and never uses an account identifier', () => {
    const values = new Map<string, string>();
    const store = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
    expect(browserId(store, () => id)).toBe(id);
    expect(browserId(store, () => { throw new Error('Should reuse the ID'); })).toBe(id);
    expect([...values.keys()]).toEqual([VISITOR_KEY]);
  });
  it('hashes identifiers with a server secret, without storing the browser ID', async () => {
    const first = await visitorHash(id, 'a'.repeat(32));
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(await visitorHash(id, 'a'.repeat(32))).toBe(first);
    expect(await visitorHash(id, 'b'.repeat(32))).not.toBe(first);
    expect(first).not.toContain(id);
  });
});

describe('visitor collector HTTP boundary', () => {
  const body = { visitor: id, event: id, page: '/', view: true };
  const request = (value: unknown = body, origin = 'https://archmotive.pages.dev') => new Request('https://example.supabase.co/functions/v1/visits', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  it('validates public requests before writing, and stores only a keyed hash', async () => {
    const record = vi.fn(async () => 'ok');
    const handler = createVisitsHandler({ enabled: true, secret: 's'.repeat(32), record });
    expect((await handler(request(body, 'https://evil.test'))).status).toBe(403);
    expect((await handler(request({ ...body, page: '/auth/callback?token=private' }))).status).toBe(400);
    expect((await handler(request({ ...body, padding: 'x'.repeat(1200) }))).status).toBe(413);
    expect(record).not.toHaveBeenCalled();
    const response = await handler(request());
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(record).toHaveBeenCalledWith({ ...body, visitor: await visitorHash(id, 's'.repeat(32)) });
  });
  it('fails closed until enabled, and reports unavailable and rate-limited states', async () => {
    const record = vi.fn(async () => 'ok');
    expect((await createVisitsHandler({ enabled: false, secret: 's'.repeat(32), record })(request())).status).toBe(503);
    expect((await createVisitsHandler({ enabled: true, secret: 'short', record })(request())).status).toBe(503);
    expect(record).not.toHaveBeenCalled();
    record.mockResolvedValue('limit');
    const spent = await createVisitsHandler({ enabled: true, secret: 's'.repeat(32), record })(request());
    expect(spent.status).toBe(429);
    expect(await spent.json()).toEqual({ reason: 'daily' });
    expect(Number(spent.headers.get('retry-after'))).toBeGreaterThan(0);
    record.mockResolvedValue('too_fast');
    const throttled = await createVisitsHandler({ enabled: true, secret: 's'.repeat(32), record })(request());
    expect(throttled.status).toBe(429);
    expect(await throttled.json()).toEqual({ reason: 'throttled' });
    expect(throttled.headers.get('retry-after')).toBe('30');
    expect(secondsUntilUtcMidnight(Date.UTC(2026, 9, 30, 23, 59, 0))).toBe(60);
    record.mockRejectedValue(new Error('Database offline'));
    expect((await createVisitsHandler({ enabled: true, secret: 's'.repeat(32), record })(request())).status).toBe(503);
  });
});
