'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { formatEur } from '@/lib/utilities';
import {
  presentLedgerOperationKind,
  presentLedgerOperationNote,
} from '@/lib/financeLedgerPresent';
import { StatusBadge } from '@/components/account/ownerUi';

export type UtilityFinanceLedgerRow = {
  id: string;
  created_at: string;
  kind: string;
  amount_eur: number;
  note: string | null;
};

function isCreditKind(kind: string): boolean {
  return (
    kind === 'payment' ||
    kind === 'opening_historical_settlement' ||
    kind === 'adjustment_credit' ||
    kind === 'opening_credit'
  );
}

function operationLabel(
  row: UtilityFinanceLedgerRow,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  const presented = presentLedgerOperationKind({ kind: row.kind, note: row.note }, t);
  if (presented === t('admin.financeOpKindOpeningBalance')) {
    const noteLabel = presentLedgerOperationNote({ kind: row.kind, note: row.note }, t);
    if (noteLabel && noteLabel !== '—') return noteLabel;
    return presented;
  }
  if (row.kind === 'charge' || row.kind === 'opening_obligation' || row.kind === 'opening_debit') {
    const noteLabel = presentLedgerOperationNote({ kind: row.kind, note: row.note }, t);
    if (noteLabel && noteLabel !== '—') return noteLabel;
    return t('account.utilCharge');
  }
  if (row.kind === 'payment' || row.kind === 'opening_historical_settlement') {
    return t('account.sfPaymentReceived');
  }
  if (row.kind === 'adjustment_debit') return t('account.utilAdjDebit');
  if (row.kind === 'adjustment_credit' || row.kind === 'opening_credit') {
    return t('account.utilAdjCredit');
  }
  const noteLabel = presentLedgerOperationNote({ kind: row.kind, note: row.note }, t);
  if (noteLabel && noteLabel !== '—') return noteLabel;
  return presented;
}

export function OwnerUtilityFinanceSummary({
  moduleLabel,
  historyTitle,
  balanceEur,
  loading = false,
  ledger,
  emptyHistory,
}: {
  moduleLabel: string;
  historyTitle: string;
  balanceEur: number;
  loading?: boolean;
  ledger: UtilityFinanceLedgerRow[];
  emptyHistory: string;
}) {
  const { t, dateLocale } = useI18n();
  const [historyOpen, setHistoryOpen] = useState(true);

  const rows = useMemo(
    () =>
      [...ledger].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      ),
    [ledger],
  );

  const debtAmt = Math.max(0, Number(balanceEur) || 0);
  const overAmt = Math.max(0, -(Number(balanceEur) || 0));
  const hasDebt = debtAmt > 0;
  const hasOver = overAmt > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface px-4 py-4 md:px-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
            {t('account.sfDebt')}
          </p>
          <p
            className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums md:text-[2rem] ${
              hasDebt ? 'text-danger' : 'text-muted'
            }`}
          >
            {loading ? t('common.loading') : formatEur(debtAmt, dateLocale)}
          </p>
          {!loading ? (
            <div className="mt-3">
              <StatusBadge
                label={hasDebt ? t('account.sfHasDebt') : t('account.utilStatusSettled')}
                tone={hasDebt ? 'danger' : 'neutral'}
              />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted">{moduleLabel}</p>
        </div>

        <div className="rounded-xl border border-border bg-surface px-4 py-4 md:px-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
            {t('account.overpay')}
          </p>
          <p
            className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums md:text-[2rem] ${
              hasOver ? 'text-success' : 'text-muted'
            }`}
          >
            {loading ? t('common.loading') : formatEur(overAmt, dateLocale)}
          </p>
          {!loading ? (
            <div className="mt-3">
              <StatusBadge
                label={hasOver ? t('account.sfAdvancePaid') : t('account.sfAdvanceNotPaid')}
                tone={hasOver ? 'success' : 'neutral'}
              />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-muted">{moduleLabel}</p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left md:px-5"
          onClick={() => setHistoryOpen((v) => !v)}
          aria-expanded={historyOpen}
        >
          <span className="text-sm font-semibold text-foreground">{historyTitle}</span>
          {historyOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          )}
        </button>

        {historyOpen ? (
          <div className="border-t border-border px-4 pb-4 pt-3 md:px-5">
            {loading ? (
              <p className="py-2 text-sm text-muted">{t('common.loading')}</p>
            ) : rows.length === 0 ? (
              <p className="py-2 text-sm text-secondary">{emptyHistory}</p>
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
                      const credit = isCreditKind(String(row.kind ?? ''));
                      const amountCls = credit ? 'text-success' : 'text-danger';
                      const amountText = `${credit ? '−' : '+'}${formatEur(Number(row.amount_eur), dateLocale)}`;
                      return (
                        <li
                          key={row.id}
                          className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:items-baseline"
                        >
                          <span className="text-secondary tabular-nums sm:col-start-1">
                            {formatOwnerDate(row.created_at, dateLocale)}
                          </span>
                          <span className={`justify-self-end text-right tabular-nums font-medium sm:hidden ${amountCls}`}>
                            {amountText}
                          </span>
                          <span className="col-span-2 text-foreground sm:col-span-1 sm:col-start-2">
                            {operationLabel(row, t)}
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
