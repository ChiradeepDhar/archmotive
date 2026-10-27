import { supabase } from '@/app/supabase';

export interface VisitorReport {
  generatedAt: string;
  activeNow: number; uniqueToday: number; unique7Days: number; unique30Days: number; pageViewsToday: number;
  days: { day: string; visitors: number; views: number }[];
  pages: { page: string; visitors: number; views: number }[];
  activePages: { page: string; visitors: number }[];
}

export class AnalyticsAccessError extends Error {
  constructor() { super('Analytics permission is required.'); }
}

export async function visitorReport(signal: AbortSignal): Promise<VisitorReport> {
  const sb = supabase();
  if (!sb) throw new Error('Analytics is not connected.');
  const { data, error } = await sb.rpc('analytics_summary').abortSignal(signal);
  if (error?.code === '42501') throw new AnalyticsAccessError();
  if (error) throw new Error('Visitor data could not be refreshed.');
  const r = data as VisitorReport | null;
  if (!r || !Number.isFinite(Date.parse(r.generatedAt)) || !['activeNow', 'uniqueToday', 'unique7Days', 'unique30Days', 'pageViewsToday'].every((k) => Number.isSafeInteger(r[k as keyof VisitorReport]) && Number(r[k as keyof VisitorReport]) >= 0)
    || !Array.isArray(r.days) || !Array.isArray(r.pages) || !Array.isArray(r.activePages)) throw new Error('Visitor data is unavailable.');
  return r;
}
