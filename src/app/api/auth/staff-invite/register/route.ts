import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/admin';
import { normalizeEmail } from '@/lib/email';
import {
  ensureInviteAuthUser,
  InviteRegisterError,
  previewStaffInvite,
} from '@/lib/auth/staffInviteRegisterServer';
import type { InviteRegisterErrorCode } from '@/lib/auth/inviteRegisterServer';
import { isOpaqueSupabaseSecretKey } from '@/lib/auth/authAdminBearer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  token?: string;
  password?: string;
  email?: string | null;
};

function jsonError(code: InviteRegisterErrorCode, status: number) {
  return NextResponse.json({ ok: false, error: code }, { status });
}

/**
 * Create/confirm Auth user for a valid staff invite (no public signUp, no password to admin).
 * Client then signInWithPassword + accept_staff_invite(mark=true).
 */
export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return jsonError('invalid_json', 400);
  }

  const token = String(body.token ?? '').trim();
  const password = String(body.password ?? '');
  if (!token) return jsonError('token_required', 400);
  if (password.length < 8) return jsonError('password_short', 400);

  const supabase = await createClient();
  const preview = await previewStaffInvite(supabase, token);
  if (preview.errorCode === 'invite_accepted') return jsonError('invite_accepted', 409);
  if (preview.errorCode || !preview.data) {
    const code = preview.errorCode ?? 'invite_invalid';
    const status =
      code === 'invite_revoked' || code === 'invite_expired' ? 410 : 400;
    return jsonError(code, status);
  }

  const inviteEmail = normalizeEmail(preview.data.email);
  const claimed = normalizeEmail(String(body.email ?? ''));
  if (claimed && claimed !== inviteEmail) return jsonError('email_mismatch', 403);

  try {
    const admin = createServiceRoleClient();
    const ensured = await ensureInviteAuthUser(admin, inviteEmail, password);
    return NextResponse.json({
      ok: true,
      email: inviteEmail,
      role: preview.data.role,
      staff_id: preview.data.staff_id,
      created: ensured.created,
      // Existing owner/cabinet: password is NOT rewritten — client must sign in with current password.
      existing_confirmed: Boolean(ensured.existingConfirmed),
    });
  } catch (err) {
    if (err instanceof InviteRegisterError) {
      const status =
        err.code === 'auth_admin_unauthorized' || err.code === 'auth_admin_jwt_required'
          ? 503
          : 400;
      return jsonError(err.code, status);
    }
    return jsonError('register_failed', 500);
  }
}

void isOpaqueSupabaseSecretKey;
