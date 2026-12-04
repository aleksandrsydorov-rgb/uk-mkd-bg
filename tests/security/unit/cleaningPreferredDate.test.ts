import { describe, expect, it } from 'vitest';
import {
  cleaningMinPreferredDate,
  isCleaningPreferredDateInPast,
} from '@/lib/cleaning';

describe('cleaning preferred date helpers', () => {
  it('formats Sofia calendar day as YYYY-MM-DD', () => {
    expect(cleaningMinPreferredDate(new Date('2026-12-03T21:00:00+02:00'))).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
  });

  it('rejects dates strictly before today', () => {
    const now = new Date('2026-12-03T12:00:00+02:00');
    const today = cleaningMinPreferredDate(now);
    expect(isCleaningPreferredDateInPast('2026-11-12', now)).toBe(true);
    expect(isCleaningPreferredDateInPast(today, now)).toBe(false);
    expect(isCleaningPreferredDateInPast('', now)).toBe(false);
    expect(isCleaningPreferredDateInPast(null, now)).toBe(false);
  });
});
