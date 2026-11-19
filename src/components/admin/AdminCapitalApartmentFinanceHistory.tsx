'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { presentLedgerOperationNote, presentLedgerOperationStatus } from '@/lib/financeLedgerPresent';
import {
  capitalLedgerSofiaYmd,
  capitalOpsHistoryTitleKey,
  filterCapitalLedgerRows,
  type CapitalLedgerKindFilter,
} from '@/lib/capitalRepairUi';
import { formatEur, type CapitalLedger } from '@/lib/utilities';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { LedgerPaymentReceiptCell } from '@/components/paymentReceipts/LedgerPaymentReceiptCell';

/**
 * Capital-repair ledger journal for one apartment — inside history WorkplaceCardShell.
 */
export function AdminCapitalApartmentFinanceHistory({
  supabase,
  propertyId,
  onFillUk,
  periodFrom = '',
  periodTo = '',
  kindFilter = 'all',
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  onFillUk?: () => void;
  periodFrom?: string;
  periodTo?: string;
  kindFilter?: CapitalLedgerKindFilter;
}) {
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<CapitalLedger[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('capital_repair_ledger')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false })
      .limit(300);
    setLoading(false);
    if (qErr) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    setRows((data ?? []) as CapitalLedger[]);
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const inWindow = rows.filter((row) => {
      const ymd = capitalLedgerSofiaYmd(row.created_at);
      if (periodFrom && ymd < periodFrom) return false;
      if (periodTo && ymd > periodTo) return false;
      return true;
    });
    return filterCapitalLedgerRows(inWindow, kindFilter);
  }, [kindFilter, periodFrom, periodTo, rows]);

  if (loading) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  if (error) return <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>;
  if (visible.length === 0) return <AdminEmptyState title={t('admin.capitalHistoryEmpty')} />;

  return (
    <AdminTableShell>
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className={adminTableHeadRowClass}>
            <th className={adminTableCellClass}>{t('admin.date')}</th>
            <th className={adminTableCellClass}>{t('admin.kind')}</th>
            <th className={`${adminTableCellClass} text-right`}>{t('admin.amount')}</th>
            <th className={adminTableCellClass}>{t('admin.status')}</th>
            <th className={`${adminTableCellClass} w-[9.5rem] text-center`}>{t('receipt.document')}</th>
            <th className={adminTableCellClass}>{t('admin.note')}</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => {
            const statusLabel = presentLedgerOperationStatus(
              { kind: row.kind, note: row.note },
              t,
            );
            const note = presentLedgerOperationNote({ kind: row.kind, note: row.note }, t);
            return (
              <tr key={row.id} className={adminTableRowClass}>
                <td className={`${adminTableCellClass} tabular-nums whitespace-nowrap`}>
                  {formatOwnerDate(row.created_at, locale)}
                </td>
                <td className={adminTableCellClass}>{t(capitalOpsHistoryTitleKey(row.kind))}</td>
                <td className={`${adminTableCellClass} text-right tabular-nums whitespace-nowrap`}>
                  {formatEur(Number(row.amount_eur), locale)}
                </td>
                <td className={adminTableCellClass}>{statusLabel || '—'}</td>
                <td className={`${adminTableCellClass} text-center align-middle`}>
                  {String(row.kind ?? '') === 'payment' ? (
                    <LedgerPaymentReceiptCell
                      supabase={supabase}
                      module="capital_repair"
                      ledgerId={String(row.id)}
                      kind={row.kind}
                      onFillUk={onFillUk}
                    />
                  ) : (
                    '—'
                  )}
                </td>
                <td className={`${adminTableCellClass} text-left text-secondary`}>
                  {note?.trim() ? note : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </AdminTableShell>
  );
}