'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelTransfer } from '@/i18n/labels';
import { type OwnerTransfer } from '@/lib/ownership';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRpcError, probePkgXferRpcAvailability } from '@/lib/ownershipChange';
import { OwnerOwnershipExtractsPanel } from '@/components/account/OwnerOwnershipExtractsPanel';
import { CompactCard, EmptyState, PrimaryButton, SectionHeader } from '@/components/account/ownerUi';
import {
  OwnershipSuccessBanner,
  OwnershipTransferCard,
  OwnershipWarningBanner,
} from '@/components/ownership/OwnershipTransferUi';

type Props = {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  idealPartsPercent: number;
  transfers: OwnerTransfer[];
  pendingTransfer: OwnerTransfer | null;
  sessionEmail: string | null;
  scopeLocked: boolean;
  onTransfersChanged: (rows: OwnerTransfer[]) => void;
  onError: (message: string) => void;
  /** Owner cabinet must not show Book extracts (design). */
  showExtracts?: boolean;
};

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

function composePhone(country: string, national: string): string {
  const digits = national.replace(/[^\d]/g, '');
  if (!digits) return '';
  return `${country}${digits}`;
}

function isValidEmail(value: string) {
  const v = value.trim().toLowerCase();
  return Boolean(v) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function OwnerOwnershipPanel({
  supabase,
  propertyId,
  idealPartsPercent,
  transfers,
  pendingTransfer,
  sessionEmail,
  scopeLocked,
  onTransfersChanged,
  onError,
  showExtracts = false,
}: Props) {
  const { t, dateLocale } = useI18n();
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phoneCountry, setPhoneCountry] = useState('+359');
  const [phoneNational, setPhoneNational] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [rpcMissing, setRpcMissing] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);

  const propertyTransfers = useMemo(
    () => transfers.filter((tr) => tr.property_id === propertyId),
    [transfers, propertyId],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const status = await probePkgXferRpcAvailability(supabase, {
        role: 'owner',
        propertyId,
      });
      if (!cancelled) setRpcMissing(status === 'missing');
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, propertyId]);

  useEffect(() => {
    setJustSubmitted(false);
    setFieldError(null);
  }, [propertyId]);

  async function reloadTransfers() {
    const { data } = await supabase
      .from('owner_transfers')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });
    onTransfersChanged((data as OwnerTransfer[]) ?? []);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (scopeLocked) {
      onError(t('account.serviceLockBanner'));
      return;
    }
    const emailTrim = email.trim().toLowerCase();
    const fn = firstName.trim();
    const ln = lastName.trim();
    const phone = composePhone(phoneCountry, phoneNational);
    if (!isValidEmail(emailTrim)) {
      setFieldError(t('xfer.errEmail'));
      return;
    }
    if (!fn || !ln) {
      setFieldError(t('xfer.errNameRequired'));
      return;
    }
    if (!phone || phoneNational.replace(/[^\d]/g, '').length < 6) {
      setFieldError(t('xfer.errPhone'));
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    try {
      const targets = [
        {
          entity_kind: 'natural_person' as const,
          first_name: fn,
          last_name: ln,
          email: emailTrim,
          ownership_share_percent: 100,
          ideal_parts_percent: Number(idealPartsPercent) || 0,
        },
      ];
      const { error } = await supabase.rpc('submit_ownership_change', {
        p_property_id: propertyId,
        p_target_owners: targets as unknown as Json,
        p_change_kind: 'ordinary',
        p_change_reason: 'sale',
        p_note: null,
        p_to_owner_phone: phone,
        p_as_admin: false,
      });
      if (error) throw error;
      await reloadTransfers();
      setEmail('');
      setFirstName('');
      setLastName('');
      setPhoneNational('');
      setPhoneCountry('+359');
      setJustSubmitted(true);
    } catch (err: unknown) {
      if (isMissingRpcError(err)) onError(t('xfer.errMigrationRequired'));
      else onError(ownerVisibleError(err, t('err.transfer'), t));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(tr: OwnerTransfer) {
    if (!sessionEmail) return;
    setSubmitting(true);
    try {
      const { error } = await supabase.rpc('cancel_ownership_change', {
        p_transfer_id: tr.id,
      });
      if (error) throw error;
      await reloadTransfers();
      setJustSubmitted(false);
    } catch (err: unknown) {
      if (isMissingRpcError(err)) onError(t('xfer.errMigrationRequired'));
      else onError(ownerVisibleError(err, t('xfer.errCancel'), t));
    } finally {
      setSubmitting(false);
    }
  }

  const fieldClass =
    'w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-accent/30';

  return (
    <div className="space-y-4">
      <CompactCard className="space-y-3">
        <SectionHeader title={t('xfer.ownerTitle')} secondary={t('account.transferLead')} />
      </CompactCard>

      {rpcMissing ? (
        <OwnershipWarningBanner>{t('xfer.migrationPending')}</OwnershipWarningBanner>
      ) : null}

      {pendingTransfer ? (
        <OwnershipWarningBanner>
          <div className="space-y-2">
            <div className="font-medium">{t('xfer.ownerPendingShort')}</div>
            <p className="text-sm opacity-90">{t('xfer.submitSuccess')}</p>
            {sessionEmail &&
              (pendingTransfer.submitted_by_email ?? pendingTransfer.from_owner_email)?.toLowerCase() ===
                sessionEmail.toLowerCase() && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCancel(pendingTransfer)}
                  className="mt-1 rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium text-foreground"
                >
                  {t('xfer.cancelRequest')}
                </button>
              )}
          </div>
        </OwnershipWarningBanner>
      ) : (
        <CompactCard className="space-y-4">
          {justSubmitted ? (
            <OwnershipSuccessBanner>{t('xfer.submitSuccess')}</OwnershipSuccessBanner>
          ) : null}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs text-muted">{t('xfer.newOwnerEmail')}</span>
              <input
                type="email"
                className={fieldClass}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-muted">{t('book.firstName')}</span>
                <input
                  className={fieldClass}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                  required
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-muted">{t('book.lastName')}</span>
                <input
                  className={fieldClass}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                  required
                />
              </label>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted">{t('xfer.newOwnerPhone')}</span>
              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                <select
                  className={fieldClass}
                  value={phoneCountry}
                  onChange={(e) => setPhoneCountry(e.target.value)}
                  aria-label={t('onboarding.phoneCountry')}
                >
                  {PHONE_COUNTRY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  className={fieldClass}
                  inputMode="tel"
                  value={phoneNational}
                  onChange={(e) => setPhoneNational(e.target.value)}
                  placeholder={t('onboarding.phoneNational')}
                  required
                />
              </div>
            </div>
            {fieldError ? <p className="text-xs text-danger">{fieldError}</p> : null}
            <PrimaryButton type="submit" disabled={submitting || scopeLocked || rpcMissing}>
              {submitting ? t('account.sending') : t('common.send')}
            </PrimaryButton>
          </form>
        </CompactCard>
      )}

      <CompactCard className="space-y-3">
        <SectionHeader title={t('account.transferHistory')} />
        {propertyTransfers.length === 0 ? (
          <EmptyState title={t('xfer.emptyShort')} />
        ) : (
          <div className="space-y-3">
            {propertyTransfers.map((tr) => (
              <OwnershipTransferCard
                key={tr.id}
                title={tr.to_owner_name || tr.to_owner_email}
                subtitle={tr.to_owner_email}
                status={String(tr.status)}
                statusLabel={labelTransfer(String(tr.status), t)}
                meta={
                  <>
                    <span>{formatOwnerDateTime(tr.created_at, dateLocale)}</span>
                    {tr.from_owner_email ? <span>{tr.from_owner_email}</span> : null}
                  </>
                }
                note={tr.note}
                rejectReason={tr.reject_reason}
              />
            ))}
          </div>
        )}
      </CompactCard>

      {showExtracts ? (
        <OwnerOwnershipExtractsPanel
          supabase={supabase}
          propertyId={propertyId}
          sessionEmail={sessionEmail}
          onError={onError}
        />
      ) : null}
    </div>
  );
}
