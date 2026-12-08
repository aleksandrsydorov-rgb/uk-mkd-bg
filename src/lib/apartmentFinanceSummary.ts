/**
 * Apartment card Finance tab — read-only per-module debt/overpay cells.
 * Uses existing module sources only; never invents a combined total.
 */

import {
  outstandingFromUtilityBalance,
  overpaymentFromUtilityBalance,
} from '@/lib/financeReporting';
import type { UtilityBalance } from '@/lib/utilities';
import { emptyBalance } from '@/lib/utilities';

export type ApartmentFinanceMoneyCell =
  | { status: 'missing' }
  | { status: 'value'; amount: number };

export type ApartmentFinanceSectionKey =
  | 'support_fee'
  | 'capital'
  | 'water'
  | 'electricity'
  | 'internet';

/** Admin shell `section=` for deep-link to that module's apartment history. */
export type ApartmentFinanceAdminSection =
  | 'такса'
  | 'капремонт'
  | 'вода'
  | 'электроэнергия'
  | 'интернет';

export function adminSectionForFinanceKey(
  key: ApartmentFinanceSectionKey,
): ApartmentFinanceAdminSection {
  switch (key) {
    case 'support_fee':
      return 'такса';
    case 'capital':
      return 'капремонт';
    case 'water':
      return 'вода';
    case 'electricity':
      return 'электроэнергия';
    case 'internet':
      return 'интернет';
  }
}

export type ApartmentFinanceSectionRow = {
  key: ApartmentFinanceSectionKey;
  debt: ApartmentFinanceMoneyCell;
  overpay: ApartmentFinanceMoneyCell;
  /** Short source note for reports / debug. */
  source: string;
};

function roundMoney(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** True when the ledger has any movement for this apartment. */
export function utilityBalanceHasActivity(balance: UtilityBalance | null | undefined): boolean {
  if (!balance) return false;
  const parts = [
    balance.charged_eur,
    balance.paid_eur,
    balance.adjustments_debit_eur,
    balance.adjustments_credit_eur,
  ];
  return parts.some((v) => Math.abs(Number(v) || 0) > 0);
}

/**
 * Map ledger balance → debt/overpay cells.
 * No ledger activity → missing ("—"), not a fabricated 0,00.
 * With activity, real zeros stay 0,00 €.
 */
export function moneyCellsFromUtilityBalance(
  balance: UtilityBalance | null | undefined,
  opts?: { loaded: boolean; source: string },
): Pick<ApartmentFinanceSectionRow, 'debt' | 'overpay' | 'source'> {
  const source = opts?.source ?? 'get_*_balance';
  if (!opts?.loaded || !balance) {
    return {
      debt: { status: 'missing' },
      overpay: { status: 'missing' },
      source,
    };
  }
  if (!utilityBalanceHasActivity(balance)) {
    return {
      debt: { status: 'missing' },
      overpay: { status: 'missing' },
      source,
    };
  }
  return {
    debt: { status: 'value', amount: outstandingFromUtilityBalance(balance) },
    overpay: { status: 'value', amount: overpaymentFromUtilityBalance(balance) },
    source,
  };
}

export function parseUtilityBalanceRpcRow(raw: unknown): UtilityBalance | null {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const bal: UtilityBalance = {
    charged_eur: Number(r.charged_eur ?? 0),
    paid_eur: Number(r.paid_eur ?? 0),
    adjustments_debit_eur: Number(r.adjustments_debit_eur ?? 0),
    adjustments_credit_eur: Number(r.adjustments_credit_eur ?? 0),
    balance_eur: Number(r.balance_eur ?? 0),
  };
  if (!Number.isFinite(bal.balance_eur)) return null;
  // Prefer explicit electricity debt/overpayment when present.
  if (r.debt_eur != null || r.overpayment_eur != null) {
    const debt = Math.max(0, roundMoney(Number(r.debt_eur ?? 0)));
    const over = Math.max(0, roundMoney(Number(r.overpayment_eur ?? 0)));
    bal.balance_eur = roundMoney(debt - over);
  }
  return bal;
}

export function supportFeeMoneyCells(input: {
  outstanding: number;
  overpayment: number;
}): Pick<ApartmentFinanceSectionRow, 'debt' | 'overpay' | 'source'> {
  return {
    debt: { status: 'value', amount: roundMoney(input.outstanding) },
    overpay: { status: 'value', amount: roundMoney(input.overpayment) },
    source: 'support_fee_assessments.remaining_due + properties.overpayment',
  };
}

export function emptyUtilityBalance(): UtilityBalance {
  return emptyBalance();
}

/**
 * Amount tone for apartment utility tabs (Water / Electricity / Internet).
 * Debt > 0 → danger; overpay > 0 → success; 0,00 and "—" stay neutral.
 * Labels and current balance stay uncolored by the caller.
 */
export function apartmentUtilityMoneyAmountClass(
  cell: ApartmentFinanceMoneyCell,
  kind: 'debt' | 'overpay',
): string {
  if (cell.status !== 'value') return 'text-foreground';
  if (kind === 'debt' && cell.amount > 0) return 'text-danger';
  if (kind === 'overpay' && cell.amount > 0) return 'text-success';
  return 'text-foreground';
}
