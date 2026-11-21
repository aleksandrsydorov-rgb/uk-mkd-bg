'use client';

/**
 * Apartment card → Water tab: balance + pay + meters with latest readings.
 * Sources: get_water_balance, water_meters, water_readings (same module rules).
 */

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { isMissingRelation } from '@/lib/polls';
import { formatEur, formatM3, type UtilityBalance } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatOwnerDate } from '@/lib/ownerFormat';
import {
  apartmentUtilityMoneyAmountClass,
  moneyCellsFromUtilityBalance,
  parseUtilityBalanceRpcRow,
  type ApartmentFinanceMoneyCell,
} from '@/lib/apartmentFinanceSummary';
import { presentMeterReadingStatus } from '@/lib/meterReadingHistory';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  StatusBadge,
  adminBtnPrimaryClass,
  adminCardClass,
} from '@/components/admin/AdminUi';

type WaterMeterRow = {
  id: string;
  meter_number: string;
  retired_at: string | null;
};

type WaterReadingRow = {
  id: string;
  meter_id: string;
  reading_date: string;
  previous_value: number;
  current_value: number;
  status: string | null;
  reversed_at: string | null;
  reading_kind: string | null;
  created_at: string | null;
};

function formatMoneyCell(cell: ApartmentFinanceMoneyCell, locale: string) {
  if (cell.status === 'missing') return '—';
  return formatEur(cell.amount, locale);
}

function newestReading(rows: WaterReadingRow[]): WaterReadingRow | null {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => {
    const byDate = String(b.reading_date).localeCompare(String(a.reading_date));
    if (byDate !== 0) return byDate;
    return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
  })[0]!;
}

export function AdminWaterApartmentPanel({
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
  const [meters, setMeters] = useState<WaterMeterRow[]>([]);
  const [readingsByMeter, setReadingsByMeter] = useState<Record<string, WaterReadingRow[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [balRes, metersRes, readingsRes] = await Promise.all([
      supabase.rpc('get_water_balance', { p_property_id: propertyId }),
      supabase
        .from('water_meters')
        .select('id, meter_number, retired_at, installed_at')
        .eq('property_id', propertyId)
        .is('retired_at', null)
        .order('installed_at', { ascending: true }),
      supabase
        .from('water_readings')
        .select(
          'id, meter_id, reading_date, previous_value, current_value, status, reversed_at, created_at, reading_kind',
        )
        .eq('property_id', propertyId)
        .order('reading_date', { ascending: false })
        .limit(500),
    ]);
    setLoading(false);

    if (balRes.error && !isMissingRelation(balRes.error, 'get_water_balance')) {
      setBalance(null);
      setBalanceOk(false);
      setError(toUserFacingMessage(balRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    } else {
      setBalance(balRes.error ? null : parseUtilityBalanceRpcRow(balRes.data));
      setBalanceOk(!balRes.error);
    }

    if (metersRes.error && !isMissingRelation(metersRes.error, 'water_meters')) {
      setMeters([]);
      setError(toUserFacingMessage(metersRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    } else {
      setMeters((metersRes.data ?? []) as WaterMeterRow[]);
    }

    if (readingsRes.error && !isMissingRelation(readingsRes.error, 'water_readings')) {
      setReadingsByMeter({});
      if (!metersRes.error) {
        setError(
          toUserFacingMessage(readingsRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
        );
      }
    } else {
      const map: Record<string, WaterReadingRow[]> = {};
      for (const raw of (readingsRes.data ?? []) as unknown as WaterReadingRow[]) {
        if (raw.reversed_at) continue;
        const list = map[raw.meter_id] ?? [];
        list.push(raw);
        map[raw.meter_id] = list;
      }
      setReadingsByMeter(map);
    }
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = moneyCellsFromUtilityBalance(balance, {
    loaded: !loading && balanceOk,
    source: 'get_water_balance',
  });
  const balanceCell: ApartmentFinanceMoneyCell =
    cells.debt.status === 'missing' && cells.overpay.status === 'missing'
      ? { status: 'missing' }
      : { status: 'value', amount: Math.abs(Number(balance?.balance_eur ?? 0)) };
  const balanceMissing = balanceCell.status === 'missing';

  function statusBadge(reading: WaterReadingRow | null) {
    if (!reading) return null;
    const code = presentMeterReadingStatus({
      readingKind: reading.reading_kind,
      rowStatus: reading.status,
    });
    const label =
      code === 'opening'
        ? t('admin.meterHistStatusOpening')
        : code === 'pending_review'
          ? t('admin.meterHistStatusPending')
          : code === 'rejected'
            ? t('admin.meterHistStatusRejected')
            : t('admin.meterHistStatusAccepted');
    const tone =
      code === 'accepted'
        ? 'success'
        : code === 'pending_review'
          ? 'warning'
          : code === 'rejected'
            ? 'danger'
            : 'neutral';
    return <StatusBadge label={label} tone={tone} />;
  }

  return (
    <div className="space-y-3">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <div className={`${adminCardClass} space-y-0 p-3`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-foreground">{t('admin.aptWaterBalanceTitle')}</h4>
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

      <div className={`${adminCardClass} space-y-3 p-3`}>
        <h4 className="text-sm font-semibold text-foreground">{t('admin.aptMetersLatestTitle')}</h4>
        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : meters.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.aptNoMetersOnApartment')}</p>
        ) : (
          <ul className="space-y-3">
            {meters.map((meter) => {
              const latest = newestReading(readingsByMeter[meter.id] ?? []);
              const number = meter.meter_number?.trim() || '—';
              return (
                <li
                  key={meter.id}
                  className="rounded-lg border border-border bg-background/40 px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-foreground">
                      {t('admin.aptMeterNamed', { n: number })}
                    </div>
                    {statusBadge(latest)}
                  </div>
                  {latest ? (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums text-foreground">
                      <span>
                        <span className="text-secondary">{t('admin.prev')}: </span>
                        {formatM3(Number(latest.previous_value), locale)}
                      </span>
                      <span>
                        <span className="text-secondary">{t('admin.aptLatestReading')}: </span>
                        {formatM3(Number(latest.current_value), locale)}
                      </span>
                      <span className="text-secondary">
                        {formatOwnerDate(latest.reading_date, locale)}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted">{t('admin.aptNoMeterReadings')}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
