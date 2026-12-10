'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FileText, Info } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { presentLedgerOperationNote } from '@/lib/financeLedgerPresent';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { readBulkAccrualSummary } from '@/lib/bulkAccrual';
import {
  annualSupportFee,
  canRecordSupportPayments,
  canReverseOrVoidSupportFees,
  supportPaymentIdempotencySignature,
  type SupportFeeEntry,
} from '@/lib/finance';
import {
  parseSupportFeeLaunchContext,
  parseSupportFeeYearChargeContext,
  supportFeeOpeningRemaining,
  supportFeeYearRemaining,
  isSupportFeeCreditOffsetKind,
  isSupportFeeLaunchYearBlocked,
  type SupportFeeLaunchContext,
  type SupportFeeYearChargeContext,
} from '@/lib/supportFeeLaunch';
import {
  canonicalSupportOutstanding,
  indexCanonicalSupportOutstanding,
  isActiveSupportAssessmentStatus,
} from '@/lib/supportFeeBalance';
import {
  formatEurAmount,
  formatSofiaDate,
  sofiaCalendarYear,
  type SupportFeeAssessment,
} from '@/lib/supportFeeAnnual';
import { formatMoneyNumber } from '@/lib/utilities';
import {
  meterKindFromSignedAmount,
  parseMeterOpeningAmount,
} from '@/lib/moduleCore/adapters/metersOpening';
import {
  assertSupportFeeRestoreTargetMatch,
  assertSupportFeeVoidTargetMatch,
  assessRestoreSupportAssessmentEligibility,
  assessVoidSupportAssessmentEligibility,
  buildSupportFeeRestoreTarget,
  buildSupportFeeVoidTarget,
  isSupportPaymentReversible,
  supportLedgerKindLabelKey,
  type SupportFeeRestoreTarget,
  type SupportFeeVoidTarget,
} from '@/lib/supportFeeReversal';
import {
  EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  buildSupportFeeHistoryRows,
  buildSupportFeeOverviewRegisterRows,
  filterSupportFeeRegisterRows,
  formatSupportFeeSectionBlock,
  listSupportFeeSectionsFromProperties,
  readSupportFeeFiltersFromSearch,
  sortSupportFeeModuleRows,
  sortSupportFeeRegisterRows,
  sumSupportFeeYearCharged,
  supportFeeHistoryKindLabelKey,
  supportFeeRegisterFiltersActive,
  writeSupportFeeFiltersToParams,
  type SupportFeeRegisterFilters,
  type SupportFeeRegisterRowInput,
  type SupportFeeUrlFilterNs,
} from '@/lib/supportFeeRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  previewSupportFeePaymentAllocation,
  supportFeePenaltyCancelLabelPct,
} from '@/lib/supportFeePaymentPreview';
import {
  assessWaiveLateIncreaseEligibility,
  validateWaiveLateIncreaseReason,
} from '@/lib/supportFeePenalty';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminMetricCard,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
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
import { AdminSupportFeeHistoryWorkplace } from '@/components/admin/AdminSupportFeeHistoryWorkplace';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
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
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { PropertyIdentityLink } from '@/components/admin/PropertyIdentityLink';
import { pushApartmentCardOverlay } from '@/lib/apartmentCardNav';
import { AdminSupportFeePolicyEditor } from '@/components/admin/AdminSupportFeePolicyEditor';
import {
  SupportFeeIndividualTermsEditor,
  SupportFeePayCalcBlock,
  type SupportFeePayQuoteView,
} from '@/components/admin/SupportFeePayCalcBlock';
import { SupportFeePaymentFields } from '@/components/admin/SupportFeePaymentFields';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { canPublishSupportTariff } from '@/lib/tariffs';
import {
  decodeSupportFeeAdminTerms,
  encodeSupportFeeAdminTerms,
  supportFeeIsPreBillingYearStart,
  type SupportFeeAdminAdjustment,
  type SupportFeeAdminPercent,
  type SupportFeeSurchargeMode,
  type SupportFeeTermsMode,
} from '@/lib/supportFeeTerms';
import {
  isSupportFeePayEffectiveDateAllowed,
  sofiaCalendarYmd,
  supportFeePayEffectiveAtIso,
} from '@/lib/supportFeePayDate';

/** URL-routable tabs. `register` aliases `overview` for legacy deep links. `finance` is Финансы entry. */
export type SupportFeeWorkplaceTab =
  | 'overview'
  | 'terms'
  | 'charges'
  | 'payments'
  | 'history'
  | 'finance'
  | 'register';

export const SUPPORT_FEE_WORKPLACE_TABS: SupportFeeWorkplaceTab[] = [
  'overview',
  'terms',
  'charges',
  'payments',
  'history',
  'finance',
  'register',
];

const SUPPORT_FEE_PANEL_TABS: readonly SupportFeeWorkplaceTab[] = [
  'overview',
  'terms',
  'charges',
  'payments',
  'history',
];

export function parseSupportFeeWorkplaceTab(raw: string | null | undefined): SupportFeeWorkplaceTab {
  if (raw === 'register') return 'overview';
  if (raw === 'policy' || raw === 'annual_policy') return 'terms';
  if (SUPPORT_FEE_WORKPLACE_TABS.includes(raw as SupportFeeWorkplaceTab)) {
    return raw as SupportFeeWorkplaceTab;
  }
  return 'overview';
}

export function resolveSupportFeeDisplayTab(
  tab: SupportFeeWorkplaceTab,
): 'overview' | 'terms' | 'charges' | 'payments' | 'history' | 'finance' {
  if (tab === 'register') return 'overview';
  return tab;
}

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name: string | null;
  area_sqm?: number | null;
  overpayment?: number | null;
};

type AssessmentRow = SupportFeeAssessment & { opening_import?: boolean | null };

type PaymentAllocationRow = {
  assessment_id: string;
  ledger_entry_id: number | null;
  amount: number;
};

const fieldClass = adminFieldClass;
const cardClass = `${adminCardClass} p-4 md:p-5`;
const labelClass = 'text-[11px] font-medium uppercase tracking-[0.18em] text-muted';
const LEDGER_LIMIT = 1000;

const sofiaYmdFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Sofia',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function sofiaYmd(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return sofiaYmdFmt.format(d);
}

function goFillUk() {
  window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
}

async function loadPaymentAllocations(
  supabase: SupabaseClient<Database>,
  ledgerIds: number[],
): Promise<Map<number, PaymentAllocationRow[]>> {
  const map = new Map<number, PaymentAllocationRow[]>();
  const chunkSize = 100;
  for (let i = 0; i < ledgerIds.length; i += chunkSize) {
    const chunk = ledgerIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from('support_fee_allocations')
      .select('assessment_id, ledger_entry_id, amount')
      .eq('allocation_type', 'payment')
      .in('ledger_entry_id', chunk);
    if (error) continue;
    for (const row of (data ?? []) as PaymentAllocationRow[]) {
      if (row.ledger_entry_id == null) continue;
      const list = map.get(row.ledger_entry_id) ?? [];
      list.push(row);
      map.set(row.ledger_entry_id, list);
    }
  }
  return map;
}

