/**
 * Resolve Supabase URL/anon key for server vs browser.
 *
 * Universal images: public values come from AMADEUS_PUBLIC_* at container
 * start (injected into the browser via window.__AMADEUS_PUBLIC__). Do not rely
 * on build-time NEXT_PUBLIC_* for a specific complex.
 *
 * When SUPABASE_URL differs from AMADEUS_PUBLIC_SUPABASE_URL (e.g. container
 * uses host.docker.internal while the browser uses 127.0.0.1), auth cookies
 * must still use the public hostname — otherwise API routes get auth_required.
 */

import {
  assertServerPublicConfig,
  readBrowserPublicConfig,
  readServerPublicConfig,
} from '@/lib/runtimePublicConfig';

/** Matches @supabase/supabase-js default storage key from a public URL hostname. */
export function authCookieStorageKeyFromPublicUrl(publicUrl: string): string {
  let host = 'localhost';
  try {
    host = new URL(publicUrl).hostname || host;
  } catch {
    /* keep default */
  }
  return `sb-${host.split('.')[0]}-auth-token`;
}

/** Browser-facing public URL (cookie / client). */
export function getSupabaseBrowserUrl(): string {
  if (typeof window === 'undefined') {
    return readServerPublicConfig().supabaseUrl;
  }
  return readBrowserPublicConfig().supabaseUrl;
}

/** Server-reachable URL (may be host.docker.internal). */
export function getSupabaseServerReachableUrl(): string {
  const override = (process.env.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  if (override) return override;
  return getSupabaseBrowserUrl();
}

export function getSupabasePublicUrl(): string {
  // Prefer reachable override on the server for outbound Auth/REST calls.
  if (typeof window === 'undefined') {
    return getSupabaseServerReachableUrl();
  }
  return getSupabaseBrowserUrl();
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
  /** Cookie storage key aligned with the browser public URL. */
  cookieStorageKey: string;
} {
  if (typeof window === 'undefined') {
    const cfg = assertServerPublicConfig();
    const reach = getSupabaseServerReachableUrl();
    return {
      url: reach || cfg.supabaseUrl,
      anonKey: cfg.anonKey,
      cookieStorageKey: authCookieStorageKeyFromPublicUrl(cfg.supabaseUrl || reach),
    };
  }
  const cfg = readBrowserPublicConfig();
  if (!cfg.supabaseUrl || !cfg.anonKey) {
    throw new Error(
      'Missing browser public Supabase config (window.__AMADEUS_PUBLIC__). Ensure the root layout injected AMADEUS_PUBLIC_* at runtime.',
    );
  }
  return {
    url: cfg.supabaseUrl,
    anonKey: cfg.anonKey,
    cookieStorageKey: authCookieStorageKeyFromPublicUrl(cfg.supabaseUrl),
  };
}
