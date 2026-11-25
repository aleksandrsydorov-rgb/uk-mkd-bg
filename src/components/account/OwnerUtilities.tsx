'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { MeterFinanceStatus, compactKpiAlignClass, meterKpiCardClass, meterKpiGridClass } from '@/components/account/MeterFinanceStatus';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import {
  formatElectricityTariff,
  type ElectricityCharge,
  type ElectricityLedger,
} from '@/lib/electricity';
import type { InternetLedger } from '@/lib/internet';
import {
  balanceTone,
  emptyBalance,
  formatEur,
  formatKwh,
  formatM3,
  lastActiveReading,
  mapSubmitWaterError,
  todayIsoDate,
  parseWaterVolume,
  normalizeWaterVolume,
  DEFAULT_WATER_MODE,
  type CapitalAssessment,
  type CapitalLedger,
  type UtilityBalance,
  type WaterMode,
  type WaterLedger,
  type WaterMeter,
  type WaterReading,
  type WaterSubmitResult,
  type CurrentWaterTariffView,
  isUtilityTariffUnavailableMessage,
} from '@/lib/utilities';
import { buildWaterHistoryEntries, type WaterHistoryInput } from '@/lib/meterReadingHistory';
import { MeterReadingHistory } from '@/components/meters/MeterReadingHistory';
import { labelAssessmentStatus } from '@/i18n/labels';
import { LedgerPaymentReceiptCell } from '@/components/paymentReceipts/LedgerPaymentReceiptCell';
import type { PaymentReceiptModule } from '@/lib/paymentReceipts/types';
import {
  capitalAssessmentDocumentDate,
  capitalStandingDebt,
  capitalStandingOverpay,
  sumCapitalCashReceipts,
  sumCapitalOpeningCredit,
  sumCapitalOpeningObligation,
} from '@/lib/capitalRepairUi';
import {
  presentLedgerOperationKind,
  presentLedgerOperationNote,
} from '@/lib/financeLedgerPresent';

type Variant = 'finance' | 'meters';
export type FinanceTab =
  | 'overview'
  | 'support'
  | 'water'
  | 'electricity'
  | 'capital'
  | 'internet'
  | 'tariffs';
export type MeterTab = 'water' | 'electricity';

function ledgerKindLabel(kind: string, note: string | null | undefined, t: (key: string) => string) {
  const presented = presentLedgerOperationKind({ kind, note }, t);
  if (presented === t('admin.financeOpKindOpeningBalance')) return presented;
  if (kind === 'charge' || kind === 'opening_obligation') return t('account.utilCharge');
  if (kind === 'payment' || kind === 'opening_historical_settlement') return t('account.utilPayment');
  if (kind === 'adjustment_debit') return t('account.utilAdjDebit');
  if (kind === 'adjustment_credit' || kind === 'opening_credit') return t('account.utilAdjCredit');
  return presented;
}

function BalanceBadge({ balance, loading }: { balance: number; loading: boolean }) {
  const { t } = useI18n();
  if (loading) {
    return <span className="text-sm text-muted">{t('common.loading')}</span>;
  }
  const tone = balanceTone(balance);
  const label =
    tone === 'debt' ? t('account.utilStatusDebt') : tone === 'over' ? t('account.utilStatusOver') : t('account.utilStatusSettled');
  const cls =
    tone === 'debt' ? 'text-danger' : tone === 'over' ? 'text-success' : 'text-muted';
  return (
    <div>
      <div className={`text-2xl font-semibold tracking-tight ${cls}`}>{formatEur(Math.abs(balance))}</div>
      <p className="mt-1 text-sm text-secondary">{label}</p>
    </div>
  );
}

