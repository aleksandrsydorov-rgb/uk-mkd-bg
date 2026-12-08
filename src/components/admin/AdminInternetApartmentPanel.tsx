'use client';

/**
 * Apartment card → Internet tab: service status + balance + compact ops history.
 * Read-only snapshot from internet_subscriptions + get_internet_balance + internet_ledger.
 * Payment opens the existing Internet payments workplace (parent navigates).
 */

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { isMissingRelation } from '@/lib/polls';
import { formatEur, type UtilityBalance } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  apartmentUtilityMoneyAmountClass,
  moneyCellsFromUtilityBalance,
  parseUtilityBalanceRpcRow,
  type ApartmentFinanceMoneyCell,
} from '@/lib/apartmentFinanceSummary';
import { internetPaidThroughEffectiveClient, internetStatusMessageKey } from '@/lib/internet';
import { sofiaTodayIsoDate } from '@/lib/tariffs';
import { formatOwnerDate } from '@/lib/ownerFormat';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  adminBtnPrimaryClass,
  adminCardClass,
} from '@/components/admin/AdminUi';
import { AdminInternetApartmentFinanceHistory } from '@/components/admin/AdminInternetApartmentFinanceHistory';

function formatMoneyCell(cell: ApartmentFinanceMoneyCell, locale: string) {
  if (cell.status === 'missing') return '—';
  return formatEur(cell.amount, locale);
}

export function AdminInternetApartmentPanel({
  supabase,
  propertyId,
  canRegisterPayment,
  onRegisterPayment,
  onFillUk,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  canRegisterPayment: boolean;
  onRegisterPayment: () => void;
  onFillUk?: () => void;
}) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [paidThroughDate, setPaidThroughDate] = useState<string | null>(null);
  const [balance, setBalance] = useState<UtilityBalance | null>(null);
  const [balanceOk, setBalanceOk] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let subRes = await supabase
      .from('internet_subscriptions')
      .select('status, period_start, period_end, opening_paid_through, billing_paused_on')
      .eq('property_id', propertyId)
      .maybeSingle();
    if (subRes.error && /billing_paused_on/i.test(String(subRes.error.message ?? ''))) {
      subRes = await supabase
        .from('internet_subscriptions')
        .select('status, period_start, period_end, opening_paid_through')
        .eq('property_id', propertyId)
        .maybeSingle();
    }
    const [periodsRes, balRes] = await Promise.all([
      supabase
        .from('internet_paid_periods')
        .select('period_start, period_end')
        .eq('property_id', propertyId)
        .order('period_end', { ascending: false })
        .limit(40),
      supabase.rpc('get_internet_balance', { p_property_id: propertyId }),
    ]);
    setLoading(false);

    if (subRes.error && !isMissingRelation(subRes.error, 'internet_subscriptions')) {
      setError(toUserFacingMessage(subRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setStatusLabel(null);
      setPaidThroughDate(null);
    } else if (!subRes.data) {
      setStatusLabel(null);
      setPaidThroughDate(null);
    } else {
      const sub = subRes.data as {
        status?: string | null;
        period_start?: string | null;
        period_end?: string | null;
        opening_paid_through?: string | null;
        billing_paused_on?: string | null;
      };
      setStatusLabel(t(internetStatusMessageKey(String(sub.status ?? 'inactive'))));

      const periodEnds: string[] = [];
      if (!periodsRes.error && Array.isArray(periodsRes.data)) {
        for (const row of periodsRes.data) {
          const end = String((row as { period_end?: string | null }).period_end ?? '').trim();
          if (end) periodEnds.push(end);
        }
      }
      if (sub.period_end) periodEnds.push(String(sub.period_end));
      setPaidThroughDate(
        internetPaidThroughEffectiveClient({
          periodEnds,
          openingPaidThrough: sub.opening_paid_through ?? null,
          billingPausedOn: sub.billing_paused_on ?? null,
          onDate: sofiaTodayIsoDate(),
        }),
      );
    }

    if (balRes.error && !isMissingRelation(balRes.error, 'get_internet_balance')) {
      setBalance(null);
      setBalanceOk(false);
      if (!subRes.error) {
        setError(toUserFacingMessage(balRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      }
    } else {
      setBalance(balRes.error ? null : parseUtilityBalanceRpcRow(balRes.data));
      setBalanceOk(!balRes.error);
    }
    setHistoryKey((n) => n + 1);
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = moneyCellsFromUtilityBalance(balance, {
    loaded: !loading && balanceOk,
    source: 'get_internet_balance',
  });
  const balanceCell: ApartmentFinanceMoneyCell =
    cells.debt.status === 'missing' && cells.overpay.status === 'missing'
      ? { status: 'missing' }
      : {
          status: 'value',
          amount: Math.abs(Number(balance?.balance_eur ?? 0)),
        };

  const serviceValue = loading
    ? '…'
    : statusLabel ?? t('admin.aptInternetServiceNoData');
  const paidThroughValue = loading
    ? '…'
    : paidThroughDate
      ? formatOwnerDate(paidThroughDate, locale)
      : '—';

  return (
    <div className="space-y-3">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <div className={`${adminCardClass} space-y-0 p-3`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-foreground">{t('admin.tabInternet')}</h4>
          {canRegisterPayment ? (
            <AdminPrimaryButton
              type="button"
              className={`${adminBtnPrimaryClass} min-h-10 px-3 py-2 text-sm`}
              onClick={onRegisterPayment}
            >
              {t('admin.recordPayment')}
            </AdminPrimaryButton>
          ) : null}
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-3 text-sm">
          <span className="text-secondary">{t('admin.aptInternetServiceState')}</span>
          <span className="min-w-0 font-medium text-foreground break-words">{serviceValue}</span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-3 text-sm">
          <span className="text-secondary">{t('admin.aptInternetPaidThrough')}</span>
          <span className="min-w-0 font-medium tabular-nums text-foreground break-words">
            {paidThroughValue}
          </span>
        </div>

        <div className="grid gap-3 pt-3 sm:grid-cols-3">
          <div className="min-w-0">
            <div className="text-xs text-secondary">{t('account.balance')}</div>
            <div className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
              {loading ? '…' : formatMoneyCell(balanceCell, locale)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-secondary">{t('admin.aptFinanceDebtCol')}</div>
            <div
              className={`mt-0.5 text-sm font-medium tabular-nums ${apartmentUtilityMoneyAmountClass(cells.debt, 'debt')}`}
              data-money-kind="debt"
            >
              {loading ? '…' : formatMoneyCell(cells.debt, locale)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-secondary">{t('admin.aptFinanceOverpayCol')}</div>
            <div
              className={`mt-0.5 text-sm font-medium tabular-nums ${apartmentUtilityMoneyAmountClass(cells.overpay, 'overpay')}`}
              data-money-kind="overpay"
            >
              {loading ? '…' : formatMoneyCell(cells.overpay, locale)}
            </div>
          </div>
        </div>
      </div>

      <div className={`${adminCardClass} p-3`}>
        <h4 className="mb-2 text-sm font-semibold text-foreground">
          {t('admin.utilFinOpsHistory')}
        </h4>
        <AdminInternetApartmentFinanceHistory
          key={historyKey}
          supabase={supabase}
          propertyId={propertyId}
          onFillUk={onFillUk}
          compactEmpty
        />
      </div>
    </div>
  );
}
