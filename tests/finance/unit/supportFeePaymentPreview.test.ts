import { describe, expect, it } from 'vitest';
import { previewSupportFeePaymentAllocation } from '@/lib/supportFeePaymentPreview';
import { supportFeeTermsUnlockedClient } from '@/lib/supportFeeTerms';

describe('previewSupportFeePaymentAllocation year target', () => {
  const assessments = [
    { id: 'old', billing_year: 2026, remaining_due: 200, status: 'open' },
    { id: 'new', billing_year: 2027, remaining_due: 600, status: 'open' },
  ];

  it('FIFO without preferred year hits oldest first', () => {
    const p = previewSupportFeePaymentAllocation({ amount: 100, assessments });
    expect(p.lines).toEqual([
      expect.objectContaining({ assessmentId: 'old', billingYear: 2026, applied: 100 }),
    ]);
  });

  it('preferred year allocates only to that year; old debt untouched', () => {
    const p = previewSupportFeePaymentAllocation({
      amount: 100,
      assessments,
      preferredBillingYear: 2027,
    });
    expect(p.lines).toEqual([
      expect.objectContaining({ assessmentId: 'new', billingYear: 2027, applied: 100 }),
    ]);
    expect(p.overpaymentCreated).toBe(0);
    expect(p.expectedOutstanding).toBe(700); // 200 old + 500 new
  });

  it('preferred year excess becomes overpayment not old debt', () => {
    const p = previewSupportFeePaymentAllocation({
      amount: 700,
      assessments,
      preferredBillingYear: 2027,
    });
    expect(p.appliedToDebt).toBe(600);
    expect(p.overpaymentCreated).toBe(100);
    expect(p.expectedOutstanding).toBe(200);
  });
});

describe('supportFeeTermsUnlockedClient has no window clock', () => {
  it('unlocks only via explicit now argument', () => {
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T21:30:00.000Z')),
    ).toBe(false);
    expect(
      supportFeeTermsUnlockedClient(2028, new Date('2027-12-31T22:00:00.000Z')),
    ).toBe(true);
  });
});
