import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/lib/database.types';
import { assertSupabasePublicEnv } from '@/lib/supabase/env';

export function createClient(options?: { detectSessionInUrl?: boolean }) {
  const { url, anonKey, cookieStorageKey } = assertSupabasePublicEnv();
  const cookieOptions = { name: cookieStorageKey };
  if (options?.detectSessionInUrl === undefined) {
    return createBrowserClient<Database>(url, anonKey, {
      cookieOptions,
    });
  }
  return createBrowserClient<Database>(url, anonKey, {
    cookieOptions,
    auth: { detectSessionInUrl: options.detectSessionInUrl },
  });
}
