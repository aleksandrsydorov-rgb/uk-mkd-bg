'use client';

import { useMemo, useRef, type FormEvent, type ReactNode } from 'react';
import { CheckCircle2, Clock, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelExpenseStatus, labelStaffRole } from '@/i18n/labels';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { formatEur } from '@/lib/utilities';
import { formatPropertyIdentityFromList } from '@/lib/propertyIdentity';
import {
  adminAssignableBudgetCategories,
  categoryLabel,
  expenseNeedsAdminArticleAssignment,
  isClientExpenseCategory,
  isComplexBudgetUkExpense,
  isComplexUnassignedCategory,
  type BudgetCategory,
} from '@/lib/budget';
import { canApproveUkExpenses } from '@/lib/finance';
import {
  EXPENSE_RECEIPT_ACCEPT,
  EXPENSE_RECEIPT_CAMERA_ACCEPT,
  MAX_EXPENSE_PHOTOS,
  expensePhotoUrls,
  isExpensePublished,
  isExpenseResubmitted,
  isExpenseReturned,
  isOpeningExpense,
  operationalExpenseRequiresSupportingFile,
  resolveUkExpenseOpeningNotesDisplay,
} from '@/lib/expenses';
import { ExpensePhotoStrip } from '@/components/ExpensePhotoStrip';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { StatusBadge } from '@/components/account/ownerUi';
import { AdminModal } from '@/components/admin/AdminModal';
import {
  AdminCard,
  AdminEmptyState,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AppDateInput } from '@/components/ui/AppDateInput';

type UkExpense = Database['public']['Tables']['uk_expenses']['Row'];
type PropertyRow = Database['public']['Tables']['properties']['Row'];

export type ExpenseFormState = {
  expense_date: string;
  amount: string;
  title: string;
  description: string;
  created_by: string;
  budget_category_id: string;
};

export type ExpenseNoteModalState = {
  kind: 'approve' | 'return';
  expenseId: number;
  note: string;
  busy: boolean;
} | null;

