import { sofiaYearStartLabel } from '@/lib/supportFeeAnnual';

/** Stored surcharge_mode: policy | admin (legacy waive maps to admin). */
export type SupportFeeSurchargeMode = 'policy' | 'waive' | 'admin';
export type SupportFeeTermsMode = 'policy' | 'admin';
export type SupportFeeAdminAdjustment = 'none' | 'discount' | 'surcharge';
export type SupportFeeIndividualDiscountPct = 0 | 5 | 10;
export type SupportFeeIndividualSurchargePct = 0 | 5 | 10;
export type SupportFeeAdminPercent = 5 | 10;

/** Billing year start (01 Jan) in Europe/Sofia — display helper. */
export function supportFeeTermsUnlockLabel(billingYear: number): string {
  return sofiaYearStartLabel(billingYear);
}

/**
 * Client preview of unlock. Server re-checks with support_fee_clock_now /
 * support_fee_year_start — do not trust this alone.
 * Pass `now` from tests/mocks; never read window/URL/localStorage clocks.
 */
export function supportFeeTermsUnlockedClient(
  billingYear: number,
  now: Date = new Date(),
): boolean {
  // Approximate: compare Sofia calendar date to Jan 1 billingYear.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return false;
  if (y > billingYear) return true;
  if (y < billingYear) return false;
  return m > 1 || (m === 1 && d >= 1);
}

export function normalizeSupportFeeTermsMode(
  surchargeMode: string | null | undefined,
): SupportFeeTermsMode {
  const m = String(surchargeMode ?? 'policy').trim().toLowerCase();
  return m === 'admin' || m === 'waive' ? 'admin' : 'policy';
}

export function decodeSupportFeeAdminTerms(input: {
  surchargeMode?: string | null;
  individualDiscountPercent?: number | null;
  individualSurchargePercent?: number | null;
}): {
  mode: SupportFeeTermsMode;
  adjustment: SupportFeeAdminAdjustment;
  percent: SupportFeeAdminPercent | 0;
} {
  const mode = normalizeSupportFeeTermsMode(input.surchargeMode);
  const disc = Number(input.individualDiscountPercent) || 0;
  const sur = Number(input.individualSurchargePercent) || 0;
  if (mode === 'policy') {
    return { mode: 'policy', adjustment: 'none', percent: 0 };
  }
  if (disc === 5 || disc === 10) {
    return { mode: 'admin', adjustment: 'discount', percent: disc };
  }
  if (sur === 5 || sur === 10) {
    return { mode: 'admin', adjustment: 'surcharge', percent: sur };
  }
  return { mode: 'admin', adjustment: 'none', percent: 0 };
}

export function encodeSupportFeeAdminTerms(input: {
  mode: SupportFeeTermsMode;
  adjustment: SupportFeeAdminAdjustment;
  percent: SupportFeeAdminPercent | 0;
}): {
  surchargeMode: 'policy' | 'admin';
  individualDiscountPercent: SupportFeeIndividualDiscountPct;
  individualSurchargePercent: SupportFeeIndividualSurchargePct;
} {
  if (input.mode === 'policy') {
    return {
      surchargeMode: 'policy',
      individualDiscountPercent: 0,
      individualSurchargePercent: 0,
    };
  }
  const pct = input.percent === 5 || input.percent === 10 ? input.percent : 0;
  if (input.adjustment === 'discount' && pct > 0) {
    return {
      surchargeMode: 'admin',
      individualDiscountPercent: pct,
      individualSurchargePercent: 0,
    };
  }
  if (input.adjustment === 'surcharge' && pct > 0) {
    return {
      surchargeMode: 'admin',
      individualDiscountPercent: 0,
      individualSurchargePercent: pct,
    };
  }
  return {
    surchargeMode: 'admin',
    individualDiscountPercent: 0,
    individualSurchargePercent: 0,
  };
}

export function computeSupportFeeObligationBreakdown(input: {
  baseAmount: number;
  policyDiscountPercent: number;
  policyIncreasePercent: number;
  individualDiscountPercent: number;
  individualSurchargePercent?: number;
  surchargeMode: SupportFeeSurchargeMode;
  surchargeAmountApplied: number | null;
  earlyDiscountApplied: number | null;
  paidTowardAssessment: number;
  remainingDue: number;
  earlyAmount: number | null;
  inStandardEarlyWindow: boolean;
}): {
  base: number;
  discountBasis: 'none' | 'policy_preview' | 'policy_eligible' | 'policy_applied' | 'individual';
  discountPercent: number;
  discountAmount: number;
  surchargeBasis: 'none' | 'policy_preview' | 'policy_eligible' | 'applied' | 'waived' | 'individual';
  surchargePercent: number;
  surchargeAmount: number;
  obligation: number;
  paid: number;
  remaining: number;
  amountDue: number;
  amountNeededForEarly: number | null;
} {
  const base = round2(input.baseAmount);
  const paid = round2(Math.max(0, input.paidTowardAssessment));
  const ind = Number(input.individualDiscountPercent) || 0;
  const indSur = Number(input.individualSurchargePercent) || 0;
  const mode = normalizeSupportFeeTermsMode(input.surchargeMode);
  const adminActive = mode === 'admin';

  let discountBasis: 'none' | 'policy_preview' | 'policy_eligible' | 'policy_applied' | 'individual' =
    'none';
  let discountPercent = 0;
  let discountAmount = 0;

  if (ind > 0) {
    discountBasis = 'individual';
    discountPercent = ind;
    discountAmount = round2((base * ind) / 100);
  } else if (!adminActive && input.earlyDiscountApplied != null && input.earlyDiscountApplied > 0) {
    discountBasis = 'policy_applied';
    discountPercent = Number(input.policyDiscountPercent) || 0;
    discountAmount = round2(input.earlyDiscountApplied);
  } else if (
    !adminActive &&
    input.inStandardEarlyWindow &&
    (Number(input.policyDiscountPercent) || 0) > 0
  ) {
    discountBasis = 'policy_eligible';
    discountPercent = Number(input.policyDiscountPercent) || 0;
    discountAmount = round2((base * discountPercent) / 100);
  }

  let surchargeBasis: 'none' | 'policy_preview' | 'policy_eligible' | 'applied' | 'waived' | 'individual' =
    'none';
  let surchargePercent = Number(input.policyIncreasePercent) || 0;
  let surchargeAmount = 0;

  if (indSur > 0) {
    surchargeBasis = 'individual';
    surchargePercent = indSur;
    surchargeAmount = round2((base * indSur) / 100);
  } else if (adminActive || input.surchargeMode === 'waive') {
    surchargeBasis = 'waived';
    surchargeAmount = 0;
  } else if (input.surchargeAmountApplied != null && input.surchargeAmountApplied > 0) {
    surchargeBasis = 'applied';
    surchargeAmount = round2(input.surchargeAmountApplied);
  }

  // Display totals always include eligible discount (form is not a ledger write).
  const obligation = round2(base + surchargeAmount - discountAmount);
  const amountNeededForEarly =
    (discountBasis === 'policy_eligible' || (discountBasis as string) === 'policy_preview') &&
    input.earlyAmount != null
      ? round2(Math.max(0, Number(input.earlyAmount) - paid))
      : null;
  const amountDue =
    amountNeededForEarly != null
      ? amountNeededForEarly
      : round2(Math.max(0, input.remainingDue));

  return {
    base,
    discountBasis,
    discountPercent,
    discountAmount,
    surchargeBasis,
    surchargePercent,
    surchargeAmount,
    obligation,
    paid,
    remaining: amountDue,
    amountDue,
    amountNeededForEarly,
  };
}

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
