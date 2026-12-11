/** Budget module helpers. UX only — RPCs are the security boundary. */

export const BUDGET_YEAR_STATUSES = ['draft', 'published', 'adopted', 'closed'] as const;
export type BudgetYearStatus = (typeof BUDGET_YEAR_STATUSES)[number];

/** Off-budget UK tracking article (client-billable). Not in complex plan/fact. */
export const CLIENT_EXPENSE_CATEGORY_CODE = 'client_expense';

/**
 * Placeholder while staff marks «complex expense» and admin assigns a real article on review.
 * Counts as complex-budget kind for filters; must not be published as-is.
 */
export const COMPLEX_UNASSIGNED_CATEGORY_CODE = 'complex_unassigned';

export type EngineerExpenseKind = 'client' | 'complex';

export type BudgetCategory = {
  id: string;
  code: string;
  name_ru: string;
  name_en: string;
  name_bg: string;
  sort_order?: number;
  active?: boolean;
  /** When false — UK tracking only; excluded from complex budget. */
  counts_in_complex_budget?: boolean | null;
  /** Group → Subgroup → Article. Catalog text — not machine-translated at runtime. */
  group_code?: string | null;
  group_name_ru?: string | null;
  group_name_en?: string | null;
  group_name_bg?: string | null;
  /** Optional; null/empty = article sits directly under the group. */
  subgroup_code?: string | null;
  subgroup_name_ru?: string | null;
  subgroup_name_en?: string | null;
  subgroup_name_bg?: string | null;
};

export function isClientExpenseCategory(
  cat: Pick<BudgetCategory, 'code' | 'counts_in_complex_budget'> | null | undefined,
): boolean {
  if (!cat) return false;
  if (cat.code === COMPLEX_UNASSIGNED_CATEGORY_CODE) return false;
  if (cat.counts_in_complex_budget === false) return true;
  return cat.code === CLIENT_EXPENSE_CATEGORY_CODE;
}

export function isComplexUnassignedCategory(
  cat: Pick<BudgetCategory, 'code'> | null | undefined,
): boolean {
  return Boolean(cat && cat.code === COMPLEX_UNASSIGNED_CATEGORY_CODE);
}

/** True when admin still needs to pick a real cost article before publish. */
export function expenseNeedsAdminArticleAssignment(
  exp: { budget_category_id?: string | null },
  categories: Array<Pick<BudgetCategory, 'id' | 'code'>> | null | undefined,
): boolean {
  if (!exp.budget_category_id) return true;
  if (!categories) return false;
  const cat = categories.find((c) => c.id === exp.budget_category_id);
  return !cat || isComplexUnassignedCategory(cat);
}

export function engineerExpenseKindFromCategory(
  cat: Pick<BudgetCategory, 'code' | 'counts_in_complex_budget'> | null | undefined,
): EngineerExpenseKind {
  return isClientExpenseCategory(cat) ? 'client' : 'complex';
}

export function resolveEngineerBudgetCategoryId(
  kind: EngineerExpenseKind,
  categories: Array<Pick<BudgetCategory, 'id' | 'code' | 'active'>>,
): string | null {
  const code = kind === 'client' ? CLIENT_EXPENSE_CATEGORY_CODE : COMPLEX_UNASSIGNED_CATEGORY_CODE;
  const row = categories.find((c) => c.code === code && c.active !== false);
  return row?.id ?? null;
}

/** Categories that belong on the complex budget plan / execution screens. */
export function complexBudgetCategories<T extends Pick<BudgetCategory, 'counts_in_complex_budget' | 'code'>>(
  categories: T[],
): T[] {
  return categories.filter((c) => !isClientExpenseCategory(c) && !isComplexUnassignedCategory(c));
}

/** Articles an admin may assign on review (excludes engineer placeholders). */
export function adminAssignableBudgetCategories<
  T extends Pick<BudgetCategory, 'counts_in_complex_budget' | 'code'>,
>(categories: T[]): T[] {
  return categories.filter((c) => !isComplexUnassignedCategory(c));
}

/** True when the string contains Cyrillic letters (RU/BG script). */
export function looksCyrillic(value: string | null | undefined): boolean {
  return /[\u0400-\u04FF]/.test(String(value ?? ''));
}

function pickCatalogName(
  preferred: Array<string | null | undefined>,
  opts?: { avoidCyrillic?: boolean; code?: string | null },
): string {
  for (const raw of preferred) {
    const v = String(raw ?? '').trim();
    if (!v) continue;
    if (opts?.avoidCyrillic && looksCyrillic(v)) continue;
    return v;
  }
  const code = String(opts?.code ?? '').trim();
  if (code) return code;
  for (const raw of preferred) {
    const v = String(raw ?? '').trim();
    if (v) return v;
  }
  return '';
}

