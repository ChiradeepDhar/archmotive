// Public ingestion only; reporting remains authenticated and owner-only in Postgres.
// No Supabase auth token, account ID, raw IP, source code or browser fingerprint is used.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { createVisitsHandler } from './lib.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
Deno.serve(createVisitsHandler({
  enabled: env('ANALYTICS_ENABLED') === 'true',
  secret: env('ANALYTICS_HASH_SECRET'),
  allowedOrigins: env('ANALYTICS_ALLOWED_ORIGINS') || undefined,
  record: async (visit) => {
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc('analytics_record', { p_visitor: visit.visitor,
      p_page: visit.page, p_event: visit.event, p_view: visit.view });
    if (error) throw new Error('Collector unavailable');
    return typeof data === 'string' ? data : null;
  },
}));
