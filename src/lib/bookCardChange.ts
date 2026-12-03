/** Structured owner → UK Book card change proposals (было / стало). */

export type BookCardChangeField =
  | 'area_sqm'
  | 'floor'
  | 'purpose'
  | 'ideal_parts_percent'
  | 'first_name'
  | 'middle_name'
  | 'last_name'
  | 'phone'
  | 'phone_secondary'
  | 'email'
  | 'ownership_share_percent';

export type BookCardChangeDiffEntry = {
  from: string | number | null;
  to: string | number | null;
};

export type BookCardChangeDiff = Partial<Record<BookCardChangeField, BookCardChangeDiffEntry>>;

export type BookCardChangeProposal = {
  id: number;
  property_id: number;
  proposed_patch: BookCardChangeDiff;
  baseline_snapshot?: Record<string, unknown> | null;
  message_text?: string | null;
  created_by_email?: string | null;
  created_at?: string | null;
  apartment_number?: string | null;
  section_code?: string | null;
  book_review_required?: boolean;
  status?: string;
};

export const BOOK_CARD_CHANGE_FIELDS: BookCardChangeField[] = [
  'area_sqm',
  'floor',
  'purpose',
  'ideal_parts_percent',
  'first_name',
  'middle_name',
  'last_name',
  'phone',
  'phone_secondary',
  'email',
  'ownership_share_percent',
];

export function bookCardChangeFieldLabelKey(field: string): string {
  return `book.changeField_${field}`;
}

export function parseBookCardChangeDiff(raw: unknown): BookCardChangeDiff {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: BookCardChangeDiff = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!BOOK_CARD_CHANGE_FIELDS.includes(key as BookCardChangeField)) continue;
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const row = val as { from?: unknown; to?: unknown };
    out[key as BookCardChangeField] = {
      from: normalizeDiffScalar(row.from),
      to: normalizeDiffScalar(row.to),
    };
  }
  return out;
}

function normalizeDiffScalar(v: unknown): string | number | null {
  if (v == null) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

export function formatBookCardChangeValue(
  value: string | number | null | undefined,
  empty = '—',
): string {
  if (value == null || value === '') return empty;
  return String(value);
}

/** Effective display value: proposed `to` overrides live when a pending proposal exists. */
export function displayWithPendingProposal(
  live: string | number | null | undefined,
  field: BookCardChangeField,
  pending: BookCardChangeDiff | null | undefined,
): string | number | null {
  const entry = pending?.[field];
  if (entry && 'to' in entry) return entry.to;
  return live ?? null;
}
