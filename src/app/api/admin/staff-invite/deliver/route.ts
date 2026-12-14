import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/admin';
import { deliverStaffInviteMail } from '@/lib/email/staffInviteMail';
import { normalizeEmail } from '@/lib/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  inviteId?: string;
  email?: string;
  staffName?: string;
  role?: string;
  inviteLink?: string;
  /** Preferred: server rebuilds public /auth/staff-invite URL from SITE_URL. */
  token?: string;
  expiresAt?: string | null;
};

/** Admin-only: enqueue staff invite via Email Core (same path as owner PB1) + worker kick. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: 'auth_required' }, { status: 401 });

  const { data: isAdmin, error: roleErr } = await supabase.rpc('has_staff_role', {
    p_role: 'администрация',
  });
  if (roleErr || !isAdmin) {
    return NextResponse.json({ ok: false, error: 'not_allowed' }, { status: 403 });
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  const inviteId = String(body.inviteId ?? '').trim();
  const email = normalizeEmail(String(body.email ?? ''));
  const token = String(body.token ?? '').trim();
  const inviteLink = String(body.inviteLink ?? '').trim();
  if (!inviteId || !email || (!token && !inviteLink)) {
    return NextResponse.json({ ok: false, error: 'missing_fields' }, { status: 400 });
  }

  // Service role: same as email/test-send — enqueue + provider send without user JWT limits.
  const admin = createServiceRoleClient();
  const result = await deliverStaffInviteMail(admin, {
    inviteId,
    toEmail: email,
    staffName: String(body.staffName ?? ''),
    role: String(body.role ?? ''),
    inviteLink: inviteLink || null,
    token: token || null,
    expiresAt: body.expiresAt ?? null,
  });

  // Never return invite tokens, filesystem paths, or provider secrets to the browser.
  return NextResponse.json({
    ok: result.delivery !== 'failed' && result.delivery !== 'copy_link',
    delivery: result.delivery,
    error: result.error ?? null,
    outbox_id: result.outbox_id ?? null,
    worker_sent: result.worker_sent ?? 0,
  });
}
