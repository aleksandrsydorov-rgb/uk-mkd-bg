'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import type { SupportFeeEntry } from '@/lib/finance';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import { supportLedgerKindLabelKey } from '@/lib/supportFeeReversal';
import { StatusBadge } from '@/components/account/ownerUi';

function isCreditKind(kind: string): boolean {
  return (
    kind === 'payment' ||
    kind === 'early_discount' ||
    kind === 'late_increase_waive' ||
    kind === 'adjustment_credit' ||
    kind === 'opening_credit' ||
    kind === 'opening_historical_settlement'
  );
}

function periodYear(period: string | null | undefined): number | null {
  if (!period) return null;
  const m = String(period).match(/(19|20)\d{2}/);
  if (!m) return null;
  const y = Number(m[0]);
  return Number.isFinite(y) ? y : null;
}

export function OwnerSupportFee({
  debt,
  overpayment,
  ledger,
}: {
  debt: number;
  overpayment: number;
  ledger: SupportFeeEntry[];
}) {
  const { t, dateLocale } = useI18n();
  const [historyOpen, setHistoryOpen] = useState(true);

  const rows = useMemo(() => {
    return [...ledger].sort((a, b) => {
      const ta = new Date(a.effective_at || a.created_at).getTime();
      const tb = new Date(b.effective_at || b.created_at).getTime();
      return tb - ta;
    });
  }, [ledger]);

  const debtAmt = Math.max(0, Number(debt) || 0);
  const overAmt = Math.max(0, Number(overpayment) || 0);
  const hasDebt = debtAmt > 0;
  const hasOver = overAmt > 0;

  function operationLabel(row: SupportFeeEntry): string {
    const kind = String(row.kind ?? '');
    if (kind === 'charge') {
      const year = periodYear(row.period);
      if (year != null) return t('account.sfChargeForYear', { year });
    }
    if (kind === 'payment') return t('account.sfPaymentReceived');
    return t(supportLedgerKindLabelKey(kind) as Parameters<typeof t>[0]);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface px-4 py-4 md:px-5">
          <p className="text-sm text-secondary">{t('account.sfDebt')}</p>
          <p
            className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums md:text-[2rem] ${
              hasDebt ? 'text-danger' : 'text-muted'
            }`}
          >
            {formatEurAmount(debtAmt, dateLocale)}
          </p>
          {hasDebt ? (
            <div className="mt-3">
              <StatusBadge label={t('account.sfHasDebt')} tone="danger" />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted">{t('account.supportFee')}</p>
        </div>

        <div className="rounded-xl border border-border bg-surface px-4 py-4 md:px-5">
          <p className="text-sm text-secondary">{t('account.overpay')}</p>
          <p
            className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums md:text-[2rem] ${
              hasOver ? 'text-success' : 'text-muted'
            }`}
          >
            {formatEurAmount(overAmt, dateLocale)}
          </p>
          <p className={`mt-3 text-xs ${hasOver ? 'text-success' : 'text-muted'}`}>
            {hasOver ? t('account.sfAdvancePaid') : t('account.sfAdvanceNotPaid')}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left md:px-5"
          onClick={() => setHistoryOpen((v) => !v)}
          aria-expanded={historyOpen}
        >
          <span className="text-sm font-semibold text-foreground">
            {t('account.sfFinanceHistory')}
          </span>
          {historyOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          )}
        </button>

        {historyOpen ? (
          <div className="border-t border-border px-4 pb-4 pt-3 md:px-5">
            {rows.length === 0 ? (
              <p className="py-2 text-sm text-secondary">{t('account.feePaymentsEmpty')}</p>
            ) : (
              <>
                <div className="text-sm">
                  <div className="hidden border-b border-border pb-2 text-xs text-muted sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:gap-3">
                    <span className="font-medium">{t('account.sfColDate')}</span>
                    <span className="font-medium">{t('account.sfColOperation')}</span>
                    <span className="text-right font-medium">{t('account.sfColAmount')}</span>
                  </div>
                  <ul className="divide-y divide-border/70">
                    {rows.map((row) => {
                      const when = row.effective_at || row.created_at;
                      const credit = isCreditKind(String(row.kind ?? ''));
                      const amountCls = credit ? 'text-success' : 'text-foreground';
                      const amountText = `${credit ? '−' : '+'}${formatEurAmount(Number(row.amount), dateLocale)}`;
                      return (
                        <li
                          key={row.id}
                          className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:items-baseline"
                        >
                          <span className="text-secondary tabular-nums sm:col-start-1">
                            {formatOwnerDate(when, dateLocale)}
                          </span>
                          <span className={`justify-self-end text-right tabular-nums font-medium sm:hidden ${amountCls}`}>
                            {amountText}
                          </span>
                          <span className="col-span-2 text-foreground sm:col-span-1 sm:col-start-2">
                            {operationLabel(row)}
                          </span>
                          <span
                            className={`hidden tabular-nums font-medium sm:col-start-3 sm:block sm:justify-self-end sm:text-right ${amountCls}`}
                          >
                            {amountText}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <p className="mt-3 text-xs text-muted">{t('account.sfHistoryHint')}</p>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
