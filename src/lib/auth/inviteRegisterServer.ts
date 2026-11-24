/**
 * Server-only invite registration helpers (service_role Auth admin).
 * Never import from client components.
 */

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { normalizeEmail } from '@/lib/email';
import { isAlreadyRegisteredAuthError } from '@/lib/auth/emailConfirmation';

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
  | 'signups_disabled_misconfig';

export function mapInviteExceptionMessage(message: string): InviteRegisterErrorCode {
  const m = String(message ?? '');
  if (/signups?\s+not\s+allowed/i.test(m)) return 'signups_disabled_misconfig';
  if (/mismatch/i.test(m)) return 'email_mismatch';
  if (/ownership changed|not a current Book owner/i.test(m)) return 'ownership_changed';
  if (/revoked/i.test(m)) return 'invite_revoked';
  if (/expired/i.test(m)) return 'invite_expired';
  if (/invalid token|token required/i.test(m)) return 'invite_invalid';
  if (/already_accepted|already accepted/i.test(m)) return 'invite_accepted';
  if (/authentication required/i.test(m)) return 'auth_required';
  return 'register_failed';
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

export async function findAuthUserByEmail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  email: string
): Promise<User | null> {
  const target = normalizeEmail(email);
  for (let page = 1; page <= 40; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = (data.users ?? []).find((u) => normalizeEmail(u.email ?? '') === target);
    if (hit) return hit;
    if ((data.users ?? []).length < 200) break;
  }
  return null;
}

/**
 * Ensure Auth user exists and email is confirmed — without public signUp.
 * Existing confirmed users: password unchanged (client must sign in).
 * Existing unconfirmed: confirm + set password from invite form.
 */
export async function ensureInviteAuthUser(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  email: string,
  password: string
): Promise<{ created: boolean; userId: string }> {
  const createRes = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { source: 'property_invite' },
  });

  if (!createRes.error && createRes.data.user?.id) {
    return { created: true, userId: createRes.data.user.id };
  }

  const msg = createRes.error?.message ?? '';
  if (!isAlreadyRegisteredAuthError(msg)) {
    throw createRes.error ?? new Error(msg || 'createUser failed');
  }

  const existing = await findAuthUserByEmail(admin, email);
  if (!existing?.id) {
    throw new Error('invite register: existing user not found after duplicate create');
  }

  if (!existing.email_confirmed_at) {
    const { error: updErr } = await admin.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
    });
    if (updErr) throw updErr;
  }

  return { created: false, userId: existing.id };
}
