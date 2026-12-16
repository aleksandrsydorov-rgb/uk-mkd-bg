/**
 * Staff invite delivery — same Email Core path as owner PB1 invites:
 * public link → enqueue staff_invite → outbox worker (cron retry if not sent now).
 * Local HTML sink is firstrun-only and must never block production enqueue.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enqueueTransactionalEmail, type EmailTemplateLocale } from '@/lib/emailCore';
import {
  buildStaffInviteAbsoluteUrl,
  isPublicInviteUrl,
} from '@/lib/publicAppUrl';
import { labelStaffRole } from '@/i18n/labels';
import { renderTransactionalEmail } from '@/lib/email/templates';
import { runOutboxWorker } from '@/lib/email/outboxWorker';

function allowLocalhostStaffInviteMail(): boolean {
  const raw = String(process.env.EMAIL_ALLOW_LOCALHOST_INVITES ?? '')
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

export type StaffInviteMailResult = {
  delivery: 'email_queued' | 'copy_link' | 'local_sink' | 'failed';
  localPath?: string;
  error?: string;
  outbox_id?: number | null;
  worker_sent?: number;
};

function tryWriteLocalSink(toEmail: string, html: string): string | undefined {
  try {
    const dir = path.resolve(
      /* turbopackIgnore: true */ process.env.EMAIL_LOCAL_SINK_DIR || 'tmp-local-mail',
    );
    fs.mkdirSync(dir, { recursive: true });
    const safeEmail = toEmail.replace(/[^a-z0-9@._+-]/gi, '_');
    const localPath = path.join(dir, `staff-invite-${safeEmail}-${Date.now()}.html`);
    fs.writeFileSync(localPath, html, 'utf8');
    return localPath;
  } catch {
    // Production containers may be read-only — never block Lettermint enqueue.
    return undefined;
  }
}

function staffRoleLabelForMail(role: string, locale: EmailTemplateLocale): string {
  const maps: Record<EmailTemplateLocale, Record<string, string>> = {
    ru: {
      'admin.roleAdmin': 'администратор комплекса',
      'admin.roleAccountant': 'бухгалтер',
      'admin.roleEngineer': 'инженер',
      'admin.roleCleaner': 'клининг',
      'admin.roleGardener': 'садовник',
      'admin.roleGuard': 'охрана',
      'admin.roleUnknown': role,
    },
    bg: {
      'admin.roleAdmin': 'администратор на комплекса',
      'admin.roleAccountant': 'счетоводител',
      'admin.roleEngineer': 'инженер',
      'admin.roleCleaner': 'клининг',
      'admin.roleGardener': 'градинар',
      'admin.roleGuard': 'охрана',
      'admin.roleUnknown': role,
    },
    en: {
      'admin.roleAdmin': 'complex administrator',
      'admin.roleAccountant': 'accountant',
      'admin.roleEngineer': 'engineer',
      'admin.roleCleaner': 'cleaner',
      'admin.roleGardener': 'gardener',
      'admin.roleGuard': 'security',
      'admin.roleUnknown': role,
    },
  };
  const map = maps[locale] ?? maps.bg;
  return labelStaffRole(role, (k) => map[k] ?? role);
}

function normalizeStaffInviteLocale(locale?: string | null): EmailTemplateLocale {
  const raw = String(locale ?? 'bg')
    .trim()
    .toLowerCase()
    .slice(0, 2);
  if (raw === 'ru' || raw === 'en' || raw === 'bg') return raw;
  return 'bg';
}

/** Prefer server SITE_URL rebuild from token; fall back to caller link if already public. */
export function resolveStaffInvitePublicLink(input: {
  inviteLink?: string | null;
  token?: string | null;
}): string | null {
  const token = String(input.token ?? '').trim();
  if (token) {
    try {
      const rebuilt = buildStaffInviteAbsoluteUrl(token);
      if (isPublicInviteUrl(rebuilt)) return rebuilt;
    } catch {
      /* missing SITE_URL in some test envs */
    }
  }
  const link = String(input.inviteLink ?? '').trim();
  if (link && isPublicInviteUrl(link)) return link;
  return null;
}

