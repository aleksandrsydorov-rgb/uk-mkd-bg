import { NextResponse } from 'next/server';
import { withDesignPackPublicFields } from '@/lib/designPack/withPublicFields';
import {
  adaptPublicConfigForRequestHost,
  readServerPublicConfig,
} from '@/lib/runtimePublicConfig';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Public-only complex config for operators / diagnostics.
 * Never includes service_role, DB password, or mail secrets.
 */
export async function GET(request: Request) {
  const reqHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const cfg = adaptPublicConfigForRequestHost(
    withDesignPackPublicFields(readServerPublicConfig()),
    reqHost,
    request.headers.get('x-forwarded-proto'),
  );
  if (!cfg.supabaseUrl || !cfg.anonKey) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Public runtime config missing: set AMADEUS_PUBLIC_SUPABASE_URL and AMADEUS_PUBLIC_SUPABASE_ANON_KEY for this complex',
      },
      { status: 503 },
    );
  }
  let host: string | null = null;
  try {
    host = new URL(cfg.supabaseUrl).host;
  } catch {
    host = null;
  }
  return NextResponse.json({
    ok: true,
    supabase_url: cfg.supabaseUrl,
    supabase_host: host,
    // anon key is public by design (RLS); still only returned over the app origin.
    anon_key: cfg.anonKey,
    site_url: cfg.siteUrl || null,
    portal_landing: Boolean(cfg.portalLanding),
    portal_landing_theme: cfg.portalLandingTheme || null,
  });
}
