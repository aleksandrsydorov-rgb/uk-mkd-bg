'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { presentLedgerOperationKind, presentLedgerOperationNote } from '@/lib/financeLedgerPresent';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import {
  balanceTone,
  emptyBalance,
  formatEur,
  formatKwh,
  formatM3,
  type UtilityBalance,
} from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  aggregateUtilityBalances,
  balanceRpcForService,
  buildUtilityFinanceRegisterRows,
  ledgerTableForService,
  receiptModuleForService,
  sumModuleTotalsFromRegisterRows,
  type UtilityFinanceRegisterRow,
  type UtilityFinanceService,
  type UtilityLedgerAggRow,
  type UtilityModuleTotals,
} from '@/lib/utilityFinanceRegister';
import {
  EMPTY_UTILITY_MODULE_FILTERS,
  buildElectricityRegisterRows,
  buildInternetRegisterRows,
  buildWaterRegisterRows,
  filterUtilityModuleRows,
  formatSectionBlock,
  indexInternetSubs,
  listSectionsFromProperties,
  parseUtilityRegisterSort,
  clampWaterPeriodRange,
  pickElectricitySnapsForDateRange,
  pickWaterSnapsForDateRange,
  sortUtilityModuleRows,
  utilityModuleFiltersActive,
  type ElectricityRegisterRow,
  type InternetRegisterRow,
  type UtilityModuleRegisterFilters,
  type WaterRegisterRow,
} from '@/lib/utilityModuleRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminMetricCard,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import {
  AdminUtilityRegisterFiltersBar,
  utilityRegisterFilterLabelClass,
  utilityRegisterFilterSelectWideClass,
  utilityRegisterFilterDateClass,
} from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { AdminModal } from '@/components/admin/AdminModal';
import {
  emptyReceiptPayFields,
  PaymentReceiptPayFields,
  type PaymentReceiptPayFieldValues,
} from '@/components/paymentReceipts/PaymentReceiptPayFields';
import { PaymentSuccessBanner } from '@/components/paymentReceipts/PaymentReceiptActions';
import { LedgerPaymentReceiptCell } from '@/components/paymentReceipts/LedgerPaymentReceiptCell';
import {
  finishReceiptForPayment,
  prepareReceiptIntentFromFields,
} from '@/lib/paymentReceipts/afterPayment';
import {
  guardDepositPaymentAmount,
  isClientDepositMethod,
  ledgerIdFromDepositOrPaymentRpc,
  recordPaymentMaybeFromDeposit,
} from '@/lib/ownerDeposit';
import type { PaymentReceiptRow } from '@/lib/paymentReceipts/types';
import { PropertyIdentityLink } from '@/components/admin/PropertyIdentityLink';
import {
  RegisterPaymentColumnHeader,
  RegisterPaymentIconButton,
} from '@/components/admin/RegisterPaymentIconButton';
import { StatusBadge } from '@/components/account/ownerUi';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name: string | null;
};

type LedgerRow = {
  id: string | number;
  kind: string;
  amount_eur: number | string | null;
  note: string | null;
  created_at: string;
};

const fieldClass = adminFieldClass;
const cardClass = `${adminCardClass} p-4 md:p-5`;