export async function deliverStaffInviteMail(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  input: {
    inviteId: string;
    toEmail: string;
    staffName: string;
    role: string;
    inviteLink?: string | null;
    /** Raw invite token — preferred so the server rebuilds a public SITE_URL link. */
    token?: string | null;
    expiresAt?: string | null;
    locale?: string;
    /** When true (default), attempt worker for the enqueued outbox id. */
    runWorker?: boolean;
  },
): Promise<StaffInviteMailResult> {
  const link = resolveStaffInvitePublicLink({
    inviteLink: input.inviteLink,
    token: input.token,
  });
  const mailLocale = normalizeStaffInviteLocale(input.locale);
  const roleLabel = staffRoleLabelForMail(input.role, mailLocale);
  const payload = {
    invite_link: link ?? '',
    recipient_name: String(input.staffName || '').trim() || '—',
    role_label: roleLabel,
    staff_name: String(input.staffName || '').trim(),
  };
  const rendered = renderTransactionalEmail({
    templateKey: 'staff_invite',
    locale: mailLocale,
    payload,
  });

  const localPath = tryWriteLocalSink(input.toEmail, rendered.html);

  if (!link) {
    try {
      await supabase.rpc('admin_set_staff_invite_delivery', {
        p_invite_id: input.inviteId,
        p_delivery_status: 'copy_link',
        p_delivery_error: 'invite_link_missing_or_non_public',
      });
    } catch {
      /* ignore badge errors */
    }
    return {
      delivery: 'copy_link',
      localPath,
      error: 'invite_link_missing_or_non_public',
      outbox_id: null,
      worker_sent: 0,
    };
  }

  let delivery: StaffInviteMailResult['delivery'] = 'email_queued';
  let err: string | undefined;
  let outboxId: number | null = null;
  let workerSent = 0;

  try {
    let resolvedLocale = mailLocale;
    if (!input.locale) {
      try {
        const { data: settings } = await supabase.rpc('admin_get_email_settings');
        const row =
          settings && typeof settings === 'object'
            ? (settings as { template_locale?: string | null })
            : null;
        resolvedLocale = normalizeStaffInviteLocale(row?.template_locale);
      } catch {
        /* keep mailLocale */
      }
    }

    // Same Email Core contract as owner PB1 invites (security_mandatory, pre-registration OK).
    const enqueue = await enqueueTransactionalEmail(supabase, {
      consumer: 'staffInvite',
      toEmail: input.toEmail,
      templateKey: 'staff_invite',
      eventKey: 'staff_invite',
      locale: resolvedLocale,
      context: {
        toEmail: input.toEmail,
        eventKey: 'staff_invite',
        entityId: input.inviteId,
        inviteId: input.inviteId,
        version: 'v1',
      },
      payload: {
        invite_id: input.inviteId,
        invite_link: link,
        recipient_name: payload.recipient_name,
        role_label: staffRoleLabelForMail(input.role, resolvedLocale),
        staff_name: payload.staff_name,
      },
    });

    outboxId = enqueue.outbox_id != null ? Number(enqueue.outbox_id) : null;
    const queuedOk = Boolean(enqueue.queued || enqueue.ok || outboxId);

    if (!queuedOk) {
      if (allowLocalhostStaffInviteMail() && localPath) {
        delivery = 'local_sink';
        err = enqueue.fallback_status || 'enqueue_blocked';
      } else {
        delivery = 'failed';
        err = enqueue.fallback_status || 'enqueue_blocked';
      }
    } else if (input.runWorker !== false && outboxId != null && Number.isFinite(outboxId)) {
      try {
        const worker = await runOutboxWorker({
          supabase,
          limit: 1,
          outboxIds: [outboxId],
        });
        workerSent = worker.sent;
        if (worker.sent >= 1) {
          delivery = 'email_queued';
          err = undefined;
        } else if (worker.skipped) {
          // Queued for cron/worker loop — same honesty as PB1 after enqueue.
          delivery = 'email_queued';
          err = worker.reason ?? 'awaiting_worker';
        } else if ((worker.failed ?? 0) > 0 || worker.last_send?.ok === false) {
          const providerCode = String(
            worker.last_send?.error_code ?? worker.last_send?.blocked_stage ?? 'provider_rejected',
          ).slice(0, 120);
          if (allowLocalhostStaffInviteMail() && localPath) {
            delivery = 'local_sink';
            err = providerCode;
          } else {
            // Keep outbox for cron retries — do not pretend the invite was never queued.
            delivery = 'email_queued';
            err = providerCode;
          }
        } else {
          delivery = 'email_queued';
          err = 'awaiting_worker';
        }
      } catch (workerErr: unknown) {
        delivery = 'email_queued';
        err =
          workerErr instanceof Error ? workerErr.message.slice(0, 200) : 'worker_failed';
      }
    }
  } catch (e: unknown) {
    if (allowLocalhostStaffInviteMail() && localPath) {
      delivery = 'local_sink';
      err = e instanceof Error ? e.message.slice(0, 200) : 'enqueue_failed';
    } else {
      delivery = 'failed';
      err = e instanceof Error ? e.message.slice(0, 200) : 'enqueue_failed';
    }
  }

  try {
    await supabase.rpc('admin_set_staff_invite_delivery', {
      p_invite_id: input.inviteId,
      p_delivery_status:
        delivery === 'email_queued' ? 'email' : delivery === 'failed' ? 'failed' : 'local_sink',
      p_delivery_error: err ?? null,
    });
  } catch {
    /* ignore badge errors */
  }

  return {
    delivery,
    localPath,
    error: err,
    outbox_id: outboxId,
    worker_sent: workerSent,
  };
}
