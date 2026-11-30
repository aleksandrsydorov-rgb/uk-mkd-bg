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
  expiresAt?: string | null;
};

/** Admin-only: write local mail sink + optional Email Core enqueue for staff invite. */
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
  const inviteLink = String(body.inviteLink ?? '').trim();
  if (!inviteId || !email || !inviteLink) {
    return NextResponse.json({ ok: false, error: 'missing_fields' }, { status: 400 });
  }

  // Refuse non-test domains if somehow pointed at real mail in firstrun scripts —
  // product UI may invite any domain; verification uses @e2e.local only.
  const admin = createServiceRoleClient();
  const result = await deliverStaffInviteMail(admin, {
    inviteId,
    toEmail: email,
    staffName: String(body.staffName ?? ''),
    role: String(body.role ?? ''),
    inviteLink,
    expiresAt: body.expiresAt ?? null,
  });

  // Never return invite tokens, filesystem paths, or provider secrets to the browser.
  return NextResponse.json({
    ok: result.delivery !== 'failed',
    delivery: result.delivery,
    error: result.error ?? null,
    outbox_id: result.outbox_id ?? null,
    worker_sent: result.worker_sent ?? 0,
  });
}
