import type { SupabaseClient } from '@supabase/supabase-js';

export type LegalAdminResult =
  | { ok: true; data: unknown }
  | { ok: false; message: string };

export async function legalAdminCall(
  supabase: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<LegalAdminResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  const { getSupabaseAnonKey, getSupabasePublicUrl } = await import('@/lib/supabase/env');
  const url = getSupabasePublicUrl();
  const key = getSupabaseAnonKey();
  if (!token || !url || !key) return { ok: false, message: 'portal_legal_forbidden' };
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
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
      code?: string;
      hint?: string;
      details?: string;
    } | null;
    const parts = [body?.message, body?.code, body?.hint, body?.details, fn]
      .map((part) => (part == null ? '' : String(part).trim()))
      .filter(Boolean);
    return { ok: false, message: parts.join(' · ') || 'portal_legal_forbidden' };
  }
  return { ok: true, data: await response.json() };
}
