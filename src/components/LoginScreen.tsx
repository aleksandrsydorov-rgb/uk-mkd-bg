'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { PublicFooter } from '@/components/public/PublicFooter';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useI18n } from '@/i18n/I18nProvider';
import { createClient } from '@/lib/supabase/client';
import { normalizeEmail } from '@/lib/email';
import { buildAuthCallbackUrl } from '@/lib/auth/emailConfirmation';
import { toUserFacingMessage } from '@/lib/userFacingError';

export function LoginScreen({
  email,
  onEmailChange,
  password,
  onPasswordChange,
  loginError,
  loginLoading,
  onSubmit,
  embedded = false,
  /** Render only the form fields (for SimpleLoginShell chrome). */
  formOnly = false,
}: {
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  loginError?: string;
  loginLoading?: boolean;
  onSubmit: (e: React.FormEvent) => void;
  embedded?: boolean;
  formOnly?: boolean;
}) {
  const { t } = useI18n();
  const [resetBusy, setResetBusy] = useState(false);
  const [resetInfo, setResetInfo] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('passwordUpdated') !== '1') return;
    setResetInfo(t('login.passwordUpdated'));
    setResetError(null);
    url.searchParams.delete('passwordUpdated');
    const next = `${url.pathname}${url.search}${url.hash || '#resident-login'}`;
    window.history.replaceState(null, '', next);
  }, [t]);

  async function handleForgotPassword() {
    const nextEmail = normalizeEmail(email);
    if (!nextEmail) {
      setResetError(t('login.resetNeedEmail'));
      return;
    }
    setResetBusy(true);
    setResetError(null);
    setResetInfo(null);
    try {
      const supabase = createClient();
      const emailRedirectTo = buildAuthCallbackUrl({
        nextPath: '/auth/update-password',
      });
      const { error } = await supabase.auth.resetPasswordForEmail(nextEmail, {
        redirectTo: emailRedirectTo,
      });
      if (error) throw error;
      setResetInfo(t('login.resetSent'));
    } catch (err: unknown) {
      setResetError(toUserFacingMessage(err, t, { fallback: t('login.resetFailed') }));
    } finally {
      setResetBusy(false);
    }
  }

  const useEmbedStyles = embedded && !formOnly;
  const fields = (
    <form onSubmit={onSubmit} className={useEmbedStyles ? 'login-embed-form' : 'space-y-4'}>
      <div>
        <label className={useEmbedStyles ? 'login-embed-label' : 'text-sm text-secondary'}>
          {t('login.emailLabel')}
        </label>
        <input
          className={
            useEmbedStyles
              ? 'login-embed-input'
              : 'mt-2 w-full rounded-[10px] border border-border-strong bg-surface px-3 py-3 text-base text-foreground'
          }
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          placeholder="email@example.com"
          type="email"
          autoComplete="email"
        />
      </div>
      <div>
        <label className={useEmbedStyles ? 'login-embed-label' : 'text-sm text-secondary'}>
          {t('login.passwordLabel')}
        </label>
        <input
          className={
            useEmbedStyles
              ? 'login-embed-input'
              : 'mt-2 w-full rounded-[10px] border border-border-strong bg-surface px-3 py-3 text-base text-foreground'
          }
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          type="password"
          autoComplete="current-password"
        />
      </div>
      <button
        type="submit"
        disabled={loginLoading}
        className={
          useEmbedStyles
            ? 'login-embed-submit'
            : 'min-h-11 w-full rounded-[10px] bg-accent px-4 py-3 font-semibold text-white hover:bg-accent-hover disabled:opacity-50'
        }
      >
        {loginLoading ? '…' : t('common.login')}
      </button>
      <button
        type="button"
        disabled={resetBusy || loginLoading}
        onClick={() => void handleForgotPassword()}
        className={
          useEmbedStyles
            ? 'text-left text-xs text-secondary underline-offset-2 hover:underline disabled:opacity-50'
            : 'w-full text-left text-sm text-secondary underline-offset-2 hover:underline disabled:opacity-50'
        }
      >
        {resetBusy ? t('login.resetSending') : t('login.forgotPassword')}
      </button>
      {resetInfo ? (
        <div className="rounded-lg border border-success/25 bg-success-bg p-3 text-sm">{resetInfo}</div>
      ) : null}
      {resetError ? (
        <div className="rounded-lg border border-danger/25 bg-danger-bg p-3 text-sm text-danger">
          {resetError}
        </div>
      ) : null}
      {loginError ? (
        <div className="rounded-lg border border-danger/25 bg-danger-bg p-3 text-sm text-danger">
          {loginError}
        </div>
      ) : null}
      <p className="text-xs text-secondary">
        {t('legal.privacyFormNote')}{' '}
        <Link href="/legal/privacy" className="underline underline-offset-2">
          {t('legal.linkPrivacy')}
        </Link>
      </p>
    </form>
  );

  if (formOnly) {
    return fields;
  }

  if (embedded) {
    return (
      <div className="login-embed">
        <h2 className="login-embed-title">{t('home.loginTitle')}</h2>
        <p className="login-embed-sub">
          <span>{t('home.loginSubtitle')}</span>
          <span className="login-embed-sub-brand">{t('brand.name')}</span>
        </p>
        {fields}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-dvh flex-col bg-background text-foreground">
      <div className="flex flex-1 items-center justify-center px-4 py-[max(1.5rem,env(safe-area-inset-top))]">
      <div className="w-full max-w-md px-4">
        <div className="mb-4 flex justify-center">
          <LanguageSwitcher />
        </div>
        <div className="mb-6 flex justify-center">
          <BrandMark compact showTagline={false} />
        </div>
        <h2 className="mb-1 text-center text-xl font-semibold">{t('login.title')}</h2>
        <p className="mb-4 text-center text-sm text-secondary">{t('login.hint')}</p>
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-card">{fields}</div>
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm text-secondary hover:text-foreground">
            {t('common.backHome')}
          </Link>
        </div>
      </div>
      </div>
      <PublicFooter cabinetHref="/" variant="legal" />
    </div>
  );
}
