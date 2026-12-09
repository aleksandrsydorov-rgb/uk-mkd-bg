'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { PublicFooter } from '@/components/public/PublicFooter';
import { useI18n } from '@/i18n/I18nProvider';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { createClient } from '@/lib/supabase/client';
import { redirectAfterVerifiedLogout, signOutFully } from '@/lib/authSession';
import { acceptPath, loadAcceptanceStatus, recordAcknowledgements } from '@/lib/portalLegal/acceptance';
import {
  loadOwnerFirstLoginStatus,
  markOwnerRegistrationComplete,
  type OwnerOnboardingProperty,
} from '@/lib/ownerOnboarding';
import {
  canRecordPrivacyAckDuringOnboarding,
  onboardingRequiredActionHints,
} from '@/lib/ownerOnboardingPdConsent';

const PHONE_COUNTRY_OPTIONS = [
  { code: '+359', label: 'BG (+359)' },
  { code: '+7', label: 'RU/KZ (+7)' },
  { code: '+380', label: 'UA (+380)' },
  { code: '+1', label: 'US/CA (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+49', label: 'DE (+49)' },
  { code: '+33', label: 'FR (+33)' },
  { code: '+39', label: 'IT (+39)' },
  { code: '+40', label: 'RO (+40)' },
  { code: '+90', label: 'TR (+90)' },
] as const;

function splitPhone(raw: string | null | undefined): { country: string; national: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { country: '+359', national: '' };
  const normalized = trimmed.replace(/[\s()-]/g, '');
  const sorted = [...PHONE_COUNTRY_OPTIONS].sort((a, b) => b.code.length - a.code.length);
  for (const opt of sorted) {
    if (normalized.startsWith(opt.code)) {
      return { country: opt.code, national: normalized.slice(opt.code.length) };
    }
  }
  if (normalized.startsWith('+')) {
    const m = normalized.match(/^(\+\d{1,4})(.*)$/);
    if (m) return { country: m[1], national: m[2] };
  }
  return { country: '+359', national: normalized.replace(/^\+/, '') };
}

function composePhone(country: string, national: string): string {
  const digits = national.replace(/\D/g, '');
  if (!digits) return '';
  const dial = country.startsWith('+') ? country : `+${country}`;
  return `${dial}${digits}`;
}

function entityKindLabel(
  kind: string | null | undefined,
  t: (k: string, v?: Record<string, string | number>) => string,
): string {
  const k = (kind ?? '').trim();
  if (!k) return '—';
  if (k === 'natural_person') return t('admin.bookEntity_natural_person');
  if (k === 'legal_entity') return t('admin.bookEntity_legal_entity');
  if (k === 'sole_trader') return t('admin.bookEntity_sole_trader');
  return k;
}

function Field({
  label,
  value,
  onChange,
  required,
  readOnly,
  placeholder,
}: {
  label: string;
  value: string;
  onChange?: (v: string) => void;
  required?: boolean;
  readOnly?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="grid gap-1 text-sm text-secondary">
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <input
        className="w-full min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground disabled:bg-hover disabled:text-muted"
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        readOnly={readOnly}
        disabled={readOnly}
        required={required && !readOnly}
        placeholder={placeholder}
      />
    </label>
  );
}

function propertyHeading(
  p: OwnerOnboardingProperty,
  t: (k: string, v?: Record<string, string | number>) => string,
) {
  return formatPropertyIdentity(p, t);
}

type PhoneForm = {
  first_name: string;
  middle_name: string;
  last_name: string;
  email: string;
  phoneCountry: string;
  phoneNational: string;
};

