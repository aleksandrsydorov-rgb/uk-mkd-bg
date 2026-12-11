'use client';

import { useI18n } from '@/i18n/I18nProvider';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import {
  isSupportFeePayEffectiveDateAllowed,
  supportFeePayEffectiveDateBounds,
} from '@/lib/supportFeePayDate';
import { AdminSecondaryButton } from '@/components/admin/AdminUi';
import { AppDateInput } from '@/components/ui/AppDateInput';

export function SupportFeePaymentFields({
  fieldClass,
  effectiveDate,
  onEffectiveDate,
  amount,
  onAmount,
  amountDirty,
  onAmountDirty,
  suggestedDue,
  note,
  onNote,
  notePlaceholder,
  busy,
  showFillDue,
}: {
  fieldClass: string;
  effectiveDate: string;
  onEffectiveDate: (ymd: string) => void;
  amount: string;
  onAmount: (v: string) => void;
  amountDirty: boolean;
  onAmountDirty: (dirty: boolean) => void;
  suggestedDue: number | null;
  note: string;
  onNote: (v: string) => void;
  notePlaceholder?: string;
  busy?: boolean;
  showFillDue?: boolean;
}) {
  const { t, locale } = useI18n();
  const bounds = supportFeePayEffectiveDateBounds();
  const dateOk = isSupportFeePayEffectiveDateAllowed(effectiveDate);

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="sf-payment-fields">
      <label className="block text-xs text-secondary">
        {t('admin.sfPayEffectiveDate')}
        <AppDateInput className={`mt-1 ${fieldClass}`}
          
          value={effectiveDate}
          min={bounds.min}
          max={bounds.max}
          onChange={(iso) => onEffectiveDate(iso)}
          required
          disabled={busy}
          data-testid="sf-pay-effective-date"
        />
        <span className="mt-1 block text-[10px] text-muted">{t('admin.sfPayEffectiveDateHint')}</span>
        {!dateOk ? (
          <span className="mt-1 block text-[10px] text-danger" data-testid="sf-pay-date-error">
            {t('admin.sfErrPayDateWindow')}
          </span>
        ) : null}
      </label>
      <label className="block text-xs text-secondary">
        {t('admin.sfReceivedAmount')}
        <input
          className={`mt-1 ${fieldClass}`}
          type="number"
          min="0.01"
          step="0.01"
          value={amount}
          onChange={(e) => {
            onAmountDirty(true);
            onAmount(e.target.value);
          }}
          required
          disabled={busy}
          data-testid="sf-pay-amount"
        />
        <span className="mt-1 block text-[10px] text-muted">{t('admin.sfReceivedAmountHint')}</span>
      </label>
      {showFillDue !== false && amountDirty && suggestedDue != null && suggestedDue > 0 ? (
        <div className="sm:col-span-2">
          <AdminSecondaryButton
            type="button"
            disabled={busy}
            data-testid="sf-pay-fill-due"
            onClick={() => {
              onAmount(suggestedDue.toFixed(2));
              onAmountDirty(false);
            }}
          >
            {t('admin.sfPayFillDue', { amount: formatEurAmount(suggestedDue, locale) })}
          </AdminSecondaryButton>
        </div>
      ) : null}
      <label className="block text-xs text-secondary sm:col-span-2">
        {t('admin.note')}
        <input
          className={`mt-1 ${fieldClass}`}
          value={note}
          onChange={(e) => onNote(e.target.value)}
          placeholder={notePlaceholder}
          disabled={busy}
        />
      </label>
    </div>
  );
}
