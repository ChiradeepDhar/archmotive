import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnalyticsAccessError, visitorReport, type VisitorReport } from '@/analytics/api';
import { useAuthorization } from '@/authz/AuthorizationContext';
import { analyticsConfigured } from '@/analytics/tracker';
import { Badge, Button, Panel } from '@/ui/kit';
import { PageHeader, StatCard } from '@/ui/PageHeader';

const PAGE_NAMES: Record<string, string> = { '/': 'Homepage', '/app': 'Dashboard', '/practice': 'Practice library', '/settings': 'Settings', '/premium': 'Premium', '/m/:incident': 'Coding workspace', '/system-design': 'System Design Academy', '/lab/:lab': 'Repository labs' };

export function Analytics() {
  const { refresh: recheckAccess } = useAuthorization();
  const [report, setReport] = useState<VisitorReport | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    let inFlight = false;
    let controller: AbortController | null = null;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || inFlight) return;
      if (!navigator.onLine) { setError('You are offline. Counts will refresh when you reconnect.'); setRefreshing(false); return; }
      inFlight = true;
      setRefreshing(true);
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 8000);
      try {
        const next = await visitorReport(controller.signal);
        if (live) { setReport(next); setError(''); }
      } catch (err) {
        if (live && err instanceof AnalyticsAccessError) { setReport(null); recheckAccess(); }
        else if (live) setError(err instanceof Error ? err.message : 'Visitor data could not be refreshed.');
      }
      finally { window.clearTimeout(timeout); inFlight = false; if (live) setRefreshing(false); }
    };
    const update = () => { void refresh(); };
    update();
    const timer = window.setInterval(update, 15000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { live = false; controller?.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', update); window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, [revision, recheckAccess]);
  const value = (key: 'activeNow' | 'uniqueToday' | 'unique7Days' | 'unique30Days') => report ? report[key].toLocaleString() : '—';
  const max = Math.max(1, ...report?.days.map((d) => d.visitors) ?? []);
  return <div className="am-app-page am-analytics-page">
    <PageHeader eyebrow="OWNER ONLY / VISITOR ANALYTICS" title={<>Your audience, <em>in motion.</em></>} description="See who is finding Archmotive and where activity is happening. Counts refresh every 15 seconds while this page is open." aside={<div className="am-analytics-status"><Badge tone={error ? 'warn' : refreshing || !report ? 'neutral' : 'ok'}>{error ? 'Update paused' : refreshing ? 'Updating…' : 'Live · 15s refresh'}</Badge><span>{report ? `Updated ${new Date(report.generatedAt).toLocaleTimeString()}` : 'Waiting for visitor data'}</span><Button size="sm" disabled={refreshing} onClick={() => setRevision((n) => n + 1)}>Refresh ↻</Button></div>} />
    {!analyticsConfigured() && <div className="rounded-lg border border-warn/40 bg-warn-soft p-4 text-xs text-warn">Visitor collection is off in this build. Reports show only activity collected by an enabled deployment.</div>}
    {error && <p role="status" className="rounded-lg border border-warn/40 bg-warn-soft p-4 text-xs text-warn">{error} {report ? 'The figures below are the last successful update.' : 'No counts are available yet.'}</p>}
    <div className="am-stat-grid"><StatCard label="Active now" value={value('activeNow')} detail="Browsers seen in the last 5 minutes" tone="ice" /><StatCard label="Unique visitors today" value={value('uniqueToday')} detail="Distinct browsers · UTC calendar day" /><StatCard label="Unique visitors · 7 days" value={value('unique7Days')} detail="Today and the previous 6 UTC days" tone="apricot" /><StatCard label="Unique visitors · 30 days" value={value('unique30Days')} detail="Today and the previous 29 UTC days" /></div>
    <p className="am-analytics-caption">Coverage: collection stops for the day at 1,000 browsers or 50,000 events (UTC); browsers then wait until midnight UTC, so a busy day is undercounted. Browsers with Do Not Track, Global Privacy Control or the opt-out are never counted. Pages are coarse routes; lesson, lab and exercise names are not recorded.</p>
    <div className="am-analytics-grid"><Panel className="am-analytics-chart-panel"><div className="am-section-heading-row"><div><span className="am-section-kicker">A LITTLE MORE REACH, EVERY DAY</span><h2>Visitors over the last week</h2></div><span>UTC calendar days</span></div>
      {!report ? <p className="am-analytics-empty">{error ? 'Connect to load visitor history.' : 'Loading visitor history…'}</p> : <><div className="am-visitor-chart" role="img" aria-label={report.days.map((d) => `${d.day}: ${d.visitors} unique browsers`).join('; ')}>{report.days.map((d) => <div key={d.day} className="am-visitor-chart-day" aria-hidden="true"><strong>{d.visitors.toLocaleString()}</strong><div className="am-visitor-chart-track"><i style={{ height: `${d.visitors / max * 100}%`, minHeight: d.visitors ? 4 : 0 }} /></div><span>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span></div>)}</div><p className="am-analytics-caption">Daily unique counts. The same browser can appear on several days; weekly unique visitors are counted once across the whole period.</p></>}
    </Panel><Panel className="am-analytics-active-panel"><span className="am-section-kicker">WHERE THINGS ARE HAPPENING</span><h2>Live activity</h2><p className="am-analytics-caption">Last reported page for each browser active within five minutes. A closed tab can remain here until that window expires.</p>{report?.activePages.length ? <ul>{report.activePages.map((p) => <li key={p.page}><span><i />{PAGE_NAMES[p.page] ?? 'Other'}</span><strong>{p.visitors.toLocaleString()}</strong></li>)}</ul> : <p className="am-analytics-empty">{report ? 'No active browsers in the last five minutes.' : 'Waiting for activity data…'}</p>}</Panel></div>
    <Panel className="am-analytics-pages"><div className="am-section-heading-row"><div><span className="am-section-kicker">THE PAGES PEOPLE EXPLORE</span><h2>Today’s page activity</h2></div><span>{report ? `${report.pageViewsToday.toLocaleString()} total page views` : '— page views'}</span></div><div className="am-library-scroll"><table><caption className="sr-only">Page activity for the current UTC day</caption><thead><tr><th scope="col">Page</th><th scope="col">Unique visitors</th><th scope="col">Page views</th></tr></thead><tbody>{report?.pages.map((p) => <tr key={p.page}><th scope="row">{PAGE_NAMES[p.page] ?? 'Other'}</th><td>{p.visitors.toLocaleString()}</td><td>{p.views.toLocaleString()}</td></tr>)}</tbody></table></div>{!report?.pages.length && <p className="am-analytics-empty">{report ? 'No page views recorded today. Counts begin when visitor collection is enabled.' : 'Waiting for page-view data…'}</p>}</Panel>
    <p className="am-analytics-caption">“Unique visitors” estimates distinct browsers, not individual people. Repeat views do not create new visitors. Clearing browser storage, using another device, privacy settings and automated traffic can affect counts. Private analytics and sign-in callback pages are excluded. <Link to="/settings#visitor-privacy" className="am-inline-link">Visitor privacy preferences ↗</Link></p>
  </div>;
}
