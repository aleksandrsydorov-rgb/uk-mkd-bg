export type ElectricityMode = 'owner_and_staff' | 'staff_only';
export type ElectricitySource = 'owner' | 'staff' | 'system';

export const DEFAULT_ELECTRICITY_MODE: ElectricityMode = 'owner_and_staff';

export type MeterReadingRow = {
  id: number;
  property_id: number | null;
  meter_type: string | null;
  value: number | null;
  reading_date: string | null;
  submitted_by: string | null;
  created_at?: string;
  submitted_source?: string | null;
  idempotency_key?: string | null;
  electricity_meter_id?: string | null;
  status?: string | null;
  reading_kind?: string | null;
  reversal_reason?: string | null;
  photo_url?: string | null;
};

export type ElectricityMeter = {
  id: string;
  property_id: number;
  meter_number: string;
  initial_day_reading: number;
  initial_night_reading: number;
  installed_at: string;
  retired_at: string | null;
  replacement_reason: string | null;
  assigned_by_email: string;
  created_at: string;
  /** natural = auto published tariff; legal = staff rate confirmation queue */
  billing_subject?: 'natural' | 'legal' | string | null;
  billing_subject_confirmed_at?: string | null;
};

export type ElectricityPair = {
  key: string;
  reading_date: string;
  created_at: string;
  day: number | null;
  night: number | null;
  prevDay: number | null;
  prevNight: number | null;
  consumptionDay: number | null;
  consumptionNight: number | null;
  source: ElectricitySource | null;
  submitted_by: string | null;
  electricity_meter_id: string | null;
  meter_number: string | null;
  day_reading_id: number | null;
  night_reading_id: number | null;
  status: string | null;
  reading_kind: string | null;
  reversal_reason: string | null;
  photo_url: string | null;
};

export type ElectricitySubmitResult = {
  day_reading_id: number;
  night_reading_id: number;
  property_id: number;
  reading_date: string;
  previous_day: number;
  current_day: number;
  consumption_day: number;
  previous_night: number;
  current_night: number;
  consumption_night: number;
  submitted_source: string;
  day_tariff_eur_per_kwh?: number;
  night_tariff_eur_per_kwh?: number;
  day_amount_eur?: number;
  night_amount_eur?: number;
  total_amount_eur?: number;
  charge_created?: boolean;
};

export type ElectricityTariff = {
  id: string;
  day_price_eur_per_kwh: number;
  night_price_eur_per_kwh: number;
  valid_from: string;
  note: string | null;
  created_by_email: string | null;
  created_at: string;
};

/** Core-backed current electricity rates for owner/admin display (Package 2). */
export type CurrentElectricityTariffView = {
  tariff_version_id: string;
  valid_from: string;
  day_price_eur_per_kwh: number;
  night_price_eur_per_kwh: number;
};

export type ElectricityCharge = {
  id: string;
  property_id: number;
  reading_date: string;
  previous_day: number;
  current_day: number;
  previous_night: number;
  current_night: number;
  consumption_day: number;
  consumption_night: number;
  day_tariff_eur_per_kwh: number;
  night_tariff_eur_per_kwh: number;
  day_amount_eur: number;
  night_amount_eur: number;
  total_amount_eur: number;
  created_at: string;
  day_reading_id?: number;
  night_reading_id?: number;
};

export type ElectricityChargeCorrectionRef = Pick<
  ElectricityCharge,
  | 'id'
  | 'previous_day'
  | 'previous_night'
  | 'day_tariff_eur_per_kwh'
  | 'night_tariff_eur_per_kwh'
  | 'total_amount_eur'
> & {
  day_reading_id: number;
  night_reading_id: number;
};

export type ElectricityLedger = {
  id: string;
  property_id: number;
  charge_id: string | null;
  kind: string;
  amount_eur: number;
  note: string | null;
  recorded_by_email: string | null;
  idempotency_key: string;
  created_at: string;
};