/** Locale-aware group label from catalog fields (stored names, not auto-translated). */
export function budgetGroupLabel(
  cat: Pick<
    BudgetCategory,
    'group_code' | 'group_name_ru' | 'group_name_en' | 'group_name_bg'
  > | null | undefined,
  locale: string,
): string {
  if (!cat) return '';
  const loc = String(locale || 'ru').toLowerCase();
  // Prefer localized catalog names; never surface internal group_code to users on RU/BG.
  if (loc.startsWith('bg')) {
    return pickCatalogName([cat.group_name_bg, cat.group_name_ru, cat.group_name_en]);
  }
  if (loc.startsWith('en')) {
    return pickCatalogName([cat.group_name_en, cat.group_name_bg, cat.group_name_ru], {
      avoidCyrillic: true,
      code: cat.group_code,
    });
  }
  return pickCatalogName([cat.group_name_ru, cat.group_name_en, cat.group_name_bg]);
}

/** Locale-aware subgroup label (empty when the article has no subgroup). */
export function budgetSubgroupLabel(
  cat: Pick<
    BudgetCategory,
    'subgroup_code' | 'subgroup_name_ru' | 'subgroup_name_en' | 'subgroup_name_bg'
  > | null | undefined,
  locale: string,
): string {
  if (!cat) return '';
  const loc = String(locale || 'ru').toLowerCase();
  if (loc.startsWith('bg')) {
    return pickCatalogName([cat.subgroup_name_bg, cat.subgroup_name_ru, cat.subgroup_name_en]);
  }
  if (loc.startsWith('en')) {
    return pickCatalogName([cat.subgroup_name_en, cat.subgroup_name_bg, cat.subgroup_name_ru], {
      avoidCyrillic: true,
      code: cat.subgroup_code,
    });
  }
  return pickCatalogName([cat.subgroup_name_ru, cat.subgroup_name_en, cat.subgroup_name_bg]);
}

export type BudgetYear = {
  id: string;
  calendar_year: number;
  status: string;
  title: string | null;
  decision_note: string | null;
  decision_id: string | null;
  published_at: string | null;
  adopted_at: string | null;
  closed_at: string | null;
  created_at?: string;
  /** Signed remainder stamped when this year was closed. */
  closing_result_eur?: number | null;
  carryover_applied_to_year_id?: string | null;
  /** Signed carryover from prior closed year (+ savings / − overspend). */
  carryover_from_prior_eur?: number | null;
  carryover_from_year_id?: string | null;
};

export type BudgetLineRow = {
  id: string;
  year_id: string;
  category_id: string;
  category_code: string;
  category_name_ru: string;
  planned_amount_eur: number;
  note: string | null;
};

export type BudgetExecutionRow = {
  category_id: string;
  category_code: string;
  category_name_ru: string;
  planned_amount_eur: number;
  expenses_amount_eur?: number;
  adjustments_amount_eur?: number;
  actual_amount_eur: number;
  remaining_amount_eur: number;
  opening_amount_eur?: number;
  operational_amount_eur?: number;
  total_expenses_eur?: number;
  plan_remainder_eur?: number;
};

export type BudgetAdjustment = {
  id: string;
  year_id: string;
  category_id: string;
  amount_eur: number;
  reason: string;
  created_by_email: string | null;
  created_at: string;
};

export type OwnerBudgetPayload = {
  year: {
    id: string;
    calendar_year: number;
    status: string;
    title: string | null;
    decision_note: string | null;
    published_at: string | null;
    adopted_at: string | null;
    closed_at: string | null;
  } | null;
  calendar_year: number;
  lines: Array<{
    category_id: string;
    category_code: string;
    category_name_ru: string;
    category_name_en: string;
    category_name_bg: string;
    planned_amount_eur: number;
  }>;
  execution: Array<{
    category_id: string;
    category_code: string;
    category_name_ru: string;
    category_name_en?: string;
    category_name_bg?: string;
    planned_amount_eur: number;
    actual_amount_eur: number;
    remaining_amount_eur: number;
    opening_amount_eur?: number;
    operational_amount_eur?: number;
    total_expenses_eur?: number;
    plan_remainder_eur?: number;
  }>;
};

export function canSeeBudgetAdmin(role?: string | null) {
  return role === 'администрация' || role === 'бухгалтер';
}