function LedgerList({
  rows,
  titles,
  empty,
  dateLocale,
  supabase,
  receiptModule,
}: {
  rows: Array<{ id: string; created_at: string; kind: string; amount_eur: number; note: string | null; assessment_id?: string | null }>;
  titles?: Map<string, string>;
  empty: string;
  dateLocale: string;
  supabase?: SupabaseClient;
  receiptModule?: PaymentReceiptModule;
}) {
  const { t } = useI18n();
  if (rows.length === 0) {
    return <p className="text-sm text-secondary">{empty}</p>;
  }
  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const title = row.assessment_id ? titles?.get(row.assessment_id) : undefined;
        return (
          <div key={row.id} className="space-y-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0 text-secondary">
                {formatOwnerDate(row.created_at, dateLocale)}
                {' · '}
                {ledgerKindLabel(row.kind, row.note, t)}
                {title ? ` · ${title}` : ''}
                {(() => {
                  const noteLabel = presentLedgerOperationNote(
                    { kind: row.kind, note: row.note },
                    t,
                  );
                  return noteLabel && noteLabel !== '—' ? ` · ${noteLabel}` : '';
                })()}
              </span>
              <span className={row.kind === 'payment' || row.kind === 'opening_historical_settlement' || row.kind === 'adjustment_credit' || row.kind === 'opening_credit' ? 'text-accent' : 'text-warning'}>
                {formatEur(Number(row.amount_eur))}
              </span>
            </div>
            {supabase && receiptModule && row.kind === 'payment' ? (
              <LedgerPaymentReceiptCell
                supabase={supabase}
                module={receiptModule}
                ledgerId={String(row.id)}
                kind={row.kind}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function OwnerUtilities({
  supabase,
  propertyId,
  variant,
  currentTariff,
  financeTab = 'support',
  onSelectFinanceTab,
  supportDebt = 0,
  supportOver = 0,
  meterTab = 'water',
  onSelectMeterTab,
  waterMode = DEFAULT_WATER_MODE,
  waterEnabled = true,
  electricityEnabled = true,
  capitalEnabled = true,
  internetEnabled = true,
  serviceLocked = false,
  electricLastDay = null,
  electricLastNight = null,
  electricLastDate = null,
  electricMeterNumber = null,
  onOpenFinance,
  guestMode = false,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  variant: Variant;
  currentTariff?: CurrentWaterTariffView | null;
  financeTab?: FinanceTab;
  onSelectFinanceTab?: (tab: FinanceTab) => void;
  supportDebt?: number;
  supportOver?: number;
  meterTab?: MeterTab;
  onSelectMeterTab?: (tab: MeterTab) => void;
  waterMode?: WaterMode;
  waterEnabled?: boolean;
  electricityEnabled?: boolean;
  capitalEnabled?: boolean;
  internetEnabled?: boolean;
  serviceLocked?: boolean;
  electricLastDay?: number | null;
  electricLastNight?: number | null;
  electricLastDate?: string | null;
  electricMeterNumber?: string | null;
  onOpenFinance?: (tab: FinanceTab) => void;
  /** Guest session: meters via guest_list_meters_for_submit; no finance/history. */
  guestMode?: boolean;
}) {
  const { t, dateLocale, locale } = useI18n();
  const [waterLoading, setWaterLoading] = useState(true);
  const [capitalLoading, setCapitalLoading] = useState(true);
  const [internetLoading, setInternetLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<WaterSubmitResult | null>(null);

  const [meter, setMeter] = useState<WaterMeter | null>(null);
  const [tariff, setTariff] = useState<CurrentWaterTariffView | null>(null);
  const [readings, setReadings] = useState<WaterReading[]>([]);
  const [waterLedger, setWaterLedger] = useState<WaterLedger[]>([]);
  const [waterBalance, setWaterBalance] = useState<UtilityBalance>(emptyBalance());
  const [waterBalanceLoading, setWaterBalanceLoading] = useState(true);
  const [waterBalanceFailed, setWaterBalanceFailed] = useState(false);
  const [capitalLedger, setCapitalLedger] = useState<CapitalLedger[]>([]);
  const [assessments, setAssessments] = useState<CapitalAssessment[]>([]);
  const [capitalBalance, setCapitalBalance] = useState<UtilityBalance>(emptyBalance());
  const [internetLedger, setInternetLedger] = useState<InternetLedger[]>([]);
  const [internetBalance, setInternetBalance] = useState<UtilityBalance>(emptyBalance());
  const [electricityLoading, setElectricityLoading] = useState(true);
  const [electricityCharges, setElectricityCharges] = useState<ElectricityCharge[]>([]);
  const [electricityLedger, setElectricityLedger] = useState<ElectricityLedger[]>([]);
  const [electricityBalance, setElectricityBalance] = useState<UtilityBalance>(emptyBalance());

  const [currentValue, setCurrentValue] = useState('');
  const [readingDate, setReadingDate] = useState(todayIsoDate());
  const idempotencyKeyRef = useRef<string | null>(null);

  const lastActive = useMemo(() => {
    const scoped = meter ? readings.filter((r) => r.meter_id === meter.id) : readings;
    return lastActiveReading(scoped);
  }, [readings, meter]);
  const lastCurrent = lastActive ? Number(lastActive.current_value) : null;
  const previousDisplay = lastActive
    ? Number(lastActive.previous_value)
    : Number(meter?.initial_reading ?? 0);
  const submitMin = lastCurrent ?? Number(meter?.initial_reading ?? 0);
  const previousIsInitial = !lastActive && Boolean(meter);
  const today = todayIsoDate();

  const loadWater = useCallback(async () => {
    setWaterLoading(true);
    setWaterBalanceLoading(true);
    setWaterBalanceFailed(false);
    try {
      if (guestMode) {
        const { data: guestMeters, error: guestErr } = await supabase.rpc('guest_list_meters_for_submit', {
          p_property_id: propertyId,
          p_utility: 'water',
        });
        if (guestErr) throw guestErr;
        const list = (Array.isArray(guestMeters) ? guestMeters : []) as Array<{
          meter_id?: string;
          meter_number?: string;
          initial_reading?: number | null;
          last_value?: number | null;
        }>;
        const first = list[0];
        if (first?.meter_id) {
          const lastVal = first.last_value != null ? Number(first.last_value) : null;
          const initial = Number(first.initial_reading ?? 0);
          setMeter({
            id: String(first.meter_id),
            property_id: propertyId,
            meter_number: String(first.meter_number ?? ''),
            initial_reading: initial,
            installed_at: todayIsoDate(),
            retired_at: null,
            replacement_reason: null,
            assigned_by_email: null,
            created_at: new Date().toISOString(),
          } as WaterMeter);
          setReadings(
            lastVal != null && Number.isFinite(lastVal)
              ? [
                  {
                    id: 'guest-last',
                    property_id: propertyId,
                    meter_id: String(first.meter_id),
                    reading_date: todayIsoDate(),
                    previous_value: initial,
                    current_value: lastVal,
                    consumption_m3: Math.max(0, lastVal - initial),
                    status: 'active',
                    created_at: new Date().toISOString(),
                  } as WaterReading,
                ]
              : [],
          );
        } else {
          setMeter(null);
          setReadings([]);
        }
        setWaterLedger([]);
        setWaterBalance(emptyBalance());
        setWaterBalanceLoading(false);
        setTariff(currentTariff ?? null);
        return;
      }

      const [meterRes, readingsRes, ledgerRes] = await Promise.all([
        supabase
          .from('water_meters')
          .select('*')
          .eq('property_id', propertyId)
          .is('retired_at', null)
          .order('id', { ascending: true })
          .limit(1),
        supabase
          .from('water_readings')
          .select('*')
          .eq('property_id', propertyId)
          .order('reading_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(12),
        supabase
          .from('water_ledger')
          .select('*')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .limit(12),
      ]);

      if (meterRes.error && !isMissingRelation(meterRes.error, 'water_meters')) throw meterRes.error;
      const meterRow = Array.isArray(meterRes.data) ? meterRes.data[0] ?? null : meterRes.data;
      setMeter((meterRow as WaterMeter | null) ?? null);

      if (currentTariff !== undefined) {
        setTariff(currentTariff);
      } else {
        const { data: tariffData, error: tariffErr } = await supabase.rpc('get_applicable_utility_tariff', {
          p_tariff_key: 'water',
          p_on_date: null,
        });
        if (
          tariffErr &&
          !isMissingRelation(tariffErr, 'get_applicable_utility_tariff') &&
          !isUtilityTariffUnavailableMessage(String(tariffErr.message ?? ''))
        ) {
          throw tariffErr;
        }
        const row = Array.isArray(tariffData) ? tariffData[0] : tariffData;
        const rates = row && typeof row === 'object' && 'rates' in row ? (row as { rates?: Record<string, number> }).rates : null;
        const base = rates ? Number(rates.base) : NaN;
        setTariff(
          row && Number.isFinite(base)
            ? {
                tariff_version_id: String((row as { tariff_version_id: string }).tariff_version_id),
                valid_from: String((row as { valid_from: string }).valid_from),
                price_eur_per_m3: base,
              }
            : null,
        );
      }

      if (readingsRes.error && !isMissingRelation(readingsRes.error, 'water_readings')) throw readingsRes.error;
      setReadings((readingsRes.data as WaterReading[] | null) ?? []);

      if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'water_ledger')) throw ledgerRes.error;
      setWaterLedger((ledgerRes.data as WaterLedger[] | null) ?? []);
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setMeter(null);
      setReadings([]);
      setWaterLedger([]);
    } finally {
      setWaterLoading(false);
    }

    try {
      const balRes = await supabase.rpc('get_water_balance', { p_property_id: propertyId });
      if (balRes.error && !isMissingRelation(balRes.error, 'get_water_balance')) throw balRes.error;
      const row = ((balRes.data as UtilityBalance[] | null) ?? [])[0];
      setWaterBalance(row ? { ...emptyBalance(), ...row } : emptyBalance());
      setWaterBalanceFailed(false);
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setWaterBalance(emptyBalance());
      setWaterBalanceFailed(true);
    } finally {
      setWaterBalanceLoading(false);
    }
  }, [propertyId, supabase, currentTariff, guestMode]);

  const loadCapital = useCallback(async () => {
    setCapitalLoading(true);
    try {
      const [ledgerRes, assessRes, balRes] = await Promise.all([
        supabase
          .from('capital_repair_ledger')
          .select('*')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .limit(200),
        supabase.from('capital_repair_assessments').select('*').order('created_at', { ascending: false }),
        supabase.rpc('get_capital_repair_balance', { p_property_id: propertyId }),
      ]);

      if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'capital_repair_ledger')) throw ledgerRes.error;
      setCapitalLedger((ledgerRes.data as CapitalLedger[] | null) ?? []);

      if (assessRes.error && !isMissingRelation(assessRes.error, 'capital_repair_assessments')) throw assessRes.error;
      setAssessments((assessRes.data as CapitalAssessment[] | null) ?? []);

      if (balRes.error && !isMissingRelation(balRes.error, 'get_capital_repair_balance')) throw balRes.error;
      const row = ((balRes.data as UtilityBalance[] | null) ?? [])[0];
      setCapitalBalance(row ? { ...emptyBalance(), ...row } : emptyBalance());
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setCapitalLedger([]);
      setAssessments([]);
      setCapitalBalance(emptyBalance());
    } finally {
      setCapitalLoading(false);
    }
  }, [propertyId, supabase]);

  const loadInternet = useCallback(async () => {
    setInternetLoading(true);
    try {
      const [ledgerRes, balRes] = await Promise.all([
        supabase
          .from('internet_ledger')
          .select('*')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .limit(40),
        supabase.rpc('get_internet_balance', { p_property_id: propertyId }),
      ]);
      if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'internet_ledger')) throw ledgerRes.error;
      setInternetLedger((ledgerRes.data as InternetLedger[] | null) ?? []);
      if (balRes.error && !isMissingRelation(balRes.error, 'get_internet_balance')) throw balRes.error;
      const row = ((balRes.data as UtilityBalance[] | null) ?? [])[0];
      setInternetBalance(row ? { ...emptyBalance(), ...row } : emptyBalance());
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setInternetLedger([]);
      setInternetBalance(emptyBalance());
    } finally {
      setInternetLoading(false);
    }
  }, [propertyId, supabase]);

  const loadElectricity = useCallback(async () => {
    setElectricityLoading(true);
    try {
      const [chargeRes, ledgerRes, balRes] = await Promise.all([
        supabase
          .from('electricity_charges')
          .select('*')
          .eq('property_id', propertyId)
          .order('reading_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('electricity_ledger')
          .select('*')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .limit(40),
        supabase.rpc('get_electricity_balance', { p_property_id: propertyId }),
      ]);
      if (chargeRes.error && !isMissingRelation(chargeRes.error, 'electricity_charges')) throw chargeRes.error;
      setElectricityCharges((chargeRes.data as ElectricityCharge[] | null) ?? []);
      if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'electricity_ledger')) throw ledgerRes.error;
      setElectricityLedger((ledgerRes.data as ElectricityLedger[] | null) ?? []);
      if (balRes.error && !isMissingRelation(balRes.error, 'get_electricity_balance')) throw balRes.error;
      const row = ((balRes.data as UtilityBalance[] | null) ?? [])[0];
      setElectricityBalance(row ? { ...emptyBalance(), ...row } : emptyBalance());
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setElectricityCharges([]);
      setElectricityLedger([]);
      setElectricityBalance(emptyBalance());
    } finally {
      setElectricityLoading(false);
    }
  }, [propertyId, supabase]);

  useEffect(() => {
    if (waterEnabled) {
      void loadWater();
    } else {
      setWaterLoading(false);
      setWaterBalanceLoading(false);
      setWaterBalanceFailed(false);
      setMeter(null);
      setReadings([]);
      setWaterLedger([]);
      setWaterBalance(emptyBalance());
    }
    if (variant === 'finance' && capitalEnabled) {
      void loadCapital();
    } else {
      setCapitalLoading(false);
      setCapitalLedger([]);
      setAssessments([]);
      setCapitalBalance(emptyBalance());
    }
    if (variant === 'finance' && internetEnabled) {
      void loadInternet();
    } else {
      setInternetLoading(false);
      setInternetLedger([]);
      setInternetBalance(emptyBalance());
    }
    if (variant === 'finance' && electricityEnabled) {
      void loadElectricity();
    } else {
      setElectricityLoading(false);
      setElectricityCharges([]);
      setElectricityLedger([]);
      setElectricityBalance(emptyBalance());
    }
    setCurrentValue('');
    setReadingDate(todayIsoDate());
    setSubmitError(null);
    setSuccess(null);
    idempotencyKeyRef.current = null;
  }, [
    loadWater,
    loadCapital,
    loadInternet,
    loadElectricity,
    variant,
    propertyId,
    waterEnabled,
    electricityEnabled,
    capitalEnabled,
    internetEnabled,
  ]);

  const assessmentTitles = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assessments) map.set(a.id, a.title);
    return map;
  }, [assessments]);

  const chargesByAssessment = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of capitalLedger) {
      if ((row.kind === 'charge' || row.kind === 'opening_obligation') && row.assessment_id) {
        map.set(row.assessment_id, (map.get(row.assessment_id) ?? 0) + Number(row.amount_eur));
      }
    }
    return map;
  }, [capitalLedger]);

  const capitalCashReceipts = useMemo(() => sumCapitalCashReceipts(capitalLedger), [capitalLedger]);
  const capitalOpeningCreditAmt = useMemo(() => sumCapitalOpeningCredit(capitalLedger), [capitalLedger]);
  const capitalOpeningDebtAmt = useMemo(() => sumCapitalOpeningObligation(capitalLedger), [capitalLedger]);
  const capitalDebtAmt = capitalStandingDebt(capitalBalance.balance_eur);
  const capitalOverpayAmt = Math.max(
    capitalStandingOverpay(capitalBalance.balance_eur),
    capitalOpeningCreditAmt,
  );

  function onFormChange() {
    if (!submitting) idempotencyKeyRef.current = null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!meter || submitting) return;
    if (serviceLocked) {
      setSubmitError(t('account.serviceLockBanner'));
      return;
    }
    setSubmitError(null);
    setSuccess(null);

    const parsed = parseWaterVolume(String(currentValue));
    if (!Number.isFinite(parsed)) {
      setSubmitError(t('account.utilNeedNumber'));
      return;
    }
    const normalized = normalizeWaterVolume(parsed);
    if (normalized < submitMin) {
      setSubmitError(t('account.utilErrLower'));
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

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc('submit_water_reading', {
        p_property_id: propertyId,
        p_current_value: normalized,
        p_reading_date: readingDate,
        p_idempotency_key: idempotencyKeyRef.current,
      });
      if (error) {
        const code = mapSubmitWaterError(error.message ?? '');
        const map: Record<ReturnType<typeof mapSubmitWaterError>, string> = {
          noMeter: t('account.utilErrNoMeter'),
          meterRequired: t('admin.errMeterRequired'),
          meterNotOnProperty: t('admin.errMeterNotOnProperty'),
          lower: t('account.utilErrLower'),
          datePrev: t('account.utilErrDatePrev'),
          future: t('account.utilErrFuture'),
          conflict: t('account.utilErrConflict'),
          disabled: t('account.utilErrDisabled'),
          staffOnly: t('account.waterStaffOnly'),
          generic: t('account.utilErrGeneric'),
        };
        setSubmitError(map[code]);
        if (process.env.NODE_ENV !== 'production') console.error(error);
        return;
      }
      const row = ((data as WaterSubmitResult[] | null) ?? [])[0] ?? null;
      setSuccess(row);
      idempotencyKeyRef.current = null;
      setCurrentValue('');
      void import('@/lib/email/eventProducers')
        .then(({ notifyPropertyOwnersEvent }) =>
          notifyPropertyOwnersEvent(supabase, {
            eventKey: 'meters_reading_accepted',
            propertyId,
            entityId: `water_read:${propertyId}:${readingDate}`,
            payload: { utility: 'water', reading_date: readingDate },
          })
        )
        .catch(() => undefined);
      await Promise.all([loadWater(), variant === 'finance' ? loadCapital() : Promise.resolve()]);
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') console.error(err);
      setSubmitError(t('account.utilErrGeneric'));
    } finally {
      setSubmitting(false);
    }
  }

  const waterCard = (
    <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.utilWater')}</p>
          {waterLoading ? (
            <p className="mt-2 text-sm text-muted">{t('common.loading')}</p>
          ) : meter ? (
            <>
              <p className="mt-1 text-sm text-secondary">
                {t('account.utilMeterNo')}: <span className="font-medium text-foreground">{meter.meter_number}</span>
              </p>
              <p className="mt-0.5 text-sm text-secondary">
                {t('account.utilInstalled')}:{' '}
                <span className="font-medium text-foreground">
                  {formatOwnerDate(meter.installed_at, dateLocale)}
                </span>
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-secondary">{t('account.utilNoMeter')}</p>
          )}
        </div>
        {variant === 'finance' ? (
          <BalanceBadge balance={Number(waterBalance.balance_eur)} loading={waterLoading} />
        ) : null}
      </div>

      {meter && !waterLoading && variant === 'finance' && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">
              {previousIsInitial ? t('account.utilInitial') : t('account.utilLastReading')}
            </div>
            <div className="mt-1 text-lg font-semibold text-foreground">{formatM3(lastCurrent ?? previousDisplay, locale)} {t('account.m3')}</div>
            <div className="mt-0.5 text-[11px] text-muted">
              {lastActive
                ? formatOwnerDate(lastActive.reading_date, dateLocale)
                : t('account.utilInitialHint')}
            </div>
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.utilTariff')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {tariff ? Number(tariff.price_eur_per_m3).toFixed(2) : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-muted">{t('account.perM3')}</div>
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.debt')}</div>
            <div className={`mt-1 text-lg font-semibold ${waterBalance.balance_eur > 0 ? 'text-danger' : 'text-muted'}`}>
              {formatEur(Math.max(0, Number(waterBalance.balance_eur)))}
            </div>
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.overpay')}</div>
            <div className={`mt-1 text-lg font-semibold ${waterBalance.balance_eur < 0 ? 'text-success' : 'text-muted'}`}>
              {formatEur(Math.max(0, -Number(waterBalance.balance_eur)))}
            </div>
          </div>
        </div>
      )}

      {meter && !waterLoading && variant === 'meters' && (
        <div className={meterKpiGridClass}>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.utilLastReading')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {lastActive ? `${formatM3(Number(lastActive.current_value), locale)} ${t('account.m3')}` : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-muted">
              {lastActive
                ? formatOwnerDate(lastActive.reading_date, dateLocale)
                : t('account.utilNoReadings')}
            </div>
          </div>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">
              {previousIsInitial ? t('account.utilInitial') : t('account.previousReading')}
            </div>
            <div className="mt-1 text-lg font-semibold text-foreground">{formatM3(previousDisplay, locale)} {t('account.m3')}</div>
            <div className="mt-0.5 text-[11px] text-muted">
              {lastActive
                ? formatOwnerDate(lastActive.reading_date, dateLocale)
                : t('account.utilInitialHint')}
            </div>
          </div>
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.consumption')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {lastActive ? `${formatM3(Number(lastActive.consumption_m3), locale)} ${t('account.m3')}` : '—'}
            </div>
          </div>
          {!guestMode ? (
          <div className={meterKpiCardClass}>
            <div className="text-[11px] text-muted">{t('account.utilTariff')}</div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              {tariff ? Number(tariff.price_eur_per_m3).toFixed(2) : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-muted">{t('account.perM3')}</div>
          </div>
          ) : null}
          {!guestMode && onOpenFinance ? (
            <MeterFinanceStatus
              balance={Number(waterBalance.balance_eur)}
              loading={waterBalanceLoading}
              failed={waterBalanceFailed}
              onOpenFinances={() => onOpenFinance('water')}
            />
          ) : null}
        </div>
      )}

      {!meter && variant === 'meters' && !guestMode && onOpenFinance && (
        <div className={meterKpiGridClass}>
          <MeterFinanceStatus
            balance={Number(waterBalance.balance_eur)}
            loading={waterBalanceLoading}
            failed={waterBalanceFailed}
            onOpenFinances={() => onOpenFinance('water')}
          />
        </div>
      )}

      {meter && variant === 'meters' && waterMode === 'staff_only' && (
        <p className="mt-5 rounded-xl border border-border bg-background px-3 py-3 text-sm text-secondary">
          {t('account.waterStaffOnly')}
        </p>
      )}

      {meter && variant === 'meters' && waterMode === 'owner_and_staff' && (
        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <p className="text-sm font-medium text-foreground">{t('account.utilSubmitTitle')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-secondary">
              {t('account.utilCurrentM3')}
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min={submitMin}
                required
                value={currentValue}
                onChange={(e) => {
                  onFormChange();
                  setCurrentValue(e.target.value);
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
              <p className="font-medium text-accent">{t('account.utilSubmitOk')}</p>
              {success.charge_created ? (
                <p className="mt-1">
                  {t('account.consumption')} {formatM3(Number(success.consumption_m3), locale)} {t('account.m3')}
                  {' · '}
                  {t('account.utilCharged')} {formatEur(Number(success.charge_amount_eur))}
                </p>
              ) : (
                <p className="mt-1">{t('account.utilZeroCharge')}</p>
              )}
            </div>
          )}
          <button
            type="submit"
            disabled={submitting || serviceLocked}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {submitting ? t('account.utilSubmitting') : t('account.utilSubmit')}
          </button>
        </form>
      )}

      {!guestMode && variant === 'meters' ? (
        <div className="mt-6">
          {waterLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : (
            <MeterReadingHistory
              utility="water"
              compact
              emptyTitle={t('admin.noReadings')}
              entries={buildWaterHistoryEntries(
                readings as unknown as WaterHistoryInput[],
                new Map(meter ? [[meter.id, meter.meter_number]] : []),
              )}
            />
          )}
        </div>
      ) : null}
      {!guestMode && variant === 'finance' ? (
      <div className="mt-6">
        <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.utilHistory')}</p>
        {waterLoading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : readings.length === 0 ? (
          <p className="text-sm text-secondary">{t('account.utilNoReadings')}</p>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-2 py-1 font-medium">{t('account.utilColDate')}</th>
                  <th className="px-2 py-1 font-medium">{t('account.previousReading')}</th>
                  <th className="px-2 py-1 font-medium">{t('account.currentReading')}</th>
                  <th className="px-2 py-1 font-medium">{t('account.consumption')}</th>
                  <th className="px-2 py-1 font-medium">{t('account.utilTariff')}</th>
                  <th className="px-2 py-1 font-medium">{t('account.utilCharged')}</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((row) => {
                  const reversed = row.status === 'reversed';
                  return (
                    <tr key={row.id} className={reversed ? 'text-muted' : 'text-secondary'}>
                      <td className="whitespace-nowrap px-2 py-1.5">
                        {formatOwnerDate(row.reading_date, dateLocale)}
                        {reversed ? ` · ${t('account.utilReversed')}` : ''}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatM3(Number(row.previous_value), locale)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatM3(Number(row.current_value), locale)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatM3(Number(row.consumption_m3), locale)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{Number(row.tariff_eur_per_m3).toFixed(2)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatEur(Number(row.charge_amount_eur))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      ) : null}
    </div>
  );

  if (variant === 'meters') {
    return waterEnabled && meterTab === 'water' ? waterCard : null;
  }

  return (
    <div className="space-y-4">
      {waterEnabled && financeTab === 'water' && (
        <>
          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.financeTabWater')}</p>
                <p className="mt-1 text-sm text-secondary">
                  {t('account.utilTariff')}: {tariff ? `${Number(tariff.price_eur_per_m3).toFixed(2)} ${t('account.perM3')}` : '—'}
                </p>
              </div>
              <BalanceBadge balance={Number(waterBalance.balance_eur)} loading={waterLoading} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.utilCharged')}</div>
                <div className="mt-1 text-lg font-semibold">{formatEur(Number(waterBalance.charged_eur))}</div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.utilPaid')}</div>
                <div className="mt-1 text-lg font-semibold">{formatEur(Number(waterBalance.paid_eur))}</div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.debt')}</div>
                <div className={`mt-1 text-lg font-semibold ${waterBalance.balance_eur > 0 ? 'text-danger' : 'text-muted'}`}>
                  {formatEur(Math.max(0, Number(waterBalance.balance_eur)))}
                </div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.overpay')}</div>
                <div className={`mt-1 text-lg font-semibold ${waterBalance.balance_eur < 0 ? 'text-success' : 'text-muted'}`}>
                  {formatEur(Math.max(0, -Number(waterBalance.balance_eur)))}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.utilWaterOps')}</p>
            <div className="mt-3">
              {waterLoading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : (
                <LedgerList
                  rows={waterLedger}
                  empty={t('account.utilNoWaterLedger')}
                  dateLocale={dateLocale}
                  supabase={supabase}
                  receiptModule="water"
                />
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.utilHistory')}</p>
            {waterLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : readings.length === 0 ? (
              <p className="text-sm text-secondary">{t('account.utilNoReadings')}</p>
            ) : (
              <div className="-mx-1 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-2 py-1 font-medium">{t('account.utilColDate')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.consumption')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.utilCharged')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {readings.map((row) => (
                      <tr key={row.id} className={row.status === 'reversed' ? 'text-muted' : 'text-secondary'}>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {formatOwnerDate(row.reading_date, dateLocale)}
                          {row.status === 'reversed' ? ` · ${t('account.utilReversed')}` : ''}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatM3(Number(row.consumption_m3), locale)} {t('account.m3')}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatEur(Number(row.charge_amount_eur))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {electricityEnabled && financeTab === 'electricity' && (
        <>
          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.financeTabElectricity')}</p>
              </div>
              <BalanceBadge balance={Number(electricityBalance.balance_eur)} loading={electricityLoading} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.utilCharged')}</div>
                <div className="mt-1 text-lg font-semibold">{formatEur(Number(electricityBalance.charged_eur))}</div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.utilPaid')}</div>
                <div className="mt-1 text-lg font-semibold">{formatEur(Number(electricityBalance.paid_eur))}</div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.debt')}</div>
                <div className={`mt-1 text-lg font-semibold ${electricityBalance.balance_eur > 0 ? 'text-danger' : 'text-muted'}`}>
                  {formatEur(Math.max(0, Number(electricityBalance.balance_eur)))}
                </div>
              </div>
              <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
                <div className="text-[11px] text-muted">{t('account.overpay')}</div>
                <div className={`mt-1 text-lg font-semibold ${electricityBalance.balance_eur < 0 ? 'text-success' : 'text-muted'}`}>
                  {formatEur(Math.max(0, -Number(electricityBalance.balance_eur)))}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.elChargeHistory')}</p>
            {electricityLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : electricityCharges.length === 0 ? (
              <p className="text-sm text-secondary">{t('account.utilNoReadings')}</p>
            ) : (
              <div className="-mx-1 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-2 py-1 font-medium">{t('account.utilColDate')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.elConsDay')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.elConsNight')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.elTariffDay')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.elTariffNight')}</th>
                      <th className="px-2 py-1 font-medium">{t('account.utilCharged')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {electricityCharges.map((row) => (
                      <tr key={row.id} className="text-secondary">
                        <td className="whitespace-nowrap px-2 py-1.5">{formatOwnerDate(row.reading_date, dateLocale)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatKwh(Number(row.consumption_day), locale)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatKwh(Number(row.consumption_night), locale)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatElectricityTariff(Number(row.day_tariff_eur_per_kwh), locale)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatElectricityTariff(Number(row.night_tariff_eur_per_kwh), locale)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{formatEur(Number(row.total_amount_eur))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.elOpsHistory')}</p>
            <div className="mt-3">
              {electricityLoading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : (
                <LedgerList
                  rows={electricityLedger}
                  empty={t('account.utilNoElLedger')}
                  dateLocale={dateLocale}
                  supabase={supabase}
                  receiptModule="electricity"
                />
              )}
            </div>
          </div>
        </>
      )}

      {capitalEnabled && financeTab === 'capital' && (
        <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">{t('account.financeTabCapital')}</p>
            <p className="mt-1 text-sm text-secondary">{t('account.utilCapitalHint')}</p>
          </div>
          <BalanceBadge balance={Number(capitalBalance.balance_eur)} loading={capitalLoading} />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.utilCharged')}</div>
            <div className="mt-1 text-lg font-semibold" data-capital-kpi="charged">
              {formatEur(Number(capitalBalance.charged_eur))}
            </div>
            {capitalOpeningDebtAmt > 0 ? (
              <p className="mt-0.5 text-[10px] text-muted">
                {t('account.utilCapitalOpeningIncl', { amount: formatEur(capitalOpeningDebtAmt) })}
              </p>
            ) : null}
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.utilCashReceipts')}</div>
            <div className="mt-1 text-lg font-semibold" data-capital-kpi="cash">
              {formatEur(capitalCashReceipts)}
            </div>
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.debt')}</div>
            <div
              className={`mt-1 text-lg font-semibold ${capitalDebtAmt > 0 ? 'text-danger' : 'text-muted'}`}
              data-capital-kpi="balance"
            >
              {formatEur(capitalDebtAmt)}
            </div>
          </div>
          <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
            <div className="text-[11px] text-muted">{t('account.overpay')}</div>
            <div
              className={`mt-1 text-lg font-semibold ${capitalOverpayAmt > 0 ? 'text-success' : 'text-muted'}`}
              data-capital-kpi="overpay"
            >
              {formatEur(capitalOverpayAmt)}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.utilAssessments')}</p>
          {capitalLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : assessments.length === 0 ? (
            <p className="text-sm text-secondary">{t('account.utilNoCapital')}</p>
          ) : (
            <div className="space-y-2">
              {assessments.map((a) => {
                const docDate = capitalAssessmentDocumentDate({
                  decision_date: a.decision_date,
                  title: a.title,
                });
                return (
                  <div key={a.id} className="rounded-xl border border-border bg-background px-3 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{a.title}</p>
                        {a.description ? <p className="mt-0.5 text-xs text-secondary">{a.description}</p> : null}
                        <p className="mt-1 text-xs text-muted">
                          {docDate ? `${t('account.utilDecision')}: ${formatOwnerDate(docDate, dateLocale)}` : ''}
                          {docDate && a.due_date ? ' · ' : ''}
                          {a.due_date ? `${t('account.utilDue')}: ${formatOwnerDate(a.due_date, dateLocale)}` : ''}
                          {(docDate || a.due_date) ? ' · ' : ''}
                          {labelAssessmentStatus(a.status, t)}
                        </p>
                      </div>
                      {chargesByAssessment.has(a.id) ? (
                        <p className="text-sm font-semibold text-foreground">
                          {formatEur(chargesByAssessment.get(a.id) ?? 0)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-5">
          <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.utilCapitalOps')}</p>
          {capitalLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : (
            <LedgerList
              rows={capitalLedger}
              titles={assessmentTitles}
              empty={t('account.utilNoCapital')}
              dateLocale={dateLocale}
              supabase={supabase}
              receiptModule="capital_repair"
            />
          )}
        </div>
      </div>
      )}

      {internetEnabled && financeTab === 'internet' && (
        <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                {t('account.financeTabInternet')}
              </p>
              <p className="mt-1 text-sm text-secondary">{t('account.utilInternetHint')}</p>
            </div>
            <BalanceBadge balance={Number(internetBalance.balance_eur)} loading={internetLoading} />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
              <div className="text-[11px] text-muted">{t('account.utilCharged')}</div>
              <div className="mt-1 text-lg font-semibold">{formatEur(Number(internetBalance.charged_eur))}</div>
            </div>
            <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
              <div className="text-[11px] text-muted">{t('account.utilPaid')}</div>
              <div className="mt-1 text-lg font-semibold">{formatEur(Number(internetBalance.paid_eur))}</div>
            </div>
            <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
              <div className="text-[11px] text-muted">{t('account.debt')}</div>
              <div className={`mt-1 text-lg font-semibold ${internetBalance.balance_eur > 0 ? 'text-danger' : 'text-muted'}`}>
                {formatEur(Math.max(0, Number(internetBalance.balance_eur)))}
              </div>
            </div>
            <div className={`${compactKpiAlignClass} rounded-xl bg-background px-3 py-3`}>
              <div className="text-[11px] text-muted">{t('account.overpay')}</div>
              <div className={`mt-1 text-lg font-semibold ${internetBalance.balance_eur < 0 ? 'text-success' : 'text-muted'}`}>
                {formatEur(Math.max(0, -Number(internetBalance.balance_eur)))}
              </div>
            </div>
          </div>

          <div className="mt-5">
            <p className="mb-2 text-[11px] uppercase tracking-wider text-muted">{t('account.utilInternetOps')}</p>
            {internetLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : (
              <LedgerList
                rows={internetLedger}
                empty={t('account.utilNoInternet')}
                dateLocale={dateLocale}
                supabase={supabase}
                receiptModule="internet"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
