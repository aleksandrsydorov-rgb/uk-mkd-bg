'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { normalizeEmail } from '@/lib/email';
import {
  isEmailNotConfirmedAuthError,
} from '@/lib/auth/emailConfirmation';
import { useI18n } from '@/i18n/I18nProvider';
import { loadOwnerFirstLoginLoad, ownerEntryPath } from '@/lib/ownerOnboarding';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

/** i18n path — keep keys in state so RU/EN/BG switch re-renders hints live. */
type MsgKey = string;

function resolvePropertyInviteErrorKey(codeOrMsg: string): MsgKey {
  const key = String(codeOrMsg ?? '');
  if (key === 'email_mismatch' || /mismatch/i.test(key)) return 'invite.errEmailMismatch';
  if (key === 'ownership_changed' || /ownership changed|not a current Book owner/i.test(key))
    return 'invite.errOwnershipChanged';
  if (/incomplete/i.test(key)) return 'invite.errIncompleteBook';
  if (key === 'invite_revoked' || /revoked/i.test(key)) return 'invite.errRevoked';
  if (key === 'invite_expired' || /expired/i.test(key)) return 'invite.errExpired';
  if (key === 'invite_invalid' || key === 'token_required' || /invalid token/i.test(key))
    return 'invite.errInvalidToken';
  if (key === 'invite_accepted' || /already_accepted|already accepted/i.test(key))
    return 'invite.alreadyAccepted';
  if (key === 'auth_required' || /authentication required/i.test(key)) return 'invite.errAuthRequired';
  if (key === 'password_short') return 'invite.errPasswordShort';
  if (key === 'password_mismatch') return 'invite.errPasswordMatch';
  if (key === 'signups_disabled_misconfig' || /signups?\s+not\s+allowed/i.test(key))
    return 'invite.errSignupsDisabled';
  if (key === 'auth_admin_jwt_required') return 'invite.errAuthAdminJwtRequired';
  if (key === 'auth_admin_unauthorized') return 'invite.errAuthAdminUnauthorized';
  if (key === 'auth_create_failed' || key === 'auth_update_failed' || key === 'auth_lookup_failed')
    return 'invite.errAuthCreateFailed';
  if (key === 'register_failed') return 'invite.errRegisterFailed';
  if (/signups?\s+not\s+allowed/i.test(key)) return 'invite.errSignupsDisabled';
  if (/invalid login|invalid credentials|wrong password/i.test(key)) return 'invite.errCredentials';
  // Never surface raw GoTrue / PostgREST strings.
  if (/^[a-z_]+$/.test(key) && key.includes('_')) return 'invite.errGeneric';
  if (/PGRST|permission denied|JWT|service_role|supabase/i.test(key)) return 'invite.errGeneric';
  return 'invite.errGeneric';
}