function firstRow<T>(data: T[] | T | null | undefined): T | null {
  if (!data) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

function serviceTitleKey(service: UtilityFinanceService) {
  if (service === 'water') return 'admin.water';
  if (service === 'electricity') return 'admin.electricityFinance';
  return 'admin.internet';
}

function registerTitleKey(service: UtilityFinanceService) {
  if (service === 'water') return 'admin.utilRegWaterTitle';
  if (service === 'electricity') return 'admin.utilRegElectricityTitle';
  return 'admin.utilRegInternetTitle';
}

function connectionStatusLabel(
  status: string,
  t: (k: string) => string,
  /** Finance payments register: no enable/disable task wording. */
  paymentsOnly = false,
) {
  const s = String(status ?? '').toLowerCase();
  if (paymentsOnly) {
    // Technical queue stays in Интернет → Заявки; finance only needs on/off for billing.
    if (s === 'active' || s === 'pending_disable' || s === 'pending_off') {
      return t('admin.internetStatusActive');
    }
    if (
      s === 'inactive' ||
      s === 'disabled' ||
      s === 'disconnected' ||
      s === 'pending_enable' ||
      s === 'pending_on'
    ) {
      return t('admin.internetStatusInactive');
    }
    if (s === 'none' || !s) return t('admin.internetStatusNone');
    return status;
  }
  if (s === 'active') return t('admin.internetStatusActive');
  if (s === 'inactive' || s === 'disabled' || s === 'disconnected') {
    return t('admin.internetStatusInactive');
  }
  if (s === 'pending_enable' || s === 'pending_on') return t('admin.internetPendingEnable');
  if (s === 'pending_disable' || s === 'pending_off') return t('admin.internetPendingDisable');
  if (s === 'none' || !s) return t('admin.internetStatusNone');
  return status;
}

function connectionStatusTone(
  status: string,
  paymentsOnly = false,
): 'success' | 'warning' | 'neutral' {
  const s = String(status ?? '').toLowerCase();
  if (paymentsOnly) {
    if (s === 'active' || s === 'pending_disable' || s === 'pending_off') return 'success';
    return 'neutral';
  }
  if (s === 'active') return 'success';
  if (s === 'pending_enable' || s === 'pending_disable' || s === 'pending_on' || s === 'pending_off') {
    return 'warning';
  }
  return 'neutral';
}

/** URL filter namespaces keep Финансы and Коммунальные screens independent. */
export type UtilityFinanceUrlFilterNs = 'uf' | 'ff';

function filterQueryParam(ns: UtilityFinanceUrlFilterNs): string {
  return ns === 'ff' ? 'ffQ' : 'q';
}

function filterParam(ns: UtilityFinanceUrlFilterNs, key: string): string {
  return `${ns}${key}`;
}

export function readUtilityFiltersFromSearch(
  search: string,
  ns: UtilityFinanceUrlFilterNs = 'uf',
): UtilityModuleRegisterFilters {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const query = (params.get(filterQueryParam(ns)) ?? '').trim();
  const statusRaw = params.get(filterParam(ns, 'Status')) ?? 'all';
  const status: UtilityModuleRegisterFilters['status'] =
    statusRaw === 'debt' || statusRaw === 'credit' || statusRaw === 'settled' ? statusRaw : 'all';
  const section = (params.get(filterParam(ns, 'Section')) ?? '').trim();
  const block = (params.get(filterParam(ns, 'Block')) ?? '').trim();
  const periodYm = (params.get(filterParam(ns, 'Period')) ?? '').trim();
  const clamped = clampWaterPeriodRange(
    (params.get(filterParam(ns, 'From')) ?? '').trim(),
    (params.get(filterParam(ns, 'To')) ?? '').trim(),
  );
  const connection = (params.get(filterParam(ns, 'Conn')) ?? '').trim();
  const sort = parseUtilityRegisterSort(params.get(filterParam(ns, 'Sort')));
  return {
    query,
    status,
    section,
    block,
    periodYm,
    periodFrom: clamped.periodFrom,
    periodTo: clamped.periodTo,
    connection,
    sort,
  };
}

function utilityFiltersEqual(a: UtilityModuleRegisterFilters, b: UtilityModuleRegisterFilters): boolean {
  return (
    a.query === b.query &&
    a.status === b.status &&
    a.section === b.section &&
    a.block === b.block &&
    a.periodYm === b.periodYm &&
    a.periodFrom === b.periodFrom &&
    a.periodTo === b.periodTo &&
    a.connection === b.connection &&
    a.sort === b.sort
  );
}

export function AdminUtilityFinanceWorkplace({
  service,
  supabase,
  properties,
  canOperate,
  focusPropertyId,
  onPropertyChange,
  extraCardActions,
  onModuleTotals,
  showDebtorsSignal = 0,
  connectionFilterSignal = null,
  ledgerKinds,
  listPaymentAction = false,
  urlFilterNs = 'uf',
  registerRowOpensCard = true,
}: {
  service: UtilityFinanceService;
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  focusPropertyId?: number | '';
  onPropertyChange?: (id: number | '') => void;
  /** Optional service-specific actions below the payment form (e.g. internet period charge). */
  extraCardActions?: React.ReactNode;
  /** Module-wide totals from the same ledger aggregate as the register (not one apartment). */
  onModuleTotals?: (totals: UtilityModuleTotals | null) => void;
  /** Increment to filter the register to complex debtors (water overview debt card). */
  showDebtorsSignal?: number;
  /** Internet overview: set connection status filter (active / pending_enable / …). */
  connectionFilterSignal?: { status: string; nonce: number } | null;
  /** When set, ops history shows only these ledger kinds (e.g. payment / payment_reversal). */
  ledgerKinds?: readonly string[];
  /** Water Payments / Finance: per-row «Register payment» opens the existing pay form in a modal. */
  listPaymentAction?: boolean;
  /**
   * URL filter namespace for this surface.
   * `uf` = Коммунальные → Вода (overview/payments); `ff` = Финансы → Вода.
   */
  urlFilterNs?: UtilityFinanceUrlFilterNs;
  /** When false, register rows stay list-only (apartment name still opens PropertyIdentityLink). */
  registerRowOpensCard?: boolean;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog: confirmDialog } = useAppConfirm(t('common.close'));
  const [view, setView] = useState<'register' | 'card'>('register');
  const [propertyId, setPropertyId] = useState<number | ''>(
    focusPropertyId != null && focusPropertyId !== '' ? focusPropertyId : '',
  );
  const [payPopupId, setPayPopupId] = useState<number | ''>('');
  const payReturnFocusRef = useRef<HTMLElement | null>(null);
  const urlFilterNsRef = useRef(urlFilterNs);
  urlFilterNsRef.current = urlFilterNs;
  const [filters, setFilters] = useState<UtilityModuleRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_UTILITY_MODULE_FILTERS;
    return readUtilityFiltersFromSearch(window.location.search, urlFilterNs);
  });
  /** Only push filter edits to the URL — never wipe return/deep-link q on remount. */
  const userFilterEditRef = useRef(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  function readUtilityFiltersFromLocation(): UtilityModuleRegisterFilters {
    return readUtilityFiltersFromSearch(window.location.search, urlFilterNsRef.current);
  }

  // Re-hydrate after apartment-card «return» / Back-Forward without wiping typed filters.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      if (userFilterEditRef.current) return;
      const next = readUtilityFiltersFromLocation();
      setFilters((prev) => (utilityFiltersEqual(prev, next) ? prev : next));
    };
    window.addEventListener('popstate', syncFromUrl);
    const poll = window.setInterval(() => {
      if (userFilterEditRef.current) return;
      const next = readUtilityFiltersFromLocation();
      const cur = filtersRef.current;
      if (utilityFiltersEqual(cur, next)) return;
      if (!utilityModuleFiltersActive(next) && next.sort === 'section_apartment') return;
      setFilters(next);
    }, 400);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!userFilterEditRef.current || typeof window === 'undefined') return;
    if (view !== 'register' && !listPaymentAction) return;
    const ns = urlFilterNs;
    const qKey = filterQueryParam(ns);
    const params = new URLSearchParams(window.location.search);
    const nextQ = filters.query.trim();
    const nextStatus = filters.status;
    if (nextQ) params.set(qKey, nextQ);
    else params.delete(qKey);
    if (nextStatus !== 'all') params.set(filterParam(ns, 'Status'), nextStatus);
    else params.delete(filterParam(ns, 'Status'));
    if (filters.section) params.set(filterParam(ns, 'Section'), filters.section);
    else params.delete(filterParam(ns, 'Section'));
    if (filters.block) params.set(filterParam(ns, 'Block'), filters.block);
    else params.delete(filterParam(ns, 'Block'));
    if (service === 'water' || service === 'electricity') {
      params.delete(filterParam(ns, 'Period'));
      if (filters.periodFrom) params.set(filterParam(ns, 'From'), filters.periodFrom);
      else params.delete(filterParam(ns, 'From'));
      if (filters.periodTo) params.set(filterParam(ns, 'To'), filters.periodTo);
      else params.delete(filterParam(ns, 'To'));
    } else {
      params.delete(filterParam(ns, 'From'));
      params.delete(filterParam(ns, 'To'));
      if (filters.periodYm) params.set(filterParam(ns, 'Period'), filters.periodYm);
      else params.delete(filterParam(ns, 'Period'));
    }
    if (filters.connection) params.set(filterParam(ns, 'Conn'), filters.connection);
    else params.delete(filterParam(ns, 'Conn'));
    if (filters.sort !== 'section_apartment') params.set(filterParam(ns, 'Sort'), filters.sort);
    else params.delete(filterParam(ns, 'Sort'));
    const qs = params.toString();
    const currentQs = window.location.search.replace(/^\?/, '');
    if (qs === currentQs) {
      userFilterEditRef.current = false;
      return;
    }
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(window.history.state, '', url);
    userFilterEditRef.current = false;
  }, [
    filters.query,
    filters.status,
    filters.section,
    filters.block,
    filters.periodYm,
    filters.periodFrom,
    filters.periodTo,
    filters.connection,
    filters.sort,
    service,
    view,
    listPaymentAction,
    urlFilterNs,
  ]);
  const [registerRows, setRegisterRows] = useState<UtilityFinanceRegisterRow[]>([]);
  const [waterRows, setWaterRows] = useState<WaterRegisterRow[]>([]);
  const [electricityRows, setElectricityRows] = useState<ElectricityRegisterRow[]>([]);
  const [internetRows, setInternetRows] = useState<InternetRegisterRow[]>([]);
  const [internetTariffLabel, setInternetTariffLabel] = useState<string | null>(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [balance, setBalance] = useState<UtilityBalance>(emptyBalance());
  const [cardLoading, setCardLoading] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payReceiptFields, setPayReceiptFields] = useState<PaymentReceiptPayFieldValues>(emptyReceiptPayFields);
  const [lastPayReceipt, setLastPayReceipt] = useState<PaymentReceiptRow | null>(null);
  const [lastPayAmountLabel, setLastPayAmountLabel] = useState<string | null>(null);
  const payKeyRef = useRef(crypto.randomUUID());
  /**
   * After «К реестру», ignore focusPropertyId until the next explicit openCard or until
   * the external focus clears — avoids a late URL `property=` replace reopening a card.
   */
  const preferRegisterRef = useRef(false);

  const selected = useMemo(
    () => (propertyId === '' ? null : properties.find((p) => p.id === propertyId) ?? null),
    [properties, propertyId],
  );
  const payPopupProperty = useMemo(
    () => (payPopupId === '' ? null : properties.find((p) => p.id === payPopupId) ?? null),
    [payPopupId, properties],
  );
  const payTargetId = payPopupId !== '' ? payPopupId : propertyId;

  function payFormDirty() {
    return (
      payAmount.trim() !== '' ||
      payNote.trim() !== '' ||
      payReceiptFields.payerName.trim() !== '' ||
      payReceiptFields.paymentMethod.trim() !== '' ||
      payReceiptFields.externalRef.trim() !== ''
    );
  }

  function resetPayFormFields() {
    setPayAmount('');
    setPayNote('');
    setPayReceiptFields(emptyReceiptPayFields());
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    payKeyRef.current = crypto.randomUUID();
  }

  function openPayPopup(id: number, el: HTMLElement | null) {
    payReturnFocusRef.current = el;
    setPayPopupId(id);
    resetPayFormFields();
    setSuccess(null);
    setError(null);
  }

  async function closePayPopup(opts?: { force?: boolean }) {
    if (!opts?.force && payFormDirty() && !lastPayAmountLabel) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('common.discardChangesBody'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return false;
    }
    setPayPopupId('');
    resetPayFormFields();
    setError(null);
    // Keep success flash on the register briefly after a completed payment.
    return true;
  }

  const focusPayOpenedRef = useRef<number | ''>('');

  useEffect(() => {
    // Payments tab: register + pay popup only — never auto-open the embedded finance card.
    // Deep-link `property=` opens the existing pay popup once for that apartment.
    if (listPaymentAction) {
      if (view !== 'register') setView('register');
      if (focusPropertyId == null || focusPropertyId === '') {
        focusPayOpenedRef.current = '';
        return;
      }
      const id = Number(focusPropertyId);
      if (!Number.isFinite(id) || id <= 0) return;
      if (focusPayOpenedRef.current === id) return;
      // Mark opened only when the timeout fires — otherwise a view-dep re-run
      // clears the timeout and the ref guard permanently skips the popup.
      const t = window.setTimeout(() => {
        focusPayOpenedRef.current = id;
        openPayPopup(id, null);
      }, 50);
      return () => window.clearTimeout(t);
    }
    if (focusPropertyId == null || focusPropertyId === '') {
      preferRegisterRef.current = false;
      return;
    }
    if (preferRegisterRef.current) return;
    setPropertyId((current) => (current === focusPropertyId ? current : focusPropertyId));
    setView('card');
  }, [focusPropertyId, listPaymentAction, view]);

  const loadRegister = useCallback(async () => {
    if (!canOperate) return;
    setRegisterLoading(true);
    setError(null);
    const table = ledgerTableForService(service);
    const { periodYm, periodFrom, periodTo } = filtersRef.current;

    const ledgerPromise = supabase
      .from(table as 'water_ledger')
      .select('property_id, kind, amount_eur');

    const enrichPromise =
      service === 'water'
        ? supabase
            .from('water_readings')
            .select(
              'property_id, previous_value, current_value, consumption_m3, reading_date, created_at, reversed_at, status',
            )
            .order('reading_date', { ascending: false })
            .limit(5000)
        : service === 'electricity'
          ? supabase
              .from('electricity_charges')
              .select(
                'property_id, previous_day, current_day, consumption_day, previous_night, current_night, consumption_night, reading_date',
              )
              .order('reading_date', { ascending: false })
              .limit(5000)
          : Promise.all([
              supabase.from('internet_subscriptions').select('property_id, status'),
              supabase.rpc('get_applicable_internet_tariff' as never),
            ]);

    const [ledgerRes, enrichRes] = await Promise.all([ledgerPromise, enrichPromise]);
    setRegisterLoading(false);

    if (ledgerRes.error && !isMissingRelation(ledgerRes.error, table)) {
      setError(toUserFacingMessage(ledgerRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setRegisterRows(buildUtilityFinanceRegisterRows(properties, new Map()));
      setWaterRows([]);
      setElectricityRows([]);
      setInternetRows([]);
      onModuleTotals?.(null);
      return;
    }
    const balances = aggregateUtilityBalances((ledgerRes.data ?? []) as UtilityLedgerAggRow[]);
    const base = buildUtilityFinanceRegisterRows(properties, balances);
    setRegisterRows(base);
    onModuleTotals?.(sumModuleTotalsFromRegisterRows(base));

    if (service === 'water') {
      const er = enrichRes as { data: unknown; error: { message?: string } | null };
      if (er.error && !isMissingRelation(er.error, 'water_readings')) {
        setError(toUserFacingMessage(er.error, t, { context: 'load', fallback: t('common.errLoad') }));
      }
      const snaps = pickWaterSnapsForDateRange(
        (Array.isArray(er.data) ? er.data : []) as Parameters<typeof pickWaterSnapsForDateRange>[0],
        periodFrom,
        periodTo,
      );
      setWaterRows(buildWaterRegisterRows(base, properties, snaps));
      setElectricityRows([]);
      setInternetRows([]);
      return;
    }

    if (service === 'electricity') {
      const er = enrichRes as { data: unknown; error: { message?: string } | null };
      if (er.error && !isMissingRelation(er.error, 'electricity_charges')) {
        setError(toUserFacingMessage(er.error, t, { context: 'load', fallback: t('common.errLoad') }));
      }
      const snaps = pickElectricitySnapsForDateRange(
        (Array.isArray(er.data) ? er.data : []) as Parameters<typeof pickElectricitySnapsForDateRange>[0],
        periodFrom,
        periodTo,
      );
      setElectricityRows(buildElectricityRegisterRows(base, properties, snaps));
      setWaterRows([]);
      setInternetRows([]);
      return;
    }

    const [subRes, tariffRes] = enrichRes as [
      { data: unknown; error: { message?: string } | null },
      { data: unknown; error: { message?: string } | null },
    ];
    if (subRes.error && !isMissingRelation(subRes.error, 'internet_subscriptions')) {
      setError(toUserFacingMessage(subRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    }
    const subs = indexInternetSubs(
      (Array.isArray(subRes.data) ? subRes.data : []) as Array<{ property_id: number; status: string }>,
    );
    let tariffLabel: string | null = null;
    const tariffRow = Array.isArray(tariffRes.data)
      ? (tariffRes.data[0] as Record<string, unknown> | undefined)
      : (tariffRes.data as Record<string, unknown> | null);
    if (tariffRow) {
      const ratesRaw = tariffRow.rates;
      const rates =
        ratesRaw && typeof ratesRaw === 'object' && !Array.isArray(ratesRaw)
          ? (ratesRaw as Record<string, unknown>)
          : null;
      const price =
        rates?.package_30 ??
        rates?.month ??
        tariffRow.price_eur_per_month ??
        tariffRow.price_eur ??
        tariffRow.monthly_price_eur ??
        null;
      if (price != null && Number.isFinite(Number(price))) {
        tariffLabel = formatEur(Number(price), locale);
      }
    }
    setInternetTariffLabel(tariffLabel);
    setInternetRows(buildInternetRegisterRows(base, properties, subs, tariffLabel));
    setWaterRows([]);
    setElectricityRows([]);
  }, [canOperate, locale, onModuleTotals, properties, service, supabase, t]);

  const loadCard = useCallback(async () => {
    if (!canOperate || propertyId === '') return;
    setCardLoading(true);
    setError(null);
    const table = ledgerTableForService(service);
    const balRpc = balanceRpcForService(service);
    const [ledgerRes, balRes] = await Promise.all([
      supabase
        .from(table as 'water_ledger')
        .select('id, kind, amount_eur, note, created_at')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false })
        .limit(80),
      supabase.rpc(balRpc as 'get_water_balance', { p_property_id: Number(propertyId) }),
    ]);
    setCardLoading(false);
    if (ledgerRes.error && !isMissingRelation(ledgerRes.error, table)) {
      setError(toUserFacingMessage(ledgerRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setLedger([]);
    } else {
      setLedger((ledgerRes.data ?? []) as LedgerRow[]);
    }
    if (balRes.error && !isMissingRelation(balRes.error, balRpc)) {
      setError(toUserFacingMessage(balRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setBalance(emptyBalance());
    } else {
      const row = firstRow(balRes.data);
      setBalance(
        row
          ? {
              charged_eur: Number(row.charged_eur),
              paid_eur: Number(row.paid_eur),
              adjustments_debit_eur: Number(row.adjustments_debit_eur),
              adjustments_credit_eur: Number(row.adjustments_credit_eur),
              balance_eur: Number(row.balance_eur),
            }
          : emptyBalance(),
      );
    }
  }, [canOperate, propertyId, service, supabase, t]);

  useEffect(() => {
    void loadRegister();
  }, [loadRegister, filters.periodYm, filters.periodFrom, filters.periodTo]);

  useEffect(() => {
    if (view === 'card' && propertyId !== '') void loadCard();
  }, [view, propertyId, loadCard]);

  const registerAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastDebtorsSignalRef = useRef(0);

  useEffect(() => {
    if (!showDebtorsSignal || showDebtorsSignal === lastDebtorsSignalRef.current) return;
    lastDebtorsSignalRef.current = showDebtorsSignal;
    userFilterEditRef.current = true;
    preferRegisterRef.current = true;
    setView('register');
    setPropertyId('');
    onPropertyChange?.('');
    setFilters((f) => ({
      ...EMPTY_UTILITY_MODULE_FILTERS,
      periodFrom: f.periodFrom,
      periodTo: f.periodTo,
      periodYm: f.periodYm,
      status: 'debt',
      sort: 'section_apartment',
    }));
    const scroll = () => {
      registerAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    requestAnimationFrame(() => {
      scroll();
      window.setTimeout(scroll, 80);
    });
  }, [showDebtorsSignal, onPropertyChange]);

  const lastConnectionFilterNonceRef = useRef(0);
  useEffect(() => {
    if (!connectionFilterSignal) return;
    if (connectionFilterSignal.nonce === lastConnectionFilterNonceRef.current) return;
    lastConnectionFilterNonceRef.current = connectionFilterSignal.nonce;
    userFilterEditRef.current = true;
    preferRegisterRef.current = true;
    setView('register');
    setPropertyId('');
    onPropertyChange?.('');
    setFilters((f) => ({
      ...f,
      connection: connectionFilterSignal.status,
      sort: 'section_apartment',
    }));
    const scroll = () => {
      registerAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    requestAnimationFrame(() => {
      scroll();
      window.setTimeout(scroll, 80);
    });
  }, [connectionFilterSignal, onPropertyChange]);

  const sectionOptions = useMemo(() => listSectionsFromProperties(properties), [properties]);
  const blockOptions = useMemo(
    () => listBlocksFromProperties(properties, filters.section),
    [properties, filters.section],
  );

  const visibleWater = useMemo(
    () => sortUtilityModuleRows(filterUtilityModuleRows(waterRows, filters), filters.sort),
    [waterRows, filters],
  );
  const visibleElectricity = useMemo(
    () => sortUtilityModuleRows(filterUtilityModuleRows(electricityRows, filters), filters.sort),
    [electricityRows, filters],
  );
  const visibleInternet = useMemo(() => {
    const connFilter =
      listPaymentAction &&
      (filters.connection === 'pending_enable' || filters.connection === 'pending_disable')
        ? ''
        : filters.connection;
    const base = filterUtilityModuleRows(internetRows, filters).filter((row) => {
      if (!connFilter) return true;
      const s = String(row.connectionStatus).toLowerCase();
      if (listPaymentAction) {
        if (connFilter === 'active') {
          return s === 'active' || s === 'pending_disable' || s === 'pending_off';
        }
        if (connFilter === 'inactive') {
          return (
            s === 'inactive' ||
            s === 'disabled' ||
            s === 'disconnected' ||
            s === 'pending_enable' ||
            s === 'pending_on'
          );
        }
      }
      return s === connFilter.toLowerCase();
    });
    return sortUtilityModuleRows(base, filters.sort);
  }, [internetRows, filters, listPaymentAction]);
  const visibleCount =
    service === 'water'
      ? visibleWater.length
      : service === 'electricity'
        ? visibleElectricity.length
        : visibleInternet.length;
  const filtersActive = utilityModuleFiltersActive(filters);

  const tone = balanceTone(balance.balance_eur);
  const cardStatus =
    tone === 'debt' ? t('admin.balDebt') : tone === 'over' ? t('admin.balOver') : t('admin.balSettled');

  function openCard(id: number) {
    preferRegisterRef.current = false;
    setPayPopupId('');
    setPropertyId(id);
    onPropertyChange?.(id);
    setView('card');
    setSuccess(null);
    setError(null);
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    resetPayFormFields();
  }

  function backToRegister() {
    preferRegisterRef.current = true;
    setView('register');
    setPropertyId('');
    onPropertyChange?.('');
    setSuccess(null);
    setError(null);
    void loadRegister();
  }

  function goFillUk() {
    window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate || payTargetId === '' || payBusy) return;
    const amount = Number(payAmount);
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    setPayBusy(true);
    setLastPayReceipt(null);
    setError(null);
    const targetId = Number(payTargetId);
    let payAmountEur = amount;
    if (isClientDepositMethod(payReceiptFields.paymentMethod)) {
      const guard = await guardDepositPaymentAmount(supabase, targetId, amount);
      if (!guard.ok) {
        setPayBusy(false);
        if (guard.reason === 'exceeds') {
          setPayAmount(guard.balanceEur.toFixed(2));
          setError(
            t('receipt.depositExceedsBalance', {
              amount: formatEur(guard.balanceEur, locale),
            }),
          );
        } else if (guard.reason === 'empty') {
          setError(t('receipt.depositBalanceEmpty'));
        } else {
          setError(t('receipt.depositBalanceUnavailable'));
        }
        return;
      }
      payAmountEur = guard.amountEur;
    }
    const idem = payKeyRef.current;
    const intentErr = await prepareReceiptIntentFromFields(supabase, idem, payReceiptFields);
    if (intentErr) {
      setPayBusy(false);
      setError(
        toUserFacingMessage(intentErr, t, {
          context: 'finance',
          fallback: t('admin.errReceiptPrepare'),
        }),
      );
      return;
    }
    const { data: payData, error: rpcErr } = await recordPaymentMaybeFromDeposit(supabase, {
      paymentMethod: payReceiptFields.paymentMethod,
      module: service,
      propertyId: targetId,
      amountEur: payAmountEur,
      note: payNote.trim() || null,
      idempotencyKey: idem,
    });
    if (rpcErr) {
      setPayBusy(false);
      setError(toUserFacingMessage(rpcErr, t, { context: 'finance', fallback: t('common.errFinance') }));
      return;
    }
    const ledgerId = ledgerIdFromDepositOrPaymentRpc(payData);
    const amountLabel = formatEur(payAmountEur, locale);
    setLastPayAmountLabel(amountLabel);
    const finished = await finishReceiptForPayment(
      supabase,
      receiptModuleForService(service),
      ledgerId,
    );
    setLastPayReceipt(finished.receipt);
    payKeyRef.current = crypto.randomUUID();
    setPayAmount('');
    setPayNote('');
    setPayReceiptFields(emptyReceiptPayFields());
    setPayBusy(false);
    setSuccess(
      finished.pdfError && finished.receipt
        ? t('receipt.paySavedPdfFailed')
        : t('receipt.payRegistered', { amount: amountLabel }),
    );
    if (service === 'water' || service === 'electricity') {
      void import('@/lib/email/eventProducers')
        .then(({ notifyPropertyOwnersEvent }) =>
          notifyPropertyOwnersEvent(supabase, {
            eventKey: 'meters_payment_recorded',
            propertyId: targetId,
            entityId: `${service}_pay:${targetId}:${Date.now()}`,
            payload: { utility: service, amount_eur: payAmountEur },
          }),
        )
        .catch(() => undefined);
    }
    // Refresh register (and complex debt totals) without remounting filters/sort.
    await loadRegister();
    if (view === 'card' && propertyId !== '') await loadCard();
  }

  if (!canOperate) {
    return <AdminInlineAlert tone="warning">{t('admin.waterNoAccess')}</AdminInlineAlert>;
  }

  if (view === 'register' || listPaymentAction) {
    const rowClickProps = (propertyId: number) =>
      listPaymentAction || !registerRowOpensCard
        ? {
            className: adminTableRowClass,
          }
        : {
            tabIndex: 0 as const,
            role: 'button' as const,
            'aria-label': t('admin.utilFinOpenCard'),
            className: `${adminTableRowClass} cursor-pointer hover:bg-hover/70 focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`,
            onClick: () => openCard(propertyId),
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              openCard(propertyId);
            },
          };

    const balanceClass = (status: UtilityFinanceRegisterRow['status']) =>
      `${adminTableCellClass} tabular-nums ${
        status === 'debt' ? 'text-danger' : status === 'credit' ? 'text-success' : ''
      }`;

    const aptCell = (
      propertyId: number,
      apartmentNumber: string | number,
      opts?: { numberOnly?: boolean },
    ) => {
      const prop = properties.find((p) => p.id === propertyId);
      return prop ? (
        <PropertyIdentityLink
          property={prop}
          numberOnly={opts?.numberOnly}
          module={service === 'water' ? 'water' : service === 'electricity' ? 'electricity' : 'internet'}
        />
      ) : (
        `№ ${apartmentNumber}`
      );
    };

    const elHdrClass =
      'px-1 py-1.5 text-center align-middle text-[10px] font-medium uppercase leading-tight tracking-wide text-muted';
    const elCellLeft = 'px-1.5 py-1.5 align-middle text-left text-[13px]';
    const elCellCenter = 'px-1 py-1.5 align-middle text-center text-[13px] tabular-nums whitespace-nowrap';
    const elTwoLineHdr = (top: string, bottom: string) => (
      <th className={elHdrClass} title={`${top} · ${bottom}`}>
        <span className="block whitespace-normal">{top}</span>
        <span className="mt-0.5 block whitespace-normal font-normal normal-case tracking-normal">{bottom}</span>
      </th>
    );

    const filterExtras = (
      <>
        {service === 'internet' ? (
          <label className={utilityRegisterFilterLabelClass}>
            {t('admin.utilRegFilterConnection')}
            <select
              value={
                listPaymentAction &&
                (filters.connection === 'pending_enable' ||
                  filters.connection === 'pending_disable')
                  ? ''
                  : filters.connection
              }
              onChange={(e) => {
                userFilterEditRef.current = true;
                setFilters((f) => ({ ...f, connection: e.target.value }));
              }}
              className={utilityRegisterFilterSelectWideClass}
            >
              <option value="">{t('admin.sfFilterAll')}</option>
              <option value="active">{t('admin.internetStatusActive')}</option>
              <option value="inactive">{t('admin.internetStatusInactive')}</option>
              {!listPaymentAction ? (
                <>
                  <option value="pending_enable">{t('admin.internetPendingEnable')}</option>
                  <option value="pending_disable">{t('admin.internetPendingDisable')}</option>
                </>
              ) : null}
              <option value="none">{t('admin.internetStatusNone')}</option>
            </select>
          </label>
        ) : null}
        <label className={utilityRegisterFilterLabelClass}>
          {t('admin.utilRegFilterBalance')}
          <select
            value={filters.status}
            onChange={(e) => {
              userFilterEditRef.current = true;
              setFilters((f) => ({
                ...f,
                status: e.target.value as UtilityModuleRegisterFilters['status'],
              }));
            }}
            className={utilityRegisterFilterDateClass}
          >
            <option value="all">{t('admin.sfFilterAll')}</option>
            <option value="debt">{t('admin.balDebt')}</option>
            <option value="credit">{t('admin.balOver')}</option>
            <option value="settled">{t('admin.balSettled')}</option>
          </select>
        </label>
        <label className={utilityRegisterFilterLabelClass}>
          {t('admin.utilRegFilterSort')}
          <select
            value={filters.sort}
            onChange={(e) => {
              userFilterEditRef.current = true;
              setFilters((f) => ({
                ...f,
                sort: e.target.value as UtilityModuleRegisterFilters['sort'],
              }));
            }}
            className={utilityRegisterFilterSelectWideClass}
          >
            <option value="section_apartment">{t('admin.utilRegSortSectionApt')}</option>
            <option value="apartment">{t('admin.utilRegSortApt')}</option>
            <option value="section">{t('admin.utilRegSortSection')}</option>
            <option value="balance_desc">{t('admin.utilRegSortBalanceDesc')}</option>
            <option value="balance_asc">{t('admin.utilRegSortBalanceAsc')}</option>
          </select>
        </label>
      </>
    );

    const filterBar = (
      <AdminUtilityRegisterFiltersBar
        countLabel={t('admin.utilFinRegisterCount', { n: String(visibleCount) })}
        search={{
          value: filters.query,
          onChange: (query) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({ ...f, query }));
          },
          placeholder: t('admin.utilRegSearchAptPh'),
        }}
        section={{
          value: filters.section,
          onChange: (section) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({
              ...f,
              section,
              // Drop block when it is no longer valid for the chosen section.
              block: section && f.block && !listBlocksFromProperties(properties, section).includes(f.block)
                ? ''
                : f.block,
            }));
          },
          options: sectionOptions.map((s) => ({ value: s, label: s })),
        }}
        block={{
          value: filters.block,
          onChange: (block) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({ ...f, block }));
          },
          options: blockOptions.map((b) => ({ value: b, label: b })),
        }}
        periodFrom={
          service === 'water' || service === 'electricity'
            ? {
                value: filters.periodFrom,
                onChange: (nextFrom) => {
                  userFilterEditRef.current = true;
                  setFilters((f) => {
                    const clamped = clampWaterPeriodRange(nextFrom, f.periodTo);
                    return { ...f, periodFrom: clamped.periodFrom, periodTo: clamped.periodTo };
                  });
                },
              }
            : undefined
        }
        periodTo={
          service === 'water' || service === 'electricity'
            ? {
                value: filters.periodTo,
                min: filters.periodFrom || undefined,
                onChange: (nextTo) => {
                  userFilterEditRef.current = true;
                  setFilters((f) => {
                    const clamped = clampWaterPeriodRange(f.periodFrom, nextTo);
                    return { ...f, periodFrom: clamped.periodFrom, periodTo: clamped.periodTo };
                  });
                },
              }
            : undefined
        }
        extras={filterExtras}
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            userFilterEditRef.current = true;
            setFilters(EMPTY_UTILITY_MODULE_FILTERS);
          },
        }}
        hint={
          service === 'water'
            ? {
                summary: t('admin.utilRegWaterDateRangeHintShort'),
                detail: t('admin.utilRegWaterDateRangeHint'),
              }
            : service === 'electricity'
              ? {
                  summary: t('admin.utilRegElDateRangeHintShort'),
                  detail: t('admin.utilRegElDateRangeHint'),
                }
              : null
        }
      />
    );

    return (
      <div
        ref={registerAnchorRef}
        id={service === 'water' ? 'utility-water-register' : undefined}
        className="space-y-4"
      >
        {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
        {filterBar}
        {registerLoading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : properties.length === 0 ? (
          <AdminEmptyState title={t('admin.utilFinEmpty')} />
        ) : visibleCount === 0 ? (
          <AdminEmptyState title={t('admin.utilFinEmptyFilter')} />
        ) : service === 'water' ? (
          <AdminTableShell>
            <table className="w-full min-w-[64rem] text-sm">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColPrevM3')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColCurrM3')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColConsM3')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColCharged')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColPaid')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColBalanceEur')}</th>
                  {listPaymentAction ? (
                    <RegisterPaymentColumnHeader className={adminTableCellClass} />
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {visibleWater.map((row) => (
                  <tr key={row.propertyId} {...rowClickProps(row.propertyId)}>
                    <td className={adminTableCellClass}>{aptCell(row.propertyId, row.apartmentNumber)}</td>
                    <td className={adminTableCellClass}>
                      {formatSectionBlock(row.sectionCode, row.blockCode)}
                    </td>
                    <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                    <td className={`${adminTableCellClass} tabular-nums`}>
                      {row.previousM3 == null ? '—' : formatM3(row.previousM3, locale)}
                    </td>
                    <td className={`${adminTableCellClass} tabular-nums`}>
                      {row.currentM3 == null ? '—' : formatM3(row.currentM3, locale)}
                    </td>
                    <td className={`${adminTableCellClass} tabular-nums`}>
                      {row.consumptionM3 == null ? '—' : formatM3(row.consumptionM3, locale)}
                    </td>
                    <td className={`${adminTableCellClass} tabular-nums`}>
                      {formatEur(row.chargedEur, locale)}
                    </td>
                    <td className={`${adminTableCellClass} tabular-nums`}>
                      {formatEur(row.paidEur, locale)}
                    </td>
                    <td className={balanceClass(row.status)}>
                      {formatEur(Math.abs(row.balanceEur), locale)}
                    </td>
                    {listPaymentAction ? (
                      <td className={`${adminTableCellClass} text-center`}>
                        <div className="flex justify-center">
                          <RegisterPaymentIconButton
                            onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                          />
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableShell>
        ) : service === 'electricity' ? (
          <>
            {/* Desktop / wide tablet: all 12 columns in the work area, no horizontal scroll */}
            <div className="hidden min-w-0 overflow-x-visible rounded-[14px] border border-border bg-surface shadow-card xl:block">
              <table className="w-full table-fixed text-[13px]">
                <colgroup>
                  {listPaymentAction ? (
                    <>
                      <col className="w-[5%]" />
                      <col className="w-[7%]" />
                      <col className="w-[12%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[6.5%]" />
                      <col className="w-[8%]" />
                      <col className="w-[8%]" />
                      <col className="w-[7.5%]" />
                      <col className="w-[4.5rem]" />
                    </>
                  ) : (
                    <>
                      <col className="w-[6%]" />
                      <col className="w-[7%]" />
                      <col className="w-[14%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[8%]" />
                      <col className="w-[8%]" />
                      <col className="w-[8%]" />
                    </>
                  )}
                </colgroup>
                <thead>
                  <tr className={`${adminTableHeadRowClass} text-center`}>
                    <th className={`${elHdrClass} text-left`}>{t('admin.utilRegColApt')}</th>
                    <th className={elHdrClass}>{t('admin.utilRegColSection')}</th>
                    <th className={`${elHdrClass} text-left`}>{t('form.colOwner')}</th>
                    {elTwoLineHdr(t('admin.utilRegHdrPrevious'), t('admin.utilRegHdrDayKwh'))}
                    {elTwoLineHdr(t('admin.utilRegHdrPrevious'), t('admin.utilRegHdrNightKwh'))}
                    {elTwoLineHdr(t('admin.utilRegHdrCurrent'), t('admin.utilRegHdrDayKwh'))}
                    {elTwoLineHdr(t('admin.utilRegHdrCurrent'), t('admin.utilRegHdrNightKwh'))}
                    {elTwoLineHdr(t('admin.utilRegHdrConsumption'), t('admin.utilRegHdrDayKwh'))}
                    {elTwoLineHdr(t('admin.utilRegHdrConsumption'), t('admin.utilRegHdrNightKwh'))}
                    <th className={elHdrClass}>
                      <span className="block whitespace-normal">{t('admin.utilRegColCharged')}</span>
                    </th>
                    <th className={elHdrClass}>
                      <span className="block whitespace-normal">{t('admin.utilRegColPaid')}</span>
                    </th>
                    <th className={elHdrClass}>
                      <span className="block whitespace-normal">{t('admin.utilRegColBalanceEur')}</span>
                    </th>
                    {listPaymentAction ? <RegisterPaymentColumnHeader className={elHdrClass} /> : null}
                  </tr>
                </thead>
                <tbody>
                  {visibleElectricity.map((row) => (
                    <tr key={row.propertyId} {...rowClickProps(row.propertyId)}>
                      <td className={elCellLeft}>
                        {aptCell(row.propertyId, row.apartmentNumber, { numberOnly: true })}
                      </td>
                      <td className={elCellCenter}>
                        {formatSectionBlock(row.sectionCode, row.blockCode)}
                      </td>
                      <td className={`${elCellLeft} break-words whitespace-normal`}>
                        <span className="whitespace-pre-line break-words">{row.ownerName ?? '—'}</span>
                      </td>
                      <td className={elCellCenter}>
                        {row.previousDay == null ? '—' : formatKwh(row.previousDay, locale)}
                      </td>
                      <td className={elCellCenter}>
                        {row.previousNight == null ? '—' : formatKwh(row.previousNight, locale)}
                      </td>
                      <td className={elCellCenter}>
                        {row.currentDay == null ? '—' : formatKwh(row.currentDay, locale)}
                      </td>
                      <td className={elCellCenter}>
                        {row.currentNight == null ? '—' : formatKwh(row.currentNight, locale)}
                      </td>
                      <td className={elCellCenter}>
                        {row.consumptionDay == null ? '—' : formatKwh(row.consumptionDay, locale)}
                      </td>
                      <td className={elCellCenter}>
                        {row.consumptionNight == null ? '—' : formatKwh(row.consumptionNight, locale)}
                      </td>
                      <td className={elCellCenter}>{formatEur(row.chargedEur, locale)}</td>
                      <td className={elCellCenter}>{formatEur(row.paidEur, locale)}</td>
                      <td
                        className={`${elCellCenter} ${
                          row.status === 'debt'
                            ? 'text-danger'
                            : row.status === 'credit'
                              ? 'text-success'
                              : ''
                        }`}
                      >
                        {formatEur(Math.abs(row.balanceEur), locale)}
                      </td>
                      {listPaymentAction ? (
                        <td className="overflow-visible px-0.5 py-1 align-middle text-center">
                          <div className="flex justify-center">
                            <RegisterPaymentIconButton
                              onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                            />
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone / tablet: labeled stacked rows, no horizontal scroll */}
            <ul className="w-full min-w-0 space-y-2 xl:hidden">
              {visibleElectricity.map((row) => {
                const moneyTone =
                  row.status === 'debt'
                    ? 'text-danger'
                    : row.status === 'credit'
                      ? 'text-success'
                      : '';
                const fields: {
                  label: string;
                  value: string;
                  tone?: string;
                  nowrap?: boolean;
                }[] = [
                  {
                    label: t('admin.utilRegColSection'),
                    value: formatSectionBlock(row.sectionCode, row.blockCode) || '—',
                    nowrap: true,
                  },
                  { label: t('form.colOwner'), value: row.ownerName ?? '—', nowrap: false },
                  {
                    label: `${t('admin.utilRegHdrPrevious')} · ${t('admin.utilRegHdrDayKwh')}`,
                    value: row.previousDay == null ? '—' : formatKwh(row.previousDay, locale),
                    nowrap: true,
                  },
                  {
                    label: `${t('admin.utilRegHdrPrevious')} · ${t('admin.utilRegHdrNightKwh')}`,
                    value: row.previousNight == null ? '—' : formatKwh(row.previousNight, locale),
                    nowrap: true,
                  },
                  {
                    label: `${t('admin.utilRegHdrCurrent')} · ${t('admin.utilRegHdrDayKwh')}`,
                    value: row.currentDay == null ? '—' : formatKwh(row.currentDay, locale),
                    nowrap: true,
                  },
                  {
                    label: `${t('admin.utilRegHdrCurrent')} · ${t('admin.utilRegHdrNightKwh')}`,
                    value: row.currentNight == null ? '—' : formatKwh(row.currentNight, locale),
                    nowrap: true,
                  },
                  {
                    label: `${t('admin.utilRegHdrConsumption')} · ${t('admin.utilRegHdrDayKwh')}`,
                    value: row.consumptionDay == null ? '—' : formatKwh(row.consumptionDay, locale),
                    nowrap: true,
                  },
                  {
                    label: `${t('admin.utilRegHdrConsumption')} · ${t('admin.utilRegHdrNightKwh')}`,
                    value:
                      row.consumptionNight == null ? '—' : formatKwh(row.consumptionNight, locale),
                    nowrap: true,
                  },
                  {
                    label: t('admin.utilRegColCharged'),
                    value: formatEur(row.chargedEur, locale),
                    nowrap: true,
                  },
                  {
                    label: t('admin.utilRegColPaid'),
                    value: formatEur(row.paidEur, locale),
                    nowrap: true,
                  },
                  {
                    label: t('admin.utilRegColBalanceEur'),
                    value: formatEur(Math.abs(row.balanceEur), locale),
                    tone: moneyTone,
                    nowrap: true,
                  },
                ];
                const rowProps = rowClickProps(row.propertyId);
                return (
                  <li
                    key={row.propertyId}
                    {...rowProps}
                    className={`min-w-0 max-w-full rounded-[14px] border border-border bg-surface p-3 shadow-card ${rowProps.className ?? ''}`}
                  >
                    <div className="min-w-0 text-sm font-medium">
                      {aptCell(row.propertyId, row.apartmentNumber, { numberOnly: true })}
                    </div>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {fields.map((f) => (
                        <div
                          key={f.label}
                          className="flex min-w-0 items-baseline justify-between gap-3"
                        >
                          <dt className="min-w-0 flex-1 text-muted break-words">{f.label}</dt>
                          <dd
                            className={`min-w-0 text-right tabular-nums ${
                              f.nowrap === false ? 'break-words' : 'shrink-0 whitespace-nowrap'
                            } ${f.tone ?? ''}`.trim()}
                          >
                            {f.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {listPaymentAction ? (
                      <div className="mt-3 flex justify-center">
                        <RegisterPaymentIconButton
                          onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            {/* Desktop: fixed columns, no horizontal scroll; numbers + headers centered */}
            <div className="hidden min-w-0 overflow-x-visible rounded-[14px] border border-border bg-surface shadow-card md:block">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  {listPaymentAction ? (
                    <>
                      <col className="w-[8%]" />
                      <col className="w-[9%]" />
                      <col className="w-[15%]" />
                      <col className="w-[13%]" />
                      <col className="w-[11%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[4.5rem]" />
                    </>
                  ) : (
                    <>
                      <col className="w-[9%]" />
                      <col className="w-[10%]" />
                      <col className="w-[18%]" />
                      <col className="w-[15%]" />
                      <col className="w-[14%]" />
                      <col className="w-[11%]" />
                      <col className="w-[11%]" />
                      <col className="w-[12%]" />
                    </>
                  )}
                </colgroup>
                <thead>
                  <tr className={`${adminTableHeadRowClass} text-center`}>
                    <th className={`${adminTableCellClass} text-left`}>{t('admin.utilRegColApt')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColSection')}</th>
                    <th className={`${adminTableCellClass} text-left`}>{t('form.colOwner')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColConnection')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColTariff')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColCharged')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColPaid')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColBalanceEur')}</th>
                    {listPaymentAction ? (
                      <RegisterPaymentColumnHeader className={adminTableCellClass} />
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {visibleInternet.map((row) => (
                    <tr key={row.propertyId} {...rowClickProps(row.propertyId)}>
                      <td className={`${adminTableCellClass} text-left`}>
                        {aptCell(row.propertyId, row.apartmentNumber, { numberOnly: true })}
                      </td>
                      <td className={`${adminTableCellClass} text-center whitespace-nowrap`}>
                        {formatSectionBlock(row.sectionCode, row.blockCode) || '—'}
                      </td>
                      <td className={`${adminTableCellClass} break-words text-left whitespace-normal`}>
                        <span className="whitespace-pre-line break-words">{row.ownerName ?? '—'}</span>
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        <StatusBadge
                          label={connectionStatusLabel(
                            row.connectionStatus,
                            t,
                            listPaymentAction,
                          )}
                          tone={connectionStatusTone(
                            row.connectionStatus,
                            listPaymentAction,
                          )}
                        />
                      </td>
                      <td className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap`}>
                        {row.tariffLabel ?? '—'}
                      </td>
                      <td className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap`}>
                        {formatEur(row.chargedEur, locale)}
                      </td>
                      <td className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap`}>
                        {formatEur(row.paidEur, locale)}
                      </td>
                      <td
                        className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap ${
                          row.status === 'debt'
                            ? 'text-danger'
                            : row.status === 'credit'
                              ? 'text-success'
                              : ''
                        }`}
                      >
                        {formatEur(Math.abs(row.balanceEur), locale)}
                      </td>
                      {listPaymentAction ? (
                        <td className="overflow-visible px-0.5 py-1 text-center align-middle">
                          <div className="flex justify-center">
                            <RegisterPaymentIconButton
                              onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                            />
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 md:hidden">
              {visibleInternet.map((row) => {
                const rowProps = rowClickProps(row.propertyId);
                return (
                <li
                  key={row.propertyId}
                  {...rowProps}
                  className={`rounded-[14px] border border-border bg-surface p-3 shadow-card ${rowProps.className ?? ''}`}
                >
                  <div className="text-sm font-medium">
                    {aptCell(row.propertyId, row.apartmentNumber, { numberOnly: true })}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatSectionBlock(row.sectionCode, row.blockCode) || '—'}
                    {row.ownerName ? ` · ${row.ownerName}` : ''}
                  </p>
                  <p className="mt-1 text-sm">
                    {connectionStatusLabel(row.connectionStatus, t, listPaymentAction)}
                    {' · '}
                    <span className="tabular-nums whitespace-nowrap">{row.tariffLabel ?? '—'}</span>
                  </p>
                  <p className="mt-1 text-sm tabular-nums whitespace-nowrap">
                    {formatEur(row.chargedEur, locale)} / {formatEur(row.paidEur, locale)} /{' '}
                    <span
                      className={
                        row.status === 'debt'
                          ? 'text-danger'
                          : row.status === 'credit'
                            ? 'text-success'
                            : ''
                      }
                    >
                      {formatEur(Math.abs(row.balanceEur), locale)}
                    </span>
                  </p>
                  {listPaymentAction ? (
                    <div className="mt-3 flex justify-center">
                      <RegisterPaymentIconButton
                        onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                      />
                    </div>
                  ) : null}
                </li>
                );
              })}
            </ul>
          </>
        )}

        {listPaymentAction ? (
          <AdminModal
            open={payPopupId !== ''}
            size="lg"
            title={t('admin.recordPayment')}
            titleMeta={
              payPopupProperty ? (
                <span>
                  {formatPropertyIdentity(payPopupProperty, t)}
                  {' · '}
                  {t(serviceTitleKey(service))}
                </span>
              ) : null
            }
            closeLabel={t('common.close')}
            onClose={() => void closePayPopup()}
            onRequestClose={() => void closePayPopup()}
            returnFocusRef={payReturnFocusRef}
            entityKey={payPopupId === '' ? 'pay' : payPopupId}
          >
            <div className="space-y-4">
              {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
              {success && lastPayAmountLabel ? (
                <AdminInlineAlert tone="success">{success}</AdminInlineAlert>
              ) : null}
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted">{t('admin.utilFinApartment')}</dt>
                <dd>
                  {payPopupProperty ? formatPropertyIdentity(payPopupProperty, t) : '—'}
                  {payPopupProperty?.owner_name ? ` — ${payPopupProperty.owner_name}` : ''}
                </dd>
                <dt className="text-muted">{t('admin.utilFinService')}</dt>
                <dd>{t(serviceTitleKey(service))}</dd>
              </dl>
              {lastPayAmountLabel ? (
                <PaymentSuccessBanner
                  amountLabel={lastPayAmountLabel}
                  receipt={lastPayReceipt}
                  supabase={supabase}
                  onFillUk={goFillUk}
                  onReceiptChange={setLastPayReceipt}
                />
              ) : null}
              <form onSubmit={handlePay} className="space-y-3">
                <label className="block text-xs text-secondary">
                  {t('admin.amountEur')}
                  <input
                    className={`mt-1 ${fieldClass}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                    disabled={payBusy}
                  />
                  <span className="mt-1 block text-[11px] text-muted">{t('admin.utilFinAmountHint')}</span>
                </label>
                <label className="block text-xs text-secondary">
                  {t('admin.noteOptional')}
                  <input
                    className={`mt-1 ${fieldClass}`}
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    disabled={payBusy}
                  />
                </label>
                <PaymentReceiptPayFields
                  values={payReceiptFields}
                  onChange={setPayReceiptFields}
                  fieldClass={fieldClass}
                  defaultPayerHint={payPopupProperty?.owner_name ?? undefined}
                  depositPay={{
                    supabase,
                    propertyId: payTargetId === '' ? '' : Number(payTargetId),
                    amount: payAmount,
                    onAmountChange: setPayAmount,
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <AdminPrimaryButton type="submit" disabled={payBusy || payPopupId === ''}>
                    {payBusy ? t('receipt.forming') : t('admin.recordPayment')}
                  </AdminPrimaryButton>
                  <AdminSecondaryButton
                    type="button"
                    disabled={payBusy}
                    onClick={() => void closePayPopup({ force: Boolean(lastPayAmountLabel) })}
                  >
                    {t('common.close')}
                  </AdminSecondaryButton>
                </div>
              </form>
            </div>
          </AdminModal>
        ) : null}
        {confirmDialog}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <AdminSecondaryButton type="button" onClick={backToRegister}>
          {t('admin.utilFinBackToRegister')}
        </AdminSecondaryButton>
        <p className="text-sm text-secondary">
          {t('admin.utilFinCardHeading', {
            apt: selected ? formatPropertyIdentity(selected, t) : '—',
            service: t(serviceTitleKey(service)),
          })}
        </p>
        {selected ? (
          <PropertyIdentityLink
            property={selected}
            module={service === 'water' ? 'water' : service === 'electricity' ? 'electricity' : 'internet'}
            showOpenAction
          />
        ) : null}
      </div>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AdminMetricCard
          label={t('admin.charged')}
          value={cardLoading ? t('common.loading') : formatEur(balance.charged_eur, locale)}
        />
        <AdminMetricCard
          label={t('admin.paid')}
          value={cardLoading ? t('common.loading') : formatEur(balance.paid_eur, locale)}
        />
        <AdminMetricCard
          label={t('admin.utilFinColBalance')}
          value={cardLoading ? t('common.loading') : formatEur(Math.abs(balance.balance_eur), locale)}
          secondary={cardStatus}
          alert={tone === 'debt'}
        />
        <AdminMetricCard
          label={t('admin.adjDebit')}
          value={
            cardLoading
              ? t('common.loading')
              : formatEur(balance.adjustments_debit_eur - balance.adjustments_credit_eur, locale)
          }
          secondary={t('admin.adjCredit')}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={cardClass}>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.recordPayment')}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">{t('admin.utilFinApartment')}</dt>
            <dd>
              {selected ? formatPropertyIdentity(selected, t) : '—'}
              {selected?.owner_name ? ` — ${selected.owner_name}` : ''}
            </dd>
            <dt className="text-muted">{t('admin.utilFinService')}</dt>
            <dd>{t(serviceTitleKey(service))}</dd>
          </dl>
          {lastPayAmountLabel ? (
            <div className="mt-3">
              <PaymentSuccessBanner
                amountLabel={lastPayAmountLabel}
                receipt={lastPayReceipt}
                supabase={supabase}
                onFillUk={goFillUk}
                onReceiptChange={setLastPayReceipt}
              />
            </div>
          ) : null}
          <form onSubmit={handlePay} className="mt-4 space-y-3">
            <label className="block text-xs text-secondary">
              {t('admin.amountEur')}
              <input
                className={`mt-1 ${fieldClass}`}
                type="number"
                min="0.01"
                step="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                required
                disabled={payBusy}
              />
              <span className="mt-1 block text-[11px] text-muted">{t('admin.utilFinAmountHint')}</span>
            </label>
            <label className="block text-xs text-secondary">
              {t('admin.noteOptional')}
              <input
                className={`mt-1 ${fieldClass}`}
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                disabled={payBusy}
              />
            </label>
            <PaymentReceiptPayFields
              values={payReceiptFields}
              onChange={setPayReceiptFields}
              fieldClass={fieldClass}
              defaultPayerHint={selected?.owner_name ?? undefined}
              depositPay={{
                supabase,
                propertyId: propertyId === '' ? '' : Number(propertyId),
                amount: payAmount,
                onAmountChange: setPayAmount,
              }}
            />
            <AdminPrimaryButton type="submit" disabled={payBusy}>
              {payBusy ? t('receipt.forming') : t('admin.recordPayment')}
            </AdminPrimaryButton>
          </form>
        </div>
        <div className={cardClass}>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.utilFinCardOps')}
          </p>
          <p className="mt-2 text-sm text-secondary">{t('admin.utilFinCardOpsLead')}</p>
          {extraCardActions}
        </div>
      </div>

      <div className={cardClass}>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          {t('admin.utilFinOpsHistory')}
        </p>
        {cardLoading ? (
          <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
        ) : (() => {
          const visibleLedger =
            ledgerKinds && ledgerKinds.length > 0
              ? ledger.filter((row) => ledgerKinds.includes(String(row.kind)))
              : ledger;
          if (visibleLedger.length === 0) {
            return (
              <div className="mt-3">
                <AdminEmptyState title={t('admin.utilFinNoLedger')} />
              </div>
            );
          }
          return (
          <div className="mt-3">
            <AdminTableShell>
              <table className="w-full min-w-[28rem] text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('admin.date')}</th>
                    <th className={adminTableCellClass}>{t('admin.kind')}</th>
                    <th className={adminTableCellClass}>{t('admin.amount')}</th>
                    <th className={adminTableCellClass}>{t('admin.note')}</th>
                    <th className={`${adminTableCellClass} w-[9.5rem] text-center`}>{t('receipt.document')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLedger.map((row) => (
                    <tr key={String(row.id)} className={adminTableRowClass}>
                      <td className={`${adminTableCellClass} tabular-nums`}>
                        {formatOwnerDate(row.created_at)}
                      </td>
                      <td className={adminTableCellClass}>
                        {presentLedgerOperationKind({ kind: row.kind, note: row.note }, t)}
                      </td>
                      <td className={`${adminTableCellClass} tabular-nums whitespace-nowrap text-right`}>
                        {formatEur(Number(row.amount_eur), locale)}
                      </td>
                      <td className={`${adminTableCellClass} text-secondary`}>
                        {presentLedgerOperationNote({ kind: row.kind, note: row.note }, t)}
                      </td>
                      <td className={`${adminTableCellClass} align-top`}>
                        <LedgerPaymentReceiptCell
                          supabase={supabase}
                          module={receiptModuleForService(service)}
                          ledgerId={String(row.id)}
                          kind={row.kind}
                          onFillUk={goFillUk}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableShell>
          </div>
          );
        })()}
      </div>
    </div>
  );
}
