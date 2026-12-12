export const EXPENSE_PENDING = 'на проверке';
export const EXPENSE_PUBLISHED = 'опубликован';
export const EXPENSE_RETURNED = 'на исправлении';
export const MAX_EXPENSE_PHOTOS = 5;

export function isExpensePublished(expense: { status?: string | null }) {
  const s = (expense.status ?? '').trim().toLowerCase();
  if (!s) return true;
  return s === EXPENSE_PUBLISHED || s === 'approved' || s === 'published';
}

export function isExpenseReturned(expense: { status?: string | null }) {
  const s = (expense.status ?? '').trim().toLowerCase();
  return s === EXPENSE_RETURNED || s === 'returned' || s === 'needs_revision';
}

export function isExpensePendingReview(expense: { status?: string | null }) {
  const s = (expense.status ?? '').trim().toLowerCase();
  return s === EXPENSE_PENDING || s.includes('проверке');
}

/** Pending again after staff resubmitted a returned expense — admin row highlight. */
export function isExpenseResubmitted(expense: {
  status?: string | null;
  resubmitted_at?: string | null;
}) {
  return Boolean(expense.resubmitted_at) && isExpensePendingReview(expense);
}

/** Historical opening row. Receipt is not required. */
export function isOpeningExpense(expense: { opening_import?: boolean | null }) {
  return expense.opening_import === true;
}

/** English boilerplate written into opening_notes by first-run SQL (pre-locale). */
export const UK_EXPENSE_OPENING_NOTES_EN_BOILERPLATE =
  'Historical total from the budget year start until system accounting starts. An expense dated on the activation day is operational and is not part of this total.';

/** Display opening_notes: map known EN boilerplate to a locale key; keep custom notes. */
export function resolveUkExpenseOpeningNotesDisplay(
  openingNotes: string | null | undefined,
): { kind: 'boilerplate' } | { kind: 'custom'; text: string } | { kind: 'none' } {
  const text = String(openingNotes ?? '').trim();
  if (!text) return { kind: 'none' };
  if (text === UK_EXPENSE_OPENING_NOTES_EN_BOILERPLATE) return { kind: 'boilerplate' };
  return { kind: 'custom', text };
}

export function expensePhotoUrls(expense: {
  photo_urls?: string[] | string | null;
}): string[] {
  const raw = expense.photo_urls;
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const text = raw.trim();
    if (text) {
      try {
        const parsed = JSON.parse(text) as unknown;
        list = Array.isArray(parsed) ? parsed : [text];
      } catch {
        list = [text];
      }
    }
  }
  return list
    .map((u) => String(u ?? '').trim())
    .filter(Boolean)
    .slice(0, MAX_EXPENSE_PHOTOS);
}

/** Images and PDF for operational UK expense receipts. */
export const EXPENSE_RECEIPT_ACCEPT = 'image/*,application/pdf,.pdf';
export const EXPENSE_RECEIPT_CAMERA_ACCEPT = 'image/*';

/**
 * New operational rows need a supporting file. Opening never does.
 * An existing operational row still reports true; the screen does not
 * reject historical rows that were saved without a file. The server
 * rejects a new operational row with no real receipt and blocks
 * unlinking the last required receipt.
 */
export function expenseReceiptServerErrorKey(
  message: string | null | undefined,
): 'admin.expReceiptRequired' | 'admin.expReceiptAbsentConflict' | null {
  const msg = message ?? '';
  if (msg.includes('uk_expenses: receipt absent conflicts with files')) {
    return 'admin.expReceiptAbsentConflict';
  }
  if (
    msg.includes('uk_expenses: receipt required')
    || msg.includes('uk_expenses: receipt unlink blocked')
  ) {
    return 'admin.expReceiptRequired';
  }
  return null;
}
export function operationalExpenseRequiresSupportingFile(
  expense?: { opening_import?: boolean | null } | null,
): boolean {
  if (!expense) return true;
  return !isOpeningExpense(expense);
}

export function expenseSupportingFileCount(args: {
  existingUrls?: string[] | null;
  newFilesCount?: number;
}): number {
  return expensePhotoUrls({ photo_urls: args.existingUrls ?? [] }).length + Math.max(0, args.newFilesCount ?? 0);
}

export function validateOperationalExpenseSupportingFiles(args: {
  expense?: { opening_import?: boolean | null } | null;
  existingUrls?: string[] | null;
  newFilesCount?: number;
  /** Master marked «document missing» — file not required. */
  receiptAbsent?: boolean;
}): { ok: true } | { ok: false; errorKey: string } {
  if (!operationalExpenseRequiresSupportingFile(args.expense)) return { ok: true };
  if (args.receiptAbsent) return { ok: true };
  const n = expenseSupportingFileCount(args);
  if (n < 1) return { ok: false, errorKey: 'admin.expReceiptRequired' };
  if (n > MAX_EXPENSE_PHOTOS) return { ok: false, errorKey: 'admin.expReceiptTooMany' };
  return { ok: true };
}

export function isExpenseReceiptPdfPath(path: string): boolean {
  const clean = String(path ?? '').split('?')[0]?.trim() ?? '';
  return /\.pdf$/i.test(clean);
}