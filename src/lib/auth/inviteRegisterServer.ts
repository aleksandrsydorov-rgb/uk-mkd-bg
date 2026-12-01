/**
 * Server-only invite registration helpers (service_role Auth admin).
 * Never import from client components.
 */

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { normalizeEmail } from '@/lib/email';
import { isAlreadyRegisteredAuthError } from '@/lib/auth/emailConfirmation';
import {
  authAdminRequestHeaders,
  isOpaqueSupabaseSecretKey,
  type AuthAdminBearerResolution,
} from '@/lib/auth/authAdminBearer';

export type InvitePreview = {
  email: string;
  property_id: number;
  apartment_number: string | null;
  already_accepted?: boolean;
  status?: string;
};

export type InviteRegisterErrorCode =
  | 'invalid_json'
  | 'token_required'
  | 'password_short'
  | 'password_mismatch'
  | 'email_mismatch'
  | 'invite_invalid'
  | 'invite_revoked'
  | 'invite_expired'
  | 'invite_accepted'
  | 'ownership_changed'
  | 'auth_required'
  | 'register_failed'
  | 'signups_disabled_misconfig'
  | 'auth_admin_unauthorized'
  | 'auth_admin_jwt_required'
  | 'auth_create_failed'
  | 'auth_update_failed'
  | 'auth_lookup_failed';

export type InviteRegisterStage =
  | 'preview'
  | 'auth_create_user'
  | 'auth_lookup_existing'
  | 'auth_update_existing'
  | 'done';

export type InviteRegisterFailure = {
  code: InviteRegisterErrorCode;
  stage: InviteRegisterStage;
  authStatus?: number | null;
  authErrorCode?: string | null;
  bearerKind?: AuthAdminBearerResolution['kind'] | null;
};

export class InviteRegisterError extends Error {
  readonly code: InviteRegisterErrorCode;
  readonly stage: InviteRegisterStage;
  readonly authStatus: number | null;
  readonly authErrorCode: string | null;
  readonly bearerKind: AuthAdminBearerResolution['kind'] | null;

  constructor(failure: InviteRegisterFailure, message?: string) {
    super(message ?? failure.code);
    this.name = 'InviteRegisterError';
    this.code = failure.code;
    this.stage = failure.stage;
    this.authStatus = failure.authStatus ?? null;
    this.authErrorCode = failure.authErrorCode ?? null;
    this.bearerKind = failure.bearerKind ?? null;
  }

  toSafeLog(): Record<string, unknown> {
    return {
      code: this.code,
      stage: this.stage,
      authStatus: this.authStatus,
      authErrorCode: this.authErrorCode,
      bearerKind: this.bearerKind,
    };
  }
}

export function mapInviteExceptionMessage(message: string): InviteRegisterErrorCode {
  const m = String(message ?? '');
  if (/signups?\s+not\s+allowed/i.test(m)) return 'signups_disabled_misconfig';
  if (/bad_jwt|invalid jwt|invalid token|malformed/i.test(m)) return 'auth_admin_unauthorized';
  if (/jwt_required|jwt_secret|service_role_jwt/i.test(m)) return 'auth_admin_jwt_required';
  if (/mismatch/i.test(m)) return 'email_mismatch';
  if (/ownership changed|not a current Book owner/i.test(m)) return 'ownership_changed';
  if (/revoked/i.test(m)) return 'invite_revoked';
  if (/expired/i.test(m)) return 'invite_expired';
  if (/invalid token|token required/i.test(m)) return 'invite_invalid';
  if (/already_accepted|already accepted/i.test(m)) return 'invite_accepted';
  if (/authentication required/i.test(m)) return 'auth_required';
  return 'register_failed';
}

export function mapAuthAdminHttpFailure(
  stage: InviteRegisterStage,
  status: number,
  body: { error_code?: string; msg?: string; message?: string; code?: string | number } | null,
  bearerKind: AuthAdminBearerResolution['kind'] | null
): InviteRegisterError {
  const authErrorCode = String(body?.error_code ?? body?.code ?? '').trim() || null;
  const msg = String(body?.msg ?? body?.message ?? '').trim();
  let code: InviteRegisterErrorCode = 'auth_create_failed';
  if (stage === 'auth_update_existing') code = 'auth_update_failed';
  if (stage === 'auth_lookup_existing') code = 'auth_lookup_failed';

  if (
    status === 401 ||
    status === 403 ||
    /bad_jwt|invalid.?jwt|no_authorization/i.test(`${authErrorCode} ${msg}`)
  ) {
    const apiKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
    if (isOpaqueSupabaseSecretKey(apiKey) && bearerKind === 'opaque_passthrough') {
      code = 'auth_admin_jwt_required';
    } else {
      code = 'auth_admin_unauthorized';
    }
  } else if (/signups?\s+not\s+allowed/i.test(msg)) {
    code = 'signups_disabled_misconfig';
  } else if (isAlreadyRegisteredAuthError(msg) || /email_exists|user_already/i.test(`${authErrorCode}`)) {
    // Caller may treat as duplicate; still classify.
    code = 'register_failed';
  }

  return new InviteRegisterError(
    { code, stage, authStatus: status, authErrorCode, bearerKind },
    msg || code
  );
}

