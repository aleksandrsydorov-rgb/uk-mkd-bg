'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { OwnerUtilityFinanceSummary } from '@/components/account/OwnerUtilityFinanceSummary';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import {
  type ElectricityCharge,
  type ElectricityLedger,
} from '@/lib/electricity';
import type { InternetLedger } from '@/lib/internet';
import {
  emptyBalance,
  formatEur,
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
import { labelAssessmentStatus } from '@/i18n/labels';
import { capitalAssessmentDocumentDate } from '@/lib/capitalRepairUi';
import {
  OwnerMeterHistoryList,
  type OwnerMeterHistoryRow,
} from '@/components/meters/OwnerMeterHistoryList';
import { OwnerMeterIdentityCard } from '@/components/meters/OwnerMeterIdentityCard';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { AppDateInput } from '@/components/ui/AppDateInput';
type Variant = 'finance' | 'meters';
export type FinanceTab =
  | 'overview'
  | 'support'
  | 'water'
  | 'electricity'
  | 'capital'
  | 'internet'
  | 'deposit'
  | 'tariffs';
export type MeterTab = 'water' | 'electricity';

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

  const [waterMeters, setWaterMeters] = useState<WaterMeter[]>([]);
  const [selectedWaterMeterId, setSelectedWaterMeterId] = useState('');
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
  const [readingHistoryOpen, setReadingHistoryOpen] = useState(false);
  const [capitalDecisionsOpen, setCapitalDecisionsOpen] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const meter = useMemo(() => {
    if (selectedWaterMeterId) {
      return waterMeters.find((m) => m.id === selectedWaterMeterId) ?? null;
    }
    if (waterMeters.length === 1) return waterMeters[0] ?? null;
    return null;
  }, [waterMeters, selectedWaterMeterId]);

  const lastActive = useMemo(() => {
    // Last accepted reading always belongs to the selected meter only.
    if (!meter) return null;
    return lastActiveReading(readings.filter((r) => r.meter_id === meter.id));
  }, [readings, meter]);
  const lastCurrent = lastActive ? Number(lastActive.current_value) : null;
  const submitMin = lastCurrent ?? Number(meter?.initial_reading ?? 0);
  const today = todayIsoDate();

  const waterMeterNumberById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of waterMeters) {
      const num = String(m.meter_number ?? '').trim();
      if (num) map.set(m.id, num);
    }
    return map;
  }, [waterMeters]);

  const waterHistoryRows = useMemo((): OwnerMeterHistoryRow[] => {
    // History is scoped to the selected meter (empty until one is chosen when multi).
    if (!meter) return [];
    const readingRows: OwnerMeterHistoryRow[] = readings
      .filter((row) => row.meter_id === meter.id)
      .map((row) => {
        const charge = Number(row.charge_amount_eur);
        const cancelled = String(row.status ?? '') === 'reversed';
        return {
          kind: 'reading' as const,
          id: String(row.id),
          date: row.reading_date,
          meterNumber: waterMeterNumberById.get(row.meter_id) ?? null,
          utility: 'water' as const,
          valuePrimary: Number(row.current_value),
          valueSecondary: null,
          chargeEur: !cancelled && Number.isFinite(charge) && charge > 0 ? charge : null,
          cancelled,
        };
      });
    const linkedReadingIds = new Set(
      waterLedger.filter((r) => r.kind === 'charge' && r.reading_id).map((r) => String(r.reading_id)),
    );
    // Property-level ledger ops stay visible once a meter is selected (not meter-scoped).
    const opRows: OwnerMeterHistoryRow[] = waterLedger
      .filter((row) => {
        if (row.kind === 'charge' && row.reading_id && linkedReadingIds.has(String(row.reading_id))) {
          return false;
        }
        return row.reading_id == null;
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
                : kind === 'charge'
                  ? t('account.meterOpCharge')
                  : t('account.meterOpOpening');
        return {
          kind: 'operation' as const,
          id: `wl-${row.id}`,
          date: String(row.created_at).slice(0, 10),
          label,
          amountEur: Number(row.amount_eur),
          credit,
        };
      });
    return [...readingRows, ...opRows];
  }, [readings, waterLedger, waterMeterNumberById, meter, t]);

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
        const mapped: WaterMeter[] = list
          .filter((row) => row.meter_id)
          .map(
            (row) =>
              ({
                id: String(row.meter_id),
                property_id: propertyId,
                meter_number: String(row.meter_number ?? ''),
                initial_reading: Number(row.initial_reading ?? 0),
                installed_at: todayIsoDate(),
                retired_at: null,
                replacement_reason: null,
                assigned_by_email: null,
                created_at: new Date().toISOString(),
              }) as WaterMeter,
          );
        setWaterMeters(mapped);
        setSelectedWaterMeterId(mapped.length === 1 ? mapped[0]!.id : '');
        const guestReadings: WaterReading[] = [];
        for (const row of list) {
          if (!row.meter_id || row.last_value == null) continue;
          const lastVal = Number(row.last_value);
          if (!Number.isFinite(lastVal)) continue;
          const initial = Number(row.initial_reading ?? 0);
          guestReadings.push({
            id: `guest-last-${row.meter_id}`,
            property_id: propertyId,
            meter_id: String(row.meter_id),
            reading_date: todayIsoDate(),
            previous_value: initial,
            current_value: lastVal,
            consumption_m3: Math.max(0, lastVal - initial),
            status: 'active',
            created_at: new Date().toISOString(),
          } as WaterReading);
        }
        setReadings(guestReadings);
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
          .order('id', { ascending: true }),
        supabase
          .from('water_readings')
          .select('*')
          .eq('property_id', propertyId)
          .order('reading_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('water_ledger')
          .select('*')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

      if (meterRes.error && !isMissingRelation(meterRes.error, 'water_meters')) throw meterRes.error;
      const meterRows = ((meterRes.data as WaterMeter[] | null) ?? []).filter((m) => m.retired_at == null);
      setWaterMeters(meterRows);
      setSelectedWaterMeterId((prev) => {
        if (meterRows.length === 1) return meterRows[0]!.id;
        if (prev && meterRows.some((m) => m.id === prev)) return prev;
        return '';
      });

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
      setWaterMeters([]);
      setSelectedWaterMeterId('');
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
      setWaterMeters([]);
      setSelectedWaterMeterId('');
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

  const capitalFinanceLedger = useMemo(
    () =>
      capitalLedger.map((row) => ({
        id: row.id,
        created_at: row.created_at,
        kind: row.kind,
        amount_eur: Number(row.amount_eur),
        note:
          row.note ||
          (row.assessment_id ? assessmentTitles.get(row.assessment_id) ?? null : null),
      })),
    [capitalLedger, assessmentTitles],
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

    if (waterMeters.length > 1 && !meter?.id) {
      setSubmitError(t('account.pickMeter'));
      return;
    }
    setSubmitting(true);
    try {
      const rpcArgs: {
        p_property_id: number;
        p_current_value: number;
        p_reading_date: string;
        p_idempotency_key: string;
        p_meter_id?: string;
      } = {
        p_property_id: propertyId,
        p_current_value: normalized,
        p_reading_date: readingDate,
        p_idempotency_key: idempotencyKeyRef.current,
      };
      if (meter?.id) rpcArgs.p_meter_id = meter.id;
      const { data, error } = await supabase.rpc('submit_water_reading', rpcArgs);
      if (error) {
        const code = mapSubmitWaterError(error.message ?? '');
        const map: Record<ReturnType<typeof mapSubmitWaterError>, string> = {
          noMeter: t('account.utilErrNoMeter'),
          meterRequired: t('account.pickMeter'),
          meterNotOnProperty: t('admin.errMeterNotOnProperty'),
          lower: t('account.utilErrLower'),
          datePrev: t('account.utilErrDatePrev'),
          future: t('account.utilErrFuture'),
          conflict: t('account.utilErrConflict'),
          disabled: t('account.utilErrDisabled'),
          staffOnly: t('account.metersStaffOnly'),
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

  const lastAcceptedLabel = lastActive
    ? `${formatM3(Number(lastActive.current_value), locale)} ${t('account.m3')} · ${formatOwnerDate(lastActive.reading_date, dateLocale)}`
    : '—';

  const waterStaffOnly = waterMode === 'staff_only';
  const waterCanSubmit = waterMeters.length > 0 && waterMode === 'owner_and_staff' && meter != null;
  const waterShowHistory = !guestMode && waterMeters.length > 0;

  const waterMeterCards =
    waterLoading ? null : waterMeters.length === 0 ? (
      <OwnerMeterIdentityCard
        title={t('account.meterLabel')}
        emptyMessage={t('account.meterUnassigned')}
      />
    ) : waterMeters.length === 1 ? (
      <OwnerMeterIdentityCard
        title={t('account.meterLabel')}
        meterNumber={String(waterMeters[0]!.meter_number ?? '').trim() || null}
        emptyMessage={t('account.meterUnassigned')}
        footnote={waterStaffOnly ? t('account.metersStaffOnly') : null}
      />
    ) : (
      <div className="space-y-2">
        {waterMeters.length > 1 ? (
          <p className="text-xs text-secondary">{t('account.pickMeter')}</p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {waterMeters.map((m) => {
            const num = String(m.meter_number ?? '').trim();
            return (
              <OwnerMeterIdentityCard
                key={m.id}
                title={t('account.meterLabel')}
                meterNumber={num || null}
                emptyMessage={t('account.meterUnassigned')}
                selected={selectedWaterMeterId === m.id}
                onSelect={() => {
                  onFormChange();
                  setSelectedWaterMeterId(m.id);
                  setSubmitError(null);
                  setSuccess(null);
                }}
                footnote={
                  waterStaffOnly && selectedWaterMeterId === m.id
                    ? t('account.metersStaffOnly')
                    : null
                }
              />
            );
          })}
        </div>
      </div>
    );

  const waterCard = (
    <div className="space-y-4">
      {waterMeterCards}

      {waterCanSubmit ? (
        <div className="rounded-xl border border-border bg-surface p-5 md:p-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-sm font-semibold text-foreground">{t('account.utilSubmitTitleWater')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm text-secondary">
                {t('account.utilCurrentM3')}
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={submitMin}
                  required
                  placeholder={t('account.utilReadingPlaceholder')}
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
              disabled={submitting || serviceLocked || waterLoading || !meter}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {submitting ? t('account.utilSubmitting') : t('account.utilSubmitShort')}
            </button>
            <p className="text-sm text-secondary">
              {t('account.utilLastAcceptedReading', { value: waterLoading ? '…' : lastAcceptedLabel })}
            </p>
          </form>
        </div>
      ) : null}

      {waterMeters.length > 0 && waterStaffOnly && meter ? (
        <div className="rounded-xl border border-border bg-surface px-5 py-4 md:px-6">
          <p className="text-sm text-secondary">
            {t('account.utilLastAcceptedReading', { value: waterLoading ? '…' : lastAcceptedLabel })}
          </p>
        </div>
      ) : null}

      {waterShowHistory ? (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left md:px-5"
            onClick={() => setReadingHistoryOpen((v) => !v)}
            aria-expanded={readingHistoryOpen}
          >
            <span className="text-sm font-semibold text-foreground">
              {t('account.utilReadingHistoryWater')}
            </span>
            {readingHistoryOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            )}
          </button>
          {readingHistoryOpen ? (
            <div className="border-t border-border px-4 pb-4 pt-3 md:px-5">
              {waterLoading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : !meter && waterMeters.length > 1 ? (
                <p className="text-sm text-secondary">{t('account.pickMeter')}</p>
              ) : (
                <OwnerMeterHistoryList
                  rows={waterHistoryRows}
                  emptyTitle={t('admin.noReadings')}
                />
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {electricityEnabled ? (
        <p className="text-xs text-muted">{t('account.metersSwitchToElectricity')}</p>
      ) : null}
    </div>
  );

  if (variant === 'meters') {
    return waterEnabled && meterTab === 'water' ? waterCard : null;
  }

  return (
    <div className="space-y-4">
      {waterEnabled && financeTab === 'water' ? (
        <OwnerUtilityFinanceSummary
          moduleLabel={t('account.financeTabWater')}
          historyTitle={t('account.utilWaterFinanceHistory')}
          balanceEur={Number(waterBalance.balance_eur)}
          loading={waterLoading || waterBalanceLoading}
          ledger={waterLedger}
          emptyHistory={t('account.utilNoWaterLedger')}
        />
      ) : null}

      {electricityEnabled && financeTab === 'electricity' ? (
        <OwnerUtilityFinanceSummary
          moduleLabel={t('account.financeTabElectricity')}
          historyTitle={t('account.utilElectricityFinanceHistory')}
          balanceEur={Number(electricityBalance.balance_eur)}
          loading={electricityLoading}
          ledger={electricityLedger}
          emptyHistory={t('account.utilNoElLedger')}
        />
      ) : null}

      {capitalEnabled && financeTab === 'capital' ? (
        <div className="space-y-4">
          <OwnerUtilityFinanceSummary
            moduleLabel={t('account.financeTabCapital')}
            historyTitle={t('account.utilCapitalFinanceHistory')}
            balanceEur={Number(capitalBalance.balance_eur)}
            loading={capitalLoading}
            ledger={capitalFinanceLedger}
            emptyHistory={t('account.utilFinanceOpsEmpty')}
          />

          {!capitalLoading && assessments.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-border bg-surface">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left md:px-5"
                onClick={() => setCapitalDecisionsOpen((v) => !v)}
                aria-expanded={capitalDecisionsOpen}
              >
                <span className="text-sm font-semibold text-foreground">
                  {t('account.utilAssessments')}
                </span>
                {capitalDecisionsOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                )}
              </button>
              {capitalDecisionsOpen ? (
                <div className="space-y-2 border-t border-border px-4 pb-4 pt-3 md:px-5">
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
                            {a.description ? (
                              <p className="mt-0.5 text-xs text-secondary">{a.description}</p>
                            ) : null}
                            <p className="mt-1 text-xs text-muted">
                              {docDate
                                ? `${t('account.utilDecision')}: ${formatOwnerDate(docDate, dateLocale)}`
                                : ''}
                              {docDate && a.due_date ? ' · ' : ''}
                              {a.due_date
                                ? `${t('account.utilDue')}: ${formatOwnerDate(a.due_date, dateLocale)}`
                                : ''}
                              {docDate || a.due_date ? ' · ' : ''}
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
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {internetEnabled && financeTab === 'internet' ? (
        <OwnerUtilityFinanceSummary
          moduleLabel={t('account.financeTabInternet')}
          historyTitle={t('account.utilInternetFinanceHistory')}
          balanceEur={Number(internetBalance.balance_eur)}
          loading={internetLoading}
          ledger={internetLedger}
          emptyHistory={t('account.utilFinanceOpsEmpty')}
        />
      ) : null}
    </div>
  );
}
