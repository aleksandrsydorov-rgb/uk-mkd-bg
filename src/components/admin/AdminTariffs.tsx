'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { ownerVisibleError } from '@/lib/ownerError';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import {
  applicationYearFromValidFrom,
  canCancelTariffVersionInUi,
  canPublishSupportTariff,
  canPublishUtilityTariff,
  capitalRepairAllowedApplicationYears,
  capitalRepairHasCurrentTariff,
  capitalRepairPlannedApplicationYear,
  capitalRepairPublishValidFrom,
  defaultCapitalRepairPublishIntent,
  defaultSupportFeePublishIntent,
  formatTariffRate,
  normalizeTariffHistoryRow,
  normalizeTariffListRow,
  sofiaCurrentYear,
  sofiaTodayIsoDate,
  supportFeeAllowedApplicationYears,
  supportFeeHasCurrentTariff,
  supportFeePlannedApplicationYear,
  supportFeePublishValidFrom,
  tariffHasMultiComponentRates,
  tariffShowsDualSubject,
  validateCapitalRepairPublishInput,
  validateSupportFeePublishInput,
  type CapitalRepairPublishIntent,
  type SupportFeePublishIntent,
  type TariffHistoryRow,
  type TariffListRow,
  parseTariffKey,
  parseTariffTab,
  resolveTariffPanelTab,
  type TariffPanelTab,
  type TariffTab,
  TARIFF_KEYS,
} from '@/lib/tariffs';
import { tariffKeysForModules, type FirstRunTariffKey } from '@/lib/firstRun';
import { canApproveElectricityLegalMonth } from '@/lib/electricity';
import {
  AdminPageHeader,
  AdminCard,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
  adminFieldClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { AdminSupportFeePolicyEditor } from '@/components/admin/AdminSupportFeePolicyEditor';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { Pencil, Settings } from 'lucide-react';

type DecisionOption = {
  id: string;
  decision_number: string;
  title: string;
};

function unitSuffix(row: Pick<TariffListRow, 'unit_code' | 'tariff_key' | 'calculation_type' | 'billing_period'>, t: (key: string) => string) {
  if (row.tariff_key === 'internet') return t('admin.tcUnitInternet');
  if (row.tariff_key === 'capital_repair' || row.unit_code === 'm2') return t('admin.perSqmYear');
  if (row.unit_code === 'item' && row.billing_period === 'year') return t('admin.tcUnitAptYear');
  if (row.unit_code === 'm3') return `€/${t('admin.tcUnitM3')}`;
  if (row.unit_code === 'kwh') return `€/${t('admin.tcUnitKwh')}`;
  return row.unit_code;
}

function RatesDisplay({
  rates,
  componentKeys,
  locale,
  t,
  empty = false,
  size = 'compact',
  unitLabel,
}: {
  rates: Record<string, number> | null;
  componentKeys: string[];
  locale: string;
  t: (key: string) => string;
  empty?: boolean;
  size?: 'compact' | 'large';
  /** Optional unit shown after a single-rate value (e.g. €/м² в год). */
  unitLabel?: string;
}) {
  const valueClass =
    size === 'large'
      ? 'text-2xl font-semibold tabular-nums tracking-tight text-foreground'
      : 'text-base font-semibold tabular-nums tracking-tight text-foreground';
  const emptyClass =
    size === 'large'
      ? 'text-2xl font-semibold tabular-nums text-foreground'
      : 'text-base font-semibold tabular-nums text-foreground';

  if (empty || !rates) {
    return <p className={emptyClass}>—</p>;
  }

  if (componentKeys.includes('package_30') && componentKeys.includes('day')) {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.internetTariffPackage30')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.package_30, locale)}</p>
          <p className="mt-0.5 text-xs text-muted">{t('admin.internetTariffCalendarHint')}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.internetTariffDay24')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.day, locale)}</p>
          <p className="mt-0.5 text-xs text-muted">{t('admin.internetTariffCalendarHint')}</p>
        </div>
      </div>
    );
  }

  if (componentKeys.includes('day') && componentKeys.includes('month')) {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.tcCompDay')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.day, locale)}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.tcCompMonth')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.month, locale)}</p>
        </div>
      </div>
    );
  }

  if (componentKeys.includes('month') && !componentKeys.includes('day') && !componentKeys.includes('night')) {
    return (
      <p className={valueClass}>
        {formatTariffRate(rates.month, locale)}
        <span className="ml-1.5 text-sm font-normal text-muted">/ {t('admin.tcCompMonth')}</span>
      </p>
    );
  }

  const isDual = componentKeys.includes('day') || componentKeys.includes('night');
  if (isDual) {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.tcCompDay')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.day, locale)}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2.5">
          <p className="text-xs text-muted">{t('admin.tcCompNight')}</p>
          <p className={`mt-1 ${valueClass}`}>{formatTariffRate(rates.night, locale)}</p>
        </div>
      </div>
    );
  }

  const key = componentKeys[0] ?? 'base';
  return (
    <p className={valueClass}>
      {formatTariffRate(rates[key], locale)}
      {unitLabel ? <span className="ml-1.5 text-sm font-normal text-muted">{unitLabel}</span> : null}
    </p>
  );
}

function basisLabel(basis: string | null, t: (key: string) => string) {
  if (basis === 'general_meeting') return t('admin.tcBasisGm');
  if (basis === 'external_decision') return t('admin.tcBasisExternal');
  if (basis === 'supplier_notice') return t('admin.tcBasisSupplier');
  if (basis === 'legacy_import') return t('admin.tcBasisLegacy');
  return basis || '—';
}

function TariffRateLine({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border py-2.5">
      <span className="text-sm text-secondary">{label}</span>
      <span className="min-w-0 text-right text-sm font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </span>
    </div>
  );
}

function formatSubjectRateValue(
  rates: Record<string, number> | null | undefined,
  key: string,
  locale: string,
  empty: boolean,
  unitLabel?: string,
): string {
  if (empty || !rates || rates[key] == null || Number.isNaN(Number(rates[key]))) {
    return '—';
  }
  const formatted = formatTariffRate(rates[key], locale);
  return unitLabel ? `${formatted} ${unitLabel}` : formatted;
}

function CurrentTariffRatesBlock({
  row,
  locale,
  t,
  hasCurrent,
}: {
  row: TariffListRow;
  locale: string;
  t: (key: string) => string;
  hasCurrent: boolean;
}) {
  const multi = tariffHasMultiComponentRates(row.component_keys);
  const dual = tariffShowsDualSubject(row.tariff_key);
  const unitLabel =
    hasCurrent && !multi ? unitSuffix(row, t) : undefined;

  if (dual) {
    const naturalRates = row.current_rates;
    const legalRates = row.current_rates_legal ?? row.current_rates;
    const rateKey = row.component_keys[0] ?? 'base';
    return (
      <div className="space-y-0">
        <TariffRateLine
          label={`${t('admin.tcRateLabel')} · ${t('admin.tcSubjectNatural')}`}
          value={formatSubjectRateValue(naturalRates, rateKey, locale, !hasCurrent, unitLabel)}
        />
        <TariffRateLine
          label={`${t('admin.tcRateLabel')} · ${t('admin.tcSubjectLegal')}`}
          value={formatSubjectRateValue(legalRates, rateKey, locale, !hasCurrent, unitLabel)}
        />
      </div>
    );
  }

  if (multi) {
    const lines: ReactNode[] = [];
    const elNatural =
      row.tariff_key === 'electricity' ? ` · ${t('admin.tcSubjectNatural')}` : '';
    if (row.component_keys.includes('package_30')) {
      lines.push(
        <TariffRateLine
          key="package_30"
          label={t('admin.internetTariffPackage30')}
          value={formatSubjectRateValue(row.current_rates, 'package_30', locale, !hasCurrent)}
        />,
      );
    }
    if (row.component_keys.includes('day')) {
      lines.push(
        <TariffRateLine
          key="day"
          label={
            row.component_keys.includes('package_30')
              ? t('admin.internetTariffDay24')
              : `${t('admin.tcCompDay')}${elNatural}`
          }
          value={formatSubjectRateValue(row.current_rates, 'day', locale, !hasCurrent)}
        />,
      );
    }
    if (row.component_keys.includes('night')) {
      lines.push(
        <TariffRateLine
          key="night"
          label={`${t('admin.tcCompNight')}${elNatural}`}
          value={formatSubjectRateValue(row.current_rates, 'night', locale, !hasCurrent)}
        />,
      );
    }
    if (row.component_keys.includes('month') && !row.component_keys.includes('day')) {
      lines.push(
        <TariffRateLine
          key="month"
          label={t('admin.tcCompMonth')}
          value={formatSubjectRateValue(row.current_rates, 'month', locale, !hasCurrent)}
        />,
      );
    }
    return <div className="space-y-0">{lines}</div>;
  }

  const rateKey = row.component_keys[0] ?? 'base';
  return (
    <TariffRateLine
      label={t('admin.tcRateLabel')}
      value={formatSubjectRateValue(row.current_rates, rateKey, locale, !hasCurrent, unitLabel)}
    />
  );
}

