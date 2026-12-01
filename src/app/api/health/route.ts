import { NextResponse } from 'next/server';
import { readServerPublicConfig } from '@/lib/runtimePublicConfig';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Liveness/readiness for Docker HEALTHCHECK and operators.
 * Does not run migrations. Does not expose secrets.
 */
export async function GET() {
  const started = Date.now();
  const pub = readServerPublicConfig();
  const emailSending =
    (process.env.EMAIL_SENDING_ENABLED ?? 'false').trim().toLowerCase() === 'true';

  if (!pub.supabaseUrl || !pub.anonKey) {
    return NextResponse.json(
      {
        ok: false,
        status: 'misconfigured',
        error: 'Missing AMADEUS_PUBLIC_SUPABASE_URL or AMADEUS_PUBLIC_SUPABASE_ANON_KEY',
        email_sending_enabled: emailSending,
        checked_ms: Date.now() - started,
      },
      { status: 503 },
    );
  }

  // Browser-facing host (AMADEUS_PUBLIC_*) — must match what clients use.
  // Server probe may use SUPABASE_URL (e.g. host.docker.internal) when that differs.
  const probeBase = (process.env.SUPABASE_URL ?? pub.supabaseUrl).replace(/\/$/, '');
  let supabaseReachable: boolean | null = null;
  let supabaseHost: string | null = null;
  try {
    supabaseHost = pub.supabaseUrl ? new URL(pub.supabaseUrl).host : new URL(probeBase).host;
  } catch {
    supabaseHost = null;
  }
  try {
    const ctrl = AbortSignal.timeout(8000);
    const res = await fetch(`${probeBase}/auth/v1/health`, {
      method: 'GET',
      signal: ctrl,
      headers: {
        Accept: 'application/json',
        ...(pub.anonKey ? { apikey: pub.anonKey } : {}),
      },
    });
    supabaseReachable = res.status > 0 && res.status < 500;
  } catch {
    supabaseReachable = false;
  }

  let dbFingerprint: { properties: number | null; staff: number | null } | null = null;
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (serviceKey && probeBase) {
    try {
      const admin = createClient(probeBase, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const [props, staff] = await Promise.all([
        admin.from('properties').select('id', { count: 'exact', head: true }),
        admin.from('staff').select('id', { count: 'exact', head: true }),
      ]);
      dbFingerprint = {
        properties: typeof props.count === 'number' ? props.count : null,
        staff: typeof staff.count === 'number' ? staff.count : null,
      };
    } catch {
      dbFingerprint = null;
    }
  }

  const ok = supabaseReachable !== false;
  return NextResponse.json(
    {
      ok,
      status: ok ? 'ok' : 'degraded',
      service: 'dom-control-app',
      release: 'DOM CONTROL V1.0.0',
      email_sending_enabled: emailSending,
      supabase_reachable: supabaseReachable,
      supabase_host: supabaseHost,
      site_url: pub.siteUrl || null,
      db_fingerprint: dbFingerprint,
      checked_ms: Date.now() - started,
    },
    { status: ok ? 200 : 503 },
  );
}
