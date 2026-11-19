import { describe, expect, it } from 'vitest';
import {
  computeSupportFeeObligationBreakdown,
  supportFeeTermsUnlockedClient,
} from '@/lib/supportFeeTerms';

describe('supportFeeTermsUnlockedClient', () => {
  it('locks before 01 Jan Sofia of billing year', () => {
    // 2027-12-31 21:30Z = still 31 Dec 23:30 Sofia
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T21:30:00.000Z')),
    ).toBe(false);
  });

  it('unlocks at 01 Jan 00:00 Sofia', () => {
    // 2027-12-31 22:00Z = 01 Jan 00:00 Sofia
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T22:00:00.000Z')),
    ).toBe(true);
  });
});

describe('computeSupportFeeObligationBreakdown', () => {
  it('includes eligible standard discount in totals and amount due', () => {
    const b = computeSupportFeeObligationBreakdown({
      baseAmount: 600,
      policyDiscountPercent: 10,
      policyIncreasePercent: 10,
      individualDiscountPercent: 0,
      surchargeMode: 'policy',
      surchargeAmountApplied: null,
      earlyDiscountApplied: null,
      paidTowardAssessment: 200,
      remainingDue: 400,
      earlyAmount: 540,
      inStandardEarlyWindow: true,
    });
    expect(b.discountBasis).toBe('policy_eligible');
    expect(b.discountAmount).toBe(60);
    expect(b.obligation).toBe(540);
    expect(b.amountNeededForEarly).toBe(340);
    expect(b.amountDue).toBe(340);
  });

  it('individual replaces policy and does not stack', () => {
    const b = computeSupportFeeObligationBreakdown({
      baseAmount: 600,
      policyDiscountPercent: 10,
      policyIncreasePercent: 10,
      individualDiscountPercent: 5,
      surchargeMode: 'policy',
      surchargeAmountApplied: 60,
      earlyDiscountApplied: null,
      paidTowardAssessment: 0,
      remainingDue: 630,
      earlyAmount: 540,
      inStandardEarlyWindow: false,
    });
    expect(b.discountBasis).toBe('individual');
    expect(b.discountAmount).toBe(30);
    expect(b.surchargeAmount).toBe(60);
    expect(b.obligation).toBe(630);
  });

  it('waive clears surcharge display amount', () => {
    const b = computeSupportFeeObligationBreakdown({
      baseAmount: 600,
      policyDiscountPercent: 0,
      policyIncreasePercent: 10,
      individualDiscountPercent: 0,
      surchargeMode: 'waive',
      surchargeAmountApplied: 60,
      earlyDiscountApplied: null,
      paidTowardAssessment: 0,
      remainingDue: 600,
      earlyAmount: 600,
      inStandardEarlyWindow: false,
    });
    expect(b.surchargeBasis).toBe('waived');
    expect(b.surchargeAmount).toBe(0);
    expect(b.obligation).toBe(600);
  });
});