export function AdminSupportFeeWorkplace({
  supabase,
  properties,
  staffRole,
  staffActive = true,
  supportFeeMissing = false,
  panel = 'all',
  tab: tabRaw,
  onTabChange,
  focusPropertyId,
  onPropertyChange,
  onOpenTariffs,
  onReload,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
  /** Used for annual-policy edit ACL (same gate as «Тарифы»). */
  staffActive?: boolean;
  supportFeeMissing?: boolean;
  /** finance = Финансы → Такса (payments only); all = economy chrome with tabs */
  panel?: 'finance' | 'all';
  tab?: string | null;
  onTabChange: (tab: SupportFeeWorkplaceTab) => void;
  focusPropertyId?: number | '';
  onPropertyChange?: (id: number | '') => void;
  /** Opens «Тарифы» for rate focus (policy lives on the terms tab inside this module). */
  onOpenTariffs: (opts?: { year?: number; focus?: 'policy' | 'rate' }) => void;
  /** Refresh page-level support-fee caches (debt, ledger) after a financial change. */
  onReload?: () => Promise<void> | void;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const parsedTab = parseSupportFeeWorkplaceTab(tabRaw);
  const tab = resolveSupportFeeDisplayTab(parsedTab);
  const financeOnly = panel === 'finance' || tab === 'finance';
  const urlFilterNs: SupportFeeUrlFilterNs = financeOnly ? 'ff' : 'sf';
  const canPay = canRecordSupportPayments(staffRole);
  const canReverse = canReverseOrVoidSupportFees(staffRole);
  const canEditPolicy = canPublishSupportTariff(staffRole, staffActive);
  /** Admin + accountant may apply per-apartment terms; annual policy publish stays admin-only. */
  const canEditTerms = staffActive === true && canRecordSupportPayments(staffRole);

  const [view, setView] = useState<'register' | 'card'>('register');
  const [propertyId, setPropertyId] = useState<number | ''>(
    focusPropertyId != null && focusPropertyId !== '' ? focusPropertyId : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [launch, setLaunch] = useState<SupportFeeLaunchContext | null>(null);
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [assessmentsLoading, setAssessmentsLoading] = useState(false);
  const [filters, setFilters] = useState<SupportFeeRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_SUPPORT_FEE_REGISTER_FILTERS;
    return readSupportFeeFiltersFromSearch(window.location.search, urlFilterNs);
  });
  /** Only push filter edits to the URL — never wipe return/deep-link q on remount. */
  const userFilterEditRef = useRef(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const urlFilterNsRef = useRef(urlFilterNs);
  urlFilterNsRef.current = urlFilterNs;

  // Switch economy ↔ finance filter namespaces without wiping the other.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setFilters(readSupportFeeFiltersFromSearch(window.location.search, urlFilterNs));
  }, [urlFilterNs]);

  // Re-hydrate after apartment-card «return» / Back-Forward (replaceState + soft nav).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      if (userFilterEditRef.current) return;
      const next = readSupportFeeFiltersFromSearch(window.location.search, urlFilterNsRef.current);
      setFilters((prev) =>
        prev.apartmentQuery === next.apartmentQuery &&
        prev.balance === next.balance &&
        prev.section === next.section &&
        prev.block === next.block &&
        prev.year === next.year &&
        prev.sort === next.sort
          ? prev
          : next,
      );
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncFromUrl();
    };
    window.addEventListener('popstate', syncFromUrl);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Keep register filters in the URL so apartment-card «return» restores them.
  useEffect(() => {
    if (!userFilterEditRef.current || typeof window === 'undefined') return;
    if (view !== 'register') return;
    if (tab !== 'overview' && tab !== 'payments' && tab !== 'finance' && tab !== 'charges') return;
    const params = new URLSearchParams(window.location.search);
    params.set('section', 'такса');
    writeSupportFeeFiltersToParams(params, filters, urlFilterNs);
    const qs = params.toString();
    const currentQs = window.location.search.replace(/^\?/, '');
    if (qs === currentQs) {
      userFilterEditRef.current = false;
      return;
    }
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(window.history.state, '', url);
    userFilterEditRef.current = false;
  }, [filters, tab, urlFilterNs, view]);

  // Pay popup from payments / finance register (does not switch section).
  const [payPopupId, setPayPopupId] = useState<number | ''>('');
  const payReturnFocusRef = useRef<HTMLElement | null>(null);

  // Charges tab
  const [chargeYear, setChargeYear] = useState<number>(sofiaCalendarYear() + 1);
  const [chargeYearTouched, setChargeYearTouched] = useState(false);
  const [yearCtx, setYearCtx] = useState<SupportFeeYearChargeContext | null>(null);
  const [yearCtxLoading, setYearCtxLoading] = useState(false);
  const [chargeBusy, setChargeBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);

  // Payments journal tab
  const [journalLedger, setJournalLedger] = useState<SupportFeeEntry[]>([]);
  const [journalAlloc, setJournalAlloc] = useState<Map<number, PaymentAllocationRow[]>>(new Map());
  const [journalLoading, setJournalLoading] = useState(false);
  const [journalFrom, setJournalFrom] = useState('');
  const [journalTo, setJournalTo] = useState('');
  const [journalProperty, setJournalProperty] = useState<number | ''>('');

  // Apartment card
  const [cardLedger, setCardLedger] = useState<SupportFeeEntry[]>([]);
  const [cardAlloc, setCardAlloc] = useState<Map<number, PaymentAllocationRow[]>>(new Map());
  const [cardLoading, setCardLoading] = useState(false);
  const [openingPending, setOpeningPending] = useState(false);
  const [openingFormOpen, setOpeningFormOpen] = useState(false);
  const [openingConfirmBusy, setOpeningConfirmBusy] = useState(false);
  const [openingYear, setOpeningYear] = useState('');
  const [openingSignedAmount, setOpeningSignedAmount] = useState('');
  const openingIdemRef = useRef(crypto.randomUUID());
  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payAmountDirty, setPayAmountDirty] = useState(false);
  const [payNote, setPayNote] = useState('');
  const [payEffectiveDate, setPayEffectiveDate] = useState(() => sofiaCalendarYmd());
  const [payQuote, setPayQuote] = useState<SupportFeePayQuoteView | null>(null);
  const [payQuoteFp, setPayQuoteFp] = useState<string | null>(null);
  const [payStaleArmed, setPayStaleArmed] = useState(false);
  const [payWaiveAssessmentId, setPayWaiveAssessmentId] = useState<string>('');
  const [payWaiveReason, setPayWaiveReason] = useState('');
  const [termsAssessmentId, setTermsAssessmentId] = useState<string>('');
  const [termsMode, setTermsMode] = useState<SupportFeeTermsMode>('policy');
  const [termsAdminAdjustment, setTermsAdminAdjustment] =
    useState<SupportFeeAdminAdjustment>('none');
  const [termsAdminPercent, setTermsAdminPercent] = useState<SupportFeeAdminPercent | 0>(0);
  const [termsReason, setTermsReason] = useState('');
  const [termsBusy, setTermsBusy] = useState(false);
  /** After «Применить» terms — offer Register payment → pay popup. */
  const [termsPayReadyId, setTermsPayReadyId] = useState<string>('');
  const [payReceiptFields, setPayReceiptFields] = useState<PaymentReceiptPayFieldValues>(emptyReceiptPayFields);
  const [waiveBusyId, setWaiveBusyId] = useState<string | null>(null);
  const [lastPayReceipt, setLastPayReceipt] = useState<PaymentReceiptRow | null>(null);
  const [lastPayAmountLabel, setLastPayAmountLabel] = useState<string | null>(null);
  const payKeyRef = useRef<{ key: string; sig: string } | null>(null);
  const [expandedAssessmentId, setExpandedAssessmentId] = useState<string | null>(null);

  // Void / restore (frozen targets captured at click time)
  const [voidTarget, setVoidTarget] = useState<SupportFeeVoidTarget | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidAptConfirm, setVoidAptConfirm] = useState('');
  const [voidConfirm, setVoidConfirm] = useState(false);
  const [voidBusy, setVoidBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SupportFeeRestoreTarget | null>(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [restoreAptConfirm, setRestoreAptConfirm] = useState('');
  const [restoreConfirm, setRestoreConfirm] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);

  // Reverse payment
  const [reverseLedgerId, setReverseLedgerId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseConfirm, setReverseConfirm] = useState(false);
  const [reverseBusy, setReverseBusy] = useState(false);
  const reverseKeyRef = useRef<{ key: string; ledgerId: number } | null>(null);

  /**
   * After «К реестру», ignore focusPropertyId until the next explicit openCard or until
   * the external focus clears — avoids a late URL `property=` replace reopening a card.
   */
  const preferRegisterRef = useRef(false);

  const selected = useMemo(
    () => (propertyId === '' ? null : properties.find((p) => p.id === propertyId) ?? null),
    [properties, propertyId],
  );
  const aptLabelOf = useCallback(
    (p: PropertyOption | null | undefined) => String(p?.apartment_number ?? '—'),
    [],
  );

  useEffect(() => {
    if (focusPropertyId == null || focusPropertyId === '') {
      preferRegisterRef.current = false;
      return;
    }
    if (preferRegisterRef.current) return;
    setPropertyId((current) => (current === focusPropertyId ? current : focusPropertyId));
    setView('card');
  }, [focusPropertyId]);

  const clearVoidPanel = useCallback(() => {
    setVoidTarget(null);
    setVoidReason('');
    setVoidAptConfirm('');
    setVoidConfirm(false);
  }, []);
  const clearRestorePanel = useCallback(() => {
    setRestoreTarget(null);
    setRestoreReason('');
    setRestoreAptConfirm('');
    setRestoreConfirm(false);
  }, []);
  const clearReversePanel = useCallback(() => {
    setReverseLedgerId(null);
    setReverseReason('');
    setReverseConfirm(false);
  }, []);

  const financeError = useCallback(
    (e: unknown) =>
      toUserFacingMessage(e, t, { context: 'finance', fallback: t('common.errFinance') }),
    [t],
  );

  // ---------- loaders ----------
  const loadLaunch = useCallback(async () => {
    const { data, error: rpcErr } = await supabase.rpc('support_fee_launch_context');
    if (rpcErr) return;
    setLaunch(parseSupportFeeLaunchContext(data));
  }, [supabase]);

  const loadAssessments = useCallback(async () => {
    setAssessmentsLoading(true);
    const { data, error: qErr } = await supabase.from('support_fee_assessments').select('*');
    setAssessmentsLoading(false);
    if (qErr) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      return;
    }
    setAssessments((data as AssessmentRow[]) ?? []);
  }, [supabase, t]);

  const loadYearCtx = useCallback(
    async (year: number) => {
      setYearCtxLoading(true);
      // Drop prior-year figures immediately so UI never presents them as current.
      setYearCtx(null);
      const { data, error: rpcErr } = await supabase.rpc('support_fee_year_charge_context', {
        p_billing_year: year,
      });
      setYearCtxLoading(false);
      if (rpcErr) {
        setYearCtx(null);
        setError(toUserFacingMessage(rpcErr, t, { context: 'load', fallback: t('common.errLoad') }));
        return;
      }
      setYearCtx(parseSupportFeeYearChargeContext(data));
    },
    [supabase, t],
  );

  const loadJournal = useCallback(async () => {
    setJournalLoading(true);
    let q = supabase
      .from('support_fee_ledger')
      .select('*')
      .in('kind', ['payment', 'payment_reversal'])
      .order('created_at', { ascending: false })
      .limit(LEDGER_LIMIT);
    if (journalProperty !== '') q = q.eq('property_id', Number(journalProperty));
    const { data, error: qErr } = await q;
    if (qErr) {
      setJournalLoading(false);
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setJournalLedger([]);
      return;
    }
    const rows = (data as SupportFeeEntry[]) ?? [];
    setJournalLedger(rows);
    setJournalAlloc(
      await loadPaymentAllocations(
        supabase,
        rows.filter((r) => r.kind === 'payment').map((r) => r.id),
      ),
    );
    setJournalLoading(false);
  }, [journalProperty, supabase, t]);

  const loadCard = useCallback(async () => {
    if (propertyId === '') return;
    setCardLoading(true);
    const pid = Number(propertyId);
    const [ledgerRes, pendingRes] = await Promise.all([
      supabase
        .from('support_fee_ledger')
        .select('*')
        .eq('property_id', pid)
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('support_fee_opening_pending' as never)
        .select('id, billing_year, payload, status')
        .eq('property_id', pid)
        .eq('status', 'needs_initial')
        .limit(1),
    ]);
    if (ledgerRes.error) {
      setCardLoading(false);
      setError(toUserFacingMessage(ledgerRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setCardLedger([]);
      setOpeningPending(false);
      return;
    }
    const rows = (ledgerRes.data as SupportFeeEntry[]) ?? [];
    setCardLedger(rows);
    setCardAlloc(
      await loadPaymentAllocations(
        supabase,
        rows.filter((r) => r.kind === 'payment').map((r) => r.id),
      ),
    );
    const pendingRows = Array.isArray(pendingRes.data) ? pendingRes.data : [];
    const hasPending = pendingRows.length > 0 && !pendingRes.error;
    setOpeningPending(hasPending);
    if (hasPending) {
      const prow = pendingRows[0] as {
        billing_year?: number | null;
        payload?: Record<string, unknown> | null;
      };
      setOpeningYear((prev) =>
        prev
          ? prev
          : prow.billing_year != null
            ? String(prow.billing_year)
            : launchYear != null
              ? String(launchYear)
              : '',
      );
      setOpeningSignedAmount('');
    } else {
      setOpeningFormOpen(false);
    }
    setCardLoading(false);
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void loadLaunch();
    void loadAssessments();
  }, [loadLaunch, loadAssessments]);

  // Default charge year: first allowed year (launch + 1) or next calendar year.
  useEffect(() => {
    if (chargeYearTouched || launch == null) return;
    setChargeYear(launch.minChargeYear ?? sofiaCalendarYear() + 1);
  }, [launch, chargeYearTouched]);

  useEffect(() => {
    if (tab === 'charges' || tab === 'overview') void loadYearCtx(chargeYear);
  }, [tab, chargeYear, loadYearCtx]);

  useEffect(() => {
    if (tab === 'payments' || financeOnly) void loadJournal();
  }, [tab, financeOnly, loadJournal]);

  useEffect(() => {
    if ((tab === 'overview' || tab === 'payments' || financeOnly) && view === 'card' && propertyId !== '') {
      void loadCard();
    }
  }, [tab, financeOnly, view, propertyId, loadCard]);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      loadAssessments(),
      loadLaunch(),
      tab === 'charges' || tab === 'overview' ? loadYearCtx(chargeYear) : Promise.resolve(),
      tab === 'payments' || financeOnly ? loadJournal() : Promise.resolve(),
      (tab === 'overview' || tab === 'payments' || financeOnly) && view === 'card' && propertyId !== ''
        ? loadCard()
        : Promise.resolve(),
    ]);
    await onReload?.();
  }, [
    chargeYear,
    financeOnly,
    loadAssessments,
    loadCard,
    loadJournal,
    loadLaunch,
    loadYearCtx,
    onReload,
    propertyId,
    tab,
    view,
  ]);

  // ---------- derived ----------
  const outstandingByProperty = useMemo(() => indexCanonicalSupportOutstanding(assessments), [assessments]);
  const totalOutstanding = useMemo(() => {
    let sum = 0;
    for (const p of properties) sum += outstandingByProperty.get(p.id) ?? 0;
    return Math.round(sum * 100) / 100;
  }, [outstandingByProperty, properties]);

  const filterYear = filters.year ?? chargeYear;

  const overviewRows = useMemo(() => {
    const built = buildSupportFeeOverviewRegisterRows(
      properties,
      assessments,
      outstandingByProperty,
      filterYear,
    );
    const input: SupportFeeRegisterRowInput[] = built.map((r) => ({
      propertyId: r.propertyId,
      apartmentNumber: r.apartmentNumber,
      ownerName: r.ownerName,
      sectionCode: r.sectionCode,
      blockCode: r.blockCode,
      overpayment: r.overpayment,
      outstanding: r.balanceEur,
      assessment: { status: r.status === 'debt' ? 'open' : 'paid', remaining_due: r.balanceEur },
    }));
    const filteredIds = new Set(
      filterSupportFeeRegisterRows(input, { ...filters, pricing: 'all', status: 'all' }).map(
        (r) => r.propertyId,
      ),
    );
    return sortSupportFeeModuleRows(
      built.filter((r) => filteredIds.has(r.propertyId)),
      filters.sort,
    );
  }, [assessments, filterYear, filters, outstandingByProperty, properties]);

  const yearChargedTotal = useMemo(
    () => sumSupportFeeYearCharged(assessments, filterYear),
    [assessments, filterYear],
  );

  const filtersActive = supportFeeRegisterFiltersActive(filters);
  const sectionOptions = useMemo(
    () => listSupportFeeSectionsFromProperties(properties),
    [properties],
  );
  const blockOptions = useMemo(
    () => listBlocksFromProperties(properties, filters.section),
    [filters.section, properties],
  );

  const launchYear = launch?.launchYear ?? null;
  const minChargeYear = launch?.minChargeYear ?? null;

  const yearChoices = useMemo(() => {
    const set = new Set<number>([sofiaCalendarYear(), sofiaCalendarYear() + 1, chargeYear]);
    if (launchYear != null) set.add(launchYear);
    if (minChargeYear != null) {
      set.add(minChargeYear);
      set.add(minChargeYear + 1);
    }
    return [...set].filter((y) => y >= 2000 && y <= 2100).sort((a, b) => a - b);
  }, [chargeYear, launchYear, minChargeYear]);

  const launchYearBlocksSelected = isSupportFeeLaunchYearBlocked(chargeYear, launchYear);

  /** Preview for NEW charges only (existing assessments skipped; missing base → need check). */
  const chargeYearStats = useMemo(() => {
    const rate = yearCtx?.rateEurPerSqmYear ?? null;
    let existing = 0;
    let readyNew = 0;
    let needCheck = 0;
    let previewSum = 0;
    for (const p of properties) {
      const hasExisting = assessments.some(
        (a) =>
          a.property_id === p.id &&
          Number(a.billing_year) === chargeYear &&
          isActiveSupportAssessmentStatus(a.status),
      );
      if (hasExisting) {
        existing += 1;
        continue;
      }
      if (launchYearBlocksSelected || yearCtx?.blocked) {
        needCheck += 1;
        continue;
      }
      if (rate == null) {
        needCheck += 1;
        continue;
      }
      const area =
        p.area_sqm != null && Number.isFinite(Number(p.area_sqm)) ? Number(p.area_sqm) : null;
      if (area == null || !(area > 0)) {
        needCheck += 1;
        continue;
      }
      const amt = annualSupportFee(area, rate);
      if (amt == null || !(amt > 0)) {
        needCheck += 1;
        continue;
      }
      readyNew += 1;
      previewSum += amt;
    }
    return {
      existing,
      readyNew,
      needCheck,
      previewSum: Math.round(previewSum * 100) / 100,
    };
  }, [assessments, chargeYear, launchYearBlocksSelected, properties, yearCtx]);

  const chargePreviewSum = yearCtxLoading ? null : chargeYearStats.previewSum;

  const launchTokens = useMemo(
    () => ({
      launch: String(launchYear ?? ''),
      next: String(minChargeYear ?? (launchYear != null ? launchYear + 1 : '')),
    }),
    [launchYear, minChargeYear],
  );

  // ---------- navigation ----------
  function openCard(id: number) {
    preferRegisterRef.current = false;
    setPropertyId(id);
    onPropertyChange?.(id);
    setView('card');
    setSuccess(null);
    setError(null);
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    setPayOpen(false);
    setPayAmount('');
    setPayNote('');
    setExpandedAssessmentId(null);
    clearVoidPanel();
    clearRestorePanel();
    clearReversePanel();
    payKeyRef.current = null;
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
    clearVoidPanel();
    clearRestorePanel();
    clearReversePanel();
    void loadAssessments();
  }

  function handleTab(id: string) {
    const next = parseSupportFeeWorkplaceTab(id);
    if (view === 'card' || propertyId !== '') backToRegister();
    setPayPopupId('');
    setError(null);
    setSuccess(null);
    onTabChange(next === 'register' ? 'overview' : next);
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
    // Keep just-applied terms so the pay popup opens on the updated quote.
    if (!termsPayReadyId) {
      setTermsAssessmentId('');
      setTermsReason('');
      setTermsMode('policy');
      setTermsAdminAdjustment('none');
      setTermsAdminPercent(0);
    }
    setPayOpen(true);
    setPayEffectiveDate(sofiaCalendarYmd());
    setPayAmountDirty(false);
    setPayAmount('');
    setPayQuote(null);
    setPayQuoteFp(null);
    setPayStaleArmed(false);
    setPayNote('');
    clearVoidPanel();
    clearRestorePanel();
    clearReversePanel();
    payKeyRef.current = null;
    void loadCardForProperty(id);
  }

  async function loadCardForProperty(pid: number) {
    setCardLoading(true);
    const [ledgerRes] = await Promise.all([
      supabase
        .from('support_fee_ledger')
        .select('*')
        .eq('property_id', pid)
        .order('created_at', { ascending: false })
        .limit(300),
    ]);
    if (ledgerRes.error) {
      setCardLoading(false);
      return;
    }
    const rows = (ledgerRes.data as SupportFeeEntry[]) ?? [];
    setCardLedger(rows);
    setCardAlloc(
      await loadPaymentAllocations(
        supabase,
        rows.filter((r) => r.kind === 'payment').map((r) => r.id),
      ),
    );
    setCardLoading(false);
  }

  async function closePayPopup() {
    setPayPopupId('');
    setPayOpen(false);
    setPayAmount('');
    setPayNote('');
    preferRegisterRef.current = true;
    setPropertyId('');
    onPropertyChange?.('');
    await loadAssessments();
    requestAnimationFrame(() => payReturnFocusRef.current?.focus?.());
  }

  // ---------- bulk charge ----------
  const chargeBlockedReason = useMemo(() => {
    if (!canPay) return t('admin.feePayWho');
    if (supportFeeMissing) return t('admin.feeMissingTables');
    if (launchYearBlocksSelected || yearCtx?.blocked) {
      return t('admin.feeLaunchBlocked', launchTokens);
    }
    if (yearCtxLoading) return null;
    if (yearCtx == null) return t('admin.feeChargeCtxLoadError');
    if (yearCtx.rateEurPerSqmYear == null) return t('admin.feeTariffNotConfigured');
    if (chargeYearStats.readyNew <= 0) {
      if (chargeYearStats.needCheck > 0) return t('admin.feeChargeNeedDataBlock');
      return t('admin.feeNothingToCharge');
    }
    return null;
  }, [
    canPay,
    chargeYearStats.needCheck,
    chargeYearStats.readyNew,
    launchTokens,
    launchYearBlocksSelected,
    supportFeeMissing,
    t,
    yearCtx,
    yearCtxLoading,
  ]);

  async function handleBulkCharge() {
    if (!yearCtx || chargeBlockedReason || chargeBusy) return;
    if (chargeYearStats.readyNew <= 0 || chargeYearStats.previewSum <= 0) return;
    const existing = yearCtx.apartmentsCharged + yearCtx.apartmentsOpening;
    const amountLabel = formatEurAmount(chargeYearStats.previewSum, locale);
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('confirm.bulkSupport', {
        year: String(chargeYear),
        total: String(yearCtx.apartmentsTotal),
        existing: String(existing),
        will: String(chargeYearStats.readyNew),
        amount: amountLabel,
      }),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'default',
    });
    if (!ok) return;
    setChargeBusy(true);
    setError(null);
    setBulkResult(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('charge_support_fee_bulk', {
        p_period: String(chargeYear),
      });
      if (rpcErr) throw rpcErr;
      const raw = (Array.isArray(data) ? data[0] : data) as { reason?: string } | null;
      if (raw?.reason === 'launch_year_blocks_charge') {
        setError(t('admin.feeLaunchBlocked', launchTokens));
        return;
      }
      const summary = readBulkAccrualSummary(data);
      if (!summary) {
        setError(t('admin.errGeneric'));
        return;
      }
      // Charge path must not reprice; ignore legacy repriced counter if a stale DB returns it.
      const base = t('admin.bulkResult', { created: summary.created, skipped: summary.skipped_existing });
      setBulkResult(
        summary.not_applied > 0
          ? `${base} ${t('admin.bulkNotApplied', { n: summary.not_applied })}`
          : base,
      );
      await reloadAll();
    } catch (e: unknown) {
      const msg =
        e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message ?? '') : '';
      if (/could not find the function/i.test(msg)) setError(t('admin.bulkUnavailable'));
      else setError(msg ? financeError(e) : t('admin.errGeneric'));
    } finally {
      setChargeBusy(false);
    }
  }

  // ---------- payment ----------
  async function handleCancelPenalty(a: AssessmentRow) {
    if (!canReverse || waiveBusyId) return;
    const pct = supportFeePenaltyCancelLabelPct(a.increase_percent);
    const elig = assessWaiveLateIncreaseEligibility({
      status: a.status,
      pricingRule: a.pricing_rule,
      increasePercent: a.increase_percent,
      baseAmount: a.base_amount,
      lateAmount: a.late_amount,
      remainingDue: a.remaining_due,
      alreadyWaived: Boolean(a.penalty_waived_at),
    });
    if (!elig.ok) {
      setError(t('admin.sfErrWaiveNotEligible'));
      return;
    }
    const reason = window.prompt(
      t('admin.sfCancelPenaltyPrompt', {
        year: String(a.billing_year),
        amount: formatEurAmount(elig.waiveAmount, locale),
        remaining: formatEurAmount(Math.max(0, Number(a.remaining_due) - elig.waiveAmount), locale),
        pct: String(pct),
      }),
    );
    if (reason == null) return;
    if (!validateWaiveLateIncreaseReason(reason)) {
      setError(t('admin.errReverseReasonRequired'));
      return;
    }
    setWaiveBusyId(a.id);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('waive_support_fee_late_increase', {
        p_assessment_id: a.id,
        p_reason: reason.trim(),
        p_idempotency_key: crypto.randomUUID(),
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.sfCancelPenaltyOk', { pct: String(pct) }));
      await reloadAll();
    } catch (err: unknown) {
      setError(financeError(err));
    } finally {
      setWaiveBusyId(null);
    }
  }

  async function handleConfirmSupportFeeOpening(e: React.FormEvent) {
    e.preventDefault();
    if (!canPay || propertyId === '' || openingConfirmBusy || !openingPending) return;
    const year =
      Number(openingYear) ||
      (launchYear != null ? Number(launchYear) : NaN);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      setError(t('admin.importIssue_billing_year_invalid'));
      return;
    }
    const parsed = parseMeterOpeningAmount(openingSignedAmount);
    if (!parsed.ok) {
      setError(
        t(
          parsed.reason === 'hyphen'
            ? 'admin.importIssue_opening_balance_eur_hyphen'
            : 'admin.importIssue_opening_balance_eur_invalid',
        ),
      );
      return;
    }
    if (parsed.value == null) {
      setError(t('admin.importIssue_opening_balance_eur_required'));
      return;
    }
    const kind = meterKindFromSignedAmount(parsed.value);
    const abs = Math.abs(parsed.value);
    let assessed = 0;
    const paid = 0;
    let remaining = 0;
    let over = 0;
    if (kind === 'debt') {
      assessed = abs;
      remaining = abs;
    } else if (kind === 'overpayment') {
      over = abs;
    }
    setOpeningConfirmBusy(true);
    setError(null);
    setSuccess(null);
    const { data, error: rpcErr } = await supabase.rpc('admin_confirm_support_fee_opening' as never, {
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
      if (/conflict:existing_obligation|conflict:existing_charge|conflict:existing_opening/i.test(msg)) {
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

  async function handleSaveTerms(assessmentId?: string) {
    const aid = (assessmentId ?? termsAssessmentId).trim();
    if (!canEditTerms || termsBusy || !aid) return;
    setTermsBusy(true);
    setError(null);
    setSuccess(null);
    setTermsAssessmentId(aid);
    try {
      const encoded = encodeSupportFeeAdminTerms({
        mode: termsMode,
        adjustment: termsAdminAdjustment,
        percent: termsAdminPercent,
      });
      const { error: rpcErr } = await supabase.rpc('set_support_fee_assessment_terms', {
        p_assessment_id: aid,
        p_surcharge_mode: encoded.surchargeMode,
        p_individual_discount_percent: encoded.individualDiscountPercent,
        p_individual_surcharge_percent: encoded.individualSurchargePercent,
        p_reason: termsReason.trim(),
        p_idempotency_key: crypto.randomUUID(),
      });
      if (rpcErr) {
        setError(toUserFacingMessage(rpcErr, t, { fallback: t('admin.sfTermsSaveFailed') }));
        return;
      }
      // Keep the pay modal open: patch local assessment + refresh quote in place (no full page reload).
      setAssessments((prev) =>
        prev.map((row) =>
          row.id === aid
            ? {
                ...row,
                surcharge_mode: encoded.surchargeMode,
                individual_discount_percent: encoded.individualDiscountPercent,
                individual_surcharge_percent: encoded.individualSurchargePercent,
              }
            : row,
        ),
      );
      const pid =
        payPopupId !== ''
          ? Number(payPopupId)
          : propertyId !== ''
            ? Number(propertyId)
            : null;
      let billingYear: number | null = pid != null ? payPreferredBillingYear(pid) : null;
      if (billingYear == null) {
        const fromRow = Number(assessments.find((a) => a.id === aid)?.billing_year);
        billingYear = Number.isFinite(fromRow) ? fromRow : null;
      }
      if (pid != null && billingYear != null) {
        const q = await refreshPayQuote(pid, payEffectiveDate, billingYear);
        if (q) {
          setPayAmountDirty(false);
          setPayAmount(q.view.amountDue > 0 ? q.view.amountDue.toFixed(2) : '');
        }
      }
      setSuccess(t('admin.sfTermsSaved'));
      setTermsPayReadyId(aid);
      void loadAssessments();
    } finally {
      setTermsBusy(false);
    }
  }

  function renderPayCalcAndTerms(forPropertyId: number) {
    const own = assessments
      .filter((a) => a.property_id === forPropertyId)
      .sort(
        (a, b) =>
          Number(b.billing_year) - Number(a.billing_year) ||
          String(b.created_at).localeCompare(String(a.created_at)),
      );
    const preferYear = filters.year ?? chargeYear;
    const focus =
      own.find(
        (a) =>
          a.id === termsAssessmentId &&
          Number(a.billing_year) === preferYear &&
          isActiveSupportAssessmentStatus(a.status) &&
          !a.opening_import,
      ) ??
      own.find(
        (a) =>
          Number(a.billing_year) === preferYear &&
          isActiveSupportAssessmentStatus(a.status) &&
          !a.opening_import,
      ) ??
      own.find(
        (a) =>
          Number(a.billing_year) === chargeYear &&
          isActiveSupportAssessmentStatus(a.status) &&
          !a.opening_import,
      ) ??
      own.find((a) => isActiveSupportAssessmentStatus(a.status) && !a.opening_import);
    if (!focus) return null;
    const earlyApplied =
      focus.early_discount_ledger_id != null
        ? Math.max(0, Number(focus.base_amount) - Number(focus.early_amount))
        : null;
    const indPct = Number(focus.individual_discount_percent) || 0;
    const indSurPct = Number(focus.individual_surcharge_percent) || 0;
    const indAmt = indPct > 0 ? Math.round(Number(focus.base_amount) * indPct) / 100 : 0;
    const indSurAmt =
      indSurPct > 0 ? Math.round(Number(focus.base_amount) * indSurPct) / 100 : 0;
    const surchargeAmt =
      indSurAmt > 0
        ? indSurAmt
        : focus.late_penalty_ledger_id != null && !focus.penalty_waived_at
          ? Math.max(0, Number(focus.final_amount) - Number(focus.base_amount) + indAmt)
          : null;
    const paid = Math.max(0, Number(focus.applied_payment_amount) || 0);
    const decoded = decodeSupportFeeAdminTerms({
      surchargeMode: focus.surcharge_mode,
      individualDiscountPercent: indPct,
      individualSurchargePercent: indSurPct,
    });
    const standardEarlyWindow =
      supportFeeIsPreBillingYearStart(Number(focus.billing_year)) &&
      decoded.mode === 'policy' &&
      indPct <= 0;
    const editorMode = termsAssessmentId === focus.id ? termsMode : decoded.mode;
    const editorAdj =
      termsAssessmentId === focus.id ? termsAdminAdjustment : decoded.adjustment;
    const editorPct = termsAssessmentId === focus.id ? termsAdminPercent : decoded.percent;
    const focusMode = (focus.surcharge_mode === 'admin' || focus.surcharge_mode === 'waive'
      ? focus.surcharge_mode
      : 'policy') as SupportFeeSurchargeMode;
    return (
      <div className="space-y-3" data-testid="sf-pay-calc-terms">
        <p className="text-xs text-secondary">
          {t('admin.sfObligationYear')}:{' '}
          <span className="font-medium text-foreground">{focus.billing_year}</span>
        </p>
        <SupportFeePayCalcBlock
          billingYear={Number(focus.billing_year)}
          baseAmount={Number(focus.base_amount)}
          policyDiscountPercent={Number(focus.discount_percent) || 0}
          policyIncreasePercent={Number(focus.increase_percent) || 0}
          individualDiscountPercent={indPct}
          individualSurchargePercent={indSurPct}
          surchargeMode={focusMode}
          surchargeAmountApplied={surchargeAmt}
          earlyDiscountApplied={earlyApplied}
          paidTowardAssessment={paid}
          remainingDue={Number(focus.remaining_due)}
          earlyAmount={Number(focus.early_amount)}
          inStandardEarlyWindow={payQuote?.earlyEligible ?? standardEarlyWindow}
          quote={
            payQuote && payQuote.billingYear === Number(focus.billing_year) ? payQuote : null
          }
        />
        <SupportFeeIndividualTermsEditor
          billingYear={Number(focus.billing_year)}
          canEdit={canEditTerms}
          termsMode={editorMode}
          adminAdjustment={editorAdj}
          adminPercent={editorPct}
          reason={termsReason}
          busy={termsBusy}
          onTermsMode={(m) => {
            setTermsAssessmentId(focus.id);
            setTermsMode(m);
            if (m === 'policy') {
              setTermsAdminAdjustment('none');
              setTermsAdminPercent(0);
            } else if (termsAdminAdjustment === 'none') {
              setTermsAdminAdjustment('discount');
              setTermsAdminPercent(5);
            }
          }}
          onAdminAdjustment={(a) => {
            setTermsAssessmentId(focus.id);
            setTermsAdminAdjustment(a);
            if (a === 'none') setTermsAdminPercent(0);
            else if (!(termsAdminPercent === 5 || termsAdminPercent === 10)) {
              setTermsAdminPercent(5);
            }
          }}
          onAdminPercent={(p) => {
            setTermsAssessmentId(focus.id);
            setTermsAdminPercent(p);
          }}
          onReason={(r) => {
            setTermsAssessmentId(focus.id);
            setTermsReason(r);
          }}
          onSave={() => {
            setTermsAssessmentId(focus.id);
            void handleSaveTerms(focus.id);
          }}
          showRegisterPayment={
            termsPayReadyId === focus.id && payPopupId !== forPropertyId
          }
          onRegisterPayment={() => {
            setPayOpen(false);
            openPayPopup(forPropertyId, null);
          }}
        />
      </div>
    );
  }

  function payPreferredBillingYear(forPropertyId: number): number | null {
    const prefer = filters.year ?? chargeYear;
    if (prefer >= 2000 && prefer <= 2100) {
      const hasYear = assessments.some(
        (a) =>
          a.property_id === forPropertyId &&
          Number(a.billing_year) === prefer &&
          isActiveSupportAssessmentStatus(a.status) &&
          !a.opening_import,
      );
      if (hasYear) return prefer;
    }
    // Fallback: newest open year for this apartment (keeps early-discount year targeting alive
    // when the charge/filter year has no row yet).
    const openYears = assessments
      .filter(
        (a) =>
          a.property_id === forPropertyId &&
          isActiveSupportAssessmentStatus(a.status) &&
          !a.opening_import &&
          Number(a.remaining_due) > 0,
      )
      .map((a) => Number(a.billing_year))
      .filter((y) => y >= 2000 && y <= 2100)
      .sort((a, b) => b - a);
    return openYears[0] ?? null;
  }

  function renderPayAllocationPreview(forPropertyId: number) {
    const amount = Number(String(payAmount).replace(',', '.')) || 0;
    if (!(amount > 0)) return null;
    const preferYear = payPreferredBillingYear(forPropertyId);
    const own = assessments.filter((a) => a.property_id === forPropertyId);
    // Early-eligible quote.amountDue is what closes the year after discount —
    // preview must not use raw remaining_due (full base), or discount looks skipped.
    const previewAssessments = own.map((a) => {
      if (
        payQuote &&
        preferYear != null &&
        Number(a.billing_year) === preferYear &&
        payQuote.earlyEligible &&
        payQuote.amountDue > 0
      ) {
        return { ...a, remaining_due: payQuote.amountDue };
      }
      return a;
    });
    const preview = previewSupportFeePaymentAllocation({
      amount,
      assessments: previewAssessments,
      preferredBillingYear: preferYear,
    });
    return (
      <div className="rounded-lg border border-border/70 bg-surface-2/40 px-3 py-2 text-xs text-secondary">
        <p className="font-medium text-foreground">{t('admin.sfPayPreviewTitle')}</p>
        {payQuote?.earlyEligible && payQuote.discountAmount > 0 ? (
          <p className="mt-0.5 text-accent" data-testid="sf-pay-preview-discount">
            {t('admin.sfCalcDiscountPolicyApplied', {
              pct: String(payQuote.discountPercent),
            })}
            {` · −${formatEurAmount(payQuote.discountAmount, locale)}`}
          </p>
        ) : null}
        <ul className="mt-1 space-y-0.5">
          {preview.lines.map((line) => (
            <li key={line.assessmentId}>
              {t('admin.sfPayPreviewLine', {
                year: String(line.billingYear),
                applied: formatEurAmount(line.applied, locale),
                remaining: formatEurAmount(line.remainingAfter, locale),
              })}
              {line.isPenaltyYear
                ? ` · ${t('admin.sfPayPreviewPenalty', { pct: String(line.increasePercent) })}`
                : ''}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          {t('admin.sfPayPreviewExpected', {
            outstanding: formatEurAmount(preview.expectedOutstanding, locale),
            over: formatEurAmount(preview.overpaymentCreated, locale),
          })}
        </p>
      </div>
    );
  }

  const refreshPayQuote = useCallback(
    async (forPropertyId: number, ymd: string, billingYear: number | null) => {
      if (!(forPropertyId > 0) || billingYear == null) {
        setPayQuote(null);
        setPayQuoteFp(null);
        return null;
      }
      const { data, error: qErr } = await supabase.rpc('quote_support_fee_year_payment', {
        p_property_id: forPropertyId,
        p_billing_year: billingYear,
        p_effective_at: supportFeePayEffectiveAtIso(ymd),
      });
      if (qErr) {
        console.warn('quote_support_fee_year_payment', qErr.message);
        return null;
      }
      const row = (data ?? null) as Record<string, unknown> | null;
      if (!row || row.ok === false) {
        setPayQuote(null);
        setPayQuoteFp(null);
        return null;
      }
      const view: SupportFeePayQuoteView = {
        billingYear: Number(row.billing_year),
        baseAmount: Number(row.base_amount) || 0,
        discountPercent: Number(row.discount_percent) || 0,
        discountAmount: Number(row.discount_amount) || 0,
        discountBasis: String(row.discount_basis ?? 'none'),
        surchargePercent: Number(row.surcharge_percent) || 0,
        surchargeAmount: Number(row.surcharge_amount) || 0,
        surchargeBasis: String(row.surcharge_basis ?? 'none'),
        obligation: Number(row.obligation) || 0,
        paid: Number(row.paid) || 0,
        amountDue: Number(row.amount_due) || 0,
        otherYearsOutstanding: Number(row.other_years_outstanding) || 0,
        earlyEligible: Boolean(row.early_eligible),
      };
      setPayQuote(view);
      setPayQuoteFp(typeof row.fingerprint === 'string' ? row.fingerprint : null);
      return { view, fingerprint: String(row.fingerprint ?? '') };
    },
    [supabase],
  );

  useEffect(() => {
    const pid =
      payPopupId !== '' ? Number(payPopupId) : propertyId !== '' ? Number(propertyId) : null;
    if (pid == null || (!payOpen && payPopupId === '')) return;
    const year = payPreferredBillingYear(pid);
    const ymd = payEffectiveDate;
    let cancelled = false;
    void (async () => {
      const q = await refreshPayQuote(pid, ymd, year);
      if (cancelled || !q) return;
      if (!payAmountDirty) {
        const due = q.view.amountDue;
        setPayAmount(due > 0 ? due.toFixed(2) : '');
      }
    })();
    return () => {
      cancelled = true;
    };
    // intentionally depend on date/year/open targets — not assessments reload spam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payPopupId, propertyId, payOpen, payEffectiveDate, filters.year, chargeYear, refreshPayQuote]);

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!canPay || propertyId === '' || payBusy) return;
    const amount = Number(String(payAmount).replace(',', '.'));
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    const note = payNote.trim();
    const ymd = String(payEffectiveDate ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
      setError(t('admin.sfErrPayDate'));
      return;
    }
    if (!isSupportFeePayEffectiveDateAllowed(ymd)) {
      setError(t('admin.sfErrPayDateWindow'));
      return;
    }
    const effectiveAt = supportFeePayEffectiveAtIso(ymd);
    const waiveId = payWaiveAssessmentId.trim();
    if (waiveId && !validateWaiveLateIncreaseReason(payWaiveReason)) {
      setError(t('admin.errReverseReasonRequired'));
      return;
    }
    let billingYear = payPreferredBillingYear(Number(propertyId));
    const fresh = await refreshPayQuote(Number(propertyId), ymd, billingYear);
    if (fresh?.view.billingYear) billingYear = fresh.view.billingYear;
    if (fresh && payQuoteFp && fresh.fingerprint !== payQuoteFp && !payStaleArmed) {
      setPayStaleArmed(true);
      if (!payAmountDirty) {
        setPayAmount(fresh.view.amountDue > 0 ? fresh.view.amountDue.toFixed(2) : '');
      }
      setError(
        t('admin.sfPayStaleConfirm', {
          amount: formatEurAmount(fresh.view.amountDue, locale),
        }),
      );
      return;
    }
    setPayStaleArmed(false);
    let payAmountEur = amount;
    if (isClientDepositMethod(payReceiptFields.paymentMethod)) {
      const guard = await guardDepositPaymentAmount(supabase, Number(propertyId), amount);
      if (!guard.ok) {
        if (guard.reason === 'exceeds') {
          setPayAmount(guard.balanceEur.toFixed(2));
          setPayAmountDirty(true);
          setError(
            t('receipt.depositExceedsBalance', {
              amount: formatEurAmount(guard.balanceEur, locale),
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
    const sig = supportPaymentIdempotencySignature({
      mode: 'regular',
      propertyId: Number(propertyId),
      amount: payAmountEur,
      note: `${note}|${ymd}|${waiveId}|y${billingYear ?? ''}`,
    });
    if (!payKeyRef.current || payKeyRef.current.sig !== sig) {
      payKeyRef.current = { key: crypto.randomUUID(), sig };
    }
    const idem = payKeyRef.current.key;
    setPayBusy(true);
    setLastPayReceipt(null);
    setError(null);
    try {
      const intentErr = await prepareReceiptIntentFromFields(supabase, idem, payReceiptFields);
      if (intentErr) throw new Error(intentErr);
      const depositPay = isClientDepositMethod(payReceiptFields.paymentMethod);
      const { data: payData, error: rpcErr } = await recordPaymentMaybeFromDeposit(supabase, {
        paymentMethod: payReceiptFields.paymentMethod,
        module: 'support_fee',
        propertyId: Number(propertyId),
        amountEur: payAmountEur,
        note: note || null,
        idempotencyKey: idem,
        supportArgs: depositPay
          ? undefined
          : {
              p_effective_at: effectiveAt,
              p_waive_assessment_id: waiveId || null,
              p_waive_reason: waiveId ? payWaiveReason.trim() : null,
              p_waive_idempotency_key: waiveId ? crypto.randomUUID() : null,
              p_billing_year: billingYear,
            },
      });
      if (rpcErr) throw rpcErr;
      const ledgerId = ledgerIdFromDepositOrPaymentRpc(payData);
      const amountLabel = formatEurAmount(payAmountEur, locale);
      setLastPayAmountLabel(amountLabel);
      const finished = await finishReceiptForPayment(supabase, 'support_fee', ledgerId);
      setLastPayReceipt(finished.receipt);
      payKeyRef.current = null;
      setPayAmount('');
      setPayAmountDirty(false);
      setPayNote('');
      setPayWaiveAssessmentId('');
      setPayWaiveReason('');
      setPayReceiptFields(emptyReceiptPayFields());
      setPayQuote(null);
      setPayQuoteFp(null);
      setPayStaleArmed(false);
      setPayEffectiveDate(sofiaCalendarYmd());
      setPayOpen(false);
      setSuccess(
        finished.pdfError && finished.receipt
          ? t('receipt.paySavedPdfFailed')
          : t('receipt.payRegistered', { amount: amountLabel }),
      );
      void import('@/lib/email/eventProducers')
        .then(({ notifyPropertyOwnersEvent }) =>
          notifyPropertyOwnersEvent(supabase, {
            eventKey: 'support_fee_payment_recorded',
            propertyId: Number(propertyId),
            entityId: `sf_pay:${propertyId}:${amount}`,
            payload: { amount: payAmountEur },
          }),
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
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message ?? '')
          : '';
      if (msg.toLowerCase().includes('idempotency key conflict')) setError(t('admin.errIdempotency'));
      else if (/effective_at|older than 3|in the future/i.test(msg))
        setError(t('admin.sfErrPayDateWindow'));
      else if (
        /failed to fetch|networkerror|etimedout|abort/i.test(msg) ||
        (err instanceof TypeError && /fetch/i.test(err.message))
      ) {
        setError(toUserFacingMessage(err, t, { context: 'finance', financeUncertain: true }));
      } else setError(financeError(err));
    } finally {
      setPayBusy(false);
    }
  }

  async function handleReverse() {
    if (!canReverse || reverseLedgerId == null) return;
    if (!reverseConfirm || !reverseReason.trim()) {
      setError(t('admin.errReverseReasonRequired'));
      return;
    }
    if (!reverseKeyRef.current || reverseKeyRef.current.ledgerId !== reverseLedgerId) {
      reverseKeyRef.current = { key: crypto.randomUUID(), ledgerId: reverseLedgerId };
    }
    setReverseBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('reverse_support_payment', {
        p_ledger_id: reverseLedgerId,
        p_reason: reverseReason.trim(),
        p_idempotency_key: reverseKeyRef.current.key,
      });
      if (rpcErr) throw rpcErr;
      reverseKeyRef.current = null;
      clearReversePanel();
      await reloadAll();
    } catch (err: unknown) {
      setError(financeError(err));
    } finally {
      setReverseBusy(false);
    }
  }

  // ---------- void / restore ----------
  async function handleVoid() {
    const frozen = voidTarget;
    if (!frozen || !voidReason.trim() || !voidConfirm) return;
    const live = assessments.find((x) => x.id === frozen.assessmentId) ?? null;
    const match = assertSupportFeeVoidTargetMatch({
      target: frozen,
      assessment: live,
      expectedPropertyId: frozen.propertyId,
      confirmedApartmentNumber: voidAptConfirm,
    });
    if (!match.ok) {
      setError(t('admin.feeVoidTargetMismatch'));
      clearVoidPanel();
      return;
    }
    setVoidBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('void_support_fee_assessment', {
        p_assessment_id: frozen.assessmentId,
        p_reason: voidReason.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_expected_property_id: frozen.propertyId,
      });
      if (rpcErr) throw rpcErr;
      clearVoidPanel();
      await reloadAll();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
    } finally {
      setVoidBusy(false);
    }
  }

  async function handleRestore() {
    const frozen = restoreTarget;
    if (!frozen || !restoreReason.trim() || !restoreConfirm) return;
    const live = assessments.find((x) => x.id === frozen.assessmentId) ?? null;
    const match = assertSupportFeeRestoreTargetMatch({
      target: frozen,
      assessment: live,
      expectedPropertyId: frozen.propertyId,
      confirmedApartmentNumber: restoreAptConfirm,
    });
    if (!match.ok) {
      setError(t('admin.feeRestoreTargetMismatch'));
      clearRestorePanel();
      return;
    }
    setRestoreBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('restore_support_fee_assessment', {
        p_assessment_id: frozen.assessmentId,
        p_reason: restoreReason.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_expected_property_id: frozen.propertyId,
      });
      if (rpcErr) throw rpcErr;
      clearRestorePanel();
      await reloadAll();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
    } finally {
      setRestoreBusy(false);
    }
  }

  // ---------- shared render helpers ----------
  function yearsLabel(
    ledgerRow: SupportFeeEntry,
    alloc: Map<number, PaymentAllocationRow[]>,
  ): string {
    if (ledgerRow.kind !== 'payment') return '—';
    const years = new Set<number>();
    for (const a of alloc.get(ledgerRow.id) ?? []) {
      const assessment = assessments.find((x) => x.id === a.assessment_id);
      if (assessment) years.add(Number(assessment.billing_year));
    }
    if (years.size === 0 && ledgerRow.period && /^\d{4}$/.test(ledgerRow.period)) {
      years.add(Number(ledgerRow.period));
    }
    return years.size === 0 ? '—' : [...years].sort((a, b) => a - b).join(', ');
  }

  function reverseTargetRow(): SupportFeeEntry | null {
    if (reverseLedgerId == null) return null;
    return (
      journalLedger.find((r) => r.id === reverseLedgerId) ??
      cardLedger.find((r) => r.id === reverseLedgerId) ??
      null
    );
  }

  function renderReversePanel() {
    if (reverseLedgerId == null || !canReverse) return null;
    const row = reverseTargetRow();
    const apt =
      row != null
        ? properties.find((p) => p.id === row.property_id)
        : propertyId !== ''
          ? properties.find((p) => p.id === propertyId)
          : null;
    const aptLabel = apt
      ? `${formatPropertyIdentity(apt, t)}${apt.owner_name ? ` — ${apt.owner_name}` : ''}`
      : row
        ? `#${row.property_id}`
        : '—';
    const dateLabel = row?.created_at ? formatOwnerDateTime(row.created_at, locale) : '—';
    const amountLabel = row ? formatEurAmount(Number(row.amount), locale) : '—';
    return (
      <div className="mt-3 rounded-lg border border-border bg-background p-3 text-sm">
        <p className="font-medium text-foreground">{t('admin.feeReversePayment')}</p>
        <p className="mt-1 text-xs text-secondary">{t('admin.feeReverseConfirm')}</p>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted">{t('form.colApt')}</dt>
            <dd className="font-medium">{aptLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('admin.feePayDate')}</dt>
            <dd className="font-medium tabular-nums">{dateLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('admin.amount')}</dt>
            <dd className="font-medium tabular-nums">{amountLabel}</dd>
          </div>
        </dl>
        <label className="mt-3 block text-secondary">
          {t('admin.feeReverseReason')}
          <input
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            className={`mt-1 ${fieldClass}`}
            required
          />
        </label>
        <label className="mt-2 flex items-center gap-2 text-secondary">
          <input
            type="checkbox"
            checked={reverseConfirm}
            onChange={(e) => setReverseConfirm(e.target.checked)}
          />
          {t('admin.feeActionConfirm')}
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <AdminPrimaryButton
            type="button"
            disabled={reverseBusy || !reverseConfirm || !reverseReason.trim()}
            onClick={() => void handleReverse()}
          >
            {reverseBusy ? t('admin.feeReverseBusy') : t('admin.feeReversePayment')}
          </AdminPrimaryButton>
          <AdminSecondaryButton type="button" disabled={reverseBusy} onClick={clearReversePanel}>
            {t('admin.feeActionCancel')}
          </AdminSecondaryButton>
        </div>
      </div>
    );
  }

  function renderActionPanel(
    kind: 'void' | 'restore',
    target: SupportFeeVoidTarget | SupportFeeRestoreTarget,
    amount: number,
  ) {
    const isVoid = kind === 'void';
    const aptConfirm = isVoid ? voidAptConfirm : restoreAptConfirm;
    const reason = isVoid ? voidReason : restoreReason;
    const confirmed = isVoid ? voidConfirm : restoreConfirm;
    const busy = isVoid ? voidBusy : restoreBusy;
    return (
      <div
        className={`${adminCardClass} mt-3 p-4 text-sm`}
        {...(isVoid ? { 'data-void-panel': '1' } : { 'data-restore-panel': '1' })}
      >
        <p className="font-medium">
          {isVoid ? t('admin.feeVoidAssessment') : t('admin.feeRestoreAssessment')}
        </p>
        <p className="mt-1 text-xs text-muted">
          {isVoid ? t('admin.feeVoidConfirm') : t('admin.feeRestoreConfirm')}
        </p>
        <dl className="mt-3 grid gap-1 rounded-lg border border-border bg-background px-3 py-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">{t('form.colApt')}</dt>
            <dd className="font-semibold break-words text-right">
              {(() => {
                const prop = properties.find((p) => p.id === target.propertyId);
                return prop
                  ? formatPropertyIdentity(prop, t)
                  : formatPropertyIdentity({ apartment_number: target.apartmentNumber }, t);
              })()}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">{t('admin.sfYear')}</dt>
            <dd className="font-semibold tabular-nums">{target.billingYear}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">{t('account.sfFinal')}</dt>
            <dd className="font-semibold tabular-nums">{formatEurAmount(target.finalAmount, locale)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">{t('account.sfRemainingDue')}</dt>
            <dd className="font-semibold tabular-nums text-danger">{formatEurAmount(amount, locale)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">ID</dt>
            <dd className="font-mono text-[10px] text-secondary">{target.assessmentId}</dd>
          </div>
        </dl>
        <label className="mt-3 block text-secondary">
          {isVoid
            ? t('admin.feeVoidAptConfirm', { n: target.apartmentNumber })
            : t('admin.feeRestoreAptConfirm', { n: target.apartmentNumber })}
          <input
            value={aptConfirm}
            onChange={(e) => (isVoid ? setVoidAptConfirm(e.target.value) : setRestoreAptConfirm(e.target.value))}
            autoComplete="off"
            className={`mt-1 ${fieldClass}`}
            placeholder={target.apartmentNumber}
          />
        </label>
        <label className="mt-2 block text-secondary">
          {isVoid ? t('admin.feeVoidReason') : t('admin.feeRestoreReason')}
          <input
            value={reason}
            onChange={(e) => (isVoid ? setVoidReason(e.target.value) : setRestoreReason(e.target.value))}
            className={`mt-1 ${fieldClass}`}
          />
        </label>
        <label className="mt-2 flex items-center gap-2 text-secondary">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => (isVoid ? setVoidConfirm(e.target.checked) : setRestoreConfirm(e.target.checked))}
          />
          {t('admin.feeActionConfirm')}
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <AdminPrimaryButton
            type="button"
            {...(isVoid ? { 'data-void-submit': '1' } : { 'data-restore-submit': '1' })}
            disabled={busy || !confirmed || !reason.trim() || aptConfirm.trim() !== target.apartmentNumber}
            onClick={() => void (isVoid ? handleVoid() : handleRestore())}
          >
            {isVoid
              ? busy
                ? t('admin.feeVoidBusy')
                : t('admin.feeVoidSubmit')
              : busy
                ? t('admin.feeRestoreBusy')
                : t('admin.feeRestoreSubmit')}
          </AdminPrimaryButton>
          <AdminSecondaryButton
            type="button"
            disabled={busy}
            onClick={() => (isVoid ? clearVoidPanel() : clearRestorePanel())}
          >
            {t('admin.feeActionCancel')}
          </AdminSecondaryButton>
        </div>
      </div>
    );
  }

  // ---------- views ----------
  const panelTabs = useMemo(() => {
    return SUPPORT_FEE_PANEL_TABS.map((id) => {
      const params =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search)
          : new URLSearchParams();
      params.set('section', 'такса');
      params.set('tab', id);
      params.delete('property');
      params.delete('cardProperty');
      params.delete('cardTab');
      const label =
        id === 'overview'
          ? t('admin.utilTabOverview')
          : id === 'terms'
            ? t('admin.feeTabTerms')
            : id === 'charges'
              ? t('admin.feeTabCharges')
              : id === 'payments'
                ? t('admin.waterTabPayments')
                : t('admin.waterTabHistory');
      return { id, label, href: `/admin?${params.toString()}` };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild when tab changes
  }, [t, tab]);

  const tabBar = financeOnly ? null : (
    <SectionPanelTabs
      aria-label={t('admin.fee')}
      value={(SUPPORT_FEE_PANEL_TABS as readonly string[]).includes(tab) ? tab : 'overview'}
      onChange={(id) => handleTab(id)}
      items={panelTabs}
    />
  );

  function renderFilterBar(opts?: { showYear?: boolean; count: number }) {
    const showYear = opts?.showYear !== false;
    return (
      <AdminUtilityRegisterFiltersBar
        countLabel={t('admin.sfRegisterCount', { n: String(opts?.count ?? overviewRows.length) })}
        search={{
          value: filters.apartmentQuery,
          onChange: (apartmentQuery) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({ ...f, apartmentQuery }));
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
              block:
                section &&
                f.block &&
                !listBlocksFromProperties(properties, section).includes(f.block)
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
        extras={
          <>
            {showYear ? (
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.sfYear')}
                <select
                  value={String(filterYear)}
                  onChange={(e) => {
                    userFilterEditRef.current = true;
                    setFilters((f) => ({ ...f, year: Number(e.target.value) }));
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
            ) : null}
            <label className={utilityRegisterFilterLabelClass}>
              {t('admin.utilRegFilterBalance')}
              <select
                value={filters.balance}
                onChange={(e) => {
                  userFilterEditRef.current = true;
                  setFilters((f) => ({
                    ...f,
                    balance: e.target.value as SupportFeeRegisterFilters['balance'],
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
                    sort: e.target.value as SupportFeeRegisterFilters['sort'],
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
        }
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            userFilterEditRef.current = true;
            setFilters(EMPTY_SUPPORT_FEE_REGISTER_FILTERS);
          },
        }}
        hint={{
          summary: t('admin.feeBalanceAllTimeShort'),
          detail: t('admin.feeBalanceAllTimeHint'),
        }}
      />
    );
  }

  function formatMoneyOrDash(value: number | null | undefined) {
    if (value == null) return '—';
    return formatEurAmount(value, locale);
  }

  function moneyCell(value: number | null | undefined, danger = false) {
    if (value == null) return '—';
    return (
      <span className={`tabular-nums whitespace-nowrap ${danger && value > 0 ? 'text-danger' : ''}`}>
        {formatEurAmount(value, locale)}
      </span>
    );
  }

  const launchNotice =
    launch?.hasLaunchYear && launchYear != null ? (
      <AdminInlineAlert tone="info">{t('admin.feeLaunchNotice', launchTokens)}</AdminInlineAlert>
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

  function renderOverviewCards() {
    const rate = yearCtx?.rateEurPerSqmYear ?? null;
    const rateLabel =
      rate == null
        ? null
        : `${formatEurAmount(rate, locale)} ${t('admin.feePerSqm')}`;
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
                onClick={() => onOpenTariffs({ year: filterYear, focus: 'rate' })}
              >
                {yearCtxLoading ? t('common.loading') : rateLabel}
              </button>
              <button
                type="button"
                className="mt-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenTariffs({ year: filterYear, focus: 'rate' })}
              >
                {t('admin.utilRegOpenTariff')}
              </button>
            </>
          ) : (
            <>
              <span className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums leading-none">
                {yearCtxLoading ? t('common.loading') : '—'}
              </span>
              <button
                type="button"
                className="mt-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => onOpenTariffs({ year: filterYear, focus: 'rate' })}
              >
                {t('admin.utilRegOpenTariff')}
              </button>
            </>
          )}
        </div>
        <AdminMetricCard
          label={t('admin.feeChargedYear', { year: String(filterYear) })}
          value={assessmentsLoading ? t('common.loading') : formatEurAmount(yearChargedTotal, locale)}
          align="center"
        />
        <AdminMetricCard
          label={t('admin.feeOutstandingDebt')}
          value={assessmentsLoading ? t('common.loading') : formatEurAmount(totalOutstanding, locale)}
          secondary={t('admin.feeBalanceAllTimeShort')}
          alert={totalOutstanding > 0}
          align="center"
        />
      </div>
    );
  }

  function renderOverviewRegister(opts: { withPaymentCol?: boolean; showArea?: boolean } = {}) {
    const withPaymentCol = Boolean(opts.withPaymentCol);
    // Payments register: no area column. Overview: area as calc base («Площадь, м²»).
    const includeArea = withPaymentCol ? false : opts.showArea !== false;
    return (
      <div className="space-y-4">
        {renderFilterBar({ count: overviewRows.length, showYear: true })}
        {assessmentsLoading && assessments.length === 0 ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : properties.length === 0 ? (
          <AdminEmptyState title={t('admin.feeNoLedger')} />
        ) : overviewRows.length === 0 ? (
          <AdminEmptyState title={t('admin.sfRegisterEmptyFilter')} />
        ) : (
          <>
            <AdminTableShell>
              <table className="hidden w-full min-w-[48rem] text-sm md:table">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                    <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                    <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                    {includeArea ? (
                      <th className={`${adminTableCellClass} text-right`}>{t('admin.feeAreaSqm')}</th>
                    ) : null}
                    <th className={`${adminTableCellClass} text-right`}>{t('admin.utilRegColCharged')}</th>
                    <th className={`${adminTableCellClass} text-right`}>{t('admin.utilRegColPaid')}</th>
                    <th className={`${adminTableCellClass} text-right`}>
                      <span className="block">{t('admin.utilRegColBalanceEur')}</span>
                      <span className="mt-0.5 block text-[10px] font-normal normal-case tracking-normal text-muted">
                        {t('admin.feeBalanceAllTimeShort')}
                      </span>
                    </th>
                    {withPaymentCol ? <RegisterPaymentColumnHeader className={adminTableCellClass} /> : null}
                  </tr>
                </thead>
                <tbody>
                  {overviewRows.map((row) => {
                    const property = properties.find((p) => p.id === row.propertyId) ?? null;
                    return (
                      <tr
                        key={row.propertyId}
                        tabIndex={0}
                        role="button"
                        aria-label={t('admin.utilFinOpenCard')}
                        data-support-fee-row={row.propertyId}
                        className={`${adminTableRowClass} cursor-pointer hover:bg-hover/70 focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
                        onClick={() => openApartmentFinanceFromRegister(row.propertyId)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return;
                          e.preventDefault();
                          openApartmentFinanceFromRegister(row.propertyId);
                        }}
                      >
                        <td className={adminTableCellClass}>
                          {property ? (
                            <PropertyIdentityLink property={property} module="support" />
                          ) : (
                            formatPropertyIdentity(
                              {
                                apartment_number: row.apartmentNumber,
                                section_code: row.sectionCode,
                                block_code: row.blockCode,
                              },
                              t,
                            )
                          )}
                        </td>
                        <td className={adminTableCellClass}>
                          {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                        </td>
                        <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                        {includeArea ? (
                          <td className={`${adminTableCellClass} text-right tabular-nums`}>
                            {row.areaSqm == null ? '—' : row.areaSqm.toFixed(2)}
                          </td>
                        ) : null}
                        <td className={`${adminTableCellClass} text-right`}>
                          {moneyCell(row.chargedEur)}
                        </td>
                        <td className={`${adminTableCellClass} text-right`}>
                          {moneyCell(row.paidEur)}
                        </td>
                        <td className={`${adminTableCellClass} text-right`}>
                          {moneyCell(row.balanceEur, true)}
                        </td>
                        {withPaymentCol ? (
                          <td className={`${adminTableCellClass} text-center`}>
                            <div className="flex justify-center">
                              <RegisterPaymentIconButton
                                disabled={!canPay || supportFeeMissing}
                                onClick={(e) => openPayPopup(row.propertyId, e.currentTarget)}
                              />
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTableShell>
            <ul className="space-y-2 md:hidden">
              {overviewRows.map((row) => {
                const property = properties.find((p) => p.id === row.propertyId) ?? null;
                return (
                  <li
                    key={row.propertyId}
                    className="rounded-[14px] border border-border bg-surface p-3 shadow-card"
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => openApartmentFinanceFromRegister(row.propertyId)}
                    >
                      <div className="text-sm font-medium">
                        {property ? (
                          <PropertyIdentityLink property={property} module="support" numberOnly />
                        ) : (
                          formatPropertyIdentity(
                            {
                              apartment_number: row.apartmentNumber,
                              section_code: row.sectionCode,
                              block_code: row.blockCode,
                            },
                            t,
                          )
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                        {row.ownerName ? ` · ${row.ownerName}` : ''}
                      </p>
                      <p className="mt-1 text-sm tabular-nums whitespace-nowrap">
                        {formatMoneyOrDash(row.chargedEur)} / {formatMoneyOrDash(row.paidEur)} /{' '}
                        <span className={row.balanceEur > 0 ? 'text-danger' : ''}>
                          {formatEurAmount(row.balanceEur, locale)}
                        </span>
                      </p>
                    </button>
                    {withPaymentCol ? (
                      <div className="mt-3 flex justify-center">
                        <RegisterPaymentIconButton
                          disabled={!canPay || supportFeeMissing}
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
      </div>
    );
  }

  // ----- overview -----
  function renderOverview() {
    return (
      <div className="space-y-4">
        {renderOverviewCards()}
        {renderOverviewRegister({ withPaymentCol: false, showArea: true })}
      </div>
    );
  }

  // ----- charges -----
  function renderCharges() {
    const ctx = yearCtx;
    const isLaunchState = launchYearBlocksSelected || Boolean(ctx?.blocked);
    const rate = ctx?.rateEurPerSqmYear ?? null;
    const policyPublished =
      ctx?.policyStatus === 'published' || ctx?.policyStatus === 'closed';
    const policyDraft = ctx?.policyStatus === 'draft';
    const policyBadgeLabel = policyPublished
      ? t('admin.feeChargePolicyPublished')
      : policyDraft
        ? t('admin.feePolicyDraft')
        : t('admin.feePolicyStatusNone');
    const policyBadgeTone = policyPublished ? 'success' : policyDraft ? 'warning' : 'neutral';
    const existingCount = yearCtxLoading
      ? null
      : ctx != null
        ? ctx.apartmentsCharged + ctx.apartmentsOpening
        : chargeYearStats.existing;
    const readyNew = yearCtxLoading ? null : chargeYearStats.readyNew;
    const needCheck = yearCtxLoading ? null : chargeYearStats.needCheck;
    const previewSum = yearCtxLoading ? null : chargeYearStats.previewSum;
    const discountPct =
      ctx?.earlyDiscountPercent != null && Number(ctx.earlyDiscountPercent) > 0
        ? Number(ctx.earlyDiscountPercent)
        : null;
    const discountLine =
      !yearCtxLoading &&
      discountPct != null &&
      ctx?.earlyPaymentDeadline
        ? t('admin.feeChargeDiscountUntil', {
            pct: String(Math.round(discountPct)),
            date: formatSofiaDate(ctx.earlyPaymentDeadline),
          })
        : null;
    const canRunCharge =
      !yearCtxLoading &&
      !chargeBusy &&
      canPay &&
      !supportFeeMissing &&
      !isLaunchState &&
      rate != null &&
      (readyNew ?? 0) > 0 &&
      (previewSum ?? 0) > 0 &&
      !chargeBlockedReason;

    const openConditions = () => {
      setChargeYearTouched(true);
      handleTab('terms');
    };

    const paramLabel = 'text-xs font-medium text-muted';
    const valueStrong =
      'whitespace-nowrap text-base font-semibold tabular-nums leading-tight text-foreground';
    const divider = (
      <div className="hidden w-px shrink-0 self-stretch bg-border lg:block" aria-hidden />
    );
    const skel = (
      <div className="h-5 w-20 animate-pulse rounded bg-border/70" aria-hidden />
    );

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

    return (
      <div className="space-y-4">
        {launch?.hasLaunchYear && launchYear != null && minChargeYear != null ? (
          <div className="flex items-start gap-2 rounded-[12px] bg-surface-secondary px-3 py-2 text-sm text-secondary">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
            <p>
              {t('admin.feeChargeLaunchInfo', {
                launch: String(launchYear),
                next: String(minChargeYear),
              })}
            </p>
          </div>
        ) : null}

        <div className={`${adminCardClass} p-5 md:p-6`}>
          {/* Row 1 — parameters */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-0">
            <div className="min-w-0 shrink-0 lg:pr-4">
              <p className={paramLabel}>{t('admin.feeChargeBillingYear')}</p>
              <select
                value={chargeYear}
                onChange={(e) => {
                  setChargeYearTouched(true);
                  setChargeYear(Number(e.target.value));
                  setBulkResult(null);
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
              <p className={paramLabel}>{t('admin.feeChargeTariffLabel')}</p>
              <div className="mt-2 space-y-1">
                {yearCtxLoading ? (
                  skel
                ) : rate == null ? (
                  <>
                    <p className={valueStrong}>—</p>
                    <p className="text-xs text-muted">{t('admin.feeTariffNotConfigured')}</p>
                    <button
                      type="button"
                      className="text-xs font-medium text-accent underline-offset-2 hover:underline"
                      onClick={() => onOpenTariffs({ year: chargeYear, focus: 'rate' })}
                    >
                      {t('admin.feeEditRateInTariffs')}
                    </button>
                  </>
                ) : (
                  <>
                    <p className={valueStrong}>
                      {formatEurAmount(rate, locale)}
                      <span className="text-xs font-medium text-secondary">
                        {' '}
                        {t('admin.feePerSqmCompact')}
                      </span>
                    </p>
                    <p className="text-xs text-muted">{t('admin.feeChargeBaseByArea')}</p>
                  </>
                )}
              </div>
            </div>

            {divider}

            <div className="min-w-0 flex-1 lg:px-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className={paramLabel}>{t('admin.feeChargePayTermsLabel')}</p>
                {!yearCtxLoading ? (
                  <StatusBadge label={policyBadgeLabel} tone={policyBadgeTone} />
                ) : null}
              </div>
              <div className="mt-2 space-y-1">
                {yearCtxLoading ? (
                  skel
                ) : discountLine ? (
                  <p className="text-sm text-secondary">{discountLine}</p>
                ) : (
                  <p className="text-xs text-muted">
                    {ctx?.pricingMode === 'policy'
                      ? t('admin.feeChargeNoEarlyDeadline')
                      : t('admin.feePolicyStandardRate')}
                  </p>
                )}
              </div>
            </div>

            {divider}

            <div className="flex shrink-0 items-start lg:pl-4">
              <AdminSecondaryButton
                type="button"
                className="h-10 min-h-10 gap-1.5 py-0"
                onClick={openConditions}
              >
                <FileText className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                {t('admin.feeChargeConditionsBtn')}
              </AdminSecondaryButton>
            </div>
          </div>

          {!yearCtxLoading && !ctx && error ? (
            <div className="mt-4">
              <AdminInlineAlert tone="danger">{t('admin.feeChargeCtxLoadError')}</AdminInlineAlert>
            </div>
          ) : null}
          {!yearCtxLoading && isLaunchState ? (
            <div className="mt-4">
              <AdminInlineAlert tone="warning">{t('admin.feeLaunchBlocked', launchTokens)}</AdminInlineAlert>
            </div>
          ) : null}
          {!yearCtxLoading && !isLaunchState && !canPay ? (
            <p className="mt-3 text-sm text-warning">{t('admin.feePayWho')}</p>
          ) : null}

          {/* Row 2 — check result + sum + action */}
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-0">
              <div className="min-w-0 flex-1 lg:pr-4">
                <p className={paramLabel}>{t('admin.feeChargeCheckResult')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {statPill(
                    t('admin.feeChargeStatNewShort'),
                    yearCtxLoading ? '…' : String(readyNew ?? 0),
                    !yearCtxLoading && (readyNew ?? 0) > 0,
                  )}
                  {statPill(
                    t('admin.feeChargeStatExistingShort'),
                    yearCtxLoading ? '…' : String(existingCount ?? 0),
                    false,
                  )}
                  {statPill(
                    t('admin.feeChargeStatNeedCheckShort'),
                    yearCtxLoading ? '…' : String(needCheck ?? 0),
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
                      {yearCtxLoading
                        ? '…'
                        : isLaunchState
                          ? '—'
                          : previewSum != null && readyNew != null && readyNew > 0
                            ? formatEurAmount(previewSum, locale)
                            : '—'}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {t('admin.feeChargeForApts', {
                        n: yearCtxLoading ? '…' : String(readyNew ?? 0),
                      })}
                    </p>
                  </div>
                  <AdminPrimaryButton
                    type="button"
                    className="inline-flex w-full shrink-0 gap-1.5 sm:w-auto"
                    disabled={!canRunCharge}
                    title={t('admin.feeChargeConfirmBefore')}
                    aria-label={`${
                      chargeBusy
                        ? t('admin.feeCharging')
                        : t('admin.feeChargeForYear', { year: String(chargeYear) })
                    }. ${t('admin.feeChargeConfirmBefore')}`}
                    onClick={() => void handleBulkCharge()}
                  >
                    {chargeBusy
                      ? t('admin.feeCharging')
                      : t('admin.feeChargeForYear', { year: String(chargeYear) })}
                    {!chargeBusy ? (
                      <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                    ) : null}
                  </AdminPrimaryButton>
                </div>
                {bulkResult ? (
                  <p className="text-xs text-secondary sm:text-right">{bulkResult}</p>
                ) : null}
                {!yearCtxLoading && !canRunCharge && chargeBlockedReason && !isLaunchState ? (
                  <p className="max-w-sm text-xs text-muted sm:text-right">{chargeBlockedReason}</p>
                ) : null}
              </div>
            </div>
          </div>

          {/* Footer note */}
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-xs text-secondary">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
            <p>{t('admin.feeChargeKeepExisting')}</p>
          </div>
        </div>

        {renderChargesRegister(rate)}
      </div>
    );
  }

  function renderChargesRegister(applicableRate: number | null) {
    const rate = applicableRate;
    const chargeRows = sortSupportFeeModuleRows(
      properties.map((p) => {
        const existing = assessments.find(
          (a) =>
            a.property_id === p.id &&
            Number(a.billing_year) === chargeYear &&
            isActiveSupportAssessmentStatus(a.status),
        );
        const area =
          p.area_sqm != null && Number.isFinite(Number(p.area_sqm)) ? Number(p.area_sqm) : null;
        const preview =
          existing == null && rate != null && area != null
            ? annualSupportFee(area, rate)
            : null;
        let state: 'charged' | 'preview' | 'need_data' = 'need_data';
        let needDataReason: string | null = null;
        if (existing) {
          state = 'charged';
        } else if (launchYearBlocksSelected || yearCtx?.blocked) {
          state = 'need_data';
          needDataReason = t('admin.feeLaunchBlockedShort');
        } else if (rate == null) {
          state = 'need_data';
          needDataReason = t('admin.feeTariffNotConfigured');
        } else if (area == null || !(area > 0)) {
          state = 'need_data';
          needDataReason = t('admin.feeNeedArea');
        } else {
          state = 'preview';
        }
        return {
          propertyId: p.id,
          apartmentNumber: p.apartment_number ?? '',
          ownerName: p.owner_name,
          sectionCode: String(p.section_code ?? '').trim(),
          blockCode: String(p.block_code ?? '').trim(),
          areaSqm: existing?.area_sqm_snapshot != null
            ? Number(existing.area_sqm_snapshot)
            : area,
          appliedRate:
            existing?.rate_eur_per_sqm_year_snapshot != null
              ? Number(existing.rate_eur_per_sqm_year_snapshot)
              : state === 'preview'
                ? rate
                : null,
          amountEur:
            existing != null
              ? Number(existing.final_amount)
              : preview,
          state,
          needDataReason,
          balanceEur: 0,
        };
      }),
      'section_apartment',
    );

    const cellPad = `${adminTableCellClass} px-3 py-3`;
    const cellCenter = `${cellPad} text-center`;
    const moneyCell = `${cellCenter} tabular-nums whitespace-nowrap`;

    const renderStateCell = (row: (typeof chargeRows)[number]) => {
      if (row.state === 'charged') {
        return <StatusBadge label={t('admin.feeStatusCharged')} tone="success" />;
      }
      if (row.state === 'preview') {
        return <StatusBadge label={t('admin.feeStatusNotCharged')} tone="warning" />;
      }
      return (
        <div className="inline-flex items-center justify-center gap-1.5">
          <StatusBadge label={t('admin.feeChargeRowNeedCheck')} tone="danger" />
          {row.needDataReason ? (
            <button
              type="button"
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-surface-secondary hover:text-foreground"
              title={row.needDataReason}
              aria-label={row.needDataReason}
              onClick={() => openCard(row.propertyId)}
            >
              <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
            </button>
          ) : null}
        </div>
      );
    };

    const renderTariff = (rate: number | null) => {
      if (rate == null) return '—';
      return (
        <div className="leading-tight">
          <span className="whitespace-nowrap tabular-nums">{formatEurAmount(rate, locale)}</span>
          <span className="mt-0.5 block text-[10px] text-muted whitespace-nowrap">
            {t('admin.feePerSqmCompact')}
          </span>
        </div>
      );
    };

    return (
      <div className="space-y-3">
        <p className="text-xs text-secondary">{t('admin.feeChargePreviewTableNote')}</p>

        <div className="hidden rounded-[14px] border border-border bg-surface shadow-card md:block">
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col className="w-[18%]" />
              <col className="w-[10%]" />
              <col className="w-[20%]" />
              <col className="w-[10%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[16%]" />
            </colgroup>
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
              {chargeRows.map((row) => {
                const property = properties.find((p) => p.id === row.propertyId) ?? null;
                return (
                  <tr key={row.propertyId} className={adminTableRowClass}>
                    <td className={`${cellPad} text-left`}>
                      {property ? (
                        <PropertyIdentityLink property={property} module="support" aptOnly />
                      ) : (
                        formatPropertyIdentity(
                          {
                            apartment_number: row.apartmentNumber,
                            section_code: row.sectionCode,
                            block_code: row.blockCode,
                          },
                          t,
                        )
                      )}
                    </td>
                    <td className={cellCenter}>
                      {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                    </td>
                    <td className={`${cellPad} text-left`}>
                      <span className="break-words whitespace-pre-line">{row.ownerName ?? '—'}</span>
                    </td>
                    <td className={moneyCell}>
                      {row.areaSqm == null ? '—' : formatMoneyNumber(Number(row.areaSqm), locale)}
                    </td>
                    <td className={cellCenter}>{renderTariff(row.appliedRate)}</td>
                    <td className={moneyCell}>
                      {row.amountEur == null ? '—' : formatEurAmount(row.amountEur, locale)}
                    </td>
                    <td className={cellCenter}>{renderStateCell(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <ul className="space-y-2 md:hidden">
          {chargeRows.map((row) => {
            const property = properties.find((p) => p.id === row.propertyId) ?? null;
            return (
              <li
                key={row.propertyId}
                className="rounded-[14px] border border-border bg-surface p-3 shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {property ? (
                      <PropertyIdentityLink property={property} module="support" aptOnly />
                    ) : (
                      <span className="font-medium">
                        {formatPropertyIdentity(
                          {
                            apartment_number: row.apartmentNumber,
                            section_code: row.sectionCode,
                            block_code: row.blockCode,
                          },
                          t,
                        )}
                      </span>
                    )}
                    <p className="mt-0.5 text-xs text-muted">
                      {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                    </p>
                  </div>
                  {renderStateCell(row)}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted">{t('form.colOwner')}</dt>
                    <dd className="break-words whitespace-pre-line">{row.ownerName ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('admin.feeAreaSqm')}</dt>
                    <dd className="tabular-nums">
                      {row.areaSqm == null ? '—' : formatMoneyNumber(Number(row.areaSqm), locale)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('admin.feeAppliedTariff')}</dt>
                    <dd>{renderTariff(row.appliedRate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('admin.amountEur')}</dt>
                    <dd className="whitespace-nowrap tabular-nums">
                      {row.amountEur == null ? '—' : formatEurAmount(row.amountEur, locale)}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  // ----- payments apartment register (+ finance panel) -----
  function renderPayments() {
    const payPopupProperty =
      payPopupId === '' ? null : properties.find((p) => p.id === payPopupId) ?? null;
    return (
      <div className="space-y-4">
        {renderOverviewRegister({ withPaymentCol: true })}
        <AdminModal
          open={payPopupId !== ''}
          size="lg"
          title={t('admin.recordPayment')}
          titleMeta={
            payPopupProperty ? (
              <span>
                {formatPropertyIdentity(payPopupProperty, t)}
                {' · '}
                {t('admin.fee')}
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
              <dd>{t('admin.fee')}</dd>
              <dt className="text-muted">
                {payQuote?.earlyEligible && payQuote.amountDue > 0
                  ? t('admin.sfCalcAmountDue')
                  : t('admin.feeTotalOutstanding')}
              </dt>
              <dd className="tabular-nums">
                {formatEurAmount(
                  payPopupId === ''
                    ? 0
                    : payQuote?.earlyEligible && payQuote.amountDue > 0
                      ? payQuote.amountDue
                      : (outstandingByProperty.get(payPopupId) ?? 0),
                  locale,
                )}
              </dd>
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
            {canPay ? (
              <form onSubmit={handlePay} className="space-y-3">
                {payPopupId !== '' ? renderPayCalcAndTerms(Number(payPopupId)) : null}
                <SupportFeePaymentFields
                  fieldClass={fieldClass}
                  effectiveDate={payEffectiveDate}
                  onEffectiveDate={(ymd) => {
                    setPayEffectiveDate(ymd);
                    setPayStaleArmed(false);
                  }}
                  amount={payAmount}
                  onAmount={setPayAmount}
                  amountDirty={payAmountDirty}
                  onAmountDirty={setPayAmountDirty}
                  suggestedDue={payQuote?.amountDue ?? null}
                  note={payNote}
                  onNote={setPayNote}
                  busy={payBusy}
                />
                {payPopupId !== '' ? renderPayAllocationPreview(Number(payPopupId)) : null}
                <PaymentReceiptPayFields
                  values={payReceiptFields}
                  onChange={setPayReceiptFields}
                  fieldClass={fieldClass}
                  defaultPayerHint={payPopupProperty?.owner_name ?? undefined}
                  depositPay={{
                    supabase,
                    propertyId: payPopupId === '' ? '' : Number(payPopupId),
                    amount: payAmount,
                    onAmountChange: (next) => {
                      setPayAmount(next);
                      setPayAmountDirty(true);
                    },
                  }}
                />
                <AdminPrimaryButton type="submit" disabled={payBusy || payPopupId === ''}>
                  {payBusy ? t('receipt.forming') : t('admin.recordPayment')}
                </AdminPrimaryButton>
              </form>
            ) : (
              <AdminInlineAlert tone="warning">{t('admin.feePayWho')}</AdminInlineAlert>
            )}
          </div>
        </AdminModal>
      </div>
    );
  }

  function renderHistory() {
    return (
      <AdminSupportFeeHistoryWorkplace
        supabase={supabase}
        properties={properties}
        canOperate={canPay || canReverse}
        onFillUk={goFillUk}
      />
    );
  }

  // ----- apartment card -----
  function renderCard() {
    const pid = propertyId === '' ? null : Number(propertyId);
    const total = pid == null ? 0 : canonicalSupportOutstanding(assessments, pid);
    const openingDebt = pid == null ? 0 : supportFeeOpeningRemaining(assessments, pid);
    const over = Math.max(0, Number(selected?.overpayment ?? 0));

    const own = assessments
      .filter((a) => pid != null && a.property_id === pid)
      .sort((a, b) => Number(b.billing_year) - Number(a.billing_year) || String(b.created_at).localeCompare(String(a.created_at)));
    const yearRows = [
      ...new Set(
        own
          .filter((a) => !a.opening_import && isActiveSupportAssessmentStatus(a.status))
          .map((a) => Number(a.billing_year)),
      ),
    ]
      .sort((a, b) => a - b)
      .map((year) => ({ year, remaining: supportFeeYearRemaining(assessments, year, pid ?? undefined) }))
      .filter((r) => r.remaining > 0 || r.year === chargeYear);

    const cardPayments = cardLedger.filter(
      (r) => r.kind === 'payment' || r.kind === 'payment_reversal' || isSupportFeeCreditOffsetKind(r.kind),
    );
    const reversedIds = new Set(
      cardLedger
        .filter((r) => r.kind === 'payment_reversal' && r.reverses_ledger_id != null)
        .map((r) => Number(r.reverses_ledger_id)),
    );
    const historyRows = buildSupportFeeHistoryRows(
      cardLedger,
      new Map(properties.map((p) => [p.id, p.apartment_number ?? p.id] as const)),
    ).slice(0, 60);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <AdminSecondaryButton type="button" onClick={backToRegister}>
            {t('admin.feeBackToRegister')}
          </AdminSecondaryButton>
          <p className="text-sm text-secondary">
            {selected ? (
              <PropertyIdentityLink property={selected} module="support" showOpenAction />
            ) : (
              '—'
            )}
            {selected?.owner_name ? ` — ${selected.owner_name}` : ''}
          </p>
        </div>

        {alerts}

        {openingPending ? (
          <div className={cardClass} data-support-fee-opening-pending="1">
            <AdminInlineAlert tone="warning">
              {t('admin.openingStatus_needs_initial_support_fee')}
            </AdminInlineAlert>
            {!openingFormOpen ? (
              <div className="mt-3">
                <AdminPrimaryButton
                  type="button"
                  disabled={!canPay}
                  onClick={() => setOpeningFormOpen(true)}
                  data-testid="sf-enter-opening"
                >
                  {t('admin.feeEnterOpeningBalance')}
                </AdminPrimaryButton>
              </div>
            ) : (
              <form onSubmit={handleConfirmSupportFeeOpening} className="mt-4 space-y-3">
                <p className="text-sm font-medium text-foreground">{t('admin.feeOpeningConfirmTitle')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="block text-xs text-secondary">
                    {t('admin.firstRunSfAutoYearLabel')}
                    <p className="mt-1 text-sm font-medium text-foreground" data-testid="sf-opening-year">
                      {openingYear || (launchYear != null ? String(launchYear) : '—')}
                    </p>
                    <p className="mt-1 text-xs text-secondary">{t('admin.firstRunSfAutoYearHint')}</p>
                  </div>
                  <label className="block text-xs text-secondary sm:col-span-2">
                    {t('admin.feeOpeningSignedAmount')}
                    <input
                      className={`mt-1 ${fieldClass}`}
                      type="text"
                      inputMode="decimal"
                      value={openingSignedAmount}
                      onChange={(e) => setOpeningSignedAmount(e.target.value)}
                      required
                      placeholder="50 / +50 / -50 / 0"
                      data-testid="sf-opening-signed"
                    />
                    <span className="mt-1 block text-xs text-secondary">{t('admin.feeOpeningSignedAmountHint')}</span>
                  </label>
                </div>
                {(() => {
                  const parsed = parseMeterOpeningAmount(openingSignedAmount);
                  if (!parsed.ok || parsed.value == null) return null;
                  const kind = meterKindFromSignedAmount(parsed.value);
                  const abs = Math.abs(parsed.value);
                  const amount = formatEurAmount(abs, locale).replace(/\s*€$/, '').trim();
                  const preview =
                    kind === 'debt'
                      ? t('admin.feeOpeningPreviewDebt', { amount })
                      : kind === 'overpayment'
                        ? t('admin.feeOpeningPreviewCredit', { amount })
                        : t('admin.feeOpeningPreviewZero');
                  return <p className="text-sm font-medium text-foreground">{preview}</p>;
                })()}
                <div className="flex flex-wrap gap-2">
                  <AdminPrimaryButton
                    type="submit"
                    disabled={openingConfirmBusy || !canPay}
                    data-testid="sf-opening-confirm"
                  >
                    {openingConfirmBusy ? t('common.saving') : t('admin.feeOpeningConfirmSubmit')}
                  </AdminPrimaryButton>
                  <AdminSecondaryButton type="button" onClick={() => setOpeningFormOpen(false)}>
                    {t('common.cancel')}
                  </AdminSecondaryButton>
                </div>
              </form>
            )}
          </div>
        ) : null}

        {/* Outstanding breakdown */}
        <div className={cardClass} data-support-fee-breakdown="1">
          <p className={labelClass}>{t('admin.feeTotalOutstanding')}</p>
          <dl className="mt-3 grid gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-secondary">{t('admin.feeOpeningDebt')}</dt>
              <dd className="font-medium tabular-nums" data-breakdown="opening">
                {formatEurAmount(openingDebt, locale)}
              </dd>
            </div>
            {yearRows.map((r) => (
              <div key={r.year} className="flex justify-between gap-3">
                <dt className="text-secondary">{t('admin.feeYearRemaining', { year: String(r.year) })}</dt>
                <dd className="font-medium tabular-nums" data-breakdown={`year-${r.year}`}>
                  {formatEurAmount(r.remaining, locale)}
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-border pt-2">
              <dt className="font-semibold text-foreground">{t('admin.feeTotalOutstanding')}</dt>
              <dd
                className={`text-base font-semibold tabular-nums ${total > 0 ? 'text-danger' : ''}`}
                data-breakdown="total"
              >
                {assessmentsLoading ? t('common.loading') : formatEurAmount(total, locale)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 text-xs">
              <dt className="text-muted">{t('account.sfCreditOnBalance')}</dt>
              <dd className={`tabular-nums ${over > 0 ? 'text-success' : 'text-muted'}`}>
                {formatEurAmount(over, locale)}
              </dd>
            </div>
          </dl>
          <div className="mt-4">
            <RegisterPaymentIconButton
              disabled={!canPay || supportFeeMissing}
              onClick={() => {
                setPayOpen((open) => {
                  const next = !open;
                  if (next) {
                    setPayEffectiveDate(sofiaCalendarYmd());
                    setPayAmountDirty(false);
                    setPayStaleArmed(false);
                    setPayQuote(null);
                    setPayQuoteFp(null);
                  }
                  return next;
                });
              }}
            />
            {!canPay ? <p className="mt-2 text-xs text-warning">{t('admin.feePayWho')}</p> : null}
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
          {payOpen && canPay && pid != null ? (
            <form onSubmit={handlePay} className="mt-4 space-y-3 border-t border-border pt-4">
              <p className="text-sm text-secondary">{t('admin.feeWillRecord')}</p>
              {renderPayCalcAndTerms(pid)}
              <SupportFeePaymentFields
                fieldClass={fieldClass}
                effectiveDate={payEffectiveDate}
                onEffectiveDate={(ymd) => {
                  setPayEffectiveDate(ymd);
                  setPayStaleArmed(false);
                }}
                amount={payAmount}
                onAmount={setPayAmount}
                amountDirty={payAmountDirty}
                onAmountDirty={setPayAmountDirty}
                suggestedDue={payQuote?.amountDue ?? null}
                note={payNote}
                onNote={setPayNote}
                notePlaceholder={t('admin.feeNotePh')}
                busy={payBusy}
              />
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  className="rounded-full border border-border px-3 py-1 text-secondary"
                  onClick={() => {
                    const due = payQuote?.amountDue ?? total;
                    setPayAmount(due > 0 ? due.toFixed(2) : '');
                    setPayAmountDirty(false);
                  }}
                >
                  {t('admin.sfPayFillDue', {
                    amount: formatEurAmount(payQuote?.amountDue ?? total, locale),
                  })}
                </button>
              </div>
              {renderPayAllocationPreview(pid)}
              {own.some(
                (a) =>
                  assessWaiveLateIncreaseEligibility({
                    status: a.status,
                    pricingRule: a.pricing_rule,
                    increasePercent: a.increase_percent,
                    baseAmount: a.base_amount,
                    lateAmount: a.late_amount,
                    remainingDue: a.remaining_due,
                    alreadyWaived: Boolean(a.penalty_waived_at),
                  }).ok,
              ) ? (
                <div className="space-y-2 rounded-lg border border-border/70 px-3 py-2">
                  <label className="block text-xs text-secondary">
                    {t('admin.sfPayAlsoCancelPenalty')}
                    <select
                      className={`mt-1 ${fieldClass}`}
                      value={payWaiveAssessmentId}
                      onChange={(e) => setPayWaiveAssessmentId(e.target.value)}
                      disabled={payBusy}
                    >
                      <option value="">{t('admin.sfPayNoWaive')}</option>
                      {own
                        .filter(
                          (a) =>
                            assessWaiveLateIncreaseEligibility({
                              status: a.status,
                              pricingRule: a.pricing_rule,
                              increasePercent: a.increase_percent,
                              baseAmount: a.base_amount,
                              lateAmount: a.late_amount,
                              remainingDue: a.remaining_due,
                              alreadyWaived: Boolean(a.penalty_waived_at),
                            }).ok,
                        )
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {t('admin.sfCancelPenaltyOption', {
                              year: String(a.billing_year),
                              pct: String(supportFeePenaltyCancelLabelPct(a.increase_percent)),
                              amount: formatEurAmount(
                                Math.min(
                                  Number(a.remaining_due),
                                  Math.max(0, Number(a.late_amount) - Number(a.base_amount)),
                                ),
                                locale,
                              ),
                            })}
                          </option>
                        ))}
                    </select>
                  </label>
                  {payWaiveAssessmentId ? (
                    <label className="block text-xs text-secondary">
                      {t('admin.sfCancelPenaltyReason')}
                      <input
                        className={`mt-1 ${fieldClass}`}
                        value={payWaiveReason}
                        onChange={(e) => setPayWaiveReason(e.target.value)}
                        required
                        disabled={payBusy}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
              <PaymentReceiptPayFields
                values={payReceiptFields}
                onChange={setPayReceiptFields}
                fieldClass={fieldClass}
                defaultPayerHint={selected?.owner_name ?? undefined}
                depositPay={{
                  supabase,
                  propertyId: propertyId === '' ? '' : Number(propertyId),
                  amount: payAmount,
                  onAmountChange: (next) => {
                    setPayAmount(next);
                    setPayAmountDirty(true);
                  },
                }}
              />
              <div className="flex flex-wrap gap-2">
                <AdminPrimaryButton type="submit" disabled={payBusy || supportFeeMissing}>
                  {payBusy ? t('receipt.forming') : t('admin.feePaySubmit')}
                </AdminPrimaryButton>
                <AdminSecondaryButton type="button" disabled={payBusy} onClick={() => setPayOpen(false)}>
                  {t('common.cancel')}
                </AdminSecondaryButton>
              </div>
            </form>
          ) : null}
        </div>

        {/* Charges */}
        <div className={cardClass}>
          <p className={labelClass}>{t('admin.feeCardCharges')}</p>
          {assessmentsLoading && own.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
          ) : own.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.feeNoLedger')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.sfYear')}</th>
                      <th className={adminTableCellClass}>{t('account.sfBase')}</th>
                      <th className={adminTableCellClass}>{t('account.sfFinal')}</th>
                      <th className={adminTableCellClass}>{t('account.sfRemainingDue')}</th>
                      <th className={adminTableCellClass}>{t('admin.status')}</th>
                      <th className={adminTableCellClass} />
                    </tr>
                  </thead>
                  <tbody>
                    {own.flatMap((a) => {
                      const expanded = expandedAssessmentId === a.id;
                      const isOpening = Boolean(a.opening_import);
                      const voidElig = assessVoidSupportAssessmentEligibility({
                        status: a.status,
                        remainingDue: a.remaining_due,
                        appliedPaymentAmount: a.applied_payment_amount,
                        appliedCreditAmount: a.applied_credit_amount,
                      });
                      const hasActiveSibling = assessments.some(
                        (x) =>
                          x.property_id === a.property_id &&
                          x.billing_year === a.billing_year &&
                          x.id !== a.id &&
                          isActiveSupportAssessmentStatus(x.status),
                      );
                      const restoreElig = assessRestoreSupportAssessmentEligibility({
                        status: a.status,
                        restoredAt: a.restored_at,
                        restoreLedgerId: a.restore_ledger_id,
                        appliedPaymentAmount: a.applied_payment_amount,
                        appliedCreditAmount: a.applied_credit_amount,
                        finalAmount: a.final_amount,
                        hasActiveSiblingForYear: hasActiveSibling,
                      });
                      const status = String(a.status ?? '').toLowerCase();
                      const rowEl = (
                        <tr key={a.id} className={`${adminTableRowClass} align-top`}>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {a.billing_year}
                            {isOpening ? (
                              <div className="text-[10px] text-muted">{t('admin.feeOpeningDebt')}</div>
                            ) : null}
                          </td>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatEurAmount(a.base_amount, locale)}
                          </td>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatEurAmount(a.final_amount, locale)}
                          </td>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatEurAmount(a.remaining_due, locale)}
                          </td>
                          <td className={adminTableCellClass}>
                            {status === 'void' ? (
                              <StatusBadge label={t('admin.feeVoidedBadge')} tone="warning" />
                            ) : status === 'corrected' ? (
                              <StatusBadge label={t('admin.sfHistCorrection')} tone="neutral" />
                            ) : Number(a.remaining_due) > 0 ? (
                              <StatusBadge label={t('admin.balDebt')} tone="danger" />
                            ) : a.restored_at ? (
                              <StatusBadge label={t('admin.feeRestoredBadge')} tone="info" />
                            ) : (
                              <StatusBadge label={t('admin.balSettled')} tone="neutral" />
                            )}
                            {a.penalty_waived_at ? (
                              <div className="mt-1">
                                <StatusBadge label={t('admin.sfWaivedBadge')} tone="info" />
                              </div>
                            ) : null}
                          </td>
                          <td className={`${adminTableCellClass} text-right`}>
                            <button
                              type="button"
                              aria-expanded={expanded}
                              className="text-xs text-accent hover:underline"
                              onClick={() => setExpandedAssessmentId(expanded ? null : a.id)}
                            >
                              {expanded ? '▲' : '▼'}
                            </button>
                          </td>
                        </tr>
                      );
                      if (!expanded) return [rowEl];
                      const aptNo = aptLabelOf(selected);
                      return [
                        rowEl,
                        <tr key={`${a.id}-details`} className="border-b border-border bg-surface-secondary/40">
                          <td colSpan={6} className="px-3 py-3">
                            <dl className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                              <div>
                                <dt className="text-muted">{t('admin.feeYearRemaining', { year: String(a.billing_year) })}</dt>
                                <dd className="tabular-nums">{formatEurAmount(a.remaining_due, locale)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted">{t('account.sfCashReceived')}</dt>
                                <dd className="tabular-nums">{formatEurAmount(a.applied_payment_amount, locale)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted">{t('account.sfCreditApplied')}</dt>
                                <dd className="tabular-nums">{formatEurAmount(a.applied_credit_amount, locale)}</dd>
                              </div>
                              <div>
                                <dt className="text-muted">{t('admin.sfFilterPricing')}</dt>
                                <dd>
                                  {a.pricing_rule === 'early_full_payment'
                                    ? t('account.sfPaidEarly')
                                    : a.pricing_rule === 'late'
                                      ? t('account.sfPriceAfterYearStart')
                                      : t('account.sfStandardFee')}
                                </dd>
                              </div>
                            </dl>
                            {a.void_reason ? <p className="mt-2 text-[11px] text-muted">{a.void_reason}</p> : null}
                            {a.restore_reason ? (
                              <p className="mt-1 text-[11px] text-muted">{a.restore_reason}</p>
                            ) : null}
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              {canReverse &&
                              assessWaiveLateIncreaseEligibility({
                                status: a.status,
                                pricingRule: a.pricing_rule,
                                increasePercent: a.increase_percent,
                                baseAmount: a.base_amount,
                                lateAmount: a.late_amount,
                                remainingDue: a.remaining_due,
                                alreadyWaived: Boolean(a.penalty_waived_at),
                              }).ok ? (
                                <AdminSecondaryButton
                                  type="button"
                                  disabled={waiveBusyId === a.id}
                                  onClick={() => void handleCancelPenalty(a)}
                                >
                                  {t('admin.sfCancelPenaltyAction', {
                                    pct: String(supportFeePenaltyCancelLabelPct(a.increase_percent)),
                                  })}
                                </AdminSecondaryButton>
                              ) : null}
                              {isOpening ? null : canPay && status !== 'void' && voidElig.ok ? (
                                <AdminSecondaryButton
                                  type="button"
                                  data-void-assessment-id={a.id}
                                  data-void-property-id={String(a.property_id)}
                                  data-void-apartment={aptNo}
                                  onClick={() => {
                                    clearRestorePanel();
                                    setVoidTarget(
                                      buildSupportFeeVoidTarget({ assessment: a, apartmentNumber: aptNo }),
                                    );
                                    setVoidReason('');
                                    setVoidAptConfirm('');
                                    setVoidConfirm(false);
                                  }}
                                >
                                  {t('admin.feeVoidAssessment')}
                                </AdminSecondaryButton>
                              ) : canPay && status === 'void' && restoreElig.ok ? (
                                <AdminSecondaryButton
                                  type="button"
                                  data-restore-assessment-id={a.id}
                                  data-restore-property-id={String(a.property_id)}
                                  data-restore-apartment={aptNo}
                                  onClick={() => {
                                    clearVoidPanel();
                                    setRestoreTarget(
                                      buildSupportFeeRestoreTarget({
                                        assessment: a,
                                        apartmentNumber: aptNo,
                                        restoreAmount: restoreElig.restoreAmount,
                                      }),
                                    );
                                    setRestoreReason('');
                                    setRestoreAptConfirm('');
                                    setRestoreConfirm(false);
                                  }}
                                >
                                  {t('admin.feeRestoreAssessment')}
                                </AdminSecondaryButton>
                              ) : status === 'void' ? (
                                <span className="text-[11px] text-muted">
                                  {!restoreElig.ok ? t('admin.feeRestoreBlocked') : t('admin.feeVoidedBadge')}
                                </span>
                              ) : !voidElig.ok && status !== 'corrected' ? (
                                <span className="text-[11px] text-muted">{t('admin.feeVoidBlockedPaid')}</span>
                              ) : null}
                            </div>
                          </td>
                        </tr>,
                      ];
                    })}
                  </tbody>
                </table>
              </AdminTableShell>
            </div>
          )}
          {canPay && voidTarget && voidTarget.propertyId === pid
            ? renderActionPanel('void', voidTarget, voidTarget.remainingDue)
            : null}
          {canPay && restoreTarget && restoreTarget.propertyId === pid
            ? renderActionPanel('restore', restoreTarget, restoreTarget.restoreAmount)
            : null}
        </div>

        {/* Payments */}
        <div className={cardClass}>
          <p className={labelClass}>{t('admin.feeCardPayments')}</p>
          {renderReversePanel()}
          {cardLoading ? (
            <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
          ) : cardPayments.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.feeNoLedger')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.feePayDate')}</th>
                      <th className={adminTableCellClass}>{t('admin.kind')}</th>
                      <th className={adminTableCellClass}>{t('admin.amount')}</th>
                      <th className={adminTableCellClass}>{t('admin.feePayAppliedYears')}</th>
                      <th className={adminTableCellClass}>{t('admin.status')}</th>
                      <th className={`${adminTableCellClass} w-[9.5rem] text-center`}>{t('receipt.document')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cardPayments.map((row) => {
                      const reversed = reversedIds.has(row.id);
                      return (
                        <tr key={row.id} className={adminTableRowClass}>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatOwnerDateTime(row.created_at, locale)}
                          </td>
                          <td className={adminTableCellClass}>{t(supportLedgerKindLabelKey(row.kind))}</td>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatEurAmount(row.amount, locale)}
                          </td>
                          <td className={`${adminTableCellClass} tabular-nums`}>{yearsLabel(row, cardAlloc)}</td>
                          <td className={adminTableCellClass}>
                            {isSupportPaymentReversible(row.kind) && reversed ? (
                              <StatusBadge label={t('admin.feeReversedBadge')} tone="warning" />
                            ) : isSupportPaymentReversible(row.kind) && canReverse ? (
                              <AdminSecondaryButton
                                type="button"
                                onClick={() => {
                                  setReverseLedgerId(row.id);
                                  setReverseReason('');
                                  setReverseConfirm(false);
                                }}
                              >
                                {t('admin.feeReversePayment')}
                              </AdminSecondaryButton>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className={`${adminTableCellClass} align-middle text-center`}>
                            {row.kind === 'payment' ? (
                              <LedgerPaymentReceiptCell
                                supabase={supabase}
                                module="support_fee"
                                ledgerId={String(row.id)}
                                kind={row.kind}
                                onFillUk={goFillUk}
                              />
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </AdminTableShell>
            </div>
          )}
        </div>

        {/* History */}
        <div className={cardClass}>
          <p className={labelClass}>{t('admin.feeCardHistory')}</p>
          <p className="mt-1 text-xs text-muted">{t('admin.sfOpsHistoryHint')}</p>
          {cardLoading ? (
            <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
          ) : historyRows.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.feeNoLedger')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[36rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.date')}</th>
                      <th className={adminTableCellClass}>{t('admin.kind')}</th>
                      <th className={adminTableCellClass}>{t('admin.amount')}</th>
                      <th className={adminTableCellClass}>{t('admin.sfHistAuthor')}</th>
                      <th className={adminTableCellClass}>{t('admin.sfHistBasis')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRows.map((h) => (
                      <tr key={h.id} className={adminTableRowClass}>
                        <td className={adminTableCellClass}>{formatOwnerDateTime(h.createdAt, locale)}</td>
                        <td className={adminTableCellClass}>
                          <div>{t(supportFeeHistoryKindLabelKey(h.historyKind))}</div>
                          {h.period ? <div className="text-[10px] text-muted">{h.period}</div> : null}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatEurAmount(h.amount, locale)}
                        </td>
                        <td className={`${adminTableCellClass} max-w-[10rem] truncate text-xs`}>
                          {h.author ?? '—'}
                        </td>
                        <td className={`${adminTableCellClass} max-w-[14rem] text-xs text-secondary`}>
                          {h.basis ? <span className="line-clamp-2">{h.basis}</span> : '—'}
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
    !financeOnly &&
    (tab === 'overview' || tab === 'payments' || tab === 'charges') &&
    view === 'card' &&
    propertyId !== '' &&
    payPopupId === '';

  const payPopupProperty =
    payPopupId === '' ? null : properties.find((p) => p.id === payPopupId) ?? null;

  if (financeOnly) {
    return (
      <div className="space-y-4">
        {dialog}
        {alerts}
        {renderPayments()}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {dialog}
      {tabBar}
      {tab !== 'charges' && tab !== 'terms' ? launchNotice : null}
      {showCard ? (
        renderCard()
      ) : (
        <>
          {alerts}
          {tab === 'overview'
            ? renderOverview()
            : tab === 'charges'
              ? renderCharges()
              : tab === 'payments'
                ? renderPayments()
                : tab === 'history'
                  ? renderHistory()
                  : tab === 'terms'
                    ? null
                    : renderOverview()}
          {/* Keep policy editor mounted across SF tabs so draft edits are not lost. */}
          <div className={tab === 'terms' ? 'block' : 'hidden'} aria-hidden={tab !== 'terms'}>
            <AdminSupportFeePolicyEditor
              supabase={supabase}
              canRate={canEditPolicy}
              initialYear={chargeYear}
              onYearChange={(y) => {
                setChargeYearTouched(true);
                setChargeYear(y);
              }}
              onChanged={async () => {
                await loadYearCtx(chargeYear);
                await onReload?.();
              }}
            />
          </div>
        </>
      )}
      {/* Keep popup mounted when opened from payments while card is closed */}
      {payPopupId !== '' && tab !== 'payments' ? (
        <AdminModal
          open
          size="lg"
          title={t('admin.recordPayment')}
          titleMeta={
            payPopupProperty ? (
              <span>
                {formatPropertyIdentity(payPopupProperty, t)}
                {' · '}
                {t('admin.fee')}
              </span>
            ) : null
          }
          closeLabel={t('common.close')}
          onClose={() => void closePayPopup()}
          onRequestClose={() => void closePayPopup()}
          returnFocusRef={payReturnFocusRef}
          entityKey={payPopupId}
        >
          <p className="text-sm text-muted">{t('common.loading')}</p>
        </AdminModal>
      ) : null}
    </div>
  );
}
