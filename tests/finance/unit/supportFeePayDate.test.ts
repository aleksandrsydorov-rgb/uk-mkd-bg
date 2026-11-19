import { describe, expect, it } from 'vitest';
import {
  isSupportFeePayEffectiveDateAllowed,
  shiftYmd,
  sofiaCalendarYmd,
  supportFeePayEffectiveDateBounds,
} from '@/lib/supportFeePayDate';

describe('supportFeePayDate', () => {
  it('bounds are today and today-3 in Sofia', () => {
    // 19 Nov 2026 10:00 Sofia = 08:00Z
    const now = new Date('2026-11-19T08:00:00.000Z');
    const b = supportFeePayEffectiveDateBounds(now);
    expect(b.today).toBe('2026-11-19');
    expect(b.min).toBe('2026-11-16');
    expect(b.max).toBe('2026-11-19');
  });

  it('allows today and today-3; rejects today-4 and tomorrow', () => {
    const now = new Date('2026-11-19T08:00:00.000Z');
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-19', now)).toBe(true);
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-16', now)).toBe(true);
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-15', now)).toBe(false);
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-20', now)).toBe(false);
  });

  it('crosses month boundary', () => {
    const now = new Date('2026-12-01T10:00:00.000Z'); // 12:00 Sofia
    const b = supportFeePayEffectiveDateBounds(now);
    expect(b.today).toBe('2026-12-01');
    expect(b.min).toBe('2026-11-28');
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-28', now)).toBe(true);
    expect(isSupportFeePayEffectiveDateAllowed('2026-11-27', now)).toBe(false);
  });

  it('Sofia midnight: still previous calendar day before 22:00Z in winter', () => {
    // 31 Dec 2026 21:30Z = 23:30 Sofia same day
    expect(sofiaCalendarYmd(new Date('2026-12-31T21:30:00.000Z'))).toBe('2026-12-31');
    // 31 Dec 2026 22:00Z = 01 Jan 00:00 Sofia
    expect(sofiaCalendarYmd(new Date('2026-12-31T22:00:00.000Z'))).toBe('2027-01-01');
  });

  it('shiftYmd handles year wrap', () => {
    expect(shiftYmd('2027-01-01', -3)).toBe('2026-12-29');
  });
});
