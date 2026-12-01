'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { normalizeEmail } from '@/lib/email';
import { useI18n } from '@/i18n/I18nProvider';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { labelStaffRole } from '@/i18n/labels';
import { staffHomePath } from '@/lib/security';

/** i18n path — keep keys in state so RU/EN/BG switch re-renders hints live. */
type MsgKey = string;

function resolveStaffInviteErrorKey(codeOrMsg: string, mergeMode: boolean): MsgKey {
  const key = String(codeOrMsg ?? '');
  if (key === 'email_mismatch' || /mismatch/i.test(key)) return 'invite.errEmailMismatch';
  if (key === 'invite_revoked' || /revoked/i.test(key)) return 'invite.errRevoked';
  if (key === 'invite_expired' || /expired/i.test(key)) return 'invite.errExpired';
  if (key === 'invite_invalid' || key === 'token_required' || /invalid token/i.test(key))
    return 'invite.errInvalidToken';
  if (key === 'invite_accepted' || /already_accepted|already accepted/i.test(key))
    return 'invite.alreadyAccepted';
  if (key === 'auth_required' || /authentication required/i.test(key)) return 'invite.errAuthRequired';
  if (key === 'password_short') return 'invite.errPasswordShort';
  if (key === 'password_mismatch') return 'invite.errPasswordMatch';
  if (/invalid login|invalid credentials|wrong password|email not confirmed/i.test(key))
    return mergeMode ? 'invite.staffMergeLoginNeeded' : 'invite.errCredentials';
  return 'invite.errGeneric';
}

function StaffInviteAcceptInner() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [supabase] = useState(() => createClient());
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [staffName, setStaffName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<MsgKey | null>(null);
  const [infoKey, setInfoKey] = useState<MsgKey | null>(null);
  const [inviteBlocked, setInviteBlocked] = useState(false);
  /** Existing confirmed Auth user (e.g. owner) — merge staff workplace into same login. */
  const [mergeMode, setMergeMode] = useState(false);

  async function finishAccept() {
    const { error: accErr } = await supabase.rpc('accept_staff_invite', {
      p_token: token,
      p_mark_accepted: true,
    });
    if (accErr) throw accErr;
    router.replace(staffHomePath(role));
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
        const { data, error: rpcErr } = await supabase.rpc('accept_staff_invite', {
          p_token: token,
          p_mark_accepted: false,
        });
        if (rpcErr) throw rpcErr;
        const payload = data as {
          email: string;
          role: string;
          staff_name?: string;
          already_accepted?: boolean;
        };
        if (cancelled) return;
        const inviteEmail = normalizeEmail(payload.email);
        setEmail(inviteEmail);
        setRole(String(payload.role ?? ''));
        setStaffName(String(payload.staff_name ?? ''));
        if (payload.already_accepted) {
          setInviteBlocked(true);
          setInfoKey('invite.alreadyAccepted');
        }
        const { data: sess } = await supabase.auth.getSession();
        const sessionEmail = normalizeEmail(sess.session?.user?.email ?? '');
        if (
          sess.session?.user?.email_confirmed_at &&
          sessionEmail &&
          sessionEmail === inviteEmail &&
          !payload.already_accepted
        ) {
          await finishAccept();
          return;
        }
      } catch (e: unknown) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : String(e);
          setErrorKey(resolveStaffInviteErrorKey(msg, false));
          setInviteBlocked(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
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
        return;
      }

      const res = await fetch('/api/auth/staff-invite/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, email }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        email?: string;
        existing_confirmed?: boolean;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'register_failed');
      }

      if (json.existing_confirmed) {
        setMergeMode(true);
        setInfoKey('invite.staffMergeCabinetsHint');
      }

      const { error: signErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signErr) {
        if (json.existing_confirmed) {
          setMergeMode(true);
          setErrorKey('invite.staffMergeLoginNeeded');
          return;
        }
        throw signErr;
      }
      await finishAccept();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorKey(resolveStaffInviteErrorKey(msg, mergeMode));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <BrandMark />
        <LanguageSwitcher />
      </div>
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <h1 className="text-xl font-semibold text-foreground">{t('admin.staffInviteTitle')}</h1>
        <p className="mt-1 text-sm text-secondary">
          {mergeMode ? t('invite.staffMergeLead', { email }) : t('admin.staffInviteLead')}
        </p>
        {loading ? (
          <p className="mt-4 text-sm text-muted">{t('common.loading')}</p>
        ) : inviteBlocked && errorKey ? (
          <p className="mt-4 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
            {t(errorKey)}
          </p>
        ) : (
          <>
            <dl className="mt-4 grid gap-2 text-sm">
              <div>
                <dt className="text-muted">{t('admin.staffEmailPh')}</dt>
                <dd className="font-medium text-foreground">{email}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('admin.staffRolePh')}</dt>
                <dd className="font-medium text-foreground">{labelStaffRole(role, t)}</dd>
              </div>
              {staffName ? (
                <div>
                  <dt className="text-muted">{t('admin.staffNamePh')}</dt>
                  <dd className="font-medium text-foreground">{staffName}</dd>
                </div>
              ) : null}
            </dl>
            {infoKey ? (
              <p className="mt-3 rounded-lg border border-success/25 bg-success-bg px-3 py-2 text-sm">
                {t(infoKey)}
              </p>
            ) : null}
            {errorKey ? (
              <p className="mt-3 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
                {t(errorKey)}
              </p>
            ) : null}
            <form onSubmit={(ev) => void onSubmit(ev)} className="mt-4 space-y-3">
              <label className="grid gap-1 text-sm text-secondary">
                {mergeMode ? t('invite.currentPassword') : t('invite.password')}
                <input
                  type="password"
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-foreground"
                  value={password}
                  onChange={(ev) => setPassword(ev.target.value)}
                  autoComplete={mergeMode ? 'current-password' : 'new-password'}
                  required
                  minLength={8}
                />
              </label>
              {!mergeMode ? (
                <label className="grid gap-1 text-sm text-secondary">
                  {t('invite.password2')}
                  <input
                    type="password"
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-foreground"
                    value={password2}
                    onChange={(ev) => setPassword2(ev.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={8}
                  />
                </label>
              ) : null}
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy
                  ? t('common.saving')
                  : mergeMode
                    ? t('invite.staffMergeSubmit')
                    : t('admin.staffInviteAccept')}
              </button>
            </form>
          </>
        )}
        <p className="mt-4 text-center text-xs text-muted">
          <Link href="/" className="underline">
            {t('common.home')}
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function StaffInvitePage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted">…</p>}>
      <StaffInviteAcceptInner />
    </Suspense>
  );
}
