/**
 * Per-complex public configuration resolved at process/request runtime.
 *
 * Universal Docker images must NOT bake a specific Supabase project into the
 * client bundle. Prefer AMADEUS_PUBLIC_* (set at container start). NEXT_PUBLIC_*
 * remain as local-dev fallbacks only.
 *
 * Never put service_role, DB password, or mail tokens here.
 */

export type AmadeusPublicConfig = {
  supabaseUrl: string;
  anonKey: string;
  siteUrl: string;
};

declare global {
  interface Window {
    __AMADEUS_PUBLIC__?: AmadeusPublicConfig;
  }
}

function trimUrl(v: string | undefined | null): string {
  return String(v ?? '')
    .trim()
    .replace(/\/$/, '');
}

function trimKey(v: string | undefined | null): string {
  return String(v ?? '').trim();
}

/** Server / Node: read env at call time (Compose runtime). */
export function readServerPublicConfig(): AmadeusPublicConfig {
  const supabaseUrl = trimUrl(
    process.env.AMADEUS_PUBLIC_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.SUPABASE_URL,
  );
  const anonKey = trimKey(
    process.env.AMADEUS_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const siteUrl = trimUrl(
    process.env.AMADEUS_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL,
  );
  return { supabaseUrl, anonKey, siteUrl };
}

export function assertServerPublicConfig(): AmadeusPublicConfig {
  const cfg = readServerPublicConfig();
  if (!cfg.supabaseUrl || !cfg.anonKey) {
    throw new Error(
      'Missing public Supabase config: set AMADEUS_PUBLIC_SUPABASE_URL and AMADEUS_PUBLIC_SUPABASE_ANON_KEY at container start',
    );
  }
  return cfg;
}

/** Browser: prefer injected window.__AMADEUS_PUBLIC__ from root layout. */
export function readBrowserPublicConfig(): AmadeusPublicConfig {
  if (typeof window !== 'undefined' && window.__AMADEUS_PUBLIC__) {
    const c = window.__AMADEUS_PUBLIC__;
    return {
      supabaseUrl: trimUrl(c.supabaseUrl),
      anonKey: trimKey(c.anonKey),
      siteUrl: trimUrl(c.siteUrl),
    };
  }
  // SSR of client components still runs on server first.
  return readServerPublicConfig();
}

export function publicConfigInlineScript(cfg: AmadeusPublicConfig): string {
  // JSON.stringify escapes </script> etc. for safe inline embedding.
  return `window.__AMADEUS_PUBLIC__=${JSON.stringify(cfg)};`;
}
