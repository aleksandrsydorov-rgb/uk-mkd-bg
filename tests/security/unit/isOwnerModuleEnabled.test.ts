import { describe, expect, it } from 'vitest';
import { isOwnerModuleEnabled } from '@/lib/utilities';

describe('isOwnerModuleEnabled', () => {
  it('only owner_and_staff shows owner cabinet surfaces', () => {
    expect(isOwnerModuleEnabled('owner_and_staff')).toBe(true);
    expect(isOwnerModuleEnabled('staff_only')).toBe(false);
    expect(isOwnerModuleEnabled('disabled')).toBe(false);
    expect(isOwnerModuleEnabled(null)).toBe(false);
  });
});