/** Meeting decision from system list, or free-text basis when the decision is outside the app. */
function resolveOwnersMeetingBasis(form: {
  basis_mode: 'general_meeting' | 'external_decision';
  decision_id: string;
  basis_reference: string;
}): {
  basis_type: 'general_meeting' | 'external_decision';
  decision_id: string | null;
  basis_reference: string | null;
  errorKey?: string;
} {
  const decisionId = form.decision_id.trim();
  const reference = form.basis_reference.trim();
  if (form.basis_mode === 'external_decision') {
    if (!reference) return { basis_type: 'external_decision', decision_id: null, basis_reference: null, errorKey: 'admin.tcErrBasisReference' };
    return { basis_type: 'external_decision', decision_id: null, basis_reference: reference };
  }
  // general_meeting: prefer linked decision; otherwise text for out-of-system decision.
  if (decisionId) {
    return {
      basis_type: 'general_meeting',
      decision_id: decisionId,
      basis_reference: reference || null,
    };
  }
  if (reference) {
    return {
      basis_type: 'external_decision',
      decision_id: null,
      basis_reference: reference,
    };
  }
  return {
    basis_type: 'general_meeting',
    decision_id: null,
    basis_reference: null,
    errorKey: 'admin.tcErrDecisionOrRef',
  };
}

function canPublishRow(row: TariffListRow, canSupport: boolean, canUtility: boolean): boolean {
  if (row.tariff_key === 'support_fee' || row.tariff_key === 'capital_repair') return canSupport;
  if (row.tariff_key === 'water' || row.tariff_key === 'electricity' || row.tariff_key === 'internet') {
    return canUtility;
  }
  return false;
}

