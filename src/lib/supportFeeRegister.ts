/**
 * Support Fee register sorting, filters, and operations-history presentation.
 * Presentation-only; does not alter financial amounts.
 */

import { isActiveSupportAssessmentStatus } from '@/lib/supportFeeBalance';
import { supportFeeSettledTowardFinal } from '@/lib/supportFeeAnnual';

export type SupportFeeRegisterStatusFilter =
  | 'all'
  | 'debt'
  | 'settled'
  | 'void'
  | 'waived';

export type SupportFeeRegisterBalanceFilter = 'all' | 'debt' | 'credit' | 'settled';

export type SupportFeeRegisterPricingFilter = 'all' | 'early' | 'late' | 'standard' | 'none';

export type SupportFeeRegisterSort =
  | 'section_apartment'
  | 'apartment'
  | 'balance_desc'
  | 'balance_asc'
  | 'section';

export type SupportFeeRegisterFilters = {
  apartmentQuery: string;
  status: SupportFeeRegisterStatusFilter;
  pricing: SupportFeeRegisterPricingFilter;
  /** Section code; '' = all */
  section: string;
  /** Block within section; '' = all */
  block: string;
  /** Billing year for charged/paid columns; null = default year chosen by UI */
  year: number | null;
  /** Financial balance filter (all-time outstanding / overpayment). */
  balance: SupportFeeRegisterBalanceFilter;
  sort: SupportFeeRegisterSort;
};

export const EMPTY_SUPPORT_FEE_REGISTER_FILTERS: SupportFeeRegisterFilters = {
  apartmentQuery: '',
  status: 'all',
  pricing: 'all',
  section: '',
  block: '',
  year: null,
  balance: 'all',
  sort: 'section_apartment',
};

export type SupportFeeRegisterRowInput = {
  propertyId: number;
  apartmentNumber: string | number;
  ownerName?: string | null;
  sectionCode?: string | null;
  blockCode?: string | null;
  overpayment?: number | null;
  /** All-time outstanding (canonical). */
  outstanding?: number | null;
  assessment?: {
    status?: string | null;
    remaining_due?: number | null;
    pricing_rule?: string | null;
    penalty_waived_at?: string | null;
  } | null;
};

export type SupportFeeOverviewRegisterRow = {
  propertyId: number;
  apartmentNumber: string | number;
  ownerName: string | null;
  sectionCode: string;
  blockCode: string;
  areaSqm: number | null;
  chargedEur: number | null;
  paidEur: number | null;
  /** All-time outstanding — not recomputed from current tariff. */
  balanceEur: number;
  overpayment: number;
  status: 'debt' | 'credit' | 'settled';
};

export type SupportFeeChargeRegisterRow = {
  propertyId: number;
  apartmentNumber: string | number;
  ownerName: string | null;
  sectionCode: string;
  blockCode: string;
  areaSqm: number | null;
  appliedRate: number | null;
  amountEur: number | null;
  state: 'charged' | 'preview' | 'need_data';
  needDataReason?: string | null;
  /** Saved assessment params when state=charged */
  finalAmount?: number | null;
  previewAmount?: number | null;
};

export type SupportFeeHistoryKind =
  | 'charge'
  | 'payment'
  | 'discount_context'
  | 'discount_reversal'
  | 'penalty_context'
  | 'penalty_waive'
  | 'correction'
  | 'tariff_change'
  | 'void'
  | 'restore'
  | 'reversal'
  | 'opening_obligation'
  | 'opening_settlement'
  | 'opening_credit'
  | 'other';

export type SupportFeeHistoryEntryInput = {
  id: number;
  property_id: number;
  kind: string;
  amount: number;
  period?: string | null;
  note?: string | null;
  reversal_reason?: string | null;
  recorded_by?: string | null;
  created_at: string;
};

export type SupportFeeHistoryRegisterRow = {
  propertyId: number;
  apartmentNumber: string | number;
  ownerName: string | null;
  sectionCode: string;
  blockCode: string;
  lastOperationAt: string | null;
  lastOperationKind: SupportFeeHistoryKind | null;
  lastOperationAmount: number | null;
};

const aptCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const sectionCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareApartmentNumbers(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
): number {
  return aptCollator.compare(String(a ?? ''), String(b ?? ''));
}