function formatUkDate(dateStr: string) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}.${m}.${y}`;
}

export function AdminUkExpensesWorkplace({
  ukExpenses,
  expensesByYear,
  expenseYears,
  currentCalendarYear,
  budgetCategories,
  properties,
  staffRole,
  canManageCriticalAccess,
  showBudget,
  expenseYearFilter,
  expenseStatusFilter,
  expenseOriginFilter,
  expenseCategoryFilter,
  onYearFilter,
  onStatusFilter,
  onOriginFilter,
  onCategoryFilter,
  onResetFilters,
  expenseDetailId,
  onOpenDetail,
  onCloseDetail,
  showExpenseForm,
  editingExpense,
  expenseForm,
  setExpenseForm,
  expensePhotoFiles,
  setExpensePhotoFiles,
  expenseExistingUrls,
  setExpenseExistingUrls,
  expenseCategorySavingId,
  onStartNew,
  onStartEdit,
  onCancelForm,
  onSaveExpense,
  onAssignCategory,
  onApprove,
  onReturn,
  onDelete,
  expenseNoteModal,
  onNoteModalClose,
  onNoteModalNote,
  onNoteModalSubmit,
}: {
  ukExpenses: UkExpense[];
  expensesByYear: Map<number, { total: number; pendingTotal?: number; items: UkExpense[] }>;
  expenseYears: number[];
  currentCalendarYear: number;
  budgetCategories: BudgetCategory[];
  properties: PropertyRow[];
  staffRole: string;
  canManageCriticalAccess: boolean;
  showBudget: boolean;
  expenseYearFilter: number | 'all';
  expenseStatusFilter: 'all' | 'pending' | 'published';
  expenseOriginFilter: 'all' | 'opening' | 'operational' | 'client' | 'complex';
  expenseCategoryFilter: string;
  onYearFilter: (v: number | 'all') => void;
  onStatusFilter: (v: 'all' | 'pending' | 'published') => void;
  onOriginFilter: (v: 'all' | 'opening' | 'operational' | 'client' | 'complex') => void;
  onCategoryFilter: (v: string) => void;
  onResetFilters: () => void;
  expenseDetailId: number | null;
  onOpenDetail: (id: number) => void;
  onCloseDetail: () => void;
  showExpenseForm: boolean;
  editingExpense: UkExpense | null;
  expenseForm: ExpenseFormState;
  setExpenseForm: (next: ExpenseFormState) => void;
  expensePhotoFiles: File[];
  setExpensePhotoFiles: (updater: File[] | ((prev: File[]) => File[])) => void;
  expenseExistingUrls: string[];
  setExpenseExistingUrls: (updater: string[] | ((prev: string[]) => string[])) => void;
  expenseCategorySavingId: number | null;
  onStartNew: () => void;
  onStartEdit: (exp: UkExpense) => void;
  onCancelForm: () => void;
  onSaveExpense: (e: FormEvent) => void;
  onAssignCategory: (expId: number, categoryId: string) => void;
  onApprove: (exp: UkExpense) => void;
  onReturn: (exp: UkExpense) => void;
  onDelete: (expId: number) => void;
  expenseNoteModal: ExpenseNoteModalState;
  onNoteModalClose: () => void;
  onNoteModalNote: (note: string) => void;
  onNoteModalSubmit: () => void;
}) {
  const { t, locale } = useI18n();
  const money = (n: number | null | undefined) => formatEur(Number(n) || 0, locale);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const canApprove = canApproveUkExpenses(staffRole);

  const yearsToShow =
    expenseYearFilter === 'all' ? expenseYears : [expenseYearFilter];
  const visibleTotal =
    expenseYearFilter === 'all'
      ? ukExpenses
          .filter((e) => isExpensePublished(e))
          .reduce((s, e) => s + Number(e.amount || 0), 0)
      : expensesByYear.get(expenseYearFilter)?.total ?? 0;
  const pendingCountVisible =
    expenseYearFilter === 'all'
      ? ukExpenses.filter((e) => !isExpensePublished(e)).length
      : (expensesByYear.get(expenseYearFilter)?.items ?? []).filter(
          (e) => !isExpensePublished(e),
        ).length;
  const summaryYearLabel =
    expenseYearFilter === 'all' ? t('admin.expenseAllYears') : String(expenseYearFilter);

  const filterExpenseItems = (items: UkExpense[]) =>
    items.filter((exp) => {
      if (expenseOriginFilter === 'opening' && !isOpeningExpense(exp)) return false;
      if (expenseOriginFilter === 'operational' && isOpeningExpense(exp)) return false;
      if (expenseOriginFilter === 'client') {
        const cat = exp.budget_category_id
          ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
          : null;
        if (!isClientExpenseCategory(cat)) return false;
      }
      if (
        expenseOriginFilter === 'complex' &&
        (!isComplexBudgetUkExpense(exp, budgetCategories) || isOpeningExpense(exp))
      ) {
        return false;
      }
      if (showBudget && expenseCategoryFilter !== 'all') {
        if (expenseCategoryFilter === 'none') {
          if (exp.budget_category_id) return false;
        } else if (String(exp.budget_category_id ?? '') !== expenseCategoryFilter) {
          return false;
        }
      }
      if (expenseStatusFilter === 'all') return true;
      const published = isExpensePublished(exp);
      return expenseStatusFilter === 'published' ? published : !published;
    });

  const detail =
    expenseDetailId != null
      ? ukExpenses.find((e) => e.id === expenseDetailId) ?? null
      : null;

  const panelOpen = showExpenseForm || detail != null;
  const panelTitle = showExpenseForm
    ? editingExpense
      ? t('admin.expEdit')
      : t('admin.expNew')
    : detail?.title?.trim() || t('admin.expUntitled');

  const expenseOriginLabel = (exp: UkExpense) => {
    if (isOpeningExpense(exp)) return t('admin.expOriginOpening');
    const cat = exp.budget_category_id
      ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
      : null;
    if (isClientExpenseCategory(cat)) return t('admin.expOriginClient');
    if (isComplexUnassignedCategory(cat) || isComplexBudgetUkExpense(exp, budgetCategories)) {
      return t('admin.expOriginComplex');
    }
    return t('admin.expOriginOperational');
  };

  const expenseArticleValue = (exp: UkExpense) => {
    const cat = exp.budget_category_id
      ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
      : null;
    if (!cat || isComplexUnassignedCategory(cat)) return '';
    return String(exp.budget_category_id);
  };

  const categorySelect = (exp: UkExpense, published: boolean): ReactNode => {
    if (!showBudget) return null;
    const canAssign = !published && canApprove && !isOpeningExpense(exp);
    const value = expenseArticleValue(exp);
    if (canAssign) {
      return (
        <label className="grid gap-1 text-xs text-secondary">
          <span>{t('admin.expBudgetCategory')}</span>
          <select
            className={adminFieldClass}
            value={value}
            disabled={expenseCategorySavingId === exp.id}
            onChange={(e) => onAssignCategory(exp.id, e.target.value)}
          >
            <option value="">{t('admin.expBudgetCategoryNone')}</option>
            {adminAssignableBudgetCategories(budgetCategories).map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c, locale)}
              </option>
            ))}
          </select>
          {!value ? (
            <span className="text-warning">{t('admin.expBudgetCategoryNeedsAssign')}</span>
          ) : null}
        </label>
      );
    }
    const cat = value ? budgetCategories.find((c) => c.id === value) ?? null : null;
    return (
      <div>
        <p className="text-xs text-muted">{t('admin.expBudgetCategory')}</p>
        <p className="mt-0.5 text-sm text-foreground">
          {cat ? categoryLabel(cat, locale) : t('admin.expBudgetCategoryNone')}
        </p>
      </div>
    );
  };

  const blockers = useMemo(() => {
    if (!detail || showExpenseForm) return [] as string[];
    const published = isExpensePublished(detail);
    const photos = expensePhotoUrls(detail);
    const list: string[] = [];
    if (
      showBudget &&
      !published &&
      expenseNeedsAdminArticleAssignment(detail, budgetCategories)
    ) {
      list.push(t('admin.expBudgetCategoryNeedsAssign'));
    }
    if (operationalExpenseRequiresSupportingFile(detail) && photos.length === 0) {
      list.push(t('admin.expReceiptMissing'));
    }
    return list;
  }, [budgetCategories, detail, showBudget, showExpenseForm, t]);

  function closePanel() {
    if (showExpenseForm) onCancelForm();
    onCloseDetail();
  }

  function renderForm(): ReactNode {
    return (
      <form onSubmit={onSaveExpense} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-secondary">
            {t('admin.date')}
            <AppDateInput required
              className={adminFieldClass}
              value={expenseForm.expense_date}
              onChange={(iso) => setExpenseForm({ ...expenseForm, expense_date: iso })}
            />
          </label>
          <label className="grid gap-1 text-xs text-secondary">
            {t('admin.amount')}
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              className={adminFieldClass}
              placeholder={t('admin.expAmountPh')}
              value={expenseForm.amount}
              onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-xs text-secondary sm:col-span-2">
            {t('admin.pdfTitle')}
            <input
              className={adminFieldClass}
              placeholder={t('admin.expTitlePh')}
              value={expenseForm.title}
              onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-xs text-secondary sm:col-span-2">
            {t('admin.expDescriptionLabel')}
            <textarea
              className={adminFieldClass}
              rows={2}
              maxLength={2000}
              value={expenseForm.description}
              onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
              placeholder={t('admin.engExpDescription')}
            />
          </label>
          {showBudget ? (
            <label className="grid gap-1 text-xs text-secondary sm:col-span-2">
              {t('admin.expBudgetCategory')}
              <select
                className={adminFieldClass}
                value={expenseForm.budget_category_id}
                onChange={(e) =>
                  setExpenseForm({ ...expenseForm, budget_category_id: e.target.value })
                }
                required={
                  !!(
                    editingExpense &&
                    canApprove &&
                    (isExpensePublished(editingExpense) ||
                      expenseNeedsAdminArticleAssignment(editingExpense, budgetCategories))
                  )
                }
              >
                <option value="">{t('admin.expBudgetCategoryNone')}</option>
                {adminAssignableBudgetCategories(budgetCategories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryLabel(c, locale)}
                  </option>
                ))}
              </select>
              {editingExpense &&
              canApprove &&
              expenseNeedsAdminArticleAssignment(editingExpense, budgetCategories) ? (
                <span className="text-xs text-warning">{t('admin.expBudgetCategoryAssignHint')}</span>
              ) : null}
            </label>
          ) : null}
        </div>
        <div>
          <p className="mb-1 text-xs text-secondary">
            {!editingExpense
              ? t('admin.expReceiptRequiredHint', { n: String(MAX_EXPENSE_PHOTOS) })
              : t('admin.expPhotos', { n: MAX_EXPENSE_PHOTOS })}
          </p>
          {expenseExistingUrls.length + expensePhotoFiles.length > 0 ? (
            <p className="mb-1 text-xs text-muted">
              {t('admin.expReceiptCount', {
                n: String(expenseExistingUrls.length + expensePhotoFiles.length),
              })}
            </p>
          ) : null}
          {(expenseExistingUrls.length > 0 || expensePhotoFiles.length > 0) && (
            <div className="mb-2 flex flex-wrap gap-2">
              <ExpensePhotoStrip
                urls={expenseExistingUrls}
                size="md"
                onRemoveUrl={(url) =>
                  setExpenseExistingUrls((prev) => prev.filter((u) => u !== url))
                }
              />
              {expensePhotoFiles.map((file, i) => (
                <div
                  key={`${file.name}-${i}`}
                  className="relative flex w-16 flex-col items-center gap-1 sm:w-[4.5rem]"
                >
                  {file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? (
                    <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-border bg-hover px-1 text-center text-[10px] font-semibold leading-tight text-accent">
                      PDF
                    </div>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={URL.createObjectURL(file)}
                      alt=""
                      className="h-16 w-16 rounded-lg border border-border object-cover"
                    />
                  )}
                  <span
                    className="max-w-full truncate text-center text-[10px] leading-tight text-muted"
                    title={file.name}
                  >
                    {file.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpensePhotoFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute -right-1 -top-1 rounded-full bg-black/70 px-1.5 text-xs text-foreground"
                    aria-label={t('common.delete')}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          {expenseExistingUrls.length + expensePhotoFiles.length < MAX_EXPENSE_PHOTOS && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <AppFilePicker
                className="min-w-0 flex-1"
                accept={EXPENSE_RECEIPT_ACCEPT}
                multiple
                resetInputAfterChange
                hint={t('common.fileHintFormats', {
                  formats: formatAcceptHint(EXPENSE_RECEIPT_ACCEPT),
                })}
                onChange={(picked) => {
                  const room =
                    MAX_EXPENSE_PHOTOS - expenseExistingUrls.length - expensePhotoFiles.length;
                  const added = picked.slice(0, room);
                  if (added.length) setExpensePhotoFiles((prev) => [...prev, ...added]);
                }}
              />
              <AppFilePicker
                className="min-w-0 flex-1 sm:max-w-[14rem]"
                accept={EXPENSE_RECEIPT_CAMERA_ACCEPT}
                capture="environment"
                resetInputAfterChange
                aria-label={t('admin.expReceiptCamera')}
                onChange={(picked) => {
                  const room =
                    MAX_EXPENSE_PHOTOS - expenseExistingUrls.length - expensePhotoFiles.length;
                  const added = picked.slice(0, room);
                  if (added.length) setExpensePhotoFiles((prev) => [...prev, ...added]);
                }}
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <AdminPrimaryButton type="submit">
            {editingExpense && isExpensePublished(editingExpense) && canApprove
              ? t('admin.expSavePublished')
              : t('admin.expSubmitReview')}
          </AdminPrimaryButton>
          <AdminSecondaryButton type="button" onClick={onCancelForm}>
            {t('common.cancel')}
          </AdminSecondaryButton>
        </div>
      </form>
    );
  }

  function renderDetail(exp: UkExpense): ReactNode {
    const published = isExpensePublished(exp);
    const opening = isOpeningExpense(exp);
    const photos = expensePhotoUrls(exp);
    const purpose = exp.title?.trim() || t('admin.expUntitled');
    const description = String(exp.description ?? '').trim();
    const approvalNote = String(exp.approval_note ?? '').trim();
    const reviewNote = String(exp.review_note ?? '').trim();
    const openingNotesDisplay = resolveUkExpenseOpeningNotesDisplay(exp.opening_notes);
    const resubmitted = isExpenseResubmitted(exp);
    const objectLabel = exp.common_area
      ? t('admin.invLocKind_common_area')
      : exp.property_id != null
        ? formatPropertyIdentityFromList(properties, exp.property_id, t)
        : '—';

    return (
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge
            label={
              resubmitted
                ? t('admin.expStatusResubmitted')
                : labelExpenseStatus(published, t, exp.status)
            }
            tone={isExpenseReturned(exp) ? 'danger' : published ? 'info' : 'warning'}
          />
          <StatusBadge label={expenseOriginLabel(exp)} tone="neutral" />
          {opening ? (
            <StatusBadge label={t('admin.expOpeningBadgeHint')} tone="neutral" />
          ) : null}
        </div>

        {blockers.length > 0 ? (
          <div className="rounded-lg border border-warning/30 bg-warning-bg/40 px-3 py-2">
            <p className="text-xs font-medium text-warning">{t('admin.expPanelBlockers')}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-warning">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">{t('admin.date')}</dt>
            <dd className="mt-0.5 text-foreground">{formatUkDate(exp.expense_date)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('admin.amount')}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-foreground">{money(exp.amount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('admin.expAuthor')}</dt>
            <dd className="mt-0.5 text-foreground">
              {exp.created_by || t('common.uk')}
              {exp.created_as_role ? ` · ${labelStaffRole(exp.created_as_role, t)}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('admin.expObject')}</dt>
            <dd className="mt-0.5 text-foreground">{objectLabel}</dd>
          </div>
          {exp.approved_by ? (
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted">
                {t('admin.expApprovedBy', { name: exp.approved_by })}
              </dt>
              {exp.approved_at ? (
                <dd className="mt-0.5 text-secondary">
                  {formatOwnerDateTime(exp.approved_at, locale)}
                </dd>
              ) : null}
            </div>
          ) : null}
        </dl>

        {categorySelect(exp, published)}

        <div>
          <p className="text-xs text-muted">{t('admin.expDescriptionLabel')}</p>
          <p className="mt-1 whitespace-pre-wrap text-foreground">
            {description || t('admin.expNoDescription')}
          </p>
        </div>
        {approvalNote ? (
          <div>
            <p className="text-xs text-muted">{t('admin.expApprovalNoteLabel')}</p>
            <p className="mt-1 whitespace-pre-wrap text-foreground">{approvalNote}</p>
          </div>
        ) : null}
        {reviewNote ? (
          <div>
            <p className="text-xs text-muted">{t('admin.expReturnNote')}</p>
            <p className="mt-1 whitespace-pre-wrap text-danger">{reviewNote}</p>
          </div>
        ) : null}
        {openingNotesDisplay.kind === 'boilerplate' ? (
          <div>
            <p className="text-xs text-muted">{t('admin.expOriginOpening')}</p>
            <p className="mt-1 whitespace-pre-wrap text-secondary">{t('admin.expOpeningStoredHint')}</p>
          </div>
        ) : openingNotesDisplay.kind === 'custom' &&
          openingNotesDisplay.text.toLocaleLowerCase() !== purpose.toLocaleLowerCase() ? (
          <div>
            <p className="text-xs text-muted">{t('admin.expOriginOpening')}</p>
            <p className="mt-1 whitespace-pre-wrap text-secondary">{openingNotesDisplay.text}</p>
          </div>
        ) : null}
        <div>
          <p className="text-xs text-muted">{t('admin.expReceiptFiles')}</p>
          {photos.length > 0 ? (
            <div className="mt-2">
              <ExpensePhotoStrip urls={photos} size="md" />
            </div>
          ) : (
            <p className="mt-1 text-secondary">{t('admin.expReceiptMissing')}</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          {!published && canApprove ? (
            <>
              <AdminPrimaryButton type="button" onClick={() => onApprove(exp)}>
                {t('admin.expPublish')}
              </AdminPrimaryButton>
              {!isExpenseReturned(exp) ? (
                <AdminSecondaryButton type="button" onClick={() => onReturn(exp)}>
                  {t('admin.expReturn')}
                </AdminSecondaryButton>
              ) : null}
            </>
          ) : null}
          {!published || canApprove ? (
            <AdminSecondaryButton
              type="button"
              className="inline-flex items-center gap-1.5"
              onClick={() => onStartEdit(exp)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
              {t('common.edit')}
            </AdminSecondaryButton>
          ) : null}
          {canManageCriticalAccess ? (
            <button
              type="button"
              onClick={() => onDelete(exp.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger hover:bg-danger-bg/80"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
              {t('common.delete')}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  function renderRow(exp: UkExpense) {
    const published = isExpensePublished(exp);
    const resubmitted = isExpenseResubmitted(exp);
    const photos = expensePhotoUrls(exp);
    const needsReceipt =
      operationalExpenseRequiresSupportingFile(exp) && photos.length === 0;
    const needsArticle =
      showBudget && !published && expenseNeedsAdminArticleAssignment(exp, budgetCategories);
    const purpose = exp.title?.trim() || t('admin.expUntitled');
    const attention = needsArticle || needsReceipt || resubmitted || isExpenseReturned(exp);
    const selected = expenseDetailId === exp.id && !showExpenseForm;

    return (
      <tr
        key={exp.id}
        className={`${adminTableRowClass} cursor-pointer ${
          selected ? 'bg-accent/10' : resubmitted ? 'bg-warning/10' : ''
        }`}
        onClick={(e) => {
          returnFocusRef.current = e.currentTarget;
          onOpenDetail(exp.id);
        }}
      >
        <td className={adminTableCellClass}>{formatUkDate(exp.expense_date)}</td>
        <td className={adminTableCellClass}>
          <div className="font-medium text-foreground">{purpose}</div>
          {attention ? (
            <div className="mt-0.5 text-[11px] text-warning">
              {[
                resubmitted ? t('admin.expStatusResubmitted') : null,
                needsArticle ? t('admin.expBudgetCategoryNeedsAssign') : null,
                needsReceipt ? t('admin.expReceiptMissing') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          ) : null}
        </td>
        <td className={adminTableCellClass}>
          <StatusBadge label={expenseOriginLabel(exp)} tone="neutral" />
        </td>
        <td className={`${adminTableCellClass} text-right tabular-nums font-medium`}>
          {money(exp.amount)}
        </td>
        <td className={adminTableCellClass}>
          <StatusBadge
            label={
              resubmitted
                ? t('admin.expStatusResubmitted')
                : labelExpenseStatus(published, t, exp.status)
            }
            tone={isExpenseReturned(exp) ? 'danger' : published ? 'info' : 'warning'}
          />
        </td>
      </tr>
    );
  }

  function renderMobileCard(exp: UkExpense) {
    const published = isExpensePublished(exp);
    const resubmitted = isExpenseResubmitted(exp);
    const photos = expensePhotoUrls(exp);
    const needsReceipt =
      operationalExpenseRequiresSupportingFile(exp) && photos.length === 0;
    const needsArticle =
      showBudget && !published && expenseNeedsAdminArticleAssignment(exp, budgetCategories);
    const purpose = exp.title?.trim() || t('admin.expUntitled');
    const selected = expenseDetailId === exp.id && !showExpenseForm;

    return (
      <button
        key={exp.id}
        type="button"
        className={`w-full rounded-xl border p-3 text-left ${
          selected
            ? 'border-accent bg-accent/10'
            : resubmitted
              ? 'border-warning/40 bg-warning/10'
              : 'border-border bg-surface-secondary/40'
        }`}
        onClick={(e) => {
          returnFocusRef.current = e.currentTarget;
          onOpenDetail(exp.id);
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">{purpose}</div>
            <div className="mt-1 text-xs text-muted">{formatUkDate(exp.expense_date)}</div>
          </div>
          <div className="shrink-0 text-sm font-semibold tabular-nums">{money(exp.amount)}</div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <StatusBadge label={expenseOriginLabel(exp)} tone="neutral" />
          <StatusBadge
            label={
              resubmitted
                ? t('admin.expStatusResubmitted')
                : labelExpenseStatus(published, t, exp.status)
            }
            tone={isExpenseReturned(exp) ? 'danger' : published ? 'info' : 'warning'}
          />
          {needsArticle || needsReceipt ? (
            <span className="text-[11px] text-warning">{t('admin.expPanelNeedsAttention')}</span>
          ) : null}
        </div>
      </button>
    );
  }

  // Confirmed total should match previous behavior from expensesByYear.total
  // when year filter is set — that map already aggregates published complex amounts.
  const confirmedTotal =
    expenseYearFilter === 'all'
      ? [...expensesByYear.values()].reduce((s, g) => s + g.total, 0)
      : visibleTotal;

  const clientConfirmedTotal = useMemo(() => {
    return ukExpenses.reduce((sum, exp) => {
      if (!isExpensePublished(exp)) return sum;
      const y = Number(String(exp.expense_date).slice(0, 4));
      if (expenseYearFilter !== 'all' && y !== expenseYearFilter) return sum;
      const cat = exp.budget_category_id
        ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
        : null;
      if (!isClientExpenseCategory(cat)) return sum;
      return sum + Number(exp.amount || 0);
    }, 0);
  }, [budgetCategories, expenseYearFilter, ukExpenses]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={`${adminCardClass} flex items-center gap-3 px-4 py-3`}>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" aria-hidden strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <div className="text-xs text-muted">
              {t('admin.expenseConfirmedForYear', { year: summaryYearLabel })}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {money(confirmedTotal)}
            </div>
          </div>
        </div>
        <button
          type="button"
          className={`${adminCardClass} flex items-center gap-3 px-4 py-3 text-left transition hover:bg-hover/40`}
          onClick={() => onOriginFilter('client')}
        >
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-600/15 text-sky-700">
            <UserRound className="h-5 w-5" aria-hidden strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <div className="text-xs text-muted">
              {t('admin.expenseClientForYear', { year: summaryYearLabel })}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {money(clientConfirmedTotal)}
            </div>
          </div>
        </button>
        <button
          type="button"
          className={`${adminCardClass} flex items-center gap-3 px-4 py-3 text-left transition hover:bg-hover/40`}
          onClick={() => onStatusFilter('pending')}
        >
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Clock className="h-5 w-5" aria-hidden strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <div className="text-xs text-muted">{t('admin.expensePending')}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {pendingCountVisible}
            </div>
          </div>
        </button>
      </div>

      <AdminCard pad className="!p-3 md:!p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t('admin.expenseRegistry')}</h2>
            <p className="mt-0.5 text-xs text-muted">{t('admin.expPanelListHint')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onCloseDetail();
              onStartNew();
            }}
            title={t('admin.expenseAdd')}
            aria-label={t('admin.expenseAdd')}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-sm hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1"
          >
            <Plus className="h-4 w-4" aria-hidden strokeWidth={2.25} />
          </button>
        </div>

        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
            {t('admin.reportsYear')}
            <select
              className={`${adminFieldClass} mt-1`}
              value={expenseYearFilter === 'all' ? 'all' : String(expenseYearFilter)}
              onChange={(e) =>
                onYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
            >
              <option value="all">{t('admin.expenseAllYears')}</option>
              {expenseYears.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
            {t('admin.status')}
            <select
              className={`${adminFieldClass} mt-1`}
              value={expenseStatusFilter}
              onChange={(e) =>
                onStatusFilter(e.target.value as 'all' | 'pending' | 'published')
              }
            >
              <option value="all">{t('admin.expAllStatuses')}</option>
              <option value="pending">{t('status.expPending')}</option>
              <option value="published">{t('status.expPublished')}</option>
            </select>
          </label>
          <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
            {t('admin.expOriginFilter')}
            <select
              className={`${adminFieldClass} mt-1`}
              value={expenseOriginFilter}
              onChange={(e) =>
                onOriginFilter(
                  e.target.value as 'all' | 'opening' | 'operational' | 'client' | 'complex',
                )
              }
            >
              <option value="all">{t('admin.expOriginAll')}</option>
              <option value="opening">{t('admin.expOriginOpening')}</option>
              <option value="operational">{t('admin.expOriginOperational')}</option>
              <option value="complex">{t('admin.expOriginComplex')}</option>
              <option value="client">{t('admin.expOriginClient')}</option>
            </select>
          </label>
          {showBudget ? (
            <label className="min-w-[9rem] flex-1 text-xs text-secondary">
              {t('admin.expBudgetCategory')}
              <select
                className={`${adminFieldClass} mt-1`}
                value={expenseCategoryFilter}
                onChange={(e) => onCategoryFilter(e.target.value)}
              >
                <option value="all">{t('admin.expCategoryAll')}</option>
                <option value="none">{t('admin.expBudgetCategoryNone')}</option>
                {budgetCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryLabel(c, locale)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            onClick={onResetFilters}
            className="shrink-0 self-end pb-2 text-sm font-medium text-accent hover:underline"
          >
            {t('admin.expenseFilterReset')}
          </button>
        </div>

        {ukExpenses.length === 0 && !showExpenseForm ? (
          <AdminEmptyState title={t('admin.expNone')} />
        ) : (
          <div className="space-y-4">
            {yearsToShow.map((year) => {
              const group = expensesByYear.get(year);
              const items = filterExpenseItems(group?.items ?? []);
              return (
                <div key={year}>
                  {expenseYearFilter === 'all' ? (
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                      {year}
                    </h3>
                  ) : null}
                  {items.length === 0 ? (
                    <AdminEmptyState title={t('admin.expNoneYear', { year })} />
                  ) : (
                    <>
                      <div className="hidden md:block">
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[40rem] table-fixed text-sm">
                            <colgroup>
                              <col className="w-[7rem]" />
                              <col />
                              <col className="w-[9rem]" />
                              <col className="w-[7rem]" />
                              <col className="w-[8rem]" />
                            </colgroup>
                            <thead>
                              <tr className={adminTableHeadRowClass}>
                                <th className={adminTableCellClass}>{t('admin.date')}</th>
                                <th className={adminTableCellClass}>{t('admin.pdfTitle')}</th>
                                <th className={adminTableCellClass}>{t('admin.expOriginFilter')}</th>
                                <th className={`${adminTableCellClass} text-right`}>
                                  {t('admin.amount')}
                                </th>
                                <th className={adminTableCellClass}>{t('admin.status')}</th>
                              </tr>
                            </thead>
                            <tbody>{items.map((exp) => renderRow(exp))}</tbody>
                          </table>
                        </div>
                      </div>
                      <div className="space-y-2 md:hidden">
                        {items.map((exp) => renderMobileCard(exp))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      <WorkplaceCardShell
        open={panelOpen}
        entityKey={
          showExpenseForm
            ? editingExpense
              ? `exp-edit-${editingExpense.id}`
              : 'exp-new'
            : detail
              ? `exp-${detail.id}`
              : 'exp'
        }
        title={panelTitle}
        titleMeta={
          !showExpenseForm && detail ? (
            <span className="text-xs text-muted">
              {formatUkDate(detail.expense_date)} · {money(detail.amount)}
            </span>
          ) : null
        }
        closeLabel={t('common.close')}
        onClose={closePanel}
        onRequestClose={closePanel}
        returnFocusRef={returnFocusRef}
      >
        {showExpenseForm ? renderForm() : detail ? renderDetail(detail) : null}
      </WorkplaceCardShell>

      <AdminModal
        open={expenseNoteModal != null}
        size="md"
        title={
          expenseNoteModal?.kind === 'approve'
            ? t('admin.expApprovalNoteLabel')
            : t('admin.expReturn')
        }
        closeLabel={t('common.close')}
        onClose={() => {
          if (expenseNoteModal?.busy) return;
          onNoteModalClose();
        }}
        onRequestClose={() => {
          if (expenseNoteModal?.busy) return;
          onNoteModalClose();
        }}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <AdminSecondaryButton
              type="button"
              disabled={Boolean(expenseNoteModal?.busy)}
              onClick={onNoteModalClose}
            >
              {t('common.cancel')}
            </AdminSecondaryButton>
            <AdminPrimaryButton
              type="button"
              disabled={Boolean(expenseNoteModal?.busy)}
              onClick={() => void onNoteModalSubmit()}
            >
              {expenseNoteModal?.busy
                ? t('common.saving')
                : expenseNoteModal?.kind === 'approve'
                  ? t('admin.publish')
                  : t('admin.expReturn')}
            </AdminPrimaryButton>
          </div>
        }
      >
        <label className="grid gap-1 text-sm text-secondary">
          {expenseNoteModal?.kind === 'approve'
            ? t('admin.expApprovalNotePrompt')
            : t('admin.expReturnNote')}
          <textarea
            className={adminFieldClass}
            rows={4}
            value={expenseNoteModal?.note ?? ''}
            disabled={Boolean(expenseNoteModal?.busy)}
            autoFocus
            onChange={(e) => onNoteModalNote(e.target.value)}
          />
        </label>
      </AdminModal>
    </div>
  );
}
