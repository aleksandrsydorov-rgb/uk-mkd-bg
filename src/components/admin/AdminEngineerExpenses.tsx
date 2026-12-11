'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import {
  EXPENSE_PENDING,
  EXPENSE_RECEIPT_ACCEPT,
  MAX_EXPENSE_PHOTOS,
  expensePhotoUrls,
  isExpensePendingReview,
  isExpensePublished,
  isExpenseReturned,
  validateOperationalExpenseSupportingFiles,
} from '@/lib/expenses';
import {
  EXPENSE_RECEIPTS_BUCKET,
  expensePendingReceiptPath,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import {
  AdminEmptyState,
  AdminFieldError,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
  adminFieldInvalidClass,
} from '@/components/admin/AdminUi';
import { AdminModal } from '@/components/admin/AdminModal';
import { StatusBadge } from '@/components/account/ownerUi';
import { AppFilePicker } from '@/components/ui/AppFilePicker';
import { ExpensePhotoStrip } from '@/components/ExpensePhotoStrip';
import {
  formatPropertyIdentityFromList,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';
import {
  categoryLabel as budgetCategoryLabel,
  engineerExpenseKindFromCategory,
  isClientExpenseCategory,
  isComplexUnassignedCategory,
  resolveEngineerBudgetCategoryId,
  type EngineerExpenseKind,
} from '@/lib/budget';
import {
  fieldExpenseRoleFromRequestCategory,
  normalizeFieldExpenseCabinetRole,
  ukExpenseBelongsToCabinet,
} from '@/lib/staffRoles';
import { AppDateInput } from '@/components/ui/AppDateInput';

type UkExpense = Database['public']['Tables']['uk_expenses']['Row'];
type BudgetCategory = {
  id: string;
  code: string;
  name_ru: string;
  name_en: string;
  name_bg: string;
  active: boolean;
  sort_order: number;
  counts_in_complex_budget?: boolean | null;
};
type MyWorkOrderOpt = {
  id: string;
  title: string;
  status: string;
  target_property_id?: number | null;
  apartment_number?: string | null;
};

function statusTone(status: string | null): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (isExpensePublished({ status })) return 'success';
  if (isExpenseReturned({ status })) return 'danger';
  if ((status ?? '').includes('проверке')) return 'warning';
  return 'neutral';
}

export function AdminEngineerExpenses({
  supabase,
  properties = [],
  locale,
  sessionEmail,
  cabinetRole = null,
  primaryFieldRole = null,
  initialWorkOrderId = null,
  openFormOnMount = false,
  onReturnToTask,
}: {
  supabase: SupabaseClient<Database>;
  properties?: PropertyIdentityFields[];
  locale: string;
  sessionEmail: string;
  /** Open staff cabinet role (инженер / садовник / уборщик) — scopes «Мои расходы». */
  cabinetRole?: string | null;
  /** Primary field role for legacy rows without created_as_role. */
  primaryFieldRole?: string | null;
  initialWorkOrderId?: string | null;
  openFormOnMount?: boolean;
  /** After saving/canceling an expense opened from a work order, return to that task. */
  onReturnToTask?: (workOrderId: string) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<UkExpense[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [myOrders, setMyOrders] = useState<MyWorkOrderOpt[]>([]);
  /** work_order_id → inferred cabinet role from request category (legacy rows). */
  const [woRoleById, setWoRoleById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    amount?: string;
    kind?: string;
    task?: string;
  }>({});
  const [receiptFieldError, setReceiptFieldError] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(openFormOnMount || Boolean(initialWorkOrderId));
  /** True while the form was opened via «Добавить расход» on a task (keep return path). */
  const [fromTaskHandoff, setFromTaskHandoff] = useState(
    () => Boolean(initialWorkOrderId) && (openFormOnMount || Boolean(initialWorkOrderId)),
  );
  const [editing, setEditing] = useState<UkExpense | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expenseKind, setExpenseKind] = useState<EngineerExpenseKind | ''>('');
  const [workOrderId, setWorkOrderId] = useState(initialWorkOrderId ?? '');
  const [propertyId, setPropertyId] = useState('');
  const [commonArea, setCommonArea] = useState(false);
  const [receiptAbsent, setReceiptAbsent] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [existingUrls, setExistingUrls] = useState<string[]>([]);
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const receiptSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!error) return;
    const target = receiptFieldError
      ? receiptSectionRef.current ?? errorAlertRef.current
      : errorAlertRef.current ?? receiptSectionRef.current;
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error, receiptFieldError]);

  const categoryLabel = useCallback(
    (id: string | null) => {
      if (!id) return '—';
      const c = categories.find((x) => x.id === id);
      if (!c) return t('admin.valueUnknown');
      return budgetCategoryLabel(c, locale);
    },
    [categories, locale, t],
  );

  const propertyLabel = useCallback(
    (id: number | null, fallbackApartmentNumber?: string | null) => {
      if (id == null) return '—';
      return formatPropertyIdentityFromList(properties, id, t, fallbackApartmentNumber);
    },
    [properties, t],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [expRes, catRes, woRes] = await Promise.all([
        supabase
          .from('uk_expenses')
          .select('*')
          .order('expense_date', { ascending: false })
          .order('id', { ascending: false }),
        supabase
          .from('budget_categories')
          .select('id,code,name_ru,name_en,name_bg,active,sort_order,counts_in_complex_budget')
          .eq('active', true)
          .order('sort_order', { ascending: true }),
        supabase.rpc('list_my_work_orders'),
      ]);
      if (expRes.error) throw expRes.error;
      if (catRes.error) throw catRes.error;
      const expenseRows = (expRes.data as UkExpense[]) ?? [];
      setRows(expenseRows);
      setCategories((catRes.data as BudgetCategory[]) ?? []);
      if (!woRes.error && Array.isArray(woRes.data)) {
        setMyOrders(
          (woRes.data as MyWorkOrderOpt[]).filter((w) => w.status === 'open' || w.status === 'in_progress'),
        );
      } else {
        setMyOrders([]);
      }

      const woIds = Array.from(
        new Set(
          expenseRows
            .map((r) => r.work_order_id)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      if (woIds.length === 0) {
        setWoRoleById({});
      } else {
        const { data: woMeta, error: woMetaErr } = await supabase
          .from('work_orders')
          .select('id, request_id')
          .in('id', woIds);
        if (woMetaErr) {
          setWoRoleById({});
        } else {
          const reqIds = Array.from(
            new Set(
              ((woMeta ?? []) as Array<{ id: string; request_id: number | null }>)
                .map((w) => w.request_id)
                .filter((id): id is number => id != null),
            ),
          );
          const roleByWo: Record<string, string> = {};
          if (reqIds.length > 0) {
            const { data: reqRows } = await supabase
              .from('requests')
              .select('id, category')
              .in('id', reqIds);
            const catByReq = new Map(
              ((reqRows ?? []) as Array<{ id: number; category: string | null }>).map((r) => [
                r.id,
                r.category,
              ]),
            );
            for (const w of (woMeta ?? []) as Array<{ id: string; request_id: number | null }>) {
              if (w.request_id == null) continue;
              const role = fieldExpenseRoleFromRequestCategory(catByReq.get(w.request_id));
              if (role) roleByWo[w.id] = role;
            }
          }
          setWoRoleById(roleByWo);
        }
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (initialWorkOrderId) {
      setWorkOrderId(initialWorkOrderId);
      setShowForm(true);
      setFromTaskHandoff(true);
    }
  }, [initialWorkOrderId]);

  const mine = useMemo(() => {
    return rows.filter((r) =>
      ukExpenseBelongsToCabinet({
        createdBy: r.created_by,
        createdAsRole: r.created_as_role,
        inferredRole: r.work_order_id ? woRoleById[r.work_order_id] ?? null : null,
        sessionEmail,
        cabinetRole,
        primaryFieldRole,
      }),
    );
  }, [rows, sessionEmail, cabinetRole, primaryFieldRole, woRoleById]);

  const linkedTaskId = String(workOrderId || initialWorkOrderId || '').trim();
  const linkedTask = useMemo(
    () => myOrders.find((w) => w.id === linkedTaskId) ?? null,
    [myOrders, linkedTaskId],
  );
  const canReturnToTask = Boolean(fromTaskHandoff && linkedTaskId && onReturnToTask);
  /** Request/task always carries the apartment — master must not pick another object. */
  const taskPropertyId =
    linkedTask?.target_property_id != null && Number(linkedTask.target_property_id) > 0
      ? String(linkedTask.target_property_id)
      : '';
  const propertyLockedFromTask = Boolean(linkedTaskId && taskPropertyId);

  const clientExpenseSelected = expenseKind === 'client';

  useEffect(() => {
    if (!clientExpenseSelected) return;
    setCommonArea(false);
  }, [clientExpenseSelected]);

  useEffect(() => {
    if (!propertyLockedFromTask || !taskPropertyId) return;
    setPropertyId(taskPropertyId);
    setCommonArea(false);
  }, [propertyLockedFromTask, taskPropertyId]);

  function resetForm() {
    setEditing(null);
    setTitle('');
    setDescription('');
    setAmount('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setExpenseKind('');
    setWorkOrderId(fromTaskHandoff ? initialWorkOrderId ?? '' : '');
    setPropertyId('');
    setCommonArea(false);
    setReceiptAbsent(false);
    setFiles([]);
    setExistingUrls([]);
  }

  function closeForm({ returnToTask }: { returnToTask: boolean }) {
    const wo = String(workOrderId || initialWorkOrderId || '').trim();
    const shouldReturn = Boolean(returnToTask && wo && onReturnToTask);
    setFromTaskHandoff(false);
    setShowForm(false);
    setEditing(null);
    setTitle('');
    setDescription('');
    setAmount('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setExpenseKind('');
    setWorkOrderId('');
    setPropertyId('');
    setCommonArea(false);
    setReceiptAbsent(false);
    setFiles([]);
    setExistingUrls([]);
    setError(null);
    setFieldErrors({});
    setReceiptFieldError(false);
    if (shouldReturn && wo && onReturnToTask) onReturnToTask(wo);
  }

  function startNew() {
    setFromTaskHandoff(false);
    setEditing(null);
    setTitle('');
    setDescription('');
    setAmount('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setExpenseKind('');
    setWorkOrderId('');
    setPropertyId('');
    setCommonArea(false);
    setReceiptAbsent(false);
    setFiles([]);
    setExistingUrls([]);
    setShowForm(true);
    setOk(null);
    setError(null);
    setFieldErrors({});
    setReceiptFieldError(false);
  }

  function canEngineerEdit(row: UkExpense) {
    return isExpenseReturned(row) || isExpensePendingReview(row);
  }

  function startEditExpense(row: UkExpense) {
    if (!canEngineerEdit(row)) return;
    setEditing(row);
    setTitle(row.title ?? '');
    setDescription(row.description ?? '');
    setAmount(String(row.amount ?? ''));
    setExpenseDate(String(row.expense_date).slice(0, 10));
    const cat = categories.find((c) => c.id === row.budget_category_id) ?? null;
    setExpenseKind(engineerExpenseKindFromCategory(cat));
    setWorkOrderId(row.work_order_id ?? '');
    setPropertyId(row.property_id != null ? String(row.property_id) : '');
    setCommonArea(row.common_area === true);
    const absent = Boolean(row.receipt_absent);
    setReceiptAbsent(absent);
    setFiles([]);
    setExistingUrls(absent ? [] : expensePhotoUrls(row));
    setShowForm(true);
    setFromTaskHandoff(false);
    setOk(null);
    setError(null);
    setFieldErrors({});
    setReceiptFieldError(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setReceiptFieldError(false);
    setOk(null);
    const amt = Number(String(amount).replace(',', '.'));
    const nextFieldErrors: {
      title?: string;
      amount?: string;
      kind?: string;
      task?: string;
    } = {};
    if (!title.trim()) nextFieldErrors.title = t('admin.engExpNeedFields');
    if (!Number.isFinite(amt) || amt <= 0) nextFieldErrors.amount = t('admin.engExpNeedFields');
    if (expenseKind !== 'client' && expenseKind !== 'complex') {
      nextFieldErrors.kind = t('admin.engExpNeedKind');
    }
    const categoryId =
      expenseKind === 'client' || expenseKind === 'complex'
        ? resolveEngineerBudgetCategoryId(expenseKind, categories)
        : null;
    if ((expenseKind === 'client' || expenseKind === 'complex') && !categoryId) {
      nextFieldErrors.kind = t('admin.engExpNeedArticle');
    }
    const isClientExp = expenseKind === 'client';
    /** Apartment only from linked task/request — never picked by field staff. */
    const editProp =
      editing?.property_id != null && Number(editing.property_id) > 0
        ? String(editing.property_id)
        : '';
    const lockedProp = propertyLockedFromTask ? taskPropertyId : editProp;
    if (isClientExp && !lockedProp) {
      nextFieldErrors.task = t('admin.engExpNeedTaskForClient');
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }
    if (!categoryId) {
      setFieldErrors({ kind: t('admin.engExpNeedArticle') });
      return;
    }
    const receiptCheck = validateOperationalExpenseSupportingFiles({
      existingUrls: receiptAbsent ? [] : existingUrls,
      newFilesCount: receiptAbsent ? 0 : files.length,
      receiptAbsent,
    });
    if (!receiptCheck.ok) {
      setReceiptFieldError(true);
      setError(t(receiptCheck.errorKey, { n: String(MAX_EXPENSE_PHOTOS) }));
      return;
    }
    setBusy(true);
    const uploaded: string[] = [];
    try {
      if (!receiptAbsent) {
        for (const file of files.slice(0, MAX_EXPENSE_PHOTOS)) {
          const path = expensePendingReceiptPath(file.name);
          uploaded.push(await uploadPrivateFile(supabase, EXPENSE_RECEIPTS_BUCKET, path, file));
        }
      }
      const photoUrls = receiptAbsent
        ? []
        : [...existingUrls, ...uploaded].slice(0, MAX_EXPENSE_PHOTOS);
      const cabinet = normalizeFieldExpenseCabinetRole(cabinetRole);
      const woId = workOrderId.trim() || null;
      // Complex without a task apartment = complex-wide (tool, materials…).
      // Task-linked: leave property null so RPC inherits work_orders.target_property_id.
      const hasTaskApartment = Boolean(lockedProp);
      const forceCommon = !isClientExp && !hasTaskApartment;
      const submitPropertyId = woId || forceCommon ? null : lockedProp ? Number(lockedProp) : null;
      const payload = {
        p_expense_date: expenseDate,
        p_amount: amt,
        p_title: title.trim(),
        p_budget_category_id: categoryId,
        p_photo_urls: photoUrls,
        p_description: description.trim() || null,
        p_work_order_id: woId,
        p_property_id: submitPropertyId,
        p_common_area: forceCommon,
        p_receipt_absent: receiptAbsent,
      };
      if (editing) {
        const { error: rpcErr } = await supabase.rpc('engineer_resubmit_expense', {
          p_expense_id: editing.id,
          ...payload,
        });
        if (rpcErr) throw rpcErr;
        setOk(
          isExpenseReturned(editing) ? t('admin.engExpResubmitOk') : t('admin.engExpEditPendingOk'),
        );
      } else {
        const { error: rpcErr } = await supabase.rpc('engineer_submit_expense', {
          ...payload,
          p_created_as_role: cabinet,
        });
        if (rpcErr) throw rpcErr;
        setOk(t('admin.engExpSubmitOk'));
      }
      const linkedWo = String(workOrderId || initialWorkOrderId || '').trim();
      const shouldReturn = Boolean(fromTaskHandoff && linkedWo && onReturnToTask);
      setShowForm(false);
      resetForm();
      await load();
      if (shouldReturn && linkedWo && onReturnToTask) {
        setFromTaskHandoff(false);
        onReturnToTask(linkedWo);
        return;
      }
      setFromTaskHandoff(false);
    } catch (err: unknown) {
      if (uploaded.length > 0) {
        await supabase.storage.from(EXPENSE_RECEIPTS_BUCKET).remove(uploaded).catch(() => undefined);
      }
      const msg = String((err as { message?: string })?.message ?? '');
      if (/invalid budget category/i.test(msg)) {
        setError(t('admin.engExpNeedArticle'));
      } else if (/client expense requires apartment/i.test(msg)) {
        setError(t('admin.engExpNeedTaskForClient'));
      } else if (/receipt required/i.test(msg)) {
        setReceiptFieldError(true);
        setError(t('admin.expReceiptRequired'));
      } else if (/not editable|not returned|already published/i.test(msg)) {
        setError(t('admin.engExpNotEditable'));
      } else if (/42501|not allowed|not assigned|not owner/i.test(msg)) {
        setError(t('admin.errNoAccess'));
      } else {
        setError(ownerVisibleError(err, t('admin.errGeneric')));
      }
    } finally {
      setBusy(false);
    }
  }

  function statusLabel(status: string | null) {
    if (isExpensePublished({ status })) return t('admin.expStatusPublished');
    if (isExpenseReturned({ status })) return t('admin.expStatusReturned');
    if ((status ?? '') === EXPENSE_PENDING || (status ?? '').includes('проверке')) {
      return t('admin.expStatusPending');
    }
    return status || '—';
  }

  const formTitle = editing
    ? isExpenseReturned(editing)
      ? t('admin.engExpEditReturned')
      : t('admin.engExpEditPending')
    : t('admin.engExpAdd');
  const formSubmitLabel = busy
    ? t('common.saving')
    : editing
      ? isExpenseReturned(editing)
        ? t('admin.engExpResubmit')
        : t('common.save')
      : canReturnToTask
        ? t('admin.engExpSaveAndBack')
        : t('admin.woExpenseSubmit');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <AdminPrimaryButton type="button" onClick={startNew}>
          {t('admin.engExpAdd')}
        </AdminPrimaryButton>
      </div>

      {ok ? <AdminInlineAlert tone="success">{ok}</AdminInlineAlert> : null}
      {!showForm && error ? (
        <div ref={errorAlertRef}>
          <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : mine.length === 0 ? (
        <AdminEmptyState title={t('admin.engExpEmpty')} />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {mine.map((row) => {
            const wo = myOrders.find((w) => w.id === row.work_order_id);
            const photos = row.receipt_absent ? [] : expensePhotoUrls(row);
            const editable = canEngineerEdit(row);
            const isEditingRow = Boolean(editing && editing.id === row.id && showForm);
            const cat = categories.find((c) => c.id === row.budget_category_id) ?? null;
            const kindLabel = isClientExpenseCategory(cat)
              ? t('admin.engExpKindClient')
              : isComplexUnassignedCategory(cat)
                ? t('admin.engExpKindComplex')
                : categoryLabel(row.budget_category_id);
            const placeLabel = isClientExpenseCategory(cat)
              ? `${t('admin.engExpClientBillable')} · ${propertyLabel(row.property_id)}`
              : row.common_area
                ? t('admin.engExpCommonArea')
                : row.property_id != null
                  ? `${t('admin.engExpObject')} · ${propertyLabel(row.property_id)}`
                  : t('admin.engExpNoObject');
            return (
              <div
                key={row.id}
                className={`overflow-hidden rounded-[12px] border border-border bg-surface ${
                  isEditingRow ? 'opacity-60' : ''
                }`}
              >
                <div className="flex gap-2 p-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5">
                      <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                        {row.title || '—'}
                      </p>
                      <StatusBadge label={statusLabel(row.status)} tone={statusTone(row.status)} />
                    </div>
                    {row.description ? (
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-secondary">
                        {row.description}
                      </p>
                    ) : null}
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {kindLabel} · {formatOwnerDate(row.expense_date, locale)} ·{' '}
                      {Number(row.amount).toFixed(2)} €
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {placeLabel}
                      {row.work_order_id
                        ? ` · ${t('admin.engExpLinkedTask')}: ${wo?.title?.trim() || t('admin.engExpLinkedTask')}`
                        : ''}
                    </p>
                    {photos.length > 0 ? (
                      <div className="mt-1.5">
                        <ExpensePhotoStrip urls={photos} size="sm" />
                      </div>
                    ) : row.receipt_absent ? (
                      <p className="mt-0.5 text-[11px] text-warning">
                        {t('admin.engExpReceiptAbsent')}
                      </p>
                    ) : null}
                    {row.review_note && isExpenseReturned(row) ? (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-danger">
                        {t('admin.engExpAdminNote')}: {row.review_note}
                      </p>
                    ) : null}
                    {editable ? (
                      <div className="mt-1.5 flex justify-end">
                        <AdminSecondaryButton
                          type="button"
                          className="!min-h-8 !px-2.5 !py-1 !text-xs"
                          disabled={isEditingRow}
                          onClick={() => startEditExpense(row)}
                        >
                          {isExpenseReturned(row) ? t('admin.engExpFix') : t('common.edit')}
                        </AdminSecondaryButton>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AdminModal
        open={showForm}
        size="lg"
        title={formTitle}
        titleMeta={
          fromTaskHandoff
            ? linkedTask?.title
              ? t('admin.engExpFromTaskHint', { title: linkedTask.title })
              : t('admin.engExpFromTaskHintShort')
            : null
        }
        closeLabel={t('common.close')}
        onClose={() => closeForm({ returnToTask: false })}
        onRequestClose={() => closeForm({ returnToTask: canReturnToTask })}
        entityKey={editing ? `eng-exp-${editing.id}` : `eng-exp-new-${linkedTaskId || 'x'}`}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <AdminSecondaryButton
              type="button"
              onClick={() => closeForm({ returnToTask: canReturnToTask })}
            >
              {canReturnToTask ? t('admin.engExpBackToTask') : t('common.cancel')}
            </AdminSecondaryButton>
            <AdminPrimaryButton type="submit" form="eng-expense-form" disabled={busy}>
              {formSubmitLabel}
            </AdminPrimaryButton>
          </div>
        }
      >
        <form
          id="eng-expense-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3"
        >
          {editing?.review_note ? (
            <AdminInlineAlert tone="danger">
              {t('admin.engExpAdminNote')}: {editing.review_note}
            </AdminInlineAlert>
          ) : null}
          {error ? (
            <div ref={errorAlertRef}>
              <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>
            </div>
          ) : null}
          <label className="block space-y-1 text-sm">
            <span className="text-muted">{t('admin.engExpWhatBought')}</span>
            <input
              className={`${adminFieldClass} ${adminFieldInvalidClass(Boolean(fieldErrors.title))}`}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }}
              maxLength={200}
              aria-invalid={fieldErrors.title ? true : undefined}
              required
            />
            <AdminFieldError>{fieldErrors.title}</AdminFieldError>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-muted">{t('admin.engExpDescription')}</span>
            <textarea
              className={adminFieldClass}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.woExpenseAmount')}</span>
              <input
                className={`${adminFieldClass} ${adminFieldInvalidClass(Boolean(fieldErrors.amount))}`}
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (fieldErrors.amount) setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-invalid={fieldErrors.amount ? true : undefined}
                required
              />
              <AdminFieldError>{fieldErrors.amount}</AdminFieldError>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.expDate')}</span>
              <AppDateInput className={adminFieldClass}
                value={expenseDate}
                onChange={(iso) => setExpenseDate(iso)}
                required
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="text-muted">{t('admin.engExpKind')}</span>
            <select
              className={`${adminFieldClass} ${adminFieldInvalidClass(Boolean(fieldErrors.kind))}`}
              value={expenseKind}
              onChange={(e) => {
                setExpenseKind(e.target.value as EngineerExpenseKind | '');
                if (fieldErrors.kind) setFieldErrors((prev) => ({ ...prev, kind: undefined }));
              }}
              aria-invalid={fieldErrors.kind ? true : undefined}
              required
            >
              <option value="">{t('admin.engExpKindPick')}</option>
              <option value="client">{t('admin.engExpKindClient')}</option>
              <option value="complex">{t('admin.engExpKindComplex')}</option>
            </select>
            <AdminFieldError>{fieldErrors.kind}</AdminFieldError>
            {!fieldErrors.kind && clientExpenseSelected ? (
              <span className="block text-xs text-secondary">
                {propertyLockedFromTask || (editing && propertyId)
                  ? t('admin.engExpClientArticleHintFromTask')
                  : t('admin.engExpClientArticleHint')}
              </span>
            ) : !fieldErrors.kind && expenseKind === 'complex' ? (
              <span className="block text-xs text-secondary">{t('admin.engExpComplexKindHint')}</span>
            ) : null}
          </label>
          {propertyLockedFromTask || (Boolean(editing) && Boolean(propertyId) && !commonArea) ? (
            <div className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.engExpObject')}</span>
              <p className={`${adminFieldClass} bg-muted/30 text-foreground`}>
                {propertyLabel(
                  Number(propertyLockedFromTask ? taskPropertyId : propertyId),
                  linkedTask?.apartment_number ?? null,
                )}
              </p>
              <span className="block text-xs text-secondary">{t('admin.engExpObjectFromTask')}</span>
            </div>
          ) : expenseKind === 'complex' ? (
            <p className="text-xs text-secondary">{t('admin.engExpComplexNoApartmentHint')}</p>
          ) : null}
          {!fromTaskHandoff ? (
            <label className="block space-y-1 text-sm">
              <span className="text-muted">
                {clientExpenseSelected
                  ? t('admin.engExpTaskRequiredForClient')
                  : t('admin.engExpTaskOptional')}
              </span>
              <select
                className={`${adminFieldClass} ${adminFieldInvalidClass(Boolean(fieldErrors.task))}`}
                value={workOrderId}
                onChange={(e) => {
                  const next = e.target.value;
                  setWorkOrderId(next);
                  if (fieldErrors.task) setFieldErrors((prev) => ({ ...prev, task: undefined }));
                  const wo = myOrders.find((w) => w.id === next);
                  if (wo?.target_property_id != null && Number(wo.target_property_id) > 0) {
                    setPropertyId(String(wo.target_property_id));
                    setCommonArea(false);
                  } else if (!next) {
                    if (!editing) setPropertyId('');
                  }
                }}
                aria-invalid={fieldErrors.task ? true : undefined}
                required={clientExpenseSelected}
              >
                <option value="">
                  {clientExpenseSelected
                    ? t('admin.engExpTaskPickRequired')
                    : t('admin.optional')}
                </option>
                {myOrders.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.apartment_number
                      ? `${w.title} · ${t('property.identityApt', { n: w.apartment_number })}`
                      : w.title}
                  </option>
                ))}
              </select>
              <AdminFieldError>{fieldErrors.task}</AdminFieldError>
            </label>
          ) : null}
          <div
            ref={receiptSectionRef}
            className={`space-y-3 rounded-md ${
              receiptFieldError ? 'ring-2 ring-danger/40 p-2' : ''
            }`}
          >
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={receiptAbsent}
                onChange={(e) => {
                  setReceiptAbsent(e.target.checked);
                  setReceiptFieldError(false);
                  if (e.target.checked) {
                    setFiles([]);
                    setExistingUrls([]);
                  }
                }}
              />
              <span>
                <span className="font-medium text-foreground">{t('admin.engExpReceiptAbsent')}</span>
                <span className="mt-0.5 block text-xs text-muted">
                  {t('admin.engExpReceiptAbsentHint')}
                </span>
              </span>
            </label>
            {!receiptAbsent ? (
              <div className="space-y-2 text-sm">
                {existingUrls.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-xs text-muted">
                      {t('admin.engExpExistingFiles', { n: String(existingUrls.length) })}
                    </p>
                    <ExpensePhotoStrip
                      urls={existingUrls}
                      size="md"
                      onRemoveUrl={(url) =>
                        setExistingUrls((prev) => prev.filter((u) => u !== url))
                      }
                    />
                  </div>
                ) : null}
                <AppFilePicker
                  label={t('admin.woExpenseReceipt')}
                  files={files}
                  onChange={(next) => {
                    setFiles(next);
                    setReceiptFieldError(false);
                  }}
                  accept={EXPENSE_RECEIPT_ACCEPT}
                  multiple
                />
              </div>
            ) : null}
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
