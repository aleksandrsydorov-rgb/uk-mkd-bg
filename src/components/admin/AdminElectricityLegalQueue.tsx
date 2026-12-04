'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { canConfirmElectricityLegalCharge } from '@/lib/electricity';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { formatEur, formatKwh } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { adminCardClass, adminBtnSecondaryClass } from '@/components/admin/AdminUi';
import {
  formatPropertyIdentityFromList,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';

type PendingReading = Database['public']['Functions']['admin_list_pending_electricity_readings']['Returns'][number];

type MonthRateRow = {
  day_rate_eur_per_kwh: number | null;
  night_rate_eur_per_kwh: number | null;
};

function blockText(reason: string | null, t: (key: string) => string) {
  if (reason === 'mixed') return t('admin.elMixedBlock');
  if (reason === 'unknown') return t('admin.elUnknownBlock');
  if (reason === 'not_legal') return t('admin.elNotLegalBlock');
  if (reason === 'natural_meter') return t('admin.elNotLegalBlock');
  return null;
}

export function AdminElectricityLegalQueue({
  supabase,
  staffRole,
  staffActive,
  properties = [],
  showFilter,
  filterOn,
  onFilterChange,
  onPendingIds,
  onChanged,
}: {
  supabase: SupabaseClient<Database>;
  staffRole: string;
  staffActive: boolean;
  properties?: PropertyIdentityFields[];
  showFilter?: boolean;
  filterOn?: boolean;
  onFilterChange?: (on: boolean) => void;
  onPendingIds?: (ids: number[]) => void;
  onChanged?: () => void;
}) {
  const { t, locale } = useI18n();
  const canConfirm = canConfirmElectricityLegalCharge(staffRole, staffActive);
  const [rows, setRows] = useState<PendingReading[]>([]);
  const [month, setMonth] = useState<MonthRateRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const onPendingIdsRef = useRef(onPendingIds);
  onPendingIdsRef.current = onPendingIds;

  const load = useCallback(async () => {
    setLoading(true);
    const [pendingRes, monthRes] = await Promise.all([
      supabase.rpc('admin_list_pending_electricity_readings'),
      supabase.rpc('admin_get_electricity_legal_month_rate'),
    ]);
    setLoading(false);

    if (pendingRes.error) {
      setLoadError(
        toUserFacingMessage(pendingRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
      );
      setRows([]);
      onPendingIdsRef.current?.([]);
    } else {
      const list = pendingRes.data ?? [];
      setRows(list);
      setLoadError(null);
      onPendingIdsRef.current?.(list.map((row) => row.day_reading_id));
    }

    if (monthRes.error || !monthRes.data?.[0]) {
      setMonth(null);
    } else {
      setMonth({
        day_rate_eur_per_kwh: monthRes.data[0].day_rate_eur_per_kwh,
        night_rate_eur_per_kwh: monthRes.data[0].night_rate_eur_per_kwh,
      });
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthApproved = month?.day_rate_eur_per_kwh != null && month?.night_rate_eur_per_kwh != null;
  const tariffsHref = `/admin?section=${encodeURIComponent('тарифы')}&tab=electricity`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          {t('admin.elPendingCalc')}
          {rows.length > 0 ? ` · ${rows.length}` : ''}
        </p>
        {showFilter && onFilterChange ? (
          <button
            type="button"
            className={`rounded-full border px-3 py-1.5 text-sm ${
              filterOn
                ? 'border-accent/25 bg-accent-bg text-accent'
                : 'border-border text-secondary hover:bg-hover'
            }`}
            onClick={() => onFilterChange(!filterOn)}
          >
            {t('admin.elPendingFilter')}
          </button>
        ) : null}
      </div>
      {!monthApproved ? (
        <p className="text-sm text-secondary">
          {t('admin.elLegalMonthNeedApprove')}{' '}
          <Link href={tariffsHref} className="font-medium text-accent underline-offset-2 hover:underline">
            {t('admin.tcTabElectricity')}
          </Link>
        </p>
      ) : null}
      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}
      {notice ? <p className="text-sm text-accent">{notice}</p> : null}
      {loading ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
      {!loading && rows.length === 0 ? (
        <p className="text-sm text-secondary">{t('admin.elPendingEmpty')}</p>
      ) : null}
      {rows.map((row) => (
        <LegalChargeCard
          key={`${row.day_reading_id}-${row.night_reading_id}`}
          supabase={supabase}
          row={row}
          properties={properties}
          canConfirm={canConfirm}
          monthApproved={monthApproved}
          monthDayRate={month?.day_rate_eur_per_kwh ?? null}
          monthNightRate={month?.night_rate_eur_per_kwh ?? null}
          locale={locale}
          onDone={async (message) => {
            setNotice(message);
            await load();
            onChanged?.();
          }}
        />
      ))}
    </div>
  );
}

function LegalChargeCard({
  supabase,
  row,
  properties,
  canConfirm,
  monthApproved,
  monthDayRate,
  monthNightRate,
  locale,
  onDone,
}: {
  supabase: SupabaseClient<Database>;
  row: PendingReading;
  properties: PropertyIdentityFields[];
  canConfirm: boolean;
  monthApproved: boolean;
  monthDayRate: number | null;
  monthNightRate: number | null;
  locale: string;
  onDone: (message: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [quote, setQuote] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const blocked = blockText(row.block_reason, t);
  const dateLocale = locale === 'bg' ? 'bg-BG' : locale === 'en' ? 'en-GB' : 'ru-RU';
  const tariffsHref = `/admin?section=${encodeURIComponent('тарифы')}&tab=electricity`;

  useEffect(() => {
    if (blocked || !canConfirm || !monthApproved || monthDayRate == null || monthNightRate == null) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.rpc('quote_electricity_legal_charge', {
        p_day_reading_id: row.day_reading_id,
        p_night_reading_id: row.night_reading_id,
        p_day_rate: monthDayRate,
        p_night_rate: monthNightRate,
      });
      if (cancelled) return;
      if (error) {
        setCardError(toUserFacingMessage(error, t, { fallback: t('admin.errGeneric') }));
        return;
      }
      setCardError(null);
      const total = data?.[0]?.total_amount_eur;
      setQuote(total == null ? null : Number(total));
    })();
    return () => {
      cancelled = true;
    };
  }, [
    blocked,
    canConfirm,
    monthApproved,
    monthDayRate,
    monthNightRate,
    row.day_reading_id,
    row.night_reading_id,
    supabase,
    t,
  ]);

  async function confirm() {
    if (!canConfirm || blocked || !monthApproved || monthDayRate == null || monthNightRate == null) {
      return;
    }
    setBusy(true);
    setCardError(null);
    const { data, error } = await supabase.rpc('confirm_electricity_legal_charge', {
      p_day_reading_id: row.day_reading_id,
      p_night_reading_id: row.night_reading_id,
      p_day_rate: monthDayRate,
      p_night_rate: monthNightRate,
      p_idempotency_key: key,
    });
    setBusy(false);
    if (error) {
      if (process.env.NODE_ENV !== 'production') console.error(error);
      setCardError(
        toUserFacingMessage(error, t, { context: 'finance', fallback: t('common.errFinance') }),
      );
      return;
    }
    const total = data?.[0]?.total_amount_eur;
    const amount = total == null ? '' : ` ${formatEur(Number(total), locale)}`;
    await onDone(`${t('admin.elConfirmOk')}${amount}`);
  }

  return (
    <div className={`${adminCardClass} space-y-3 p-4 md:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-foreground">
          {t('admin.pickProperty')}{' '}
          {formatPropertyIdentityFromList(properties, row.property_id, t, row.apartment_number)}
          {row.meter_number ? ` · ${t('account.elMeter')} ${row.meter_number}` : ''}
        </p>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-secondary">
          {t('admin.elPendingCalc')}
        </span>
      </div>
      <dl className="grid gap-2 text-sm text-secondary sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{t('account.elDay')}</dt>
          <dd>
            {formatKwh(Number(row.previous_day), locale)} → {formatKwh(Number(row.current_day), locale)}{' '}
            {t('account.kwh')}
            {' · '}
            {row.previous_day_date ? formatOwnerDate(row.previous_day_date, dateLocale) : '—'}
            {' → '}
            {formatOwnerDate(row.reading_date, dateLocale)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('account.elNight')}</dt>
          <dd>
            {formatKwh(Number(row.previous_night), locale)} →{' '}
            {formatKwh(Number(row.current_night), locale)} {t('account.kwh')}
            {' · '}
            {row.previous_night_date ? formatOwnerDate(row.previous_night_date, dateLocale) : '—'}
            {' → '}
            {formatOwnerDate(row.reading_date, dateLocale)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('account.elConsDay')}</dt>
          <dd>
            {formatKwh(Number(row.consumption_day), locale)} {t('account.kwh')}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('account.elConsNight')}</dt>
          <dd>
            {formatKwh(Number(row.consumption_night), locale)} {t('account.kwh')}
          </dd>
        </div>
      </dl>
      {blocked ? <p className="text-sm text-danger">{blocked}</p> : null}
      {cardError ? <p className="text-sm text-danger">{cardError}</p> : null}
      {!blocked && !monthApproved ? (
        <p className="text-sm text-secondary">
          {t('admin.elLegalMonthNeedApprove')}{' '}
          <Link href={tariffsHref} className={`${adminBtnSecondaryClass} mt-2 inline-flex`}>
            {t('admin.tcTabElectricity')}
          </Link>
        </p>
      ) : null}
      <p className="text-sm text-foreground">
        {t('admin.elPreliminaryTotal')}: {quote == null ? '—' : formatEur(quote, locale)}
      </p>
      {canConfirm && !blocked && monthApproved ? (
        <button
          type="button"
          disabled={busy || quote == null}
          onClick={() => void confirm()}
          className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
        >
          {busy ? t('common.saving') : t('admin.elConfirmCharge')}
        </button>
      ) : null}
    </div>
  );
}
