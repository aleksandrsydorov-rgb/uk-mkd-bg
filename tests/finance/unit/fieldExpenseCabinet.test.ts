import { describe, expect, it } from 'vitest';
import {
  fieldExpenseRoleFromRequestCategory,
  normalizeFieldExpenseCabinetRole,
  ukExpenseBelongsToCabinet,
} from '@/lib/staffRoles';

describe('field expense cabinet scope', () => {
  it('maps request categories to cabinet roles', () => {
    expect(fieldExpenseRoleFromRequestCategory('озеленение')).toBe('садовник');
    expect(fieldExpenseRoleFromRequestCategory('сантехника')).toBe('инженер');
    expect(fieldExpenseRoleFromRequestCategory('уборка')).toBe('уборщик');
    expect(fieldExpenseRoleFromRequestCategory('unknown')).toBeNull();
  });

  it('keeps engineer expenses out of gardener cabinet', () => {
    expect(
      ukExpenseBelongsToCabinet({
        createdBy: 'a@x.com',
        createdAsRole: 'инженер',
        sessionEmail: 'a@x.com',
        cabinetRole: 'садовник',
        primaryFieldRole: 'садовник',
      }),
    ).toBe(false);

    expect(
      ukExpenseBelongsToCabinet({
        createdBy: 'a@x.com',
        createdAsRole: null,
        inferredRole: 'инженер',
        sessionEmail: 'a@x.com',
        cabinetRole: 'садовник',
        primaryFieldRole: 'садовник',
      }),
    ).toBe(false);
  });

  it('shows gardener expenses in gardener cabinet', () => {
    expect(
      ukExpenseBelongsToCabinet({
        createdBy: 'a@x.com',
        createdAsRole: 'садовник',
        sessionEmail: 'a@x.com',
        cabinetRole: 'садовник',
        primaryFieldRole: 'садовник',
      }),
    ).toBe(true);
  });

  it('normalizes only field expense cabinet roles', () => {
    expect(normalizeFieldExpenseCabinetRole('инженер')).toBe('инженер');
    expect(normalizeFieldExpenseCabinetRole('садовник')).toBe('садовник');
    expect(normalizeFieldExpenseCabinetRole('уборщик')).toBe('уборщик');
    expect(normalizeFieldExpenseCabinetRole('охрана')).toBeNull();
  });

  it('shows cleaner expenses in cleaner cabinet', () => {
    expect(
      ukExpenseBelongsToCabinet({
        createdBy: 'cleaner@x.com',
        createdAsRole: 'уборщик',
        sessionEmail: 'cleaner@x.com',
        cabinetRole: 'уборщик',
        primaryFieldRole: 'уборщик',
      }),
    ).toBe(true);

    expect(
      ukExpenseBelongsToCabinet({
        createdBy: 'cleaner@x.com',
        createdAsRole: 'уборщик',
        sessionEmail: 'cleaner@x.com',
        cabinetRole: 'инженер',
        primaryFieldRole: 'инженер',
      }),
    ).toBe(false);
  });
});

