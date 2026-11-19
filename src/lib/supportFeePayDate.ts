/** Support-fee payment receipt date window (Europe/Sofia calendar). */

export const SUPPORT_FEE_PAY_EFFECTIVE_MAX_DAYS_BACK = 3;

export function sofiaCalendarYmd(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** Add/subtract calendar days on a YYYY-MM-DD string (no TZ shift). */
export function shiftYmd(ymd: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function supportFeePayEffectiveDateBounds(now: Date = new Date()): {
  today: string;
  min: string;
  max: string;
} {
  const today = sofiaCalendarYmd(now);
  return {
    today,
    min: shiftYmd(today, -SUPPORT_FEE_PAY_EFFECTIVE_MAX_DAYS_BACK),
    max: today,
  };
}

export function isSupportFeePayEffectiveDateAllowed(
  ymd: string,
  now: Date = new Date(),
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const { min, max } = supportFeePayEffectiveDateBounds(now);
  return ymd >= min && ymd <= max;
}

/** Noon Sofia (+02/+03 approx via fixed offset is avoided — use midday UTC+2 label). */
export function supportFeePayEffectiveAtIso(ymd: string): string {
  // Store as Sofia local noon via fixed offset; server validates calendar date in Sofia.
  return `${ymd}T12:00:00+02:00`;
}