export function currentElectricityTariff(rows: ElectricityTariff[], onDate?: string) {
  const day = onDate ?? new Date().toISOString().slice(0, 10);
  return [...rows]
    .filter((row) => row.valid_from <= day)
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0] ?? null;
}

export function currentElectricityTariffViewFromCore(row: {
  tariff_version_id: string;
  valid_from: string;
  rates: Record<string, number> | null;
} | null): CurrentElectricityTariffView | null {
  if (!row?.rates) return null;
  const day = Number(row.rates.day);
  const night = Number(row.rates.night);
  if (!Number.isFinite(day) || !Number.isFinite(night)) return null;
  return {
    tariff_version_id: row.tariff_version_id,
    valid_from: row.valid_from,
    day_price_eur_per_kwh: day,
    night_price_eur_per_kwh: night,
  };
}

/** Format a stored electricity rate without premature 2-dp rounding (min 2, up to 6 significant fraction digits). */
export function formatElectricityTariffRate(n: number, locale?: string) {
  const value = Number(n);
  const safe = Number.isFinite(value) ? value : 0;
  const loc =
    !locale || locale === 'en' || locale.startsWith('en')
      ? 'en-US'
      : locale === 'bg' || locale.startsWith('bg')
        ? 'bg-BG'
        : 'ru-RU';
  return new Intl.NumberFormat(loc, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(safe);
}

export function formatElectricityTariff(n: number, locale?: string) {
  const unit = locale === 'en' ? '€/kWh' : '€/кВт·ч';
  return `${formatElectricityTariffRate(n, locale)} ${unit}`;
}

export function parseElectricityMode(value: unknown): ElectricityMode {
  if (value === 'owner_and_staff' || value === 'staff_only') {
    return value;
  }
  return DEFAULT_ELECTRICITY_MODE;
}

export function canSubmitElectricityStaff(role?: string | null, active?: boolean | null) {
  if (active !== true) return false;
  const r = (role ?? '').trim().toLowerCase();
  return r === 'администрация' || r === 'инженер';
}

/** Month legal tariff + bulk charge: admin or accountant. */
export function canApproveElectricityLegalMonth(role?: string | null, active?: boolean | null) {
  if (active !== true) return false;
  const r = (role ?? '').trim().toLowerCase();
  return r === 'администрация' || r === 'бухгалтер';
}

/** Single pending legal charge after month rates exist. */
export function canConfirmElectricityLegalCharge(role?: string | null, active?: boolean | null) {
  if (active !== true) return false;
  const r = (role ?? '').trim().toLowerCase();
  return r === 'администрация' || r === 'бухгалтер' || r === 'инженер';
}

export function canManageElectricityMeter(role?: string | null, active?: boolean | null) {
  return canSubmitElectricityStaff(role, active);
}

/** Uncharged: admin/engineer active. Charged/paid: admin only. Matches MTR-3/3F RPCs. */
export function canCorrectElectricityReading(
  role?: string | null,
  active?: boolean | null,
  hasCharge = false,
) {
  if (active !== true) return false;
  const r = (role ?? '').trim().toLowerCase();
  if (hasCharge) return r === 'администрация';
  return r === 'администрация' || r === 'инженер';
}

export function electricityPairIsActive(pair: Pick<ElectricityPair, 'status'>) {
  return !pair.status || pair.status === 'active';
}

/** Newest-first pairs: first active complete pair for the active meter (MTR-3 latest rule). */
export function latestCorrectableElectricityPair(
  pairsNewestFirst: ElectricityPair[],
  meter: ElectricityMeter | null,
): ElectricityPair | null {
  const scoped = meter
    ? pairsNewestFirst.filter((p) => p.electricity_meter_id === meter.id)
    : pairsNewestFirst;
  return (
    scoped.find(
      (p) =>
        electricityPairIsActive(p) &&
        p.day_reading_id != null &&
        p.night_reading_id != null &&
        p.day != null &&
        p.night != null,
    ) ?? null
  );
}

/**
 * Client estimate matching charged correct_electricity_reading delta.
 * Returns null when no charge ref or inputs incomplete — UI must not invent amounts.
 */
export function estimateElectricityCorrectionDeltaEur(
  charge: ElectricityChargeCorrectionRef | null | undefined,
  correctedDay: number,
  correctedNight: number,
): number | null {
  if (!charge) return null;
  if (!Number.isFinite(correctedDay) || !Number.isFinite(correctedNight)) return null;
  if (correctedDay < 0 || correctedNight < 0) return null;
  const dayAmt =
    (correctedDay - Number(charge.previous_day)) * Number(charge.day_tariff_eur_per_kwh);
  const nightAmt =
    (correctedNight - Number(charge.previous_night)) * Number(charge.night_tariff_eur_per_kwh);
  if (!Number.isFinite(dayAmt) || !Number.isFinite(nightAmt)) return null;
  const newTotal = Math.round((dayAmt + nightAmt) * 100) / 100;
  const oldTotal = Number(charge.total_amount_eur);
  if (!Number.isFinite(oldTotal)) return null;
  return Math.round((newTotal - oldTotal) * 100) / 100;
}

export function activeElectricityMeter(meters: ElectricityMeter[]) {
  return meters.find((m) => m.retired_at == null) ?? null;
}

/** Owner display for the active meter. Previous is never the same pair as current. */
export function electricityActiveMeterReadings(
  pairsNewestFirst: ElectricityPair[],
  meter: ElectricityMeter | null,
) {
  if (!meter) {
    const latest = pairsNewestFirst[0] ?? null;
    return {
      currentDay: latest?.day ?? null,
      currentNight: latest?.night ?? null,
      previousDay: latest?.prevDay ?? null,
      previousNight: latest?.prevNight ?? null,
      readingDate: latest?.reading_date ?? null,
      submitFloorDay: latest?.day ?? null,
      submitFloorNight: latest?.night ?? null,
    };
  }

  const meterPairs = pairsNewestFirst.filter((p) => p.electricity_meter_id === meter.id);
  const current = meterPairs[0] ?? null;
  const prior = meterPairs[1] ?? null;
  const initialDay = Number(meter.initial_day_reading);
  const initialNight = Number(meter.initial_night_reading);

  return {
    currentDay: current?.day ?? null,
    currentNight: current?.night ?? null,
    previousDay: prior?.day ?? initialDay,
    previousNight: prior?.night ?? initialNight,
    readingDate: current?.reading_date ?? null,
    submitFloorDay: current?.day ?? initialDay,
    submitFloorNight: current?.night ?? initialNight,
  };
}

/** Presentation only: strip a leading № / No. so labels like "Счётчик № {n}" are not doubled. */
export function displayElectricityMeterNumber(value?: string | null) {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  return raw.replace(/^(?:№|n[oо]\.?|no\.?)\s*/i, '').trim() || raw;
}

export function pairElectricityReadings(
  rows: MeterReadingRow[],
  meters: ElectricityMeter[] = [],
): ElectricityPair[] {
  const meterById = new Map(meters.map((m) => [m.id, m]));
  const groups = new Map<string, MeterReadingRow[]>();
  for (const row of rows) {
    if (row.meter_type !== 'electricity_day' && row.meter_type !== 'electricity_night') continue;
    const idem = row.idempotency_key?.trim();
    const key = idem
      ? `idemp:${idem}`
      : `legacy:${row.reading_date ?? ''}|${(row.created_at ?? '').slice(0, 19)}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const pairs: ElectricityPair[] = [...groups.entries()].map(([key, list]) => {
    const dayRow = list.find((r) => r.meter_type === 'electricity_day') ?? null;
    const nightRow = list.find((r) => r.meter_type === 'electricity_night') ?? null;
    const sample = dayRow ?? nightRow!;
    const readingKind = dayRow?.reading_kind ?? nightRow?.reading_kind ?? null;
    const sourceRaw = sample.submitted_source;
    const source: ElectricitySource | null =
      sourceRaw === 'owner' || sourceRaw === 'staff' || sourceRaw === 'system'
        ? sourceRaw
        : readingKind === 'opening'
          ? 'system'
          : sample.submitted_by
            ? 'staff'
            : null;
    const meterId = dayRow?.electricity_meter_id ?? nightRow?.electricity_meter_id ?? null;
    const dayStatus = dayRow?.status ?? null;
    const nightStatus = nightRow?.status ?? null;
    const status =
      dayStatus === 'reversed' || nightStatus === 'reversed'
        ? 'reversed'
        : dayStatus ?? nightStatus ?? 'active';
    const reason =
      dayRow?.reversal_reason?.trim() ||
      nightRow?.reversal_reason?.trim() ||
      null;
    const photo =
      dayRow?.photo_url?.trim() || nightRow?.photo_url?.trim() || null;
    return {
      key,
      reading_date: sample.reading_date ?? '',
      created_at: sample.created_at ?? '',
      day: dayRow?.value != null ? Number(dayRow.value) : null,
      night: nightRow?.value != null ? Number(nightRow.value) : null,
      prevDay: null,
      prevNight: null,
      consumptionDay: null,
      consumptionNight: null,
      source,
      submitted_by: sample.submitted_by,
      electricity_meter_id: meterId,
      meter_number: meterId ? meterById.get(meterId)?.meter_number ?? null : null,
      day_reading_id: dayRow?.id ?? null,
      night_reading_id: nightRow?.id ?? null,
      status,
      reading_kind: readingKind,
      reversal_reason: reason,
      photo_url: photo,
    };
  });

  pairs.sort((a, b) => {
    const dateCmp = String(a.reading_date).localeCompare(String(b.reading_date));
    if (dateCmp !== 0) return dateCmp;
    return String(a.created_at).localeCompare(String(b.created_at));
  });

  // Per-meter chain only — never bridge consumption across a replacement.
  // Opening rows are visible but do not contribute consumption.
  let prevDay: number | null = null;
  let prevNight: number | null = null;
  let prevMeterId: string | null | undefined = undefined;
  for (const pair of pairs) {
    if (prevMeterId !== pair.electricity_meter_id) {
      prevDay = null;
      prevNight = null;
    }
    pair.prevDay = prevDay;
    pair.prevNight = prevNight;
    const opening = pair.reading_kind === 'opening';
    if (opening) {
      pair.consumptionDay = null;
      pair.consumptionNight = null;
    } else {
      pair.consumptionDay =
        pair.day != null && prevDay != null ? Number((pair.day - prevDay).toFixed(3)) : null;
      pair.consumptionNight =
        pair.night != null && prevNight != null ? Number((pair.night - prevNight).toFixed(3)) : null;
    }
    if (pair.day != null) prevDay = pair.day;
    if (pair.night != null) prevNight = pair.night;
    prevMeterId = pair.electricity_meter_id;
  }

  return pairs.reverse();
}

export function mapSubmitElectricityError(
  message: string,
):
  | 'lower'
  | 'datePrev'
  | 'future'
  | 'conflict'
  | 'disabled'
  | 'staffOnly'
  | 'noMeter'
  | 'meterRequired'
  | 'meterNotOnProperty'
  | 'generic' {
  const msg = message.toLowerCase();
  if (msg.includes('electricity readings are disabled')) return 'disabled';
  if (msg.includes('submitted by the management company') || msg.includes('staff only')) return 'staffOnly';
  if (msg.includes('electricity meter is not assigned') || msg.includes('no active electricity meter')) return 'noMeter';
  if (msg.includes('multiple active electricity meters') || msg.includes('meter_id is required')) {
    return 'meterRequired';
  }
  if (msg.includes('electricity meter not found for property')) return 'meterNotOnProperty';
  if (msg.includes('cannot be lower than previous')) return 'lower';
  if (msg.includes('earlier than previous reading') || msg.includes('earlier than meter installation')) return 'datePrev';
  if (msg.includes('cannot be in the future')) return 'future';
  if (msg.includes('idempotency key conflict')) return 'conflict';
  return 'generic';
}
