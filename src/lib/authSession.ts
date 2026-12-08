import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

/** Owner-cabinet UI prefs that must not survive account switches. */
const OWNER_SESSION_STORAGE_KEYS = [
  'amadeus-finance-tab',
  'amadeus-meter-tab',
] as const;

/** Cross-tab signal — only Auth-related, not general browser data. */
const LOGOUT_BROADCAST_KEY = 'amadeus-auth-logout-at';

export type SignOutResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Clears owner-scoped sessionStorage prefs.
 * Does not touch Auth cookies — use {@link signOutFully} for that.
 */
export function clearOwnerUiStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of OWNER_SESSION_STORAGE_KEYS) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Private mode / blocked storage — ignore.
  }
}

function broadcastLogoutToOtherTabs(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOGOUT_BROADCAST_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

/**
 * Other tabs: leave protected shells when this browser ends the AMADEUS session.
 * Uses the storage event (fires in other documents only).
 */
export function subscribeAuthLogoutBroadcast(onLogout: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key === LOGOUT_BROADCAST_KEY && event.newValue) {
      onLogout();
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('auth signOut timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function sessionStillActive(
  supabase: SupabaseClient<Database>,
): Promise<boolean> {
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), 5000);
    return Boolean(data.session?.access_token);
  } catch {
    // If we cannot read session after sign-out attempts, treat as still active
    // so the UI shows retry instead of a false "logged out".
    return true;
  }
}

/**
 * Server Route Handler clears Auth cookies via Set-Cookie (incl. HttpOnly chunks).
 * Best-effort — browser signOut still runs first.
 */
async function clearAuthCookiesViaApi(): Promise<{ ok: boolean; detail?: string }> {
  if (typeof window === 'undefined') return { ok: true };
  try {
    const res = await withTimeout(
      fetch('/api/auth/signout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      }),
      8000,
    );
    if (!res.ok) {
      return { ok: false, detail: `signout_api_${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      detail: e instanceof Error ? e.message : 'signout_api_failed',
    };
  }
}

/**
 * Ends the Supabase Auth session for this browser (cookie-backed SSR client)
 * and clears owner UI prefs.
 *
 * Uses `scope: 'local'` so cookies are cleared even if Auth API is slow
 * (unlike `global`, which keeps the local session when the server call fails).
 * Then hits `/api/auth/signout` so HttpOnly cookie chunks expire on the response.
 * Returns ok only when no access session remains — callers must not navigate
 * away as "success" otherwise.
 */
export async function signOutFully(
  supabase: SupabaseClient<Database>,
): Promise<SignOutResult> {
  clearOwnerUiStorage();

  let lastError = '';
  try {
    const { error } = await withTimeout(
      supabase.auth.signOut({ scope: 'local' }),
      8000,
    );
    if (error) lastError = error.message || 'signOut local failed';
  } catch (e) {
    lastError = e instanceof Error ? e.message : 'signOut local timeout';
  }

  const api = await clearAuthCookiesViaApi();
  if (!api.ok && api.detail) {
    lastError = lastError || api.detail;
  }

  // Second local pass in case the API response re-hydrated a stale client cache.
  try {
    await withTimeout(supabase.auth.signOut({ scope: 'local' }), 4000);
  } catch {
    // ignore
  }

  if (await sessionStillActive(supabase)) {
    return {
      ok: false,
      error: lastError || 'session_still_active',
    };
  }

  broadcastLogoutToOtherTabs();
  return { ok: true };
}

/** Public home login anchor — there is no dedicated `/auth/login` route. */
export const RESIDENT_LOGIN_PATH = '/#resident-login';

/**
 * Full document navigation after a verified sign-out.
 * Avoids soft SPA replace + bfcache leaving a live cabinet shell.
 * Defaults to the resident login block on the public home (not bare `/`).
 */
export function redirectAfterVerifiedLogout(nextPath = RESIDENT_LOGIN_PATH): void {
  if (typeof window === 'undefined') return;
  window.location.replace(nextPath);
}
