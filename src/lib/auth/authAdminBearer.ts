/**
 * Auth Admin (GoTrue) requires a signed JWT in Authorization: Bearer.
 * New opaque keys (`sb_secret_…`) are valid as `apikey` (and for REST via gateway),
 * but must not be sent as the Bearer token — GoTrue verifies JWT only.
 *
 * Production symptom: GET /auth/v1/admin/users → 200 with sb_secret,
 * POST createUser → 403 bad_jwt → invite register_failed, no auth.users row.
 */

import { createHmac } from 'node:crypto';

export function isOpaqueSupabaseSecretKey(key: string): boolean {
  return key.startsWith('sb_secret_');
}

export function isLegacyJwtApiKey(key: string): boolean {
  return key.startsWith('eyJ');
}

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8')
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/** Mint short-lived HS256 service_role JWT for GoTrue admin routes. */
export function mintServiceRoleJwt(
  jwtSecret: string,
  opts?: { expiresInSec?: number; iss?: string; ref?: string }
): string {
  const secret = jwtSecret.trim();
  if (!secret) throw new Error('jwt_secret_empty');
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.max(60, opts?.expiresInSec ?? 3600);
  const header = b64urlJson({ alg: 'HS256', typ: 'JWT' });
  const payload: Record<string, unknown> = {
    role: 'service_role',
    iss: (opts?.iss ?? 'supabase').trim() || 'supabase',
    iat: now,
    exp,
  };
  const ref = (opts?.ref ?? '').trim();
  if (ref) payload.ref = ref;
  const body = b64urlJson(payload);
  const data = `${header}.${body}`;
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export type AuthAdminBearerResolution =
  | { kind: 'legacy_jwt_key'; bearer: string }
  | { kind: 'explicit_service_role_jwt'; bearer: string }
  | { kind: 'minted_from_jwt_secret'; bearer: string }
  | { kind: 'opaque_passthrough'; bearer: string; warn: 'sb_secret_as_bearer' };

/**
 * Resolve Authorization Bearer for Auth Admin.
 * Never returns password/token secrets in logs — only `kind`.
 */
export function resolveAuthAdminBearer(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): AuthAdminBearerResolution {
  const apiKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SECRET_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
  }

  if (isLegacyJwtApiKey(apiKey)) {
    return { kind: 'legacy_jwt_key', bearer: apiKey };
  }

  const explicit = (env.SUPABASE_SERVICE_ROLE_JWT ?? '').trim();
  if (explicit && isLegacyJwtApiKey(explicit)) {
    return { kind: 'explicit_service_role_jwt', bearer: explicit };
  }

  const jwtSecret = (env.SUPABASE_JWT_SECRET ?? env.GOTRUE_JWT_SECRET ?? '').trim();
  if (jwtSecret && isOpaqueSupabaseSecretKey(apiKey)) {
    const ref =
      (env.SUPABASE_PROJECT_REF ?? '').trim() ||
      (() => {
        const url = (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
        try {
          const host = new URL(url).hostname;
          const m = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
          return m?.[1] ?? '';
        } catch {
          return '';
        }
      })();
    return {
      kind: 'minted_from_jwt_secret',
      bearer: mintServiceRoleJwt(jwtSecret, { ref: ref || undefined }),
    };
  }

  // Last resort: pass through (works for legacy JWT; fails Auth Admin mutations for sb_secret).
  return {
    kind: 'opaque_passthrough',
    bearer: apiKey,
    warn: 'sb_secret_as_bearer',
  };
}

/** Headers for direct Auth Admin fetch (createUser / listUsers / updateUser). */
export function authAdminRequestHeaders(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): { apikey: string; Authorization: string; bearerKind: AuthAdminBearerResolution['kind'] } {
  const apikey = (env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SECRET_KEY ?? '').trim();
  if (!apikey) throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
  const resolved = resolveAuthAdminBearer(env);
  return {
    apikey,
    Authorization: `Bearer ${resolved.bearer}`,
    bearerKind: resolved.kind,
  };
}
