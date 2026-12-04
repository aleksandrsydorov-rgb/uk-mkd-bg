import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { assertCronAuthorized } from '@/lib/email/cronAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Daily internet debt disconnect processor (Vercel Cron / ops).
 * Auth: CRON_SECRET or EMAIL_WORKER_SECRET.
 * Creates engineer disable WOs when balance is overdue by grace days (default 2).
 */
async function handleCron(request: Request) {
  const auth = assertCronAuthorized(request);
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

  let graceDays = 2;
  if (request.method !== 'GET') {
    const body = (await request.json().catch(() => ({}))) as { graceDays?: number };
    if (typeof body.graceDays === 'number' && Number.isFinite(body.graceDays)) {
      graceDays = Math.max(0, Math.trunc(body.graceDays));
    }
  }

  const { data, error } = await supabase.rpc('process_internet_debt_disconnects', {
    p_grace_days: graceDays,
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