export function AdminTariffs({
  supabase,
  locale,
  staffRole,
  staffActive,
  enabledModules,
  tab: tabRaw,
  onTabChange,
  policyYear: policyYearRaw,
  focusTariffKey: focusTariffKeyRaw,
  returnSearch,
}: {
  supabase: SupabaseClient<Database>;
  locale: string;
  staffRole: string;
  staffActive: boolean;
  /** Installed building modules — tariff cards follow the same keys as first-run. */
  enabledModules?: {
    water?: boolean;
    electricity?: boolean;
    internet?: boolean;
    support_fee?: boolean;
    capital_repair?: boolean;
  };
  /** URL tab when wired from admin shell (`annual_policy` = support-fee yearly policy). */
  tab?: string | null;
  onTabChange?: (tab: TariffTab) => void;
  /** Billing year for «Годовая политика» when opened from SF charges. */
  policyYear?: number | null;
  /** Deep-link highlight / scroll target (`?tariff=water`). */
  focusTariffKey?: string | null;
  /** Encoded prior admin query (`?return=…`) for back to the caller register. */
  returnSearch?: string | null;
}) {
  const focusTariffKey = parseTariffKey(focusTariffKeyRaw);
  const { t } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const supportFeeModuleOn = enabledModules?.support_fee !== false;
  const [localTab, setLocalTab] = useState<TariffTab>(() => parseTariffTab(tabRaw));
  const requestedTab = tabRaw != null ? parseTariffTab(tabRaw) : localTab;
  const panelTab: TariffPanelTab = resolveTariffPanelTab(
    requestedTab === 'annual_policy' && !supportFeeModuleOn ? 'support_fee' : requestedTab,
    focusTariffKey,
  );
  /** Legacy URL `annual_policy` (or Configure) opens the existing policy editor in the SF tab. */
  const [policyEditorOpen, setPolicyEditorOpen] = useState(
    () => parseTariffTab(tabRaw) === 'annual_policy',
  );
  const [policyTabRawSeen, setPolicyTabRawSeen] = useState(tabRaw);
  if (tabRaw !== policyTabRawSeen) {
    setPolicyTabRawSeen(tabRaw);
    if (parseTariffTab(tabRaw) === 'annual_policy') setPolicyEditorOpen(true);
  }
  function selectTab(next: TariffPanelTab | TariffTab) {
    if (next !== 'support_fee' && next !== 'annual_policy') setPolicyEditorOpen(false);
    if (onTabChange) onTabChange(next as TariffTab);
    else setLocalTab(next as TariffTab);
  }
  const [rows, setRows] = useState<TariffListRow[]>([]);
  const [historyTariffId, setHistoryTariffId] = useState<string | null>(null);
  const [history, setHistory] = useState<TariffHistoryRow[]>([]);
  const [historySubject, setHistorySubject] = useState<'natural' | 'legal'>('natural');
  const [elLegalHistory, setElLegalHistory] = useState<
    {
      id: string;
      billing_year: number;
      billing_month: number;
      day_rate_eur_per_kwh: number;
      night_rate_eur_per_kwh: number;
      approved_at: string;
      approved_by_email: string;
      event_kind: string;
      reason: string | null;
    }[]
  >([]);
  const [decisions, setDecisions] = useState<DecisionOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishKey, setPublishKey] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [elLegalMonth, setElLegalMonth] = useState<{
    billing_year: number;
    billing_month: number;
    day_rate_eur_per_kwh: number | null;
    night_rate_eur_per_kwh: number | null;
    approved_at: string | null;
    pending_count?: number;
  } | null>(null);
  const [elLegalDayDraft, setElLegalDayDraft] = useState('');
  const [elLegalNightDraft, setElLegalNightDraft] = useState('');
  const [elLegalReasonDraft, setElLegalReasonDraft] = useState('');
  const [elLegalEditing, setElLegalEditing] = useState(false);
  const [elLegalBusy, setElLegalBusy] = useState(false);
  const [elLegalNotice, setElLegalNotice] = useState<string | null>(null);

  const canSupport = canPublishSupportTariff(staffRole, staffActive);
  const canUtility = canPublishUtilityTariff(staffRole, staffActive);
  const canApproveElLegalMonth = canApproveElectricityLegalMonth(staffRole, staffActive);
  const today = sofiaTodayIsoDate();
  const currentYear = sofiaCurrentYear();
  const nextYear = currentYear + 1;

  const [supportIntent, setSupportIntent] = useState<SupportFeePublishIntent>('activation');
  const [capitalIntent, setCapitalIntent] = useState<CapitalRepairPublishIntent>('activation');
  const [supportForm, setSupportForm] = useState({
    rate: '',
    rate_legal: '',
    application_year: String(nextYear),
    amend_valid_from: today,
    basis_mode: 'general_meeting' as 'general_meeting' | 'external_decision',
    decision_id: '',
    basis_reference: '',
    basis_date: today,
    basis_note: '',
    quantity_basis: 'gross_area' as 'gross_area' | 'ideal_parts_area',
  });
  const [waterForm, setWaterForm] = useState({
    rate: '',
    rate_legal: '',
    valid_from: today,
    basis_reference: '',
    basis_date: today,
    basis_note: '',
  });
  const [elForm, setElForm] = useState({
    day: '',
    night: '',
    day_legal: '',
    night_legal: '',
    valid_from: today,
    basis_reference: '',
    basis_date: today,
    basis_note: '',
  });
  const [internetForm, setInternetForm] = useState({
    package_30: '',
    day: '',
    valid_from: today,
    basis_reference: '',
    basis_date: today,
    basis_note: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tariffsRes, legalMonthRes] = await Promise.all([
        supabase.rpc('list_tariffs', {
          p_module_key: null,
          p_active_only: true,
          p_limit: 50,
        }),
        supabase.rpc('admin_get_electricity_legal_month_rate'),
      ]);
      if (tariffsRes.error) {
        if (
          isMissingRelation(tariffsRes.error, 'list_tariffs') ||
          isMissingRelation(tariffsRes.error, 'tariff_catalog')
        ) {
          setRows([]);
          return;
        }
        throw tariffsRes.error;
      }
      setRows(
        ((tariffsRes.data as Record<string, unknown>[] | null) ?? []).map(normalizeTariffListRow),
      );
      if (!legalMonthRes.error && legalMonthRes.data?.[0]) {
        const row = legalMonthRes.data[0];
        setElLegalMonth({
          billing_year: row.billing_year,
          billing_month: row.billing_month,
          day_rate_eur_per_kwh: row.day_rate_eur_per_kwh,
          night_rate_eur_per_kwh: row.night_rate_eur_per_kwh,
          approved_at: row.approved_at,
          pending_count: row.pending_count,
        });
        if (row.day_rate_eur_per_kwh == null) setElLegalDayDraft('');
        if (row.night_rate_eur_per_kwh == null) setElLegalNightDraft('');
      } else {
        setElLegalMonth(null);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  const loadHistory = useCallback(
    async (tariffId: string) => {
      setError(null);
      try {
        const { data, error: rpcErr } = await supabase.rpc('list_tariff_history', {
          p_tariff_id: tariffId,
          p_status: null,
          p_valid_from_from: null,
          p_valid_from_to: null,
          p_cursor_valid_from: null,
          p_cursor_id: null,
          p_limit: 50,
        });
        if (rpcErr) throw rpcErr;
        setHistory(((data as Record<string, unknown>[] | null) ?? []).map(normalizeTariffHistoryRow));
      } catch (e: unknown) {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
        setHistory([]);
      }
    },
    [supabase, t],
  );

  const loadElLegalHistory = useCallback(async () => {
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_list_electricity_legal_month_rates', {
        p_limit: 50,
      });
      if (rpcErr) throw rpcErr;
      setElLegalHistory(
        (data ?? []).map((row) => ({
          id: row.id,
          billing_year: row.billing_year,
          billing_month: row.billing_month,
          day_rate_eur_per_kwh: Number(row.day_rate_eur_per_kwh),
          night_rate_eur_per_kwh: Number(row.night_rate_eur_per_kwh),
          approved_at: row.approved_at,
          approved_by_email: row.approved_by_email,
          event_kind: row.event_kind ?? 'approve',
          reason: row.reason ?? null,
        })),
      );
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setElLegalHistory([]);
    }
  }, [supabase, t]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (!canSupport) return;
    let cancelled = false;
    (async () => {
      const { data, error: qErr } = await supabase
        .from('general_meeting_decisions')
        .select('id, decision_number, title')
        .order('created_at', { ascending: false })
        .limit(100);
      if (cancelled || qErr) return;
      setDecisions((data as DecisionOption[] | null) ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [canSupport, supabase]);

  useEffect(() => {
    if (panelTab !== 'history' || !historyTariffId) return;
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      const tariffKey = rows.find((r) => r.tariff_id === historyTariffId)?.tariff_key;
      if (tariffKey === 'electricity' && historySubject === 'legal') {
        await loadElLegalHistory();
        return;
      }
      await loadHistory(historyTariffId);
    })();
    return () => {
      cancelled = true;
    };
  }, [panelTab, historyTariffId, historySubject, loadHistory, loadElLegalHistory, rows]);

  const allowedTariffKeys = useMemo(() => {
    // Explicit map from admin page: only installed modules. Omitted prop → show all known keys.
    const flags = enabledModules
      ? {
          water: enabledModules.water === true,
          electricity: enabledModules.electricity === true,
          internet: enabledModules.internet === true,
          support_fee: enabledModules.support_fee !== false,
          capital_repair: enabledModules.capital_repair !== false,
        }
      : {
          water: true,
          electricity: true,
          internet: true,
          support_fee: true,
          capital_repair: true,
        };
    return new Set<FirstRunTariffKey>(tariffKeysForModules(flags));
  }, [enabledModules]);

  const visibleRows = useMemo(() => {
    const filtered = rows.filter((r) => allowedTariffKeys.has(r.tariff_key as FirstRunTariffKey));
    if (!focusTariffKey) return filtered;
    return [...filtered].sort((a, b) => {
      if (a.tariff_key === focusTariffKey) return -1;
      if (b.tariff_key === focusTariffKey) return 1;
      return 0;
    });
  }, [rows, allowedTariffKeys, focusTariffKey]);

  useEffect(() => {
    if (!focusTariffKey || loading || panelTab !== focusTariffKey) return;
    const el = document.getElementById(`tariff-card-${focusTariffKey}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (typeof el.focus === 'function') el.focus({ preventScroll: true });
  }, [focusTariffKey, loading, panelTab, visibleRows]);

  const byKey = useMemo(() => {
    const m = new Map<string, TariffListRow>();
    for (const r of visibleRows) m.set(r.tariff_key, r);
    return m;
  }, [visibleRows]);

  async function publishSupport(e: React.FormEvent) {
    e.preventDefault();
    const tariff = byKey.get('support_fee');
    if (!tariff || !canSupport) return;
    setBusy(true);
    setError(null);
    try {
      const rate = Number(supportForm.rate);
      const rateLegal = Number(supportForm.rate_legal.trim() || supportForm.rate);
      if (!(rate > 0) || !(rateLegal > 0)) throw new Error(t('admin.tcErrRate'));
      const year = Number(supportForm.application_year);
      const validation = validateSupportFeePublishInput({
        intent: supportIntent,
        applicationYear: year,
        validFrom: supportForm.amend_valid_from,
        hasCurrentTariff: supportFeeHasCurrentTariff(tariff),
        todayIso: today,
      });
      if (!validation.ok) throw new Error(t(validation.errorKey));
      if (!supportForm.basis_date) throw new Error(t('admin.tcErrBasisDate'));
      const basis = resolveOwnersMeetingBasis(supportForm);
      if (basis.errorKey) throw new Error(t(basis.errorKey));
      const { error: rpcErr } = await supabase.rpc('publish_tariff_version', {
        p_tariff_id: tariff.tariff_id,
        p_rates: { natural: { base: rate }, legal: { base: rateLegal } },
        p_basis_type: basis.basis_type,
        p_basis_note: supportForm.basis_note.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_application_year: year,
        p_valid_from: supportFeePublishValidFrom({
          intent: supportIntent,
          applicationYear: year,
          amendValidFrom: supportForm.amend_valid_from,
        }),
        p_basis_reference: basis.basis_reference,
        p_basis_date: supportForm.basis_date,
        p_decision_id: basis.decision_id,
        p_quantity_basis: supportForm.quantity_basis,
      });
      if (rpcErr) throw rpcErr;
      setPublishKey(null);
      setSupportForm((f) => ({
        ...f,
        rate: '',
        rate_legal: '',
        basis_note: '',
        basis_reference: '',
        decision_id: '',
        quantity_basis: 'gross_area',
      }));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function publishCapital(e: React.FormEvent) {
    e.preventDefault();
    const tariff = byKey.get('capital_repair');
    if (!tariff || !canSupport) return;
    setBusy(true);
    setError(null);
    try {
      const rate = Number(supportForm.rate);
      const rateLegal = Number(supportForm.rate_legal.trim() || supportForm.rate);
      if (!(rate > 0) || !(rateLegal > 0)) throw new Error(t('admin.tcErrRate'));
      const year = Number(supportForm.application_year);
      const validation = validateCapitalRepairPublishInput({
        intent: capitalIntent,
        applicationYear: year,
        validFrom: supportForm.amend_valid_from,
        hasCurrentTariff: capitalRepairHasCurrentTariff(tariff),
        todayIso: today,
      });
      if (!validation.ok) throw new Error(t(validation.errorKey));
      if (!supportForm.basis_date) throw new Error(t('admin.tcErrBasisDate'));
      const basis = resolveOwnersMeetingBasis(supportForm);
      if (basis.errorKey) throw new Error(t(basis.errorKey));
      const { error: rpcErr } = await supabase.rpc('publish_tariff_version', {
        p_tariff_id: tariff.tariff_id,
        p_rates: { natural: { base: rate }, legal: { base: rateLegal } },
        p_basis_type: basis.basis_type,
        p_basis_note: supportForm.basis_note.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_application_year: year,
        p_valid_from: capitalRepairPublishValidFrom({
          intent: capitalIntent,
          applicationYear: year,
          amendValidFrom: supportForm.amend_valid_from,
        }),
        p_basis_reference: basis.basis_reference,
        p_basis_date: supportForm.basis_date,
        p_decision_id: basis.decision_id,
      });
      if (rpcErr) throw rpcErr;
      setPublishKey(null);
      setSupportForm((f) => ({ ...f, rate: '', rate_legal: '', basis_note: '', basis_reference: '', decision_id: '' }));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function publishWater(e: React.FormEvent) {
    e.preventDefault();
    const tariff = byKey.get('water');
    if (!tariff || !canUtility) return;
    setBusy(true);
    setError(null);
    try {
      const rate = Number(waterForm.rate);
      const rateLegal = Number(waterForm.rate_legal.trim() || waterForm.rate);
      if (!(rate >= 0) || Number.isNaN(rate) || !(rateLegal >= 0) || Number.isNaN(rateLegal)) {
        throw new Error(t('admin.tcErrRate'));
      }
      if (!waterForm.valid_from || waterForm.valid_from < today) throw new Error(t('admin.tcErrValidFrom'));
      if (!waterForm.basis_reference.trim()) throw new Error(t('admin.tcErrSupplierRef'));
      const { error: rpcErr } = await supabase.rpc('publish_tariff_version', {
        p_tariff_id: tariff.tariff_id,
        p_rates: { natural: { base: rate }, legal: { base: rateLegal } },
        p_basis_type: 'supplier_notice',
        p_basis_note: waterForm.basis_note.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_application_year: null,
        p_valid_from: waterForm.valid_from,
        p_basis_reference: waterForm.basis_reference.trim(),
        p_basis_date: waterForm.basis_date || null,
        p_decision_id: null,
      });
      if (rpcErr) throw rpcErr;
      setPublishKey(null);
      setWaterForm((f) => ({ ...f, rate: '', rate_legal: '', basis_note: '' }));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function publishElectricity(e: React.FormEvent) {
    e.preventDefault();
    const tariff = byKey.get('electricity');
    if (!tariff || !canUtility) return;
    setBusy(true);
    setError(null);
    try {
      const day = Number(elForm.day);
      const night = Number(elForm.night);
      if (Number.isNaN(day) || Number.isNaN(night) || day < 0 || night < 0) {
        throw new Error(t('admin.tcErrRate'));
      }
      if (!elForm.valid_from || elForm.valid_from < today) throw new Error(t('admin.tcErrValidFrom'));
      if (!elForm.basis_reference.trim()) throw new Error(t('admin.tcErrSupplierRef'));
      // Catalog holds natural-person rates only. Legal electricity is monthly on Readings.
      const { error: rpcErr } = await supabase.rpc('publish_tariff_version', {
        p_tariff_id: tariff.tariff_id,
        p_rates: {
          natural: { day, night },
          legal: { day, night },
        },
        p_basis_type: 'supplier_notice',
        p_basis_note: elForm.basis_note.trim(),
        p_idempotency_key: crypto.randomUUID(),
        p_application_year: null,
        p_valid_from: elForm.valid_from,
        p_basis_reference: elForm.basis_reference.trim(),
        p_basis_date: elForm.basis_date || null,
        p_decision_id: null,
      });
      if (rpcErr) throw rpcErr;
      setPublishKey(null);
      setElForm((f) => ({ ...f, day: '', night: '', day_legal: '', night_legal: '', basis_note: '' }));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function publishInternet(e: React.FormEvent) {
    e.preventDefault();
    const tariff = byKey.get('internet');
    if (!tariff || !canUtility) return;
    setBusy(true);
    setError(null);
    try {
      const package30 = Number(internetForm.package_30);
      const day = Number(internetForm.day);
      if (Number.isNaN(package30) || package30 < 0 || Number.isNaN(day) || day < 0) {
        throw new Error(t('admin.tcErrRate'));
      }
      if (!internetForm.valid_from || internetForm.valid_from < today) throw new Error(t('admin.tcErrValidFrom'));
      if (!internetForm.basis_reference.trim()) throw new Error(t('admin.tcErrSupplierRef'));
      const rates = { package_30: package30, day };
      const { error: assertErr } = await supabase.rpc('admin_assert_internet_rates_publishable', {
        p_rates: rates,
      });
      if (assertErr) throw assertErr;
      const { error: rpcErr } = await supabase.rpc('publish_tariff_version', {
        p_tariff_id: tariff.tariff_id,
        p_rates: { natural: rates, legal: rates },
        p_basis_type: 'supplier_notice',
        p_basis_note: internetForm.basis_note.trim(),
        p_basis_reference: internetForm.basis_reference.trim(),
        p_basis_date: internetForm.basis_date || null,
        p_idempotency_key: crypto.randomUUID(),
        p_application_year: null,
        p_valid_from: internetForm.valid_from,
        p_decision_id: null,
      });
      if (rpcErr) throw rpcErr;
      setPublishKey(null);
      setInternetForm((f) => ({ ...f, package_30: '', day: '', basis_note: '' }));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelId || !cancelReason.trim()) return;
    const ok = await confirm({
      title: t('admin.tcCancelConfirm'),
      confirmLabel: t('admin.tcCancel'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('cancel_future_tariff_version', {
        p_version_id: cancelId,
        p_reason: cancelReason.trim(),
        p_cancellation_idempotency_key: crypto.randomUUID(),
      });
      if (rpcErr) throw rpcErr;
      setCancelId(null);
      setCancelReason('');
      await load();
      if (historyTariffId) await loadHistory(historyTariffId);
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  function openPublish(key: string) {
    setPublishKey((prev) => (prev === key ? null : key));
    setCancelId(null);
    if (key === 'capital_repair') {
      const row = byKey.get('capital_repair');
      const intent = defaultCapitalRepairPublishIntent(row);
      setCapitalIntent(intent);
      const years = capitalRepairAllowedApplicationYears(intent);
      setSupportForm((f) => ({
        ...f,
        application_year: String(years[0] ?? capitalRepairPlannedApplicationYear()),
        amend_valid_from: today,
      }));
    } else if (key === 'support_fee') {
      const row = byKey.get('support_fee');
      const intent = defaultSupportFeePublishIntent(row);
      setSupportIntent(intent);
      const years = supportFeeAllowedApplicationYears(intent);
      setSupportForm((f) => ({
        ...f,
        application_year: String(years[0] ?? supportFeePlannedApplicationYear()),
        amend_valid_from: today,
      }));
    }
  }

  function applyCapitalIntent(intent: CapitalRepairPublishIntent) {
    setCapitalIntent(intent);
    const years = capitalRepairAllowedApplicationYears(intent);
    setSupportForm((f) => ({
      ...f,
      application_year: String(years[0] ?? nextYear),
      amend_valid_from: f.amend_valid_from || today,
    }));
  }

  function applySupportIntent(intent: SupportFeePublishIntent) {
    setSupportIntent(intent);
    const years = supportFeeAllowedApplicationYears(intent);
    setSupportForm((f) => ({
      ...f,
      application_year: String(years[0] ?? nextYear),
      amend_valid_from: f.amend_valid_from || today,
    }));
  }

  function openHistory(tariffId: string, subject: 'natural' | 'legal' = 'natural') {
    setHistoryTariffId(tariffId);
    setHistorySubject(subject);
    setPublishKey(null);
    selectTab('history');
  }

  const policyYearFocus =
    policyYearRaw != null && Number.isFinite(policyYearRaw) && policyYearRaw >= 2000
      ? Math.floor(policyYearRaw)
      : null;

  function renderPublishForm(key: string): ReactNode {
    if (key === 'support_fee' && canSupport) {
      const supportRow = byKey.get('support_fee');
      const hasCurrent = supportFeeHasCurrentTariff(supportRow);
      const supportYears = supportFeeAllowedApplicationYears(supportIntent);
      return (
        <form onSubmit={publishSupport} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-foreground sm:col-span-2">{t('admin.tcChangeRate')}</p>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcSupportIntent')}
            <select
              className={adminFieldClass}
              value={supportIntent}
              onChange={(e) => applySupportIntent(e.target.value as SupportFeePublishIntent)}
            >
              {!hasCurrent ? (
                <option value="activation">{t('admin.tcSupportIntentActivation')}</option>
              ) : null}
              <option value="next_year">{t('admin.tcSupportIntentNextYear')}</option>
              {hasCurrent ? (
                <option value="amend">{t('admin.tcSupportIntentAmend')}</option>
              ) : null}
            </select>
            <span className="text-xs text-muted">
              {supportIntent === 'activation'
                ? t('admin.tcSupportIntentActivationHint')
                : supportIntent === 'amend'
                  ? t('admin.tcSupportIntentAmendHint')
                  : t('admin.tcSupportIntentNextYearHint')}
            </span>
          </label>
          <fieldset className="grid gap-2 text-sm text-secondary sm:col-span-2">
            <legend className="font-medium text-foreground">{t('admin.tcQuantityBasis')}</legend>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="admin_sf_quantity_basis"
                checked={supportForm.quantity_basis === 'gross_area'}
                onChange={() => setSupportForm({ ...supportForm, quantity_basis: 'gross_area' })}
              />
              <span>
                <span className="font-medium text-foreground">{t('admin.tcQuantityBasisGross')}</span>
                <span className="mt-0.5 block text-xs text-muted">{t('admin.tcQuantityBasisGrossHint')}</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="admin_sf_quantity_basis"
                checked={supportForm.quantity_basis === 'ideal_parts_area'}
                onChange={() => setSupportForm({ ...supportForm, quantity_basis: 'ideal_parts_area' })}
              />
              <span>
                <span className="font-medium text-foreground">{t('admin.tcQuantityBasisIdeal')}</span>
                <span className="mt-0.5 block text-xs text-muted">{t('admin.tcQuantityBasisIdealHint')}</span>
              </span>
            </label>
          </fieldset>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcNewRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectNatural')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.01"
              min="0.01"
              value={supportForm.rate}
              onChange={(e) => setSupportForm({ ...supportForm, rate: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcNewRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectLegal')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.01"
              min="0.01"
              value={supportForm.rate_legal}
              onChange={(e) => setSupportForm({ ...supportForm, rate_legal: e.target.value })}
              placeholder={supportForm.rate || undefined}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcApplicationYear')}
            <select
              className={adminFieldClass}
              value={supportForm.application_year}
              onChange={(e) => setSupportForm({ ...supportForm, application_year: e.target.value })}
              required
            >
              {supportYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          {supportIntent === 'amend' ? (
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.tcValidFrom')}
              <input
                className={adminFieldClass}
                type="date"
                min={today}
                value={supportForm.amend_valid_from}
                onChange={(e) => setSupportForm({ ...supportForm, amend_valid_from: e.target.value })}
                required
              />
            </label>
          ) : null}
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasis')}
            <select
              className={adminFieldClass}
              value={supportForm.basis_mode}
              onChange={(e) =>
                setSupportForm({
                  ...supportForm,
                  basis_mode: e.target.value as 'general_meeting' | 'external_decision',
                  decision_id:
                    e.target.value === 'external_decision' ? '' : supportForm.decision_id,
                })
              }
            >
              <option value="general_meeting">{t('admin.tcBasisGm')}</option>
              <option value="external_decision">{t('admin.tcBasisExternal')}</option>
            </select>
            <span className="text-xs text-muted">{t('admin.tcBasisModeHint')}</span>
          </label>
          {supportForm.basis_mode === 'general_meeting' ? (
            <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
              {t('admin.tcDecision')}
              <select
                className={adminFieldClass}
                value={supportForm.decision_id}
                onChange={(e) => setSupportForm({ ...supportForm, decision_id: e.target.value })}
              >
                <option value="">{t('admin.tcDecisionPick')}</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.decision_number} · {d.title}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted">{t('admin.tcDecisionHint')}</span>
            </label>
          ) : null}
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisReference')}
            <input
              className={adminFieldClass}
              value={supportForm.basis_reference}
              onChange={(e) => setSupportForm({ ...supportForm, basis_reference: e.target.value })}
              required={
                supportForm.basis_mode === 'external_decision' || !supportForm.decision_id.trim()
              }
              placeholder={t('admin.tcBasisReferencePh')}
            />
            <span className="text-xs text-muted">
              {supportForm.basis_mode === 'general_meeting'
                ? t('admin.tcBasisReferenceHintGm')
                : t('admin.tcBasisReferenceHintExternal')}
            </span>
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcBasisDate')}
            <input
              className={adminFieldClass}
              type="date"
              value={supportForm.basis_date}
              onChange={(e) => setSupportForm({ ...supportForm, basis_date: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisNote')}
            <input
              className={adminFieldClass}
              value={supportForm.basis_note}
              onChange={(e) => setSupportForm({ ...supportForm, basis_note: e.target.value })}
            />
            <span className="text-xs text-muted">{t('admin.tcBasisNoteHintAnnual')}</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.tcPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" onClick={() => setPublishKey(null)}>
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      );
    }

    if (key === 'capital_repair' && canSupport) {
      const hasCurrentCapital = capitalRepairHasCurrentTariff(byKey.get('capital_repair'));
      const capitalYears = capitalRepairAllowedApplicationYears(capitalIntent);
      return (
        <form onSubmit={publishCapital} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-foreground sm:col-span-2">
            {t('admin.tcSetCapitalRate')}
          </p>
          <p className="text-xs text-muted sm:col-span-2">{t('admin.tcCapitalRateDesc')}</p>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcCapitalIntent')}
            <select
              className={adminFieldClass}
              value={capitalIntent}
              onChange={(e) => applyCapitalIntent(e.target.value as CapitalRepairPublishIntent)}
            >
              {!hasCurrentCapital ? (
                <option value="activation">{t('admin.tcCapitalIntentActivation')}</option>
              ) : null}
              <option value="next_year">{t('admin.tcCapitalIntentNextYear')}</option>
              {hasCurrentCapital ? (
                <option value="amend">{t('admin.tcCapitalIntentAmend')}</option>
              ) : null}
            </select>
            <span className="text-xs text-muted">
              {capitalIntent === 'activation'
                ? t('admin.tcCapitalIntentActivationHint')
                : capitalIntent === 'amend'
                  ? t('admin.tcCapitalIntentAmendHint')
                  : t('admin.tcCapitalIntentNextYearHint')}
            </span>
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcCapitalRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectNatural')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.01"
              min="0.01"
              value={supportForm.rate}
              onChange={(e) => setSupportForm({ ...supportForm, rate: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcCapitalRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectLegal')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.01"
              min="0.01"
              value={supportForm.rate_legal}
              onChange={(e) => setSupportForm({ ...supportForm, rate_legal: e.target.value })}
              placeholder={supportForm.rate || undefined}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcApplicationYear')}
            <select
              className={adminFieldClass}
              value={supportForm.application_year}
              onChange={(e) => setSupportForm({ ...supportForm, application_year: e.target.value })}
              required
            >
              {capitalYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          {capitalIntent === 'amend' ? (
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.tcValidFrom')}
              <input
                className={adminFieldClass}
                type="date"
                min={today}
                value={supportForm.amend_valid_from}
                onChange={(e) => setSupportForm({ ...supportForm, amend_valid_from: e.target.value })}
                required
              />
            </label>
          ) : null}
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasis')}
            <select
              className={adminFieldClass}
              value={supportForm.basis_mode}
              onChange={(e) =>
                setSupportForm({
                  ...supportForm,
                  basis_mode: e.target.value as 'general_meeting' | 'external_decision',
                  decision_id:
                    e.target.value === 'external_decision' ? '' : supportForm.decision_id,
                })
              }
            >
              <option value="general_meeting">{t('admin.tcBasisGm')}</option>
              <option value="external_decision">{t('admin.tcBasisExternal')}</option>
            </select>
            <span className="text-xs text-muted">{t('admin.tcBasisModeHint')}</span>
          </label>
          {supportForm.basis_mode === 'general_meeting' ? (
            <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
              {t('admin.tcDecision')}
              <select
                className={adminFieldClass}
                value={supportForm.decision_id}
                onChange={(e) => setSupportForm({ ...supportForm, decision_id: e.target.value })}
              >
                <option value="">{t('admin.tcDecisionPick')}</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.decision_number} · {d.title}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted">{t('admin.tcDecisionHint')}</span>
            </label>
          ) : null}
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisReference')}
            <input
              className={adminFieldClass}
              value={supportForm.basis_reference}
              onChange={(e) => setSupportForm({ ...supportForm, basis_reference: e.target.value })}
              required={
                supportForm.basis_mode === 'external_decision' || !supportForm.decision_id.trim()
              }
              placeholder={t('admin.tcBasisReferencePh')}
            />
            <span className="text-xs text-muted">
              {supportForm.basis_mode === 'general_meeting'
                ? t('admin.tcBasisReferenceHintGm')
                : t('admin.tcBasisReferenceHintExternal')}
            </span>
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcBasisDate')}
            <input
              className={adminFieldClass}
              type="date"
              value={supportForm.basis_date}
              onChange={(e) => setSupportForm({ ...supportForm, basis_date: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisNote')}
            <input
              className={adminFieldClass}
              value={supportForm.basis_note}
              onChange={(e) => setSupportForm({ ...supportForm, basis_note: e.target.value })}
            />
            <span className="text-xs text-muted">{t('admin.tcBasisNoteHintAnnual')}</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.tcPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" onClick={() => setPublishKey(null)}>
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      );
    }

    if (key === 'water' && canUtility) {
      return (
        <form onSubmit={publishWater} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-foreground sm:col-span-2">{t('admin.tcChangeRate')}</p>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcNewRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectNatural')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.0001"
              min="0"
              value={waterForm.rate}
              onChange={(e) => setWaterForm({ ...waterForm, rate: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcNewRate')}
            <span className="text-xs text-muted">{t('admin.tcSubjectLegal')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.0001"
              min="0"
              value={waterForm.rate_legal}
              onChange={(e) => setWaterForm({ ...waterForm, rate_legal: e.target.value })}
              placeholder={waterForm.rate || undefined}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcValidFrom')}
            <input
              className={adminFieldClass}
              type="date"
              min={today}
              value={waterForm.valid_from}
              onChange={(e) => setWaterForm({ ...waterForm, valid_from: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcSupplierRef')}
            <input
              className={adminFieldClass}
              value={waterForm.basis_reference}
              onChange={(e) => setWaterForm({ ...waterForm, basis_reference: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcBasisDate')}
            <input
              className={adminFieldClass}
              type="date"
              value={waterForm.basis_date}
              onChange={(e) => setWaterForm({ ...waterForm, basis_date: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisNote')}
            <input
              className={adminFieldClass}
              value={waterForm.basis_note}
              onChange={(e) => setWaterForm({ ...waterForm, basis_note: e.target.value })}
            />
            <span className="text-xs text-muted">{t('admin.tcBasisNoteHintUtility')}</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.tcPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" onClick={() => setPublishKey(null)}>
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      );
    }

    if (key === 'electricity' && canUtility) {
      return (
        <form onSubmit={publishElectricity} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-foreground sm:col-span-2">{t('admin.tcChangeRate')}</p>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcCompDay')} · {t('admin.tcSubjectNatural')}
            <input
              className={adminFieldClass}
              type="number"
              step="0.0001"
              min="0"
              value={elForm.day}
              onChange={(e) => setElForm({ ...elForm, day: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcCompNight')} · {t('admin.tcSubjectNatural')}
            <input
              className={adminFieldClass}
              type="number"
              step="0.0001"
              min="0"
              value={elForm.night}
              onChange={(e) => setElForm({ ...elForm, night: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcValidFrom')}
            <input
              className={adminFieldClass}
              type="date"
              min={today}
              value={elForm.valid_from}
              onChange={(e) => setElForm({ ...elForm, valid_from: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcSupplierRef')}
            <input
              className={adminFieldClass}
              value={elForm.basis_reference}
              onChange={(e) => setElForm({ ...elForm, basis_reference: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcBasisDate')}
            <input
              className={adminFieldClass}
              type="date"
              value={elForm.basis_date}
              onChange={(e) => setElForm({ ...elForm, basis_date: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisNote')}
            <input
              className={adminFieldClass}
              value={elForm.basis_note}
              onChange={(e) => setElForm({ ...elForm, basis_note: e.target.value })}
            />
            <span className="text-xs text-muted">{t('admin.tcBasisNoteHintUtility')}</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.tcPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" onClick={() => setPublishKey(null)}>
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      );
    }

    if (key === 'internet' && canUtility) {
      return (
        <form onSubmit={publishInternet} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-foreground sm:col-span-2">{t('admin.tcChangeRate')}</p>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.internetTariffPackage30')}
            <span className="text-xs text-muted">{t('admin.internetTariffCalendarHint')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.01"
              min="0"
              value={internetForm.package_30}
              onChange={(e) => setInternetForm({ ...internetForm, package_30: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.internetTariffDay24')}
            <span className="text-xs text-muted">{t('admin.internetTariffCalendarHint')}</span>
            <input
              className={adminFieldClass}
              type="number"
              step="0.0001"
              min="0"
              value={internetForm.day}
              onChange={(e) => setInternetForm({ ...internetForm, day: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcValidFrom')}
            <input
              className={adminFieldClass}
              type="date"
              min={today}
              value={internetForm.valid_from}
              onChange={(e) => setInternetForm({ ...internetForm, valid_from: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcSupplierRef')}
            <input
              className={adminFieldClass}
              value={internetForm.basis_reference}
              onChange={(e) => setInternetForm({ ...internetForm, basis_reference: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.tcBasisDate')}
            <input
              className={adminFieldClass}
              type="date"
              value={internetForm.basis_date}
              onChange={(e) => setInternetForm({ ...internetForm, basis_date: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
            {t('admin.tcBasisNote')}
            <input
              className={adminFieldClass}
              value={internetForm.basis_note}
              onChange={(e) => setInternetForm({ ...internetForm, basis_note: e.target.value })}
            />
            <span className="text-xs text-muted">{t('admin.tcBasisNoteHintUtility')}</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.tcPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton type="button" onClick={() => setPublishKey(null)}>
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      );
    }

    return null;
  }

  function appliesFromLabel(row: TariffListRow): string | null {
    const appYear = applicationYearFromValidFrom(row.current_valid_from);
    if (row.application_basis === 'billing_year' && appYear != null) {
      return t('admin.tcAppliesFromYear', { year: String(appYear) });
    }
    if (row.current_valid_from) return formatOwnerDate(row.current_valid_from, locale);
    return null;
  }

  function scheduledHint(row: TariffListRow): ReactNode {
    if (row.nearest_future_version_id == null) return null;
    const when =
      row.application_basis === 'billing_year' &&
      applicationYearFromValidFrom(row.nearest_future_valid_from) != null
        ? applicationYearFromValidFrom(row.nearest_future_valid_from)
        : row.nearest_future_valid_from
          ? formatOwnerDate(row.nearest_future_valid_from, locale)
          : '—';
    return (
      <p className="text-xs text-accent">
        {t('admin.tcHasScheduled')}: {when}
      </p>
    );
  }

  function renderWaterDualWorkplace(row: TariffListRow) {
    const hasCurrent = row.current_version_id != null;
    const when = appliesFromLabel(row);
    const publishable = canPublishRow(row, canSupport, canUtility);
    const editing = publishKey === row.tariff_key;
    const focused = focusTariffKey != null && row.tariff_key === focusTariffKey;
    const naturalRates = row.current_rates;
    const legalRates = row.current_rates_legal ?? row.current_rates;
    const unitLabel = hasCurrent ? unitSuffix(row, t) : undefined;
    const rateKey = row.component_keys[0] ?? 'base';

    return (
      <div
        id={`tariff-card-${row.tariff_key}`}
        tabIndex={focused ? -1 : undefined}
        className={`space-y-4 ${focused ? 'rounded-lg outline-none ring-2 ring-accent/35' : ''}`}
      >
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.tcCurrentTariff')}</h3>
              <StatusBadge
                label={hasCurrent ? t('admin.tcStatusCurrent') : t('admin.tcStatusMissing')}
                tone={hasCurrent ? 'success' : 'warning'}
              />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <TariffRateLine
                  label={`${t('admin.tcRateLabel')} · ${t('admin.tcSubjectNatural')}`}
                  value={formatSubjectRateValue(
                    naturalRates,
                    rateKey,
                    locale,
                    !hasCurrent,
                    unitLabel,
                  )}
                />
                <TariffRateLine
                  label={t('admin.tcAppliesFrom')}
                  value={when ?? t('admin.tcNoCurrentVersion')}
                />
              </div>
              {scheduledHint(row)}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {publishable && !editing ? (
                  <AdminSecondaryButton
                    type="button"
                    onClick={() => openPublish(row.tariff_key)}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                    {t('admin.tcChangeRate')}
                  </AdminSecondaryButton>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.tcSubjectLegal')}</h3>
              <span className="h-5" aria-hidden />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <TariffRateLine
                  label={t('admin.tcRateLabel')}
                  value={formatSubjectRateValue(
                    legalRates,
                    rateKey,
                    locale,
                    !hasCurrent,
                    unitLabel,
                  )}
                />
              </div>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {!editing ? (
                  <AdminSecondaryButton type="button" onClick={() => openHistory(row.tariff_id)}>
                    {t('admin.tcOpenHistory')}
                  </AdminSecondaryButton>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {editing ? renderPublishForm(row.tariff_key) : null}
      </div>
    );
  }

  function renderElectricityDualWorkplace(row: TariffListRow) {
    const hasCurrent = row.current_version_id != null;
    const when = appliesFromLabel(row);
    const publishable = canPublishRow(row, canSupport, canUtility);
    const editing = publishKey === row.tariff_key;
    const naturalRates = row.current_rates;
    const legalApproved =
      elLegalMonth?.day_rate_eur_per_kwh != null && elLegalMonth?.night_rate_eur_per_kwh != null;
    const legalYear = elLegalMonth?.billing_year ?? currentYear;
    const legalMonth = elLegalMonth?.billing_month ?? (Number(today.slice(5, 7)) || 1);
    const monthLabel = elLegalMonth
      ? `${String(elLegalMonth.billing_month).padStart(2, '0')}.${elLegalMonth.billing_year}`
      : '—';
    // Last calendar day of the legal billing month (Sofia date string YYYY-MM-DD).
    const legalUntilIso = (() => {
      const lastDay = new Date(Date.UTC(legalYear, legalMonth, 0)).getUTCDate();
      return `${legalYear}-${String(legalMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    })();
    const legalUntilLabel = formatOwnerDate(legalUntilIso, locale);
    const monthPeriodLabel =
      monthLabel !== '—'
        ? monthLabel
        : `${String(legalMonth).padStart(2, '0')}.${legalYear}`;

    function beginLegalEdit() {
      setPublishKey(null);
      setElLegalEditing(true);
      setElLegalNotice(null);
      setElLegalReasonDraft('');
      setElLegalDayDraft(
        elLegalMonth?.day_rate_eur_per_kwh != null
          ? String(elLegalMonth.day_rate_eur_per_kwh)
          : '',
      );
      setElLegalNightDraft(
        elLegalMonth?.night_rate_eur_per_kwh != null
          ? String(elLegalMonth.night_rate_eur_per_kwh)
          : '',
      );
    }

    async function approveLegalMonth() {
      if (!canApproveElLegalMonth) return;
      const day = Number(String(elLegalDayDraft).replace(',', '.').trim());
      const night = Number(String(elLegalNightDraft).replace(',', '.').trim());
      if (!Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
        setError(t('admin.elRateInvalid'));
        return;
      }
      setElLegalBusy(true);
      setElLegalNotice(null);
      setError(null);
      try {
        const { data, error: rpcErr } = await supabase.rpc('admin_approve_electricity_legal_month_rate', {
          p_day_rate: day,
          p_night_rate: night,
        });
        if (rpcErr) throw rpcErr;
        const charged = data?.[0]?.charged_count ?? 0;
        setElLegalNotice(
          `${t('admin.elLegalMonthApproved')}. ${t('admin.elLegalMonthCharged').replace('{count}', String(charged))}`,
        );
        setElLegalEditing(false);
        await load();
      } catch (err: unknown) {
        setError(ownerVisibleError(err, t('admin.errGeneric')));
      } finally {
        setElLegalBusy(false);
      }
    }

    async function correctLegalMonth() {
      if (!canApproveElLegalMonth) return;
      const day = Number(String(elLegalDayDraft).replace(',', '.').trim());
      const night = Number(String(elLegalNightDraft).replace(',', '.').trim());
      const reason = elLegalReasonDraft.trim();
      if (!Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
        setError(t('admin.elRateInvalid'));
        return;
      }
      if (!reason) {
        setError(t('admin.elLegalMonthChangeReasonRequired'));
        return;
      }
      setElLegalBusy(true);
      setElLegalNotice(null);
      setError(null);
      try {
        const { data, error: rpcErr } = await supabase.rpc(
          'admin_correct_electricity_legal_month_rate',
          {
            p_day_rate: day,
            p_night_rate: night,
            p_reason: reason,
          },
        );
        if (rpcErr) throw rpcErr;
        const charged = data?.[0]?.charged_count ?? 0;
        setElLegalNotice(
          `${t('admin.elLegalMonthCorrected')}. ${t('admin.elLegalMonthCharged').replace('{count}', String(charged))}`,
        );
        setElLegalEditing(false);
        setElLegalReasonDraft('');
        await load();
        if (panelTab === 'history' && historySubject === 'legal') {
          await loadElLegalHistory();
        }
      } catch (err: unknown) {
        setError(ownerVisibleError(err, t('admin.errGeneric')));
      } finally {
        setElLegalBusy(false);
      }
    }

    // Match support-fee workplace shell: no extra border/ring/rounded inner frame.
    return (
      <div id={`tariff-card-${row.tariff_key}`} className="space-y-4">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.tcCurrentTariff')}</h3>
              <span className="h-5" aria-hidden />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <div className="mb-1 flex items-center justify-between gap-2 pt-1">
                  <p className="text-xs font-medium text-muted">{t('admin.tcSubjectNatural')}</p>
                  <StatusBadge
                    label={hasCurrent ? t('admin.tcStatusCurrent') : t('admin.tcStatusMissing')}
                    tone={hasCurrent ? 'success' : 'warning'}
                  />
                </div>
                <TariffRateLine
                  label={t('admin.tcCompDay')}
                  value={formatSubjectRateValue(naturalRates, 'day', locale, !hasCurrent)}
                />
                <TariffRateLine
                  label={t('admin.tcCompNight')}
                  value={formatSubjectRateValue(naturalRates, 'night', locale, !hasCurrent)}
                />
                <TariffRateLine
                  label={t('admin.tcAppliesFrom')}
                  value={when ?? t('admin.tcNoCurrentVersion')}
                />
                {publishable && !editing ? (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <AdminSecondaryButton
                      type="button"
                      onClick={() => {
                        setElLegalEditing(false);
                        openPublish(row.tariff_key);
                      }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                      {t('admin.tcChangeRate')}
                    </AdminSecondaryButton>
                  </div>
                ) : null}

                <div className="mb-1 mt-3 flex items-center justify-between gap-2 pt-1">
                  <p className="text-xs font-medium text-muted">{t('admin.tcSubjectLegal')}</p>
                  <span className="h-5" aria-hidden />
                </div>
                <TariffRateLine
                  label={t('admin.tcCompDay')}
                  value={
                    legalApproved
                      ? formatTariffRate(elLegalMonth?.day_rate_eur_per_kwh, locale)
                      : '—'
                  }
                />
                <TariffRateLine
                  label={t('admin.tcCompNight')}
                  value={
                    legalApproved
                      ? formatTariffRate(elLegalMonth?.night_rate_eur_per_kwh, locale)
                      : '—'
                  }
                />
                <TariffRateLine
                  label={t('admin.tcAppliesUntil')}
                  value={legalApproved ? legalUntilLabel : '—'}
                />
                {canApproveElLegalMonth && legalApproved && !elLegalEditing ? (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <AdminSecondaryButton
                      type="button"
                      onClick={beginLegalEdit}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                      {t('admin.tcChangeRate')}
                    </AdminSecondaryButton>
                  </div>
                ) : null}
              </div>
              {scheduledHint(row)}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {!editing ? (
                  <AdminSecondaryButton
                    type="button"
                    onClick={() => openHistory(row.tariff_id, 'natural')}
                  >
                    {t('admin.tcOpenHistory')}
                  </AdminSecondaryButton>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                {t('admin.tcElectricityLegalMonthPanel')}
              </h3>
              <StatusBadge
                label={
                  legalApproved
                    ? t('admin.elLegalMonthApproved')
                    : t('admin.tcElectricityLegalMonthMissing')
                }
                tone={legalApproved ? 'success' : 'warning'}
              />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <TariffRateLine
                  label={t('admin.tcElectricityLegalMonthPeriod')}
                  value={monthPeriodLabel}
                />
                <TariffRateLine
                  label={t('admin.tcAppliesUntil')}
                  value={legalUntilLabel}
                />
              </div>
              {canApproveElLegalMonth && legalApproved && !elLegalEditing ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  <AdminSecondaryButton
                    type="button"
                    onClick={beginLegalEdit}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                    {t('admin.tcChangeRate')}
                  </AdminSecondaryButton>
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted">{t('admin.tcElectricityLegalMonthNote')}</p>
              {elLegalNotice ? <p className="mt-2 text-sm text-accent">{elLegalNotice}</p> : null}
              {legalApproved && !elLegalEditing ? (
                <div className="mt-3 space-y-0">
                  <TariffRateLine
                    label={t('admin.elLegalDayRate')}
                    value={formatTariffRate(elLegalMonth?.day_rate_eur_per_kwh, locale)}
                  />
                  <TariffRateLine
                    label={t('admin.elLegalNightRate')}
                    value={formatTariffRate(elLegalMonth?.night_rate_eur_per_kwh, locale)}
                  />
                </div>
              ) : null}
              {elLegalEditing && canApproveElLegalMonth ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm text-secondary">
                    {t('admin.elLegalDayRate')}
                    <input
                      className={adminFieldClass}
                      type="number"
                      min="0"
                      step="0.0001"
                      value={elLegalDayDraft}
                      onChange={(e) => setElLegalDayDraft(e.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-sm text-secondary">
                    {t('admin.elLegalNightRate')}
                    <input
                      className={adminFieldClass}
                      type="number"
                      min="0"
                      step="0.0001"
                      value={elLegalNightDraft}
                      onChange={(e) => setElLegalNightDraft(e.target.value)}
                    />
                  </label>
                  {legalApproved ? (
                    <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                      {t('admin.elLegalMonthChangeReason')}
                      <input
                        className={adminFieldClass}
                        value={elLegalReasonDraft}
                        onChange={(e) => setElLegalReasonDraft(e.target.value)}
                        placeholder={t('admin.elLegalMonthChangeReasonPh')}
                        required
                      />
                    </label>
                  ) : null}
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <AdminPrimaryButton
                      type="button"
                      disabled={elLegalBusy}
                      onClick={() =>
                        void (legalApproved ? correctLegalMonth() : approveLegalMonth())
                      }
                    >
                      {elLegalBusy
                        ? t('common.saving')
                        : legalApproved
                          ? t('admin.elLegalMonthCorrectSave')
                          : t('admin.elLegalMonthApprove')}
                    </AdminPrimaryButton>
                    <AdminSecondaryButton
                      type="button"
                      disabled={elLegalBusy}
                      onClick={() => {
                        setElLegalEditing(false);
                        setElLegalReasonDraft('');
                      }}
                    >
                      {t('common.cancel')}
                    </AdminSecondaryButton>
                  </div>
                </div>
              ) : null}
              {!legalApproved && !elLegalEditing && canApproveElLegalMonth ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm text-secondary">
                    {t('admin.elLegalDayRate')}
                    <input
                      className={adminFieldClass}
                      type="number"
                      min="0"
                      step="0.0001"
                      value={elLegalDayDraft}
                      onChange={(e) => setElLegalDayDraft(e.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-sm text-secondary">
                    {t('admin.elLegalNightRate')}
                    <input
                      className={adminFieldClass}
                      type="number"
                      min="0"
                      step="0.0001"
                      value={elLegalNightDraft}
                      onChange={(e) => setElLegalNightDraft(e.target.value)}
                    />
                  </label>
                  <div className="sm:col-span-2">
                    <AdminPrimaryButton
                      type="button"
                      disabled={elLegalBusy}
                      onClick={() => void approveLegalMonth()}
                    >
                      {elLegalBusy ? t('common.saving') : t('admin.elLegalMonthApprove')}
                    </AdminPrimaryButton>
                    {(elLegalMonth?.pending_count ?? 0) > 0 ? (
                      <p className="mt-2 text-xs text-muted">
                        {t('admin.elLegalMonthPending').replace(
                          '{count}',
                          String(elLegalMonth?.pending_count ?? 0),
                        )}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {!canApproveElLegalMonth && !legalApproved ? (
                <p className="mt-3 text-sm text-secondary">{t('admin.elConfirmStaffOnly')}</p>
              ) : null}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <AdminSecondaryButton
                  type="button"
                  onClick={() => openHistory(row.tariff_id, 'legal')}
                >
                  {t('admin.tcOpenHistory')}
                </AdminSecondaryButton>
              </div>
            </div>
          </div>
        </div>

        {editing ? renderPublishForm(row.tariff_key) : null}
      </div>
    );
  }

  function renderServicePanel(row: TariffListRow) {
    const hasCurrent = row.current_version_id != null;
    const when = appliesFromLabel(row);
    const publishable = canPublishRow(row, canSupport, canUtility);
    const editing = publishKey === row.tariff_key;
    const focused = focusTariffKey != null && row.tariff_key === focusTariffKey;
    const changeLabel =
      row.tariff_key === 'capital_repair' ? t('admin.tcSetCapitalRate') : t('admin.tcChangeRate');

    return (
      <div
        id={`tariff-card-${row.tariff_key}`}
        tabIndex={focused ? -1 : undefined}
        className={`space-y-4 ${focused ? 'rounded-lg outline-none ring-2 ring-accent/35' : ''}`}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">{t('admin.tcCurrentTariff')}</h3>
          <StatusBadge
            label={hasCurrent ? t('admin.tcStatusCurrent') : t('admin.tcStatusMissing')}
            tone={hasCurrent ? 'success' : 'warning'}
          />
        </div>

        <div className="space-y-0">
          <CurrentTariffRatesBlock row={row} locale={locale} t={t} hasCurrent={hasCurrent} />
          <TariffRateLine
            label={t('admin.tcAppliesFrom')}
            value={when ?? t('admin.tcNoCurrentVersion')}
          />
          {scheduledHint(row)}
        </div>

        {!editing ? (
          <div className="flex flex-wrap gap-2 pt-4">
            {publishable ? (
              <AdminSecondaryButton
                type="button"
                onClick={() => openPublish(row.tariff_key)}
                className="inline-flex items-center gap-1.5"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                {changeLabel}
              </AdminSecondaryButton>
            ) : null}
            <AdminSecondaryButton type="button" onClick={() => openHistory(row.tariff_id)}>
              {t('admin.tcOpenHistory')}
            </AdminSecondaryButton>
          </div>
        ) : (
          renderPublishForm(row.tariff_key)
        )}
      </div>
    );
  }

  function renderSupportFeeWorkplace(row: TariffListRow) {
    const hasCurrent = row.current_version_id != null;
    const when = appliesFromLabel(row);
    const publishable = canPublishRow(row, canSupport, canUtility);
    const editing = publishKey === row.tariff_key;
    const policyYear = policyYearFocus ?? currentYear;

    return (
      <div id={`tariff-card-support_fee`} className="space-y-4">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.tcCurrentTariff')}</h3>
              <StatusBadge
                label={hasCurrent ? t('admin.tcStatusCurrent') : t('admin.tcStatusMissing')}
                tone={hasCurrent ? 'success' : 'warning'}
              />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <CurrentTariffRatesBlock row={row} locale={locale} t={t} hasCurrent={hasCurrent} />
                <div className="flex items-baseline justify-between gap-3 border-b border-border py-2.5">
                  <span className="text-sm text-secondary">{t('admin.tcQuantityBasis')}</span>
                  <span className="text-sm font-semibold text-foreground">
                    {!hasCurrent
                      ? t('admin.tcNoCurrentVersion')
                      : row.current_quantity_basis === 'ideal_parts_area'
                        ? t('admin.tcQuantityBasisIdeal')
                        : t('admin.tcQuantityBasisGross')}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-border py-2.5">
                  <span className="text-sm text-secondary">{t('admin.tcAppliesFrom')}</span>
                  <span className="text-sm font-semibold text-foreground">
                    {when ?? t('admin.tcNoCurrentVersion')}
                  </span>
                </div>
              </div>
              {scheduledHint(row)}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {publishable && !editing ? (
                  <AdminSecondaryButton
                    type="button"
                    onClick={() => {
                      setSupportForm((f) => ({
                        ...f,
                        quantity_basis:
                          row.current_quantity_basis === 'ideal_parts_area'
                            ? 'ideal_parts_area'
                            : 'gross_area',
                      }));
                      openPublish(row.tariff_key);
                    }}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                    {t('admin.tcChangeRate')}
                  </AdminSecondaryButton>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.tcTabAnnualPolicy')}</h3>
              <span className="h-5" aria-hidden />
            </div>
            <div className="flex flex-1 flex-col">
              <div className="space-y-0">
                <div className="flex items-baseline justify-between gap-3 border-b border-border py-2.5">
                  <span className="text-sm text-secondary">{t('admin.tcBillingPeriod')}</span>
                  <span className="text-sm font-semibold text-foreground">
                    {t('admin.tcBillingPeriodCalendar')}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-border py-2.5">
                  <span className="text-sm text-secondary">{t('admin.tcPolicyYear')}</span>
                  <span className="text-sm font-semibold text-foreground">{policyYear}</span>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <AdminSecondaryButton
                  type="button"
                  onClick={() => setPolicyEditorOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                  {t('admin.tcConfigurePolicy')}
                </AdminSecondaryButton>
              </div>
            </div>
          </div>
        </div>

        {editing ? renderPublishForm(row.tariff_key) : null}
        {policyEditorOpen ? (
          <AdminSupportFeePolicyEditor
            supabase={supabase}
            canRate={canSupport}
            onError={setError}
            initialYear={policyYearFocus}
          />
        ) : null}
      </div>
    );
  }

  const returnHref = (returnSearch ?? '').replace(/^\?/, '').trim();
  const returnToWater =
    returnHref.includes('section=%D0%B2%D0%BE%D0%B4%D0%B0') ||
    returnHref.includes('section=вода') ||
    /(^|&)section=вода(&|$)/.test(returnHref);

  const panelTabItems = useMemo(() => {
    const labels: Record<Exclude<TariffPanelTab, 'history'>, string> = {
      support_fee: t('admin.supportFee'),
      capital_repair: t('admin.tcTabCapital'),
      water: t('admin.tcTabWater'),
      electricity: t('admin.tcTabElectricity'),
      internet: t('admin.tcTabInternet'),
    };
    const items: { id: string; label: string }[] = [];
    for (const key of TARIFF_KEYS) {
      if (!allowedTariffKeys.has(key)) continue;
      items.push({ id: key, label: labels[key] });
    }
    items.push({ id: 'history', label: t('admin.tcTabHistory') });
    return items;
  }, [allowedTariffKeys, t]);

  const activeServiceRow =
    panelTab !== 'history' ? byKey.get(panelTab) ?? null : null;

  return (
    <div className="min-w-0 space-y-4">
      {dialog}
      <AdminPageHeader secondary={t('admin.tcLead')} />
      {returnHref && returnToWater ? (
        <p>
          <Link
            href={`/admin?${returnHref}`}
            className="text-sm font-medium text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            ← {t('admin.utilRegBackFromTariff')}
          </Link>
        </p>
      ) : null}
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        <SectionPanelTabs
          aria-label={t('admin.tcTitle')}
          value={panelTab}
          onChange={(id) => {
            selectTab(id as TariffPanelTab);
            setPublishKey(null);
          }}
          items={panelTabItems}
        />

        {cancelId ? (
          <div className="space-y-3 rounded-xl border border-accent/20 bg-surface-secondary/30 p-3">
            <h3 className="text-sm font-semibold text-foreground">{t('admin.tcCancelTitle')}</h3>
            <form onSubmit={handleCancel} className="space-y-3">
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.tcCancelReason')}
                <textarea
                  className={adminFieldClass}
                  rows={2}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  required
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <AdminPrimaryButton type="submit" disabled={busy || !cancelReason.trim()}>
                  {busy ? t('common.saving') : t('admin.tcCancel')}
                </AdminPrimaryButton>
                <AdminSecondaryButton
                  type="button"
                  onClick={() => {
                    setCancelId(null);
                    setCancelReason('');
                  }}
                >
                  {t('common.cancel')}
                </AdminSecondaryButton>
              </div>
            </form>
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : panelTab === 'history' ? (
          <div className="space-y-3">
            <label className="grid max-w-md gap-1 text-sm text-secondary">
              {t('admin.tcHistoryPick')}
              <select
                className={adminFieldClass}
                value={historyTariffId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value || null;
                  setHistoryTariffId(nextId);
                  const nextKey = visibleRows.find((r) => r.tariff_id === nextId)?.tariff_key;
                  if (nextKey !== 'electricity') setHistorySubject('natural');
                }}
              >
                <option value="">{t('admin.tcHistoryPick')}</option>
                {visibleRows.map((r) => (
                  <option key={r.tariff_id} value={r.tariff_id}>
                    {r.default_name}
                  </option>
                ))}
              </select>
            </label>
            {historyTariffId &&
            visibleRows.find((r) => r.tariff_id === historyTariffId)?.tariff_key ===
              'electricity' ? (
              <SectionPanelTabs
                aria-label={t('admin.tcHistorySubjectSwitch')}
                value={historySubject}
                onChange={(id) => setHistorySubject(id === 'legal' ? 'legal' : 'natural')}
                items={[
                  { id: 'natural', label: t('admin.tcSubjectNatural') },
                  { id: 'legal', label: t('admin.tcSubjectLegal') },
                ]}
              />
            ) : null}
            {!historyTariffId ? (
              <AdminEmptyState title={t('admin.tcHistoryPick')} />
            ) : historyTariffId &&
              visibleRows.find((r) => r.tariff_id === historyTariffId)?.tariff_key ===
                'electricity' &&
              historySubject === 'legal' ? (
              elLegalHistory.length === 0 ? (
                <AdminEmptyState title={t('admin.tcElectricityLegalMonthHistoryEmpty')} />
              ) : (
                <div className="space-y-2">
                  {elLegalHistory.map((h) => {
                    const monthLabel = `${String(h.billing_month).padStart(2, '0')}.${h.billing_year}`;
                    const lastDay = new Date(
                      Date.UTC(h.billing_year, h.billing_month, 0),
                    ).getUTCDate();
                    const untilIso = `${h.billing_year}-${String(h.billing_month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                    const isCorrect = h.event_kind === 'correct';
                    return (
                      <AdminCard key={h.id} className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-0">
                            <TariffRateLine
                              label={t('admin.tcElectricityLegalMonthPeriod')}
                              value={monthLabel}
                            />
                            <TariffRateLine
                              label={t('admin.elLegalDayRate')}
                              value={formatTariffRate(h.day_rate_eur_per_kwh, locale)}
                            />
                            <TariffRateLine
                              label={t('admin.elLegalNightRate')}
                              value={formatTariffRate(h.night_rate_eur_per_kwh, locale)}
                            />
                            <TariffRateLine
                              label={t('admin.tcAppliesUntil')}
                              value={formatOwnerDate(untilIso, locale)}
                            />
                          </div>
                          <StatusBadge
                            label={
                              isCorrect
                                ? t('admin.elLegalMonthEventCorrect')
                                : t('admin.elLegalMonthEventApprove')
                            }
                            tone={isCorrect ? 'warning' : 'success'}
                          />
                        </div>
                        {isCorrect && h.reason ? (
                          <p className="text-sm text-secondary">
                            {t('admin.elLegalMonthChangeReason')}: {h.reason}
                          </p>
                        ) : null}
                        <p className="text-xs text-muted">
                          {formatOwnerDateTime(h.approved_at, locale)}
                          {h.approved_by_email
                            ? ` · ${t('admin.tcElectricityLegalMonthApprovedBy')}: ${h.approved_by_email}`
                            : ''}
                        </p>
                      </AdminCard>
                    );
                  })}
                </div>
              )
            ) : history.length === 0 ? (
              <AdminEmptyState title={t('admin.tcHistoryEmpty')} />
            ) : (
              <div className="space-y-2">
                {history.map((h) => {
                  const tariff = visibleRows.find((r) => r.tariff_id === h.tariff_id);
                  const keys = tariff?.component_keys ?? Object.keys(h.rates ?? {});
                  const cancellable =
                    tariff != null &&
                    canCancelTariffVersionInUi(
                      {
                        module_key: tariff.module_key,
                        status: h.status,
                        valid_from: h.valid_from,
                      },
                      today,
                    );
                  return (
                    <AdminCard key={h.version_id} className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <RatesDisplay rates={h.rates} componentKeys={keys} locale={locale} t={t} />
                          <p className="mt-2 text-sm text-secondary">
                            {formatOwnerDate(h.valid_from, locale)}
                            {' · '}
                            {basisLabel(h.basis_type, t)}
                            {tariff?.tariff_key === 'support_fee' ? (
                              <>
                                {' · '}
                                {h.quantity_basis === 'ideal_parts_area'
                                  ? t('admin.tcQuantityBasisIdeal')
                                  : t('admin.tcQuantityBasisGross')}
                              </>
                            ) : null}
                          </p>
                        </div>
                        <StatusBadge
                          label={
                            h.status === 'cancelled'
                              ? t('admin.tcStatusCancelled')
                              : t('admin.tcStatusPublished')
                          }
                          tone={h.status === 'cancelled' ? 'danger' : 'success'}
                        />
                      </div>
                      {h.published_at ? (
                        <p className="text-xs text-muted">
                          {formatOwnerDateTime(h.published_at, locale)}
                        </p>
                      ) : null}
                      {h.status === 'cancelled' && h.cancellation_reason ? (
                        <p className="text-sm text-danger">{h.cancellation_reason}</p>
                      ) : null}
                      {cancellable ? (
                        <AdminSecondaryButton
                          type="button"
                          onClick={() => {
                            setCancelId(h.version_id);
                            setCancelReason('');
                          }}
                        >
                          {t('admin.tcCancel')}
                        </AdminSecondaryButton>
                      ) : null}
                    </AdminCard>
                  );
                })}
              </div>
            )}
          </div>
        ) : !activeServiceRow ? (
          <AdminEmptyState title={t('admin.tcEmpty')} />
        ) : panelTab === 'support_fee' ? (
          renderSupportFeeWorkplace(activeServiceRow)
        ) : panelTab === 'water' ? (
          renderWaterDualWorkplace(activeServiceRow)
        ) : panelTab === 'electricity' ? (
          renderElectricityDualWorkplace(activeServiceRow)
        ) : (
          renderServicePanel(activeServiceRow)
        )}
      </section>
    </div>
  );
}
