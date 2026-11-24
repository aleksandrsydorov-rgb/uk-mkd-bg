/**
 * Service-role Supabase client — server routes / workers only.
 * Never import from client components.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import {
  isOpaqueSupabaseSecretKey,
  resolveAuthAdminBearer,
} from '@/lib/auth/authAdminBearer';

export function createServiceRoleClient(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): SupabaseClient<Database> {
  // Prefer SUPABASE_URL on the server (container→host), then public URL.
  const url = (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SECRET_KEY ?? '').trim();
  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }

  const globalHeaders: Record<string, string> = {};
  // Opaque sb_secret must not be used as Authorization Bearer for GoTrue Admin.
  // Override with a signed service_role JWT when we can resolve one.
  if (isOpaqueSupabaseSecretKey(key)) {
    const resolved = resolveAuthAdminBearer(env);
    if (resolved.kind !== 'opaque_passthrough') {
      globalHeaders.Authorization = `Bearer ${resolved.bearer}`;
    }
  }

  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: Object.keys(globalHeaders).length ? { headers: globalHeaders } : undefined,
  });
}
