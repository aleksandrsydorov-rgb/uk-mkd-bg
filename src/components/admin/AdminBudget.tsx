'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { useComplexBranding } from '@/components/ComplexBrandingProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import {
  budgetStatusTone,
  canSeeBudgetAdmin,
  categoryLabel,
  complexBudgetCategories,
  isBudgetOverspent,
  isClientExpenseCategory,
  isComplexUnassignedCategory,
  moneyEur,
  type BudgetAdjustment,
  type BudgetCategory,
  type BudgetExecutionRow,
  type BudgetLineRow,
  type BudgetYear,
} from '@/lib/budget';
import {
  buildBudgetAdjustmentsPdfHtmlPages,
  groupBudgetAdjustmentsForPdf,
} from '@/lib/budgetAdjustmentsPdf';
import { downloadHtmlAsPdf } from '@/lib/pdfDownload';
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
import { AdminModal } from '@/components/admin/AdminModal';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import {
  ArrowUpFromLine,
  ChevronDown,
  Coins,
  FileDown,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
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
  const complexBranding = useComplexBranding();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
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
  const [adjExtraSpend, setAdjExtraSpend] = useState('');
  const [adjCredit, setAdjCredit] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjHistoryOpenId, setAdjHistoryOpenId] = useState<string | null>(null);
  const [staffNameByEmail, setStaffNameByEmail] = useState<Record<string, string>>({});
  const [addCategoryId, setAddCategoryId] = useState('');
  const [addName, setAddName] = useState('');
  const [addAmount, setAddAmount] = useState('');
  const [renameTarget, setRenameTarget] = useState<{
    categoryId: string;
    name: string;
  } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);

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
    setAdjHistoryOpenId(null);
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

  const adjStaffEmailsKey = useMemo(() => {
    const emails = new Set<string>();
    for (const a of adjustments) {
      const email = String(a.created_by_email ?? '')
        .trim()
        .toLowerCase();
      if (email) emails.add(email);
    }
    return [...emails].sort().join('\0');
  }, [adjustments]);

  useEffect(() => {
    if (!adjStaffEmailsKey) return;
    const emails = adjStaffEmailsKey.split('\0').filter(Boolean);
    let cancelled = false;
    void (async () => {
      const { data, error: rpcErr } = await supabase.rpc('lookup_staff_display_names', {
        p_emails: emails,
      });
      if (cancelled) return;
      if (rpcErr || !Array.isArray(data)) {
        setStaffNameByEmail({});
        return;
      }
      const next: Record<string, string> = {};
      for (const row of data as Array<{ email?: string | null; name?: string | null }>) {
        const email = String(row.email ?? '')
          .trim()
          .toLowerCase();
        const name = String(row.name ?? '').trim();
        if (email && name) next[email] = name;
      }
      setStaffNameByEmail(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [adjStaffEmailsKey, supabase]);

  const staffNamesForAdj = adjStaffEmailsKey ? staffNameByEmail : {};

  /** Catalog leftover picker: only previously imported/created articles not yet in this year. */
  const planCategories = useMemo(() => complexBudgetCategories(categories), [categories]);

  const availableAddCategories = useMemo(() => {
    const used = new Set(lines.map((l) => l.category_id));
    return planCategories.filter((c) => !used.has(c.id));
  }, [lines, planCategories]);

  /** Adjustments attach only to articles present in this year's plan (incl. 0). */
  const yearPlanCategories = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const fromLines: BudgetCategory[] = [];
    for (const line of lines) {
      const cat = byId.get(line.category_id);
      if (cat && !isClientExpenseCategory(cat) && !isComplexUnassignedCategory(cat)) {
        fromLines.push(cat);
      } else if (!cat) {
        fromLines.push({
          id: line.category_id,
          code: line.category_code,
          name_ru: line.category_name_ru,
          name_en: '',
          name_bg: '',
          sort_order: 0,
          active: true,
          counts_in_complex_budget: true,
        });
      }
    }
    return fromLines;
  }, [categories, lines]);

  const adjustmentGroups = useMemo(
    () =>
      groupBudgetAdjustmentsForPdf({
        adjustments,
        categoryName: (categoryId) => {
          const fromCatalog = categories.find((c) => c.id === categoryId);
          if (fromCatalog) return categoryLabel(fromCatalog, locale);
          const fromExec = execution.find((r) => String(r.category_id) === categoryId);
          return categoryLabel(
            {
              name_ru: fromExec?.category_name_ru ?? '',
              name_en: '',
              name_bg: '',
              code: fromExec?.category_code ?? categoryId,
            },
            locale,
          );
        },
        formatWhen: (iso) => formatOwnerDateTime(iso, locale),
        kindExtra: t('admin.budgetAdjKindExtra'),
        kindCredit: t('admin.budgetAdjKindCredit'),
        responsibleLabel: (email) => {
          const key = String(email ?? '')
            .trim()
            .toLowerCase();
          if (key && staffNamesForAdj[key]) return staffNamesForAdj[key]!;
          return String(email ?? '').trim() || '—';
        },
      }),
    [adjustments, categories, execution, locale, staffNamesForAdj, t],
  );

  /** Plan tab: only real budget_lines for the year (imported/created), including 0. */
  const displayLines = useMemo((): BudgetLineRow[] => lines, [lines]);

  const effectiveAdjCategoryId = useMemo(() => {
    if (adjCategoryId && yearPlanCategories.some((c) => c.id === adjCategoryId)) {
      return adjCategoryId;
    }
    return yearPlanCategories[0]?.id ?? '';
  }, [adjCategoryId, yearPlanCategories]);

  const effectiveAddCategoryId = useMemo(() => {
    if (addName.trim()) return addCategoryId;
    if (availableAddCategories.length === 0) return '';
    if (availableAddCategories.some((c) => c.id === addCategoryId)) return addCategoryId;
    return availableAddCategories[0]?.id ?? '';
  }, [addCategoryId, addName, availableAddCategories]);

  const executionResult = (row: BudgetExecutionRow) => {
    const planned = Number(row.planned_amount_eur ?? 0);
    const fact = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
    const adj = Number(row.adjustments_amount_eur ?? 0);
    return planned + adj - fact;
  };

  /** Spent share of effective plan (plan + adjustments). Bar caps at 100%; label can exceed. */
  const executionRowPct = (row: BudgetExecutionRow) => {
    const planned = Number(row.planned_amount_eur ?? 0);
    const fact = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
    const adj = Number(row.adjustments_amount_eur ?? 0);
    const base = planned + adj;
    if (base <= 0) return fact > 0 ? 100 : 0;
    return Math.max(0, (fact / base) * 100);
  };

  const formatExecutionPct = (pct: number) =>
    `${pct.toLocaleString(locale.startsWith('en') ? 'en-GB' : locale.startsWith('bg') ? 'bg-BG' : 'ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    })} %`;

  const carryoverFromPrior = Number(selectedYear?.carryover_from_prior_eur ?? 0);

  const planTotals = useMemo(() => {
    const planned = execution.reduce((sum, row) => sum + Number(row.planned_amount_eur ?? 0), 0);
    const spent = execution.reduce(
      (sum, row) => sum + Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0),
      0,
    );
    const adjustments = execution.reduce(
      (sum, row) => sum + Number(row.adjustments_amount_eur ?? 0),
      0,
    );
    // Effective year budget includes signed carryover from prior closed year.
    const remainder = planned + carryoverFromPrior + adjustments - spent;
    return { planned, spent, remainder, carryover: carryoverFromPrior };
  }, [carryoverFromPrior, execution]);

  const overspendCategories = useMemo(
    () => execution.filter((row) => isBudgetOverspent(executionResult(row))),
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

  async function addLine() {
    if (!selectedYearId || selectedYear?.status !== 'draft') return;
    const name = addName.trim();
    const fromCatalog = Boolean(effectiveAddCategoryId) && !name;
    if (!fromCatalog && !name) {
      setError(t('admin.budgetNewLineName'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      if (fromCatalog) {
        const { error: rpcErr } = await supabase.rpc('admin_upsert_budget_line', {
          p_year_id: selectedYearId,
          p_category_id: effectiveAddCategoryId,
          p_planned_amount_eur: Number(addAmount) || 0,
          p_note: null,
        });
        if (rpcErr) throw rpcErr;
      } else {
        const { error: rpcErr } = await supabase.rpc('admin_create_budget_category_line', {
          p_year_id: selectedYearId,
          p_name: name,
          p_planned_amount_eur: Number(addAmount) || 0,
          p_note: null,
        });
        if (rpcErr) throw rpcErr;
      }
      setAddAmount('');
      setAddName('');
      const catRes = await supabase.rpc('admin_list_budget_categories');
      if (!catRes.error) {
        setCategories(((catRes.data as BudgetCategory[] | null) ?? []).map((c) => ({
          ...c,
          id: String(c.id),
        })));
      }
      await loadDetail(selectedYearId);
      setSuccess(t('admin.budgetLineSaved'));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  function openRename(categoryId: string, name: string) {
    setRenameTarget({ categoryId, name });
    setRenameValue(name);
  }

  function closeRename() {
    if (busy) return;
    setRenameTarget(null);
    setRenameValue('');
  }

  async function saveRename() {
    if (!renameTarget) return;
    const next = renameValue.trim();
    if (!next) {
      setError(t('admin.budgetRenameCategoryTitle'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_rename_budget_category', {
        p_category_id: renameTarget.categoryId,
        p_name: next,
      });
      if (rpcErr) throw rpcErr;
      const catRes = await supabase.rpc('admin_list_budget_categories');
      if (!catRes.error) {
        setCategories(((catRes.data as BudgetCategory[] | null) ?? []).map((c) => ({
          ...c,
          id: String(c.id),
        })));
      }
      if (selectedYearId) await loadDetail(selectedYearId);
      setRenameTarget(null);
      setRenameValue('');
      setSuccess(t('admin.budgetRenameCategorySaved'));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function deleteLine(categoryId: string, categoryName: string) {
    if (!selectedYearId || selectedYear?.status !== 'draft') return;
    const ok = await confirm({
      title: t('admin.budgetDeleteLine'),
      description: t('admin.budgetDeleteLineConfirm', { name: categoryName }),
      confirmLabel: t('admin.budgetDeleteLine'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_delete_budget_line', {
        p_year_id: selectedYearId,
        p_category_id: categoryId,
      });
      if (rpcErr) throw rpcErr;
      await loadDetail(selectedYearId);
      setSuccess(t('admin.budgetLineDeleted'));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: string) {
    if (!selectedYearId) return;
    if (status === 'closed') {
      const preview = planTotals.remainder;
      const ok = await confirm({
        title: t('admin.budgetCloseConfirmTitle'),
        description: t('admin.budgetCloseConfirmBody', {
          y: String(selectedYear?.calendar_year ?? ''),
          next: String((selectedYear?.calendar_year ?? 0) + 1),
          amount: moneyEur(preview),
        }),
        confirmLabel: t('admin.budgetClose'),
        cancelLabel: t('common.cancel'),
        tone: 'default',
      });
      if (!ok) return;
    }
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
      setSuccess(
        status === 'closed'
          ? t('admin.budgetClosedWithCarryover', {
              next: String((selectedYear?.calendar_year ?? 0) + 1),
            })
          : t('admin.budgetStatusUpdated'),
      );
      await loadYears();
      await loadDetail(selectedYearId);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function exportAdjustmentsPdf() {
    if (!selectedYear) return;
    setPdfBusy(true);
    setError(null);
    try {
      const htmlChunks = await buildBudgetAdjustmentsPdfHtmlPages({
        groups: adjustmentGroups,
        labels: {
          building: complexBranding.complexName.trim() || t('admin.pdfBuilding'),
          title: t('admin.budgetAdjPdfTitle', { y: String(selectedYear.calendar_year) }),
          year: String(selectedYear.calendar_year),
          status: statusLabel(selectedYear.status),
          generated: `${t('admin.pdfGenerated')}: ${formatOwnerDateTime(new Date().toISOString(), locale)}`,
          colWhen: t('admin.budgetAdjPdfColWhen'),
          colKind: t('admin.budgetAdjPdfColKind'),
          colAmount: t('admin.budgetAdjPdfColAmount'),
          colReason: t('admin.budgetAdjReason'),
          colBy: t('admin.budgetAdjPdfColBy'),
          extraTotal: t('admin.budgetAdjPdfExtraTotal'),
          creditTotal: t('admin.budgetAdjPdfCreditTotal'),
          netTotal: t('admin.budgetAdjPdfNetTotal'),
          empty: t('admin.budgetAdjPdfEmpty'),
          kindExtra: t('admin.budgetAdjKindExtra'),
          kindCredit: t('admin.budgetAdjKindCredit'),
          pageOf: (page, total) =>
            t('admin.pollPdfPage', { page: String(page), total: String(total) }),
        },
      });
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadHtmlAsPdf(
        `budget-adjustments-${selectedYear.calendar_year}-${stamp}.pdf`,
        htmlChunks[0] ?? '',
        { htmlChunks },
      );
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.budgetAdjExportPdfFailed')));
    } finally {
      setPdfBusy(false);
    }
  }

  async function createAdjustment() {
    if (!selectedYearId || !effectiveAdjCategoryId) return;
    const extra = Number(adjExtraSpend);
    const credit = Number(adjCredit);
    const hasExtra = Number.isFinite(extra) && extra > 0;
    const hasCredit = Number.isFinite(credit) && credit > 0;
    if (hasExtra && hasCredit) {
      setError(t('admin.budgetAdjOneFieldOnly'));
      return;
    }
    if (!hasExtra && !hasCredit) {
      setError(t('admin.budgetAdjAmountRequired'));
      return;
    }
    // Remainder = plan + adjustments − expenses:
    // credit (+) grows remainder; extra spend (−) shrinks it.
    const signedAmount = hasCredit ? credit : -extra;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_create_budget_adjustment', {
        p_year_id: selectedYearId,
        p_category_id: effectiveAdjCategoryId,
        p_amount_eur: signedAmount,
        p_reason: adjReason.trim(),
      });
      if (rpcErr) throw rpcErr;
      setAdjExtraSpend('');
      setAdjCredit('');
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
      {dialog}
      <AdminModal
        open={renameTarget != null}
        title={t('admin.budgetRenameCategory')}
        onClose={closeRename}
        closeLabel={t('common.close')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <AdminSecondaryButton type="button" disabled={busy} onClick={closeRename}>
              {t('common.cancel')}
            </AdminSecondaryButton>
            <AdminPrimaryButton
              type="button"
              disabled={busy || !renameValue.trim()}
              onClick={() => void saveRename()}
            >
              {t('common.save')}
            </AdminPrimaryButton>
          </div>
        }
      >
        <label className="grid gap-1 text-xs text-secondary">
          {t('admin.budgetRenameCategoryTitle')}
          <input
            className={adminFieldClass}
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void saveRename();
              }
            }}
          />
        </label>
      </AdminModal>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        <SectionPanelTabs
          aria-label={t('admin.budget')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as BudgetPanelTab)}
          items={tabItems}
          end={
            <>
              <select
                className={`${adminFieldClass} !w-auto min-w-[5.5rem] shrink-0`}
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
              {selectedYear?.status === 'draft' ? (
                <AdminPrimaryButton
                  type="button"
                  className="shrink-0 whitespace-nowrap"
                  disabled={busy}
                  onClick={() => void setStatus('published')}
                >
                  {t('admin.budgetPublish')}
                </AdminPrimaryButton>
              ) : null}
              {selectedYear?.status === 'published' ? (
                <>
                  <AdminSecondaryButton
                    type="button"
                    className="shrink-0 whitespace-nowrap"
                    disabled={busy}
                    onClick={() => void setStatus('draft')}
                  >
                    {t('admin.budgetReopen')}
                  </AdminSecondaryButton>
                  <input
                    className={`${adminFieldClass} !w-auto min-w-[8rem] max-w-[12rem] shrink-0`}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    aria-label={t('admin.budgetDecisionNote')}
                    placeholder={t('admin.budgetDecisionNotePh')}
                  />
                  <AdminPrimaryButton
                    type="button"
                    className="shrink-0 whitespace-nowrap"
                    disabled={busy}
                    onClick={() => void setStatus('adopted')}
                  >
                    {t('admin.budgetAdopt')}
                  </AdminPrimaryButton>
                </>
              ) : null}
              {selectedYear?.status === 'adopted' ? (
                <AdminSecondaryButton
                  type="button"
                  className="shrink-0 whitespace-nowrap"
                  disabled={busy}
                  onClick={() => void setStatus('closed')}
                >
                  {t('admin.budgetClose')}
                </AdminSecondaryButton>
              ) : null}
              <AdminSecondaryButton
                type="button"
                disabled={busy || loading}
                onClick={() => void load()}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                {t('admin.secRefresh')}
              </AdminSecondaryButton>
            </>
          }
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <OverviewKpi
                icon={<Layers className="h-5 w-5" aria-hidden strokeWidth={2} />}
                iconClass="bg-accent/15 text-accent"
                label={t('admin.budgetPlanned')}
                value={moneyEur(planTotals.planned)}
              />
              <OverviewKpi
                icon={<Coins className="h-5 w-5" aria-hidden strokeWidth={2} />}
                iconClass={
                  planTotals.carryover < 0
                    ? 'bg-warning/15 text-warning'
                    : 'bg-emerald-600/15 text-emerald-700'
                }
                label={t('admin.budgetCarryoverFromPrior', {
                  y: String((selectedYear?.calendar_year ?? 1) - 1),
                })}
                value={moneyEur(planTotals.carryover)}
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
            {selectedYear?.status === 'closed' && selectedYear.closing_result_eur != null ? (
              <p className="text-xs text-secondary">
                {t('admin.budgetClosedResultLine', {
                  amount: moneyEur(Number(selectedYear.closing_result_eur)),
                  next: String(selectedYear.calendar_year + 1),
                })}
              </p>
            ) : null}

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
                        const remainder = executionResult(row);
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
            {(() => {
              const linesEditable = selectedYear.status === 'draft';
              return (
                <>
                  <div className="flex flex-wrap items-end gap-2 rounded-[14px] border border-border bg-surface-secondary/40 p-3">
                    {availableAddCategories.length > 0 ? (
                      <label className="grid w-full max-w-xs gap-1 text-xs text-secondary">
                        {t('admin.budgetCategory')}
                        <select
                          className={`${adminFieldClass} !w-full`}
                          value={effectiveAddCategoryId}
                          disabled={!linesEditable || busy}
                          onChange={(e) => {
                            setAddCategoryId(e.target.value);
                            setAddName('');
                          }}
                        >
                          {availableAddCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {categoryLabel(c, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <label className="grid min-w-[14rem] flex-1 gap-1 text-xs text-secondary sm:max-w-sm">
                      {t('admin.budgetNewLineName')}
                      <input
                        className={`${adminFieldClass} !w-full`}
                        value={addName}
                        disabled={!linesEditable || busy}
                        onChange={(e) => {
                          setAddName(e.target.value);
                          if (e.target.value.trim()) setAddCategoryId('');
                        }}
                        placeholder={t('admin.budgetNewLineNamePh')}
                      />
                    </label>
                    <label className="grid w-[8.5rem] gap-1 text-xs text-secondary">
                      {t('admin.budgetPlanned')}
                      <input
                        className={`${adminFieldClass} !w-full`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={addAmount}
                        disabled={!linesEditable || busy}
                        onChange={(e) => setAddAmount(e.target.value)}
                        placeholder="0"
                      />
                    </label>
                    <AdminPrimaryButton
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1.5"
                      disabled={
                        !linesEditable || busy || (!addName.trim() && !effectiveAddCategoryId)
                      }
                      onClick={() => void addLine()}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                      {t('admin.budgetAddLine')}
                    </AdminPrimaryButton>
                    <p className="basis-full text-xs text-muted">
                      {linesEditable
                        ? availableAddCategories.length === 0
                          ? t('admin.budgetNoCategoriesLeft')
                          : null
                        : t('admin.budgetLinesReadOnlyHint')}
                    </p>
                  </div>
                  {displayLines.length === 0 ? (
                    <AdminEmptyState
                      title={t('admin.budgetLinesEmpty')}
                      text={linesEditable ? t('admin.budgetLinesEmptyHint') : undefined}
                    />
                  ) : (
                    <AdminTableShell>
                      <table className="w-full table-fixed border-collapse text-sm">
                        <colgroup>
                          <col className="w-[32%]" />
                          <col className="w-[8rem]" />
                          <col />
                          <col className="w-[12.5rem]" />
                        </colgroup>
                        <thead>
                          <tr className={adminTableHeadRowClass}>
                            <th
                              scope="col"
                              className={`${adminTableCellClass} text-left font-medium uppercase tracking-wide`}
                            >
                              {t('admin.budgetCategory')}
                            </th>
                            <th
                              scope="col"
                              className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                            >
                              {t('admin.budgetPlanned')}
                            </th>
                            <th
                              scope="col"
                              className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                            >
                              {t('admin.budgetNote')}
                            </th>
                            <th scope="col" className={adminTableCellClass}>
                              <span className="sr-only">{t('common.save')}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayLines.map((line) => {
                            const name = categoryLabel(
                              categories.find((c) => c.id === line.category_id) ?? {
                                name_ru: line.category_name_ru,
                                name_en: '',
                                name_bg: '',
                                code: line.category_code,
                              },
                              locale,
                            );
                            const isPersisted = !String(line.id).startsWith('exec-');
                            return (
                              <BudgetLineEditor
                                key={line.id}
                                line={line}
                                categoryName={name}
                                editable={linesEditable}
                                canDelete={isPersisted && linesEditable}
                                busy={busy}
                                onSave={(amount, note) =>
                                  void saveLine(line.category_id, amount, note)
                                }
                                onDelete={() => void deleteLine(line.category_id, name)}
                                onRename={() => openRename(line.category_id, name)}
                                saveLabel={t('common.save')}
                                deleteLabel={t('admin.budgetDeleteLine')}
                                renameLabel={t('admin.budgetRenameCategory')}
                              />
                            );
                          })}
                        </tbody>
                      </table>
                    </AdminTableShell>
                  )}
                </>
              );
            })()}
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
              <table className="w-full table-fixed border-collapse text-sm">
                <colgroup>
                  <col className="w-[40%]" />
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th
                      className={`${adminTableCellClass} text-left font-medium uppercase tracking-wide`}
                    >
                      {t('admin.budgetCategory')}
                    </th>
                    <th
                      className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                    >
                      {t('admin.budgetPlanned')}
                    </th>
                    <th
                      className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                    >
                      {t('admin.budgetTotalExpenses')}
                    </th>
                    <th
                      className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                    >
                      {t('admin.budgetAdjustments')}
                    </th>
                    <th
                      className={`${adminTableCellClass} text-center font-medium uppercase tracking-wide`}
                    >
                      {t('admin.budgetPlanRemainder')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {execution.map((row) => {
                    const fact = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
                    const result = executionResult(row);
                    const over = isBudgetOverspent(result);
                    const pct = executionRowPct(row);
                    const barPct = Math.min(100, pct);
                    const categoryName = categoryLabel(
                      categories.find((c) => c.id === row.category_id) ?? {
                        name_ru: row.category_name_ru,
                        name_en: '',
                        name_bg: '',
                        code: row.category_code,
                      },
                      locale,
                    );
                    return (
                      <tr key={row.category_id} className={adminTableRowClass}>
                        <td className={`${adminTableCellClass} text-left`}>
                          <div className="min-w-0 space-y-1.5">
                            <div className="font-medium text-foreground">{categoryName}</div>
                            <div className="flex items-center gap-2">
                              <div
                                className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-border/70"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(barPct)}
                                aria-label={`${categoryName}: ${formatExecutionPct(pct)}`}
                              >
                                <div
                                  className={`h-full rounded-full transition-[width] ${
                                    over ? 'bg-warning' : 'bg-accent'
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                              <span
                                className={`shrink-0 text-[11px] tabular-nums ${
                                  over ? 'font-semibold text-warning' : 'text-secondary'
                                }`}
                              >
                                {formatExecutionPct(pct)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums`}>
                          {moneyEur(row.planned_amount_eur)}
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums`}>
                          {moneyEur(fact)}
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums`}>
                          {moneyEur(row.adjustments_amount_eur)}
                        </td>
                        <td
                          className={`${adminTableCellClass} text-center tabular-nums${
                            over ? ' font-semibold text-warning' : ''
                          }`}
                        >
                          {moneyEur(result)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTableShell>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t('admin.budgetAdjTitle')}</h3>
              <AdminSecondaryButton
                type="button"
                className="inline-flex items-center gap-1.5"
                disabled={pdfBusy || !selectedYear || adjustmentGroups.length === 0}
                onClick={() => void exportAdjustmentsPdf()}
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                {t('admin.budgetAdjExportPdf')}
              </AdminSecondaryButton>
            </div>
            {canAdjust ? (
              <div className={`${adminCardClass} space-y-2 p-3 shadow-none`}>
                <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(10rem,14rem)_7.5rem_7.5rem_minmax(10rem,1fr)_auto]">
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.budgetCategory')}
                    <select
                      className={`${adminFieldClass} !w-full`}
                      value={effectiveAdjCategoryId}
                      onChange={(e) => setAdjCategoryId(e.target.value)}
                    >
                      {yearPlanCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryLabel(c, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label
                    className="grid gap-1 text-xs text-secondary"
                    title={t('admin.budgetAdjExtraSpendHint')}
                  >
                    {t('admin.budgetAdjExtraSpend')}
                    <input
                      className={`${adminFieldClass} !w-full tabular-nums`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={adjExtraSpend}
                      disabled={Boolean(adjCredit.trim())}
                      onChange={(e) => {
                        setAdjExtraSpend(e.target.value);
                        if (e.target.value.trim()) setAdjCredit('');
                      }}
                      placeholder="0"
                    />
                  </label>
                  <label
                    className="grid gap-1 text-xs text-secondary"
                    title={t('admin.budgetAdjCreditHint')}
                  >
                    {t('admin.budgetAdjCredit')}
                    <input
                      className={`${adminFieldClass} !w-full tabular-nums`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={adjCredit}
                      disabled={Boolean(adjExtraSpend.trim())}
                      onChange={(e) => {
                        setAdjCredit(e.target.value);
                        if (e.target.value.trim()) setAdjExtraSpend('');
                      }}
                      placeholder="0"
                    />
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.budgetAdjReason')}
                    <input
                      className={`${adminFieldClass} !w-full`}
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                    />
                  </label>
                  <AdminPrimaryButton
                    type="button"
                    className="w-full sm:w-auto"
                    disabled={
                      busy ||
                      !adjReason.trim() ||
                      (!adjExtraSpend.trim() && !adjCredit.trim()) ||
                      (Boolean(adjExtraSpend.trim()) && Boolean(adjCredit.trim()))
                    }
                    onClick={() => void createAdjustment()}
                  >
                    {t('admin.budgetAdjCreate')}
                  </AdminPrimaryButton>
                </div>
                <p className="text-[11px] text-muted">{t('admin.budgetAdjOneFieldOnly')}</p>
              </div>
            ) : (
              <p className="text-xs text-secondary">{t('admin.budgetAdjClosedHint')}</p>
            )}

            <div className="space-y-2">
              <div>
                <h4 className="text-sm font-semibold text-foreground">{t('admin.budgetAdjHistory')}</h4>
                {adjustmentGroups.length > 0 ? (
                  <p className="mt-0.5 text-xs text-muted">{t('admin.budgetAdjHistoryHint')}</p>
                ) : null}
              </div>
              {adjustmentGroups.length === 0 ? (
                <AdminEmptyState title={t('admin.budgetAdjEmpty')} />
              ) : (
                <div className="space-y-2">
                  {adjustmentGroups.map((group) => {
                    const open = adjHistoryOpenId === group.categoryId;
                    return (
                      <div
                        key={group.categoryId}
                        className={`${adminCardClass} overflow-hidden shadow-none`}
                      >
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 bg-surface-secondary/50 px-3 py-2 text-left transition-colors hover:bg-surface-secondary"
                          aria-expanded={open}
                          onClick={() =>
                            setAdjHistoryOpenId(open ? null : group.categoryId)
                          }
                        >
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-secondary transition-transform ${
                              open ? 'rotate-0' : '-rotate-90'
                            }`}
                            aria-hidden
                            strokeWidth={2}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-foreground">
                              {group.categoryName}
                              <span className="ml-2 text-xs font-normal text-muted">
                                ({group.rows.length})
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-secondary">
                              <span>
                                {t('admin.budgetAdjPdfExtraTotal')}:{' '}
                                <span className="font-medium tabular-nums text-foreground">
                                  {moneyEur(group.extraTotal)}
                                </span>
                              </span>
                              <span>
                                {t('admin.budgetAdjPdfCreditTotal')}:{' '}
                                <span className="font-medium tabular-nums text-foreground">
                                  {moneyEur(group.creditTotal)}
                                </span>
                              </span>
                              <span>
                                {t('admin.budgetAdjNet')}:{' '}
                                <span className="font-semibold tabular-nums text-foreground">
                                  {moneyEur(group.netTotal)}
                                </span>
                              </span>
                            </div>
                          </div>
                          <span className="shrink-0 text-xs text-muted">
                            {open ? t('common.collapse') : t('common.expand')}
                          </span>
                        </button>
                        {open ? (
                          <AdminTableShell className="rounded-none border-0 border-t border-border shadow-none">
                            <table className="w-full table-fixed border-collapse text-sm">
                              <colgroup>
                                <col className="w-[18%]" />
                                <col className="w-[16%]" />
                                <col className="w-[12%]" />
                                <col className="w-[34%]" />
                                <col className="w-[20%]" />
                              </colgroup>
                              <thead>
                                <tr className={adminTableHeadRowClass}>
                                  <th className={`${adminTableCellClass} text-left`}>
                                    {t('admin.budgetAdjPdfColWhen')}
                                  </th>
                                  <th className={`${adminTableCellClass} text-left`}>
                                    {t('admin.budgetAdjPdfColKind')}
                                  </th>
                                  <th className={`${adminTableCellClass} text-right`}>
                                    {t('admin.budgetAdjPdfColAmount')}
                                  </th>
                                  <th className={`${adminTableCellClass} text-left`}>
                                    {t('admin.budgetAdjReason')}
                                  </th>
                                  <th className={`${adminTableCellClass} text-left`}>
                                    {t('admin.budgetAdjPdfColBy')}
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {group.rows.map((row, idx) => (
                                  <tr
                                    key={`${group.categoryId}-${row.when}-${idx}`}
                                    className={adminTableRowClass}
                                  >
                                    <td className={`${adminTableCellClass} truncate`}>
                                      {row.when}
                                    </td>
                                    <td className={adminTableCellClass}>
                                      <span
                                        className={`inline-flex max-w-full truncate rounded-md px-2 py-0.5 text-xs font-medium ${
                                          row.amountEur < 0
                                            ? 'bg-amber-50 text-amber-800'
                                            : 'bg-emerald-50 text-emerald-800'
                                        }`}
                                      >
                                        {row.kind}
                                      </span>
                                    </td>
                                    <td
                                      className={`${adminTableCellClass} text-right tabular-nums`}
                                    >
                                      {moneyEur(Math.abs(row.amountEur))}
                                    </td>
                                    <td
                                      className={`${adminTableCellClass} break-words`}
                                    >
                                      {row.reason}
                                    </td>
                                    <td
                                      className={`${adminTableCellClass} truncate text-secondary`}
                                    >
                                      {row.by}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </AdminTableShell>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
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
  canDelete = editable,
  busy,
  onSave,
  onDelete,
  onRename,
  saveLabel,
  deleteLabel,
  renameLabel,
}: {
  line: BudgetLineRow;
  categoryName: string;
  editable: boolean;
  canDelete?: boolean;
  busy: boolean;
  onSave: (amount: string, note: string | null) => void;
  onDelete: () => void;
  onRename: () => void;
  saveLabel: string;
  deleteLabel: string;
  renameLabel: string;
}) {
  const [amount, setAmount] = useState(String(line.planned_amount_eur));
  const [note, setNote] = useState(line.note ?? '');

  useEffect(() => {
    setAmount(String(line.planned_amount_eur));
    setNote(line.note ?? '');
  }, [line.note, line.planned_amount_eur]);

  return (
    <tr className={adminTableRowClass}>
      <td className={`${adminTableCellClass} text-left font-medium text-foreground`}>
        <div className="flex min-w-0 items-center gap-1">
          <span className="min-w-0 truncate">{categoryName}</span>
          <button
            type="button"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-foreground disabled:opacity-50"
            disabled={busy}
            aria-label={renameLabel}
            title={renameLabel}
            onClick={onRename}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={1.75} />
          </button>
        </div>
      </td>
      <td className={adminTableCellClass}>
        <input
          className={`${adminFieldClass} mx-auto !w-[7rem] tabular-nums`}
          type="number"
          step="0.01"
          min="0"
          value={amount}
          disabled={!editable || busy}
          onChange={(e) => setAmount(e.target.value)}
        />
      </td>
      <td className={adminTableCellClass}>
        <input
          className={`${adminFieldClass} !w-full`}
          value={note}
          disabled={!editable || busy}
          onChange={(e) => setNote(e.target.value)}
          placeholder={editable ? undefined : '—'}
        />
      </td>
      <td className={adminTableCellClass}>
        <div className="flex items-center justify-center gap-1">
          <AdminSecondaryButton
            type="button"
            className="!px-2.5 !py-1.5 text-xs"
            disabled={!editable || busy}
            onClick={() => onSave(amount, note.trim() || null)}
          >
            {saveLabel}
          </AdminSecondaryButton>
          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-danger hover:bg-danger-bg disabled:opacity-50"
            disabled={!canDelete || busy}
            aria-label={deleteLabel}
            title={deleteLabel}
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden strokeWidth={1.75} />
          </button>
        </div>
      </td>
    </tr>
  );
}
