'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { annualSupportFee, type SupportFeeEntry } from '@/lib/finance';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  assertSupportFeeRestoreTargetMatch,
  assertSupportFeeVoidTargetMatch,
  assessRestoreSupportAssessmentEligibility,
  assessVoidSupportAssessmentEligibility,
  buildSupportFeeRestoreTarget,
  buildSupportFeeVoidTarget,
  type SupportFeeRestoreTarget,
  type SupportFeeVoidTarget,
} from '@/lib/supportFeeReversal';
import {
  formatEurAmount,
  formatSofiaDate,
  formatSofiaDeadline,
  sofiaCalendarYear,
  sofiaYearStartLabel,
  type SupportFeeAnnualPolicy,
  type SupportFeeAssessment,
} from '@/lib/supportFeeAnnual';
import {
  assessWaiveLateIncreaseEligibility,
  defaultEarlyPaymentDeadlineDate,
  earlyPaymentDeadlineIsoFromDate,
  validateSupportFeeAnnualPolicyDraft,
  validateWaiveLateIncreaseReason,
} from '@/lib/supportFeePenalty';
import {
  EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  buildSupportFeeHistoryRows,
  filterSupportFeeRegisterRows,
  sortSupportFeeRegisterRows,
  supportFeeHistoryKindLabelKey,
  supportFeeRegisterFiltersActive,
  type SupportFeeRegisterFilters,
  type SupportFeeRegisterRowInput,
} from '@/lib/supportFeeRegister';
import {
  AdminEmptyState,
  AdminSecondaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { formatPropertyIdentity, formatPropertyIdentityFromList } from '@/lib/propertyIdentity';
import { AppDateInput } from '@/components/ui/AppDateInput';

function formatPolicyPercent(raw: string | number, locale: string) {
  const v = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(v)) return '—';
  const loc = locale === 'en' ? 'en-US' : locale === 'bg' ? 'bg-BG' : 'ru-RU';
  return new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(v);
}

type PropertyLite = {
  id: number;
  apartment_number: string | number;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
  area_sqm: number | null;
  debt?: number | null;
  overpayment?: number | null;
};