export function budgetStatusTone(
  status: string,
): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'draft') return 'warning';
  if (status === 'published') return 'info';
  if (status === 'adopted') return 'success';
  if (status === 'closed') return 'neutral';
  return 'neutral';
}

export function categoryLabel(
  cat: Pick<BudgetCategory, 'name_ru' | 'name_en' | 'name_bg' | 'code'> | null | undefined,
  locale: string,
) {
  if (!cat) return '—';
  const loc = String(locale || 'ru').toLowerCase();
  // EN must not silently fall back to Cyrillic name_en/name_ru copied from RU imports.
  if (loc.startsWith('en')) {
    return (
      pickCatalogName([cat.name_en, cat.name_bg, cat.name_ru], {
        avoidCyrillic: true,
        code: cat.code,
      }) || '—'
    );
  }
  if (loc.startsWith('bg')) {
    return pickCatalogName([cat.name_bg, cat.name_ru, cat.name_en], { code: cat.code }) || '—';
  }
  return pickCatalogName([cat.name_ru, cat.name_en, cat.name_bg], { code: cat.code }) || '—';
}

export function moneyEur(n: number | null | undefined) {
  const v = Number(n ?? 0);
  return `${v.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

/** Soft overspend: remaining can go negative; no hard RPC block in R1.0. */
export function isBudgetOverspent(remainingAmountEur: number | null | undefined): boolean {
  return Number(remainingAmountEur ?? 0) < -1e-9;
}

/** Deterministic planned / actual / remaining from execution rows (admin_budget_execution shape). */
export function sumBudgetExecutionTotals(
  rows: Array<Pick<BudgetExecutionRow, 'planned_amount_eur' | 'actual_amount_eur'>>,
): { planned: number; actual: number; remaining: number; overspent: boolean } {
  const planned = rows.reduce((s, r) => s + Number(r.planned_amount_eur ?? 0), 0);
  const actual = rows.reduce((s, r) => s + Number(r.actual_amount_eur ?? 0), 0);
  const remaining = planned - actual;
  return { planned, actual, remaining, overspent: isBudgetOverspent(remaining) };
}

export function budgetExecutionOverspendCategories(
  rows: Array<Pick<BudgetExecutionRow, 'category_id' | 'category_name_ru' | 'remaining_amount_eur'>>,
): Array<{ category_id: string; category_name_ru: string; remaining_amount_eur: number }> {
  return rows
    .filter((r) => isBudgetOverspent(r.remaining_amount_eur))
    .map((r) => ({
      category_id: r.category_id,
      category_name_ru: r.category_name_ru,
      remaining_amount_eur: Number(r.remaining_amount_eur),
    }));
}

/**
 * Complex (MC) budget fact — excludes apartment-linked staff expenses (`property_id` set)
 * and rows under off-budget articles (e.g. client_expense).
 */
export function isComplexBudgetUkExpense(
  exp: { property_id?: number | null; budget_category_id?: string | null },
  categories?: Array<Pick<BudgetCategory, 'id' | 'code' | 'counts_in_complex_budget'>> | null,
): boolean {
  if (exp.property_id != null) return false;
  if (!categories || !exp.budget_category_id) return true;
  const cat = categories.find((c) => c.id === exp.budget_category_id);
  return !isClientExpenseCategory(cat);
}

/** Operational uk_expenses soft duplicate key (P1-UK). Opening path uses source_ref separately. */
export type UkExpenseDuplicateCandidate = {
  id?: number | null;
  expense_date: string;
  title: string;
  amount: number;
};

function normalizeExpenseTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeExpenseAmount(amount: number): number {
  return Math.round(Number(amount) * 100) / 100;
}

/**
 * Soft business-key match for manual expense inserts.
 * Does not enforce DB uniqueness — UI confirm only (hard unique = financial NEEDS_DECISION).
 */
export function findOperationalExpenseDuplicate(
  existing: UkExpenseDuplicateCandidate[],
  candidate: UkExpenseDuplicateCandidate,
): UkExpenseDuplicateCandidate | null {
  const date = (candidate.expense_date ?? '').trim();
  const title = normalizeExpenseTitle(candidate.title ?? '');
  const amount = normalizeExpenseAmount(candidate.amount);
  if (!date || !title || !(amount > 0)) return null;
  const hit = existing.find((row) => {
    if (candidate.id != null && row.id != null && Number(row.id) === Number(candidate.id)) {
      return false;
    }
    return (
      (row.expense_date ?? '').trim() === date &&
      normalizeExpenseTitle(row.title ?? '') === title &&
      normalizeExpenseAmount(Number(row.amount)) === amount
    );
  });
  return hit ?? null;
}
