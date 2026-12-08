import type { Database } from '@/lib/database.types';

export type WaterMeter = Database['public']['Tables']['water_meters']['Row'];
/** @deprecated Prefer ApplicableUtilityTariff from tariffs.ts for current rates. Legacy table shape kept for historical SELECT. */
export type WaterTariff = Database['public']['Tables']['water_tariffs']['Row'];
export type WaterReading = Database['public']['Tables']['water_readings']['Row'];
export type WaterLedger = Database['public']['Tables']['water_ledger']['Row'];

/** Core-backed current water rate for owner/admin display (Package 2). */
export type CurrentWaterTariffView = {
  tariff_version_id: string;
  valid_from: string;
  price_eur_per_m3: number;
};
export type CapitalAssessment = Database['public']['Tables']['capital_repair_assessments']['Row'];
export type CapitalLedger = Database['public']['Tables']['capital_repair_ledger']['Row'];

export type UtilityBalance = {
  charged_eur: number;
  paid_eur: number;
  adjustments_debit_eur: number;
  adjustments_credit_eur: number;
  balance_eur: number;
};

export type WaterSubmitResult = {
  reading_id: string;
  property_id: number;
  meter_id: string;
  meter_number: string;
  reading_date: string;
  previous_value: number;
  current_value: number;
  consumption_m3: number;
  tariff_eur_per_m3: number;
  charge_amount_eur: number;
  charge_created: boolean;
};

export type LedgerKind = 'charge' | 'payment' | 'adjustment_debit' | 'adjustment_credit';

export function emptyBalance(): UtilityBalance {
  return {
    charged_eur: 0,
    paid_eur: 0,
    adjustments_debit_eur: 0,
    adjustments_credit_eur: 0,
    balance_eur: 0,
  };
}

