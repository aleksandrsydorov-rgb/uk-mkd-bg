'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { presentLedgerOperationNote, presentLedgerOperationStatus } from '@/lib/financeLedgerPresent';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import {
  buildSupportFeeHistoryRows,
  supportFeeHistoryKindLabelKey,
} from '@/lib/supportFeeRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { LedgerPaymentReceiptCell } from '@/components/paymentReceipts/LedgerPaymentReceiptCell';
import type { WaterFinanceKindFilter } from '@/components/admin/HistoryJournalFilterBar';

type LedgerRow = {
  id: number;
  kind: string;
  amount: number;
  note: string | null;
  reversal_reason?: string | null;
  period?: string | null;
  recorded_by?: string | null;
  created_at: string;
  property_id: number;
};

function inDateRange(iso: string, from: string, to: string) {
  const day = iso.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function isChargeKind(kind: string) {
  return (
    kind === 'charge' ||
    kind === 'adjustment_debit' ||
    kind === 'adjustment_credit' ||
    kind === 'opening_obligation' ||
    kind === 'late_penalty' ||
    kind === 'early_discount' ||
    kind === 'assessment_void' ||
    kind === 'assessment_restore'
  );
}

function isPaymentKind(kind: string) {
  return (
    kind === 'payment' ||
    kind === 'payment_reversal' ||
    kind === 'opening_historical_settlement' ||
    kind === 'opening_credit' ||
    kind === 'late_increase_waive'
  );
}

/**
 * Support-fee ledger journal for one apartment — used inside history WorkplaceCardShell.
 */
export function AdminSupportFeeApartmentFinanceHistory({
  supabase,
  propertyId,
  apartmentNumber,
  onFillUk,
  periodFrom = '',
  periodTo = '',
  kindFilter = 'all',
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  apartmentNumber?: string | number | null;
  onFillUk?: () => void;
  periodFrom?: string;
  periodTo?: string;
  kindFilter?: WaterFinanceKindFilter;
}) {
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('support_fee_ledger')
      .select('id, kind, amount, note, reversal_reason, period, recorded_by, created_at, property_id')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false })
      .limit(300);
    setLoading(false);
    if (qErr) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    setRows((data as LedgerRow[]) ?? []);
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const filtered = rows.filter((r) => {
      if (!inDateRange(r.created_at, periodFrom, periodTo)) return false;
      if (kindFilter === 'charges' && !isChargeKind(r.kind)) return false;
      if (kindFilter === 'payments' && !isPaymentKind(r.kind)) return false;
      return true;
    });
    return buildSupportFeeHistoryRows(
      filtered,
      new Map([[propertyId, apartmentNumber ?? propertyId]]),
    );
  }, [apartmentNumber, kindFilter, periodFrom, periodTo, propertyId, rows]);

  if (loading) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  if (error) return <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>;
  if (visible.length === 0) return <AdminEmptyState title={t('admin.feeNoLedger')} />;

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
          {visible.map((h) => {
            const raw = rows.find((r) => r.id === h.id);
            const statusLabel = presentLedgerOperationStatus(
              { kind: raw?.kind ?? h.historyKind, note: raw?.note ?? null },
              t,
            );
            const noteBase = presentLedgerOperationNote(
              {
                kind: raw?.kind ?? '',
                note: raw?.note ?? h.basis,
              },
              t,
            );
            const periodLine = raw?.period || h.period;
            const note =
              periodLine && noteBase && noteBase !== '—'
                ? `${noteBase} · ${periodLine}`
                : periodLine && (!noteBase || noteBase === '—')
                  ? String(periodLine)
                  : noteBase;
            return (
              <tr key={h.id} className={adminTableRowClass}>
                <td className={`${adminTableCellClass} tabular-nums whitespace-nowrap`}>
                  {formatOwnerDate(h.createdAt, locale)}
                </td>
                <td className={adminTableCellClass}>{t(supportFeeHistoryKindLabelKey(h.historyKind))}</td>
                <td className={`${adminTableCellClass} text-right tabular-nums whitespace-nowrap`}>
                  {formatEurAmount(h.amount, locale)}
                </td>
                <td className={adminTableCellClass}>{statusLabel || '—'}</td>
                <td className={`${adminTableCellClass} text-center align-middle`}>
                  {raw?.kind === 'payment' ? (
                    <LedgerPaymentReceiptCell
                      supabase={supabase}
                      module="support_fee"
                      ledgerId={String(h.id)}
                      kind={raw.kind}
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
