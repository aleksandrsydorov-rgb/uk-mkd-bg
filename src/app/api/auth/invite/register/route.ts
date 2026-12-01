import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/admin';
import { normalizeEmail } from '@/lib/email';
import {
  ensureInviteAuthUser,
  InviteRegisterError,
  mapInviteExceptionMessage,
  previewPropertyInvite,
  type InviteRegisterErrorCode,
} from '@/lib/auth/inviteRegisterServer';
import { isOpaqueSupabaseSecretKey, resolveAuthAdminBearer } from '@/lib/auth/authAdminBearer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  token?: string;
  password?: string;
  /** Optional; if present must match invite email (anti-tamper). */
  email?: string | null;
};

function jsonError(
  code: InviteRegisterErrorCode,
  status: number,
  extra?: Record<string, unknown>
) {
  return NextResponse.json({ ok: false, error: code, ...extra }, { status });
}

function logInviteFailure(payload: Record<string, unknown>) {
  // Never log password, invite token, API keys, or JWTs.
  console.error('[invite/register]', JSON.stringify(payload));
}

/**
 * Create/confirm Auth user for a valid property invite without public signUp.
 * service_role stays on the server. Client then signInWithPassword + accept_property_invite.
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

  const keyKind = (() => {
    const k = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
    if (isOpaqueSupabaseSecretKey(k)) return 'sb_secret';
    if (k.startsWith('eyJ')) return 'legacy_jwt';
    return k ? 'other' : 'missing';
  })();

  // Preview with caller session if any; RPC is granted to anon for preview.
  const supabase = await createClient();
  const preview = await previewPropertyInvite(supabase, token);
  if (preview.errorCode === 'invite_accepted') {
    return jsonError('invite_accepted', 409);
  }
  if (preview.errorCode || !preview.data) {
    const code = preview.errorCode ?? 'invite_invalid';
    const status =
      code === 'invite_revoked' || code === 'invite_expired' || code === 'ownership_changed'
        ? 410
        : 400;
    logInviteFailure({ stage: 'preview', code, keyKind });
    return jsonError(code, status);
  }

  const inviteEmail = normalizeEmail(preview.data.email);
  const claimed = normalizeEmail(String(body.email ?? ''));
  if (claimed && claimed !== inviteEmail) {
    return jsonError('email_mismatch', 403);
  }

  try {
    const admin = createServiceRoleClient();
    // Re-check with service_role (same RPC) so we do not create Auth users for bad tokens
    // if anon preview somehow diverged.
    const svcPreview = await previewPropertyInvite(admin, token);
    if (svcPreview.errorCode || !svcPreview.data) {
      const code = svcPreview.errorCode ?? 'invite_invalid';
      logInviteFailure({ stage: 'preview_service', code, keyKind });
      return jsonError(code, 400);
    }
    if (normalizeEmail(svcPreview.data.email) !== inviteEmail) {
      return jsonError('email_mismatch', 403);
    }

    let bearerKind: string | null = null;
    try {
      bearerKind = resolveAuthAdminBearer().kind;
    } catch {
      bearerKind = null;
    }

    const ensured = await ensureInviteAuthUser(admin, inviteEmail, password);
    return NextResponse.json({
      ok: true,
      email: inviteEmail,
      created: ensured.created,
      existing_confirmed: Boolean(ensured.existingConfirmed),
      property_id: preview.data.property_id,
      apartment_number: preview.data.apartment_number,
    });
  } catch (err) {
    if (err instanceof InviteRegisterError) {
      logInviteFailure({ ...err.toSafeLog(), keyKind });
      const status =
        err.code === 'auth_admin_jwt_required' || err.code === 'auth_admin_unauthorized'
          ? 502
          : 400;
      return jsonError(err.code, status, { stage: err.stage });
    }
    const message = err instanceof Error ? err.message : String(err ?? '');
    const code = mapInviteExceptionMessage(message);
    logInviteFailure({
      stage: 'unknown',
      code,
      keyKind,
      // Safe: only length / class of message, not content that may include emails.
      messageClass: /bad_jwt/i.test(message)
        ? 'bad_jwt'
        : /signups?/i.test(message)
          ? 'signups'
          : 'other',
    });
    return jsonError(code, 400);
  }
}
