/** Staff workplace invite helpers (UX + delivery). Server ACL is RPC. */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { buildStaffInviteAbsoluteUrl, isPublicInviteUrl } from '@/lib/publicAppUrl';

export type StaffActivationStatus = 'active' | 'pending_activation' | 'inactive';

export type StaffInviteCreateResult = {
  invite_id: string;
  staff_id: number;
  email: string;
  role: string;
  token: string;
  expires_at: string;
  invite_link: string;
  delivery: 'email_queued' | 'copy_link' | 'failed';
  delivery_error?: string | null;
};

export function labelStaffActivationStatus(
  status: string | null | undefined,
  t: (key: string) => string,
): string {
  if (status === 'active') return t('admin.staffStatusActive');
  if (status === 'pending_activation') return t('admin.staffStatusPendingInvite');
  return t('admin.staffStatusInactive');
}

export async function createStaffInvite(
  supabase: SupabaseClient<Database>,
  staffId: number,
  opts?: { browserOrigin?: string | null; ttlHours?: number },
): Promise<StaffInviteCreateResult> {
  const { data, error } = await supabase.rpc('admin_create_staff_invite', {
    p_staff_id: staffId,
    p_ttl_hours: opts?.ttlHours ?? 72,
  });
  if (error) throw error;
  const row = data as unknown as {
    invite_id: string;
    staff_id: number;
    email: string;
    role: string;
    token: string;
    expires_at: string;
  };
  const inviteLink = buildStaffInviteAbsoluteUrl(row.token, undefined, opts?.browserOrigin ?? null);
  return {
    ...row,
    invite_link: inviteLink,
    delivery: isPublicInviteUrl(inviteLink) ? 'email_queued' : 'copy_link',
  };
}

export async function resendStaffInvite(
  supabase: SupabaseClient<Database>,
  staffId: number,
  opts?: { browserOrigin?: string | null },
): Promise<StaffInviteCreateResult> {
  const { data, error } = await supabase.rpc('admin_resend_staff_invite', {
    p_staff_id: staffId,
  });
  if (error) throw error;
  const row = data as unknown as {
    invite_id: string;
    staff_id: number;
    email: string;
    role: string;
    token: string;
    expires_at: string;
  };
  const inviteLink = buildStaffInviteAbsoluteUrl(row.token, undefined, opts?.browserOrigin ?? null);
  return {
    ...row,
    invite_link: inviteLink,
    delivery: isPublicInviteUrl(inviteLink) ? 'email_queued' : 'copy_link',
  };
}
