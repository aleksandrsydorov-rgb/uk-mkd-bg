import type { SupabaseClient } from '@supabase/supabase-js';
import { acceptPath, type AcceptanceStatus } from '@/lib/portalLegal/acceptance';

export type OwnerOnboardingProperty = {
  property_id: number;
  apartment_number: string | null;
  section_code: string | null;
  block_code: string | null;
  ownership_type: string | null;
  ideal_parts_percent: number | null;
  registry_people_id: number;
  entity_kind: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  phone_secondary: string | null;
  ownership_share_percent: number | null;
  voting_eligible: boolean | null;
  access_ready: boolean;
  invite_accepted: boolean;
  data_confirmed?: boolean;
  data_confirmed_at?: string | null;
  clarification?: {
    missing_fields?: string[];
    owner_can_complete?: boolean;
    uk_only_fields?: string[];
    needs_clarification?: boolean;
  } | null;
};

export type OwnerFirstLoginStatus = {
  email: string;
  must_complete_profile: boolean;
  /** Access-ready Book data not yet attested on first entry. */
  must_confirm_book_data: boolean;
  must_accept_terms: boolean;
  cabinet_ready: boolean;
  acceptance: AcceptanceStatus | null;
  properties: OwnerOnboardingProperty[];
};

/** Discriminated load result — null status alone is not enough to fail-open. */
export type OwnerFirstLoginLoad =
  | { ok: true; status: OwnerFirstLoginStatus }
  | { ok: false; status: null };

async function userRpc(supabase: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  const { getSupabaseAnonKey, getSupabasePublicUrl } = await import('@/lib/supabase/env');
  const url = getSupabasePublicUrl();
  const key = getSupabaseAnonKey();
  if (!token || !url || !key) return { ok: false as const, data: null };
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) return { ok: false as const, data: null };
  return { ok: true as const, data: await response.json() };
}

function parseOwnerFirstLoginStatus(raw: Record<string, unknown>): OwnerFirstLoginStatus {
  return {
    email: String(raw.email ?? ''),
    must_complete_profile: Boolean(raw.must_complete_profile),
    must_confirm_book_data: Boolean(raw.must_confirm_book_data),
    must_accept_terms: Boolean(raw.must_accept_terms),
    cabinet_ready: Boolean(raw.cabinet_ready),
    acceptance: (raw.acceptance as AcceptanceStatus | null) ?? null,
    properties: Array.isArray(raw.properties) ? (raw.properties as OwnerOnboardingProperty[]) : [],
  };
}

/** Prefer this at cabinet/login gates — distinguishes RPC failure from a ready status. */
export async function loadOwnerFirstLoginLoad(
  supabase: SupabaseClient,
  locale: string,
): Promise<OwnerFirstLoginLoad> {
  const result = await userRpc(supabase, 'owner_first_login_status', { p_locale: locale });
  if (!result.ok || !result.data || typeof result.data !== 'object') {
    return { ok: false, status: null };
  }
  return { ok: true, status: parseOwnerFirstLoginStatus(result.data as Record<string, unknown>) };
}

/** Convenience: status or null (null = RPC failure OR empty). Prefer loadOwnerFirstLoginLoad at gates. */
export async function loadOwnerFirstLoginStatus(
  supabase: SupabaseClient,
  locale: string,
): Promise<OwnerFirstLoginStatus | null> {
  const load = await loadOwnerFirstLoginLoad(supabase, locale);
  return load.ok ? load.status : null;
}

/**
 * Route after auth: profile/confirm → terms → intended next.
 * Fail-closed: unknown/null status must NOT skip onboarding/legal — send to onboarding
 * so the user can retry rather than enter the cabinet unverified.
 */
export function ownerEntryPath(status: OwnerFirstLoginStatus | null, next: string): string {
  const safeNext = next && next.startsWith('/') ? next : '/account';
  if (!status) {
    return `/account/onboarding?next=${encodeURIComponent(safeNext)}`;
  }
  if (status.must_complete_profile || status.must_confirm_book_data) {
    return `/account/onboarding?next=${encodeURIComponent(safeNext)}`;
  }
  if (status.must_accept_terms) {
    return acceptPath(safeNext);
  }
  return safeNext;
}

export function ownerNeedsOnboarding(status: OwnerFirstLoginStatus | null): boolean {
  if (!status) return true;
  return Boolean(status.must_complete_profile || status.must_confirm_book_data);
}

export function onboardingPath(next: string) {
  return `/account/onboarding?next=${encodeURIComponent(next || '/account')}`;
}

/** Stamp ordinary-notification eligibility after cabinet-ready first registration. */
export async function markOwnerRegistrationComplete(supabase: SupabaseClient): Promise<void> {
  try {
    await supabase.rpc('email_core_mark_registration_complete' as never, {
      p_email: null,
    } as never);
  } catch {
    /* migration may be pending on older stands */
  }
}
