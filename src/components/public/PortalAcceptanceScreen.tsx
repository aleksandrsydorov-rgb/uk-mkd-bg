'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { PublicFooter } from '@/components/public/PublicFooter';
import { useI18n } from '@/i18n/I18nProvider';
import { createClient } from '@/lib/supabase/client';
import { redirectAfterVerifiedLogout, signOutFully } from '@/lib/authSession';
import {
  recordAcknowledgements,
  type AcceptanceStatus,
  type LegalOffer,
} from '@/lib/portalLegal/acceptance';
import { portalLegalSlug } from '@/lib/portalLegal/kinds';

function formatDate(value: string | null, locale: string) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === 'bg' ? 'bg-BG' : locale === 'ru' ? 'ru-RU' : 'en-GB', {
    dateStyle: 'long',
  }).format(date);
}

function OfferRow({
  offer,
  statement,
  checked,
  required,
  onChange,
}: {
  offer: LegalOffer;
  statement: string;
  checked: boolean;
  required?: boolean;
  onChange: (value: boolean) => void;
}) {
  const { locale, t } = useI18n();
  const slug = portalLegalSlug(offer.document_kind) ?? 'terms';
  return (
    <label className="legal-offer">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <strong>{statement}</strong>
        {required ? <span className="legal-note-inline"> {t('legal.acceptRequired')}</span> : null}
        <span className="legal-meta">
          {offer.title}
          {' · '}
          {t('legal.revision', { number: offer.revision_number })}
          {' · '}
          {t('legal.effective', { date: formatDate(offer.effective_on, locale) })}
        </span>
        {offer.test_edition ? <span className="legal-meta">{t('legal.testBanner')}</span> : null}
        {offer.translation_missing ? <span className="legal-meta">{t('legal.translationMissing')}</span> : null}
        <Link href={`/legal/${slug}/${offer.revision_id}`}>{t('legal.openText')}</Link>
      </span>
    </label>
  );
}

