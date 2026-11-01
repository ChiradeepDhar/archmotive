import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_SENT_KEY, PAUSE_KEY, PRESENCE_MS, VIEW_GAP_MS, installVisitorAnalytics } from '../../src/analytics/tracker';

let stop = () => {};
let doc: EventTarget & { visibilityState: string };
let routeChanged: (state: { location: { pathname: string } }) => void;
let calls: { visitor: string; event: string; page: string; view: boolean }[];

function install() {
  stop = installVisitorAnalytics({ state: { location: { pathname: '/' } }, subscribe: (fn) => { routeChanged = fn; return () => {}; } });
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_ANALYTICS_ENABLED', 'true');
  vi.stubEnv('VITE_ANALYTICS_HOSTS', 'archmotive.pages.dev');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test');
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } });
  vi.stubGlobal('location', { hostname: 'archmotive.pages.dev' });
  vi.stubGlobal('navigator', { onLine: true, doNotTrack: null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval }));
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { calls.push(JSON.parse(init.body as string)); return new Response(null, { status: 204 }); }));
});
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('visitor tracking lifecycle', () => {
  it('counts pathname views, keeps one browser identity, and pauses hidden activity', async () => {
    install();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ page: '/', view: true });
    routeChanged({ location: { pathname: '/' } }); // Router state/filter updates do not create views.
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1); // no presence ping within the interval
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 1.1);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ visitor: calls[0].visitor, page: '/', view: false });
    routeChanged({ location: { pathname: '/m/private-exercise-id' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[2]).toMatchObject({ visitor: calls[0].visitor, page: '/m/:incident', view: true });
    doc.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 2);
    expect(calls).toHaveLength(3);
    doc.visibilityState = 'visible';
    routeChanged({ location: { pathname: '/analytics' } });
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 1.1);
    expect(calls).toHaveLength(3);
  });
  it('retries an unacknowledged view with the same event ID', async () => {
    vi.mocked(fetch).mockImplementationOnce(async (_url, init) => { calls.push(JSON.parse(init!.body as string)); throw new Error('Disconnected'); });
    install();
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 1.1);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 1.1);
    expect(calls[2].view).toBe(false);
  });
  it('records the Academy and labs as coarse routes, never lesson or lab names', async () => {
    install();
    await vi.advanceTimersByTimeAsync(0);
    routeChanged({ location: { pathname: '/system-design/hld/ticket-booking' } });
    await vi.advanceTimersByTimeAsync(2000);
    routeChanged({ location: { pathname: '/lab/harbour-duplicate-confirmations' } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.map((c) => c.page)).toEqual(['/', '/system-design', '/lab/:lab']);
  });
  it('stops until UTC midnight, in every tab, when the daily allowance is spent', async () => {
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      calls.push(JSON.parse(init!.body as string));
      return new Response(JSON.stringify({ reason: 'daily' }), { status: 429, headers: { 'Retry-After': '7200', 'Content-Type': 'application/json' } });
    });
    install();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(Number(localStorage.getItem(PAUSE_KEY))).toBeGreaterThan(Date.now() + 7_000_000);
    routeChanged({ location: { pathname: '/practice' } });
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 10);
    expect(calls).toHaveLength(1); // nothing sent while paused, including the new view
    stop();
    install(); // a reload or another tab respects the same pause
    await vi.advanceTimersByTimeAsync(PRESENCE_MS);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(7200_000);
    expect(calls.length).toBeGreaterThan(1); // resumes after the reset
  });
  it('backs off for Retry-After when throttled, then continues', async () => {
    let first = true;
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      calls.push(JSON.parse(init!.body as string));
      if (first) { first = false; return new Response(JSON.stringify({ reason: 'throttled' }), { status: 429, headers: { 'Retry-After': '30' } }); }
      return new Response(null, { status: 204 });
    });
    install();
    await vi.advanceTimersByTimeAsync(0);
    routeChanged({ location: { pathname: '/practice' } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(1);
    expect(localStorage.getItem(PAUSE_KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 1.1);
    expect(calls.length).toBeGreaterThan(1);
  });
  it('paces every tab of the browser together, so the collector never sees requests too close (no 429)', async () => {
    install();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(Number(localStorage.getItem(LAST_SENT_KEY))).toBeGreaterThan(0);
    // Another tab sends just before this tab's presence ping is due: this tab holds back.
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 0.85);
    localStorage.setItem(LAST_SENT_KEY, String(Date.now()));
    await vi.advanceTimersByTimeAsync(PRESENCE_MS * 0.3);
    expect(calls).toHaveLength(1);
    // A view right after another tab's request waits out the one-second gap, then goes out once.
    localStorage.setItem(LAST_SENT_KEY, String(Date.now()));
    routeChanged({ location: { pathname: '/practice' } });
    await vi.advanceTimersByTimeAsync(VIEW_GAP_MS - 200);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ page: '/practice', view: true });
  });
  it('sends nothing when the visitor has a privacy signal or on a preview host', async () => {
    vi.stubGlobal('navigator', { onLine: true, doNotTrack: '1' });
    install();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).not.toHaveBeenCalled();
    stop();
    vi.stubGlobal('navigator', { onLine: true, doNotTrack: null });
    vi.stubGlobal('location', { hostname: 'branch.archmotive.pages.dev' });
    install();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).not.toHaveBeenCalled();
  });
});
