import { describe, expect, it } from 'vitest';
import {
  computeSupportFeeObligationBreakdown,
  decodeSupportFeeAdminTerms,
  encodeSupportFeeAdminTerms,
  supportFeeIsPreBillingYearStart,
  supportFeeTermsUnlockedClient,
} from '@/lib/supportFeeTerms';

describe('supportFeeTermsUnlockedClient', () => {
  it('is always unlocked (policy/admin editable before year start)', () => {
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T21:30:00.000Z')),
    ).toBe(true);
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T22:00:00.000Z')),
    ).toBe(true);
  });
});

describe('supportFeeIsPreBillingYearStart', () => {
  it('is true before 01 Jan Sofia of billing year', () => {
    // 2027-12-31 21:30Z = still 31 Dec 23:30 Sofia
    expect(
      supportFeeIsPreBillingYearStart(2028, new Date('2027-12-31T21:30:00.000Z')),
    ).toBe(true);
  });

  it('is false from 01 Jan 00:00 Sofia', () => {
    // 2027-12-31 22:00Z = 01 Jan 00:00 Sofia
    expect(
      supportFeeIsPreBillingYearStart(2028, new Date('2027-12-31T22:00:00.000Z')),
    ).toBe(false);
  });
});

describe('encode/decodeSupportFeeAdminTerms', () => {
  it('maps policy and clears admin percents', () => {
    expect(
      encodeSupportFeeAdminTerms({ mode: 'policy', adjustment: 'discount', percent: 10 }),
    ).toEqual({
      surchargeMode: 'policy',
      individualDiscountPercent: 0,
      individualSurchargePercent: 0,
    });
  });

  it('encodes admin discount xor surcharge', () => {
    expect(
      encodeSupportFeeAdminTerms({ mode: 'admin', adjustment: 'discount', percent: 5 }),
    ).toEqual({
      surchargeMode: 'admin',
      individualDiscountPercent: 5,
      individualSurchargePercent: 0,
    });
    expect(
      encodeSupportFeeAdminTerms({ mode: 'admin', adjustment: 'surcharge', percent: 10 }),
    ).toEqual({
      surchargeMode: 'admin',
      individualDiscountPercent: 0,
      individualSurchargePercent: 10,
    });
  });

  it('decodes legacy waive as admin none', () => {
    expect(
      decodeSupportFeeAdminTerms({
        surchargeMode: 'waive',
        individualDiscountPercent: 0,
        individualSurchargePercent: 0,
      }),
    ).toEqual({ mode: 'admin', adjustment: 'none', percent: 0 });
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

  it('individual discount replaces policy early and can keep applied policy late display', () => {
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

  it('admin mode blocks policy surcharge display', () => {
    const b = computeSupportFeeObligationBreakdown({
      baseAmount: 600,
      policyDiscountPercent: 0,
      policyIncreasePercent: 10,
      individualDiscountPercent: 0,
      surchargeMode: 'admin',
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

  it('admin individual surcharge applies outside policy', () => {
    const b = computeSupportFeeObligationBreakdown({
      baseAmount: 600,
      policyDiscountPercent: 10,
      policyIncreasePercent: 10,
      individualDiscountPercent: 0,
      individualSurchargePercent: 5,
      surchargeMode: 'admin',
      surchargeAmountApplied: null,
      earlyDiscountApplied: null,
      paidTowardAssessment: 0,
      remainingDue: 630,
      earlyAmount: 540,
      inStandardEarlyWindow: true,
    });
    expect(b.discountBasis).toBe('none');
    expect(b.surchargeBasis).toBe('individual');
    expect(b.surchargeAmount).toBe(30);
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