export function PortalAcceptanceScreen() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/account';
  const [supabase] = useState(() => createClient());
  const [status, setStatus] = useState<AcceptanceStatus | null>(null);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');

  async function handleLogout() {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError('');
    const result = await signOutFully(supabase);
    if (!result.ok) {
      setLogoutError(t('common.logoutFailed'));
      setLogoutBusy(false);
      return;
    }
    redirectAfterVerifiedLogout();
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        router.replace('/');
        return;
      }
      const { loadAcceptanceStatusLoad } = await import('@/lib/portalLegal/acceptance');
      const acceptanceGate = await loadAcceptanceStatusLoad(supabase, locale);
      if (cancelled) return;
      setError('');
      const { loadOwnerFirstLoginLoad, onboardingPath } = await import('@/lib/ownerOnboarding');
      const ownerGate = await loadOwnerFirstLoginLoad(supabase, locale);
      if (!ownerGate.ok || !acceptanceGate.ok) {
        setError(t('account.gateUnavailable'));
        return;
      }
      if (ownerGate.status.must_complete_profile || ownerGate.status.must_confirm_book_data) {
        router.replace(onboardingPath(next));
        return;
      }
      const nextStatus = acceptanceGate.status;
      if (nextStatus.role === 'staff' || nextStatus.role === 'admin' || !nextStatus.must_accept) {
        router.replace(next);
        return;
      }
      setStatus(nextStatus);
      setTerms(false);
      // Carry forward PD consent from onboarding (auth metadata) onto privacy checkbox.
      const metaConsent = Boolean(
        (data.user.user_metadata as { onboarding_pd_consent_at?: unknown } | null)
          ?.onboarding_pd_consent_at,
      );
      setPrivacy(Boolean(nextStatus.privacy && metaConsent));
      setRules(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [locale, next, router, supabase]);

  async function continueToCabinet() {
    if (!status?.terms) return;
    if (!terms) {
      setError(t('legal.acceptRequired'));
      return;
    }
    if (status.privacy && !privacy) {
      setError(t('onboarding.pdConsentRequired'));
      return;
    }
    setBusy(true);
    setError('');
    const items = [
      { action: 'accept_terms', revision_id: status.terms.revision_id, text_id: status.terms.text_id },
    ];
    if (privacy && status.privacy) {
      items.push({ action: 'ack_privacy', revision_id: status.privacy.revision_id, text_id: status.privacy.text_id });
    }
    if (rules && status.house_rules) {
      items.push({
        action: 'ack_house_rules',
        revision_id: status.house_rules.revision_id,
        text_id: status.house_rules.text_id,
      });
    }
    const result = await recordAcknowledgements(supabase, locale, items);
    setBusy(false);
    if (result.stale && result.status) {
      setStatus(result.status);
      setTerms(false);
      setPrivacy(false);
      setRules(false);
      setStale(true);
      return;
    }
    if (!result.ok || result.status?.must_accept) {
      setError(t('legal.acceptFailed'));
      return;
    }
    try {
      const { markOwnerRegistrationComplete } = await import('@/lib/ownerOnboarding');
      await markOwnerRegistrationComplete(supabase);
    } catch {
      /* non-blocking */
    }
    router.replace(next);
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <BrandMark compact showTagline={false} />
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-8">
        <div className="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('brand.name')}
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground">
              {status?.is_update ? t('legal.acceptUpdateTitle') : t('legal.acceptTitle')}
            </h1>
            <p className="mt-2 text-sm text-secondary">{t('legal.acceptLead')}</p>
          </div>
          {stale ? (
            <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm">
              {t('legal.acceptStale')}
            </p>
          ) : null}
          {error ? (
            <p className="rounded-xl border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
          {status ? (
            <div className="legal-offers space-y-3">
              {status.terms ? (
                <OfferRow
                  offer={status.terms}
                  statement={status.statements.accept_terms}
                  checked={terms}
                  required
                  onChange={setTerms}
                />
              ) : null}
              {status.privacy ? (
                <OfferRow
                  offer={status.privacy}
                  statement={status.statements.ack_privacy}
                  checked={privacy}
                  required
                  onChange={setPrivacy}
                />
              ) : null}
              {status.house_rules ? (
                <OfferRow
                  offer={status.house_rules}
                  statement={status.statements.ack_house_rules}
                  checked={rules}
                  onChange={setRules}
                />
              ) : null}
              {!terms || (status.privacy && !privacy) ? (
                <div
                  className="space-y-1 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground"
                  role="status"
                >
                  <p className="font-medium">{t('onboarding.requiredActionsTitle')}</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-secondary">
                    {!terms ? <li>{t('legal.acceptRequired')}</li> : null}
                    {status.privacy && !privacy ? (
                      <li>{t('onboarding.pdConsentRequired')}</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
              <button
                type="button"
                className="inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={busy || !terms || Boolean(status.privacy && !privacy)}
                onClick={() => void continueToCabinet()}
              >
                {busy ? t('common.saving') : t('legal.acceptContinue')}
              </button>
            </div>
          ) : (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          )}
          <p className="flex flex-wrap items-center gap-4 text-sm text-secondary">
            <Link href="/legal/operator" className="underline underline-offset-2">
              {t('legal.linkContacts')}
            </Link>
            <button
              type="button"
              className="underline underline-offset-2 disabled:opacity-60"
              disabled={logoutBusy}
              onClick={() => void handleLogout()}
            >
              {logoutBusy ? t('common.loggingOut') : t('legal.acceptLogout')}
            </button>
          </p>
          {logoutError ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger">
              <p className="min-w-0 flex-1">{logoutError}</p>
              <button
                type="button"
                disabled={logoutBusy}
                className="shrink-0 underline underline-offset-2 disabled:opacity-60"
                onClick={() => void handleLogout()}
              >
                {t('common.logoutRetry')}
              </button>
            </div>
          ) : null}
        </div>
      </main>
      <PublicFooter cabinetHref="/" />
    </div>
  );
}
