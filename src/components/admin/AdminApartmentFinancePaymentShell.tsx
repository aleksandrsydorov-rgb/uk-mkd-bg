'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApartmentFinanceSectionKey } from '@/lib/apartmentFinanceSummary';
import { formatPropertyIdentity, type PropertyIdentityFields } from '@/lib/propertyIdentity';
import { AdminModal } from '@/components/admin/AdminModal';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
} from '@/components/admin/AdminUi';
import {
  emptyReceiptPayFields,
  PaymentReceiptPayFields,
  type PaymentReceiptPayFieldValues,
} from '@/components/paymentReceipts/PaymentReceiptPayFields';
import { PaymentSuccessBanner } from '@/components/paymentReceipts/PaymentReceiptActions';
import {
  finishReceiptForPayment,
  prepareReceiptIntentFromFields,
} from '@/lib/paymentReceipts/afterPayment';
import type { PaymentReceiptRow } from '@/lib/paymentReceipts/types';
import {
  guardDepositPaymentAmount,
  isClientDepositMethod,
  ledgerIdFromDepositOrPaymentRpc,
  recordPaymentMaybeFromDeposit,
  type OwnerDepositModule,
} from '@/lib/ownerDeposit';
import { formatEur } from '@/lib/utilities';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import { supportPaymentIdempotencySignature } from '@/lib/finance';
import {
  sofiaCalendarYmd,
  supportFeePayEffectiveAtIso,
} from '@/lib/supportFeePayDate';
import { SupportFeePaymentFields } from '@/components/admin/SupportFeePaymentFields';
import type { SupportFeePayQuoteView } from '@/components/admin/SupportFeePayCalcBlock';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { outstandingFromUtilityBalance } from '@/lib/financeReporting';
import { parseUtilityBalanceRpcRow } from '@/lib/apartmentFinanceSummary';
import type { UtilityBalance } from '@/lib/utilities';

function depositModuleForKey(key: ApartmentFinanceSectionKey): OwnerDepositModule {
  switch (key) {
    case 'support_fee':
      return 'support_fee';
    case 'capital':
      return 'capital_repair';
    case 'water':
      return 'water';
    case 'electricity':
      return 'electricity';
    case 'internet':
      return 'internet';
  }
}

function sectionLabelKey(key: ApartmentFinanceSectionKey): string {
  switch (key) {
    case 'support_fee':
      return 'admin.supportFee';
    case 'capital':
      return 'account.financeTabCapital';
    case 'water':
      return 'admin.water';
    case 'electricity':
      return 'admin.tabElectricity';
    case 'internet':
      return 'admin.tabInternet';
  }
}

function balanceRpcForKey(key: Exclude<ApartmentFinanceSectionKey, 'support_fee'>) {
  switch (key) {
    case 'capital':
      return 'get_capital_repair_balance' as const;
    case 'water':
      return 'get_water_balance' as const;
    case 'electricity':
      return 'get_electricity_balance' as const;
    case 'internet':
      return 'get_internet_balance' as const;
  }
}

/**
 * Register payment for one finance section without leaving the apartment card.
 * Overlay modal on top of the apartment popup; close returns to the same apartment.
 */
