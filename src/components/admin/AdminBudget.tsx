'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import {
  budgetStatusTone,
  canSeeBudgetAdmin,
  categoryLabel,
  complexBudgetCategories,
  isBudgetOverspent,
  moneyEur,
  type BudgetAdjustment,
  type BudgetCategory,
  type BudgetExecutionRow,
  type BudgetLineRow,
  type BudgetYear,
} from '@/lib/budget';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import {
  ArrowUpFromLine,
  Coins,
  Layers,
  RefreshCw,
} from 'lucide-react';

type BudgetPanelTab = 'overview' | 'lines' | 'execution' | 'adjustments' | 'new';

export function AdminBudget({
  supabase,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  staffRole: string;
}) {
  const { t, locale } = useI18n();
  const canSee = canSeeBudgetAdmin(staffRole);

  const [years, setYears] = useState<BudgetYear[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>('');
  const [lines, setLines] = useState<BudgetLineRow[]>([]);
  const [execution, setExecution] = useState<BudgetExecutionRow[]>([]);
  const [adjustments, setAdjustments] = useState<BudgetAdjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<BudgetPanelTab>('overview');

  const [newYear, setNewYear] = useState(String(new Date().getFullYear() + 1));
  const [decisionNote, setDecisionNote] = useState('');
  const [adjCategoryId, setAdjCategoryId] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const selectedYear = useMemo(
    () => years.find((y) => y.id === selectedYearId) ?? null,
    [years, selectedYearId],
  );

  const statusLabel = useCallback(
    (s: string) => {
      const key = `admin.budgetStatus_${s}` as const;
      const v = t(key);
      return v === key ? s : v;
    },
    [t],
  );

  const loadYears = useCallback(async () => {
    const { data, error: rpcErr } = await supabase.rpc('admin_list_budget_years');
    if (rpcErr) {
      if (isMissingRelation(rpcErr, 'admin_list_budget_years')) {
        setYears([]);
        setError(t('admin.budgetMigrationNeeded'));
        return;
      }
      throw rpcErr;
    }
    const list = ((data as BudgetYear[] | null) ?? []).map((y) => ({
      ...y,
      id: String(y.id),
      decision_id: y.decision_id != null ? String(y.decision_id) : null,
    }));
    setYears(list);
    if (!selectedYearId && list.length > 0) {
      setSelectedYearId(list[0].id);
    }
  }, [selectedYearId, supabase, t]);

  const loadDetail = useCallback(async (yearId: string) => {
    if (!yearId) {
      setLines([]);
      setExecution([]);
      setAdjustments([]);
      return;
    }
    const [linesRes, execRes, adjRes] = await Promise.all([
      supabase.rpc('admin_list_budget_lines', { p_year_id: yearId }),
      supabase.rpc('admin_budget_execution', { p_year_id: yearId }),
      supabase.rpc('admin_list_budget_adjustments', { p_year_id: yearId }),
    ]);
    if (linesRes.error) throw linesRes.error;
    if (execRes.error) throw execRes.error;
    if (adjRes.error && !isMissingRelation(adjRes.error, 'admin_list_budget_adjustments')) {
      throw adjRes.error;
    }
    setLines(
      ((linesRes.data as BudgetLineRow[] | null) ?? []).map((l) => ({
        ...l,
        id: String(l.id),
        year_id: String(l.year_id),
        category_id: String(l.category_id),
        planned_amount_eur: Number(l.planned_amount_eur),
      })),
    );
    setExecution(
      ((execRes.data as BudgetExecutionRow[] | null) ?? []).map((r) => ({
        ...r,
        category_id: String(r.category_id),
        planned_amount_eur: Number(r.planned_amount_eur),
        expenses_amount_eur: Number(r.expenses_amount_eur ?? 0),
        adjustments_amount_eur: Number(r.adjustments_amount_eur ?? 0),
        actual_amount_eur: Number(r.actual_amount_eur),
        remaining_amount_eur: Number(r.remaining_amount_eur),
        opening_amount_eur: Number(r.opening_amount_eur ?? 0),
        operational_amount_eur: Number(r.operational_amount_eur ?? r.expenses_amount_eur ?? 0),
        total_expenses_eur: Number(r.total_expenses_eur ?? r.actual_amount_eur),
        plan_remainder_eur: Number(r.plan_remainder_eur ?? r.remaining_amount_eur),
      })),
    );
    setAdjustments(
      ((adjRes.data as BudgetAdjustment[] | null) ?? []).map((a) => ({
        ...a,
        id: String(a.id),
        year_id: String(a.year_id),
        category_id: String(a.category_id),
        amount_eur: Number(a.amount_eur),
      })),
    );
  }, [supabase]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catRes = await supabase.rpc('admin_list_budget_categories');
      if (catRes.error) {
        if (isMissingRelation(catRes.error, 'admin_list_budget_categories')) {
          setError(t('admin.budgetMigrationNeeded'));
          setCategories([]);
          return;
        }
        throw catRes.error;
      }
      setCategories(
        ((catRes.data as BudgetCategory[] | null) ?? []).map((c) => ({
          ...c,
          id: String(c.id),
        })),
      );
      await loadYears();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [loadYears, supabase, t]);

  useEffect(() => {
    if (canSee) void load();
  }, [canSee, load]);

  useEffect(() => {
    if (!selectedYearId) return;
    void (async () => {
      try {
        await loadDetail(selectedYearId);
      } catch (e: unknown) {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    })();
  }, [loadDetail, selectedYearId, t]);

  const planCategories = useMemo(() => complexBudgetCategories(categories), [categories]);

  useEffect(() => {
    if (!adjCategoryId && planCategories.length > 0) {
      setAdjCategoryId(planCategories[0].id);
    } else if (
      adjCategoryId &&
      planCategories.length > 0 &&
      !planCategories.some((c) => c.id === adjCategoryId)
    ) {
      setAdjCategoryId(planCategories[0].id);
    }
  }, [adjCategoryId, planCategories]);

  const planTotals = useMemo(() => {
    const planned = execution.reduce((sum, row) => sum + Number(row.planned_amount_eur ?? 0), 0);
    const spent = execution.reduce(
      (sum, row) => sum + Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0),
      0,
    );
    return { planned, spent, remainder: planned - spent };
  }, [execution]);

  const overspendCategories = useMemo(
    () =>
      execution.filter((row) =>
        isBudgetOverspent(row.plan_remainder_eur ?? row.remaining_amount_eur),
      ),
    [execution],
  );

  const executionPct = useMemo(() => {
    if (planTotals.planned <= 0) return 0;
    return Math.min(100, Math.max(0, (planTotals.spent / planTotals.planned) * 100));
  }, [planTotals.planned, planTotals.spent]);

  const executionPctLabel = useMemo(
    () =>
      `${executionPct.toLocaleString(locale.startsWith('en') ? 'en-GB' : locale.startsWith('bg') ? 'bg-BG' : 'ru-RU', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })} %`,
    [executionPct, locale],
  );

  async function createYear() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const y = Number(newYear);
      const { data, error: rpcErr } = await supabase.rpc('admin_create_budget_year', {
        p_calendar_year: y,
        p_title: null,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.budgetYearCreated'));
      const id = String((data as { id?: string })?.id ?? '');
      await loadYears();
      if (id) {
        setSelectedYearId(id);
        setPanelTab('overview');
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function saveLine(categoryId: string, amount: string, note: string | null) {
    if (!selectedYearId || selectedYear?.status !== 'draft') return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_upsert_budget_line', {
        p_year_id: selectedYearId,
        p_category_id: categoryId,
        p_planned_amount_eur: Number(amount) || 0,
        p_note: note,
      });
      if (rpcErr) throw rpcErr;
      await loadDetail(selectedYearId);
      setSuccess(t('admin.budgetLineSaved'));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: string) {
    if (!selectedYearId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_set_budget_year_status', {
        p_year_id: selectedYearId,
        p_status: status,
        p_decision_note: status === 'adopted' ? decisionNote.trim() || null : null,
        p_decision_id: null,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.budgetStatusUpdated'));
      await loadYears();
      await loadDetail(selectedYearId);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function createAdjustment() {
    if (!selectedYearId || !adjCategoryId) return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_create_budget_adjustment', {
        p_year_id: selectedYearId,
        p_category_id: adjCategoryId,
        p_amount_eur: Number(adjAmount),
        p_reason: adjReason.trim(),
      });
      if (rpcErr) throw rpcErr;
      setAdjAmount('');
      setAdjReason('');
      setSuccess(t('admin.budgetAdjCreated'));
      await loadDetail(selectedYearId);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  const canAdjust =
    selectedYear?.status === 'published' || selectedYear?.status === 'adopted';

  const tabItems = [
    { id: 'overview', label: t('admin.budgetTabOverview') },
    { id: 'lines', label: t('admin.budgetLines') },
    { id: 'execution', label: t('admin.budgetTabExecution') },
    { id: 'adjustments', label: t('admin.budgetAdjustments') },
    { id: 'new', label: t('admin.budgetTabNew') },
  ];

  if (!canSee) {
    return (
      <div className="space-y-4">
        <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={`${adminFieldClass} min-w-[6.5rem]`}
            value={selectedYearId}
            aria-label={t('admin.budgetSelectYear')}
            onChange={(e) => setSelectedYearId(e.target.value)}
          >
            {years.length === 0 ? (
              <option value="">{t('admin.budgetSelectYear')}</option>
            ) : null}
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.calendar_year}
              </option>
            ))}
          </select>
          {selectedYear ? (
            <StatusBadge
              label={statusLabel(selectedYear.status)}
              tone={budgetStatusTone(selectedYear.status)}
            />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedYear?.status === 'draft' ? (
            <AdminPrimaryButton type="button" disabled={busy} onClick={() => void setStatus('published')}>
              {t('admin.budgetPublish')}
            </AdminPrimaryButton>
          ) : null}
          {selectedYear?.status === 'published' ? (
            <>
              <AdminSecondaryButton type="button" disabled={busy} onClick={() => void setStatus('draft')}>
                {t('admin.budgetReopen')}
              </AdminSecondaryButton>
              <label className="grid min-w-[10rem] flex-1 gap-1 text-xs text-secondary sm:min-w-[12rem]">
                {t('admin.budgetDecisionNote')}
                <input
                  className={adminFieldClass}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder={t('admin.budgetDecisionNotePh')}
                />
              </label>
              <AdminPrimaryButton type="button" disabled={busy} onClick={() => void setStatus('adopted')}>
                {t('admin.budgetAdopt')}
              </AdminPrimaryButton>
            </>
          ) : null}
          <AdminSecondaryButton
            type="button"
            disabled={busy || loading}
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
            {t('admin.secRefresh')}
          </AdminSecondaryButton>
          {selectedYear?.status === 'adopted' ? (
            <AdminSecondaryButton type="button" disabled={busy} onClick={() => void setStatus('closed')}>
              {t('admin.budgetClose')}
            </AdminSecondaryButton>
          ) : null}
        </div>
      </div>

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        <SectionPanelTabs
          aria-label={t('admin.budget')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as BudgetPanelTab)}
          items={tabItems}
        />

        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : panelTab === 'new' ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{t('admin.budgetTabNew')}</h3>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs text-secondary">
                {t('admin.budgetNewYear')}
                <input
                  className={adminFieldClass}
                  type="number"
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                />
              </label>
              <AdminPrimaryButton type="button" disabled={busy} onClick={() => void createYear()}>
                {t('admin.budgetCreateYear')}
              </AdminPrimaryButton>
            </div>
          </div>
        ) : !selectedYear ? (
          <AdminEmptyState title={t('admin.budgetEmpty')} />
        ) : panelTab === 'overview' ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <OverviewKpi
                icon={<Layers className="h-5 w-5" aria-hidden strokeWidth={2} />}
                iconClass="bg-accent/15 text-accent"
                label={t('admin.budgetPlanned')}
                value={moneyEur(planTotals.planned)}
              />
              <OverviewKpi
                icon={<ArrowUpFromLine className="h-5 w-5" aria-hidden strokeWidth={2} />}
                iconClass="bg-accent/15 text-accent"
                label={t('admin.budgetExpensesKpi')}
                value={moneyEur(planTotals.spent)}
              />
              <OverviewKpi
                icon={<Coins className="h-5 w-5" aria-hidden strokeWidth={2} />}
                iconClass="bg-emerald-600/15 text-emerald-700"
                label={t('admin.budgetPlanRemainder')}
                value={moneyEur(planTotals.remainder)}
              />
            </div>
            <p className="text-xs text-muted">{t('admin.budgetPlanRemainderHint')}</p>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('admin.budgetPlanExecution')}
                </h3>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {executionPctLabel}
                </span>
              </div>
              <div
                className="h-2.5 overflow-hidden rounded-full bg-border/70"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(executionPct)}
                aria-label={t('admin.budgetPlanExecution')}
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${executionPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">
                {t('admin.budgetOverspendTitle')}
              </h3>
              {overspendCategories.length === 0 ? (
                <AdminEmptyState title={t('admin.budgetOverspendEmpty')} />
              ) : (
                <AdminTableShell>
                  <table className="w-full min-w-[36rem] text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.budgetCategory')}</th>
                        <th className={adminTableCellClass}>{t('admin.budgetPlanned')}</th>
                        <th className={adminTableCellClass}>{t('admin.budgetExpensesKpi')}</th>
                        <th className={adminTableCellClass}>{t('admin.budgetDeviation')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overspendCategories.map((row) => {
                        const remainder = Number(
                          row.plan_remainder_eur ?? row.remaining_amount_eur,
                        );
                        const spent = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
                        return (
                          <tr key={row.category_id} className={adminTableRowClass}>
                            <td className={adminTableCellClass}>
                              {categoryLabel(
                                categories.find((c) => c.id === row.category_id) ?? {
                                  name_ru: row.category_name_ru,
                                  name_en: '',
                                  name_bg: '',
                                  code: row.category_code,
                                },
                                locale,
                              )}
                            </td>
                            <td className={`${adminTableCellClass} tabular-nums`}>
                              {moneyEur(row.planned_amount_eur)}
                            </td>
                            <td className={`${adminTableCellClass} tabular-nums`}>
                              {moneyEur(spent)}
                            </td>
                            <td className={adminTableCellClass}>
                              <span className="inline-flex rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-semibold tabular-nums text-warning">
                                {moneyEur(remainder)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AdminTableShell>
              )}
            </div>
          </div>
        ) : panelTab === 'lines' ? (
          <div className="space-y-3">
            {lines.length === 0 ? (
              <AdminEmptyState title={t('admin.budgetEmpty')} />
            ) : (
              <AdminTableShell>
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.budgetCategory')}</th>
                      <th className={adminTableCellClass}>{t('admin.budgetPlanned')}</th>
                      <th className={adminTableCellClass} />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line) => (
                      <BudgetLineEditor
                        key={line.id}
                        line={line}
                        categoryName={categoryLabel(
                          categories.find((c) => c.id === line.category_id) ?? {
                            name_ru: line.category_name_ru,
                            name_en: '',
                            name_bg: '',
                            code: line.category_code,
                          },
                          locale,
                        )}
                        editable={selectedYear.status === 'draft'}
                        busy={busy}
                        onSave={(amount, note) => void saveLine(line.category_id, amount, note)}
                        saveLabel={t('common.save')}
                      />
                    ))}
                  </tbody>
                </table>
              </AdminTableShell>
            )}
          </div>
        ) : panelTab === 'execution' ? (
          <div className="space-y-3">
            {isBudgetOverspent(planTotals.remainder) ? (
              <AdminInlineAlert tone="warning">
                {t('admin.budgetOverspendWarn', { r: moneyEur(planTotals.remainder) })}
                {overspendCategories.length > 0
                  ? ` ${t('admin.budgetOverspendCats', {
                      n: String(overspendCategories.length),
                    })}`
                  : null}
              </AdminInlineAlert>
            ) : null}
            <AdminTableShell>
              <table className="w-full min-w-[48rem] text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('admin.budgetCategory')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetPlanned')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetOpening')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetOperational')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetTotalExpenses')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetPlanRemainder')}</th>
                    <th className={adminTableCellClass}>{t('admin.budgetAdjustments')}</th>
                  </tr>
                </thead>
                <tbody>
                  {execution.map((row) => {
                    const remainder = Number(row.plan_remainder_eur ?? row.remaining_amount_eur);
                    const over = isBudgetOverspent(remainder);
                    return (
                      <tr key={row.category_id} className={adminTableRowClass}>
                        <td className={adminTableCellClass}>
                          {categoryLabel(
                            categories.find((c) => c.id === row.category_id) ?? {
                              name_ru: row.category_name_ru,
                              name_en: '',
                              name_bg: '',
                              code: row.category_code,
                            },
                            locale,
                          )}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {moneyEur(row.planned_amount_eur)}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {moneyEur(row.opening_amount_eur)}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {moneyEur(row.operational_amount_eur)}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {moneyEur(row.total_expenses_eur)}
                        </td>
                        <td
                          className={`${adminTableCellClass} tabular-nums${
                            over ? ' font-semibold text-warning' : ''
                          }`}
                        >
                          {moneyEur(remainder)}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {moneyEur(row.adjustments_amount_eur)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTableShell>
          </div>
        ) : (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{t('admin.budgetAdjTitle')}</h3>
            {canAdjust ? (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.budgetCategory')}
                    <select
                      className={adminFieldClass}
                      value={adjCategoryId}
                      onChange={(e) => setAdjCategoryId(e.target.value)}
                    >
                      {planCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryLabel(c, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.budgetAdjAmount')}
                    <input
                      className={adminFieldClass}
                      type="number"
                      step="0.01"
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.budgetAdjReason')}
                    <input
                      className={adminFieldClass}
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                    />
                  </label>
                </div>
                <AdminPrimaryButton
                  type="button"
                  disabled={busy || !adjReason.trim() || !adjAmount}
                  onClick={() => void createAdjustment()}
                >
                  {t('admin.budgetAdjCreate')}
                </AdminPrimaryButton>
              </>
            ) : (
              <p className="text-xs text-secondary">{t('admin.budgetAdjClosedHint')}</p>
            )}
            {adjustments.length > 0 ? (
              <ul className="space-y-1 text-xs text-secondary">
                {adjustments.slice(0, 20).map((a) => (
                  <li key={a.id}>
                    {moneyEur(a.amount_eur)} · {a.reason}
                    {a.created_by_email ? ` · ${a.created_by_email}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <AdminEmptyState title={t('admin.budgetAdjEmpty')} />
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function OverviewKpi({
  icon,
  iconClass,
  label,
  value,
}: {
  icon: ReactNode;
  iconClass: string;
  label: string;
  value: string;
}) {
  return (
    <div className={`${adminCardClass} flex items-center gap-3 px-4 py-3 shadow-none`}>
      <span
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${iconClass}`}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</div>
      </div>
    </div>
  );
}

function BudgetLineEditor({
  line,
  categoryName,
  editable,
  busy,
  onSave,
  saveLabel,
}: {
  line: BudgetLineRow;
  categoryName: string;
  editable: boolean;
  busy: boolean;
  onSave: (amount: string, note: string | null) => void;
  saveLabel: string;
}) {
  const [amount, setAmount] = useState(String(line.planned_amount_eur));
  const [note, setNote] = useState(line.note ?? '');

  useEffect(() => {
    setAmount(String(line.planned_amount_eur));
    setNote(line.note ?? '');
  }, [line.note, line.planned_amount_eur]);

  return (
    <tr className={adminTableRowClass}>
      <td className={adminTableCellClass}>{categoryName}</td>
      <td className={adminTableCellClass}>
        {editable ? (
          <input
            className={adminFieldClass}
            type="number"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        ) : (
          moneyEur(line.planned_amount_eur)
        )}
      </td>
      <td className={adminTableCellClass}>
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={`${adminFieldClass} min-w-[8rem]`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="button"
              className="text-xs text-accent hover:underline"
              disabled={busy}
              onClick={() => onSave(amount, note.trim() || null)}
            >
              {saveLabel}
            </button>
          </div>
        ) : (
          line.note || '—'
        )}
      </td>
    </tr>
  );
}
