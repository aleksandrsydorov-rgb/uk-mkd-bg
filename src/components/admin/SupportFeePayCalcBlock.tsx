'use client';

import { useI18n } from '@/i18n/I18nProvider';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import {
  computeSupportFeeObligationBreakdown,
  supportFeeTermsUnlockedClient,
  type SupportFeeIndividualDiscountPct,
  type SupportFeeSurchargeMode,
} from '@/lib/supportFeeTerms';
import { AdminPrimaryButton, AdminSecondaryButton, adminFieldClass } from '@/components/admin/AdminUi';

export type SupportFeePayQuoteView = {
  billingYear: number;
  baseAmount: number;
  discountPercent: number;
  discountAmount: number;
  discountBasis: string;
  surchargePercent: number;
  surchargeAmount: number;
  surchargeBasis: string;
  obligation: number;
  paid: number;
  amountDue: number;
  otherYearsOutstanding?: number;
  earlyEligible?: boolean;
};

export function SupportFeePayCalcBlock({
  billingYear,
  baseAmount,
  policyDiscountPercent,
  policyIncreasePercent,
  individualDiscountPercent,
  surchargeMode,
  surchargeAmountApplied,
  earlyDiscountApplied,
  paidTowardAssessment,
  remainingDue,
  earlyAmount,
  inStandardEarlyWindow,
  quote,
  otherYearsOutstanding,
}: {
  billingYear: number;
  baseAmount: number;
  policyDiscountPercent: number;
  policyIncreasePercent: number;
  individualDiscountPercent: number;
  surchargeMode: SupportFeeSurchargeMode;
  surchargeAmountApplied: number | null;
  earlyDiscountApplied: number | null;
  paidTowardAssessment: number;
  remainingDue: number;
  earlyAmount: number | null;
  inStandardEarlyWindow: boolean;
  /** Prefer server quote when present. */
  quote?: SupportFeePayQuoteView | null;
  otherYearsOutstanding?: number;
}) {
  const { t, locale } = useI18n();
  const b = quote
    ? null
    : computeSupportFeeObligationBreakdown({
        baseAmount,
        policyDiscountPercent,
        policyIncreasePercent,
        individualDiscountPercent,
        surchargeMode,
        surchargeAmountApplied,
        earlyDiscountApplied,
        paidTowardAssessment,
        remainingDue,
        earlyAmount,
        inStandardEarlyWindow,
      });

  const view: SupportFeePayQuoteView = quote ?? {
    billingYear,
    baseAmount: b!.base,
    discountPercent: b!.discountPercent,
    discountAmount: b!.discountAmount,
    discountBasis: b!.discountBasis,
    surchargePercent: b!.surchargePercent,
    surchargeAmount: b!.surchargeAmount,
    surchargeBasis: b!.surchargeBasis,
    obligation: b!.obligation,
    paid: b!.paid,
    amountDue: b!.amountDue,
    otherYearsOutstanding,
    earlyEligible: b!.discountBasis === 'policy_eligible' || b!.discountBasis === 'policy_preview',
  };

  const discountLabel =
    view.discountBasis === 'individual'
      ? t('admin.sfCalcDiscountIndividual', { pct: String(view.discountPercent) })
      : view.discountBasis === 'policy_applied' ||
          view.discountBasis === 'policy_eligible' ||
          view.discountBasis === 'policy_preview'
        ? t('admin.sfCalcDiscountPolicyApplied', { pct: String(view.discountPercent) })
        : t('admin.sfCalcDiscountNone');

  const surchargeLabel =
    view.surchargeBasis === 'waived'
      ? t('admin.sfCalcSurchargeWaived')
      : view.surchargeAmount > 0 ||
          view.surchargeBasis === 'applied' ||
          view.surchargeBasis === 'policy_eligible'
        ? t('admin.sfCalcSurchargeApplied', { pct: String(view.surchargePercent) })
        : t('admin.sfCalcSurchargeNone');

  const other = Number(view.otherYearsOutstanding ?? otherYearsOutstanding ?? 0);

  return (
    <div
      className="rounded-lg border border-border bg-surface-secondary/60 px-3 py-2 text-xs text-secondary"
      data-testid="sf-pay-calc"
    >
      <p className="font-medium text-foreground">
        {t('admin.sfCalcTitle', { year: String(view.billingYear) })}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
        <dt>{t('admin.sfCalcBase')}</dt>
        <dd className="text-right tabular-nums whitespace-nowrap" data-testid="sf-calc-base">
          {formatEurAmount(view.baseAmount, locale)}
        </dd>
        <dt>{discountLabel}</dt>
        <dd className="text-right tabular-nums whitespace-nowrap" data-testid="sf-calc-discount">
          {view.discountAmount > 0 ? `− ${formatEurAmount(view.discountAmount, locale)}` : '—'}
        </dd>
        <dt>{surchargeLabel}</dt>
        <dd className="text-right tabular-nums whitespace-nowrap" data-testid="sf-calc-surcharge">
          {view.surchargeAmount > 0 ? `+ ${formatEurAmount(view.surchargeAmount, locale)}` : '—'}
        </dd>
        <dt className="font-medium text-foreground">{t('admin.sfCalcObligation')}</dt>
        <dd
          className="text-right font-medium tabular-nums whitespace-nowrap text-foreground"
          data-testid="sf-calc-obligation"
        >
          {formatEurAmount(view.obligation, locale)}
        </dd>
        <dt>{t('admin.sfCalcPaid')}</dt>
        <dd className="text-right tabular-nums whitespace-nowrap" data-testid="sf-calc-paid">
          {formatEurAmount(view.paid, locale)}
        </dd>
        <dt className="font-medium text-foreground">{t('admin.sfCalcAmountDue')}</dt>
        <dd
          className="text-right font-medium tabular-nums whitespace-nowrap text-foreground"
          data-testid="sf-calc-due"
        >
          {formatEurAmount(view.amountDue, locale)}
        </dd>
      </dl>
      {other > 0 ? (
        <p className="mt-2 text-[11px] text-muted" data-testid="sf-calc-other-years">
          {t('admin.sfCalcOtherYears', { amount: formatEurAmount(other, locale) })}
        </p>
      ) : null}
      {view.earlyEligible ? (
        <p className="mt-2 text-[11px] text-muted" data-testid="sf-calc-early-hint">
          {t('admin.sfCalcEarlyPartialHint')}
        </p>
      ) : null}
    </div>
  );
}

