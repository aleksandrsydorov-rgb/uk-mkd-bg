/**
 * Resolve Supabase URL/anon key for server vs browser.
 *
 * Universal images: public values come from AMADEUS_PUBLIC_* at container
 * start (injected into the browser via window.__AMADEUS_PUBLIC__). Do not rely
 * on build-time NEXT_PUBLIC_* for a specific complex.
 */

import {
  assertServerPublicConfig,
  readBrowserPublicConfig,
  readServerPublicConfig,
} from '@/lib/runtimePublicConfig';

export function getSupabasePublicUrl(): string {
  if (typeof window === 'undefined') {
    const server = readServerPublicConfig();
    // Prefer dedicated server override for container→host routing when set.
    const override = (process.env.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
    if (override) return override;
    return server.supabaseUrl;
  }
  return readBrowserPublicConfig().supabaseUrl;
}

export function getSupabaseAnonKey(): string {
  if (typeof window === 'undefined') {
    return readServerPublicConfig().anonKey;
  }
  return readBrowserPublicConfig().anonKey;
}

export function assertSupabasePublicEnv(): {
  url: string;
  anonKey: string;
} {
  if (typeof window === 'undefined') {
    const cfg = assertServerPublicConfig();
    const override = (process.env.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
    return { url: override || cfg.supabaseUrl, anonKey: cfg.anonKey };
  }
  const cfg = readBrowserPublicConfig();
  if (!cfg.supabaseUrl || !cfg.anonKey) {
    throw new Error(
      'Missing browser public Supabase config (window.__AMADEUS_PUBLIC__). Ensure the root layout injected AMADEUS_PUBLIC_* at runtime.',
    );
  }
  return { url: cfg.supabaseUrl, anonKey: cfg.anonKey };
}