/** Preview invite without marking accepted (anon-capable RPC). */
export async function previewPropertyInvite(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  token: string
): Promise<{ data: InvitePreview | null; errorCode: InviteRegisterErrorCode | null }> {
  const { data, error } = await supabase.rpc('accept_property_invite', {
    p_token: token,
    p_mark_accepted: false,
  });
  if (error) {
    return { data: null, errorCode: mapInviteExceptionMessage(error.message) };
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(String(row.email ?? ''));
  if (!email) {
    return { data: null, errorCode: 'invite_invalid' };
  }
  if (row.already_accepted === true) {
    return {
      data: {
        email,
        property_id: Number(row.property_id ?? 0),
        apartment_number: row.apartment_number != null ? String(row.apartment_number) : null,
        already_accepted: true,
        status: String(row.status ?? 'accepted'),
      },
      errorCode: 'invite_accepted',
    };
  }
  return {
    data: {
      email,
      property_id: Number(row.property_id ?? 0),
      apartment_number: row.apartment_number != null ? String(row.apartment_number) : null,
      already_accepted: false,
      status: String(row.status ?? 'pending'),
    },
    errorCode: null,
  };
}

function authBaseUrl(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string {
  const url = (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  if (!url) throw new InviteRegisterError({ code: 'register_failed', stage: 'auth_create_user' });
  return `${url}/auth/v1`;
}

type AuthUserRow = {
  id?: string;
  email?: string | null;
  email_confirmed_at?: string | null;
};

async function authAdminFetchJson(
  method: string,
  path: string,
  body: unknown | undefined,
  stage: InviteRegisterStage,
  env: Record<string, string | undefined>
): Promise<{ status: number; json: Record<string, unknown> | null; bearerKind: AuthAdminBearerResolution['kind'] }> {
  const headers = authAdminRequestHeaders(env);
  const res = await fetch(`${authBaseUrl(env)}${path}`, {
    method,
    headers: {
      apikey: headers.apikey,
      Authorization: headers.Authorization,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { message: text.slice(0, 200) };
    }
  }
  return { status: res.status, json, bearerKind: headers.bearerKind };
}

export async function findAuthUserByEmail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _admin: SupabaseClient<any>,
  email: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): Promise<User | null> {
  const target = normalizeEmail(email);
  for (let page = 1; page <= 40; page += 1) {
    const { status, json, bearerKind } = await authAdminFetchJson(
      'GET',
      `/admin/users?page=${page}&per_page=200`,
      undefined,
      'auth_lookup_existing',
      env
    );
    if (status < 200 || status >= 300) {
      throw mapAuthAdminHttpFailure(
        'auth_lookup_existing',
        status,
        json as { error_code?: string; msg?: string; message?: string; code?: string | number } | null,
        bearerKind
      );
    }
    const users = (json?.users as AuthUserRow[] | undefined) ?? [];
    const hit = users.find((u) => normalizeEmail(u.email ?? '') === target);
    if (hit?.id) {
      return {
        id: hit.id,
        email: hit.email ?? target,
        email_confirmed_at: hit.email_confirmed_at ?? undefined,
      } as User;
    }
    if (users.length < 200) break;
  }
  return null;
}

/**
 * Ensure Auth user exists and email is confirmed — without public signUp.
 * Existing confirmed users: password unchanged (client must sign in).
 * Existing unconfirmed: confirm + set password from invite form.
 *
 * Uses Auth Admin HTTP with a real JWT Bearer when SUPABASE_SERVICE_ROLE_KEY is sb_secret.
 */
export async function ensureInviteAuthUser(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  email: string,
  password: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): Promise<{
  created: boolean;
  userId: string;
  bearerKind: AuthAdminBearerResolution['kind'];
  existingConfirmed?: boolean;
}> {
  const { status, json, bearerKind } = await authAdminFetchJson(
    'POST',
    '/admin/users',
    {
      email,
      password,
      email_confirm: true,
      user_metadata: { source: 'property_invite' },
    },
    'auth_create_user',
    env
  );

  if (status >= 200 && status < 300 && json && typeof json.id === 'string') {
    return { created: true, userId: json.id, bearerKind, existingConfirmed: false };
  }

  const msg = String(json?.msg ?? json?.message ?? json?.error_code ?? '');
  const errorCode = String(json?.error_code ?? json?.code ?? '');

  if (!isAlreadyRegisteredAuthError(msg) && !/email_exists|user_already|already/i.test(`${errorCode} ${msg}`)) {
    throw mapAuthAdminHttpFailure(
      'auth_create_user',
      status,
      json as { error_code?: string; msg?: string; message?: string; code?: string | number } | null,
      bearerKind
    );
  }

  const existing = await findAuthUserByEmail(admin, email, env);
  if (!existing?.id) {
    throw new InviteRegisterError({
      code: 'auth_lookup_failed',
      stage: 'auth_lookup_existing',
      authStatus: status,
      authErrorCode: errorCode || null,
      bearerKind,
    });
  }

  if (!existing.email_confirmed_at) {
    const upd = await authAdminFetchJson(
      'PUT',
      `/admin/users/${existing.id}`,
      { password, email_confirm: true },
      'auth_update_existing',
      env
    );
    if (upd.status < 200 || upd.status >= 300) {
      throw mapAuthAdminHttpFailure(
        'auth_update_existing',
        upd.status,
        upd.json as { error_code?: string; msg?: string; message?: string; code?: string | number } | null,
        upd.bearerKind
      );
    }
    return { created: false, userId: existing.id, bearerKind, existingConfirmed: false };
  }

  // Confirmed account already exists — do not overwrite their password.
  // Client should sign in with the current password (or an active session) and accept the invite
  // to merge the new apartment into the existing cabinet.
  return {
    created: false,
    userId: existing.id,
    bearerKind,
    existingConfirmed: true,
  };
}