function sectionPrimaryRank(raw: string): number {
  const s = raw.trim();
  if (!s) return Number.POSITIVE_INFINITY;
  const ch = s[0] ?? '';
  const up = ch.toLocaleUpperCase();
  const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const li = latin.indexOf(up);
  if (li >= 0) return li * 2;
  if (up === 'А') return 0 * 2 + 1;
  if (up === 'Б') return 1 * 2 + 1;
  if (up === 'В') return 21 * 2 + 1;
  const cyr = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯ';
  const ci = cyr.indexOf(up);
  if (ci >= 0) return 200 + ci;
  return 1000 + (ch.codePointAt(0) ?? 0);
}

export function compareSupportFeeSectionCodes(a: string, b: string): number {
  const as = String(a ?? '').trim();
  const bs = String(b ?? '').trim();
  if (as === bs) return 0;
  const byRank = sectionPrimaryRank(as) - sectionPrimaryRank(bs);
  if (byRank !== 0) return byRank;
  return sectionCollator.compare(as, bs);
}

export function formatSupportFeeSectionBlock(sectionCode: string, blockCode: string): string {
  const s = sectionCode.trim();
  const b = blockCode.trim();
  if (s && b) return `${s} / ${b}`;
  if (s) return s;
  if (b) return b;
  return '—';
}

export function listSupportFeeSectionsFromProperties(
  properties: Array<{ section_code?: string | null }>,
): string[] {
  const set = new Set<string>();
  for (const p of properties) {
    const s = String(p.section_code ?? '').trim();
    if (s) set.add(s);
  }
  return [...set].sort(compareSupportFeeSectionCodes);
}

export function parseSupportFeeRegisterSort(
  raw: string | null | undefined,
): SupportFeeRegisterSort {
  if (
    raw === 'balance_desc' ||
    raw === 'balance_asc' ||
    raw === 'section' ||
    raw === 'apartment' ||
    raw === 'section_apartment'
  ) {
    return raw;
  }
  return 'section_apartment';
}

export function sortSupportFeeRegisterRows<T extends { apartmentNumber: string | number }>(
  rows: T[],
): T[] {
  return [...rows].sort((x, y) => compareApartmentNumbers(x.apartmentNumber, y.apartmentNumber));
}

export function supportFeeRegisterFiltersActive(f: SupportFeeRegisterFilters): boolean {
  return (
    f.status !== 'all' ||
    f.pricing !== 'all' ||
    f.balance !== 'all' ||
    Boolean(String(f.apartmentQuery ?? '').trim()) ||
    Boolean(f.section) ||
    Boolean(f.block) ||
    f.year != null ||
    f.sort !== 'section_apartment'
  );
}

export function filterSupportFeeRegisterRows(
  rows: SupportFeeRegisterRowInput[],
  filters: SupportFeeRegisterFilters,
): SupportFeeRegisterRowInput[] {
  const q = String(filters.apartmentQuery ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (q) {
      const apt = String(row.apartmentNumber ?? '').toLowerCase();
      const owner = String(row.ownerName ?? '').toLowerCase();
      const section = String(row.sectionCode ?? '').toLowerCase();
      if (!apt.includes(q) && !owner.includes(q) && !section.includes(q)) return false;
    }

    if (filters.section && String(row.sectionCode ?? '').trim() !== filters.section) return false;
    if (filters.block && String(row.blockCode ?? '').trim() !== filters.block) return false;

    const outstanding = Math.max(0, Number(row.outstanding ?? row.assessment?.remaining_due ?? 0));
    const over = Math.max(0, Number(row.overpayment ?? 0));
    if (filters.balance === 'debt' && !(outstanding > 0)) return false;
    if (filters.balance === 'credit' && !(over > 0 && outstanding <= 0)) return false;
    if (filters.balance === 'settled' && (outstanding > 0 || over > 0)) return false;

    const a = row.assessment;
    const status = String(a?.status ?? '').toLowerCase();
    const remaining = Math.max(0, Number(a?.remaining_due ?? 0));
    const waived = Boolean(a?.penalty_waived_at);

    if (filters.status === 'void' && status !== 'void') return false;
    if (filters.status === 'waived' && !waived) return false;
    if (filters.status === 'debt') {
      if (status === 'void' || !(remaining > 0 || outstanding > 0)) return false;
    }
    if (filters.status === 'settled') {
      if (outstanding > 0) return false;
      if (a && status === 'void') return false;
    }

    const rule = String(a?.pricing_rule ?? '');
    if (filters.pricing === 'none' && a != null) return false;
    if (filters.pricing === 'early' && rule !== 'early_full_payment') return false;
    if (filters.pricing === 'late' && rule !== 'late') return false;
    if (filters.pricing === 'standard' && rule !== 'standard') return false;

    return true;
  });
}

