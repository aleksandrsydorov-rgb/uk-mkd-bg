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
  /**
   * Auth cookie name shared by browser + server/proxy.
   * Must stay tied to the *canonical* (unadapted) Supabase URL so LAN
   * same-origin `/supabase-api` rewrite does not rename cookies vs Node.
   */
  cookieStorageKey: string;
  /**
   * Per-complex portal landing (paid design). Runtime only — not baked into
   * the universal image. Unset/false → bare login; true + theme id → pack UI.
   */
  portalLanding?: boolean;
  portalLandingTheme?: string;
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

function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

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

/**
 * Local/LAN stands bake Auth as 127.0.0.1:55021. Remote browsers must not call
 * that loopback. When the configured Supabase URL is local, expose Auth/REST
 * via same-origin `/supabase-api` (Next rewrite → 127.0.0.1:55021) so only the
 * app port (e.g. 3078) needs to be reachable on the LAN.
 * Cloud / non-local Supabase URLs are left unchanged.
 */
export function adaptPublicConfigForRequestHost(
  cfg: AmadeusPublicConfig,
  requestHostHeader: string | null | undefined,
  protoHeader?: string | null,
): AmadeusPublicConfig {
  // Preserve canonical cookie key even when supabaseUrl is rewritten for LAN.
  const cookieStorageKey =
    cfg.cookieStorageKey || authCookieStorageKeyFromPublicUrl(cfg.supabaseUrl);

  const rawHost = String(requestHostHeader ?? '')
    .split(',')[0]
    .trim();
  if (!rawHost) {
    return { ...cfg, cookieStorageKey };
  }

  let apiIsLocal = false;
  try {
    apiIsLocal = isLoopbackHost(new URL(cfg.supabaseUrl).hostname);
  } catch {
    return { ...cfg, cookieStorageKey };
  }
  if (!apiIsLocal) {
    return { ...cfg, cookieStorageKey };
  }

  // Same-machine loopback browsers keep the real Auth URL (first-boot / local tools).
  // Only rewrite for remote LAN hosts that cannot reach 127.0.0.1 on the server.
  const requestHostOnly = rawHost.replace(/^\[|\]$/g, '').split(':')[0];
  if (isLoopbackHost(requestHostOnly)) {
    return { ...cfg, cookieStorageKey };
  }

  const proto = String(protoHeader ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const scheme = proto === 'https' ? 'https' : 'http';
  const siteUrl = trimUrl(`${scheme}://${rawHost}`);

  return {
    supabaseUrl: trimUrl(`${siteUrl}/supabase-api`),
    anonKey: cfg.anonKey,
    siteUrl,
    cookieStorageKey,
    portalLanding: cfg.portalLanding,
    portalLandingTheme: cfg.portalLandingTheme,
  };
}

function readPortalLandingFlag(): boolean {
  const v = String(
    process.env.AMADEUS_PUBLIC_PORTAL_LANDING || process.env.NEXT_PUBLIC_PORTAL_LANDING || '',
  )
    .trim()
    .toLowerCase();
  return v === '1' || v === 'true' || v === 'on' || v === 'yes';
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
  const portalLanding = readPortalLandingFlag();
  const portalLandingTheme = trimKey(
    process.env.AMADEUS_PUBLIC_PORTAL_LANDING_THEME ||
      process.env.NEXT_PUBLIC_PORTAL_LANDING_THEME ||
      (portalLanding ? 'amadeus11' : ''),
  );
  return {
    supabaseUrl,
    anonKey,
    siteUrl,
    cookieStorageKey: authCookieStorageKeyFromPublicUrl(supabaseUrl),
    portalLanding,
    portalLandingTheme: portalLanding ? portalLandingTheme || 'amadeus11' : '',
  };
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
    const supabaseUrl = trimUrl(c.supabaseUrl);
    return {
      supabaseUrl,
      anonKey: trimKey(c.anonKey),
      siteUrl: trimUrl(c.siteUrl),
      cookieStorageKey:
        trimKey(c.cookieStorageKey) || authCookieStorageKeyFromPublicUrl(supabaseUrl),
      portalLanding: Boolean(c.portalLanding),
      portalLandingTheme: trimKey(c.portalLandingTheme),
    };
  }
  // SSR of client components still runs on server first.
  return readServerPublicConfig();
}

export function publicConfigInlineScript(cfg: AmadeusPublicConfig): string {
  // JSON.stringify escapes </script> etc. for safe inline embedding.
  return `window.__AMADEUS_PUBLIC__=${JSON.stringify(cfg)};`;
}
