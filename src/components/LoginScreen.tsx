'use client';

import { useEffect, useRef, useState } from 'react';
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
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const emailRefValue = useRef(email);
  const passwordRefValue = useRef(password);
  emailRefValue.current = email;
  passwordRefValue.current = password;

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

  // Chrome Password Manager often fills the DOM without React onChange.
  // Sync DOM → React state so controlled inputs do not wipe autofill on re-render.
  // Preserve scroll: Windows PIN / autofill focus can jump the page above #resident-login.
  useEffect(() => {
    const emailEl = emailRef.current;
    const passwordEl = passwordRef.current;
    if (!emailEl || !passwordEl) return;

    const keepLoginInView = () => {
      const slot = document.getElementById('resident-login');
      if (!slot) return;
      const rect = slot.getBoundingClientRect();
      const vh = window.innerHeight || 0;
      const fullyAbove = rect.bottom < 80;
      const fullyBelow = rect.top > vh - 40;
      if (fullyAbove || fullyBelow) {
        slot.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
      }
    };

    const syncFromDom = () => {
      const y = window.scrollY;
      const nextEmail = emailEl.value;
      const nextPassword = passwordEl.value;
      let changed = false;
      if (nextEmail && nextEmail !== emailRefValue.current) {
        onEmailChange(nextEmail);
        changed = true;
      }
      if (nextPassword && nextPassword !== passwordRefValue.current) {
        onPasswordChange(nextPassword);
        changed = true;
      }
      if (!changed) return;
      requestAnimationFrame(() => {
        if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
        keepLoginInView();
      });
    };

    const onAnim = (ev: AnimationEvent) => {
      if (ev.animationName === 'onAutoFillStart' || ev.animationName.includes('auto-fill')) {
        syncFromDom();
      }
    };

    const onWinFocus = () => {
      // After Windows Hello / PIN closes, restore form into view if Chrome jumped.
      syncFromDom();
      keepLoginInView();
    };

    emailEl.addEventListener('animationstart', onAnim);
    passwordEl.addEventListener('animationstart', onAnim);
    emailEl.addEventListener('change', syncFromDom);
    passwordEl.addEventListener('change', syncFromDom);
    window.addEventListener('focus', onWinFocus);

    const timers = [0, 50, 100, 250, 500, 1000].map((ms) => window.setTimeout(syncFromDom, ms));
    return () => {
      emailEl.removeEventListener('animationstart', onAnim);
      passwordEl.removeEventListener('animationstart', onAnim);
      emailEl.removeEventListener('change', syncFromDom);
      passwordEl.removeEventListener('change', syncFromDom);
      window.removeEventListener('focus', onWinFocus);
      for (const id of timers) window.clearTimeout(id);
    };
  }, [onEmailChange, onPasswordChange]);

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

  // Pack embed keeps Amadeus field styles even when chrome (title) is omitted.
  const useEmbedStyles = embedded;
  const syncField =
    (writer: (value: string) => void) => (e: React.ChangeEvent<HTMLInputElement> | React.FormEvent<HTMLInputElement>) => {
      const y = window.scrollY;
      writer((e.target as HTMLInputElement).value);
      requestAnimationFrame(() => {
        if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
      });
    };

  const fields = (
    <form onSubmit={onSubmit} className={useEmbedStyles ? 'login-embed-form' : 'space-y-4'} autoComplete="on">
      <div>
        <label className={useEmbedStyles ? 'login-embed-label' : 'text-sm text-secondary'} htmlFor="dc-login-email">
          {t('login.emailLabel')}
        </label>
        <input
          ref={emailRef}
          id="dc-login-email"
          name="email"
          className={
            useEmbedStyles
              ? 'login-embed-input'
              : 'mt-2 w-full rounded-[10px] border border-border-strong bg-surface px-3 py-3 text-base text-foreground'
          }
          value={email}
          onChange={syncField(onEmailChange)}
          onInput={syncField(onEmailChange)}
          placeholder="email@example.com"
          type="email"
          autoComplete="username email"
          inputMode="email"
        />
      </div>
      <div>
        <label className={useEmbedStyles ? 'login-embed-label' : 'text-sm text-secondary'} htmlFor="dc-login-password">
          {t('login.passwordLabel')}
        </label>
        <input
          ref={passwordRef}
          id="dc-login-password"
          name="password"
          className={
            useEmbedStyles
              ? 'login-embed-input'
              : 'mt-2 w-full rounded-[10px] border border-border-strong bg-surface px-3 py-3 text-base text-foreground'
          }
          value={password}
          onChange={syncField(onPasswordChange)}
          onInput={syncField(onPasswordChange)}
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

  // Design-pack portal: card chrome only (fields + actions). No landing login title/subtitle.
  if (embedded) {
    return <div className="login-embed">{fields}</div>;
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
