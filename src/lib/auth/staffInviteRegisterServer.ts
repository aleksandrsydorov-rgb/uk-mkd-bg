/**
 * Staff invite preview + Auth user ensure (service_role). Never import from client.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeEmail } from '@/lib/email';
import {
  ensureInviteAuthUser,
  InviteRegisterError,
  mapInviteExceptionMessage,
  type InviteRegisterErrorCode,
} from '@/lib/auth/inviteRegisterServer';

export type StaffInvitePreview = {
  email: string;
  role: string;
  staff_id: number;
  staff_name: string;
  already_accepted?: boolean;
  status?: string;
  expires_at?: string | null;
};

export async function previewStaffInvite(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  token: string,
): Promise<{ data: StaffInvitePreview | null; errorCode: InviteRegisterErrorCode | null }> {
  const { data, error } = await supabase.rpc('accept_staff_invite', {
    p_token: token,
    p_mark_accepted: false,
  });
  if (error) {
    return { data: null, errorCode: mapInviteExceptionMessage(error.message) };
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(String(row.email ?? ''));
  if (!email) return { data: null, errorCode: 'invite_invalid' };
  if (row.already_accepted === true) {
    return {
      data: {
        email,
        role: String(row.role ?? ''),
        staff_id: Number(row.staff_id ?? 0),
        staff_name: String(row.staff_name ?? ''),
        already_accepted: true,
        status: 'accepted',
      },
      errorCode: 'invite_accepted',
    };
  }
  return {
    data: {
      email,
      role: String(row.role ?? ''),
      staff_id: Number(row.staff_id ?? 0),
      staff_name: String(row.staff_name ?? ''),
      already_accepted: false,
      status: String(row.status ?? 'pending'),
      expires_at: row.expires_at != null ? String(row.expires_at) : null,
    },
    errorCode: null,
  };
}

export { ensureInviteAuthUser, InviteRegisterError };