export function AdminSupportFeeAnnual({
  supabase,
  properties,
  supportRate,
  canPay,
  canRate,
  onReload,
  onError,
  panel = 'all',
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyLite[];
  supportRate: number | null;
  canPay: boolean;
  canRate: boolean;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
  panel?: 'all' | 'policy' | 'register';
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const defaultYear = sofiaCalendarYear() + 1;
  const [year, setYear] = useState(String(defaultYear));
  const [enabled, setEnabled] = useState(true);
  const [discount, setDiscount] = useState('10');
  const [increase, setIncrease] = useState('10');
  const [deadlineDate, setDeadlineDate] = useState(defaultEarlyPaymentDeadlineDate(defaultYear));
  const [waiveId, setWaiveId] = useState('');
  const [waiveReason, setWaiveReason] = useState('');
  const [policies, setPolicies] = useState<SupportFeeAnnualPolicy[]>([]);
  const [assessments, setAssessments] = useState<SupportFeeAssessment[]>([]);
  const [opsLedger, setOpsLedger] = useState<SupportFeeEntry[]>([]);
  const [registerFilters, setRegisterFilters] = useState<SupportFeeRegisterFilters>(
    EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  );
  const [saving, setSaving] = useState(false);
  const [corrId, setCorrId] = useState('');
  const [corrAmt, setCorrAmt] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [finalizePropertyId, setFinalizePropertyId] = useState('');
  /** Frozen at row-click; never derived from DOM order or mutable select index. */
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

  function clearVoidPanel() {
    setVoidTarget(null);
    setVoidReason('');
    setVoidAptConfirm('');
    setVoidConfirm(false);
  }

  function clearRestorePanel() {
    setRestoreTarget(null);
    setRestoreReason('');
    setRestoreAptConfirm('');
    setRestoreConfirm(false);
  }

  function clearActionPanels() {
    clearVoidPanel();
    clearRestorePanel();
  }

  const y = Number(year);
  const sampleBase = useMemo(
    () => annualSupportFee(properties[0]?.area_sqm, supportRate),
    [properties, supportRate],
  );
  const disc = Number(String(discount).replace(',', '.')) || 0;
  const inc = Number(String(increase).replace(',', '.')) || 0;
  const early = sampleBase == null ? null : Math.round(sampleBase * (1 - disc / 100) * 100) / 100;
  const late = sampleBase == null ? null : Math.round(sampleBase * (1 + inc / 100) * 100) / 100;
  const earlyPct = Math.round((100 - disc) * 100) / 100;
  const latePct = Math.round((100 + inc) * 100) / 100;
  const current = policies.find((p) => p.billing_year === y);
  const status = String(current?.status ?? (current ? 'draft' : 'draft'));
  const isDraft = !current || status === 'draft';
  const isPublished = status === 'published';
  const isClosed = status === 'closed';
  const yearChoices = useMemo(() => {
    const set = new Set<number>([defaultYear, sofiaCalendarYear(), sofiaCalendarYear() + 1]);
    for (const p of policies) set.add(p.billing_year);
    if (Number.isFinite(y) && y >= 2000) set.add(y);
    return [...set].sort((a, b) => a - b);
  }, [policies, defaultYear, y]);

  const registerRows = useMemo(() => {
    const input: SupportFeeRegisterRowInput[] = properties.map((p) => ({
      propertyId: p.id,
      apartmentNumber: p.apartment_number,
      ownerName: p.owner_name,
      overpayment: p.overpayment,
      assessment: assessments.find((a) => a.property_id === p.id) ?? null,
    }));
    return sortSupportFeeRegisterRows(filterSupportFeeRegisterRows(input, registerFilters));
  }, [properties, assessments, registerFilters]);

  const historyRows = useMemo(() => {
    const aptById = new Map(properties.map((p) => [p.id, p.apartment_number] as const));
    return buildSupportFeeHistoryRows(opsLedger, aptById).slice(0, 60);
  }, [opsLedger, properties]);

  const filtersActive = supportFeeRegisterFiltersActive(registerFilters);

  function statusLabel() {
    if (isPublished) return t('admin.sfStatusPublished');
    if (isClosed) return t('admin.sfStatusClosed');
    return t('admin.sfStatusDraft');
  }

  function mapPolicyError(e: unknown): string | null {
    const msg =
      e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message ?? '') : '';
    if (/published policy cannot be edited/i.test(msg)) return null;
    return toUserFacingMessage(e, t, { fallback: t('admin.sfSaveFailed') });
  }

  async function load() {
    const yNum = Number.isFinite(y) ? y : defaultYear;
    const [pRes, aRes, ledgerRes] = await Promise.all([
      supabase.from('support_fee_annual_policies').select('*').order('billing_year', { ascending: false }),
      supabase.from('support_fee_assessments').select('*').eq('billing_year', yNum),
      supabase
        .from('support_fee_ledger')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(120),
    ]);
    if (pRes.error) return;
    if (!pRes.error) setPolicies((pRes.data as SupportFeeAnnualPolicy[]) ?? []);
    if (!aRes.error) setAssessments((aRes.data as SupportFeeAssessment[]) ?? []);
    if (!ledgerRes.error) setOpsLedger((ledgerRes.data as SupportFeeEntry[]) ?? []);
    if (pRes.data) {
      const row = (pRes.data as SupportFeeAnnualPolicy[]).find((p) => p.billing_year === y);
      if (row) {
        setEnabled(Boolean(row.enabled));
        setDiscount(String(row.early_discount_percent));
        setIncrease(String(row.late_increase_percent));
        const dl = String(row.early_payment_deadline ?? '');
        setDeadlineDate(
          /^\d{4}-\d{2}-\d{2}/.test(dl) ? dl.slice(0, 10) : defaultEarlyPaymentDeadlineDate(yNum),
        );
      } else {
        setDeadlineDate(defaultEarlyPaymentDeadlineDate(yNum));
      }
    }
  }

  function policyDraftValid(): boolean {
    const check = validateSupportFeeAnnualPolicyDraft({
      discountPercent: disc,
      increasePercent: inc,
      deadlineYmd: deadlineDate,
      billingYear: Number(year),
    });
    if (!check.ok) {
      onError(t(check.errorKey));
      return false;
    }
    return true;
  }

  useEffect(() => {
    clearActionPanels();
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  async function saveDraft() {
    if (!canRate) {
      onError(t('admin.sfAdminOnlyPolicy'));
      return false;
    }
    if (!isDraft) return false;
    if (!/^\d{4}$/.test(year)) return false;
    if (!policyDraftValid()) return false;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('upsert_support_fee_annual_policy', {
        p_billing_year: Number(year),
        p_enabled: enabled,
        p_early_discount_percent: disc,
        p_late_increase_percent: inc,
        p_early_payment_deadline: earlyPaymentDeadlineIsoFromDate(deadlineDate),
      });
      if (error) throw error;
      await load();
      await onReload();
      return true;
    } catch (e: unknown) {
      const mapped = mapPolicyError(e);
      if (mapped) onError(mapped);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!canRate || !isDraft) return;
    if (saving) return;
    if (!policyDraftValid()) return;
    setSaving(true);
    try {
      const { error: upsertError } = await supabase.rpc('upsert_support_fee_annual_policy', {
        p_billing_year: Number(year),
        p_enabled: enabled,
        p_early_discount_percent: disc,
        p_late_increase_percent: inc,
        p_early_payment_deadline: earlyPaymentDeadlineIsoFromDate(deadlineDate),
      });
      if (upsertError) throw upsertError;
      const { error } = await supabase.rpc('publish_support_fee_annual_policy', { p_billing_year: Number(year) });
      if (error) throw error;
      await load();
      await onReload();
    } catch (e: unknown) {
      const mapped = mapPolicyError(e);
      if (mapped) onError(mapped);
    } finally {
      setSaving(false);
    }
  }

  async function finalizeYear() {
    if (!canPay) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('finalize_support_fee_year', { p_billing_year: Number(year) });
      if (error) throw error;
      const y = Number(year);
      void import('@/lib/email/eventProducers')
        .then(async ({ notifyPropertyOwnersEvent }) => {
          for (const p of properties) {
            await notifyPropertyOwnersEvent(supabase, {
              eventKey: 'support_fee_assessment_posted',
              propertyId: Number(p.id),
              entityId: `sf_assess:${p.id}:${y}`,
              payload: { billing_year: y },
            });
          }
        })
        .catch(() => undefined);
      await load();
      await onReload();
    } catch (e: unknown) {
      onError(toUserFacingMessage(e, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
    } finally {
      setSaving(false);
    }
  }

  async function finalizeOneProperty() {
    if (!canPay || !finalizePropertyId) return;
    setSaving(true);
    try {
      const args = {
        p_property_id: Number(finalizePropertyId),
        p_billing_year: Number(year),
      };
      const { error } = await supabase.rpc('finalize_support_fee_assessment', args);
      if (error) throw error;
      void import('@/lib/email/eventProducers')
        .then(({ notifyPropertyOwnersEvent }) =>
          notifyPropertyOwnersEvent(supabase, {
            eventKey: 'support_fee_assessment_posted',
            propertyId: Number(finalizePropertyId),
            entityId: `sf_assess:${finalizePropertyId}:${year}`,
            payload: { billing_year: Number(year) },
          })
        )
        .catch(() => undefined);
      await load();
      await onReload();
    } catch (e: unknown) {
      onError(toUserFacingMessage(e, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
    } finally {
      setSaving(false);
    }
  }

  const showPolicy = panel === 'all' || panel === 'policy';
  const showRegister = panel === 'all' || panel === 'register';

  return (
    <div className="space-y-4">
      {dialog}
      {showPolicy && (
      <div className={`${adminCardClass} p-4 md:p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.sfYearlyPolicy')} · {year}
          </p>
          <StatusBadge
            label={statusLabel()}
            tone={isPublished ? 'info' : isClosed ? 'neutral' : 'warning'}
          />
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {yearChoices.map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => setYear(String(choice))}
              className={`shrink-0 rounded-full border px-3 py-1 text-sm ${
                choice === y ? 'border-accent/30 bg-accent-bg text-accent' : 'border-border text-secondary'
              }`}
            >
              {choice}
            </button>
          ))}
        </div>
        {isDraft ? (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm text-secondary">
              {t('admin.sfYear')}
              <input
                type="number"
                min={2020}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className={`mt-1 block w-28 ${adminFieldClass}`}
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-secondary">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              {t('admin.sfEnableEarly')}
            </label>
          </div>
        ) : (
          <p className="mt-3 text-sm text-secondary">
            {enabled ? t('admin.sfEnableEarly') : t('account.sfStandardFee')}
          </p>
        )}
        {isDraft ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-secondary">
              {t('admin.sfDiscountPct')}
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className={`mt-1 block w-full ${adminFieldClass}`}
              />
            </label>
            <label className="text-sm text-secondary">
              {t('admin.sfIncreasePct')}
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={increase}
                onChange={(e) => setIncrease(e.target.value)}
                className={`mt-1 block w-full ${adminFieldClass}`}
              />
            </label>
          </div>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 text-sm">
            <div>
              <div className="text-muted">{t('admin.sfDiscountLabel')}</div>
              <div className="font-semibold">{formatPolicyPercent(discount, locale)}%</div>
            </div>
            <div>
              <div className="text-muted">{t('admin.sfIncreaseLabel')}</div>
              <div className="font-semibold">{formatPolicyPercent(increase, locale)}%</div>
            </div>
          </div>
        )}
        {isDraft ? (
          <label className="mt-3 block text-sm text-secondary">
            {t('admin.sfDeadlineLabel')}
            <AppDateInput value={deadlineDate}
              max={`${Number(year) - 1}-12-31`}
              onChange={(iso) => setDeadlineDate(iso)}
              className={`mt-1 block w-full max-w-xs ${adminFieldClass}`}
            />
            <span className="mt-1 block text-xs text-muted">
              {t('admin.sfDeadlineEditableHint', { year: String(Number(year) - 1) })}
            </span>
          </label>
        ) : (
          <div className="mt-3 text-sm">
            <div className="text-muted">{t('admin.sfDeadlineLabel')}</div>
            <div className="font-medium text-foreground">
              {current?.early_payment_deadline
                ? `${formatSofiaDeadline(current.early_payment_deadline)} · ${t('admin.sfSofiaTz')}`
                : `31.12.${Number(year) - 1} · 23:59 · ${t('admin.sfSofiaTz')}`}
            </div>
          </div>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-3 text-sm">
          <div className="rounded-xl bg-surface-secondary px-3 py-2">
            <div className="text-muted">{t('admin.sfBase100', { p: formatPolicyPercent(100, locale) })}</div>
            <div className="font-semibold tabular-nums">
              {sampleBase == null ? '—' : formatEurAmount(sampleBase, locale)}
            </div>
          </div>
          <div className="rounded-xl bg-surface-secondary px-3 py-2">
            <div className="text-muted">{t('admin.sfEarlyPay', { p: formatPolicyPercent(earlyPct, locale) })}</div>
            <div className="text-xs text-muted">
              {t('admin.sfUntilDate', {
                d: current?.early_payment_deadline
                  ? formatSofiaDate(current.early_payment_deadline)
                  : deadlineDate
                    ? deadlineDate.split('-').reverse().join('.')
                    : `31.12.${Number(year) - 1}`,
              })}
            </div>
            <div className="font-semibold tabular-nums text-success">
              {early == null ? '—' : formatEurAmount(early, locale)}
            </div>
          </div>
          <div className="rounded-xl bg-surface-secondary px-3 py-2">
            <div className="text-muted">{t('admin.sfLatePay', { p: formatPolicyPercent(latePct, locale) })}</div>
            <div className="text-xs text-muted">{t('admin.sfFromDate', { d: sofiaYearStartLabel(y) })}</div>
            <div className="font-semibold tabular-nums">
              {late == null ? '—' : formatEurAmount(late, locale)}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {isDraft ? (
            <>
              <button
                type="button"
                disabled={saving || !canRate}
                onClick={() => void saveDraft()}
                className="rounded-full border border-border px-4 py-2 text-sm disabled:opacity-50"
              >
                {t('admin.sfSaveDraft')}
              </button>
              <button
                type="button"
                disabled={saving || !canRate}
                onClick={() => void publish()}
                className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {t('admin.sfPublish')}
              </button>
            </>
          ) : null}
          <button
            type="button"
            disabled={saving || !canPay}
            onClick={() => void finalizeYear()}
            className="rounded-full border border-border px-4 py-2 text-sm disabled:opacity-50"
          >
            {t('admin.sfFinalizeYear')}
          </button>
        </div>
      </div>
      )}

      {showRegister && (
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.sfPropertyView')} · {year}
          </p>
          <p className="text-xs text-muted">
            {t('admin.sfRegisterCount', { n: String(registerRows.length) })}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 rounded-[14px] border border-border bg-surface px-3 py-2">
          <label className="text-xs text-secondary">
            {t('admin.sfFilterApt')}
            <input
              value={registerFilters.apartmentQuery}
              onChange={(e) =>
                setRegisterFilters((f) => ({ ...f, apartmentQuery: e.target.value }))
              }
              placeholder={t('admin.sfFilterAptPh')}
              className={`mt-1 block w-36 ${adminFieldClass}`}
            />
          </label>
          <label className="text-xs text-secondary">
            {t('admin.sfFilterStatus')}
            <select
              value={registerFilters.status}
              onChange={(e) =>
                setRegisterFilters((f) => ({
                  ...f,
                  status: e.target.value as SupportFeeRegisterFilters['status'],
                }))
              }
              className={`mt-1 block w-36 ${adminFieldClass}`}
            >
              <option value="all">{t('admin.sfFilterAll')}</option>
              <option value="debt">{t('admin.sfFilterDebt')}</option>
              <option value="settled">{t('admin.sfFilterSettled')}</option>
              <option value="void">{t('admin.sfFilterVoid')}</option>
              <option value="waived">{t('admin.sfFilterWaived')}</option>
            </select>
          </label>
          <label className="text-xs text-secondary">
            {t('admin.sfFilterPricing')}
            <select
              value={registerFilters.pricing}
              onChange={(e) =>
                setRegisterFilters((f) => ({
                  ...f,
                  pricing: e.target.value as SupportFeeRegisterFilters['pricing'],
                }))
              }
              className={`mt-1 block w-40 ${adminFieldClass}`}
            >
              <option value="all">{t('admin.sfFilterAll')}</option>
              <option value="early">{t('admin.sfFilterEarly')}</option>
              <option value="late">{t('admin.sfFilterLate')}</option>
              <option value="standard">{t('admin.sfFilterStandard')}</option>
              <option value="none">{t('admin.sfFilterNoAssessment')}</option>
            </select>
          </label>
          <AdminSecondaryButton
            type="button"
            disabled={!filtersActive}
            onClick={() => setRegisterFilters(EMPTY_SUPPORT_FEE_REGISTER_FILTERS)}
          >
            {t('admin.sfFilterReset')}
          </AdminSecondaryButton>
        </div>
        {properties.length === 0 ? (
          <AdminEmptyState title={t('admin.feeNoLedger')} />
        ) : registerRows.length === 0 ? (
          <AdminEmptyState title={t('admin.sfRegisterEmptyFilter')} />
        ) : (
        <AdminTableShell>
        <table className="w-full min-w-[48rem] text-sm">
          <thead>
            <tr className={adminTableHeadRowClass}>
              <th className={adminTableCellClass}>{t('form.colApt')}</th>
              <th className={adminTableCellClass}>{t('form.colOwner')}</th>
              <th className={adminTableCellClass}>{t('account.sfBase')}</th>
              <th className={adminTableCellClass}>{t('account.sfFinal')}</th>
              <th className={adminTableCellClass}>{t('account.sfFromBalance')}</th>
              <th className={adminTableCellClass}>{t('account.sfRemainingDue')}</th>
              <th className={adminTableCellClass}>{t('admin.status')}</th>
              <th className={adminTableCellClass}>{t('admin.feeActions')}</th>
            </tr>
          </thead>
          <tbody>
            {registerRows.map((row) => {
              const p = properties.find((x) => x.id === row.propertyId);
              if (!p) return null;
              const a = assessments.find((x) => x.property_id === p.id);
              // D1: remaining_due is the canonical outstanding amount.
              const outstanding = a ? Number(a.remaining_due ?? 0) : 0;
              const over = Number(p.overpayment ?? 0);
              const voidElig = a
                ? assessVoidSupportAssessmentEligibility({
                    status: a.status,
                    remainingDue: a.remaining_due,
                    appliedPaymentAmount: a.applied_payment_amount,
                    appliedCreditAmount: a.applied_credit_amount,
                  })
                : null;
              const hasActiveSibling = a
                ? assessments.some(
                    (x) =>
                      x.property_id === a.property_id
                      && x.billing_year === a.billing_year
                      && x.id !== a.id
                      && x.status !== 'void'
                      && x.status !== 'corrected',
                  )
                : false;
              const restoreElig = a
                ? assessRestoreSupportAssessmentEligibility({
                    status: a.status,
                    restoredAt: a.restored_at,
                    restoreLedgerId: a.restore_ledger_id,
                    appliedPaymentAmount: a.applied_payment_amount,
                    appliedCreditAmount: a.applied_credit_amount,
                    finalAmount: a.final_amount,
                    hasActiveSiblingForYear: hasActiveSibling,
                  })
                : null;
              return (
                <tr key={p.id} className={adminTableRowClass}>
                  <td className={`${adminTableCellClass} min-w-0 max-w-[16rem] whitespace-normal break-words`}>
                    {formatPropertyIdentity(p, t)}
                  </td>
                  <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>
                    {p.owner_name ?? '—'}
                  </td>
                  <td className={`${adminTableCellClass} tabular-nums`}>
                    {a
                      ? formatEurAmount(a.base_amount, locale)
                      : (() => {
                          const preview = annualSupportFee(p.area_sqm, supportRate);
                          return preview == null ? '—' : formatEurAmount(preview, locale);
                        })()}
                  </td>
                  <td className={`${adminTableCellClass} tabular-nums`}>{a ? formatEurAmount(a.final_amount, locale) : '—'}</td>
                  <td className={`${adminTableCellClass} tabular-nums`}>{a ? formatEurAmount(a.applied_credit_amount, locale) : '—'}</td>
                  <td className={`${adminTableCellClass} tabular-nums`}>{a ? formatEurAmount(a.remaining_due, locale) : '—'}</td>
                  <td className={adminTableCellClass}>
                    {a?.penalty_waived_at ? (
                      <div className="mb-1">
                        <StatusBadge label={t('admin.sfWaivedBadge')} tone="info" />
                      </div>
                    ) : null}
                    {a?.status === 'void' ? (
                      <StatusBadge label={t('admin.feeVoidedBadge')} tone="warning" />
                    ) : outstanding > 0 ? (
                      <StatusBadge label={`${t('admin.balDebt')} ${formatEurAmount(outstanding, locale)}`} tone="danger" />
                    ) : over > 0 ? (
                      <StatusBadge label={`${t('admin.balOver')} ${formatEurAmount(over, locale)}`} tone="success" />
                    ) : a?.restored_at ? (
                      <StatusBadge label={t('admin.feeRestoredBadge')} tone="info" />
                    ) : (
                      <StatusBadge label={t('admin.balSettled')} tone="neutral" />
                    )}
                    {a?.void_reason ? (
                      <div className="mt-1 text-[10px] text-muted">{a.void_reason}</div>
                    ) : null}
                    {a?.restore_reason ? (
                      <div className="mt-1 text-[10px] text-muted">{a.restore_reason}</div>
                    ) : null}
                    {a && a.status !== 'void' ? (
                      <div className="mt-1 text-xs text-muted">
                        {a.pricing_rule === 'early_full_payment'
                          ? t('account.sfPaidEarly')
                          : a.pricing_rule === 'late'
                            ? t('account.sfPriceAfterYearStart')
                            : t('account.sfStandardFee')}
                      </div>
                    ) : null}
                  </td>
                  <td className={adminTableCellClass}>
                    {canPay && a && a.status !== 'void' && voidElig?.ok ? (
                      <button
                        type="button"
                        data-void-assessment-id={a.id}
                        data-void-property-id={String(p.id)}
                        data-void-apartment={String(p.apartment_number)}
                        className="rounded-full border border-border px-2 py-0.5 text-xs text-secondary"
                        onClick={() => {
                          clearRestorePanel();
                          setVoidTarget(
                            buildSupportFeeVoidTarget({
                              assessment: a,
                              apartmentNumber: p.apartment_number,
                            }),
                          );
                          setVoidReason('');
                          setVoidAptConfirm('');
                          setVoidConfirm(false);
                        }}
                      >
                        {t('admin.feeVoidAssessment')}
                      </button>
                    ) : canPay && a && a.status === 'void' && restoreElig?.ok ? (
                      <button
                        type="button"
                        data-restore-assessment-id={a.id}
                        data-restore-property-id={String(p.id)}
                        data-restore-apartment={String(p.apartment_number)}
                        className="rounded-full border border-border px-2 py-0.5 text-xs text-secondary"
                        onClick={() => {
                          clearVoidPanel();
                          setRestoreTarget(
                            buildSupportFeeRestoreTarget({
                              assessment: a,
                              apartmentNumber: p.apartment_number,
                              restoreAmount: restoreElig.restoreAmount,
                            }),
                          );
                          setRestoreReason('');
                          setRestoreAptConfirm('');
                          setRestoreConfirm(false);
                        }}
                      >
                        {t('admin.feeRestoreAssessment')}
                      </button>
                    ) : a?.status === 'void' ? (
                      <span className="text-[10px] text-muted">
                        {restoreElig && !restoreElig.ok
                          ? t('admin.feeRestoreBlocked')
                          : t('admin.feeVoidedBadge')}
                      </span>
                    ) : a && voidElig && !voidElig.ok ? (
                      <span className="text-[10px] text-muted">{t('admin.feeVoidBlockedPaid')}</span>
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
        )}

        <div className={`${adminCardClass} p-4 md:p-5`}>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.sfOpsHistory')}
          </p>
          <p className="mt-1 text-xs text-muted">{t('admin.sfOpsHistoryHint')}</p>
          {historyRows.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.feeNoLedger')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.date')}</th>
                      <th className={adminTableCellClass}>{t('form.colApt')}</th>
                      <th className={adminTableCellClass}>{t('admin.kind')}</th>
                      <th className={adminTableCellClass}>{t('admin.amount')}</th>
                      <th className={adminTableCellClass}>{t('admin.sfHistAuthor')}</th>
                      <th className={adminTableCellClass}>{t('admin.sfHistBasis')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRows.map((h) => (
                      <tr key={h.id} className={adminTableRowClass}>
                        <td className={adminTableCellClass}>
                          {formatOwnerDateTime(h.createdAt, locale)}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>№ {h.apartmentNumber}</td>
                        <td className={adminTableCellClass}>
                          <div>{t(supportFeeHistoryKindLabelKey(h.historyKind))}</div>
                          {h.period ? (
                            <div className="text-[10px] text-muted">{h.period}</div>
                          ) : null}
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
        {canPay && voidTarget ? (
          <div className={`${adminCardClass} mt-4 p-4 text-sm`} data-void-panel="1">
            <p className="font-medium">{t('admin.feeVoidAssessment')}</p>
            <p className="mt-1 text-xs text-muted">{t('admin.feeVoidConfirm')}</p>
            <dl className="mt-3 grid gap-1 rounded-lg border border-border bg-background px-3 py-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('form.colApt')}</dt>
                <dd className="font-semibold tabular-nums">№ {voidTarget.apartmentNumber}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('admin.sfYear')}</dt>
                <dd className="font-semibold tabular-nums">{voidTarget.billingYear}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('account.sfFinal')}</dt>
                <dd className="font-semibold tabular-nums">{formatEurAmount(voidTarget.finalAmount, locale)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('account.sfRemainingDue')}</dt>
                <dd className="font-semibold tabular-nums text-danger">{formatEurAmount(voidTarget.remainingDue, locale)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">ID</dt>
                <dd className="font-mono text-[10px] text-secondary">{voidTarget.assessmentId}</dd>
              </div>
            </dl>
            <label className="mt-3 block text-secondary">
              {t('admin.feeVoidAptConfirm', { n: voidTarget.apartmentNumber })}
              <input
                value={voidAptConfirm}
                onChange={(e) => setVoidAptConfirm(e.target.value)}
                autoComplete="off"
                className={`mt-1 ${adminFieldClass}`}
                placeholder={String(voidTarget.apartmentNumber)}
              />
            </label>
            <label className="mt-2 block text-secondary">
              {t('admin.feeVoidReason')}
              <input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className={`mt-1 ${adminFieldClass}`}
              />
            </label>
            <label className="mt-2 flex items-center gap-2 text-secondary">
              <input
                type="checkbox"
                checked={voidConfirm}
                onChange={(e) => setVoidConfirm(e.target.checked)}
              />
              {t('admin.feeActionConfirm')}
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                data-void-submit="1"
                disabled={
                  voidBusy
                  || !voidConfirm
                  || !voidReason.trim()
                  || voidAptConfirm.trim() !== voidTarget.apartmentNumber
                }
                className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                onClick={async () => {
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
                    onError(t('admin.feeVoidTargetMismatch'));
                    clearVoidPanel();
                    return;
                  }
                  setVoidBusy(true);
                  try {
                    const { error } = await supabase.rpc('void_support_fee_assessment', {
                      p_assessment_id: frozen.assessmentId,
                      p_reason: voidReason.trim(),
                      p_idempotency_key: crypto.randomUUID(),
                      p_expected_property_id: frozen.propertyId,
                    });
                    if (error) throw error;
                    clearVoidPanel();
                    await load();
                    await onReload();
                  } catch (err: unknown) {
                    onError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
                  } finally {
                    setVoidBusy(false);
                  }
                }}
              >
                {voidBusy ? t('admin.feeVoidBusy') : t('admin.feeVoidSubmit')}
              </button>
              <button
                type="button"
                disabled={voidBusy}
                className="rounded-full border border-border px-4 py-1.5 text-sm text-secondary"
                onClick={() => clearVoidPanel()}
              >
                {t('admin.feeActionCancel')}
              </button>
            </div>
          </div>
        ) : null}
        {canPay && restoreTarget ? (
          <div className={`${adminCardClass} mt-4 p-4 text-sm`} data-restore-panel="1">
            <p className="font-medium">{t('admin.feeRestoreAssessment')}</p>
            <p className="mt-1 text-xs text-muted">{t('admin.feeRestoreConfirm')}</p>
            <dl className="mt-3 grid gap-1 rounded-lg border border-border bg-background px-3 py-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('form.colApt')}</dt>
                <dd className="font-semibold tabular-nums">№ {restoreTarget.apartmentNumber}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('admin.sfYear')}</dt>
                <dd className="font-semibold tabular-nums">{restoreTarget.billingYear}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('account.sfFinal')}</dt>
                <dd className="font-semibold tabular-nums">{formatEurAmount(restoreTarget.finalAmount, locale)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">{t('account.sfRemainingDue')}</dt>
                <dd className="font-semibold tabular-nums text-danger">{formatEurAmount(restoreTarget.restoreAmount, locale)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">ID</dt>
                <dd className="font-mono text-[10px] text-secondary">{restoreTarget.assessmentId}</dd>
              </div>
            </dl>
            <label className="mt-3 block text-secondary">
              {t('admin.feeRestoreAptConfirm', { n: restoreTarget.apartmentNumber })}
              <input
                value={restoreAptConfirm}
                onChange={(e) => setRestoreAptConfirm(e.target.value)}
                autoComplete="off"
                className={`mt-1 ${adminFieldClass}`}
                placeholder={String(restoreTarget.apartmentNumber)}
              />
            </label>
            <label className="mt-2 block text-secondary">
              {t('admin.feeRestoreReason')}
              <input
                value={restoreReason}
                onChange={(e) => setRestoreReason(e.target.value)}
                className={`mt-1 ${adminFieldClass}`}
              />
            </label>
            <label className="mt-2 flex items-center gap-2 text-secondary">
              <input
                type="checkbox"
                checked={restoreConfirm}
                onChange={(e) => setRestoreConfirm(e.target.checked)}
              />
              {t('admin.feeActionConfirm')}
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                data-restore-submit="1"
                disabled={
                  restoreBusy
                  || !restoreConfirm
                  || !restoreReason.trim()
                  || restoreAptConfirm.trim() !== restoreTarget.apartmentNumber
                }
                className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                onClick={async () => {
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
                    onError(t('admin.feeRestoreTargetMismatch'));
                    clearRestorePanel();
                    return;
                  }
                  setRestoreBusy(true);
                  try {
                    const { error } = await supabase.rpc('restore_support_fee_assessment', {
                      p_assessment_id: frozen.assessmentId,
                      p_reason: restoreReason.trim(),
                      p_idempotency_key: crypto.randomUUID(),
                      p_expected_property_id: frozen.propertyId,
                    });
                    if (error) throw error;
                    clearRestorePanel();
                    await load();
                    await onReload();
                  } catch (err: unknown) {
                    onError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
                  } finally {
                    setRestoreBusy(false);
                  }
                }}
              >
                {restoreBusy ? t('admin.feeRestoreBusy') : t('admin.feeRestoreSubmit')}
              </button>
              <button
                type="button"
                disabled={restoreBusy}
                className="rounded-full border border-border px-4 py-1.5 text-sm text-secondary"
                onClick={() => clearRestorePanel()}
              >
                {t('admin.feeActionCancel')}
              </button>
            </div>
          </div>
        ) : null}
        {canPay ? (
          <form
            className="mt-4 grid gap-2 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              void finalizeOneProperty();
            }}
          >
            <p className="sm:col-span-3 text-sm font-medium">{t('admin.sfFinalizeOne')}</p>
            <p className="sm:col-span-3 text-xs text-muted">{t('admin.sfFinalizeOneHint')}</p>
            <div className="sm:col-span-3 flex flex-wrap gap-2">
              {yearChoices.map((choice) => (
                <button
                  key={`finalize-y-${choice}`}
                  type="button"
                  onClick={() => setYear(String(choice))}
                  className={`shrink-0 rounded-full border px-3 py-1 text-sm ${
                    choice === y ? 'border-accent/30 bg-accent-bg text-accent' : 'border-border text-secondary'
                  }`}
                >
                  {choice}
                </button>
              ))}
            </div>
            <select
              required
              value={finalizePropertyId}
              onChange={(e) => setFinalizePropertyId(e.target.value)}
              className={adminFieldClass}
            >
              <option value="">{t('form.pickApt')}</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatPropertyIdentity(p, t)}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={saving || !finalizePropertyId}
              className="rounded-full border border-border px-4 py-2 text-sm disabled:opacity-50 sm:col-span-2"
            >
              {t('admin.sfFinalizeOneAction', { y: year })}
            </button>
          </form>
        ) : null}
        {canPay ? (
          <form
            className="mt-4 grid gap-2 sm:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (saving) return;
              if (!waiveId || !validateWaiveLateIncreaseReason(waiveReason)) {
                onError(t('admin.sfErrWaiveReason'));
                return;
              }
              const target = assessments.find((a) => a.id === waiveId);
              const elig = assessWaiveLateIncreaseEligibility({
                status: target?.status,
                pricingRule: target?.pricing_rule,
                increasePercent: target?.increase_percent,
                baseAmount: target?.base_amount,
                lateAmount: target?.late_amount,
                remainingDue: target?.remaining_due,
                alreadyWaived: Boolean(target?.penalty_waived_at),
              });
              if (!elig.ok) {
                onError(t('admin.sfErrWaiveNotEligible'));
                return;
              }
              const ok = await confirm({
                title: t('common.confirmAction'),
                description: t('admin.sfWaiveConfirm'),
                confirmLabel: t('common.yes'),
                cancelLabel: t('common.cancel'),
                tone: 'danger',
              });
              if (!ok) return;
              setSaving(true);
              try {
                const { error } = await supabase.rpc('waive_support_fee_late_increase', {
                  p_assessment_id: waiveId,
                  p_reason: waiveReason.trim(),
                  p_idempotency_key: crypto.randomUUID(),
                });
                if (error) throw error;
                setWaiveId('');
                setWaiveReason('');
                await load();
                await onReload();
              } catch (err: unknown) {
                onError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
              } finally {
                setSaving(false);
              }
            }}
          >
            <p className="sm:col-span-4 text-sm font-medium">{t('admin.sfWaivePenalty')}</p>
            <p className="sm:col-span-4 text-xs text-muted">{t('admin.sfWaivePenaltyHint')}</p>
            <select
              required
              value={waiveId}
              onChange={(e) => setWaiveId(e.target.value)}
              className={adminFieldClass}
            >
              <option value="">{t('form.pickApt')}</option>
              {assessments
                .filter((a) =>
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
                .map((a) => {
                  const p = properties.find((x) => x.id === a.property_id);
                  const rowElig = assessWaiveLateIncreaseEligibility({
                    status: a.status,
                    pricingRule: a.pricing_rule,
                    increasePercent: a.increase_percent,
                    baseAmount: a.base_amount,
                    lateAmount: a.late_amount,
                    remainingDue: a.remaining_due,
                    alreadyWaived: Boolean(a.penalty_waived_at),
                  });
                  const amt = rowElig.ok ? rowElig.waiveAmount : 0;
                  return (
                    <option key={a.id} value={a.id}>
                      {formatPropertyIdentityFromList(properties, a.property_id, t, p?.apartment_number)} · −
                      {formatEurAmount(amt, locale)}
                    </option>
                  );
                })}
            </select>
            <input
              required
              value={waiveReason}
              onChange={(e) => setWaiveReason(e.target.value)}
              placeholder={t('admin.sfWaiveReason')}
              className={`${adminFieldClass} sm:col-span-2`}
            />
            <button
              type="submit"
              disabled={saving || !waiveId}
              className="rounded-full border border-border px-4 py-2 text-sm disabled:opacity-50"
            >
              {saving ? t('common.saving') : t('admin.sfWaivePenaltyAction')}
            </button>
          </form>
        ) : null}
        {canPay ? (
          <form
            className="mt-4 grid gap-2 sm:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (saving) return;
              if (!corrId || !corrReason.trim()) return;
              setSaving(true);
              try {
                const { error } = await supabase.rpc('record_support_fee_assessment_correction', {
                  p_assessment_id: corrId,
                  p_amount: Number(String(corrAmt).replace(',', '.')),
                  p_reason: corrReason.trim(),
                });
                if (error) throw error;
                setCorrAmt('');
                setCorrReason('');
                await load();
                await onReload();
              } catch (err: unknown) {
                onError(toUserFacingMessage(err, t, { context: 'finance', fallback: t('admin.sfSaveFailed') }));
              } finally {
                setSaving(false);
              }
            }}
          >
            <p className="sm:col-span-4 text-sm font-medium">{t('admin.sfCorrection')}</p>
            <p className="sm:col-span-4 text-xs text-muted">{t('admin.sfCorrectionHint')}</p>
            <select
              required
              value={corrId}
              onChange={(e) => setCorrId(e.target.value)}
              className={adminFieldClass}
            >
              <option value="">{t('form.pickApt')}</option>
              {assessments.map((a) => {
                const p = properties.find((x) => x.id === a.property_id);
                return (
                  <option key={a.id} value={a.id}>
                    {formatPropertyIdentityFromList(properties, a.property_id, t, p?.apartment_number)} ·{' '}
                    {a.billing_year}
                  </option>
                );
              })}
            </select>
            <input
              required
              type="number"
              step="0.01"
              value={corrAmt}
              onChange={(e) => setCorrAmt(e.target.value)}
              placeholder={t('admin.sfCorrectionAmount')}
              className={adminFieldClass}
            />
            <input
              required
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder={t('admin.sfCorrectionReason')}
              className={adminFieldClass}
            />
            <button type="submit" disabled={saving} className="rounded-full border border-border px-4 py-2 text-sm disabled:opacity-50">
              {t('common.save')}
            </button>
          </form>
        ) : null}
      </div>
      )}
    </div>
  );
}
