'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
  AdminCard,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
  adminFormPanelClass,
} from '@/components/admin/AdminUi';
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
  /** Open staff cabinet role (инженер / садовник) — scopes «Мои расходы». */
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

  const categoryLabel = useCallback(
    (id: string | null) => {
      if (!id) return '—';
      const c = categories.find((x) => x.id === id);
      if (!c) return id.slice(0, 8);
      return budgetCategoryLabel(c, locale);
    },
    [categories, locale],
  );

  const propertyLabel = useCallback(
    (id: number | null) => {
      if (id == null) return '—';
      return formatPropertyIdentityFromList(properties, id, t);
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
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    const amt = Number(String(amount).replace(',', '.'));
    if (!title.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError(t('admin.engExpNeedFields'));
      return;
    }
    if (expenseKind !== 'client' && expenseKind !== 'complex') {
      setError(t('admin.engExpNeedKind'));
      return;
    }
    const categoryId = resolveEngineerBudgetCategoryId(expenseKind, categories);
    if (!categoryId) {
      setError(t('admin.engExpNeedArticle'));
      return;
    }
    const isClientExp = expenseKind === 'client';
    const lockedProp = propertyLockedFromTask ? taskPropertyId : propertyId;
    if (isClientExp && (commonArea || !lockedProp)) {
      setError(t('admin.engExpNeedApartmentForClient'));
      return;
    }
    const receiptCheck = validateOperationalExpenseSupportingFiles({
      existingUrls: receiptAbsent ? [] : existingUrls,
      newFilesCount: receiptAbsent ? 0 : files.length,
      receiptAbsent,
    });
    if (!receiptCheck.ok) {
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
      const forceCommon = propertyLockedFromTask || isClientExp ? false : commonArea;
      const cabinet = normalizeFieldExpenseCabinetRole(cabinetRole);
      const payload = {
        p_expense_date: expenseDate,
        p_amount: amt,
        p_title: title.trim(),
        p_budget_category_id: categoryId,
        p_photo_urls: photoUrls,
        p_description: description.trim() || null,
        p_work_order_id: workOrderId.trim() || null,
        p_property_id: forceCommon || !lockedProp ? null : Number(lockedProp),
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
        setError(t('admin.engExpNeedApartmentForClient'));
      } else if (/receipt required/i.test(msg)) {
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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-secondary">{t('admin.engExpLead')}</p>
        </div>
        <AdminPrimaryButton type="button" onClick={startNew}>
          {t('admin.engExpAdd')}
        </AdminPrimaryButton>
      </div>

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {ok ? <AdminInlineAlert tone="success">{ok}</AdminInlineAlert> : null}

      {showForm ? (
        <form onSubmit={(e) => void handleSubmit(e)} className={`${adminFormPanelClass} space-y-3`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                {editing
                  ? isExpenseReturned(editing)
                    ? t('admin.engExpEditReturned')
                    : t('admin.engExpEditPending')
                  : t('admin.engExpAdd')}
              </p>
              {fromTaskHandoff && linkedTask ? (
                <p className="mt-1 text-sm text-secondary">
                  {t('admin.engExpFromTaskHint', { title: linkedTask.title })}
                </p>
              ) : fromTaskHandoff && linkedTaskId ? (
                <p className="mt-1 text-sm text-secondary">{t('admin.engExpFromTaskHintShort')}</p>
              ) : null}
              {editing?.review_note ? (
                <p className="mt-1 text-sm text-danger">
                  {t('admin.engExpAdminNote')}: {editing.review_note}
                </p>
              ) : null}
            </div>
            {canReturnToTask ? (
              <AdminSecondaryButton
                type="button"
                onClick={() => closeForm({ returnToTask: true })}
              >
                {t('admin.engExpBackToTask')}
              </AdminSecondaryButton>
            ) : null}
          </div>
          <label className="block space-y-1 text-sm">
            <span className="text-muted">{t('admin.engExpWhatBought')}</span>
            <input
              className={adminFieldClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required
            />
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
                className={adminFieldClass}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.expDate')}</span>
              <input
                type="date"
                className={adminFieldClass}
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="text-muted">{t('admin.engExpKind')}</span>
            <select
              className={adminFieldClass}
              value={expenseKind}
              onChange={(e) => setExpenseKind(e.target.value as EngineerExpenseKind | '')}
              required
            >
              <option value="">{t('admin.engExpKindPick')}</option>
              <option value="client">{t('admin.engExpKindClient')}</option>
              <option value="complex">{t('admin.engExpKindComplex')}</option>
            </select>
            {clientExpenseSelected ? (
              <span className="block text-xs text-secondary">
                {propertyLockedFromTask
                  ? t('admin.engExpClientArticleHintFromTask')
                  : t('admin.engExpClientArticleHint')}
              </span>
            ) : expenseKind === 'complex' ? (
              <span className="block text-xs text-secondary">{t('admin.engExpComplexKindHint')}</span>
            ) : null}
          </label>
          {!clientExpenseSelected && !propertyLockedFromTask ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={commonArea}
                onChange={(e) => {
                  setCommonArea(e.target.checked);
                  if (e.target.checked) setPropertyId('');
                }}
              />
              <span>{t('admin.engExpCommonArea')}</span>
            </label>
          ) : null}
          {propertyLockedFromTask ? (
            <div className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.engExpObject')}</span>
              <p className={`${adminFieldClass} bg-muted/30 text-foreground`}>
                {propertyLabel(Number(taskPropertyId))}
              </p>
              <span className="block text-xs text-secondary">{t('admin.engExpObjectFromTask')}</span>
            </div>
          ) : !commonArea || clientExpenseSelected ? (
            <label className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.engExpObject')}</span>
              <select
                className={adminFieldClass}
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                required={clientExpenseSelected}
              >
                <option value="">
                  {clientExpenseSelected ? t('admin.engExpObjectRequired') : t('admin.optional')}
                </option>
                {properties.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {formatPropertyIdentityFromList(properties, p.id, t)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fromTaskHandoff && linkedTaskId ? (
            <div className="rounded-xl border border-accent/25 bg-accent-bg px-3 py-2 text-sm text-foreground">
              <p className="text-xs font-medium uppercase tracking-wide text-accent">
                {t('admin.engExpLinkedTask')}
              </p>
              <p className="mt-0.5 font-medium">{linkedTask?.title || linkedTaskId}</p>
            </div>
          ) : (
            <label className="block space-y-1 text-sm">
              <span className="text-muted">{t('admin.engExpTaskOptional')}</span>
              <select
                className={adminFieldClass}
                value={workOrderId}
                onChange={(e) => {
                  const next = e.target.value;
                  setWorkOrderId(next);
                  const wo = myOrders.find((w) => w.id === next);
                  if (wo?.target_property_id != null && Number(wo.target_property_id) > 0) {
                    setPropertyId(String(wo.target_property_id));
                    setCommonArea(false);
                  }
                }}
              >
                <option value="">{t('admin.optional')}</option>
                {myOrders.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={receiptAbsent}
              onChange={(e) => {
                setReceiptAbsent(e.target.checked);
                if (e.target.checked) {
                  setFiles([]);
                  setExistingUrls([]);
                }
              }}
            />
            <span>
              <span className="font-medium text-foreground">{t('admin.engExpReceiptAbsent')}</span>
              <span className="mt-0.5 block text-xs text-muted">{t('admin.engExpReceiptAbsentHint')}</span>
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
                onChange={setFiles}
                accept={EXPENSE_RECEIPT_ACCEPT}
                multiple
              />
            </div>
          ) : null}
          <div className="sticky bottom-0 z-[1] flex flex-wrap justify-end gap-2 border-t border-border bg-surface/95 py-2">
            <AdminSecondaryButton
              type="button"
              onClick={() => closeForm({ returnToTask: canReturnToTask })}
            >
              {canReturnToTask ? t('admin.engExpBackToTask') : t('common.cancel')}
            </AdminSecondaryButton>
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy
                ? t('common.saving')
                : editing
                  ? isExpenseReturned(editing)
                    ? t('admin.engExpResubmit')
                    : t('common.save')
                  : canReturnToTask
                    ? t('admin.engExpSaveAndBack')
                    : t('admin.woExpenseSubmit')}
            </AdminPrimaryButton>
          </div>
        </form>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : mine.length === 0 ? (
        <AdminEmptyState title={t('admin.engExpEmpty')} />
      ) : (
        <div className="space-y-2">
          {mine.map((row) => {
            const wo = myOrders.find((w) => w.id === row.work_order_id);
            const photos = row.receipt_absent ? [] : expensePhotoUrls(row);
            const editable = canEngineerEdit(row);
            return (
              <AdminCard key={row.id} pad className="!p-3 md:!p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium text-foreground">{row.title || '—'}</p>
                    {row.description ? (
                      <p className="text-sm text-secondary whitespace-pre-wrap">{row.description}</p>
                    ) : null}
                    <p className="text-xs text-muted">
                      {(() => {
                        const cat = categories.find((c) => c.id === row.budget_category_id) ?? null;
                        if (isClientExpenseCategory(cat)) return t('admin.engExpKindClient');
                        if (isComplexUnassignedCategory(cat)) return t('admin.engExpKindComplex');
                        return categoryLabel(row.budget_category_id);
                      })()}{' '}
                      · {formatOwnerDate(row.expense_date, locale)} · {Number(row.amount).toFixed(2)} €
                    </p>
                    <p className="text-xs text-muted">
                      {isClientExpenseCategory(
                        categories.find((c) => c.id === row.budget_category_id) ?? null,
                      )
                        ? `${t('admin.engExpClientBillable')} · ${propertyLabel(row.property_id)}`
                        : row.common_area
                          ? t('admin.engExpCommonArea')
                          : row.property_id != null
                            ? `${t('admin.engExpObject')} · ${propertyLabel(row.property_id)}`
                            : t('admin.engExpNoObject')}
                      {row.work_order_id
                        ? ` · ${t('admin.engExpLinkedTask')}: ${wo?.title ?? row.work_order_id.slice(0, 8)}`
                        : ''}
                    </p>
                    {photos.length > 0 ? (
                      <div className="pt-1">
                        <ExpensePhotoStrip urls={photos} size="sm" />
                      </div>
                    ) : row.receipt_absent ? (
                      <p className="text-xs text-warning">{t('admin.engExpReceiptAbsent')}</p>
                    ) : null}
                    {row.review_note && isExpenseReturned(row) ? (
                      <p className="text-sm text-danger">
                        {t('admin.engExpAdminNote')}: {row.review_note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge label={statusLabel(row.status)} tone={statusTone(row.status)} />
                    {editable ? (
                      <AdminSecondaryButton type="button" onClick={() => startEditExpense(row)}>
                        {isExpenseReturned(row) ? t('admin.engExpFix') : t('common.edit')}
                      </AdminSecondaryButton>
                    ) : null}
                  </div>
                </div>
              </AdminCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
