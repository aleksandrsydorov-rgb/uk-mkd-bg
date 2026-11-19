import { sofiaYearStartLabel } from '@/lib/supportFeeAnnual';

export type SupportFeeSurchargeMode = 'policy' | 'waive';
export type SupportFeeIndividualDiscountPct = 0 | 5 | 10;

/** Billing year start (01 Jan) in Europe/Sofia — display helper. */
export function supportFeeTermsUnlockLabel(billingYear: number): string {
  return sofiaYearStartLabel(billingYear);
}

/**
 * Client preview of unlock. Server re-checks with support_fee_clock_now /
 * support_fee_year_start — do not trust this alone.
 *
 * Optional window.__SF_TERMS_TEST_NOW__ (ISO string) is a Playwright-only
 * preview hook; it does not unlock RPCs or change server clock.
 */
export function supportFeeTermsUnlockedClient(
  billingYear: number,
  now: Date = new Date(),
): boolean {
  let clock = now;
  if (typeof window !== 'undefined') {
    const injected = (window as unknown as { __SF_TERMS_TEST_NOW__?: string }).__SF_TERMS_TEST_NOW__;
    if (injected) {
      const parsed = new Date(injected);
      if (!Number.isNaN(parsed.getTime())) clock = parsed;
    }
  }
  // Approximate: compare Sofia calendar date to Jan 1 billingYear.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(clock);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return false;
  if (y > billingYear) return true;
  if (y < billingYear) return false;
  return m > 1 || (m === 1 && d >= 1);
}

export function computeSupportFeeObligationBreakdown(input: {
  baseAmount: number;
  policyDiscountPercent: number;
  policyIncreasePercent: number;
  individualDiscountPercent: number;
  surchargeMode: SupportFeeSurchargeMode;
  surchargeAmountApplied: number | null;
  earlyDiscountApplied: number | null;
  paidTowardAssessment: number;
  remainingDue: number;
  earlyAmount: number | null;
  inStandardEarlyWindow: boolean;
}): {
  base: number;
  discountBasis: 'none' | 'policy_preview' | 'policy_applied' | 'individual';
  discountPercent: number;
  discountAmount: number;
  surchargeBasis: 'none' | 'policy_preview' | 'applied' | 'waived';
  surchargePercent: number;
  surchargeAmount: number;
  obligation: number;
  paid: number;
  remaining: number;
  amountNeededForEarly: number | null;
} {
  const base = round2(input.baseAmount);
  const paid = round2(Math.max(0, input.paidTowardAssessment));
  const ind = Number(input.individualDiscountPercent) || 0;

  let discountBasis: 'none' | 'policy_preview' | 'policy_applied' | 'individual' = 'none';
  let discountPercent = 0;
  let discountAmount = 0;

  if (ind > 0) {
    discountBasis = 'individual';
    discountPercent = ind;
    discountAmount = round2((base * ind) / 100);
  } else if (input.earlyDiscountApplied != null && input.earlyDiscountApplied > 0) {
    discountBasis = 'policy_applied';
    discountPercent = Number(input.policyDiscountPercent) || 0;
    discountAmount = round2(input.earlyDiscountApplied);
  } else if (input.inStandardEarlyWindow && (Number(input.policyDiscountPercent) || 0) > 0) {
    discountBasis = 'policy_preview';
    discountPercent = Number(input.policyDiscountPercent) || 0;
    discountAmount = round2((base * discountPercent) / 100);
  }

  let surchargeBasis: 'none' | 'policy_preview' | 'applied' | 'waived' = 'none';
  let surchargePercent = Number(input.policyIncreasePercent) || 0;
  let surchargeAmount = 0;

  if (input.surchargeMode === 'waive') {
    surchargeBasis = 'waived';
    surchargePercent = surchargePercent;
    surchargeAmount = 0;
  } else if (input.surchargeAmountApplied != null && input.surchargeAmountApplied > 0) {
    surchargeBasis = 'applied';
    surchargeAmount = round2(input.surchargeAmountApplied);
  }

  const obligation = round2(base + surchargeAmount - (discountBasis === 'policy_preview' ? 0 : discountAmount));
  // Preview discount does not reduce obligation until applied; show needed-to-pay for early.
  const amountNeededForEarly =
    discountBasis === 'policy_preview' && input.earlyAmount != null
      ? round2(Math.max(0, Number(input.earlyAmount) - paid))
      : null;

  return {
    base,
    discountBasis,
    discountPercent,
    discountAmount,
    surchargeBasis,
    surchargePercent,
    surchargeAmount,
    obligation: discountBasis === 'policy_preview' ? base + surchargeAmount : obligation,
    paid,
    remaining: round2(Math.max(0, input.remainingDue)),
    amountNeededForEarly,
  };
}

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
