import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installVisitorAnalytics } from '../../src/analytics/tracker';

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
  vi.stubEnv('VITE_ANALYTICS_HOSTS', 'aftermerge.pages.dev');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test');
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } });
  vi.stubGlobal('location', { hostname: 'aftermerge.pages.dev' });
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
    await vi.advanceTimersByTimeAsync(30000);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ visitor: calls[0].visitor, page: '/', view: false });
    routeChanged({ location: { pathname: '/m/private-exercise-id' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[2]).toMatchObject({ visitor: calls[0].visitor, page: '/m/:incident', view: true });
    doc.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(3);
    doc.visibilityState = 'visible';
    routeChanged({ location: { pathname: '/analytics' } });
    await vi.advanceTimersByTimeAsync(30000);
    expect(calls).toHaveLength(3);
  });
  it('retries an unacknowledged view with the same event ID', async () => {
    vi.mocked(fetch).mockImplementationOnce(async (_url, init) => { calls.push(JSON.parse(init!.body as string)); throw new Error('Disconnected'); });
    install();
    await vi.advanceTimersByTimeAsync(30000);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    await vi.advanceTimersByTimeAsync(30000);
    expect(calls[2].view).toBe(false);
  });
  it('sends nothing when the visitor has a privacy signal or on a preview host', async () => {
    vi.stubGlobal('navigator', { onLine: true, doNotTrack: '1' });
    install();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).not.toHaveBeenCalled();
    stop();
    vi.stubGlobal('navigator', { onLine: true, doNotTrack: null });
    vi.stubGlobal('location', { hostname: 'branch.aftermerge.pages.dev' });
    install();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).not.toHaveBeenCalled();
  });
});
