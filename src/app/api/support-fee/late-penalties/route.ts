import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { assertCronAuthorized } from '@/lib/email/cronAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Scheduled Support Fee late-penalty processor (Vercel Cron / ops).
 * Auth: CRON_SECRET (Vercel-injected) or EMAIL_WORKER_SECRET;
 * optional SUPPORT_FEE_CRON_SECRET also accepted for dedicated ops keys.
 * Does not depend on admin UI — schedule via vercel.json (see deploy note).
 * Missed runs: process_support_fee_late_penalties is idempotent per assessment.
 */
function assertSupportFeeCronAuthorized(request: Request) {
  const base = assertCronAuthorized(request);
  if (base.ok) return base;
  const dedicated = (process.env.SUPPORT_FEE_CRON_SECRET ?? '').trim();
  if (!dedicated) return base;
  const auth = request.headers.get('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (token && token === dedicated) return { ok: true as const, via: 'worker' as const };
  return base;
}

async function handleCron(request: Request) {
  const auth = assertSupportFeeCronAuthorized(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const url = (process.env.SUPABASE_URL || process.env.AMADEUS_PUBLIC_SUPABASE_URL || '').trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ ok: false, error: 'misconfigured' }, { status: 500 });
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let asOf = new Date().toISOString();
  if (request.method !== 'GET') {
    const body = (await request.json().catch(() => ({}))) as { asOf?: string };
    if (body.asOf) asOf = new Date(body.asOf).toISOString();
  }

  const { data, error } = await supabase.rpc('process_support_fee_late_penalties', {
    p_as_of: asOf,
  });
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, via: auth.via, result: data });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