export function AdminApartmentFinancePaymentShell({
  open,
  supabase,
  property,
  sectionKey,
  supportOutstanding = 0,
  onClose,
  onPaid,
  onFillUk,
}: {
  open: boolean;
  supabase: SupabaseClient<Database>;
  property: PropertyIdentityFields & {
    id: number;
    apartment_number?: string | number | null;
    owner_name?: string | null;
  };
  sectionKey: ApartmentFinanceSectionKey;
  supportOutstanding?: number;
  onClose: () => void;
  onPaid?: () => void | Promise<void>;
  onFillUk?: () => void;
}) {
  const { t, locale } = useI18n();
  const fieldClass = adminFieldClass;
  const depositModule = depositModuleForKey(sectionKey);
  const isSupport = sectionKey === 'support_fee';

  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [payReceiptFields, setPayReceiptFields] =
    useState<PaymentReceiptPayFieldValues>(emptyReceiptPayFields);
  const [lastPayAmountLabel, setLastPayAmountLabel] = useState<string | null>(null);
  const [lastPayReceipt, setLastPayReceipt] = useState<PaymentReceiptRow | null>(null);
  const [balance, setBalance] = useState<UtilityBalance | null>(null);
  const [payEffectiveDate, setPayEffectiveDate] = useState(() => sofiaCalendarYmd());
  const [payAmountDirty, setPayAmountDirty] = useState(false);
  const [payQuote, setPayQuote] = useState<SupportFeePayQuoteView | null>(null);
  const [billingYear, setBillingYear] = useState<number | null>(null);
  const payKeyRef = useRef(crypto.randomUUID());
  const sfPayKeyRef = useRef<{ key: string; sig: string } | null>(null);

  const sectionLabel = t(sectionLabelKey(sectionKey));
  const debtHint = useMemo(() => {
    if (isSupport) {
      if (payQuote?.earlyEligible && payQuote.amountDue > 0) return payQuote.amountDue;
      return Math.max(0, Number(supportOutstanding) || 0);
    }
    if (!balance) return 0;
    return outstandingFromUtilityBalance(balance);
  }, [balance, isSupport, payQuote, supportOutstanding]);

  const resetForm = useCallback(() => {
    setPayAmount('');
    setPayNote('');
    setPayAmountDirty(false);
    setPayReceiptFields(emptyReceiptPayFields());
    setError(null);
    setSuccess(null);
    setLastPayAmountLabel(null);
    setLastPayReceipt(null);
    setPayEffectiveDate(sofiaCalendarYmd());
    setPayQuote(null);
    payKeyRef.current = crypto.randomUUID();
    sfPayKeyRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      // Reset after paint/async tick so the effect body itself does not setState.
      resetForm();
      if (cancelled) return;
      if (isSupport) {
        const year = new Date().getFullYear();
        setBillingYear(year);
        const { data, error: qErr } = await supabase.rpc('quote_support_fee_year_payment', {
          p_property_id: property.id,
          p_billing_year: year,
          p_effective_at: supportFeePayEffectiveAtIso(sofiaCalendarYmd()),
        });
        if (cancelled) return;
        if (qErr) {
          console.warn('quote_support_fee_year_payment', qErr.message);
          const due = Math.max(0, Number(supportOutstanding) || 0);
          if (due > 0) setPayAmount(due.toFixed(2));
          return;
        }
        const row = (data ?? null) as Record<string, unknown> | null;
        if (!row || row.ok === false) {
          const due = Math.max(0, Number(supportOutstanding) || 0);
          if (due > 0) setPayAmount(due.toFixed(2));
          return;
        }
        const view: SupportFeePayQuoteView = {
          billingYear: Number(row.billing_year),
          baseAmount: Number(row.base_amount) || 0,
          discountPercent: Number(row.discount_percent) || 0,
          discountAmount: Number(row.discount_amount) || 0,
          discountBasis: String(row.discount_basis ?? 'none'),
          surchargePercent: Number(row.surcharge_percent) || 0,
          surchargeAmount: Number(row.surcharge_amount) || 0,
          surchargeBasis: String(row.surcharge_basis ?? 'none'),
          obligation: Number(row.obligation) || 0,
          paid: Number(row.paid) || 0,
          amountDue: Number(row.amount_due) || 0,
          otherYearsOutstanding: Number(row.other_years_outstanding) || 0,
          earlyEligible: Boolean(row.early_eligible),
        };
        setPayQuote(view);
        setBillingYear(view.billingYear);
        if (view.amountDue > 0) setPayAmount(view.amountDue.toFixed(2));
        else {
          const due = Math.max(0, Number(supportOutstanding) || 0);
          if (due > 0) setPayAmount(due.toFixed(2));
        }
        return;
      }
      const rpc = balanceRpcForKey(sectionKey);
      const { data, error: balErr } = await supabase.rpc(rpc, { p_property_id: property.id });
      if (cancelled) return;
      if (balErr) {
        console.warn(rpc, balErr.message);
        setBalance(null);
        return;
      }
      const bal = parseUtilityBalanceRpcRow(data);
      setBalance(bal);
      const due = bal ? outstandingFromUtilityBalance(bal) : 0;
      if (due > 0) setPayAmount(due.toFixed(2));
    })();
    return () => {
      cancelled = true;
    };
  }, [isSupport, open, property.id, resetForm, sectionKey, supabase, supportOutstanding]);

  useEffect(() => {
    if (!open || !isSupport || billingYear == null) return;
    let cancelled = false;
    void (async () => {
      const { data, error: qErr } = await supabase.rpc('quote_support_fee_year_payment', {
        p_property_id: property.id,
        p_billing_year: billingYear,
        p_effective_at: supportFeePayEffectiveAtIso(payEffectiveDate),
      });
      if (cancelled) return;
      if (qErr || !data) return;
      const row = data as Record<string, unknown>;
      if (row.ok === false) return;
      const view: SupportFeePayQuoteView = {
        billingYear: Number(row.billing_year),
        baseAmount: Number(row.base_amount) || 0,
        discountPercent: Number(row.discount_percent) || 0,
        discountAmount: Number(row.discount_amount) || 0,
        discountBasis: String(row.discount_basis ?? 'none'),
        surchargePercent: Number(row.surcharge_percent) || 0,
        surchargeAmount: Number(row.surcharge_amount) || 0,
        surchargeBasis: String(row.surcharge_basis ?? 'none'),
        obligation: Number(row.obligation) || 0,
        paid: Number(row.paid) || 0,
        amountDue: Number(row.amount_due) || 0,
        otherYearsOutstanding: Number(row.other_years_outstanding) || 0,
        earlyEligible: Boolean(row.early_eligible),
      };
      setPayQuote(view);
      if (!payAmountDirty && view.amountDue > 0) {
        setPayAmount(view.amountDue.toFixed(2));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [billingYear, isSupport, open, payAmountDirty, payEffectiveDate, property.id, supabase]);

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (payBusy) return;
    const amount = Number(payAmount);
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    setPayBusy(true);
    setLastPayReceipt(null);
    setError(null);
    setSuccess(null);
    try {
      let payAmountEur = amount;
      if (isClientDepositMethod(payReceiptFields.paymentMethod)) {
        const guard = await guardDepositPaymentAmount(supabase, property.id, amount);
        if (!guard.ok) {
          if (guard.reason === 'exceeds') {
            setPayAmount(guard.balanceEur.toFixed(2));
            setPayAmountDirty(true);
            setError(
              t('receipt.depositExceedsBalance', {
                amount: formatEur(guard.balanceEur, locale),
              }),
            );
          } else if (guard.reason === 'empty') {
            setError(t('receipt.depositBalanceEmpty'));
          } else {
            setError(t('receipt.depositBalanceUnavailable'));
          }
          return;
        }
        payAmountEur = guard.amountEur;
      }

      let idem: string;
      let supportArgs: Record<string, unknown> | undefined;
      if (isSupport) {
        const ymd = payEffectiveDate;
        const note = payNote.trim();
        const sig = supportPaymentIdempotencySignature({
          mode: 'regular',
          propertyId: property.id,
          amount: payAmountEur,
          note: `${note}|${ymd}|y${billingYear ?? ''}`,
        });
        if (!sfPayKeyRef.current || sfPayKeyRef.current.sig !== sig) {
          sfPayKeyRef.current = { key: crypto.randomUUID(), sig };
        }
        idem = sfPayKeyRef.current.key;
        const depositPay = isClientDepositMethod(payReceiptFields.paymentMethod);
        supportArgs = depositPay
          ? undefined
          : {
              p_effective_at: supportFeePayEffectiveAtIso(ymd),
              p_billing_year: billingYear,
            };
      } else {
        idem = payKeyRef.current;
      }

      const intentErr = await prepareReceiptIntentFromFields(supabase, idem, payReceiptFields);
      if (intentErr) {
        setError(
          toUserFacingMessage(intentErr, t, {
            context: 'finance',
            fallback: t('admin.errReceiptPrepare'),
          }),
        );
        return;
      }

      const { data: payData, error: rpcErr } = await recordPaymentMaybeFromDeposit(supabase, {
        paymentMethod: payReceiptFields.paymentMethod,
        module: depositModule,
        propertyId: property.id,
        amountEur: payAmountEur,
        note: payNote.trim() || null,
        idempotencyKey: idem,
        supportArgs,
      });
      if (rpcErr) {
        setError(
          toUserFacingMessage(rpcErr, t, { context: 'finance', fallback: t('common.errFinance') }),
        );
        return;
      }

      const ledgerId = ledgerIdFromDepositOrPaymentRpc(payData);
      const amountLabel = isSupport
        ? formatEurAmount(payAmountEur, locale)
        : formatEur(payAmountEur, locale);
      setLastPayAmountLabel(amountLabel);
      const finished = await finishReceiptForPayment(supabase, depositModule, ledgerId);
      setLastPayReceipt(finished.receipt);
      payKeyRef.current = crypto.randomUUID();
      sfPayKeyRef.current = null;
      setPayAmount('');
      setPayNote('');
      setPayAmountDirty(false);
      setPayReceiptFields(emptyReceiptPayFields());
      setPayEffectiveDate(sofiaCalendarYmd());
      setSuccess(
        finished.pdfError && finished.receipt
          ? t('receipt.paySavedPdfFailed')
          : t('receipt.payRegistered', { amount: amountLabel }),
      );
      await onPaid?.();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('common.errFinance') }));
    } finally {
      setPayBusy(false);
    }
  }

  function goFillUk() {
    if (onFillUk) onFillUk();
    else window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
  }

  return (
    <AdminModal
      open={open}
      size="lg"
      title={t('admin.recordPayment')}
      titleMeta={
        <span>
          {formatPropertyIdentity(property, t)}
          {' · '}
          {sectionLabel}
        </span>
      }
      closeLabel={t('common.close')}
      onClose={onClose}
      onRequestClose={onClose}
      entityKey={`${property.id}:${sectionKey}`}
    >
      <div className="space-y-4">
        {error ? (
          <AdminInlineAlert tone="danger" onDismiss={() => setError(null)}>
            {error}
          </AdminInlineAlert>
        ) : null}
        {success && lastPayAmountLabel ? (
          <AdminInlineAlert tone="success" onDismiss={() => setSuccess(null)}>
            {success}
          </AdminInlineAlert>
        ) : null}

        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-muted">{t('admin.utilFinApartment')}</dt>
          <dd>
            {formatPropertyIdentity(property, t)}
            {property.owner_name ? ` — ${property.owner_name}` : ''}
          </dd>
          <dt className="text-muted">{t('admin.utilFinService')}</dt>
          <dd>{sectionLabel}</dd>
          <dt className="text-muted">{t('admin.aptFinanceDebtCol')}</dt>
          <dd className="tabular-nums">
            {debtHint > 0 ? formatEur(debtHint, locale) : formatEur(0, locale)}
          </dd>
        </dl>

        {lastPayAmountLabel ? (
          <PaymentSuccessBanner
            amountLabel={lastPayAmountLabel}
            receipt={lastPayReceipt}
            supabase={supabase}
            onFillUk={goFillUk}
            onReceiptChange={setLastPayReceipt}
          />
        ) : null}

        <form onSubmit={(e) => void handlePay(e)} className="space-y-3">
          {isSupport ? (
            <SupportFeePaymentFields
              fieldClass={fieldClass}
              effectiveDate={payEffectiveDate}
              onEffectiveDate={(ymd) => {
                setPayEffectiveDate(ymd);
              }}
              amount={payAmount}
              onAmount={setPayAmount}
              amountDirty={payAmountDirty}
              onAmountDirty={setPayAmountDirty}
              suggestedDue={payQuote?.amountDue ?? (debtHint > 0 ? debtHint : null)}
              note={payNote}
              onNote={setPayNote}
              busy={payBusy}
              showFillDue
            />
          ) : (
            <>
              <label className="block text-xs text-secondary">
                {t('admin.amountEur')}
                <input
                  className={`mt-1 ${fieldClass}`}
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                  disabled={payBusy}
                />
                <span className="mt-1 block text-[11px] text-muted">{t('admin.utilFinAmountHint')}</span>
              </label>
              <label className="block text-xs text-secondary">
                {t('admin.noteOptional')}
                <input
                  className={`mt-1 ${fieldClass}`}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  disabled={payBusy}
                />
              </label>
            </>
          )}

          <PaymentReceiptPayFields
            values={payReceiptFields}
            onChange={setPayReceiptFields}
            fieldClass={fieldClass}
            defaultPayerHint={property.owner_name ?? undefined}
            depositPay={{
              supabase,
              propertyId: property.id,
              amount: payAmount,
              onAmountChange: (next) => {
                setPayAmount(next);
                setPayAmountDirty(true);
              },
            }}
          />

          <div className="flex flex-wrap gap-2">
            <AdminPrimaryButton type="submit" disabled={payBusy}>
              {payBusy ? t('receipt.forming') : t('admin.recordPayment')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" disabled={payBusy} onClick={onClose}>
              {t('common.close')}
            </AdminSecondaryButton>
          </div>
        </form>
      </div>
    </AdminModal>
  );
}
