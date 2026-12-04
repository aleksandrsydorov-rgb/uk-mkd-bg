'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatEur } from '@/lib/utilities';
import {
  CLIENT_DEPOSIT_PAYMENT_METHOD,
  firstDepositBalance,
  isClientDepositMethod,
} from '@/lib/ownerDeposit';

export type PaymentReceiptPayFieldValues = {
  payerName: string;
  paymentMethod: string;
  /** Kept for receipt-intent API compat; always false — UI no longer offers advance. */
  isAdvance: boolean;
  externalRef: string;
};

export type PaymentReceiptDepositPayContext = {
  supabase: SupabaseClient<Database>;
  propertyId: number | '';
  amount: string;
  onAmountChange: (next: string) => void;
};

function parseAmount(raw: string): number {
  const n = Number(String(raw).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function formatCap(balance: number): string {
  return Math.max(0, Math.round(balance * 100) / 100).toFixed(2);
}

export function PaymentReceiptPayFields({
  values,
  onChange,
  fieldClass,
  defaultPayerHint,
  allowClientDeposit = true,
  depositPay,
}: {
  values: PaymentReceiptPayFieldValues;
  onChange: (next: PaymentReceiptPayFieldValues) => void;
  fieldClass: string;
  defaultPayerHint?: string;
  /** Hide «owner deposit» when the payment itself is a deposit top-up. */
  allowClientDeposit?: boolean;
  /** When set, shows deposit balance and caps the payment amount to it. */
  depositPay?: PaymentReceiptDepositPayContext;
}) {
  const { t, locale } = useI18n();
  const depositSelected = allowClientDeposit && isClientDepositMethod(values.paymentMethod);
  const [depositBalance, setDepositBalance] = useState<number | null>(null);
  const [depositLoading, setDepositLoading] = useState(false);
  const [depositFailed, setDepositFailed] = useState(false);
  const lastCapRef = useRef<string>('');

  useEffect(() => {
    if (!depositSelected || !depositPay || depositPay.propertyId === '') {
      setDepositBalance(null);
      setDepositFailed(false);
      setDepositLoading(false);
      return;
    }
    let cancelled = false;
    setDepositLoading(true);
    setDepositFailed(false);
    void depositPay.supabase
      .rpc('get_owner_deposit_balance' as never, {
        p_property_id: depositPay.propertyId,
      } as never)
      .then((res) => {
        if (cancelled) return;
        if (res.error) {
          setDepositBalance(null);
          setDepositFailed(true);
        } else {
          setDepositBalance(firstDepositBalance(res.data as never).balance_eur);
          setDepositFailed(false);
        }
        setDepositLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [depositSelected, depositPay?.propertyId, depositPay?.supabase]);

  useEffect(() => {
    if (!depositSelected || depositBalance == null || !depositPay) return;
    const amount = parseAmount(depositPay.amount);
    if (!(amount > 0)) return;
    if (amount <= depositBalance + 1e-9) return;
    const capped = formatCap(depositBalance);
    if (capped === lastCapRef.current && capped === String(depositPay.amount).trim()) return;
    lastCapRef.current = capped;
    depositPay.onAmountChange(capped);
  }, [depositSelected, depositBalance, depositPay?.amount, depositPay?.onAmountChange]);

  function handleMethodChange(nextMethod: string) {
    onChange({ ...values, paymentMethod: nextMethod });
    if (
      allowClientDeposit &&
      nextMethod === CLIENT_DEPOSIT_PAYMENT_METHOD &&
      depositPay &&
      depositBalance != null
    ) {
      const amount = parseAmount(depositPay.amount);
      if (amount > depositBalance + 1e-9) {
        const capped = formatCap(depositBalance);
        lastCapRef.current = capped;
        depositPay.onAmountChange(capped);
      }
    }
  }

  return (
    <div className="space-y-3">
      <label className="block text-sm text-secondary">
        {t('receipt.payerName')}
        <input
          className={`mt-1 block w-full ${fieldClass}`}
          value={values.payerName}
          placeholder={defaultPayerHint || t('receipt.payerPlaceholder')}
          onChange={(e) => onChange({ ...values, payerName: e.target.value })}
        />
      </label>
      <label className="block text-sm text-secondary">
        {t('receipt.paymentMethod')}
        <select
          className={`mt-1 block w-full ${fieldClass}`}
          value={values.paymentMethod}
          onChange={(e) => handleMethodChange(e.target.value)}
        >
          <option value="">{t('receipt.methodUnspecified')}</option>
          <option value="cash">{t('receipt.methodCash')}</option>
          <option value="bank">{t('receipt.methodBank')}</option>
          <option value="card">{t('receipt.methodCard')}</option>
          {allowClientDeposit ? (
            <option value="client_deposit">{t('receipt.methodClientDeposit')}</option>
          ) : null}
        </select>
      </label>
      {depositSelected ? (
        <p
          className={`rounded-lg border px-3 py-2 text-xs ${
            depositFailed
              ? 'border-danger/25 bg-danger-bg text-danger'
              : depositBalance != null && depositBalance <= 0
                ? 'border-warning/30 bg-warning-bg text-warning'
                : 'border-success/25 bg-success-bg text-success'
          }`}
        >
          {depositLoading
            ? t('common.loading')
            : depositFailed
              ? t('receipt.depositBalanceUnavailable')
              : depositBalance != null && depositBalance <= 0
                ? t('receipt.depositBalanceEmpty')
                : t('receipt.depositBalanceAvailable', {
                    amount: formatEur(depositBalance ?? 0, locale),
                  })}
        </p>
      ) : null}
      <label className="block text-sm text-secondary">
        {t('receipt.externalRef')}
        <input
          className={`mt-1 block w-full ${fieldClass}`}
          value={values.externalRef}
          placeholder={t('receipt.externalRefHint')}
          onChange={(e) => onChange({ ...values, externalRef: e.target.value })}
        />
      </label>
    </div>
  );
}

export const emptyReceiptPayFields = (): PaymentReceiptPayFieldValues => ({
  payerName: '',
  paymentMethod: '',
  isAdvance: false,
  externalRef: '',
});