function InviteAcceptInner() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [supabase] = useState(() => createClient());
  const [email, setEmail] = useState('');
  const [apartment, setApartment] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<MsgKey | null>(null);
  const [infoKey, setInfoKey] = useState<MsgKey | null>(null);
  const [inviteBlocked, setInviteBlocked] = useState(false);
  /** Existing confirmed Auth user — merge second apartment into current cabinet. */
  const [mergeMode, setMergeMode] = useState(false);

  async function finishAccept() {
    const { error: accErr } = await supabase.rpc('accept_property_invite', {
      p_token: token,
      p_mark_accepted: true,
    });
    if (accErr) throw accErr;
    const gate = await loadOwnerFirstLoginLoad(supabase, locale);
    if (!gate.ok) {
      setErrorKey('account.gateUnavailable');
      return;
    }
    router.replace(ownerEntryPath(gate.status, '/account'));
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!token) {
        setErrorKey('invite.errToken');
        setInviteBlocked(true);
        setLoading(false);
        return;
      }
      try {
        const { data, error: rpcErr } = await supabase.rpc('accept_property_invite', {
          p_token: token,
          p_mark_accepted: false,
        });
        if (rpcErr) throw rpcErr;
        const payload = data as {
          email: string;
          apartment_number: string;
          already_accepted?: boolean;
        };
        if (cancelled) return;
        const inviteEmail = normalizeEmail(payload.email);
        setEmail(inviteEmail);
        setApartment(String(payload.apartment_number ?? ''));
        if (payload.already_accepted) {
          setInfoKey('invite.alreadyAccepted');
          setInviteBlocked(true);
        }

        const { data: userData } = await supabase.auth.getUser();
        const sessionEmail = normalizeEmail(userData.user?.email ?? '');
        const confirmed = Boolean(userData.user?.email_confirmed_at);
        if (
          sessionEmail &&
          sessionEmail === inviteEmail &&
          confirmed &&
          !payload.already_accepted
        ) {
          const { error: accErr } = await supabase.rpc('accept_property_invite', {
            p_token: token,
            p_mark_accepted: true,
          });
          if (accErr) throw accErr;
          if (!cancelled) {
            const gate = await loadOwnerFirstLoginLoad(supabase, locale);
            if (!gate.ok) {
              setErrorKey('account.gateUnavailable');
              setInviteBlocked(true);
              return;
            }
            router.replace(ownerEntryPath(gate.status, '/account'));
          }
          return;
        }
      } catch (e: unknown) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : 'errGeneric';
          setErrorKey(resolvePropertyInviteErrorKey(msg));
          setInviteBlocked(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per invite token
  }, [supabase, token, router, locale]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !email || inviteBlocked) return;
    if (password.length < 8) {
      setErrorKey('invite.errPasswordShort');
      return;
    }
    if (!mergeMode && password !== password2) {
      setErrorKey('invite.errPasswordMatch');
      return;
    }
    setBusy(true);
    setErrorKey(null);
    setInfoKey(null);
    try {
      const { data: existing } = await supabase.auth.getUser();
      if (
        existing.user?.email &&
        normalizeEmail(existing.user.email) === email &&
        existing.user.email_confirmed_at
      ) {
        await finishAccept();
        setInfoKey('invite.mergeSuccess');
        return;
      }

      // Server creates/confirms Auth user via service_role after invite checks.
      // Public Auth signUp is intentionally not used (signups disabled on production).
      const regRes = await fetch('/api/auth/invite/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, email }),
      });
      const regBody = (await regRes.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        email?: string;
        existing_confirmed?: boolean;
      };
      if (!regRes.ok || !regBody.ok) {
        setErrorKey(resolvePropertyInviteErrorKey(String(regBody.error ?? 'register_failed')));
        if (
          regBody.error === 'invite_accepted' ||
          regBody.error === 'invite_revoked' ||
          regBody.error === 'invite_expired' ||
          regBody.error === 'invite_invalid' ||
          regBody.error === 'ownership_changed'
        ) {
          setInviteBlocked(true);
        }
        return;
      }

      const signEmail = normalizeEmail(regBody.email ?? email);
      if (regBody.existing_confirmed) {
        setMergeMode(true);
        setInfoKey('invite.mergeCabinetsHint');
      }

      const { error: inErr } = await supabase.auth.signInWithPassword({
        email: signEmail,
        password,
      });
      if (inErr) {
        if (isEmailNotConfirmedAuthError(inErr.message)) {
          setErrorKey('invite.errAuthRequired');
          return;
        }
        if (regBody.existing_confirmed) {
          setMergeMode(true);
          setErrorKey('invite.mergeLoginNeeded');
          return;
        }
        setErrorKey('invite.errCredentials');
        return;
      }

      await finishAccept();
      if (regBody.existing_confirmed) setInfoKey('invite.mergeSuccess');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'errGeneric';
      setErrorKey(resolvePropertyInviteErrorKey(msg));
    } finally {
      setBusy(false);
    }
  }

  const canShowRegister = !loading && Boolean(email) && !inviteBlocked;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <BrandMark />
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 py-8">
        <div className="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('brand.name')}
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">{t('invite.title')}</h1>
          </div>
          {loading ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
          {errorKey ? (
            <div className="rounded-xl border border-danger/25 bg-danger-bg px-4 py-3 text-sm text-danger">
              {t(errorKey)}
            </div>
          ) : null}
          {infoKey ? (
            <div className="rounded-xl border border-success/25 bg-success-bg px-4 py-3 text-sm">
              {t(infoKey)}
            </div>
          ) : null}
          {canShowRegister ? (
            <>
              <p className="text-sm text-secondary">
                {mergeMode
                  ? t('invite.mergeLead', { email, apt: apartment || '—' })
                  : t('invite.lead', { email, apt: apartment || '—' })}
              </p>
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
                <label className="grid gap-1 text-sm text-secondary">
                  {mergeMode ? t('invite.currentPassword') : t('invite.password')}
                  <input
                    type="password"
                    className="w-full min-h-10 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mergeMode ? 'current-password' : 'new-password'}
                    required
                  />
                </label>
                {!mergeMode ? (
                  <label className="grid gap-1 text-sm text-secondary">
                    {t('invite.password2')}
                    <input
                      type="password"
                      className="w-full min-h-10 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      value={password2}
                      onChange={(e) => setPassword2(e.target.value)}
                      autoComplete="new-password"
                      required
                    />
                  </label>
                ) : null}
                <p className="text-xs text-secondary">
                  {t('legal.privacyFormNote')}{' '}
                  <Link href="/legal/privacy" className="underline underline-offset-2">
                    {t('legal.linkPrivacy')}
                  </Link>
                </p>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy
                    ? t('common.saving')
                    : mergeMode
                      ? t('invite.mergeSubmit')
                      : t('invite.submit')}
                </button>
              </form>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted">…</div>}>
      <InviteAcceptInner />
    </Suspense>
  );
}
