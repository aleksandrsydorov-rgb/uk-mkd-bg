'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useI18n } from '@/i18n/I18nProvider';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { toUserFacingMessage } from '@/lib/userFacingError';

export default function UpdatePasswordPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function ensureRecoverySession() {
      // Hash tokens (implicit recovery) may land directly on this page.
      if (typeof window !== 'undefined' && window.location.hash.includes('access_token')) {
        const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const access_token = params.get('access_token');
        const refresh_token = params.get('refresh_token');
        if (access_token && refresh_token) {
          const { error: sessErr } = await supabase.auth.setSession({
            access_token,
            refresh_token,
          });
          if (sessErr) throw sessErr;
          window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${window.location.search}`,
          );
        }
      }

      const { data } = await supabase.auth.getSession();
      return data.session;
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'PASSWORD_RECOVERY' || (session && event === 'SIGNED_IN')) {
        setSessionReady(true);
        setChecking(false);
        setError(null);
      }
    });

    void (async () => {
      try {
        let session = await ensureRecoverySession();
        // Brief retry: callback → replace can race cookie/storage flush.
        if (!session) {
          await new Promise((r) => setTimeout(r, 250));
          session = (await supabase.auth.getSession()).data.session;
        }
        if (cancelled) return;
        if (!session) {
          setError(t('authCallback.errMissing'));
          setSessionReady(false);
        } else {
          setSessionReady(true);
          setError(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(toUserFacingMessage(err, t, { fallback: t('authCallback.errGeneric') }));
          setSessionReady(false);
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [t]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError(t('invite.errPasswordShort'));
      return;
    }
    if (password !== password2) {
      setError(t('invite.errPasswordMatch'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) {
        throw new Error(t('authCallback.errMissing'));
      }
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) throw updErr;
      // Recovery complete: force fresh login with the new password.
      await supabase.auth.signOut();
      router.replace('/?passwordUpdated=1#resident-login');
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('authCallback.errGeneric') }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <BrandMark />
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-4 px-4 py-8">
        <h1 className="text-xl font-semibold">{t('authUpdatePassword.title')}</h1>
        <p className="text-sm text-secondary">{t('authUpdatePassword.lead')}</p>
        {checking ? <p className="text-sm text-muted">{t('authCallback.working')}</p> : null}
        {error ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-danger/25 bg-danger-bg px-4 py-3 text-sm text-danger">
              {error}
            </div>
            <a
              href="/#resident-login"
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-medium text-foreground"
            >
              {t('authCallback.requestAgain')}
            </a>
          </div>
        ) : null}
        {sessionReady ? (
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-3">
            <label className="grid gap-1 text-sm text-secondary">
              {t('invite.password')}
              <input
                type="password"
                className="w-full min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              {t('invite.password2')}
              <input
                type="password"
                className="w-full min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                value={password2}
                onChange={(e) => setPassword2(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('authUpdatePassword.submit')}
            </button>
          </form>
        ) : null}
      </main>
    </div>
  );
}
