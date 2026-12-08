import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { Database } from '@/lib/database.types';
import { assertSupabasePublicEnv } from '@/lib/supabase/env';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type CookieToSet = {
  name: string;
  value: string;
  options?: Parameters<NextResponse['cookies']['set']>[2];
};

/**
 * Clears Supabase Auth cookies on the response (including chunked / HttpOnly).
 * Complements browser `signOut({ scope: 'local' })` so a failed or partial
 * client clear cannot leave a usable session for /account|/admin|/guard.
 */
export async function POST() {
  const { url, anonKey, cookieStorageKey } = assertSupabasePublicEnv();
  const cookieStore = await cookies();
  const pending: CookieToSet[] = [];

  const supabase = createServerClient<Database>(url, anonKey, {
    cookieOptions: { name: cookieStorageKey },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        pending.push(...cookiesToSet);
      },
    },
  });

  const { error } = await supabase.auth.signOut({ scope: 'local' });

  // Expire leftover Auth token cookie chunks setAll may miss (older path/domain).
  for (const cookie of cookieStore.getAll()) {
    if (!/auth-token/i.test(cookie.name)) continue;
    pending.push({
      name: cookie.name,
      value: '',
      options: {
        path: '/',
        maxAge: 0,
        httpOnly: true,
        sameSite: 'lax',
      },
    });
  }

  // Cookie clears still apply when Auth returns an error — client verifies session.
  const res = NextResponse.json(
    { ok: !error, error: error?.message ?? null },
    { status: error ? 500 : 200 },
  );
  res.headers.set('Cache-Control', 'no-store, max-age=0');
  for (const { name, value, options } of pending) {
    res.cookies.set(name, value, options);
  }
  return res;
}