export function sortSupportFeeModuleRows<
  T extends {
    apartmentNumber: string | number;
    sectionCode?: string | null;
    blockCode?: string | null;
    balanceEur?: number;
  },
>(rows: T[], sort: SupportFeeRegisterSort): T[] {
  const copy = [...rows];
  if (sort === 'balance_desc') {
    return copy.sort((a, b) => (Number(b.balanceEur) || 0) - (Number(a.balanceEur) || 0));
  }
  if (sort === 'balance_asc') {
    return copy.sort((a, b) => (Number(a.balanceEur) || 0) - (Number(b.balanceEur) || 0));
  }
  if (sort === 'section_apartment') {
    return copy.sort((a, b) => {
      const s = compareSupportFeeSectionCodes(String(a.sectionCode ?? ''), String(b.sectionCode ?? ''));
      if (s !== 0) return s;
      const blk = compareSupportFeeSectionCodes(String(a.blockCode ?? ''), String(b.blockCode ?? ''));
      if (blk !== 0) return blk;
      return compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
    });
  }
  if (sort === 'section') {
    return copy.sort((a, b) => {
      const s = compareSupportFeeSectionCodes(String(a.sectionCode ?? ''), String(b.sectionCode ?? ''));
      if (s !== 0) return s;
      return compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
    });
  }
  return copy.sort((a, b) => compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber));
}

export type SupportFeeAssessmentAmountRow = {
  property_id: number;
  billing_year?: number | null;
  status?: string | null;
  final_amount?: number | null;
  remaining_due?: number | null;
  base_amount?: number | null;
  rate_eur_per_sqm_year_snapshot?: number | null;
  area_sqm_snapshot?: number | null;
  opening_import?: boolean | null;
};

export type SupportFeePropertyForRegister = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
  area_sqm?: number | null;
  overpayment?: number | null;
};

/**
 * Overview / payments register rows: charged+paid for selected year (saved assessment amounts),
 * balance = all-time outstanding. Never recomputes old obligations by current tariff.
 */
export function buildSupportFeeOverviewRegisterRows(
  properties: SupportFeePropertyForRegister[],
  assessments: SupportFeeAssessmentAmountRow[],
  outstandingByProperty: Map<number, number>,
  year: number,
): SupportFeeOverviewRegisterRow[] {
  return properties.map((p) => {
    const yearAssessments = assessments.filter(
      (a) =>
        a.property_id === p.id &&
        Number(a.billing_year) === year &&
        isActiveSupportAssessmentStatus(a.status),
    );
    let charged: number | null = null;
    let paid: number | null = null;
    if (yearAssessments.length > 0) {
      charged = 0;
      paid = 0;
      for (const a of yearAssessments) {
        const finalAmt = Number(a.final_amount ?? a.base_amount ?? 0);
        const remaining = Math.max(0, Number(a.remaining_due ?? 0));
        charged += finalAmt;
        paid += supportFeeSettledTowardFinal(finalAmt, remaining);
      }
      charged = Math.round(charged * 100) / 100;
      paid = Math.round(paid * 100) / 100;
    }
    const balanceEur = Math.max(0, outstandingByProperty.get(p.id) ?? 0);
    const overpayment = Math.max(0, Number(p.overpayment ?? 0));
    const status: SupportFeeOverviewRegisterRow['status'] =
      balanceEur > 0 ? 'debt' : overpayment > 0 ? 'credit' : 'settled';
    return {
      propertyId: p.id,
      apartmentNumber: p.apartment_number ?? '',
      ownerName: p.owner_name ?? null,
      sectionCode: String(p.section_code ?? '').trim(),
      blockCode: String(p.block_code ?? '').trim(),
      areaSqm:
        p.area_sqm != null && Number.isFinite(Number(p.area_sqm)) ? Number(p.area_sqm) : null,
      chargedEur: charged,
      paidEur: paid,
      balanceEur,
      overpayment,
      status,
    };
  });
}

export function sumSupportFeeYearCharged(
  assessments: SupportFeeAssessmentAmountRow[],
  year: number,
): number {
  let sum = 0;
  for (const a of assessments) {
    if (Number(a.billing_year) !== year) continue;
    if (!isActiveSupportAssessmentStatus(a.status)) continue;
    sum += Number(a.final_amount ?? a.base_amount ?? 0);
  }
  return Math.round(sum * 100) / 100;
}

