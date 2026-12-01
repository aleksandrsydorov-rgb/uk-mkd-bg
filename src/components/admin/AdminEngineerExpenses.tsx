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
import {
  formatPropertyIdentityFromList,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';
import { isClientExpenseCategory } from '@/lib/budget';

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
type MyWorkOrderOpt = { id: string; title: string; status: string };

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
  initialWorkOrderId = null,
  openFormOnMount = false,
  onReturnToTask,
}: {
  supabase: SupabaseClient<Database>;
  properties?: PropertyIdentityFields[];
  locale: string;
  sessionEmail: string;
  initialWorkOrderId?: string | null;
  openFormOnMount?: boolean;
  /** After saving/canceling an expense opened from a work order, return to that task. */
  onReturnToTask?: (workOrderId: string) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<UkExpense[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [myOrders, setMyOrders] = useState<MyWorkOrderOpt[]>([]);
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
  const [categoryId, setCategoryId] = useState('');
  const [workOrderId, setWorkOrderId] = useState(initialWorkOrderId ?? '');
  const [propertyId, setPropertyId] = useState('');
  const [commonArea, setCommonArea] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [existingUrls, setExistingUrls] = useState<string[]>([]);

  const categoryLabel = useCallback(
    (id: string | null) => {
      if (!id) return '—';
      const c = categories.find((x) => x.id === id);
      if (!c) return id.slice(0, 8);
      const loc = locale.startsWith('bg') ? c.name_bg : locale.startsWith('en') ? c.name_en : c.name_ru;
      return loc || c.name_ru || c.code;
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
      setRows((expRes.data as UkExpense[]) ?? []);
      setCategories((catRes.data as BudgetCategory[]) ?? []);
      if (!woRes.error && Array.isArray(woRes.data)) {
        setMyOrders(
          (woRes.data as MyWorkOrderOpt[]).filter((w) => w.status === 'open' || w.status === 'in_progress'),
        );
      } else {
        setMyOrders([]);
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
    const email = sessionEmail.trim().toLowerCase();
    return rows.filter((r) => (r.created_by ?? '').trim().toLowerCase() === email);
  }, [rows, sessionEmail]);

  const linkedTaskId = String(workOrderId || initialWorkOrderId || '').trim();
  const linkedTask = useMemo(
    () => myOrders.find((w) => w.id === linkedTaskId) ?? null,
    [myOrders, linkedTaskId],
  );
  const canReturnToTask = Boolean(fromTaskHandoff && linkedTaskId && onReturnToTask);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === categoryId) ?? null,
    [categories, categoryId],
  );
  const clientExpenseSelected = isClientExpenseCategory(selectedCategory);

  useEffect(() => {
    if (!clientExpenseSelected) return;
    setCommonArea(false);
  }, [clientExpenseSelected]);

  function resetForm() {
    setEditing(null);
    setTitle('');
    setDescription('');
    setAmount('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setCategoryId('');
    setWorkOrderId(fromTaskHandoff ? initialWorkOrderId ?? '' : '');
    setPropertyId('');
    setCommonArea(false);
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
    setCategoryId('');
    setWorkOrderId('');
    setPropertyId('');
    setCommonArea(false);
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
    setCategoryId('');
    setWorkOrderId('');
    setPropertyId('');
    setCommonArea(false);
    setFiles([]);
    setExistingUrls([]);
    setShowForm(true);
    setOk(null);
    setError(null);
  }

  function startEditReturned(row: UkExpense) {
    if (!isExpenseReturned(row)) return;
    setEditing(row);
    setTitle(row.title ?? '');
    setDescription(row.description ?? '');
    setAmount(String(row.amount ?? ''));
    setExpenseDate(String(row.expense_date).slice(0, 10));
    setCategoryId(row.budget_category_id ?? '');
    setWorkOrderId(row.work_order_id ?? '');
    setPropertyId(row.property_id != null ? String(row.property_id) : '');
    setCommonArea(row.common_area === true);
    setFiles([]);
    setExistingUrls((row.photo_urls ?? []).filter(Boolean));
    setShowForm(true);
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
    if (!categoryId) {
      setError(t('admin.engExpNeedArticle'));
      return;
    }
    const cat = categories.find((c) => c.id === categoryId) ?? null;
    const isClientExp = isClientExpenseCategory(cat);
    if (isClientExp && (commonArea || !propertyId)) {
      setError(t('admin.engExpNeedApartmentForClient'));
      return;
    }
    const receiptCheck = validateOperationalExpenseSupportingFiles({
      existingUrls,
      newFilesCount: files.length,
    });
    if (!receiptCheck.ok) {
      setError(t(receiptCheck.errorKey, { n: String(MAX_EXPENSE_PHOTOS) }));
      return;
    }
    setBusy(true);
    const uploaded: string[] = [];
    try {
      for (const file of files.slice(0, MAX_EXPENSE_PHOTOS)) {
        const path = expensePendingReceiptPath(file.name);
        uploaded.push(await uploadPrivateFile(supabase, EXPENSE_RECEIPTS_BUCKET, path, file));
      }
      const photoUrls = [...existingUrls, ...uploaded].slice(0, MAX_EXPENSE_PHOTOS);
      const forceCommon = isClientExp ? false : commonArea;
      const payload = {
        p_expense_date: expenseDate,
        p_amount: amt,
        p_title: title.trim(),
        p_budget_category_id: categoryId,
        p_photo_urls: photoUrls,
        p_description: description.trim() || null,
        p_work_order_id: workOrderId.trim() || null,
        p_property_id: forceCommon || !propertyId ? null : Number(propertyId),
        p_common_area: forceCommon,
      };
      if (editing) {
        const { error: rpcErr } = await supabase.rpc('engineer_resubmit_expense', {
          p_expense_id: editing.id,
          ...payload,
        });
        if (rpcErr) throw rpcErr;
        setOk(t('admin.engExpResubmitOk'));
      } else {
        const { error: rpcErr } = await supabase.rpc('engineer_submit_expense', payload);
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
      } else if (/42501|not allowed|not assigned/i.test(msg)) {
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
                {editing ? t('admin.engExpEditReturned') : t('admin.engExpAdd')}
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
            <span className="text-muted">{t('admin.engExpArticle')}</span>
            <select
              className={adminFieldClass}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              required
            >
              <option value="">{t('admin.engExpArticlePick')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c.id)}
                  {isClientExpenseCategory(c) ? ` · ${t('admin.engExpOffBudgetMark')}` : ''}
                </option>
              ))}
            </select>
            {clientExpenseSelected ? (
              <span className="block text-xs text-secondary">{t('admin.engExpClientArticleHint')}</span>
            ) : null}
          </label>
          {!clientExpenseSelected ? (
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
          {!commonArea || clientExpenseSelected ? (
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
                onChange={(e) => setWorkOrderId(e.target.value)}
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
          <div className="space-y-1 text-sm">
            {existingUrls.length > 0 ? (
              <p className="text-xs text-muted">
                {t('admin.engExpExistingFiles', { n: String(existingUrls.length) })}
              </p>
            ) : null}
            <AppFilePicker
              label={t('admin.woExpenseReceipt')}
              files={files}
              onChange={setFiles}
              accept={EXPENSE_RECEIPT_ACCEPT}
              multiple
            />
          </div>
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
                  ? t('admin.engExpResubmit')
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
            return (
              <AdminCard key={row.id} pad className="!p-3 md:!p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium text-foreground">{row.title || '—'}</p>
                    {row.description ? (
                      <p className="text-sm text-secondary whitespace-pre-wrap">{row.description}</p>
                    ) : null}
                    <p className="text-xs text-muted">
                      {categoryLabel(row.budget_category_id)} · {formatOwnerDate(row.expense_date, locale)} ·{' '}
                      {Number(row.amount).toFixed(2)} €
                    </p>
                    <p className="text-xs text-muted">
                      {isClientExpenseCategory(
                        categories.find((c) => c.id === row.budget_category_id) ?? null,
                      )
                        ? `${t('admin.engExpClientBillable')} · ${propertyLabel(row.property_id)}`
                        : row.common_area
                          ? t('admin.engExpCommonArea')
                          : row.property_id != null
                            ? `${t('admin.engExpClientBillable')} · ${propertyLabel(row.property_id)}`
                            : t('admin.engExpNoObject')}
                      {row.work_order_id
                        ? ` · ${t('admin.engExpLinkedTask')}: ${wo?.title ?? row.work_order_id.slice(0, 8)}`
                        : ''}
                    </p>
                    {row.review_note && isExpenseReturned(row) ? (
                      <p className="text-sm text-danger">
                        {t('admin.engExpAdminNote')}: {row.review_note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge label={statusLabel(row.status)} tone={statusTone(row.status)} />
                    {isExpenseReturned(row) ? (
                      <AdminSecondaryButton type="button" onClick={() => startEditReturned(row)}>
                        {t('admin.engExpFix')}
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
