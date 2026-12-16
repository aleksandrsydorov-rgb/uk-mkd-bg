'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/i18n/I18nProvider';
import { resolveAccess, resolveStaffHome } from '@/lib/access';
import { acceptPath } from '@/lib/portalLegal/acceptance';
import { resolveAdminEntryPath } from '@/lib/firstBoot';
import { normalizeEmail } from '@/lib/email';
import { createClient } from '@/lib/supabase/client';
import { toUserFacingMessage } from '@/lib/userFacingError';

/**
 * Shared public-portal login + cabinet deep-link for simple shell and landing theme.
 */
export function usePortalLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [cabinetHref, setCabinetHref] = useState('#resident-login');
  const { locale, t } = useI18n();
  const router = useRouter();
  const [supabase] = useState(() => createClient());

  useEffect(() => {
    let cancelled = false;

    async function refreshCabinetHref() {
      const { data } = await supabase.auth.getUser();
      const authenticatedEmail = normalizeEmail(data.user?.email ?? '');
      if (!authenticatedEmail) {
        if (!cancelled) setCabinetHref('#resident-login');
        return;
      }
      try {
        const { loadAcceptanceStatusLoad } = await import('@/lib/portalLegal/acceptance');
        const acceptanceGate = await loadAcceptanceStatusLoad(supabase, locale);
        if (cancelled) return;
        if (acceptanceGate.ok) {
          if (acceptanceGate.status.role === 'staff' || acceptanceGate.status.role === 'admin') {
            setCabinetHref('/admin');
            return;
          }
          if (acceptanceGate.status.must_accept) {
            setCabinetHref(acceptPath('/account'));
            return;
          }
        }
        const { loadOwnerFirstLoginLoad, ownerEntryPath } = await import('@/lib/ownerOnboarding');
        const ownerGate = await loadOwnerFirstLoginLoad(supabase, locale);
        if (cancelled) return;
        if (
          ownerGate.ok &&
          (ownerGate.status.must_complete_profile ||
            ownerGate.status.must_confirm_book_data ||
            ownerGate.status.must_accept_terms)
        ) {
          setCabinetHref(ownerEntryPath(ownerGate.status, '/account'));
          return;
        }
        const access = await resolveAccess(authenticatedEmail, supabase);
        if (cancelled) return;
        if (access.isStaff) setCabinetHref(resolveStaffHome(access));
        else if (access.isOwner || access.isGuest) setCabinetHref('/account');
        else setCabinetHref('#resident-login');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err ?? '');
        if (!cancelled) {
          setCabinetHref(
            /portal_legal_acceptance_required/i.test(msg)
              ? acceptPath('/account')
              : '#resident-login',
          );
        }
      }
    }

    void refreshCabinetHref();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === 'SIGNED_OUT' ||
        event === 'SIGNED_IN' ||
        event === 'USER_UPDATED' ||
        event === 'TOKEN_REFRESHED'
      ) {
        void refreshCabinetHref();
      }
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabase, locale]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    // Prefer FormData so Chrome autofill in the DOM wins even if React state lagged.
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const nextEmail = normalizeEmail(String(fd.get('email') || email));
    const nextPassword = String(fd.get('password') || password);
    if (nextEmail && nextEmail !== email) setEmail(nextEmail);
    if (nextPassword && nextPassword !== password) setPassword(nextPassword);
    if (!nextEmail || !nextPassword) return;
    setLoginLoading(true);
    setLoginError('');
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: nextEmail,
        password: nextPassword,
      });
      if (error) {
        setLoginError(toUserFacingMessage(error, t, { context: 'login', fallback: t('common.errLogin') }));
        return;
      }
      const authenticatedEmail = normalizeEmail(data.user?.email ?? '');
      if (!authenticatedEmail) {
        setLoginError(t('common.errLogin'));
        return;
      }
      const { loadAcceptanceStatusLoad } = await import('@/lib/portalLegal/acceptance');
      const acceptanceGate = await loadAcceptanceStatusLoad(supabase, locale);
      if (!acceptanceGate.ok) {
        setLoginError(t('account.gateUnavailable'));
        return;
      }
      const acceptance = acceptanceGate.status;
      if (acceptance.role === 'staff' || acceptance.role === 'admin') {
        router.replace('/admin');
        return;
      }
      const { loadOwnerFirstLoginLoad, ownerEntryPath } = await import('@/lib/ownerOnboarding');
      const ownerGate = await loadOwnerFirstLoginLoad(supabase, locale);
      if (
        ownerGate.ok &&
        (ownerGate.status.must_complete_profile ||
          ownerGate.status.must_confirm_book_data ||
          ownerGate.status.must_accept_terms)
      ) {
        router.replace(ownerEntryPath(ownerGate.status, '/account'));
        return;
      }
      if (acceptance.must_accept) {
        router.replace(acceptPath('/account'));
        return;
      }
      if (!ownerGate.ok) {
        setLoginError(t('account.gateUnavailable'));
        return;
      }
      try {
        const access = await resolveAccess(authenticatedEmail, supabase);
        if (access.isStaff) {
          router.replace(await resolveAdminEntryPath(access, supabase));
          return;
        }
        router.replace(resolveStaffHome(access));
      } catch (accessErr: unknown) {
        const msg = accessErr instanceof Error ? accessErr.message : String(accessErr ?? '');
        if (/portal_legal_acceptance_required/i.test(msg)) {
          router.replace(acceptPath('/account'));
          return;
        }
        throw accessErr;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/portal_legal_acceptance_required/i.test(msg)) {
        router.replace(acceptPath('/account'));
        return;
      }
      setLoginError(toUserFacingMessage(err, t, { context: 'login', fallback: t('common.errLogin') }));
    } finally {
      setLoginLoading(false);
    }
  }

  const cabinetLabel =
    cabinetHref === '/account' || cabinetHref === '/admin' || cabinetHref === '/guard'
      ? t('home.openAccount')
      : t('home.personalCabinet');

  return {
    email,
    setEmail,
    password,
    setPassword,
    loginError,
    loginLoading,
    handleLogin,
    cabinetHref,
    cabinetLabel,
  };
}