/** Display-only money. Without locale keeps a stable 2-decimal string for existing callers. */
export function formatMoneyNumber(n: number, locale?: string) {
  const value = Number(n);
  const safe = Number.isFinite(value) ? value : 0;
  if (!locale) return safe.toFixed(2);
  return new Intl.NumberFormat(numberFormatLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatEur(n: number, locale?: string) {
  return `${formatMoneyNumber(n, locale)} €`;
}

/** Display-only area (sqm). Null/NaN → null so callers can show "—". */
export function formatAreaSqm(n: number | null | undefined, locale: string = 'ru'): string | null {
  if (n == null) return null;
  const value = Number(n);
  if (!Number.isFinite(value)) return null;
  return new Intl.NumberFormat(numberFormatLocale(locale), {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export const WATER_VOLUME_DECIMALS = 1;
export const UTILITY_READING_DECIMALS = 1;

function numberFormatLocale(locale: string) {
  if (locale === 'en' || locale.startsWith('en')) return 'en-US';
  if (locale === 'bg' || locale.startsWith('bg')) return 'bg-BG';
  return 'ru-RU';
}

export function formatUtilityReading(n: number, locale: string = 'ru') {
  return new Intl.NumberFormat(numberFormatLocale(locale), {
    minimumFractionDigits: UTILITY_READING_DECIMALS,
    maximumFractionDigits: UTILITY_READING_DECIMALS,
  }).format(Number(n));
}

export function formatM3(n: number, locale: string = 'ru') {
  return formatUtilityReading(n, locale);
}

export function formatKwh(n: number, locale: string = 'ru') {
  return formatUtilityReading(n, locale);
}

export function normalizeWaterVolume(n: number) {
  return Number(Number(n).toFixed(WATER_VOLUME_DECIMALS));
}

export function parseWaterVolume(raw: string) {
  return Number(String(raw).replace(',', '.'));
}

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function balanceTone(balance: number): 'debt' | 'over' | 'settled' {
  if (balance > 0) return 'debt';
  if (balance < 0) return 'over';
  return 'settled';
}

export function lastActiveReading(readings: WaterReading[]): WaterReading | null {
  return readings.find((r) => r.status === 'active') ?? null;
}

/** True when the reading already posted an operational charge (MTR-3F charged path). */
export function waterReadingHasCharge(reading: Pick<WaterReading, 'charge_amount_eur'> | null | undefined) {
  return Number(reading?.charge_amount_eur ?? 0) > 0;
}

/** Uncharged corrections: admin or engineer (active). Charged/paid: admin only. Matches MTR-3/3F RPCs. */
export function canCorrectWaterReading(
  role?: string | null,
  active?: boolean | null,
  hasCharge = false,
) {
  if (active !== true) return false;
  if (hasCharge) return exactStaffRole(role) === STAFF_ROLE_ADMIN;
  return canAssignWaterMeter(role);
}

/**
 * Client-side estimate matching correct_water_reading charged delta.
 * Returns null when uncharged (no ledger adjustment) or inputs are incomplete.
 */
export function estimateWaterCorrectionDeltaEur(
  reading: Pick<WaterReading, 'previous_value' | 'tariff_eur_per_m3' | 'charge_amount_eur'>,
  correctedValue: number,
): number | null {
  if (!waterReadingHasCharge(reading)) return null;
  if (!Number.isFinite(correctedValue) || correctedValue < 0) return null;
  const prev = Number(reading.previous_value);
  const tariff = Number(reading.tariff_eur_per_m3);
  if (!Number.isFinite(prev) || !Number.isFinite(tariff)) return null;
  const newCharge = Math.round((correctedValue - prev) * tariff * 100) / 100;
  const oldCharge = Number(reading.charge_amount_eur);
  if (!Number.isFinite(oldCharge)) return null;
  return Math.round((newCharge - oldCharge) * 100) / 100;
}

export function mapSubmitWaterError(message: string): 'noMeter' | 'meterRequired' | 'meterNotOnProperty' | 'lower' | 'datePrev' | 'future' | 'conflict' | 'disabled' | 'staffOnly' | 'generic' {
  const msg = message.toLowerCase();
  if (msg.includes('water readings are disabled')) return 'disabled';
  if (msg.includes('submitted by the management company') || (msg.includes('not authorized') && msg.includes('staff'))) return 'staffOnly';
  if (msg.includes('no active water meter')) return 'noMeter';
  if (msg.includes('multiple active water meters') || msg.includes('meter_id is required')) return 'meterRequired';
  if (msg.includes('water meter not found for property')) return 'meterNotOnProperty';
  if (msg.includes('cannot be lower than previous')) return 'lower';
  if (msg.includes('earlier than previous reading') || msg.includes('earlier than meter installation')) return 'datePrev';
  if (msg.includes('cannot be in the future')) return 'future';
  if (msg.includes('idempotency key conflict')) return 'conflict';
  return 'generic';
}

export const STAFF_ROLE_ADMIN = 'администрация';
export const STAFF_ROLE_ACCOUNTANT = 'бухгалтер';
export const STAFF_ROLE_ENGINEER = 'инженер';
export const STAFF_ROLE_CLEANER = 'уборщик';

export function exactStaffRole(role?: string | null) {
  return role ?? '';
}

export function canSeeWaterAdmin(role?: string | null) {
  const r = exactStaffRole(role);
  return r === STAFF_ROLE_ADMIN || r === STAFF_ROLE_ACCOUNTANT || r === STAFF_ROLE_ENGINEER;
}

export function canAssignWaterMeter(role?: string | null) {
  const r = exactStaffRole(role);
  return r === STAFF_ROLE_ADMIN || r === STAFF_ROLE_ENGINEER;
}

export type WaterMode = 'owner_and_staff' | 'staff_only';
export const DEFAULT_WATER_MODE: WaterMode = 'owner_and_staff';

export function parseWaterMode(value: unknown): WaterMode {
  if (value === 'owner_and_staff' || value === 'staff_only') {
    return value;
  }
  // Legacy `disabled` → module off; remap to default when mode column still holds it.
  return DEFAULT_WATER_MODE;
}

/** Owner cabinet surfaces: only when information mode is owner_and_staff.
 *  staff_only keeps the module for staff workplaces but hides it from owners.
 */
export function isOwnerModuleEnabled(mode: string | null | undefined) {
  return mode === 'owner_and_staff';
}

export function canSubmitWaterStaff(role?: string | null, active?: boolean | null) {
  if (active !== true) return false;
  return canAssignWaterMeter(role);
}

export function canManageWaterTariff(role?: string | null) {
  const r = exactStaffRole(role);
  return r === STAFF_ROLE_ADMIN || r === STAFF_ROLE_ACCOUNTANT;
}

export function canManageWaterFinance(role?: string | null) {
  const r = exactStaffRole(role);
  return r === STAFF_ROLE_ADMIN || r === STAFF_ROLE_ACCOUNTANT;
}

export function canSeeCapitalAdmin(role?: string | null) {
  return canManageWaterFinance(role);
}

export function canSeeElectricityFinance(role?: string | null) {
  return canManageWaterFinance(role);
}

export function canManageElectricityTariff(role?: string | null) {
  return canManageWaterTariff(role);
}

export type AdminRpcErrorKey =
  | 'admin.errMeterAssigned'
  | 'admin.errMeterInUse'
  | 'admin.errNoMeter'
  | 'admin.errMeterRequired'
  | 'admin.errMeterNotOnProperty'
  | 'admin.errReadingLower'
  | 'admin.errTariffDate'
  | 'admin.errNoTariff'
  | 'admin.errCapitalTariff'
  | 'admin.errInternetTariff'
  | 'admin.errInternetOpening'
  | 'admin.errInternetBusy'
  | 'admin.errInternetNotActive'
  | 'admin.errInternetPeriod'
  | 'admin.errInternetPeriodOverlap'
  | 'admin.errInternetBillingMethod'
  | 'admin.errInternetPeriodDates'
  | 'admin.errInternetCancelTaken'
  | 'admin.errServiceLock'
  | 'admin.errCleaningDatePast'
  | 'admin.errLegacyTariffDisabled'
  | 'admin.errCapitalDup'
  | 'admin.errIdempotency'
  | 'admin.errNoAccess'
  | 'admin.errUtilityModeSave'
  | 'admin.errReadingsDisabled'
  | 'admin.errCorrectionReason'
  | 'admin.errCorrectionLatest'
  | 'admin.errCorrectionNotActive'
  | 'admin.errCorrectionAdjPosted'
  | 'admin.elMixedBlock'
  | 'admin.elUnknownBlock'
  | 'admin.elNotLegalBlock'
  | 'admin.elRateInvalid'
  | 'admin.elLegalMonthChangeReasonRequired'
  | 'admin.errGeneric';

/** True when utility tariff RPC reports no published tariff (fresh install / unpublished). */
export function isUtilityTariffUnavailableMessage(message: string): boolean {
  const msg = message.toLowerCase();
  return (
    msg.includes('no electricity tariff is defined') ||
    msg.includes('no water tariff configured') ||
    msg.includes('no applicable tariff')
  );
}

export function mapAdminRpcError(message: string): AdminRpcErrorKey {
  const msg = message.toLowerCase();
  if (msg.includes('active water meter is already assigned') || msg.includes('active electricity meter is already assigned')) return 'admin.errMeterAssigned';
  if (msg.includes('meter number is already in use')) return 'admin.errMeterInUse';
  if (msg.includes('no active water meter') || msg.includes('no active electricity meter') || msg.includes('electricity meter is not assigned')) return 'admin.errNoMeter';
  if (
    msg.includes('multiple active water meters') ||
    msg.includes('multiple active electricity meters') ||
    msg.includes('meter_id is required')
  ) {
    return 'admin.errMeterRequired';
  }
  if (
    msg.includes('water meter not found for property') ||
    msg.includes('electricity meter not found for property')
  ) {
    return 'admin.errMeterNotOnProperty';
  }
  if (msg.includes('cannot be lower than previous')) return 'admin.errReadingLower';
  if (msg.includes('correction reason is required')) return 'admin.errCorrectionReason';
  if (msg.includes('only the latest active reading may be corrected')) return 'admin.errCorrectionLatest';
  if (msg.includes('reading is not active')) return 'admin.errCorrectionNotActive';
  if (msg.includes('financial adjustment already posted')) return 'admin.errCorrectionAdjPosted';
  if (msg.includes('no capital repair tariff')) return 'admin.errCapitalTariff';
  if (msg.includes('no internet tariff') || msg.includes('package_30 and day rates are required')) {
    return 'admin.errInternetTariff';
  }
  if (msg.includes('internet_opening_not_confirmed') || msg.includes('internet opening not confirmed')) {
    return 'admin.errInternetOpening';
  }
  if (msg.includes('paid periods overlap')) return 'admin.errInternetPeriodOverlap';
  if (msg.includes('billing method must be')) return 'admin.errInternetBillingMethod';
  if (msg.includes('period end must be on or after')) return 'admin.errInternetPeriodDates';
  if (msg.includes('already connected or pending')) return 'admin.errInternetBusy';
  if (
    msg.includes('request_internet_extend: not active') ||
    msg.includes('request_internet_disconnect: not active') ||
    msg.includes('admin_internet_disconnect_debt: not active') ||
    msg.includes('admin_request_internet_disable: not active')
  ) {
    return 'admin.errInternetNotActive';
  }
  if (msg.includes('admin_request_internet_enable: not inactive')) {
    return 'admin.errInternetBusy';
  }
  if (msg.includes('invalid period') || msg.includes('period required') || msg.includes('start in the past') || msg.includes('start must')) {
    return 'admin.errInternetPeriod';
  }
  if (msg.includes('cancel_internet_connect_request: already taken') || msg.includes('cancel_internet_connect_request: not pending')) {
    return 'admin.errInternetCancelTaken';
  }
  if (msg.includes('function is not unique') || msg.includes('ambiguous')) {
    return 'admin.errGeneric';
  }
  if (msg.includes('service_lock: restricted') || msg.includes('service_lock')) {
    return 'admin.errServiceLock';
  }
  if (msg.includes('preferred_date in the past')) {
    return 'admin.errCleaningDatePast';
  }
  if (isUtilityTariffUnavailableMessage(msg)) return 'admin.errNoTariff';
  if (msg.includes('legacy tariff publication disabled')) return 'admin.errLegacyTariffDisabled';
  if (msg.includes('tariff already exists') || msg.includes('already exists for this valid_from')) {
    return 'admin.errTariffDate';
  }
  if (msg.includes('capital repair charge already exists') || msg.includes('charge already exists')) {
    return 'admin.errCapitalDup';
  }
  if (msg.includes('idempotency key conflict')) return 'admin.errIdempotency';
  if (msg.includes('water readings are disabled') || msg.includes('electricity readings are disabled')) return 'admin.errReadingsDisabled';
  if (
    msg.includes('not authorized') ||
    msg.includes('permission denied') ||
    msg.includes('not allowed') ||
    msg.includes('not authenticated')
  ) {
    return 'admin.errNoAccess';
  }
  if (msg.includes('settings row not found')) return 'admin.errUtilityModeSave';
  if (msg.includes('mixed natural and legal')) return 'admin.elMixedBlock';
  if (msg.includes('owner type cannot be determined')) return 'admin.elUnknownBlock';
  if (msg.includes('legal-entity calculation does not apply')) return 'admin.elNotLegalBlock';
  if (msg.includes('meter billing_subject is not legal')) return 'admin.elNotLegalBlock';
  if (msg.includes('correction reason required')) return 'admin.elLegalMonthChangeReasonRequired';
  if (msg.includes('rates unchanged')) return 'admin.elRateInvalid';
  if (msg.includes('rate precision') || msg.includes('rate is required') || msg.includes('rate cannot be negative')) {
    return 'admin.elRateInvalid';
  }
  if (msg.includes('confirmed rates cannot be changed') || msg.includes('confirmed snapshot is immutable')) {
    return 'admin.errGeneric';
  }
  return 'admin.errGeneric';
}

export function currentWaterTariff(tariffs: WaterTariff[], asOf = todayIsoDate()): WaterTariff | null {
  return tariffs.find((row) => row.valid_from <= asOf) ?? null;
}

export function currentWaterTariffViewFromCore(row: {
  tariff_version_id: string;
  valid_from: string;
  rates: Record<string, number> | null;
} | null): CurrentWaterTariffView | null {
  if (!row?.rates) return null;
  const price = Number(row.rates.base);
  if (!Number.isFinite(price)) return null;
  return {
    tariff_version_id: row.tariff_version_id,
    valid_from: row.valid_from,
    price_eur_per_m3: price,
  };
}
