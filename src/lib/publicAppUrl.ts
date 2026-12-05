/**
 * Canonical public origin for this installation (one complex = one deploy).
 *
 * Prefer AMADEUS_PUBLIC_SITE_URL at container runtime (universal image).
 * NEXT_PUBLIC_SITE_URL / NEXT_PUBLIC_APP_URL remain local-dev fallbacks.
 */

import { readBrowserPublicConfig, readServerPublicConfig } from '@/lib/runtimePublicConfig';

type EnvProbe = Record<string, string | undefined>;

const INLINE_VERCEL_ENV = process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV;
const INLINE_VERCEL_URL = process.env.NEXT_PUBLIC_VERCEL_URL ?? process.env.VERCEL_URL;

export function isLocalhostOrigin(origin: string): boolean {
  try {
    const u = new URL(origin.includes('://') ? origin : `http://${origin}`);
    return (
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname === '[::1]' ||
      u.hostname.endsWith('.localhost')
    );
  } catch {
    return false;
  }
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function parseSiteUrl(raw: string | undefined | null): string | null {
  const t = (raw ?? '').trim();
  if (!t) return null;
  try {
    const withProtocol = t.includes('://') ? t : `https://${t}`;
    const u = new URL(withProtocol);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return stripTrailingSlash(u.origin);
  } catch {
    return null;
  }
}

function runtimeSiteUrl(): string {
  if (typeof window === 'undefined') {
    return readServerPublicConfig().siteUrl;
  }
  return readBrowserPublicConfig().siteUrl;
}

function resolveEnv(override?: EnvProbe): EnvProbe {
  /**
   * When the caller passes an explicit env probe (tests, invite builders with
   * installation overrides), that probe is authoritative for site URL keys.
   * Do not seed NEXT_PUBLIC_SITE_URL / APP_URL from process/runtime first —
   * otherwise a local stand SITE_URL (e.g. http://127.0.0.1:3078) shadows
   * an intentional APP_URL-only override and skips the production missing-URL
   * guard.
   */
  if (override) {
    return {
      NEXT_PUBLIC_VERCEL_ENV: INLINE_VERCEL_ENV,
      VERCEL_ENV: INLINE_VERCEL_ENV,
      NEXT_PUBLIC_VERCEL_URL: INLINE_VERCEL_URL,
      VERCEL_URL: INLINE_VERCEL_URL,
      ...override,
    };
  }
  const site = runtimeSiteUrl();
  return {
    NEXT_PUBLIC_SITE_URL: site || undefined,
    NEXT_PUBLIC_APP_URL: site || undefined,
    NEXT_PUBLIC_VERCEL_ENV: INLINE_VERCEL_ENV,
    VERCEL_ENV: INLINE_VERCEL_ENV,
    NEXT_PUBLIC_VERCEL_URL: INLINE_VERCEL_URL,
    VERCEL_URL: INLINE_VERCEL_URL,
  };
}

function isProductionDeploy(env: EnvProbe): boolean {
  const v = (env.NEXT_PUBLIC_VERCEL_ENV ?? env.VERCEL_ENV ?? '').trim().toLowerCase();
  return v === 'production';
}

/**
 * Resolve the public app origin for invite links and Auth emailRedirectTo.
 *
 * Priority:
 * 1. NEXT_PUBLIC_SITE_URL / NEXT_PUBLIC_APP_URL (installation config)
 * 2. Explicit browserOrigin argument
 * 3. window.location.origin in the browser (so production admin UI does not
 *    fall back to localhost:3000 when SITE_URL was not inlined)
 * 4. https://VERCEL_URL for preview deploys without SITE_URL
 * 5. http://localhost:3000 (dev only — never enqueue invite mail with this)
 */
export function getPublicAppOrigin(
  envOverride?: EnvProbe,
  browserOrigin?: string | null
): string {
  const env = resolveEnv(envOverride);
  const configured =
    parseSiteUrl(env.NEXT_PUBLIC_SITE_URL) ?? parseSiteUrl(env.NEXT_PUBLIC_APP_URL);
  if (configured) {
    return configured;
  }

  if (isProductionDeploy(env)) {
    throw new Error(
      'Missing AMADEUS_PUBLIC_SITE_URL (or NEXT_PUBLIC_SITE_URL) for production invite/auth links',
    );
  }

  const browserArg = (browserOrigin ?? '').trim();
  if (browserArg) {
    const parsed = parseSiteUrl(browserArg);
    if (parsed) return parsed;
  }

  if (typeof window !== 'undefined') {
    try {
      const winOrigin = String(window.location?.origin ?? '').trim();
      if (winOrigin) return stripTrailingSlash(winOrigin);
    } catch {
      /* ignore */
    }
  }

  const vercelHost = (env.NEXT_PUBLIC_VERCEL_URL ?? env.VERCEL_URL ?? '')
    .trim()
    .replace(/^https?:\/\//, '');
  if (vercelHost) {
    return `https://${vercelHost.split('/')[0]}`;
  }

  return 'http://localhost:3000';
}

function allowLocalhostInvitesFromEnv(env?: EnvProbe): boolean {
  // Explicit probe wins (including empty string = deny); otherwise process.env.
  const raw = String(
    env && Object.prototype.hasOwnProperty.call(env, 'EMAIL_ALLOW_LOCALHOST_INVITES')
      ? env.EMAIL_ALLOW_LOCALHOST_INVITES
      : (process.env.EMAIL_ALLOW_LOCALHOST_INVITES ?? ''),
  )
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

/** True when an invite absolute URL is safe to put in outbound email. */
export function isPublicInviteUrl(url: string, envOverride?: EnvProbe): boolean {
  const raw = String(url ?? '').trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const env = resolveEnv(envOverride);
    // Never allow localhost/private invite links on a production deploy flag,
    // even if EMAIL_ALLOW_LOCALHOST_INVITES leaked from a local stand .env.
    if (isLocalhostOrigin(u.origin) && isProductionDeploy(env)) return false;
    const localOk = allowLocalhostInvitesFromEnv(envOverride);
    if (isLocalhostOrigin(u.origin) && !localOk) return false;
    // Owner PB1 or staff workplace invite routes — never a bare login page.
    const path = u.pathname;
    const isOwnerInvite = path.includes('/auth/invite') && !path.includes('/auth/staff-invite');
    const isStaffInvite = path.includes('/auth/staff-invite');
    if (!isOwnerInvite && !isStaffInvite) return false;
    if (!u.searchParams.get('token')) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildAbsoluteAppUrl(
  path: string,
  envOverride?: EnvProbe,
  browserOrigin?: string | null
): string {
  const origin = getPublicAppOrigin(envOverride, browserOrigin);
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${p}`;
}

export function buildInviteAbsoluteUrl(
  inviteToken: string,
  envOverride?: EnvProbe,
  browserOrigin?: string | null
): string {
  const token = encodeURIComponent(inviteToken);
  return buildAbsoluteAppUrl(`/auth/invite?token=${token}`, envOverride, browserOrigin);
}

export function buildStaffInviteAbsoluteUrl(
  inviteToken: string,
  envOverride?: EnvProbe,
  browserOrigin?: string | null
): string {
  const token = encodeURIComponent(inviteToken);
  return buildAbsoluteAppUrl(`/auth/staff-invite?token=${token}`, envOverride, browserOrigin);
}

/** True when an absolute URL is unsafe to send (localhost / private / empty). */
export function isNonPublicInviteUrl(url: string, envOverride?: EnvProbe): boolean {
  return !isPublicInviteUrl(url, envOverride);
}
