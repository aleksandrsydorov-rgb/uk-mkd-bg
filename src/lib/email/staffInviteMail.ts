/**
 * Staff invite delivery: local mail sink (firstrun) + optional Email Core enqueue.
 * Never sends to real employee addresses from verification scripts (@e2e.local only in tests).
 */

import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enqueueTransactionalEmail } from '@/lib/emailCore';
import { isPublicInviteUrl } from '@/lib/publicAppUrl';
import { labelStaffRole } from '@/i18n/labels';

export type StaffInviteMailResult = {
  delivery: 'email_queued' | 'copy_link' | 'local_sink' | 'failed';
  localPath?: string;
  error?: string;
};

function localMailDir(): string {
  const dir = path.resolve('tmp-local-mail');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function renderStaffInviteEmailHtml(input: {
  staffName: string;
  roleLabel: string;
  inviteLink: string;
  expiresAt?: string | null;
}): string {
  const exp = input.expiresAt
    ? `<p style="color:#555;font-size:13px">Link expires: ${input.expiresAt}</p>`
    : '';
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.45;color:#111">
  <h1 style="font-size:20px">AMADEUS 11 — staff invitation</h1>
  <p>Hello ${escapeHtml(input.staffName || '')},</p>
  <p>You are invited as <strong>${escapeHtml(input.roleLabel)}</strong>.</p>
  <p>Set your password and open the workplace:</p>
  <p><a href="${escapeHtml(input.inviteLink)}" style="display:inline-block;padding:10px 16px;background:#0f766e;color:#fff;text-decoration:none;border-radius:8px">Accept invitation</a></p>
  <p style="font-size:12px;word-break:break-all">${escapeHtml(input.inviteLink)}</p>
  ${exp}
  <p style="color:#777;font-size:12px">If you did not expect this email, ignore it.</p>
</body></html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function deliverStaffInviteMail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  input: {
    inviteId: string;
    toEmail: string;
    staffName: string;
    role: string;
    inviteLink: string;
    expiresAt?: string | null;
    locale?: string;
  },
): Promise<StaffInviteMailResult> {
  const link = String(input.inviteLink ?? '').trim();
  const roleLabel = labelStaffRole(input.role, (k) => {
    const map: Record<string, string> = {
      'admin.roleAdmin': 'Complex administrator',
      'admin.roleAccountant': 'Accountant',
      'admin.roleEngineer': 'Engineer',
      'admin.roleCleaner': 'Cleaner',
      'admin.roleGardener': 'Gardener',
      'admin.roleGuard': 'Security',
      'admin.roleUnknown': input.role,
    };
    return map[k] ?? input.role;
  });
  const html = renderStaffInviteEmailHtml({
    staffName: input.staffName,
    roleLabel,
    inviteLink: link,
    expiresAt: input.expiresAt,
  });

  const safeEmail = input.toEmail.replace(/[^a-z0-9@._+-]/gi, '_');
  const localPath = path.join(localMailDir(), `staff-invite-${safeEmail}-${Date.now()}.html`);
  fs.writeFileSync(localPath, html, 'utf8');

  // Always record delivery badge for admin UI
  const publicOk = isPublicInviteUrl(link);
  let delivery: StaffInviteMailResult['delivery'] = publicOk ? 'email_queued' : 'local_sink';
  let err: string | undefined;

  if (publicOk) {
    try {
      await enqueueTransactionalEmail(supabase, {
        consumer: 'emailTest',
        toEmail: input.toEmail,
        templateKey: 'email_test',
        locale: (input.locale as 'ru' | 'en' | 'bg') || 'ru',
        context: { toEmail: input.toEmail, nonce: `staff_invite:${input.inviteId}` },
        payload: {
          subject: 'AMADEUS 11 staff invitation',
          body_html: html,
          invite_link: link,
          invite_id: input.inviteId,
          event_kind: 'staff_invite',
        },
      });
    } catch (e: unknown) {
      delivery = 'local_sink';
      err = e instanceof Error ? e.message.slice(0, 200) : 'enqueue_failed';
    }
  }

  try {
    await supabase.rpc('admin_set_staff_invite_delivery', {
      p_invite_id: input.inviteId,
      p_delivery_status: delivery === 'email_queued' ? 'email' : delivery === 'local_sink' ? 'local_sink' : 'copy_link',
      p_delivery_error: err ?? null,
    });
  } catch {
    /* ignore badge errors */
  }

  return { delivery, localPath, error: err };
}
