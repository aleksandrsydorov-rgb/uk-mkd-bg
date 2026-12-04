'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatEur } from '@/lib/utilities';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  firstDepositBalance,
  ownerDepositTargetModuleLabel,
  type OwnerDepositBalance,
  type OwnerDepositLedgerRow,
} from '@/lib/ownerDeposit';

function kindLabel(kind: string, t: (key: string) => string) {
  if (kind === 'top_up' || kind === 'top_up_request') return t('account.depositKindTopUp');
  if (kind === 'spend') return t('account.depositKindSpend');
  if (kind === 'manual_debit') return t('account.depositKindManualDebit');
  if (kind === 'refund' || kind === 'refund_request') return t('account.depositKindRefund');
  return kind;
}

function statusLabel(status: string, t: (key: string) => string) {
  if (status === 'pending') return t('account.depositStatusPending');
  if (status === 'posted') return t('account.depositStatusPosted');
  if (status === 'rejected') return t('account.depositStatusRejected');
  if (status === 'cancelled') return t('account.depositStatusCancelled');
  return status;
}

export function OwnerDepositWallet({
  supabase,
  propertyId,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
}) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<OwnerDepositBalance>(firstDepositBalance(null));
  const [ledger, setLedger] = useState<OwnerDepositLedgerRow[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [balRes, ledRes] = await Promise.all([
        supabase.rpc('get_owner_deposit_balance' as never, {
          p_property_id: propertyId,
        } as never),
        supabase.rpc('owner_list_deposit_ledger' as never, {
          p_property_id: propertyId,
          p_limit: 50,
        } as never),
      ]);
      if (balRes.error) throw balRes.error;
      if (ledRes.error) throw ledRes.error;
      setBalance(firstDepositBalance(balRes.data as OwnerDepositBalance[] | null));
      setLedger((ledRes.data as OwnerDepositLedgerRow[] | null) ?? []);
    } catch (err) {
      setError(
        toUserFacingMessage(err, t, {
          context: 'finance',
          fallback: t('common.errFinance'),
        }),
      );
    } finally {
      setLoading(false);
    }
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      {error ? (
        <div className="rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="rounded-xl border border-border bg-background px-4 py-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          {t('account.depositBalance')}
        </p>
        <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-foreground">
          {loading ? t('common.loading') : formatEur(balance.balance_eur, locale)}
        </p>
        <p className="mt-2 text-sm text-secondary">{t('account.depositLead')}</p>
      </div>

      <div className="rounded-xl border border-border bg-background px-4 py-4">
        <p className="text-sm font-semibold text-foreground">{t('account.depositHistory')}</p>
        {loading ? (
          <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
        ) : ledger.length === 0 ? (
          <p className="mt-3 text-sm text-secondary">{t('account.depositHistoryEmpty')}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {ledger.map((row) => {
              const credit = row.kind === 'top_up' || row.kind === 'top_up_request';
              const moduleLabel = ownerDepositTargetModuleLabel(row.target_module, t);
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {kindLabel(row.kind, t)}
                      <span className="ml-2 text-xs font-normal text-muted">
                        {statusLabel(row.status, t)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-secondary">
                      {formatOwnerDate(row.created_at, locale)}
                      {row.reason ? ` · ${row.reason}` : ''}
                      {row.note ? ` · ${row.note}` : ''}
                      {moduleLabel ? ` · ${moduleLabel}` : ''}
                    </p>
                  </div>
                  <p
                    className={`shrink-0 tabular-nums font-semibold ${
                      credit ? 'text-success' : 'text-danger'
                    }`}
                  >
                    {credit ? '+' : '−'}
                    {formatEur(Number(row.amount_eur), locale)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
