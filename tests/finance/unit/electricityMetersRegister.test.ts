import { describe, expect, it } from 'vitest';
import {
  buildElectricityMeterRegisterRows,
  countElectricityMeterRegisterStats,
  filterElectricityMeterRegisterRows,
} from '@/lib/electricityMetersRegister';

describe('electricityMetersRegister', () => {
  const properties = [
    { id: 1, apartment_number: '10', section_code: 'Б', block_code: '1' },
    { id: 2, apartment_number: '2', section_code: 'A', block_code: '1' },
    { id: 3, apartment_number: '2', section_code: 'Б', block_code: '2' },
    { id: 4, apartment_number: '23', section_code: 'A', block_code: '1' },
  ];

  const meters = [
    {
      id: 'e-1',
      property_id: 1,
      meter_number: '00100',
      installed_at: '2020-01-01',
      retired_at: null,
    },
    {
      id: 'e-2a',
      property_id: 2,
      meter_number: '99',
      installed_at: '2019-06-01',
      retired_at: null,
    },
    {
      id: 'e-2b',
      property_id: 2,
      meter_number: '100',
      installed_at: '2021-01-01',
      retired_at: null,
    },
    {
      id: 'retired',
      property_id: 2,
      meter_number: 'old',
      installed_at: '2010-01-01',
      retired_at: '2019-05-01',
    },
  ];

  it('lists every property; empty row when none; multi-meter expands; keeps leading zeros', () => {
    const rows = buildElectricityMeterRegisterRows(meters, properties);
    expect(new Set(rows.map((r) => r.propertyId)).size).toBe(4);
    expect(rows.filter((r) => r.propertyId === 3)).toEqual([
      expect.objectContaining({
        meterId: null,
        meterNumber: '',
        installedAt: null,
        apartmentNumber: '2',
        sectionCode: 'Б',
        billingSubject: null,
        billingSubjectConfirmed: false,
      }),
    ]);
    expect(rows.find((r) => r.meterId === 'e-1')).toEqual(
      expect.objectContaining({
        billingSubject: 'natural',
        billingSubjectConfirmed: false,
      }),
    );
    expect(rows.filter((r) => r.propertyId === 2).map((r) => r.meterId)).toEqual(['e-2a', 'e-2b']);
    expect(rows.find((r) => r.meterId === 'e-1')?.meterNumber).toBe('00100');
    const stats = countElectricityMeterRegisterStats(rows);
    expect(stats.apartments).toBe(4);
    expect(stats.meters).toBe(3);
  });

  it('does not merge same apartment numbers across sections', () => {
    const rows = buildElectricityMeterRegisterRows(meters, properties);
    const apt2 = rows.filter((r) => r.apartmentNumber === '2');
    expect(new Set(apt2.map((r) => `${r.sectionCode}/${r.propertyId}`))).toEqual(
      new Set(['A/2', 'Б/3']),
    );
  });

  it('filters by section and query without inventing rows', () => {
    const rows = buildElectricityMeterRegisterRows(meters, properties);
    const filtered = filterElectricityMeterRegisterRows(rows, {
      query: '00100',
      section: 'Б',
      block: '',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.meterId).toBe('e-1');
  });
});
