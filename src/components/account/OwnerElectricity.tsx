'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { formatKwh, todayIsoDate } from '@/lib/utilities';
import type { FinanceTab } from '@/components/account/OwnerUtilities';
import {
  displayElectricityMeterNumber,
  electricityActiveMeterReadings,
  mapSubmitElectricityError,
  pairElectricityReadings,
  type ElectricityCharge,
  type ElectricityLedger,
  type ElectricityMeter,
  type ElectricityMode,
  type ElectricitySubmitResult,
  type MeterReadingRow,
} from '@/lib/electricity';
import {
  OwnerMeterHistoryList,
  type OwnerMeterHistoryRow,
} from '@/components/meters/OwnerMeterHistoryList';
import { OwnerMeterIdentityCard } from '@/components/meters/OwnerMeterIdentityCard';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { AppDateInput } from '@/components/ui/AppDateInput';

export function OwnerElectricity({
  supabase,
  propertyId,
  mode,
  rows,
  meters,
  onSubmitted,
  serviceLocked = false,
  guestMode = false,
  waterModuleEnabled = false,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  mode: ElectricityMode;
  rows: MeterReadingRow[];
  meters: ElectricityMeter[];
  onSubmitted: () => Promise<void> | void;
  onOpenFinance?: (tab: FinanceTab) => void;
  serviceLocked?: boolean;
  guestMode?: boolean;
  waterModuleEnabled?: boolean;
}) {
  const { t, dateLocale, locale } = useI18n();
  const pairs = useMemo(() => pairElectricityReadings(rows, meters), [rows, meters]);
  const activeMeters = useMemo(
    () => meters.filter((m) => m.retired_at == null),
    [meters],
  );
  // One electricity meter per apartment: auto-select, never show a picker.
  const meter = activeMeters.length >= 1 ? activeMeters[0] ?? null : null;
  const shown = useMemo(
    () => electricityActiveMeterReadings(pairs, meter),
    [pairs, meter],
  );
  const [charges, setCharges] = useState<ElectricityCharge[]>([]);
  const [ledger, setLedger] = useState<ElectricityLedger[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const submitFloorDay = shown.submitFloorDay;
  const submitFloorNight = shown.submitFloorNight;
  const [dayValue, setDayValue] = useState('');
  const [nightValue, setNightValue] = useState('');
  const [readingDate, setReadingDate] = useState(todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<ElectricitySubmitResult | null>(null);
  const [readingHistoryOpen, setReadingHistoryOpen] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const showSubmitForm = mode === 'owner_and_staff' && meter != null;
  const today = todayIsoDate();

  useEffect(() => {
    if (guestMode) {
      setCharges([]);
      setLedger([]);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    void (async () => {
      try {
        const [chargeRes, ledgerRes] = await Promise.all([
          supabase
            .from('electricity_charges')
            .select('*')
            .eq('property_id', propertyId)
            .order('reading_date', { ascending: false })
            .limit(40),
          supabase
            .from('electricity_ledger')
            .select('*')
            .eq('property_id', propertyId)
            .order('created_at', { ascending: false })
            .limit(40),
        ]);
        if (cancelled) return;
        if (chargeRes.error && !isMissingRelation(chargeRes.error, 'electricity_charges')) {
          throw chargeRes.error;
        }
        if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'electricity_ledger')) {
          throw ledgerRes.error;
        }
        setCharges((chargeRes.data as ElectricityCharge[] | null) ?? []);
        setLedger((ledgerRes.data as ElectricityLedger[] | null) ?? []);
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') console.error(err);
        if (!cancelled) {
          setCharges([]);
          setLedger([]);
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guestMode, propertyId, supabase, rows]);

  const historyRows = useMemo((): OwnerMeterHistoryRow[] => {
    const chargeByDayReading = new Map<number, number>();
    for (const c of charges) {
      const dayId = Number(c.day_reading_id);
      const total = Number(c.total_amount_eur);
      if (Number.isFinite(dayId) && Number.isFinite(total) && total > 0) {
        chargeByDayReading.set(dayId, total);
      }
    }
    const readingRows: OwnerMeterHistoryRow[] = pairs.map((pair) => {
      const cancelled = String(pair.status ?? '') === 'reversed';
      const dayId = pair.day_reading_id;
      const linkedCharge =
        dayId != null && !cancelled ? chargeByDayReading.get(dayId) ?? null : null;
      return {
        kind: 'reading' as const,
        id: pair.key,
        date: pair.reading_date,
        meterNumber: pair.meter_number,
        utility: 'electricity' as const,
        valuePrimary: pair.day,
        valueSecondary: pair.night,
        chargeEur: linkedCharge,
        cancelled,
      };
    });
    const opRows: OwnerMeterHistoryRow[] = ledger
      .filter((row) => {
        // Charge rows are already reflected via electricity_charges → reading pair.
        if (row.kind === 'charge') return false;
        return true;
      })
      .map((row) => {
        const kind = String(row.kind ?? '');
        const credit = kind === 'payment' || kind === 'adjustment_credit';
        const label =
          kind === 'payment'
            ? t('account.meterOpPayment')
            : kind === 'adjustment_debit'
              ? t('account.meterOpAdjustmentDebit')
              : kind === 'adjustment_credit'
                ? t('account.meterOpAdjustmentCredit')
                : t('account.meterOpOpening');
        return {
          kind: 'operation' as const,
          id: `el-${row.id}`,
          date: String(row.created_at).slice(0, 10),
          label,
          amountEur: Number(row.amount_eur),
          credit,
        };
      });
    return [...readingRows, ...opRows];
  }, [pairs, charges, ledger, t]);

  const lastAcceptedLabel =
    shown.currentDay != null || shown.currentNight != null
      ? `${shown.currentDay != null ? formatKwh(shown.currentDay, locale) : '—'} / ${
          shown.currentNight != null ? formatKwh(shown.currentNight, locale) : '—'
        } ${t('account.kwh')}${
          shown.readingDate ? ` · ${formatOwnerDate(shown.readingDate, dateLocale)}` : ''
        }`
      : '—';

  function onFormChange() {
    if (!submitting) idempotencyKeyRef.current = null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!showSubmitForm || !meter || submitting) return;
    setSubmitError(null);
    setSuccess(null);

    const day = Number(String(dayValue).replace(',', '.'));
    const night = Number(String(nightValue).replace(',', '.'));
    if (serviceLocked) {
      setSubmitError(t('account.serviceLockBanner'));
      return;
    }
    if (!Number.isFinite(day) || !Number.isFinite(night)) {
      setSubmitError(t('account.utilNeedNumber'));
      return;
    }
    if (!readingDate) {
      setSubmitError(t('account.utilNeedDate'));
      return;
    }
    if (readingDate > today) {
      setSubmitError(t('account.utilErrFuture'));
      return;
    }
    if (submitFloorDay != null && day < submitFloorDay) {
      setSubmitError(t('account.utilErrLower'));
      return;
    }
    if (submitFloorNight != null && night < submitFloorNight) {
      setSubmitError(t('account.utilErrLower'));
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('submit_electricity_reading', {
        p_property_id: propertyId,
        p_day_reading: Number(day.toFixed(3)),
        p_night_reading: Number(night.toFixed(3)),
        p_reading_date: readingDate,
        p_idempotency_key: idempotencyKeyRef.current,
        p_meter_id: meter.id,
      });
      if (error) {
        const key = mapSubmitElectricityError(error.message);
        const map = {
          lower: t('account.utilErrLower'),
          datePrev: t('account.utilErrDatePrev'),
          future: t('account.utilErrFuture'),
          conflict: t('account.utilErrConflict'),
          disabled: t('account.elErrDisabled'),
          staffOnly: t('account.metersStaffOnly'),
          noMeter: t('account.elNoMeter'),
          meterRequired: t('account.pickMeter'),
          meterNotOnProperty: t('admin.elReadingsMeterNotOnProperty'),
          generic: t('account.utilErrGeneric'),
        } as const;
        setSubmitError(map[key]);
        return;
      }
      const row = ((data as ElectricitySubmitResult[] | null) ?? [])[0] ?? null;
      setSuccess(row);
      setDayValue('');
      setNightValue('');
      idempotencyKeyRef.current = null;
      void import('@/lib/email/eventProducers')
        .then(({ notifyPropertyOwnersEvent }) =>
          notifyPropertyOwnersEvent(supabase, {
            eventKey: 'meters_reading_accepted',
            propertyId,
            entityId: `el_read:${propertyId}:${readingDate}`,
            payload: { utility: 'electricity', reading_date: readingDate },
          }),
        )
        .catch(() => undefined);
      await onSubmitted();
    } catch {
      setSubmitError(t('account.utilErrGeneric'));
    } finally {
      setSubmitting(false);
    }
  }

  const elNumber = meter
    ? displayElectricityMeterNumber(meter.meter_number) || String(meter.meter_number ?? '').trim()
    : '';

  return (
    <div className="space-y-4">
      <OwnerMeterIdentityCard
        title={t('account.meterLabel')}
        meterNumber={meter ? elNumber || null : null}
        emptyMessage={t('account.meterUnassigned')}
        footnote={mode === 'staff_only' && meter ? t('account.metersStaffOnly') : null}
      />

      {showSubmitForm ? (
        <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-sm font-semibold text-foreground">
              {t('account.utilSubmitTitleElectricity')}
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-sm text-secondary">
                {t('account.elDayReading')}
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min={submitFloorDay ?? 0}
                  required
                  value={dayValue}
                  onChange={(e) => {
                    onFormChange();
                    setDayValue(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>
              <label className="block text-sm text-secondary">
                {t('account.elNightReading')}
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min={submitFloorNight ?? 0}
                  required
                  value={nightValue}
                  onChange={(e) => {
                    onFormChange();
                    setNightValue(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>
              <label className="block text-sm text-secondary">
                {t('account.utilReadingDate')}
                <AppDateInput required
                  max={today}
                  value={readingDate}
                  onChange={(iso) => {
                    onFormChange();
                    setReadingDate(iso);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>
            </div>
            {submitError ? <p className="text-sm text-danger">{submitError}</p> : null}
            {success ? (
              <div className="rounded-xl border border-accent/20 bg-accent-bg px-3 py-2 text-sm text-secondary">
                <p className="font-medium text-accent">
                  {success.charge_created === false
                    ? t('account.elSubmitPending')
                    : t('account.elSubmitOk')}
                </p>
                <p className="mt-1">
                  {t('account.consumption')} {t('account.elDayShort')}:{' '}
                  {formatKwh(Number(success.consumption_day), locale)} {t('account.kwh')}
                  {' · '}
                  {t('account.elNightShort')}:{' '}
                  {formatKwh(Number(success.consumption_night), locale)} {t('account.kwh')}
                </p>
              </div>
            ) : null}
            <button
              type="submit"
              disabled={submitting || serviceLocked}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {submitting ? t('account.utilSubmitting') : t('account.utilSubmitShort')}
            </button>
            <p className="text-sm text-secondary">
              {t('account.utilLastAcceptedReading', { value: lastAcceptedLabel })}
            </p>
          </form>
        </div>
      ) : null}

      {mode === 'staff_only' && meter ? (
        <div className="rounded-xl border border-border bg-surface px-5 py-4 md:px-6">
          <p className="text-sm text-secondary">
            {t('account.utilLastAcceptedReading', { value: lastAcceptedLabel })}
          </p>
        </div>
      ) : null}

      {!guestMode && meter ? (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left md:px-5"
            onClick={() => setReadingHistoryOpen((v) => !v)}
            aria-expanded={readingHistoryOpen}
          >
            <span className="text-sm font-semibold text-foreground">
              {t('account.utilReadingHistoryElectricity')}
            </span>
            {readingHistoryOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            )}
          </button>
          {readingHistoryOpen ? (
            <div className="border-t border-border px-4 pb-4 pt-3 md:px-5">
              {historyLoading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : (
                <OwnerMeterHistoryList
                  rows={historyRows}
                  emptyTitle={t('admin.noReadings')}
                />
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {waterModuleEnabled ? (
        <p className="text-xs text-muted">{t('account.metersSwitchToWater')}</p>
      ) : null}
    </div>
  );
}
