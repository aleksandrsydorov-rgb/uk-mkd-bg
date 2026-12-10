'use client';

/**
 * Apartment card → Electricity tab: balance + pay + day/night readings history.
 * Sources: get_electricity_balance, electricity_meters, meter_readings via pairElectricityReadings.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { isMissingRelation } from '@/lib/polls';
import { formatEur, formatKwh, type UtilityBalance } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatOwnerDate } from '@/lib/ownerFormat';
import {
  apartmentUtilityMoneyAmountClass,
  moneyCellsFromUtilityBalance,
  parseUtilityBalanceRpcRow,
  type ApartmentFinanceMoneyCell,
} from '@/lib/apartmentFinanceSummary';
import {
  pairElectricityReadings,
  type ElectricityMeter,
  type MeterReadingRow,
} from '@/lib/electricity';
import { presentMeterReadingSourceLabel } from '@/lib/meterReadingHistory';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminTableShell,
  adminBtnPrimaryClass,
  adminCardClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';

function formatMoneyCell(cell: ApartmentFinanceMoneyCell, locale: string) {
  if (cell.status === 'missing') return '—';
  return formatEur(cell.amount, locale);
}

export function AdminElectricityApartmentPanel({
  supabase,
  propertyId,
  canRegisterPayment,
  onRegisterPayment,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  canRegisterPayment: boolean;
  onRegisterPayment: () => void;
}) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<UtilityBalance | null>(null);
  const [balanceOk, setBalanceOk] = useState(false);
  const [meters, setMeters] = useState<ElectricityMeter[]>([]);
  const [readings, setReadings] = useState<MeterReadingRow[]>([]);
  const [staffNameByEmail, setStaffNameByEmail] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [balRes, metersRes, readingsRes] = await Promise.all([
      supabase.rpc('get_electricity_balance', { p_property_id: propertyId }),
      supabase
        .from('electricity_meters')
        .select(
          'id, property_id, meter_number, initial_day_reading, initial_night_reading, installed_at, retired_at, replacement_reason, assigned_by_email, created_at',
        )
        .eq('property_id', propertyId)
        .order('installed_at', { ascending: true }),
      supabase
        .from('meter_readings')
        .select('*')
        .eq('property_id', propertyId)
        .in('meter_type', ['electricity_day', 'electricity_night'])
        .order('reading_date', { ascending: false })
        .limit(500),
    ]);
    setLoading(false);

    if (balRes.error && !isMissingRelation(balRes.error, 'get_electricity_balance')) {
      setBalance(null);
      setBalanceOk(false);
      setError(toUserFacingMessage(balRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    } else {
      setBalance(balRes.error ? null : parseUtilityBalanceRpcRow(balRes.data));
      setBalanceOk(!balRes.error);
    }

    if (metersRes.error && !isMissingRelation(metersRes.error, 'electricity_meters')) {
      setMeters([]);
      setError(
        toUserFacingMessage(metersRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
      );
    } else {
      setMeters((metersRes.data ?? []) as ElectricityMeter[]);
    }

    if (readingsRes.error && !isMissingRelation(readingsRes.error, 'meter_readings')) {
      setReadings([]);
      if (!metersRes.error) {
        setError(
          toUserFacingMessage(readingsRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
        );
      }
    } else {
      setReadings((readingsRes.data ?? []) as unknown as MeterReadingRow[]);
    }
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const pairs = useMemo(
    () => pairElectricityReadings(readings, meters),
    [readings, meters],
  );

  const staffEmailsKey = useMemo(() => {
    const emails = new Set<string>();
    for (const pair of pairs) {
      if (pair.source !== 'staff') continue;
      const email = pair.submitted_by?.trim().toLowerCase();
      if (email) emails.add(email);
    }
    return [...emails].sort().join('\0');
  }, [pairs]);

  useEffect(() => {
    if (!staffEmailsKey) {
      setStaffNameByEmail({});
      return;
    }
    const emails = staffEmailsKey.split('\0').filter(Boolean);
    let cancelled = false;
    void (async () => {
      const { data, error: rpcErr } = await supabase.rpc('lookup_staff_display_names', {
        p_emails: emails,
      });
      if (cancelled) return;
      if (rpcErr || !Array.isArray(data)) {
        setStaffNameByEmail({});
        return;
      }
      const next: Record<string, string> = {};
      for (const row of data as Array<{ email?: string | null; name?: string | null }>) {
        const email = String(row.email ?? '')
          .trim()
          .toLowerCase();
        const name = String(row.name ?? '').trim();
        if (email && name) next[email] = name;
      }
      setStaffNameByEmail(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, staffEmailsKey]);

  const cells = moneyCellsFromUtilityBalance(balance, {
    loaded: !loading && balanceOk,
    source: 'get_electricity_balance',
  });
  const balanceCell: ApartmentFinanceMoneyCell =
    cells.debt.status === 'missing' && cells.overpay.status === 'missing'
      ? { status: 'missing' }
      : { status: 'value', amount: Math.abs(Number(balance?.balance_eur ?? 0)) };
  const balanceMissing = balanceCell.status === 'missing';

  const cell = 'py-1.5 px-2 align-middle';
  const colCompact = `${cell} w-[1%] whitespace-nowrap`;
  const colFlex = `${cell} min-w-[7rem]`;

  return (
    <div className="space-y-3">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <div className={`${adminCardClass} space-y-0 p-3`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-foreground">{t('admin.aptElBalanceTitle')}</h4>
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

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <div className="text-xs text-secondary">{t('admin.aptCurrentBalance')}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {loading ? '…' : formatMoneyCell(balanceCell, locale)}
            </div>
            {!loading && balanceMissing ? (
              <div className="mt-0.5 text-xs text-muted">{t('admin.aptBalanceAmountPending')}</div>
            ) : null}
          </div>
          <div className="min-w-0 space-y-2 border-t border-border pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-secondary">{t('admin.aptFinanceDebtCol')}</span>
              <span
                className={`font-medium tabular-nums ${apartmentUtilityMoneyAmountClass(cells.debt, 'debt')}`}
                data-money-kind="debt"
              >
                {loading ? '…' : formatMoneyCell(cells.debt, locale)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 text-sm">
              <span className="text-secondary">{t('admin.aptFinanceOverpayCol')}</span>
              <span
                className={`font-medium tabular-nums ${apartmentUtilityMoneyAmountClass(cells.overpay, 'overpay')}`}
                data-money-kind="overpay"
              >
                {loading ? '…' : formatMoneyCell(cells.overpay, locale)}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className={`${adminCardClass} space-y-2 p-3`}>
        <h4 className="text-sm font-semibold text-foreground">{t('admin.aptElReadingsTitle')}</h4>
        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : pairs.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.aptNoMeterReadings')}</p>
        ) : (
          <>
            <AdminTableShell>
              <table className="w-full min-w-[28rem] text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={`${colCompact} text-left font-medium`}>{t('admin.date')}</th>
                    <th className={`${colCompact} text-right font-medium`}>{t('admin.aptElDayKwh')}</th>
                    <th className={`${colCompact} text-right font-medium`}>{t('admin.aptElNightKwh')}</th>
                    <th className={`${colFlex} text-left font-medium`}>
                      {t('admin.waterReadingsColWho')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((pair, idx) => (
                    <tr
                      key={pair.key}
                      className={`${adminTableRowClass} ${idx === 0 ? 'bg-accent-bg/40' : ''}`}
                    >
                      <td className={colCompact}>
                        {pair.reading_date ? formatOwnerDate(pair.reading_date, locale) : '—'}
                      </td>
                      <td className={`${colCompact} text-right tabular-nums`}>
                        {pair.day != null ? formatKwh(pair.day, locale) : '—'}
                      </td>
                      <td className={`${colCompact} text-right tabular-nums`}>
                        {pair.night != null ? formatKwh(pair.night, locale) : '—'}
                      </td>
                      <td className={`${colFlex} break-words`}>
                        {presentMeterReadingSourceLabel(
                          {
                            source:
                              pair.source === 'owner' ||
                              pair.source === 'staff' ||
                              pair.source === 'system'
                                ? pair.source
                                : pair.submitted_by
                                  ? 'staff'
                                  : 'system',
                            submittedBy: pair.submitted_by,
                          },
                          t,
                          staffNameByEmail,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableShell>
            <p className="text-xs text-muted">{t('admin.aptElMultiMeterNote')}</p>
          </>
        )}
      </div>
    </div>
  );
}
