'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { presentLedgerOperationNote } from '@/lib/financeLedgerPresent';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { sofiaCurrentYear } from '@/lib/tariffs';
import {
  aggregateCapitalRepairBalances,
  buildCapitalChargeRegisterRows,
  buildCapitalOverviewRegisterRows,
  buildCapitalYearBreakdown,
  capitalChargeStateNoticeKey,
  capitalChargeYearChoices,
  capitalFundCashBalance,
  capitalHistoryFiltersActive,
  capitalJournalFiltersActive,
  capitalLedgerKindFilterActive,
  capitalOpsHistoryTitleKey,
  capitalStandingDebt,
  capitalStandingOverpay,
  defaultCapitalChargeYear,
  EMPTY_CAPITAL_HISTORY_FILTERS,
  EMPTY_CAPITAL_JOURNAL_FILTERS,
  filterCapitalHistoryRows,
  filterCapitalJournalRows,
  filterCapitalLedgerRows,
  isCapitalBulkChargeEnabled,
  CAPITAL_PANEL_TABS,
  parseCapitalAdminTab,
  resolveCapitalChargeState,
  resolveCapitalPanelTab,
  sumCapitalCashReceipts,
  sumCapitalChargePreview,
  sumCapitalJournalRows,
  sumCapitalOpeningCredit,
  sumCapitalOperationalCharges,
  sumCapitalYearCharge,
  sumCapitalYearChargedFromLedger,
  type CapitalAdminTab,
  type CapitalAssessmentYearRow,
  type CapitalHistoryFilters,
  type CapitalJournalFilters,
  type CapitalLedgerKindFilter,
} from '@/lib/capitalRepairUi';
import {
  parseCapitalRepairLaunchContext,
  parseCapitalRepairYearChargeContext,
  type CapitalRepairLaunchContext,
  type CapitalRepairYearChargeContext,
} from '@/lib/capitalRepairLaunch';
import {
  EMPTY_UTILITY_FINANCE_FILTERS,
  buildUtilityFinanceRegisterRows,
  filterUtilityFinanceRegisterRows,
  sortUtilityFinanceRegisterRows,
  utilityFinanceFiltersActive,
  type UtilityFinanceRegisterFilters,
  type UtilityFinanceStatusFilter,
} from '@/lib/utilityFinanceRegister';
import {
  compareApartmentNumbers,
  EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  formatSupportFeeSectionBlock,
  listSupportFeeSectionsFromProperties,
  sortSupportFeeModuleRows,
  supportFeeRegisterFiltersActive,
  type SupportFeeRegisterFilters,
} from '@/lib/supportFeeRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import { sumModuleTotalsFromRegisterRows } from '@/lib/utilityFinanceRegister';
import {
  balanceTone,
  canSeeCapitalAdmin,
  emptyBalance,
  formatEur,
  mapAdminRpcError,
  type CapitalLedger,
  type UtilityBalance,
} from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import {
  AdminMetricCard,
  AdminTableShell,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  StatusBadge,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import {
  RegisterPaymentColumnHeader,
  RegisterPaymentIconButton,
} from '@/components/admin/RegisterPaymentIconButton';
import {
  AdminUtilityRegisterFiltersBar,
  utilityRegisterFilterDateClass,
  utilityRegisterFilterLabelClass,
  utilityRegisterFilterSelectWideClass,
} from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { AdminModal } from '@/components/admin/AdminModal';
import { AdminCapitalHistoryWorkplace } from '@/components/admin/AdminCapitalHistoryWorkplace';
import { readBulkAccrualSummary } from '@/lib/bulkAccrual';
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
import { pushApartmentCardOverlay } from '@/lib/apartmentCardNav';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name: string | null;
  area_sqm?: number | null;
};

type ChargePreview = {
  area_sqm: number;
  rate_eur_per_sqm_year: number;
  amount_eur: number;
  subject_kind: string;
  apartment_number: string | null;
};

type LedgerAggRow = {
  property_id: number;
  kind: string;
  amount_eur: number;
  assessment_title?: string | null;
  area_sqm_snapshot?: number | null;
  rate_eur_per_sqm_year_snapshot?: number | null;
};

const fieldClass = adminFieldClass;
const cardClass = `${adminCardClass} p-4 md:p-5`;
const labelClass = 'text-[11px] font-medium uppercase tracking-[0.18em] text-muted';
const JOURNAL_LIMIT = 1000;
const AGG_PAGE = 1000;