export function buildSupportFeeHistoryRegisterRows(
  properties: SupportFeePropertyForRegister[],
  ledger: Array<{
    property_id: number;
    kind: string;
    amount: number;
    created_at: string;
    note?: string | null;
    reversal_reason?: string | null;
  }>,
): SupportFeeHistoryRegisterRow[] {
  const latest = new Map<
    number,
    { at: string; kind: SupportFeeHistoryKind; amount: number }
  >();
  for (const e of ledger) {
    const pid = Number(e.property_id);
    if (!Number.isFinite(pid)) continue;
    const at = String(e.created_at ?? '');
    const prev = latest.get(pid);
    if (!prev || at > prev.at) {
      latest.set(pid, {
        at,
        kind: enrichSupportFeeHistoryKind(e.kind, e.note ?? e.reversal_reason),
        amount: Number(e.amount) || 0,
      });
    }
  }
  return properties.map((p) => {
    const last = latest.get(p.id) ?? null;
    return {
      propertyId: p.id,
      apartmentNumber: p.apartment_number ?? '',
      ownerName: p.owner_name ?? null,
      sectionCode: String(p.section_code ?? '').trim(),
      blockCode: String(p.block_code ?? '').trim(),
      lastOperationAt: last?.at ?? null,
      lastOperationKind: last?.kind ?? null,
      lastOperationAmount: last?.amount ?? null,
    };
  });
}

/** URL filter namespaces: economy (`sf`) vs finance dual-entry (`ff`). */
export type SupportFeeUrlFilterNs = 'sf' | 'ff';

function sfFilterQueryParam(ns: SupportFeeUrlFilterNs): string {
  return ns === 'ff' ? 'ffQ' : 'q';
}

function sfFilterParam(ns: SupportFeeUrlFilterNs, key: string): string {
  return `${ns}${key}`;
}

export function readSupportFeeFiltersFromSearch(
  search: string,
  ns: SupportFeeUrlFilterNs = 'sf',
): SupportFeeRegisterFilters {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const apartmentQuery = (params.get(sfFilterQueryParam(ns)) ?? '').trim();
  const statusRaw = params.get(ns === 'sf' ? 'sfStatus' : filterParamAlias(ns, 'Status')) ?? 'all';
  const status: SupportFeeRegisterStatusFilter =
    statusRaw === 'debt' ||
    statusRaw === 'settled' ||
    statusRaw === 'void' ||
    statusRaw === 'waived'
      ? statusRaw
      : 'all';
  const balanceRaw = params.get(sfFilterParam(ns, 'Status')) ?? params.get(sfFilterParam(ns, 'Bal')) ?? 'all';
  const balance: SupportFeeRegisterBalanceFilter =
    balanceRaw === 'debt' || balanceRaw === 'credit' || balanceRaw === 'settled' ? balanceRaw : 'all';
  const section = (params.get(sfFilterParam(ns, 'Section')) ?? '').trim();
  const block = (params.get(sfFilterParam(ns, 'Block')) ?? '').trim();
  const yearRaw = params.get(sfFilterParam(ns, 'Year'));
  const yearNum = yearRaw != null && yearRaw !== '' ? Number(yearRaw) : NaN;
  const year = Number.isFinite(yearNum) && yearNum >= 2000 && yearNum <= 2100 ? Math.floor(yearNum) : null;
  const sort = parseSupportFeeRegisterSort(params.get(sfFilterParam(ns, 'Sort')));
  return {
    ...EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
    apartmentQuery,
    status,
    balance:
      ns === 'ff' || balance !== 'all'
        ? balance
        : status === 'debt' || status === 'settled'
          ? status
          : 'all',
    section,
    block,
    year,
    sort,
  };
}

function filterParamAlias(ns: SupportFeeUrlFilterNs, key: string): string {
  return sfFilterParam(ns, key);
}

export function writeSupportFeeFiltersToParams(
  params: URLSearchParams,
  filters: SupportFeeRegisterFilters,
  ns: SupportFeeUrlFilterNs = 'sf',
): void {
  const q = filters.apartmentQuery.trim();
  const qKey = sfFilterQueryParam(ns);
  if (q) params.set(qKey, q);
  else params.delete(qKey);

  if (ns === 'sf') {
    if (filters.status !== 'all') params.set('sfStatus', filters.status);
    else params.delete('sfStatus');
  }

  const balKey = sfFilterParam(ns, 'Status');
  if (filters.balance !== 'all') params.set(balKey, filters.balance);
  else params.delete(balKey);

  const sectionKey = sfFilterParam(ns, 'Section');
  if (filters.section) params.set(sectionKey, filters.section);
  else params.delete(sectionKey);

  const blockKey = sfFilterParam(ns, 'Block');
  if (filters.block) params.set(blockKey, filters.block);
  else params.delete(blockKey);

  const yearKey = sfFilterParam(ns, 'Year');
  if (filters.year != null) params.set(yearKey, String(filters.year));
  else params.delete(yearKey);

  const sortKey = sfFilterParam(ns, 'Sort');
  if (filters.sort !== 'section_apartment') params.set(sortKey, filters.sort);
  else params.delete(sortKey);
}

