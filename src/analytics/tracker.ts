import { analyticsPage } from '../../supabase/functions/visits/lib';
import { keyProblem, urlProblem } from '@/app/supabase';

export const VISITOR_KEY = 'am.analytics.browser';
export const OPT_OUT_KEY = 'am.analytics.opt-out';
export const PRIVACY_EVENT = 'am:analytics-preference';
/** When the collector's daily allowance is spent, every tab of this browser waits until it resets. */
export const PAUSE_KEY = 'am.analytics.paused-until';
/**
 * At most one presence ping per visible tab in about this interval (views are sent as they happen).
 * Below the owner report's five-minute "active now" window, jitter included, so a visible tab stays counted.
 */
export const PRESENCE_MS = 4 * 60_000;
/**
 * When this browser last sent anything, shared by its tabs. The collector refuses a view within a
 * second of the last one and a presence ping within 20 seconds of the last request (429, too fast),
 * so tabs pace themselves together instead of tripping over each other.
 */
export const LAST_SENT_KEY = 'am.analytics.last-sent';
/** A view waits until at least this long after this browser's last request. */
export const VIEW_GAP_MS = 1_200;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function privacySignal(nav: Pick<Navigator, 'doNotTrack'> & { globalPrivacyControl?: boolean }) {
  return nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || nav.globalPrivacyControl === true;
}
export function analyticsOptedOut(store?: Pick<Storage, 'getItem'>) {
  try { return (store ?? localStorage).getItem(OPT_OUT_KEY) === 'true'; } catch { return true; }
}
export function setAnalyticsOptOut(value: boolean) {
  try {
    localStorage.setItem(OPT_OUT_KEY, String(value));
    if (value) localStorage.removeItem(VISITOR_KEY);
    window.dispatchEvent(new Event(PRIVACY_EVENT));
    return true;
  } catch { return false; }
}
export function browserId(store: Pick<Storage, 'getItem' | 'setItem'>, randomId: () => string): string | null {
  try {
    const saved = store.getItem(VISITOR_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = randomId();
    store.setItem(VISITOR_KEY, id);
    return id;
  } catch { return null; } // Do not replace a blocked persistent ID with inflated per-tab counts.
}

export function analyticsConfigured() { return import.meta.env.VITE_ANALYTICS_ENABLED === 'true'; }

interface RouterSource {
  state: { location: { pathname: string } };
  subscribe: (fn: (state: { location: { pathname: string } }) => void) => () => void;
}

/** One installer outside React's StrictMode. Views follow pathname changes, not search/filter edits. */
export function installVisitorAnalytics(router: RouterSource) {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  const hosts = ((import.meta.env.VITE_ANALYTICS_HOSTS as string | undefined) || 'archmotive.pages.dev').split(',').map((s) => s.trim());
  if (!analyticsConfigured() || !url || !key || urlProblem(url) || keyProblem(key) || !hosts.includes(location.hostname) || typeof crypto.randomUUID !== 'function') return () => {};
  let path = router.state.location.pathname;
  let pending: { event: string; page: string } | null = null;
  let busy = false;
  let stopped = false;
  let backoffUntil = 0;
  let lastSent = 0;
  let controller: AbortController | null = null;
  const allowed = () => !privacySignal(navigator) && !analyticsOptedOut();
  const pausedUntil = () => { try { return Number(localStorage.getItem(PAUSE_KEY)) || 0; } catch { return 0; } };
  const pause = (ms: number) => { try { localStorage.setItem(PAUSE_KEY, String(Date.now() + ms)); } catch { /* the in-memory backoff still applies */ } backoffUntil = Date.now() + ms; };
  const lastSentAnywhere = () => { try { return Math.max(lastSent, Number(localStorage.getItem(LAST_SENT_KEY)) || 0); } catch { return lastSent; } };
  const markSent = () => { lastSent = Date.now(); try { localStorage.setItem(LAST_SENT_KEY, String(lastSent)); } catch { /* this tab still paces itself */ } };
  let gapTimer = 0;
  const queueView = () => {
    const page = analyticsPage(path);
    pending = page && allowed() ? { event: crypto.randomUUID(), page } : null;
  };
  const send = async () => {
    if (stopped || busy || document.visibilityState !== 'visible' || !navigator.onLine || !allowed() || Date.now() < backoffUntil || Date.now() < pausedUntil()) return;
    const page = analyticsPage(path);
    if (!page) return;
    // Views go out as they happen, a moment after any tab's last request; a presence ping only when
    // no tab of this browser has sent anything for a while.
    const since = Date.now() - lastSentAnywhere();
    if (!pending && since < PRESENCE_MS * 0.8) return;
    if (pending && since < VIEW_GAP_MS) {
      window.clearTimeout(gapTimer);
      gapTimer = window.setTimeout(() => void send(), VIEW_GAP_MS - since);
      return;
    }
    let visitor: string | null = null;
    try { visitor = browserId(localStorage, () => crypto.randomUUID()); } catch { return; }
    if (!visitor) return;
    const view = pending;
    const event = view?.event ?? crypto.randomUUID();
    busy = true;
    markSent(); // claimed before the request, so another tab sees it at once
    controller = new AbortController();
    const timeout = window.setTimeout(() => controller?.abort(), 8000);
    try {
      const response = await fetch(`${url}/functions/v1/visits`, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', apikey: key },
        body: JSON.stringify({ visitor, event, page: view?.page ?? page, view: !!view }),
      });
      if (response.ok && pending?.event === event) pending = null;
      if (response.status === 404 || response.status === 503) backoffUntil = Date.now() + PRESENCE_MS;
      if (response.status === 429) {
        const retry = Math.min(86400, Math.max(30, Number(response.headers.get('Retry-After')) || 30));
        const reason = await response.json().then((b: { reason?: string } | null) => b?.reason).catch(() => undefined);
        if (reason === 'daily') pause(retry * 1000); // spent until UTC midnight: stop, in every tab
        else backoffUntil = Date.now() + Math.min(retry, 3600) * 1000;
      }
    } catch { /* Best effort: an analytics failure never interrupts learning. */ }
    finally {
      window.clearTimeout(timeout);
      busy = false;
      controller = null;
      if (pending && pending.event !== event) void send();
    }
  };
  queueView();
  void send();
  const unsubscribe = router.subscribe((state) => {
    if (state.location.pathname === path) return;
    path = state.location.pathname;
    queueView();
    void send();
  });
  const preferenceChanged = () => {
    controller?.abort();
    pending = null;
    if (allowed()) { queueView(); void send(); }
  };
  const storageChanged = (event: StorageEvent) => { if (event.key === OPT_OUT_KEY || event.key === null) preferenceChanged(); };
  const refresh = () => { void send(); };
  // Jittered, so tabs opened together do not ping together.
  let timer = 0;
  const tick = () => { void send(); timer = window.setTimeout(tick, PRESENCE_MS * (0.9 + Math.random() * 0.2)); };
  timer = window.setTimeout(tick, PRESENCE_MS * (0.9 + Math.random() * 0.2));
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener(PRIVACY_EVENT, preferenceChanged);
  window.addEventListener('storage', storageChanged);
  return () => {
    stopped = true;
    controller?.abort();
    unsubscribe();
    window.clearTimeout(timer);
    window.clearTimeout(gapTimer);
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('online', refresh);
    window.removeEventListener(PRIVACY_EVENT, preferenceChanged);
    window.removeEventListener('storage', storageChanged);
  };
}