export function OwnerOnboardingScreen() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/account';
  const [supabase] = useState(() => createClient());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [error, setError] = useState('');
  const [ukBlocked, setUkBlocked] = useState(false);
  const [ukFields, setUkFields] = useState<string[]>([]);
  const [props, setProps] = useState<OwnerOnboardingProperty[]>([]);
  const [forms, setForms] = useState<Record<number, PhoneForm>>({});
  const [pdConsent, setPdConsent] = useState(false);
  const [confirmCorrect, setConfirmCorrect] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [mustConfirmOnly, setMustConfirmOnly] = useState(false);

  const incomplete = useMemo(
    () => props.filter((p) => !p.access_ready && p.invite_accepted),
    [props],
  );
  const needsConfirm = useMemo(
    () => props.filter((p) => p.access_ready && !p.data_confirmed),
    [props],
  );
  const confirmStepActive = !loading && mustConfirmOnly && needsConfirm.length > 0;
  const profileStepActive = !loading && incomplete.length > 0;
  const requiredActionHints = useMemo(
    () =>
      onboardingRequiredActionHints({
        pdConsent,
        confirmStep: confirmStepActive,
        confirmCorrect,
        changeNote,
      }),
    [pdConsent, confirmStepActive, confirmCorrect, changeNote],
  );

  async function refresh() {
    const status = await loadOwnerFirstLoginStatus(supabase, locale);
    if (!status) {
      setError(t('onboarding.loadFailed'));
      setLoading(false);
      return;
    }
    if (!status.must_complete_profile && !status.must_confirm_book_data) {
      if (status.must_accept_terms) {
        router.replace(acceptPath(next));
      } else {
        router.replace(next);
      }
      return;
    }
    setMustConfirmOnly(Boolean(status.must_confirm_book_data && !status.must_complete_profile));
    setProps(status.properties);
    const nextForms: Record<number, PhoneForm> = {};
    const blockedFields: string[] = [];
    let blocked = false;
    for (const p of status.properties) {
      const phone = splitPhone(p.phone);
      nextForms[p.property_id] = {
        first_name: p.first_name ?? '',
        middle_name: p.middle_name ?? '',
        last_name: p.last_name ?? '',
        email: p.email ?? '',
        phoneCountry: phone.country,
        phoneNational: phone.national,
      };
      const uk = p.clarification?.uk_only_fields ?? [];
      if (Array.isArray(uk) && uk.length > 0 && !p.access_ready && !(p.clarification?.owner_can_complete)) {
        blocked = true;
        for (const f of uk) {
          if (typeof f === 'string' && !blockedFields.includes(f)) blockedFields.push(f);
        }
      }
    }
    setUkBlocked(blocked);
    setUkFields(blockedFields);
    setForms(nextForms);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        router.replace('/');
        return;
      }
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- locale/next drive reload
  }, [locale, next, router, supabase]);

  async function recordPdConsent(): Promise<boolean> {
    if (!pdConsent) {
      setError(t('onboarding.pdConsentRequired'));
      return false;
    }
    const legal = await loadAcceptanceStatus(supabase, locale);
    // Formal privacy ack only when terms are already satisfied — privacy-only
    // before terms is rejected by portal_legal_record_acknowledgements.
    if (canRecordPrivacyAckDuringOnboarding(legal) && legal?.privacy) {
      const recorded = await recordAcknowledgements(supabase, locale, [
        {
          action: 'ack_privacy',
          revision_id: legal.privacy.revision_id,
          text_id: legal.privacy.text_id,
        },
      ]);
      if (recorded.ok) return true;
      // Fall through to auth metadata so onboarding is not blocked platform-wide.
    }
    const { error: metaErr } = await supabase.auth.updateUser({
      data: {
        onboarding_pd_consent_at: new Date().toISOString(),
        onboarding_pd_consent_locale: locale,
      },
    });
    if (metaErr) {
      setError(t('onboarding.pdConsentSaveFailed'));
      return false;
    }
    return true;
  }

  async function continueAfterProfile() {
    const status = await loadOwnerFirstLoginStatus(supabase, locale);
    if (status?.must_complete_profile) {
      setError(t('onboarding.stillIncomplete'));
      await refresh();
      return;
    }
    if (status?.must_confirm_book_data) {
      setMustConfirmOnly(true);
      await refresh();
      return;
    }
    if (status?.must_accept_terms) {
      router.replace(acceptPath(next));
      return;
    }
    if (status?.cabinet_ready) {
      await markOwnerRegistrationComplete(supabase);
    }
    router.replace(next);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!(await recordPdConsent())) {
        setBusy(false);
        return;
      }

      for (const p of incomplete) {
        const form = forms[p.property_id];
        if (!form) continue;
        const missing = p.clarification?.missing_fields ?? [];
        if (missing.includes('ownership_share_percent') || missing.includes('entity_name')) {
          setUkBlocked(true);
          setError(t('onboarding.ukOnlyFields'));
          setBusy(false);
          return;
        }
        if (!form.first_name.trim() || !form.last_name.trim()) {
          setError(t('onboarding.namesRequired'));
          setBusy(false);
          return;
        }
        const phone = composePhone(form.phoneCountry, form.phoneNational);
        const patch: Record<string, string> = {};
        if (!(p.first_name ?? '').trim()) patch.first_name = form.first_name.trim();
        if (!(p.last_name ?? '').trim()) patch.last_name = form.last_name.trim();
        if (!(p.middle_name ?? '').trim() && form.middle_name.trim()) {
          patch.middle_name = form.middle_name.trim();
        }
        if (!(p.email ?? '').trim() && form.email.trim()) patch.email = form.email.trim();
        if (!(p.phone ?? '').trim() && phone) patch.phone = phone;

        const { error: rpcErr } = await supabase.rpc('owner_update_own_registry_contact', {
          p_property_id: p.property_id,
          p_patch: patch,
        });
        if (rpcErr) throw rpcErr;
      }
      await continueAfterProfile();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('err.save'));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmData(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!(await recordPdConsent())) {
        setBusy(false);
        return;
      }
      const note = changeNote.trim();
      if (!confirmCorrect && !note) {
        setError(t('onboarding.confirmOrChangeRequired'));
        setBusy(false);
        return;
      }
      if (confirmCorrect && note) {
        setError(t('onboarding.confirmXorChange'));
        setBusy(false);
        return;
      }
      for (const p of needsConfirm) {
        const { error: rpcErr } = await supabase.rpc('owner_confirm_own_book_data' as never, {
          p_property_id: p.property_id,
          p_change_note: note || null,
        } as never);
        if (rpcErr) throw rpcErr;
      }
      await continueAfterProfile();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('err.save'));
    } finally {
      setBusy(false);
    }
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
              {mustConfirmOnly ? t('onboarding.confirmTitle') : t('onboarding.title')}
            </h1>
            <p className="mt-2 text-sm text-secondary">
              {mustConfirmOnly ? t('onboarding.confirmLead') : t('onboarding.lead')}
            </p>
          </div>
        {loading ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
        {error ? (
          <p className="rounded-xl border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {ukBlocked ? (
          <p
            className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground"
            data-testid="onboarding-uk-only"
          >
            {t('onboarding.ukOnlyFields')}
            {ukFields.length > 0
              ? ` ${t('onboarding.ukOnlyFieldList', {
                  fields: ukFields
                    .map((f) => t(`onboarding.field_${f}` as 'onboarding.field_ownership_share_percent'))
                    .join(', '),
                })}`
              : ''}
          </p>
        ) : null}
        {!loading && mustConfirmOnly && needsConfirm.length > 0 ? (
          <form className="space-y-6" onSubmit={(e) => void handleConfirmData(e)}>
            {needsConfirm.map((p) => (
              <section key={p.property_id} className="space-y-3 rounded-xl border border-border bg-background p-4">
                <h2 className="text-base font-semibold text-foreground">{propertyHeading(p, t)}</h2>
                <p className="text-xs text-secondary">{t('onboarding.readOnlyHint')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('onboarding.apartment')} value={p.apartment_number ?? '—'} readOnly />
                  <Field label={t('onboarding.section')} value={p.section_code ?? '—'} readOnly />
                  <Field
                    label={t('onboarding.share')}
                    value={p.ownership_share_percent != null ? String(p.ownership_share_percent) : '—'}
                    readOnly
                  />
                  <Field label={t('onboarding.entityKind')} value={entityKindLabel(p.entity_kind, t)} readOnly />
                  <Field label={t('book.firstName')} value={p.first_name ?? '—'} readOnly />
                  <Field label={t('book.lastName')} value={p.last_name ?? '—'} readOnly />
                  <Field label={t('login.emailLabel')} value={p.email ?? '—'} readOnly />
                  <Field label={t('onboarding.phone')} value={p.phone ?? '—'} readOnly />
                </div>
              </section>
            ))}
            <label className="flex items-start gap-3 rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 rounded border-border"
                checked={confirmCorrect}
                onChange={(e) => {
                  setConfirmCorrect(e.target.checked);
                  if (e.target.checked) setChangeNote('');
                }}
              />
              <span>{t('onboarding.confirmCorrect')}</span>
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              <span>{t('onboarding.changeNoteLabel')}</span>
              <textarea
                className="min-h-[5rem] w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                value={changeNote}
                disabled={confirmCorrect}
                maxLength={4000}
                placeholder={t('onboarding.changeNotePh')}
                onChange={(e) => {
                  setChangeNote(e.target.value);
                  if (e.target.value.trim()) setConfirmCorrect(false);
                }}
              />
              <span className="text-xs text-muted">{t('onboarding.changeNoteHint')}</span>
            </label>
            <label className="flex items-start gap-3 rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 rounded border-border"
                checked={pdConsent}
                onChange={(e) => setPdConsent(e.target.checked)}
                required
              />
              <span>
                {t('onboarding.pdConsent')}{' '}
                <Link href="/legal/privacy" className="underline underline-offset-2" target="_blank">
                  {t('legal.linkPrivacy')}
                </Link>
                .
              </span>
            </label>
            {requiredActionHints.length > 0 ? (
              <div
                className="space-y-1 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground"
                data-testid="onboarding-required-hints"
                role="status"
              >
                <p className="font-medium">{t('onboarding.requiredActionsTitle')}</p>
                <ul className="list-disc space-y-0.5 pl-5 text-secondary">
                  {requiredActionHints.map((key) => (
                    <li key={key}>{t(`onboarding.${key}`)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <button
              type="submit"
              className="inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy || requiredActionHints.length > 0}
            >
              {busy ? t('common.saving') : t('onboarding.confirmContinue')}
            </button>
          </form>
        ) : null}
        {!loading && incomplete.length > 0 ? (
          <form className="space-y-6" onSubmit={(e) => void handleSave(e)}>
            {incomplete.map((p) => {
              const form = forms[p.property_id] ?? {
                first_name: '',
                middle_name: '',
                last_name: '',
                email: '',
                phoneCountry: '+359',
                phoneNational: '',
              };
              const firstLocked = Boolean((p.first_name ?? '').trim());
              const lastLocked = Boolean((p.last_name ?? '').trim());
              const emailLocked = Boolean((p.email ?? '').trim());
              const phoneLocked = Boolean((p.phone ?? '').trim());
              const countryOptions = PHONE_COUNTRY_OPTIONS.some((o) => o.code === form.phoneCountry)
                ? PHONE_COUNTRY_OPTIONS
                : ([{ code: form.phoneCountry, label: form.phoneCountry }, ...PHONE_COUNTRY_OPTIONS] as const);
              return (
                <section key={p.property_id} className="space-y-3 rounded-xl border border-border bg-background p-4">
                  <h2 className="text-base font-semibold text-foreground">{propertyHeading(p, t)}</h2>
                  <p className="text-xs text-secondary">{t('onboarding.readOnlyHint')}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={t('onboarding.apartment')}
                      value={p.apartment_number ?? '—'}
                      readOnly
                    />
                    <Field
                      label={t('onboarding.section')}
                      value={p.section_code ?? '—'}
                      readOnly
                    />
                    <Field
                      label={t('onboarding.share')}
                      value={
                        p.ownership_share_percent != null ? String(p.ownership_share_percent) : '—'
                      }
                      readOnly
                    />
                    <Field
                      label={t('onboarding.entityKind')}
                      value={entityKindLabel(p.entity_kind, t)}
                      readOnly
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field
                      label={t('book.firstName')}
                      value={form.first_name}
                      required={!firstLocked}
                      readOnly={firstLocked}
                      onChange={(v) =>
                        setForms((prev) => ({
                          ...prev,
                          [p.property_id]: { ...form, first_name: v },
                        }))
                      }
                    />
                    <Field
                      label={t('book.middleName')}
                      value={form.middle_name}
                      placeholder={t('onboarding.middleOptional')}
                      readOnly={Boolean((p.middle_name ?? '').trim())}
                      onChange={(v) =>
                        setForms((prev) => ({
                          ...prev,
                          [p.property_id]: { ...form, middle_name: v },
                        }))
                      }
                    />
                    <Field
                      label={t('book.lastName')}
                      value={form.last_name}
                      required={!lastLocked}
                      readOnly={lastLocked}
                      onChange={(v) =>
                        setForms((prev) => ({
                          ...prev,
                          [p.property_id]: { ...form, last_name: v },
                        }))
                      }
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={t('login.emailLabel')}
                      value={form.email}
                      required={!emailLocked}
                      readOnly={emailLocked}
                      onChange={(v) =>
                        setForms((prev) => ({
                          ...prev,
                          [p.property_id]: { ...form, email: v },
                        }))
                      }
                    />
                    <div className="grid gap-1 text-sm text-secondary">
                      <span>
                        {t('onboarding.phone')}
                        <span className="text-muted"> · {t('onboarding.phoneOptional')}</span>
                      </span>
                      <div className="grid grid-cols-[7.5rem_1fr] gap-2">
                        <label className="sr-only" htmlFor={`phone-cc-${p.property_id}`}>
                          {t('onboarding.phoneCountry')}
                        </label>
                        <select
                          id={`phone-cc-${p.property_id}`}
                          className="min-h-10 rounded-lg border border-border bg-surface px-2 py-2 text-sm text-foreground disabled:bg-hover disabled:text-muted"
                          value={form.phoneCountry}
                          disabled={phoneLocked}
                          onChange={(e) =>
                            setForms((prev) => ({
                              ...prev,
                              [p.property_id]: { ...form, phoneCountry: e.target.value },
                            }))
                          }
                        >
                          {countryOptions.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <input
                          className="w-full min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground disabled:bg-hover disabled:text-muted"
                          value={form.phoneNational}
                          readOnly={phoneLocked}
                          disabled={phoneLocked}
                          placeholder={t('onboarding.phoneNational')}
                          inputMode="tel"
                          autoComplete="tel-national"
                          onChange={(e) =>
                            setForms((prev) => ({
                              ...prev,
                              [p.property_id]: { ...form, phoneNational: e.target.value },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                </section>
              );
            })}
            <label className="flex items-start gap-3 rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 rounded border-border"
                checked={pdConsent}
                onChange={(e) => setPdConsent(e.target.checked)}
                required
              />
              <span>
                {t('onboarding.pdConsent')}{' '}
                <Link href="/legal/privacy" className="underline underline-offset-2" target="_blank">
                  {t('legal.linkPrivacy')}
                </Link>
                .
              </span>
            </label>
            {profileStepActive && !pdConsent ? (
              <div
                className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground"
                data-testid="onboarding-required-hints"
                role="status"
              >
                <p className="font-medium">{t('onboarding.requiredActionsTitle')}</p>
                <p className="mt-0.5 text-secondary">{t('onboarding.pdConsentRequired')}</p>
              </div>
            ) : null}
            <button
              type="submit"
              className="inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy || ukBlocked || !pdConsent}
            >
              {busy ? t('common.saving') : t('onboarding.saveContinue')}
            </button>
          </form>
        ) : null}
        <p className="flex flex-wrap items-center gap-4 text-sm text-secondary">
          <Link href="/legal/operator" className="underline underline-offset-2">
            {t('legal.linkContacts')}
          </Link>
          <button
            type="button"
            className="underline underline-offset-2 disabled:opacity-60"
            disabled={logoutBusy}
            onClick={() => {
              if (logoutBusy) return;
              setLogoutBusy(true);
              setLogoutError('');
              void signOutFully(supabase).then((result) => {
                if (!result.ok) {
                  setLogoutError(t('common.logoutFailed'));
                  setLogoutBusy(false);
                  return;
                }
                redirectAfterVerifiedLogout();
              });
            }}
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
              onClick={() => {
                if (logoutBusy) return;
                setLogoutBusy(true);
                setLogoutError('');
                void signOutFully(supabase).then((result) => {
                  if (!result.ok) {
                    setLogoutError(t('common.logoutFailed'));
                    setLogoutBusy(false);
                    return;
                  }
                  redirectAfterVerifiedLogout();
                });
              }}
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