export function supportFeeFiltersEqual(
  a: SupportFeeRegisterFilters,
  b: SupportFeeRegisterFilters,
): boolean {
  return (
    a.apartmentQuery === b.apartmentQuery &&
    a.status === b.status &&
    a.pricing === b.pricing &&
    a.section === b.section &&
    a.block === b.block &&
    a.year === b.year &&
    a.balance === b.balance &&
    a.sort === b.sort
  );
}

/** Classify ledger kind for the operations-history card. */
export function classifySupportFeeHistoryKind(kind: string | null | undefined): SupportFeeHistoryKind {
  switch (String(kind ?? '')) {
    case 'charge':
      return 'charge';
    case 'payment':
      return 'payment';
    case 'payment_reversal':
      return 'reversal';
    case 'late_increase_waive':
      return 'penalty_waive';
    case 'early_discount':
    case 'individual_discount':
      return 'discount_context';
    case 'early_discount_reversal':
    case 'individual_discount_reversal':
      return 'discount_reversal';
    case 'late_penalty':
      return 'penalty_context';
    case 'late_penalty_reversal':
      return 'penalty_waive';
    case 'adjustment_debit':
    case 'adjustment_credit':
      return 'correction';
    case 'assessment_void':
      return 'void';
    case 'assessment_restore':
      return 'restore';
    case 'opening_obligation':
      return 'opening_obligation';
    case 'opening_historical_settlement':
      return 'opening_settlement';
    case 'opening_credit':
      return 'opening_credit';
    default:
      return 'other';
  }
}

export function supportFeeHistoryLooksLikeTariffChange(note: string | null | undefined): boolean {
  const s = String(note ?? '').toLowerCase();
  return /tariff|reprice|тариф|пересч|ставк/.test(s);
}

export function enrichSupportFeeHistoryKind(
  kind: string | null | undefined,
  note: string | null | undefined,
): SupportFeeHistoryKind {
  const base = classifySupportFeeHistoryKind(kind);
  if (base === 'correction' && supportFeeHistoryLooksLikeTariffChange(note)) {
    return 'tariff_change';
  }
  return base;
}

export function supportFeeHistoryKindLabelKey(kind: SupportFeeHistoryKind): string {
  switch (kind) {
    case 'charge':
      return 'admin.sfHistCharge';
    case 'payment':
      return 'admin.sfHistPayment';
    case 'discount_context':
      return 'admin.sfHistDiscount';
    case 'discount_reversal':
      return 'admin.sfHistDiscountReversal';
    case 'penalty_context':
      return 'admin.sfHistPenalty';
    case 'penalty_waive':
      return 'admin.sfHistPenaltyWaive';
    case 'correction':
      return 'admin.sfHistCorrection';
    case 'tariff_change':
      return 'admin.sfHistTariffChange';
    case 'void':
      return 'admin.sfHistVoid';
    case 'restore':
      return 'admin.sfHistRestore';
    case 'reversal':
      return 'admin.sfHistReversal';
    case 'opening_obligation':
      return 'admin.sfHistOpeningObligation';
    case 'opening_settlement':
      return 'admin.kindCreditOffset';
    case 'opening_credit':
      return 'admin.kindCreditOffset';
    default:
      return 'admin.kind';
  }
}

export function buildSupportFeeHistoryRows(
  entries: SupportFeeHistoryEntryInput[],
  aptByPropertyId: Map<number, string | number>,
): Array<{
  id: number;
  createdAt: string;
  apartmentNumber: string | number;
  historyKind: SupportFeeHistoryKind;
  amount: number;
  author: string | null;
  basis: string | null;
  period: string | null;
}> {
  return [...entries]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map((e) => ({
      id: e.id,
      createdAt: e.created_at,
      apartmentNumber: aptByPropertyId.get(e.property_id) ?? e.property_id,
      historyKind: enrichSupportFeeHistoryKind(e.kind, e.note ?? e.reversal_reason),
      amount: Number(e.amount) || 0,
      author: e.recorded_by ? String(e.recorded_by) : null,
      basis: e.reversal_reason || e.note || null,
      period: e.period ?? null,
    }));
}
