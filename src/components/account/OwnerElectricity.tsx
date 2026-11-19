'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { isMissingRelation } from '@/lib/polls';
import { MeterFinanceStatus, meterKpiCardClass, meterKpiGridClass } from '@/components/account/MeterFinanceStatus';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { emptyBalance, formatKwh, todayIsoDate, type UtilityBalance } from '@/lib/utilities';
import type { FinanceTab } from '@/components/account/OwnerUtilities';
import {
  electricityActiveMeterReadings,
  mapSubmitElectricityError,
  pairElectricityReadings,
  displayElectricityMeterNumber,
  type ElectricityMeter,
  type ElectricityMode,
  type ElectricitySubmitResult,
  type MeterReadingRow,
} from '@/lib/electricity';
import { buildElectricityHistoryEntries } from '@/lib/meterReadingHistory';
import { MeterReadingHistory } from '@/components/meters/MeterReadingHistory';

export function OwnerElectricity({
  supabase,
  propertyId,
  mode,
  rows,
  meters,
  onSubmitted,
  onOpenFinance,
  serviceLocked = false,
  guestMode = false,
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
}) {
  const { t, dateLocale, locale } = useI18n();
  const pairs = useMemo(() => pairElectricityReadings(rows, meters), [rows, meters]);
  const activeMeters = useMemo(
    () => meters.filter((m) => m.retired_at == null),
    [meters],
  );
  const [selectedMeterId, setSelectedMeterId] = useState('');
  const meter = useMemo(() => {
    if (selectedMeterId) {
      return activeMeters.find((m) => m.id === selectedMeterId) ?? null;
    }
    if (activeMeters.length === 1) return activeMeters[0] ?? null;
    // Multi-meter: do not invent a random first device until the owner picks one.
    return null;
  }, [activeMeters, selectedMeterId]);
  const displayMeter = meter ?? (activeMeters.length === 1 ? activeMeters[0] : null);
  const shown = useMemo(
    () => electricityActiveMeterReadings(pairs, displayMeter),
    [pairs, displayMeter],
  );
  const historyEntries = useMemo(
    () => buildElectricityHistoryEntries(pairs),
    [pairs],
  );
  const prevDay = shown.previousDay;
  const prevNight = shown.previousNight;
  const submitFloorDay = shown.submitFloorDay;
  const submitFloorNight = shown.submitFloorNight;
  const [dayValue, setDayValue] = useState('');
  const [nightValue, setNightValue] = useState('');
  const [readingDate, setReadingDate] = useState(todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<ElectricitySubmitResult | null>(null);
  const [balance, setBalance] = useState<UtilityBalance>(emptyBalance());
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [balanceFailed, setBalanceFailed] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const meterReady = Boolean(meter);
  const showSubmitForm = mode === 'owner_and_staff' && activeMeters.length > 0;
  const canSubmit = showSubmitForm && meterReady;
  const today = todayIsoDate();

  const loadBalance = useCallback(async () => {
    if (guestMode) {
      setBalance(emptyBalance());
      setBalanceLoading(false);
      setBalanceFailed(false);
      return;
    }
    setBalanceLoading(true);
    setBalanceFailed(false);
    try {
      const { data, error } = await supabase.rpc('get_electricity_balance', { p_property_id: propertyId });
      if (error && !isMissingRelation(error, 'get_electricity_balance')) throw error;
      const row = ((data as UtilityBalance[] | null) ?? [])[0];
      setBalance(row ? { ...emptyBalance(), ...row } : emptyBalance());
      setBalanceFailed(false);
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setBalance(emptyBalance());
      setBalanceFailed(true);
    } finally {
      setBalanceLoading(false);
    }
  }, [propertyId, supabase, guestMode]);

  useEffect(() => {
    void loadBalance();
  }, [loadBalance]);

  function onFormChange() {
    if (!submitting) idempotencyKeyRef.current = null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || submitting) return;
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

    if (activeMeters.length > 1 && !selectedMeterId) {
      setSubmitError(t('admin.elReadingsNeedMeter'));
      return;
    }
    setSubmitting(true);
    try {
      const rpcArgs: {
        p_property_id: number;
        p_day_reading: number;
        p_night_reading: number;
        p_reading_date: string;
        p_idempotency_key: string;
        p_meter_id?: string;
      } = {
        p_property_id: propertyId,
        p_day_reading: Number(day.toFixed(3)),
        p_night_reading: Number(night.toFixed(3)),
        p_reading_date: readingDate,
        p_idempotency_key: idempotencyKeyRef.current,
      };
      const mid = selectedMeterId || meter?.id;
      if (mid) rpcArgs.p_meter_id = mid;
      const { data, error } = await supabase.rpc('submit_electricity_reading', rpcArgs);
      if (error) {
        const key = mapSubmitElectricityError(error.message);
        const map = {
          lower: t('account.utilErrLower'),
          datePrev: t('account.utilErrDatePrev'),
          future: t('account.utilErrFuture'),
          conflict: t('account.utilErrConflict'),
          disabled: t('account.elErrDisabled'),
          staffOnly: t('account.elStaffOnly'),
          noMeter: t('account.elErrNoMeter'),
          meterRequired: t('admin.elReadingsNeedMeter'),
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
          })
        )
        .catch(() => undefined);
      await onSubmitted();
      await loadBalance();
    } catch {
      setSubmitError(t('account.utilErrGeneric'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[14px] border border-border bg-surface shadow-card p-5 md:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          {t('account.meterTabElectricity')}
        </p>
        {displayMeter ? (
          <div className="mt-3 rounded-xl border border-border bg-background px-3 py-3 text-sm text-secondary">
            <p className="font-medium text-foreground">{t('account.elMeter')}</p>
            <p className="mt-1">
              {t('account.elMeterShort', {
                n: displayElectricityMeterNumber(displayMeter.meter_number),
              })}
            </p>
            <p className="mt-0.5">
              {t('account.elInstalledAt')}: {formatOwnerDate(displayMeter.installed_at, dateLocale)}
            </p>
            <p className="mt-0.5">
              {t('account.elInitialDay')}:{' '}
              {formatKwh(Number(displayMeter.initial_day_reading), locale)} {t('account.kwh')}
            </p>
            <p className="mt-0.5">
              {t('account.elInitialNight')}:{' '}
              {formatKwh(Number(displayMeter.initial_night_reading), locale)} {t('account.kwh')}
            </p>
          </div>
        ) : activeMeters.length > 1 ? (
          <p className="mt-3 text-sm text-secondary">{t('admin.elReadingsNeedMeter')}</p>
        ) : (
          <p className="mt-3 text-sm text-secondary">{t('account.elNoMeter')}</p>
        )}
        <div className={meterKpiGridClass}>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.elDayReading')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {shown.currentDay != null ? `${formatKwh(shown.currentDay, locale)} ${t('account.kwh')}` : '—'}
            </div>
          </div>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.elNightReading')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {shown.currentNight != null ? `${formatKwh(shown.currentNight, locale)} ${t('account.kwh')}` : '—'}
            </div>
          </div>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.previousReading')}</div>
            <div className="mt-1 text-sm font-semibold text-foreground">
              {prevDay != null || prevNight != null
                ? `${prevDay != null ? formatKwh(prevDay, locale) : '—'} / ${prevNight != null ? formatKwh(prevNight, locale) : '—'} ${t('account.kwh')}`
                : '—'}
            </div>
          </div>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.utilLastReading')}</div>
            <div className="mt-1 text-sm font-semibold text-foreground">
              {shown.readingDate ? formatOwnerDate(shown.readingDate, dateLocale) : '—'}
            </div>
          </div>
          {!guestMode && onOpenFinance ? (
            <MeterFinanceStatus
              balance={Number(balance.balance_eur)}
              loading={balanceLoading}
              failed={balanceFailed}
              onOpenFinances={() => onOpenFinance('electricity')}
            />
          ) : null}
        </div>

        {mode === 'staff_only' && (
          <p className="mt-4 rounded-xl border border-border bg-background px-3 py-2 text-sm text-secondary">
            {t('account.elStaffOnly')}
          </p>
        )}

        {mode === 'owner_and_staff' && activeMeters.length === 0 && (
          <p className="mt-4 rounded-xl border border-border bg-background px-3 py-2 text-sm text-secondary">
            {t('account.elNoMeter')}
          </p>
        )}

        {showSubmitForm && (
          <form onSubmit={handleSubmit} className="mt-5 space-y-3">
            <p className="text-sm font-medium text-foreground">{t('account.utilSubmitTitle')}</p>
            {activeMeters.length > 1 ? (
              <label className="block text-sm text-secondary">
                {t('admin.waterReadingsPickMeter')}
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                  value={selectedMeterId}
                  onChange={(e) => {
                    onFormChange();
                    setSelectedMeterId(e.target.value);
                    setSubmitError(null);
                  }}
                  required
                  disabled={submitting}
                >
                  <option value="">{t('admin.waterReadingsPickMeterPh')}</option>
                  {activeMeters.map((m) => (
                    <option key={m.id} value={m.id}>
                      {displayElectricityMeterNumber(m.meter_number) || m.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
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
                <input
                  type="date"
                  required
                  max={today}
                  value={readingDate}
                  onChange={(e) => {
                    onFormChange();
                    setReadingDate(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                />
              </label>
            </div>
            {submitError && <p className="text-sm text-danger">{submitError}</p>}
            {success && (
              <div className="rounded-xl border border-accent/20 bg-accent-bg px-3 py-2 text-sm text-secondary">
                <p className="font-medium text-accent">
                  {success.charge_created === false ? t('account.elSubmitPending') : t('account.elSubmitOk')}
                </p>
                <p className="mt-1">
                  {t('account.consumption')} {t('account.elDayShort')}: {formatKwh(Number(success.consumption_day), locale)} {t('account.kwh')}
                  {' · '}
                  {t('account.elNightShort')}: {formatKwh(Number(success.consumption_night), locale)} {t('account.kwh')}
                </p>
              </div>
            )}
            {!canSubmit ? (
              <p className="text-xs text-muted">{t('admin.elReadingsNeedMeter')}</p>
            ) : null}
            <button
              type="submit"
              disabled={submitting || serviceLocked || !canSubmit}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {submitting ? t('account.utilSubmitting') : t('account.elSubmit')}
            </button>
          </form>
        )}
      </div>

      {!guestMode ? (
        <div className="rounded-[14px] border border-border bg-surface shadow-card p-5 md:p-6">
          <MeterReadingHistory
            utility="electricity"
            compact
            emptyTitle={t('admin.noReadings')}
            entries={historyEntries}
          />
        </div>
      ) : null}
    </div>
  );
}
