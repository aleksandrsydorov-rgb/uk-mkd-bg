import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  idealPartsAreaSqm,
  normalizeSupportFeeQuantityBasis,
  supportFeeQuantitySqm,
} from '@/lib/supportFeeQuantity';
import { isSupportFeeTariffPrep, formatFirstRunTariffPrepSummary } from '@/lib/firstRun';

const MIG_SCHEMA = path.resolve(
  process.cwd(),
  'supabase/migrations/20261130355100_support_fee_quantity_basis.sql',
);
const MIG_PUBLISH = path.resolve(
  process.cwd(),
  'supabase/migrations/20261130355200_support_fee_quantity_basis_publish.sql',
);

describe('Support fee quantity_basis helpers', () => {
  it('normalizes unknown values to gross_area', () => {
    expect(normalizeSupportFeeQuantityBasis(undefined)).toBe('gross_area');
    expect(normalizeSupportFeeQuantityBasis('gross_area')).toBe('gross_area');
    expect(normalizeSupportFeeQuantityBasis('ideal_parts_area')).toBe('ideal_parts_area');
    expect(normalizeSupportFeeQuantityBasis('other')).toBe('gross_area');
  });

  it('computes ideal-parts area like the property book card', () => {
    expect(idealPartsAreaSqm(100, 70)).toBe(30);
    expect(idealPartsAreaSqm(80.55, 50.1)).toBe(30.45);
    expect(idealPartsAreaSqm(100, null)).toBeNull();
    expect(idealPartsAreaSqm(100, 120)).toBeNull();
  });

  it('selects quantity by basis', () => {
    expect(supportFeeQuantitySqm('gross_area', 85.1234, 40)).toBe(85.123);
    expect(supportFeeQuantitySqm('ideal_parts_area', 85.12, 40)).toBe(45.12);
  });

  it('accepts support fee prep without quantity_basis (legacy draft)', () => {
    expect(
      isSupportFeeTariffPrep({
        rate_natural: 12,
        rate_legal: 12,
        basis_type: 'general_meeting',
      }),
    ).toBe(true);
    expect(
      isSupportFeeTariffPrep({
        rate_natural: 45,
        rate_legal: 45,
        basis_type: 'general_meeting',
        quantity_basis: 'ideal_parts_area',
      }),
    ).toBe(true);
    expect(
      isSupportFeeTariffPrep({
        rate_natural: 45,
        rate_legal: 45,
        basis_type: 'general_meeting',
        quantity_basis: 'wrong',
      }),
    ).toBe(false);
  });

  it('summary mentions ideal-parts unit when selected', () => {
    const t = (k: string) => k;
    const text = formatFirstRunTariffPrepSummary(
      'support_fee',
      {
        support_fee: {
          rate_natural: 45,
          rate_legal: 45,
          basis_type: 'general_meeting',
          basis_reference: null,
          basis_date: null,
          basis_note: '',
          decision_id: null,
          quantity_basis: 'ideal_parts_area',
        },
      },
      t,
    );
    expect(text).toContain('admin.perIdealPartsSqmYear');
    expect(text).toContain('admin.tcQuantityBasisIdeal');
  });

  it('migration defines quantity helpers and publish arg', () => {
    const schema = readFileSync(MIG_SCHEMA, 'utf8');
    const publish = readFileSync(MIG_PUBLISH, 'utf8');
    expect(schema).toContain('support_fee_quantity_sqm');
    expect(schema).toContain('quantity_basis_snapshot');
    expect(schema).toContain('ideal_parts_area');
    expect(publish).toContain('p_quantity_basis');
    expect(publish).toContain('current_quantity_basis');
  });
});
