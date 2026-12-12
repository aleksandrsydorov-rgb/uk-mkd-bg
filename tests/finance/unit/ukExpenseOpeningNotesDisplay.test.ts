import { describe, expect, it } from 'vitest';
import {
  UK_EXPENSE_OPENING_NOTES_EN_BOILERPLATE,
  resolveUkExpenseOpeningNotesDisplay,
} from '@/lib/expenses';

describe('resolveUkExpenseOpeningNotesDisplay', () => {
  it('maps first-run English boilerplate to locale key', () => {
    expect(resolveUkExpenseOpeningNotesDisplay(UK_EXPENSE_OPENING_NOTES_EN_BOILERPLATE)).toEqual({
      kind: 'boilerplate',
    });
  });

  it('keeps custom notes', () => {
    expect(resolveUkExpenseOpeningNotesDisplay('Акт сверки №12')).toEqual({
      kind: 'custom',
      text: 'Акт сверки №12',
    });
  });

  it('treats empty as none', () => {
    expect(resolveUkExpenseOpeningNotesDisplay(null)).toEqual({ kind: 'none' });
    expect(resolveUkExpenseOpeningNotesDisplay('  ')).toEqual({ kind: 'none' });
  });
});
