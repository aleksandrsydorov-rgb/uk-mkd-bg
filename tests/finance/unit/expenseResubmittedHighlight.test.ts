import { describe, expect, it } from 'vitest';
import {
  EXPENSE_PENDING,
  EXPENSE_PUBLISHED,
  EXPENSE_RETURNED,
  isExpenseResubmitted,
} from '@/lib/expenses';

describe('isExpenseResubmitted', () => {
  it('is true only for pending expenses with resubmitted_at', () => {
    expect(
      isExpenseResubmitted({
        status: EXPENSE_PENDING,
        resubmitted_at: '2026-12-09T10:00:00Z',
      }),
    ).toBe(true);
  });

  it('is false while still returned or after publish', () => {
    expect(
      isExpenseResubmitted({
        status: EXPENSE_RETURNED,
        resubmitted_at: '2026-12-09T10:00:00Z',
      }),
    ).toBe(false);
    expect(
      isExpenseResubmitted({
        status: EXPENSE_PUBLISHED,
        resubmitted_at: '2026-12-09T10:00:00Z',
      }),
    ).toBe(false);
  });

  it('is false for first-time pending without resubmit stamp', () => {
    expect(
      isExpenseResubmitted({
        status: EXPENSE_PENDING,
        resubmitted_at: null,
      }),
    ).toBe(false);
  });
});