function firstRow<T>(data: T[] | T | null | undefined): T | null {
  if (!data) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

function goFillUk() {
  window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
}

type LedgerAggRaw = {
  property_id: number;
  kind: string;
  amount_eur: number;
  area_sqm_snapshot?: number | null;
  rate_eur_per_sqm_year_snapshot?: number | null;
  assessment?: { title?: string | null } | null;
};

/** PostgREST caps responses at max_rows (1000): page through the whole ledger. */
async function fetchLedgerAggregates(
  supabase: SupabaseClient<Database>,
): Promise<{ rows: LedgerAggRow[]; error: { message?: string } | null }> {
  const rows: LedgerAggRow[] = [];
  for (let from = 0; ; from += AGG_PAGE) {
    const { data, error } = await supabase
      .from('capital_repair_ledger')
      .select(
        'property_id, kind, amount_eur, area_sqm_snapshot, rate_eur_per_sqm_year_snapshot, assessment:capital_repair_assessments(title)',
      )
      .order('id', { ascending: true })
      .range(from, from + AGG_PAGE - 1);
    if (error) return { rows, error };
    const page = ((data ?? []) as LedgerAggRaw[]).map((row) => ({
      property_id: Number(row.property_id),
      kind: String(row.kind),
      amount_eur: Number(row.amount_eur),
      assessment_title: row.assessment?.title ?? null,
      area_sqm_snapshot:
        row.area_sqm_snapshot != null ? Number(row.area_sqm_snapshot) : null,
      rate_eur_per_sqm_year_snapshot:
        row.rate_eur_per_sqm_year_snapshot != null
          ? Number(row.rate_eur_per_sqm_year_snapshot)
          : null,
    }));
    rows.push(...page);
    if (page.length < AGG_PAGE) break;
  }
  return { rows, error: null };
}

export function AdminCapital({
  supabase,
  properties,
  staffRole,
  panel = 'all',
  tab: tabRaw,
  onTabChange,
  focusPropertyId,
  onPropertyChange,
  onOpenTariffs,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
  /** finance = Финансы → Капремонт (payments register only); all = economy chrome with tabs */
  panel?: 'finance' | 'all';
  /** `tab` query value; unknown/missing → overview. */
  tab?: string | null;
  onTabChange?: (tab: CapitalAdminTab) => void;
  /** `property` query value — deep-link apartment card (overview only). */
  focusPropertyId?: number | '';
  onPropertyChange?: (id: number | '') => void;
  /** Opens «Тарифы» for capital rate (edited there only). */
  onOpenTariffs?: (opts?: { year?: number; focus?: 'rate' }) => void;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const canSee = canSeeCapitalAdmin(staffRole);
  const urlTab = parseCapitalAdminTab(tabRaw);
  const panelTab = resolveCapitalPanelTab(urlTab);
  const financeOnly = panel === 'finance' || urlTab === 'finance';

  const sorted = useMemo(
    () =>
      [...properties].sort((a, b) =>
        compareApartmentNumbers(a.apartment_number, b.apartment_number),
      ),
    [properties],
  );

  const [view, setView] = useState<'register' | 'card'>('register');
  const [propertyId, setPropertyId] = useState<number | ''>(
    focusPropertyId != null && focusPropertyId !== '' ? focusPropertyId : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Register
  const [filters, setFilters] = useState<UtilityFinanceRegisterFilters>(EMPTY_UTILITY_FINANCE_FILTERS);
  const [regFilters, setRegFilters] = useState<SupportFeeRegisterFilters>(() => ({
    ...EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  }));
  const [aggRows, setAggRows] = useState<LedgerAggRow[]>([]);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [fundCash, setFundCash] = useState<number | null>(null);

  // Launch / charges
  const [launch, setLaunch] = useState<CapitalRepairLaunchContext | null>(null);
  const [chargeYear, setChargeYear] = useState(() => sofiaCurrentYear());
  const [chargeYearTouched, setChargeYearTouched] = useState(false);
  const [yearCtx, setYearCtx] = useState<CapitalRepairYearChargeContext | null>(null);
  const [yearCtxLoading, setYearCtxLoading] = useState(false);
  const [tariffAmount, setTariffAmount] = useState<number | null>(null);
  const [tariffRateNatural, setTariffRateNatural] = useState<number | null>(null);
  const [tariffRateLegal, setTariffRateLegal] = useState<number | null>(null);
  const [tariffValidFrom, setTariffValidFrom] = useState<string | null>(null);
  const [tariffLoading, setTariffLoading] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);

  // Payments journal
  const [journal, setJournal] = useState<CapitalLedger[]>([]);
  const [journalLoading, setJournalLoading] = useState(false);
  const [journalFilters, setJournalFilters] = useState<CapitalJournalFilters>(EMPTY_CAPITAL_JOURNAL_FILTERS);

  // Complex operations history
  const [historyRowsRaw, setHistoryRowsRaw] = useState<CapitalLedger[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFilters, setHistoryFilters] = useState<CapitalHistoryFilters>(EMPTY_CAPITAL_HISTORY_FILTERS);

  // Apartment card
  const [ledger, setLedger] = useState<CapitalLedger[]>([]);
  const [balance, setBalance] = useState<UtilityBalance>(emptyBalance());
  const [cardLoading, setCardLoading] = useState(false);
  const [openingPending, setOpeningPending] = useState(false);
  const [openingFormOpen, setOpeningFormOpen] = useState(false);
  const [openingConfirmBusy, setOpeningConfirmBusy] = useState(false);
  const [openingYear, setOpeningYear] = useState('');
  const [openingSignedAmount, setOpeningSignedAmount] = useState('');
  const openingIdemRef = useRef(crypto.randomUUID());
  const [aptCharges, setAptCharges] = useState<number | null>(null);
  const [aptReceipts, setAptReceipts] = useState<number | null>(null);
  const [cardYearRows, setCardYearRows] = useState<CapitalAssessmentYearRow[]>([]);
  const [ledgerKindFilter, setLedgerKindFilter] = useState<CapitalLedgerKindFilter>('all');
  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const payBusyRef = useRef(false);
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payReceiptFields, setPayReceiptFields] = useState<PaymentReceiptPayFieldValues>(emptyReceiptPayFields);
  const [lastPayReceipt, setLastPayReceipt] = useState<PaymentReceiptRow | null>(null);
  const [lastPayAmountLabel, setLastPayAmountLabel] = useState<string | null>(null);
  const [chargePreview, setChargePreview] = useState<ChargePreview | null>(null);
  const [chargePreviewError, setChargePreviewError] = useState<string | null>(null);
  const [chargePreviewLoading, setChargePreviewLoading] = useState(false);
  const [chargeBusy, setChargeBusy] = useState(false);
  const payKeyRef = useRef(crypto.randomUUID());
  const chargeKeyRef = useRef(crypto.randomUUID());
  const [payPopupId, setPayPopupId] = useState<number | ''>('');
  const payReturnFocusRef = useRef<HTMLElement | null>(null);

  /**
   * After «К реестру», ignore focusPropertyId until the next explicit openCard or until
   * the external focus clears — avoids a late URL `property=` replace reopening a card.
   */
  const preferRegisterRef = useRef(false);

  useEffect(() => {
    if (financeOnly) return;
    if (focusPropertyId == null || focusPropertyId === '') {
      preferRegisterRef.current = false;
      return;
    }
    if (preferRegisterRef.current) return;
    setPropertyId((current) => (current === focusPropertyId ? current : focusPropertyId));
    setView('card');
  }, [financeOnly, focusPropertyId]);

  const selected = useMemo(
    () => (propertyId === '' ? null : sorted.find((p) => p.id === propertyId) ?? null),
    [sorted, propertyId],
  );

  // ---------- loaders ----------
  const loadLaunch = useCallback(async () => {
    if (!canSee) return;
    const { data, error: rpcErr } = await supabase.rpc('capital_repair_launch_context');
    if (rpcErr) return;
    setLaunch(parseCapitalRepairLaunchContext(data));
  }, [canSee, supabase]);

  const loadRegister = useCallback(async () => {
    if (!canSee) return;
    setRegisterLoading(true);
    const cashClient = supabase as unknown as {
      from: (table: 'capital_repair_fund_cash_opening') => {
        select: (columns: 'balance_eur, as_of_date') => {
          limit: (n: number) => PromiseLike<{
            data: { balance_eur: number | null }[] | null;
            error: { message?: string } | null;
          }>;
        };
      };
    };
    const [agg, cashRes] = await Promise.all([
      fetchLedgerAggregates(supabase),
      cashClient.from('capital_repair_fund_cash_opening').select('balance_eur, as_of_date').limit(1),
    ]);
    setRegisterLoading(false);
    if (agg.error && !isMissingRelation(agg.error, 'capital_repair_ledger')) {
      setError(toUserFacingMessage(agg.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setAggRows([]);
    } else {
      setAggRows(agg.rows);
    }
    setFundCash(cashRes.error ? null : capitalFundCashBalance(cashRes.data?.[0]?.balance_eur));
  }, [canSee, supabase, t]);

  const loadYearCtx = useCallback(
    async (year: number) => {
      if (!canSee) return;
      setYearCtxLoading(true);
      const { data, error: rpcErr } = await supabase.rpc('capital_repair_year_charge_context', {
        p_billing_year: year,
      });
      setYearCtxLoading(false);
      if (rpcErr) {
        setYearCtx(null);
        if (!/could not find the function/i.test(rpcErr.message ?? '')) {
          setError(toUserFacingMessage(rpcErr, t, { context: 'load', fallback: t('common.errLoad') }));
        }
        return;
      }
      setYearCtx(parseCapitalRepairYearChargeContext(data));
    },
    [canSee, supabase, t],
  );

  const loadJournal = useCallback(async () => {
    if (!canSee) return;
    setJournalLoading(true);
    let q = supabase
      .from('capital_repair_ledger')
      .select('*')
      .eq('kind', 'payment')
      .order('created_at', { ascending: false })
      .limit(JOURNAL_LIMIT);
    if (journalFilters.propertyId !== '') q = q.eq('property_id', Number(journalFilters.propertyId));
    const { data, error: qErr } = await q;
    setJournalLoading(false);
    if (qErr && !isMissingRelation(qErr, 'capital_repair_ledger')) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setJournal([]);
      return;
    }
    setJournal((data ?? []) as CapitalLedger[]);
  }, [canSee, journalFilters.propertyId, supabase, t]);

  const loadHistory = useCallback(async () => {
    if (!canSee) return;
    setHistoryLoading(true);
    let q = supabase
      .from('capital_repair_ledger')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(JOURNAL_LIMIT);
    if (historyFilters.propertyId !== '') q = q.eq('property_id', Number(historyFilters.propertyId));
    const { data, error: qErr } = await q;
    setHistoryLoading(false);
    if (qErr && !isMissingRelation(qErr, 'capital_repair_ledger')) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setHistoryRowsRaw([]);
      return;
    }
    setHistoryRowsRaw((data ?? []) as CapitalLedger[]);
  }, [canSee, historyFilters.propertyId, supabase, t]);

  const loadCard = useCallback(async () => {
    if (!canSee || propertyId === '') {
      setLedger([]);
      setBalance(emptyBalance());
      setAptCharges(null);
      setAptReceipts(null);
      setCardYearRows([]);
      return;
    }
    setCardLoading(true);
    const pid = Number(propertyId);
    type LedgerWithAssessment = CapitalLedger & {
      assessment?: { title?: string | null; decision_date?: string | null } | null;
    };
    const [ledgerRes, balanceRes, opsRes, pendingRes] = await Promise.all([
      supabase
        .from('capital_repair_ledger')
        .select('*, assessment:capital_repair_assessments(title, decision_date)')
        .eq('property_id', pid)
        .order('created_at', { ascending: false })
        .limit(80),
      supabase.rpc('get_capital_repair_balance', { p_property_id: pid }),
      supabase
        .from('capital_repair_ledger')
        .select('kind, amount_eur')
        .eq('property_id', pid)
        .in('kind', ['charge', 'payment', 'opening_obligation', 'opening_credit', 'opening_historical_settlement'])
        .limit(5000),
      supabase
        .from('capital_repair_opening_pending' as never)
        .select('id, billing_year, payload, status')
        .eq('property_id', pid)
        .eq('status', 'needs_initial')
        .limit(1),
    ]);
    setCardLoading(false);
    const pendingRows = Array.isArray(pendingRes.data) ? pendingRes.data : [];
    const hasPending = pendingRows.length > 0 && !pendingRes.error;
    setOpeningPending(hasPending);
    if (hasPending) {
      const prow = pendingRows[0] as {
        billing_year?: number | null;
        payload?: Record<string, unknown> | null;
      };
      setOpeningYear((prev) => (prev ? prev : prow.billing_year != null ? String(prow.billing_year) : ''));
    } else {
      setOpeningFormOpen(false);
    }
    if (ledgerRes.error && !isMissingRelation(ledgerRes.error, 'capital_repair_ledger')) {
      setError(toUserFacingMessage(ledgerRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setLedger([]);
      setCardYearRows([]);
    } else {
      const joined = (ledgerRes.data ?? []) as LedgerWithAssessment[];
      setLedger(joined as CapitalLedger[]);
      setCardYearRows(
        joined.map((row) => ({
          kind: row.kind,
          amount_eur: row.amount_eur,
          assessment_title: row.assessment?.title ?? null,
        })),
      );
    }
    const row = firstRow(balanceRes.data);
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
    if (opsRes.error) {
      setAptCharges(null);
      setAptReceipts(null);
    } else {
      const rows = opsRes.data ?? [];
      setAptCharges(sumCapitalOperationalCharges(rows));
      setAptReceipts(sumCapitalCashReceipts(rows));
    }
  }, [canSee, propertyId, supabase, t]);

  useEffect(() => {
    void loadLaunch();
    void loadRegister();
  }, [loadLaunch, loadRegister]);

  useEffect(() => {
    if (panelTab === 'charges' || panelTab === 'overview') void loadYearCtx(chargeYear);
  }, [panelTab, chargeYear, loadYearCtx]);

  useEffect(() => {
    if (
      financeOnly ||
      panelTab === 'payments' ||
      panelTab === 'overview' ||
      panelTab === 'charges'
    ) {
      void loadRegister();
    }
  }, [financeOnly, panelTab, loadRegister]);

  useEffect(() => {
    if (
      (financeOnly || panelTab === 'overview' || panelTab === 'payments') &&
      view === 'card' &&
      propertyId !== ''
    ) {
      void loadCard();
    }
  }, [financeOnly, panelTab, view, propertyId, loadCard]);

  // Default charge year: first allowed year (launch + 1), else the current Sofia year.
  useEffect(() => {
    if (chargeYearTouched || launch == null) return;
    setChargeYear(defaultCapitalChargeYear(launch.minChargeYear, sofiaCurrentYear()));
  }, [launch, chargeYearTouched]);

  // Read-only rate for the selected charge year (edited only in Финансы → Тарифы).
  useEffect(() => {
    if (!canSee) {
      setTariffAmount(null);
      setTariffRateNatural(null);
      setTariffRateLegal(null);
      setTariffValidFrom(null);
      return;
    }
    let cancelled = false;
    setTariffLoading(true);
    void supabase
      .rpc('get_applicable_capital_tariff', { p_billing_year: chargeYear })
      .then(({ data, error: rpcErr }) => {
        if (cancelled) return;
        setTariffLoading(false);
        if (rpcErr) {
          setTariffAmount(null);
          setTariffRateNatural(null);
          setTariffRateLegal(null);
          setTariffValidFrom(null);
          return;
        }
        const row = firstRow(
          data as {
            amount_eur?: number;
            rate_natural_eur?: number;
            rate_legal_eur?: number;
            valid_from?: string;
          }[] | null,
        );
        const natural =
          row?.rate_natural_eur != null
            ? Number(row.rate_natural_eur)
            : row?.amount_eur != null
              ? Number(row.amount_eur)
              : NaN;
        const legal = row?.rate_legal_eur != null ? Number(row.rate_legal_eur) : natural;
        const ok = Number.isFinite(natural) && natural > 0;
        setTariffAmount(ok ? natural : null);
        setTariffRateNatural(ok ? natural : null);
        setTariffRateLegal(ok && Number.isFinite(legal) && legal > 0 ? legal : ok ? natural : null);
        setTariffValidFrom(ok && row?.valid_from ? String(row.valid_from) : null);
      });
    return () => {
      cancelled = true;
    };
  }, [chargeYear, canSee, supabase]);

  // ---------- derived ----------
  const launchYear = launch?.launchYear ?? null;
  const minChargeYear = launch?.minChargeYear ?? null;
  const launchTokens = useMemo(
    () => ({
      launch: String(launchYear ?? ''),
      next: String(minChargeYear ?? (launchYear != null ? launchYear + 1 : '')),
    }),
    [launchYear, minChargeYear],
  );

  const ctxForYear = yearCtx && yearCtx.billingYear === chargeYear ? yearCtx : null;
  const chargeState = resolveCapitalChargeState({
    billingYear: chargeYear,
    launchYear,
    ctx: ctxForYear,
    rateOk: tariffLoading ? null : tariffAmount != null,
  });
  const canCharge = canSee;
  const bulkEnabled = isCapitalBulkChargeEnabled(chargeState, canCharge) && !bulkBusy;
  const launchBlockedSelected = chargeState === 'launch_blocked';

  const yearChoices = useMemo(
    () =>
      capitalChargeYearChoices({
        currentYear: sofiaCurrentYear(),
        selectedYear: chargeYear,
        launchYear,
        minChargeYear,
      }),
    [chargeYear, launchYear, minChargeYear],
  );

  const balances = useMemo(() => aggregateCapitalRepairBalances(aggRows), [aggRows]);
  const allRegisterRows = useMemo(
    () => buildUtilityFinanceRegisterRows(sorted, balances),
    [sorted, balances],
  );
  const overviewSourceRows = useMemo(
    () =>
      buildCapitalOverviewRegisterRows({
        properties: sorted,
        year: chargeYear,
        ledger: aggRows,
        balances,
      }),
    [aggRows, balances, chargeYear, sorted],
  );
  const sectionOptions = useMemo(
    () => listSupportFeeSectionsFromProperties(properties),
    [properties],
  );
  const blockOptions = useMemo(
    () => listBlocksFromProperties(properties, regFilters.section),
    [properties, regFilters.section],
  );
  const overviewRows = useMemo(() => {
    const q = regFilters.apartmentQuery.trim().toLowerCase();
    const filtered = overviewSourceRows.filter((row) => {
      if (q) {
        const apt = String(row.apartmentNumber ?? '').toLowerCase();
        const owner = String(row.ownerName ?? '').toLowerCase();
        if (!apt.includes(q) && !owner.includes(q)) return false;
      }
      if (regFilters.section && row.sectionCode !== regFilters.section) return false;
      if (regFilters.block && row.blockCode !== regFilters.block) return false;
      if (regFilters.balance === 'debt' && row.status !== 'debt') return false;
      if (regFilters.balance === 'credit' && row.status !== 'credit') return false;
      if (regFilters.balance === 'settled' && row.status !== 'settled') return false;
      return true;
    });
    return sortSupportFeeModuleRows(filtered, regFilters.sort);
  }, [overviewSourceRows, regFilters]);
  const registerRows = useMemo(() => {
    const base = sortUtilityFinanceRegisterRows(
      filterUtilityFinanceRegisterRows(allRegisterRows, filters),
    );
    const q = regFilters.apartmentQuery.trim().toLowerCase();
    const filtered = base.filter((row) => {
      const prop = sorted.find((p) => p.id === row.propertyId);
      if (q) {
        const apt = String(row.apartmentNumber ?? '').toLowerCase();
        const owner = String(row.ownerName ?? '').toLowerCase();
        if (!apt.includes(q) && !owner.includes(q)) return false;
      }
      if (!prop) return true;
      if (regFilters.section && String(prop.section_code ?? '').trim() !== regFilters.section) {
        return false;
      }
      if (regFilters.block && String(prop.block_code ?? '').trim() !== regFilters.block) {
        return false;
      }
      return true;
    });
    return sortSupportFeeModuleRows(
      filtered.map((row) => {
        const prop = sorted.find((p) => p.id === row.propertyId);
        return {
          ...row,
          sectionCode: String(prop?.section_code ?? '').trim(),
          blockCode: String(prop?.block_code ?? '').trim(),
        };
      }),
      regFilters.sort,
    );
  }, [allRegisterRows, filters, regFilters, sorted]);
  const moduleTotals = useMemo(
    () => sumModuleTotalsFromRegisterRows(allRegisterRows),
    [allRegisterRows],
  );
  const yearChargedTotal = useMemo(
    () => sumCapitalYearChargedFromLedger(aggRows, chargeYear),
    [aggRows, chargeYear],
  );
  const chargeRegisterRows = useMemo(
    () =>
      buildCapitalChargeRegisterRows({
        properties: sorted,
        year: chargeYear,
        rateEurPerSqm: tariffAmount,
        ledger: aggRows,
      }),
    [aggRows, chargeYear, sorted, tariffAmount],
  );
  const chargePreviewSum = useMemo(
    () => sumCapitalChargePreview(chargeRegisterRows),
    [chargeRegisterRows],
  );
  const chargePreviewCount = useMemo(
    () => chargeRegisterRows.filter((r) => r.state === 'preview').length,
    [chargeRegisterRows],
  );
  const chargeNeedDataCount = useMemo(
    () => chargeRegisterRows.filter((r) => r.state === 'need_data').length,
    [chargeRegisterRows],
  );
  const filtersActive = utilityFinanceFiltersActive(filters);
  const fundCharges = useMemo(() => sumCapitalOperationalCharges(aggRows), [aggRows]);
  const fundReceipts = useMemo(() => sumCapitalCashReceipts(aggRows), [aggRows]);
  const debtApts = useMemo(
    () => allRegisterRows.filter((r) => r.status === 'debt').length,
    [allRegisterRows],
  );

  const journalRows = useMemo(
    () => filterCapitalJournalRows(journal, journalFilters),
    [journal, journalFilters],
  );
  const journalTotal = useMemo(() => sumCapitalJournalRows(journalRows), [journalRows]);
  const aptById = useMemo(() => new Map(sorted.map((p) => [p.id, p] as const)), [sorted]);

  const historyRows = useMemo(
    () => filterCapitalHistoryRows(historyRowsRaw, historyFilters),
    [historyRowsRaw, historyFilters],
  );
  const historyFiltersActive = capitalHistoryFiltersActive(historyFilters);

  const cardChargeRows = useMemo(
    () =>
      ledger.filter((r) => {
        const k = String(r.kind ?? '');
        return k === 'charge' || k === 'opening_obligation';
      }),
    [ledger],
  );
  const cardPaymentRows = useMemo(
    () => ledger.filter((r) => String(r.kind ?? '') === 'payment'),
    [ledger],
  );
  const cardOpeningSettlements = useMemo(
    () => ledger.filter((r) => String(r.kind ?? '') === 'opening_historical_settlement'),
    [ledger],
  );
  const cardYearBreakdown = useMemo(() => buildCapitalYearBreakdown(cardYearRows), [cardYearRows]);
  const cardYearCharge = useMemo(
    () => sumCapitalYearCharge(cardYearRows, chargeYear),
    [cardYearRows, chargeYear],
  );
  const cardCashReceipts = useMemo(() => sumCapitalCashReceipts(ledger), [ledger]);
  const cardOpeningCredit = useMemo(() => sumCapitalOpeningCredit(ledger), [ledger]);
  const cardOverpay = capitalStandingOverpay(balance.balance_eur);
  const cardDebt = capitalStandingDebt(balance.balance_eur);

  const filteredLedger = useMemo(
    () => filterCapitalLedgerRows(ledger, ledgerKindFilter),
    [ledger, ledgerKindFilter],
  );
  const ledgerFilterActive = capitalLedgerKindFilterActive(ledgerKindFilter);

  // Single-apartment charge preview (card). Skipped when the year is launch-blocked.
  useEffect(() => {
    if (
      !canSee ||
      view !== 'card' ||
      propertyId === '' ||
      tariffAmount == null ||
      launchBlockedSelected
    ) {
      setChargePreview(null);
      setChargePreviewError(null);
      setChargePreviewLoading(false);
      return;
    }
    let cancelled = false;
    setChargePreviewLoading(true);
    setChargePreview(null);
    setChargePreviewError(null);
    void supabase
      .rpc('capital_repair_charge_amount_for_year', {
        p_property_id: Number(propertyId),
        p_billing_year: chargeYear,
      })
      .then(({ data, error: rpcErr }) => {
        if (cancelled) return;
        setChargePreviewLoading(false);
        if (rpcErr) {
          const msg = rpcErr.message ?? '';
          const aptMatch = /apartment\s+([^\s]+)/i.exec(msg);
          setChargePreview(null);
          setChargePreviewError(
            /area_sqm|no valid area/i.test(msg)
              ? t('admin.errCapitalArea', { apt: aptMatch?.[1] ?? String(propertyId) })
              : toUserFacingMessage(
                  { message: msg },
                  t,
                  { context: 'finance', fallback: t(mapAdminRpcError(msg)) },
                ),
          );
          return;
        }
        const row = firstRow(data as ChargePreview[] | ChargePreview | null);
        if (!row || !(Number(row.amount_eur) > 0)) {
          setChargePreview(null);
          setChargePreviewError(t('admin.errCapitalTariff'));
          return;
        }
        setChargePreview({
          area_sqm: Number(row.area_sqm),
          rate_eur_per_sqm_year: Number(row.rate_eur_per_sqm_year),
          amount_eur: Number(row.amount_eur),
          subject_kind: String(row.subject_kind),
          apartment_number: row.apartment_number != null ? String(row.apartment_number) : null,
        });
        setChargePreviewError(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    canSee,
    view,
    propertyId,
    tariffAmount,
    launchBlockedSelected,
    chargeYear,
    supabase,
    t,
    chargeBusy,
    bulkBusy,
  ]);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      loadRegister(),
      loadLaunch(),
      panelTab === 'charges' || panelTab === 'overview'
        ? loadYearCtx(chargeYear)
        : Promise.resolve(),
      panelTab === 'overview' && view === 'card' && propertyId !== '' ? loadCard() : Promise.resolve(),
    ]);
  }, [chargeYear, loadCard, loadLaunch, loadRegister, loadYearCtx, panelTab, propertyId, view]);

  async function handleConfirmCapitalRepairOpening(e: FormEvent) {
    e.preventDefault();
    if (!canSee || propertyId === '' || openingConfirmBusy || !openingPending) return;
    const year = Number(openingYear) || (launchYear != null ? Number(launchYear) : NaN);
    const signed = Number(String(openingSignedAmount).replace(/\s/g, '').replace(',', '.'));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      setError(t('admin.importIssue_billing_year_invalid'));
      return;
    }
    if (!Number.isFinite(signed)) {
      setError(t('admin.importIssue_opening_balance_eur_invalid'));
      return;
    }
    let assessed = 0;
    const paid = 0;
    let remaining = 0;
    let over = 0;
    if (signed > 0.0001) {
      assessed = Math.round(signed * 100) / 100;
      remaining = assessed;
    } else if (signed < -0.0001) {
      over = Math.round(Math.abs(signed) * 100) / 100;
    }
    setOpeningConfirmBusy(true);
    setError(null);
    setSuccess(null);
    const { data, error: rpcErr } = await supabase.rpc('admin_confirm_capital_repair_opening' as never, {
      p_property_id: Number(propertyId),
      p_billing_year: year,
      p_assessed_amount: assessed,
      p_historically_paid_amount: paid,
      p_remaining_debt: remaining,
      p_opening_overpayment: over,
      p_transition_date: null,
      p_source_reference: null,
      p_notes: null,
      p_idempotency_key: openingIdemRef.current,
    } as never);
    setOpeningConfirmBusy(false);
    if (rpcErr) {
      const msg = String(rpcErr.message ?? '');
      if (/conflict:existing_(opening|operational)/i.test(msg)) {
        setError(t('admin.feeOpeningConflictYear', { year: String(year) }));
      } else if (/already_confirmed|SKIPPED_EXISTING/i.test(msg)) {
        setSuccess(t('admin.feeOpeningAlreadyConfirmed'));
        setOpeningPending(false);
        setOpeningFormOpen(false);
      } else {
        setError(toUserFacingMessage(rpcErr, t, { context: 'finance', fallback: t('common.errFinance') }));
      }
      openingIdemRef.current = crypto.randomUUID();
      return;
    }
    const res = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    if (res.idempotent === true || res.outcome === 'SKIPPED_EXISTING') {
      setSuccess(t('admin.feeOpeningAlreadyConfirmed'));
    } else {
      setSuccess(t('common.saved'));
    }
    setOpeningPending(false);
    setOpeningFormOpen(false);
    openingIdemRef.current = crypto.randomUUID();
    await reloadAll();
  }

  // ---------- navigation ----------
  function resetCardForm() {
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    setPayOpen(false);
    setPayAmount('');
    setPayNote('');
    setPayReceiptFields(emptyReceiptPayFields());
    setLedgerKindFilter('all');
  }

  function openCard(id: number) {
    preferRegisterRef.current = false;
    setPropertyId(id);
    onPropertyChange?.(id);
    setView('card');
    setSuccess(null);
    setError(null);
    resetCardForm();
  }

  /** Overview/finance register rows → apartment card Finance tab (not module detail shell). */
  function openApartmentFinanceFromRegister(id: number) {
    preferRegisterRef.current = true;
    pushApartmentCardOverlay({ propertyId: id, cardTab: 'финансы' });
  }

  function backToRegister() {
    preferRegisterRef.current = true;
    setView('register');
    setPropertyId('');
    onPropertyChange?.('');
    setSuccess(null);
    setError(null);
    setPayOpen(false);
    void loadRegister();
  }

  function handleTab(id: string) {
    const next = parseCapitalAdminTab(id);
    if (view === 'card' || propertyId !== '') backToRegister();
    setPayPopupId('');
    setError(null);
    setSuccess(null);
    onTabChange?.(next);
  }

  function openPayPopup(id: number, el: HTMLElement | null) {
    preferRegisterRef.current = true;
    payReturnFocusRef.current = el;
    setPropertyId(id);
    onPropertyChange?.(id);
    setPayPopupId(id);
    setView('register');
    setSuccess(null);
    setError(null);
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    setPayOpen(true);
    setPayAmount('');
    setPayNote('');
    setPayReceiptFields(emptyReceiptPayFields());
    payKeyRef.current = crypto.randomUUID();
  }

  async function closePayPopup() {
    setPayPopupId('');
    setPayOpen(false);
    setPayAmount('');
    setPayNote('');
    preferRegisterRef.current = true;
    setPropertyId('');
    onPropertyChange?.('');
    await loadRegister();
    requestAnimationFrame(() => payReturnFocusRef.current?.focus?.());
  }

  // ---------- actions ----------
  function rpcFail(message: string | undefined, opts?: { financeUncertain?: boolean }) {
    setSuccess(null);
    const msg = message ?? '';
    if (/launch_year_blocks_charge/i.test(msg)) {
      setError(t('admin.capitalLaunchBlocked', launchTokens));
      return;
    }
    if (/opening_import_blocks_charge/i.test(msg)) {
      setError(t('admin.capitalOpeningBlocked'));
      return;
    }
    setError(
      toUserFacingMessage(
        { message: msg },
        t,
        {
          context: 'finance',
          financeUncertain: opts?.financeUncertain,
          fallback: t(mapAdminRpcError(msg)),
        },
      ),
    );
  }

  async function handleSingleCharge() {
    if (!canSee || propertyId === '' || chargeBusy || launchBlockedSelected) return;
    if (tariffAmount == null) {
      setError(t('admin.errCapitalTariff'));
      return;
    }
    if (!chargePreview || !(chargePreview.amount_eur > 0)) {
      setError(chargePreviewError ?? t('admin.errCapitalTariff'));
      return;
    }
    setChargeBusy(true);
    setError(null);
    setSuccess(null);
    const { data: assessmentId, error: ensureErr } = await supabase.rpc(
      'ensure_capital_repair_year_assessment',
      { p_billing_year: chargeYear },
    );
    if (ensureErr || !assessmentId) {
      setChargeBusy(false);
      rpcFail(ensureErr?.message);
      return;
    }
    const key = chargeKeyRef.current;
    const { data, error: rpcErr } = await supabase.rpc('charge_capital_repair', {
      p_property_id: Number(propertyId),
      p_assessment_id: String(assessmentId),
      p_billing_year: chargeYear,
      p_note: null,
      p_idempotency_key: key,
    });
    setChargeBusy(false);
    if (rpcErr) {
      const msg = rpcErr.message ?? '';
      const aptMatch = /apartment\s+([^\s]+)/i.exec(msg);
      if (/area_sqm|no valid area/i.test(msg)) {
        setError(t('admin.errCapitalArea', { apt: aptMatch?.[1] ?? String(propertyId) }));
        return;
      }
      rpcFail(msg);
      return;
    }
    const row = firstRow(
      data as { amount_eur?: number }[] | { amount_eur?: number } | null,
    );
    const saved = row?.amount_eur != null ? Number(row.amount_eur) : null;
    if (saved != null && Math.abs(saved - chargePreview.amount_eur) > 0.001) {
      setError(t('admin.errGeneric'));
      return;
    }
    chargeKeyRef.current = crypto.randomUUID();
    setSuccess(
      `${t('admin.okCapitalCharge')} ${formatEur(saved ?? chargePreview.amount_eur, locale)}`,
    );
    await reloadAll();
  }

  async function handleBulkCharge() {
    if (!bulkEnabled || !ctxForYear) return;
    const existing = ctxForYear.apartmentsCharged + ctxForYear.apartmentsOpening;
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('confirm.bulkCapitalTariff', {
        year: chargeYear,
        total: ctxForYear.apartmentsTotal,
        existing,
        will: ctxForYear.apartmentsRemaining,
      }),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'default',
    });
    if (!ok) return;
    setBulkBusy(true);
    setBulkResult(null);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc('charge_capital_repair_year_bulk', {
      p_billing_year: chargeYear,
      p_note: null,
    });
    setBulkBusy(false);
    if (rpcErr) {
      const msg = rpcErr.message ?? '';
      if (/could not find the function/i.test(msg)) {
        setError(t('admin.bulkUnavailable'));
        return;
      }
      rpcFail(msg);
      return;
    }
    const rawRow = (Array.isArray(data) ? data[0] : data) as { reason?: string } | null;
    if (rawRow?.reason === 'launch_year_blocks_charge') {
      setError(t('admin.capitalLaunchBlocked', launchTokens));
      await reloadAll();
      return;
    }
    const summary = readBulkAccrualSummary(data);
    if (!summary) {
      setError(t('admin.errGeneric'));
      return;
    }
    setBulkResult(t('admin.bulkResult', { created: summary.created, skipped: summary.skipped_existing }));
    setSuccess(null);
    if (summary.created > 0) {
      void import('@/lib/email/eventProducers')
        .then(async ({ notifyPropertyOwnersEvent }) => {
          for (const p of sorted) {
            await notifyPropertyOwnersEvent(supabase, {
              eventKey: 'capital_repair_assessment_posted',
              propertyId: Number(p.id),
              entityId: `cr_assess:${p.id}:${chargeYear}`,
              payload: { billing_year: chargeYear },
            });
          }
        })
        .catch(() => undefined);
    }
    await reloadAll();
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!canSee || propertyId === '' || payBusy || payBusyRef.current) return;
    const amount = Number(String(payAmount).replace(',', '.'));
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    payBusyRef.current = true;
    setPayBusy(true);
    setLastPayReceipt(null);
    setError(null);
    let payAmountEur = amount;
    if (isClientDepositMethod(payReceiptFields.paymentMethod)) {
      const guard = await guardDepositPaymentAmount(supabase, Number(propertyId), amount);
      if (!guard.ok) {
        payBusyRef.current = false;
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
      payBusyRef.current = false;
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
      module: 'capital_repair',
      propertyId: Number(propertyId),
      amountEur: payAmountEur,
      note: payNote.trim() || null,
      idempotencyKey: idem,
    });
    if (rpcErr) {
      payBusyRef.current = false;
      setPayBusy(false);
      rpcFail(rpcErr.message);
      return;
    }
    const ledgerId = ledgerIdFromDepositOrPaymentRpc(payData);
    const amountLabel = formatEur(payAmountEur, locale);
    setLastPayAmountLabel(amountLabel);
    const finished = await finishReceiptForPayment(supabase, 'capital_repair', ledgerId);
    setLastPayReceipt(finished.receipt);
    payKeyRef.current = crypto.randomUUID();
    setPayAmount('');
    setPayNote('');
    setPayReceiptFields(emptyReceiptPayFields());
    payBusyRef.current = false;
    setPayBusy(false);
    setError(null);
    setSuccess(
      finished.pdfError && finished.receipt
        ? t('receipt.paySavedPdfFailed')
        : t('receipt.payRegistered', { amount: amountLabel }),
    );
    void import('@/lib/email/eventProducers')
      .then(({ notifyPropertyOwnersEvent }) =>
        notifyPropertyOwnersEvent(supabase, {
          eventKey: 'capital_repair_payment_recorded',
          propertyId: Number(propertyId),
          entityId: `cr_pay:${propertyId}:${amount}`,
          payload: { amount_eur: payAmountEur },
        })
      )
      .catch(() => undefined);
    await reloadAll();
    if (payPopupId !== '') {
      setPayPopupId('');
      preferRegisterRef.current = true;
      setPropertyId('');
      onPropertyChange?.('');
      requestAnimationFrame(() => payReturnFocusRef.current?.focus?.());
    }
  }

  if (!canSee) {
    return (
      <div className={cardClass}>
        <p className="text-sm text-secondary">{t('admin.capitalNoAccess')}</p>
      </div>
    );
  }

  // ---------- views ----------
  const panelTabs = CAPITAL_PANEL_TABS.map((id) => {
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams();
    params.set('section', 'капремонт');
    params.set('tab', id);
    params.delete('property');
    const label =
      id === 'overview'
        ? t('admin.capitalTabOverview')
        : id === 'charges'
          ? t('admin.capitalTabCharges')
          : id === 'payments'
            ? t('admin.capitalTabPayments')
            : t('admin.capitalTabHistory');
    return { id, label, href: `/admin?${params.toString()}` };
  });

  const tabBar = financeOnly ? null : (
    <SectionPanelTabs
      aria-label={t('admin.capital')}
      value={(CAPITAL_PANEL_TABS as readonly string[]).includes(panelTab) ? panelTab : 'overview'}
      onChange={(id) => handleTab(id)}
      items={panelTabs}
    />
  );

  const launchNotice =
    launch?.hasLaunchYear && launchYear != null ? (
      <AdminInlineAlert tone="info">{t('admin.capitalLaunchNotice', launchTokens)}</AdminInlineAlert>
    ) : null;

  const alerts = (
    <>
      {error ? (
        <AdminInlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </AdminInlineAlert>
      ) : null}
      {success ? (
        <AdminInlineAlert tone="success" onDismiss={() => setSuccess(null)}>
          {success}
        </AdminInlineAlert>
      ) : null}
    </>
  );

  function statusBadge(status: 'debt' | 'credit' | 'settled') {
    if (status === 'debt') return <StatusBadge label={t('admin.balDebt')} tone="danger" />;
    if (status === 'credit') return <StatusBadge label={t('admin.balOver')} tone="success" />;
    return <StatusBadge label={t('admin.balSettled')} tone="neutral" />;
  }

  function moneyOrDash(value: number | null | undefined, danger = false) {
    if (value == null) return '—';
    return (
      <span className={`tabular-nums whitespace-nowrap ${danger && value > 0 ? 'text-danger' : ''}`}>
        {formatEur(value, locale)}
      </span>
    );
  }

  function renderPaymentsRegister() {
    const loadingAll = registerLoading && aggRows.length === 0;
    const regFiltersActive = supportFeeRegisterFiltersActive({
      ...regFilters,
      year: null,
      balance: 'all',
      status: 'all',
      pricing: 'all',
    });
    return (
      <div className="space-y-4">
        <AdminUtilityRegisterFiltersBar
          countLabel={t('admin.sfRegisterCount', { n: String(registerRows.length) })}
          search={{
            value: regFilters.apartmentQuery,
            onChange: (apartmentQuery) => setRegFilters((f) => ({ ...f, apartmentQuery })),
            placeholder: t('admin.utilRegSearchAptPh'),
          }}
          section={{
            value: regFilters.section,
            onChange: (section) =>
              setRegFilters((f) => ({
                ...f,
                section,
                block:
                  section && f.block && !listBlocksFromProperties(properties, section).includes(f.block)
                    ? ''
                    : f.block,
              })),
            options: sectionOptions.map((s) => ({ value: s, label: s })),
          }}
          block={{
            value: regFilters.block,
            onChange: (block) => setRegFilters((f) => ({ ...f, block })),
            options: blockOptions.map((b) => ({ value: b, label: b })),
          }}
          extras={
            <>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.utilRegFilterBalance')}
                <select
                  value={filters.status}
                  onChange={(e) =>
                    setFilters((f) => ({ ...f, status: e.target.value as UtilityFinanceStatusFilter }))
                  }
                  className={utilityRegisterFilterDateClass}
                >
                  <option value="all">{t('admin.sfFilterAll')}</option>
                  <option value="debt">{t('admin.sfFilterDebt')}</option>
                  <option value="credit">{t('admin.balOver')}</option>
                  <option value="settled">{t('admin.sfFilterSettled')}</option>
                </select>
              </label>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.utilRegFilterSort')}
                <select
                  value={regFilters.sort}
                  onChange={(e) =>
                    setRegFilters((f) => ({
                      ...f,
                      sort: e.target.value as SupportFeeRegisterFilters['sort'],
                    }))
                  }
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
          }
          reset={{
            disabled: !filtersActive && !regFiltersActive,
            onClick: () => {
              setFilters(EMPTY_UTILITY_FINANCE_FILTERS);
              setRegFilters({ ...EMPTY_SUPPORT_FEE_REGISTER_FILTERS });
            },
          }}
        />

        {loadingAll ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : sorted.length === 0 ? (
          <AdminEmptyState title={t('admin.capitalRegisterEmpty')} />
        ) : registerRows.length === 0 ? (
          <AdminEmptyState title={t('admin.sfRegisterEmptyFilter')} />
        ) : (
          <AdminTableShell>
            <table className="hidden w-full min-w-[48rem] text-sm md:table">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColCharged')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColPaid')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColBalanceEur')}</th>
                  <RegisterPaymentColumnHeader className={adminTableCellClass} />
                </tr>
              </thead>
              <tbody>
                {registerRows.map((row) => {
                  const prop = properties.find((p) => p.id === row.propertyId);
                  return (
                    <tr
                      key={row.propertyId}
                      tabIndex={0}
                      role="button"
                      aria-label={t('admin.utilFinOpenCard')}
                      data-capital-row={row.propertyId}
                      className={`${adminTableRowClass} cursor-pointer hover:bg-hover/70 focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
                      onClick={() => openApartmentFinanceFromRegister(row.propertyId)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        openApartmentFinanceFromRegister(row.propertyId);
                      }}
                    >
                      <td className={adminTableCellClass}>
                        {prop ? (
                          <PropertyIdentityLink property={prop} module="capital" />
                        ) : (
                          `№ ${row.apartmentNumber}`
                        )}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {formatSupportFeeSectionBlock(
                          String(prop?.section_code ?? ''),
                          String(prop?.block_code ?? ''),
                        )}
                      </td>
                      <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(row.chargedEur)}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(row.paidEur)}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(Math.abs(row.balanceEur), row.status === 'debt')}
                      </td>
                      <td className={`${adminTableCellClass} w-[4.5rem] text-center align-middle`}>
                        <div className="flex justify-center">
                          <RegisterPaymentIconButton
                            onClick={(e) => {
                              e.stopPropagation();
                              openPayPopup(row.propertyId, e.currentTarget);
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableShell>
        )}
      </div>
    );
  }

  function renderOverviewRegister() {
    const loadingAll = registerLoading && aggRows.length === 0;
    const overviewFiltersActive =
      supportFeeRegisterFiltersActive({
        ...regFilters,
        year: null,
        status: 'all',
        pricing: 'all',
      }) || chargeYearTouched;
    return (
      <div className="space-y-4">
        <AdminUtilityRegisterFiltersBar
          countLabel={t('admin.sfRegisterCount', { n: String(overviewRows.length) })}
          search={{
            value: regFilters.apartmentQuery,
            onChange: (apartmentQuery) => setRegFilters((f) => ({ ...f, apartmentQuery })),
            placeholder: t('admin.utilRegSearchAptPh'),
          }}
          section={{
            value: regFilters.section,
            onChange: (section) =>
              setRegFilters((f) => ({
                ...f,
                section,
                block:
                  section && f.block && !listBlocksFromProperties(properties, section).includes(f.block)
                    ? ''
                    : f.block,
              })),
            options: sectionOptions.map((s) => ({ value: s, label: s })),
          }}
          block={{
            value: regFilters.block,
            onChange: (block) => setRegFilters((f) => ({ ...f, block })),
            options: blockOptions.map((b) => ({ value: b, label: b })),
          }}
          extras={
            <>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.sfYear')}
                <select
                  value={chargeYear}
                  onChange={(e) => {
                    setChargeYearTouched(true);
                    setChargeYear(Number(e.target.value));
                  }}
                  className={utilityRegisterFilterDateClass}
                >
                  {yearChoices.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.utilRegFilterBalance')}
                <select
                  value={regFilters.balance}
                  onChange={(e) =>
                    setRegFilters((f) => ({
                      ...f,
                      balance: e.target.value as SupportFeeRegisterFilters['balance'],
                    }))
                  }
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
                  value={regFilters.sort}
                  onChange={(e) =>
                    setRegFilters((f) => ({
                      ...f,
                      sort: e.target.value as SupportFeeRegisterFilters['sort'],
                    }))
                  }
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
          }
          reset={{
            disabled: !overviewFiltersActive,
            onClick: () => {
              setRegFilters({ ...EMPTY_SUPPORT_FEE_REGISTER_FILTERS });
              setChargeYearTouched(false);
              if (launch != null) {
                setChargeYear(defaultCapitalChargeYear(launch.minChargeYear, sofiaCurrentYear()));
              }
            },
          }}
          hint={{
            summary: t('admin.feeBalanceAllTimeShort'),
            detail: t('admin.capitalBalanceAllTimeHint'),
          }}
        />

        {loadingAll ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : sorted.length === 0 ? (
          <AdminEmptyState title={t('admin.capitalRegisterEmpty')} />
        ) : overviewRows.length === 0 ? (
          <AdminEmptyState title={t('admin.sfRegisterEmptyFilter')} />
        ) : (
          <AdminTableShell>
            <table className="hidden w-full min-w-[48rem] text-sm md:table">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.feeAreaSqm')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColCharged')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColPaid')}</th>
                  <th className={`${adminTableCellClass} text-center`}>
                    <span className="block">{t('admin.utilRegColBalanceEur')}</span>
                    <span className="mt-0.5 block text-[10px] font-normal normal-case tracking-normal text-muted">
                      {t('admin.feeBalanceAllTimeShort')}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {overviewRows.map((row) => {
                  const prop = properties.find((p) => p.id === row.propertyId);
                  return (
                    <tr
                      key={row.propertyId}
                      tabIndex={0}
                      role="button"
                      aria-label={t('admin.utilFinOpenCard')}
                      data-capital-row={row.propertyId}
                      className={`${adminTableRowClass} cursor-pointer hover:bg-hover/70 focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
                      onClick={() => openApartmentFinanceFromRegister(row.propertyId)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        openApartmentFinanceFromRegister(row.propertyId);
                      }}
                    >
                      <td className={adminTableCellClass}>
                        {prop ? (
                          <PropertyIdentityLink property={prop} module="capital" />
                        ) : (
                          `№ ${row.apartmentNumber}`
                        )}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                      </td>
                      <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                      <td className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap`}>
                        {row.areaSqm == null ? '—' : row.areaSqm.toFixed(2)}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(row.chargedEur)}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(row.paidEur)}
                      </td>
                      <td className={`${adminTableCellClass} text-center`}>
                        {moneyOrDash(Math.abs(row.balanceEur), row.status === 'debt')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <ul className="space-y-2 md:hidden">
              {overviewRows.map((row) => {
                const prop = properties.find((p) => p.id === row.propertyId);
                return (
                  <li key={row.propertyId}>
                    <button
                      type="button"
                      className="w-full rounded-[12px] border border-border bg-surface px-3 py-2.5 text-left"
                      onClick={() => openApartmentFinanceFromRegister(row.propertyId)}
                    >
                      <p className="font-medium text-foreground">
                        {prop ? formatPropertyIdentity(prop, t) : `№ ${row.apartmentNumber}`}
                      </p>
                      <p className="whitespace-pre-line text-xs text-muted">
                        {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                        {row.ownerName ? `\n${row.ownerName}` : ''}
                      </p>
                      <p className="mt-1 text-sm tabular-nums whitespace-nowrap">
                        {row.chargedEur == null ? '—' : formatEur(row.chargedEur, locale)}
                        {' / '}
                        {row.paidEur == null ? '—' : formatEur(row.paidEur, locale)}
                        {' / '}
                        <span className={row.status === 'debt' ? 'text-danger' : undefined}>
                          {formatEur(Math.abs(row.balanceEur), locale)}
                        </span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </AdminTableShell>
        )}
      </div>
    );
  }

  function renderOverviewCards() {
    const rateLabel =
      tariffAmount == null
        ? null
        : `${formatEur(tariffAmount, locale)} ${t('admin.feePerSqm')}`;
    const loadingAll = registerLoading && aggRows.length === 0;
    return (
      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
        <div
          className={`${adminCardClass} flex h-full min-h-[5.5rem] w-full flex-col items-center justify-center px-3 py-2.5 text-center`}
        >
          <span className="text-xs text-muted">{t('admin.currentTariff')}</span>
          {rateLabel ? (
            <>
              <button
                type="button"
                className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums leading-none text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenTariffs?.({ year: chargeYear, focus: 'rate' })}
              >
                {tariffLoading ? t('common.loading') : rateLabel}
              </button>
              <button
                type="button"
                className="mt-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenTariffs?.({ year: chargeYear, focus: 'rate' })}
              >
                {t('admin.utilRegOpenTariff')}
              </button>
            </>
          ) : (
            <>
              <span className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums leading-none">
                {tariffLoading ? t('common.loading') : '—'}
              </span>
              <button
                type="button"
                className="mt-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenTariffs?.({ year: chargeYear, focus: 'rate' })}
              >
                {t('admin.utilRegOpenTariff')}
              </button>
            </>
          )}
        </div>
        <AdminMetricCard
          align="center"
          label={t('admin.feeChargedYear', { year: String(chargeYear) })}
          value={
            loadingAll || (yearCtxLoading && !ctxForYear)
              ? t('common.loading')
              : formatEur(yearChargedTotal, locale)
          }
        />
        <AdminMetricCard
          align="center"
          label={t('admin.feeOutstandingDebt')}
          value={loadingAll ? t('common.loading') : formatEur(moduleTotals.balanceEur, locale)}
          secondary={t('admin.feeBalanceAllTimeShort')}
          alert={moduleTotals.balanceEur > 0}
        />
      </div>
    );
  }

  function renderOverview() {
    return (
      <div className="space-y-4">
        {renderOverviewCards()}
        {renderOverviewRegister()}
      </div>
    );
  }

  // ----- charges -----
  function renderChargesRegister() {
    const cellPad = `${adminTableCellClass} px-3 py-3`;
    const cellCenter = `${cellPad} text-center`;
    const moneyCell = `${cellCenter} tabular-nums whitespace-nowrap`;
    const existingById = new Set(
      chargeRegisterRows
        .filter((r) => r.state === 'charged' || r.state === 'opening')
        .map((r) => r.propertyId),
    );
    return (
      <div className="space-y-3">
        <p className="text-xs text-secondary">{t('admin.capitalChargePreview')}</p>
        <AdminTableShell>
          <table className="hidden w-full min-w-[48rem] text-sm md:table">
            <thead>
              <tr className={adminTableHeadRowClass}>
                <th className={`${cellPad} text-left`}>{t('admin.utilRegColApt')}</th>
                <th className={cellCenter}>{t('admin.utilRegColSection')}</th>
                <th className={`${cellPad} text-left`}>{t('form.colOwner')}</th>
                <th className={cellCenter}>{t('admin.feeAreaSqm')}</th>
                <th className={cellCenter}>{t('admin.feeAppliedTariff')}</th>
                <th className={cellCenter}>{t('admin.amountEur')}</th>
                <th className={cellCenter}>{t('admin.feeColState')}</th>
              </tr>
            </thead>
            <tbody>
              {chargeRegisterRows.map((row) => {
                const prop = properties.find((p) => p.id === row.propertyId);
                const stateBadge =
                  row.state === 'charged' || row.state === 'opening' ? (
                    <StatusBadge
                      label={
                        row.state === 'opening'
                          ? t('admin.kindOpeningObligation')
                          : t('admin.feeStatusCharged')
                      }
                      tone="success"
                    />
                  ) : row.state === 'preview' ? (
                    <StatusBadge label={t('admin.feeStatusNotCharged')} tone="warning" />
                  ) : (
                    <StatusBadge label={t('admin.feeChargeRowNeedCheck')} tone="danger" />
                  );
                return (
                  <tr key={row.propertyId} className={adminTableRowClass}>
                    <td className={`${cellPad} text-left`}>
                      {prop ? (
                        <PropertyIdentityLink property={prop} module="capital" />
                      ) : (
                        `№ ${row.apartmentNumber}`
                      )}
                    </td>
                    <td className={cellCenter}>
                      {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                    </td>
                    <td className={`${cellPad} text-left whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                    <td className={moneyCell}>
                      {row.areaSqm == null ? '—' : row.areaSqm.toFixed(2)}
                    </td>
                    <td className={moneyCell}>
                      {row.appliedRate == null ? '—' : formatEur(row.appliedRate, locale)}
                    </td>
                    <td className={moneyCell}>
                      {row.amountEur == null ? '—' : formatEur(row.amountEur, locale)}
                      {row.state === 'preview' ? (
                        <span className="mt-0.5 block text-[10px] text-muted">
                          {t('admin.capitalChargePreview')}
                        </span>
                      ) : null}
                    </td>
                    <td className={cellCenter}>{stateBadge}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </AdminTableShell>
        <ul className="space-y-2 md:hidden">
          {chargeRegisterRows.map((row) => {
            const prop = properties.find((p) => p.id === row.propertyId);
            return (
              <li
                key={row.propertyId}
                className="rounded-[12px] border border-border bg-surface px-3 py-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {prop ? formatPropertyIdentity(prop, t) : `№ ${row.apartmentNumber}`}
                    </p>
                    <p className="whitespace-pre-line text-xs text-muted">
                      {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                      {row.ownerName ? `\n${row.ownerName}` : ''}
                    </p>
                  </div>
                  <StatusBadge
                    label={
                      row.state === 'opening'
                        ? t('admin.kindOpeningObligation')
                        : row.state === 'charged'
                          ? t('admin.feeStatusCharged')
                          : row.state === 'preview'
                            ? t('admin.feeStatusNotCharged')
                            : t('admin.feeChargeRowNeedCheck')
                    }
                    tone={
                      row.state === 'charged' || row.state === 'opening'
                        ? 'success'
                        : row.state === 'preview'
                          ? 'warning'
                          : 'danger'
                    }
                  />
                </div>
                <p className="mt-2 text-sm tabular-nums whitespace-nowrap">
                  {row.amountEur == null ? '—' : formatEur(row.amountEur, locale)}
                  {existingById.has(row.propertyId) ? null : (
                    <span className="ml-1 text-xs text-muted">
                      ({t('admin.capitalChargePreview')})
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  function renderCharges() {
    const ctx = ctxForYear;
    const existing = ctx ? ctx.apartmentsCharged + ctx.apartmentsOpening : 0;
    const remaining = ctx?.apartmentsRemaining ?? chargePreviewCount;
    const noticeKey = capitalChargeStateNoticeKey(chargeState);
    const paramLabel = 'text-xs font-medium text-muted';
    const valueStrong =
      'whitespace-nowrap text-base font-semibold tabular-nums leading-tight text-foreground';
    const divider = (
      <div className="hidden w-px shrink-0 self-stretch bg-border lg:block" aria-hidden />
    );
    const skel = <div className="h-5 w-20 animate-pulse rounded bg-border/70" aria-hidden />;
    const statPill = (label: string, n: string, accent: boolean) => (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
          accent
            ? 'bg-accent text-white'
            : 'border border-border bg-surface-secondary text-secondary'
        }`}
      >
        {label} {n}
      </span>
    );
    const rateLabel =
      tariffAmount == null
        ? null
        : tariffRateNatural != null &&
            tariffRateLegal != null &&
            Math.abs(tariffRateNatural - tariffRateLegal) > 0.0001
          ? `${t('admin.capitalTariffNatural')}: ${formatEur(tariffRateNatural, locale)} · ${t('admin.capitalTariffLegal')}: ${formatEur(tariffRateLegal, locale)}`
          : formatEur(tariffAmount, locale);

    return (
      <div className="space-y-4">
        {launch?.hasLaunchYear && launchYear != null ? (
          <AdminInlineAlert tone="info">{t('admin.capitalLaunchNotice', launchTokens)}</AdminInlineAlert>
        ) : null}

        <div className={`${adminCardClass} p-5 md:p-6`}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-0">
            <div className="min-w-0 shrink-0 lg:pr-4">
              <p className={paramLabel}>{t('admin.sfYear')}</p>
              <select
                value={chargeYear}
                onChange={(e) => {
                  setChargeYearTouched(true);
                  setChargeYear(Number(e.target.value));
                  setBulkResult(null);
                  setError(null);
                }}
                className={`mt-2 h-10 min-h-10 w-[5.75rem] py-0 ${fieldClass}`}
              >
                {yearChoices.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            {divider}

            <div className="min-w-0 flex-1 lg:px-4">
              <p className={paramLabel}>{t('admin.capitalRateReadonly')}</p>
              <div className="mt-2 space-y-1">
                {tariffLoading || yearCtxLoading ? (
                  skel
                ) : rateLabel == null ? (
                  <>
                    <p className={valueStrong}>—</p>
                    <p className="text-xs text-muted">{t('admin.capitalNoTariff')}</p>
                  </>
                ) : (
                  <>
                    <p className={valueStrong}>{rateLabel}</p>
                    <p className="text-xs text-muted">
                      {t('admin.perSqmYear')}
                      {tariffValidFrom
                        ? ` · ${t('admin.validFrom')} ${formatOwnerDate(tariffValidFrom, locale)}`
                        : null}
                    </p>
                  </>
                )}
              </div>
            </div>

            {divider}

            <div className="flex shrink-0 items-start lg:pl-4">
              {onOpenTariffs ? (
                <AdminSecondaryButton
                  type="button"
                  className="h-10 min-h-10 py-0"
                  onClick={() => onOpenTariffs({ year: chargeYear, focus: 'rate' })}
                >
                  {t('admin.capitalEditInTariffs')}
                </AdminSecondaryButton>
              ) : null}
            </div>
          </div>

          {chargeState === 'launch_blocked' ? (
            <div className="mt-4" data-capital-charge-state="launch_blocked">
              <AdminInlineAlert tone="warning">
                {t('admin.capitalLaunchBlocked', launchTokens)}
              </AdminInlineAlert>
            </div>
          ) : null}
          {chargeState === 'calc_impossible' ? (
            <div className="mt-4" data-capital-charge-state="calc_impossible">
              <AdminInlineAlert tone="warning">
                {t(noticeKey ?? 'admin.capitalChargeImpossible')}
              </AdminInlineAlert>
            </div>
          ) : null}
          {chargeState === 'all_charged' ? (
            <div className="mt-4" data-capital-charge-state="all_charged">
              <AdminInlineAlert tone="info">
                {t(noticeKey ?? 'admin.capitalChargeAllCharged')}
              </AdminInlineAlert>
            </div>
          ) : null}

          <div className="mt-4 border-t border-border pt-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-0">
              <div className="min-w-0 flex-1 lg:pr-4">
                <p className={paramLabel}>{t('admin.feeChargeCheckResult')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {statPill(
                    t('admin.feeChargeStatNewShort'),
                    yearCtxLoading ? '…' : String(remaining),
                    !yearCtxLoading && remaining > 0,
                  )}
                  {statPill(
                    t('admin.feeChargeStatExistingShort'),
                    yearCtxLoading ? '…' : String(existing),
                    false,
                  )}
                  {statPill(
                    t('admin.feeChargeStatNeedCheckShort'),
                    String(chargeNeedDataCount),
                    false,
                  )}
                </div>
              </div>

              <div className="hidden w-px shrink-0 self-stretch bg-border lg:block" aria-hidden />

              <div className="flex w-full min-w-0 flex-col gap-2 lg:w-auto lg:shrink-0 lg:pl-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                  <div className="min-w-0">
                    <p className={paramLabel}>{t('admin.feeChargeToPostLabel')}</p>
                    <p className={`mt-2 ${valueStrong}`}>
                      {yearCtxLoading || tariffLoading
                        ? '…'
                        : chargeState === 'launch_blocked' || chargePreviewSum <= 0
                          ? '—'
                          : formatEur(chargePreviewSum, locale)}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {t('admin.feeChargeForApts', {
                        n: yearCtxLoading ? '…' : String(chargePreviewCount),
                      })}
                    </p>
                  </div>
                  <AdminPrimaryButton
                    type="button"
                    className="inline-flex w-full shrink-0 sm:w-auto"
                    disabled={!bulkEnabled}
                    onClick={() => void handleBulkCharge()}
                  >
                    {bulkBusy ? t('common.saving') : t('admin.capitalChargeAll')}
                  </AdminPrimaryButton>
                </div>
                {bulkResult ? <p className="text-xs text-secondary">{bulkResult}</p> : null}
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-surface-secondary px-3 py-2 text-xs text-secondary">
            {t('admin.feeChargeKeepExisting')}
          </div>
        </div>

        {renderChargesRegister()}
      </div>
    );
  }

  function renderPayModal() {
    const payPopupProperty =
      payPopupId === '' ? null : properties.find((p) => p.id === payPopupId) ?? null;
    const payBalance =
      payPopupId === '' ? emptyBalance() : balances.get(Number(payPopupId)) ?? emptyBalance();
    return (
      <AdminModal
        open={payPopupId !== ''}
        size="lg"
        title={t('admin.recordPayment')}
        titleMeta={
          payPopupProperty ? (
            <span>
              {formatPropertyIdentity(payPopupProperty, t)}
              {' · '}
              {t('admin.capital')}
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
          {error ? (
            <AdminInlineAlert tone="danger" onDismiss={() => setError(null)}>
              {error}
            </AdminInlineAlert>
          ) : null}
          {success && lastPayAmountLabel ? (
            <AdminInlineAlert tone="success" onDismiss={() => setSuccess(null)}>
              {success}
            </AdminInlineAlert>
          ) : null}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">{t('admin.utilFinApartment')}</dt>
            <dd>
              {payPopupProperty ? formatPropertyIdentity(payPopupProperty, t) : '—'}
              {payPopupProperty?.owner_name ? ` — ${payPopupProperty.owner_name}` : ''}
            </dd>
            <dt className="text-muted">{t('admin.utilFinService')}</dt>
            <dd>{t('admin.capital')}</dd>
            <dt className="text-muted">{t('admin.utilFinColBalance')}</dt>
            <dd className="tabular-nums">{formatEur(payBalance.balance_eur, locale)}</dd>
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
          {canSee ? (
            <form onSubmit={handlePay} className="space-y-3">
              <label className="block text-sm text-secondary">
                {t('admin.amount')}
                <input
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className={`mt-1 block w-full ${fieldClass}`}
                  inputMode="decimal"
                />
              </label>
              <label className="block text-sm text-secondary">
                {t('admin.note')}
                <input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className={`mt-1 block w-full ${fieldClass}`}
                />
              </label>
              <PaymentReceiptPayFields
                values={payReceiptFields}
                onChange={setPayReceiptFields}
                fieldClass={fieldClass}
                defaultPayerHint={payPopupProperty?.owner_name ?? undefined}
                depositPay={{
                  supabase,
                  propertyId: payPopupId === '' ? '' : Number(payPopupId),
                  amount: payAmount,
                  onAmountChange: setPayAmount,
                }}
              />
              <AdminPrimaryButton type="submit" disabled={payBusy || payPopupId === ''}>
                {payBusy ? t('receipt.forming') : t('admin.recordPayment')}
              </AdminPrimaryButton>
            </form>
          ) : (
            <AdminInlineAlert tone="warning">{t('admin.capitalNoAccess')}</AdminInlineAlert>
          )}
        </div>
      </AdminModal>
    );
  }

  // ----- payments register -----
  function renderPayments() {
    return (
      <div className="space-y-4">
        {renderPaymentsRegister()}
        {renderPayModal()}
      </div>
    );
  }

  function renderHistory() {
    return (
      <AdminCapitalHistoryWorkplace
        supabase={supabase}
        properties={properties}
        canOperate={canSee}
        onFillUk={goFillUk}
      />
    );
  }  // ----- apartment card -----
  function renderCard() {
    const aptTone = balanceTone(balance.balance_eur);
    const aptStatus =
      aptTone === 'debt' ? t('admin.balDebt') : aptTone === 'over' ? t('admin.balOver') : t('admin.balSettled');
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <AdminSecondaryButton type="button" onClick={backToRegister}>
            {t('admin.capitalBackToRegister')}
          </AdminSecondaryButton>
          <p className="text-sm text-secondary">
            {selected ? (
              <PropertyIdentityLink property={selected} module="capital" showOpenAction />
            ) : (
              '—'
            )}
            {selected?.owner_name ? ` — ${selected.owner_name}` : ''}
          </p>
        </div>

        {alerts}

        {openingPending ? (
          <div className={cardClass} data-capital-repair-opening-pending="1">
            <AdminInlineAlert tone="warning">
              {t('admin.openingStatus_needs_initial_capital_repair')}
            </AdminInlineAlert>
            {!openingFormOpen ? (
              <div className="mt-3">
                <AdminPrimaryButton
                  type="button"
                  disabled={!canSee}
                  onClick={() => setOpeningFormOpen(true)}
                  data-testid="cr-enter-opening"
                >
                  {t('admin.capitalEnterOpeningBalance')}
                </AdminPrimaryButton>
              </div>
            ) : (
              <form
                className="mt-4 space-y-3"
                onSubmit={(e) => {
                  void handleConfirmCapitalRepairOpening(e);
                }}
              >
                <p className="text-sm font-medium text-foreground">{t('admin.feeOpeningConfirmTitle')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="block text-xs text-secondary">
                    {t('admin.firstRunCrAutoYearLabel')}
                    <p className="mt-1 text-sm font-medium text-foreground" data-testid="cr-opening-year">
                      {openingYear || (launchYear != null ? String(launchYear) : '—')}
                    </p>
                    <span className="mt-1 block text-[11px] text-muted">
                      {t('admin.firstRunCrAutoYearHint')}
                    </span>
                  </div>
                  <label className="block text-xs text-secondary sm:col-span-2">
                    {t('admin.firstRunSfColAmount')}
                    <input
                      className={`mt-1 ${fieldClass}`}
                      type="text"
                      inputMode="decimal"
                      value={openingSignedAmount}
                      onChange={(ev) => setOpeningSignedAmount(ev.target.value)}
                      placeholder="70,70 / -50,00 / 0"
                      required
                      data-testid="cr-opening-amount"
                    />
                    <span className="mt-1 block text-[11px] text-muted">
                      {t('admin.firstRunCrImportColumnsHint')}
                    </span>
                  </label>
                </div>
                <AdminPrimaryButton type="submit" disabled={openingConfirmBusy || !canSee}>
                  {openingConfirmBusy ? t('common.saving') : t('admin.feeOpeningConfirmSubmit')}
                </AdminPrimaryButton>
              </form>
            )}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <AdminMetricCard
            label={t('admin.capitalYearCharge', { year: String(chargeYear) })}
            value={cardLoading ? t('common.loading') : formatEur(cardYearCharge, locale)}
            secondary={t('admin.capitalYearChargeHint')}
          />
          <AdminMetricCard
            label={t('admin.capitalTotalBalance')}
            value={cardLoading ? t('common.loading') : formatEur(cardDebt || cardOverpay, locale)}
            secondary={aptStatus}
            alert={aptTone === 'debt'}
          />
          <AdminMetricCard
            label={t('admin.capitalCashReceipts')}
            value={cardLoading || aptReceipts == null ? t('common.loading') : formatEur(cardCashReceipts, locale)}
            secondary={t('admin.capitalCashReceiptsHint')}
          />
        </div>

        {/* Outstanding breakdown: year lines vs total */}
        <div className={cardClass} data-capital-breakdown="1">
          <p className={labelClass}>{t('admin.capitalOutstandingBreakdown')}</p>
          <dl className="mt-3 grid gap-2 text-sm">
            {cardLoading && cardYearBreakdown.length === 0 ? (
              <p className="text-muted">{t('common.loading')}</p>
            ) : (
              <>
                {cardYearBreakdown.map((line) => (
                  <div key={`${line.kind}-${line.year}`} className="flex justify-between gap-3">
                    <dt
                      className={`text-secondary ${
                        line.kind === 'charge' && line.year === chargeYear ? 'font-medium text-foreground' : ''
                      }`}
                    >
                      {line.kind === 'opening'
                        ? t('admin.capitalOpeningDebtYear', { year: String(line.year) })
                        : t('admin.capitalYearCharge', { year: String(line.year) })}
                    </dt>
                    <dd
                      className="font-medium tabular-nums"
                      data-breakdown={line.kind === 'opening' ? 'opening' : `year-${line.year}`}
                    >
                      {formatEur(line.amountEur, locale)}
                    </dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-border pt-2">
                  <dt className="font-semibold text-foreground">{t('admin.capitalTotalBalance')}</dt>
                  <dd
                    className={`text-base font-semibold tabular-nums ${cardDebt > 0 ? 'text-danger' : ''}`}
                    data-breakdown="total"
                  >
                    {formatEur(cardDebt || cardOverpay, locale)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 text-xs">
                  <dt className="text-muted">{t('admin.capitalCashReceipts')}</dt>
                  <dd className="tabular-nums" data-breakdown="cash">
                    {formatEur(cardCashReceipts, locale)}
                  </dd>
                </div>
                {cardOpeningCredit > 0 || cardOverpay > 0 ? (
                  <div className="flex justify-between gap-3 text-xs">
                    <dt className="text-muted">{t('admin.capitalOverpayCredit')}</dt>
                    <dd className="tabular-nums text-success" data-breakdown="overpay">
                      {formatEur(Math.max(cardOpeningCredit, cardOverpay), locale)}
                    </dd>
                  </div>
                ) : null}
              </>
            )}
          </dl>
          <div className="mt-4">
            <RegisterPaymentIconButton
              disabled={payBusy}
              busy={payBusy}
              onClick={() => {
                setPayOpen((open) => {
                  const next = !open;
                  if (next && !payAmount && balance.balance_eur > 0) {
                    setPayAmount(balance.balance_eur.toFixed(2));
                  }
                  return next;
                });
              }}
            />
          </div>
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
          {payOpen ? (
            <form onSubmit={handlePay} className="mt-4 space-y-3 border-t border-border pt-4">
              <p className="text-sm text-secondary">{t('admin.capitalCardPayLead')}</p>
              <input
                className={fieldClass}
                type="number"
                min="0.01"
                step="0.01"
                placeholder={t('admin.amountEur')}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                required
                disabled={payBusy}
              />
              <input
                className={fieldClass}
                placeholder={t('admin.noteOptional')}
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                disabled={payBusy}
              />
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
          ) : null}
        </div>

        {/* Secondary: charge this apartment */}
        <div className={cardClass}>
          <p className={labelClass}>{t('admin.capitalChargeOneTitle')}</p>
          <p className="mt-2 text-sm text-secondary">{t('admin.capitalChargeOneHint')}</p>
          <label className="mt-3 grid gap-1 text-sm text-secondary">
            {t('admin.sfYear')}
            <select
              value={chargeYear}
              onChange={(e) => {
                setChargeYearTouched(true);
                setChargeYear(Number(e.target.value));
                setSuccess(null);
                setError(null);
              }}
              className={`block w-32 ${fieldClass}`}
            >
              {yearChoices.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-3 rounded-lg border border-border bg-surface-secondary/40 px-3 py-2">
            <p className="text-xs text-muted">{t('admin.capitalChargePreview')}</p>
            {launchBlockedSelected ? (
              <p className="mt-1 text-sm text-warning">{t('admin.capitalLaunchBlocked', launchTokens)}</p>
            ) : chargePreviewLoading || tariffLoading ? (
              <p className="mt-1 text-sm text-secondary">{t('common.loading')}</p>
            ) : chargePreview ? (
              <>
                <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
                  {t('admin.capitalChargePreviewLine', {
                    area: String(chargePreview.area_sqm),
                    rate: chargePreview.rate_eur_per_sqm_year.toFixed(2),
                    amount: formatEur(chargePreview.amount_eur, locale),
                  })}
                </p>
                <p className="mt-1 text-xs text-secondary">
                  {t('admin.capitalChargePreviewSubject', {
                    subject:
                      chargePreview.subject_kind === 'legal'
                        ? t('admin.capitalTariffLegal')
                        : t('admin.capitalTariffNatural'),
                  })}
                  {' · '}
                  {t('admin.perSqmYear')}
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-danger">
                {chargePreviewError ?? t('admin.errCapitalTariff')}
              </p>
            )}
          </div>
          <AdminPrimaryButton
            type="button"
            className="mt-4"
            disabled={chargeBusy || launchBlockedSelected || !chargePreview || tariffAmount == null}
            onClick={() => void handleSingleCharge()}
          >
            {chargeBusy ? t('common.saving') : t('admin.capitalChargeOne')}
          </AdminPrimaryButton>

          <div className="mt-5 border-t border-border pt-4">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
              {t('admin.capitalCardCharges')}
            </p>
            {cardLoading && cardChargeRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
            ) : cardChargeRows.length === 0 ? (
              <div className="mt-3">
                <AdminEmptyState title={t('admin.capitalCardNoCharges')} />
              </div>
            ) : (
              <div className="mt-3">
                <AdminTableShell>
                  <table className="w-full min-w-[28rem] text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.date')}</th>
                        <th className={adminTableCellClass}>{t('admin.kind')}</th>
                        <th className={adminTableCellClass}>{t('admin.amount')}</th>
                        <th className={adminTableCellClass}>{t('admin.note')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cardChargeRows.map((row) => (
                        <tr key={row.id} className={adminTableRowClass}>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatOwnerDate(row.created_at)}
                          </td>
                          <td className={adminTableCellClass}>{t(capitalOpsHistoryTitleKey(row.kind))}</td>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatEur(Number(row.amount_eur), locale)}
                          </td>
                          <td className={`${adminTableCellClass} text-secondary`}>
                        {presentLedgerOperationNote({ kind: row.kind, note: row.note }, t)}
                      </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </AdminTableShell>
              </div>
            )}
          </div>
        </div>

        {/* Cash payments with receipts (opening settlements listed separately) */}
        <div className={cardClass}>
          <p className={labelClass}>{t('admin.capitalCashReceipts')}</p>
          <p className="mt-1 text-xs text-muted">{t('admin.capitalCashReceiptsHint')}</p>
          {cardLoading && cardPaymentRows.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
          ) : cardPaymentRows.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.capitalCardNoPayments')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[32rem] text-sm">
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
                    {cardPaymentRows.map((row) => (
                      <tr key={row.id} className={adminTableRowClass}>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatOwnerDate(row.created_at)}
                        </td>
                        <td className={adminTableCellClass}>{t(capitalOpsHistoryTitleKey(row.kind))}</td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatEur(Number(row.amount_eur), locale)}
                        </td>
                        <td className={`${adminTableCellClass} text-secondary`}>
                        {presentLedgerOperationNote({ kind: row.kind, note: row.note }, t)}
                      </td>
                        <td className={`${adminTableCellClass} align-top`}>
                          <LedgerPaymentReceiptCell
                            supabase={supabase}
                            module="capital_repair"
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
          )}
          {cardOpeningSettlements.length > 0 ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="text-xs text-muted">{t('admin.capitalOpeningSettlementHint')}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {cardOpeningSettlements.map((row) => (
                  <li key={row.id} className="flex justify-between gap-3">
                    <span className="text-secondary">
                      {formatOwnerDate(row.created_at)} · {t(capitalOpsHistoryTitleKey(row.kind))}
                    </span>
                    <span className="tabular-nums">{formatEur(Number(row.amount_eur), locale)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        {/* Full history */}
        <div className={cardClass}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className={labelClass}>{t('admin.capitalCardOpsHistory')}</p>
              <p className="mt-1 text-xs text-muted">{t('admin.capitalOpsHistoryHint')}</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-secondary">
                {t('admin.capitalLedgerFilter')}
                <select
                  className={`mt-1 block w-36 ${fieldClass}`}
                  value={ledgerKindFilter}
                  onChange={(e) => setLedgerKindFilter(e.target.value as CapitalLedgerKindFilter)}
                >
                  <option value="all">{t('admin.capitalFilterAll')}</option>
                  <option value="charge">{t('admin.kindCharge')}</option>
                  <option value="payment">{t('admin.kindPayment')}</option>
                  <option value="adjustment">{t('admin.capitalFilterAdj')}</option>
                </select>
              </label>
              <AdminSecondaryButton
                type="button"
                disabled={!ledgerFilterActive}
                onClick={() => setLedgerKindFilter('all')}
              >
                {t('admin.capitalFilterReset')}
              </AdminSecondaryButton>
            </div>
          </div>
          {ledger.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.noCapitalLedger')} />
            </div>
          ) : filteredLedger.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.capitalLedgerEmptyFilter')} />
            </div>
          ) : (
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
                    {filteredLedger.map((row) => (
                      <tr key={row.id} className={adminTableRowClass}>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatOwnerDate(row.created_at)}
                        </td>
                        <td className={adminTableCellClass}>{t(capitalOpsHistoryTitleKey(row.kind))}</td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatEur(Number(row.amount_eur), locale)}
                        </td>
                        <td className={`${adminTableCellClass} text-secondary`}>
                        {presentLedgerOperationNote({ kind: row.kind, note: row.note }, t)}
                      </td>
                        <td className={`${adminTableCellClass} align-top`}>
                          <LedgerPaymentReceiptCell
                            supabase={supabase}
                            module="capital_repair"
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
          )}
        </div>
      </div>
    );
  }

  const showCard =
    view === 'card' &&
    propertyId !== '' &&
    payPopupId === '' &&
    (financeOnly || panelTab === 'overview' || panelTab === 'payments');

  function renderActiveTab() {
    if (panelTab === 'overview') return renderOverview();
    if (panelTab === 'charges') return renderCharges();
    if (panelTab === 'payments') return renderPayments();
    return renderHistory();
  }

  if (financeOnly) {
    return (
      <div className="space-y-4">
        {dialog}
        {showCard ? (
          renderCard()
        ) : (
          <>
            {alerts}
            {renderPayments()}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {dialog}
      {tabBar}
      {panelTab !== 'charges' ? launchNotice : null}
      {showCard ? (
        renderCard()
      ) : (
        <>
          {alerts}
          {renderActiveTab()}
        </>
      )}
      {payPopupId !== '' && panelTab !== 'payments' ? renderPayModal() : null}
    </div>
  );
}
