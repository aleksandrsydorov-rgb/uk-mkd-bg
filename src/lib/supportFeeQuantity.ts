/** Support-fee charge quantity: which apartment area the €/m²·year rate multiplies. */
export type SupportFeeQuantityBasis = 'gross_area' | 'ideal_parts_area';

export function normalizeSupportFeeQuantityBasis(value: unknown): SupportFeeQuantityBasis {
  return value === 'ideal_parts_area' ? 'ideal_parts_area' : 'gross_area';
}

export function isSupportFeeQuantityBasis(value: unknown): value is SupportFeeQuantityBasis {
  return value === 'gross_area' || value === 'ideal_parts_area';
}

/**
 * Ideal-parts area (м²) = object area − living area.
 * Same rules as property-book card (`idealPartsAreaFromBook`).
 */
export function idealPartsAreaSqm(
  areaSqm: number | null | undefined,
  livingAreaSqm: number | null | undefined,
): number | null {
  if (areaSqm == null || livingAreaSqm == null) return null;
  if (!Number.isFinite(areaSqm) || !Number.isFinite(livingAreaSqm)) return null;
  if (livingAreaSqm < 0 || areaSqm < 0 || livingAreaSqm > areaSqm + 1e-9) return null;
  return Math.round((areaSqm - livingAreaSqm) * 100) / 100;
}

export function supportFeeQuantitySqm(
  basis: SupportFeeQuantityBasis,
  areaSqm: number | null | undefined,
  livingAreaSqm: number | null | undefined,
): number | null {
  if (basis === 'ideal_parts_area') {
    return idealPartsAreaSqm(areaSqm, livingAreaSqm);
  }
  if (areaSqm == null || !Number.isFinite(areaSqm) || areaSqm < 0) return null;
  return Math.round(areaSqm * 1000) / 1000;
}
