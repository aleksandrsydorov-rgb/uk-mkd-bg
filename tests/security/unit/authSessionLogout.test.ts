import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('authSession logout contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('signOutFully uses local scope, verifies session, and hits server signout', () => {
    const src = readFileSync(resolve('src/lib/authSession.ts'), 'utf8');
    expect(src).toContain("scope: 'local'");
    expect(src).toContain("/api/auth/signout");
    expect(src).toContain('sessionStillActive');
    expect(src).toContain('broadcastLogoutToOtherTabs');
    expect(src).toContain('window.location.replace');
    // Must not treat soft SPA replace as success path.
    expect(src).not.toContain('router.replace');
  });

  it('API signout attaches Set-Cookie clears to the response body', () => {
    const src = readFileSync(resolve('src/app/api/auth/signout/route.ts'), 'utf8');
    expect(src).toContain('res.cookies.set');
    expect(src).toContain("scope: 'local'");
    expect(src).toContain('auth-token');
  });

  it('cabinets verify before redirect and show retry on failure', () => {
    for (const file of [
      'src/app/account/page.tsx',
      'src/app/admin/page.tsx',
      'src/app/guard/page.tsx',
    ]) {
      const src = readFileSync(resolve(file), 'utf8');
      expect(src).toContain('signOutFully');
      expect(src).toContain('redirectAfterVerifiedLogout');
      expect(src).toContain('common.logoutFailed');
      expect(src).toContain('common.logoutRetry');
      expect(src).toContain('subscribeAuthLogoutBroadcast');
      expect(src).toContain('if (!result.ok)');
    }
  });

  it('gate screens do not soft-replace on unverified logout', () => {
    for (const file of [
      'src/components/account/OwnerOnboardingScreen.tsx',
      'src/components/public/PortalAcceptanceScreen.tsx',
    ]) {
      const src = readFileSync(resolve(file), 'utf8');
      expect(src).toContain('signOutFully');
      expect(src).toContain('redirectAfterVerifiedLogout');
      expect(src).toContain('common.logoutFailed');
      expect(src).not.toMatch(/signOutFully\(supabase\)\.then\(\(\) => router\.replace/);
    }
  });

  it('returns ok:false when session remains after signOut attempts', async () => {
    vi.resetModules();
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: 'still-here' } },
    });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', {
      localStorage: { setItem: vi.fn(), removeItem: vi.fn() },
      sessionStorage: { removeItem: vi.fn() },
    } as unknown as Window & typeof globalThis);

    const { signOutFully } = await import('@/lib/authSession');
    const result = await signOutFully({
      auth: { signOut, getSession },
    } as never);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/signout',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    );
  });

  it('returns ok:true only when session is gone and broadcasts logout', async () => {
    vi.resetModules();
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const getSession = vi.fn().mockResolvedValue({ data: { session: null } });
    const setItem = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', {
      localStorage: { setItem, removeItem: vi.fn() },
      sessionStorage: { removeItem: vi.fn() },
    } as unknown as Window & typeof globalThis);

    const { signOutFully } = await import('@/lib/authSession');
    const result = await signOutFully({
      auth: { signOut, getSession },
    } as never);

    expect(result).toEqual({ ok: true });
    expect(setItem).toHaveBeenCalledWith('amadeus-auth-logout-at', expect.any(String));
  });
});
