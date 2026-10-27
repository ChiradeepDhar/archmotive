import { useState } from 'react';
import { analyticsConfigured, analyticsOptedOut, privacySignal, setAnalyticsOptOut } from './tracker';

export function AnalyticsPreference() {
  const [optOut, setOptOut] = useState(analyticsOptedOut);
  const [error, setError] = useState(false);
  const signal = privacySignal(navigator);
  return <div className="am-analytics-privacy" id="visitor-privacy">
    <h3>Visitor measurement</h3>
    <p>When enabled for this site, a random browser identifier helps count visits and page views. It is separate from your account. Code, notes, email, query strings and IP addresses are not stored in the analytics tables. Reports cover the most recent 30 UTC calendar days.</p>
    <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={!optOut && !signal} disabled={signal} className="h-4 w-4 accent-[var(--am-accent)]" onChange={(e) => {
      const next = !e.target.checked;
      if (setAnalyticsOptOut(next)) { setOptOut(next); setError(false); } else setError(true);
    }} />Allow basic visitor measurement on this browser</label>
    <p>{signal ? 'Your browser’s privacy signal is respected. No visitor events are sent.' : optOut ? 'Measurement is off for this browser. Its stored visitor identifier has been removed.' : analyticsConfigured() ? 'Measurement is allowed on this browser when visiting the production site.' : 'Visitor measurement has not been enabled for this build.'}</p>
    {error && <p role="alert" className="text-bad">This browser could not save that preference. Visitor events are skipped when storage is unavailable.</p>}
  </div>;
}