export function SupportFeeIndividualTermsEditor({
  billingYear,
  canEdit,
  surchargeMode,
  individualDiscountPercent,
  reason,
  busy,
  onSurchargeMode,
  onDiscountPercent,
  onReason,
  onSave,
  onCancel,
  /** Test/mock clock only — never wired from window/URL/localStorage in app. */
  previewNow,
}: {
  billingYear: number;
  canEdit: boolean;
  surchargeMode: SupportFeeSurchargeMode;
  individualDiscountPercent: SupportFeeIndividualDiscountPct;
  reason: string;
  busy?: boolean;
  onSurchargeMode: (m: SupportFeeSurchargeMode) => void;
  onDiscountPercent: (p: SupportFeeIndividualDiscountPct) => void;
  onReason: (r: string) => void;
  onSave: () => void;
  onCancel?: () => void;
  previewNow?: Date;
}) {
  const { t } = useI18n();
  const unlocked = supportFeeTermsUnlockedClient(billingYear, previewNow ?? new Date());
  const disabled = !canEdit || !unlocked || busy;

  return (
    <div
      className="space-y-2 rounded-lg border border-border px-3 py-2"
      data-testid="sf-individual-terms"
      data-terms-unlocked={unlocked ? '1' : '0'}
    >
      <p className="text-xs font-medium text-foreground">{t('admin.sfTermsTitle')}</p>
      {!unlocked ? (
        <p className="text-xs text-muted" data-testid="sf-terms-locked">
          {t('admin.sfTermsLockedUntil', { year: String(billingYear) })}
        </p>
      ) : null}
      {!canEdit ? <p className="text-xs text-muted">{t('admin.sfTermsAdminOnly')}</p> : null}
      <label className="block text-xs text-secondary">
        {t('admin.sfTermsSurcharge')}
        <select
          className={`mt-1 ${adminFieldClass}`}
          value={surchargeMode}
          disabled={disabled}
          data-testid="sf-terms-surcharge"
          onChange={(e) => onSurchargeMode(e.target.value as SupportFeeSurchargeMode)}
        >
          <option value="policy">{t('admin.sfTermsSurchargePolicy')}</option>
          <option value="waive">{t('admin.sfTermsSurchargeWaive')}</option>
        </select>
      </label>
      <label className="block text-xs text-secondary">
        {t('admin.sfTermsDiscount')}
        <select
          className={`mt-1 ${adminFieldClass}`}
          value={String(individualDiscountPercent)}
          disabled={disabled}
          data-testid="sf-terms-discount"
          onChange={(e) =>
            onDiscountPercent(Number(e.target.value) as SupportFeeIndividualDiscountPct)
          }
        >
          <option value="0">{t('admin.sfTermsDiscountNone')}</option>
          <option value="5">5%</option>
          <option value="10">10%</option>
        </select>
      </label>
      <label className="block text-xs text-secondary">
        {t('admin.sfTermsReason')}
        <input
          className={`mt-1 ${adminFieldClass}`}
          value={reason}
          disabled={disabled}
          onChange={(e) => onReason(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <AdminPrimaryButton type="button" disabled={disabled || !reason.trim()} onClick={onSave}>
          {t('admin.sfTermsSave')}
        </AdminPrimaryButton>
        {onCancel ? (
          <AdminSecondaryButton type="button" disabled={busy} onClick={onCancel}>
            {t('common.cancel')}
          </AdminSecondaryButton>
        ) : null}
      </div>
    </div>
  );
}
