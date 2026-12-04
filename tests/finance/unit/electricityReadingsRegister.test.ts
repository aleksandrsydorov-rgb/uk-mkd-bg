import { describe, expect, it } from 'vitest';
import {
  buildElectricityReadingRegisterRows,
  countElectricityReadingRegisterStats,
  electricitySubmitMeterAmbiguous,
  filterElectricityReadingRegisterRows,
} from '@/lib/electricityReadingsRegister';
import type { MeterReadingRow } from '@/lib/electricity';

describe('electricityReadingsRegister', () => {
  const properties = [
    { id: 1, apartment_number: '10', section_code: 'A', block_code: '1', owner_name: 'Ann' },
    { id: 2, apartment_number: '2', section_code: 'A', block_code: '1', owner_name: 'Bob' },
    { id: 3, apartment_number: '2', section_code: 'Б', block_code: '2', owner_name: 'Cat' },
  ];

  const meters = [
    { id: 'm1', property_id: 1, meter_number: '001', retired_at: null },
    { id: 'm2a', property_id: 2, meter_number: '10', retired_at: null },
    { id: 'm2b', property_id: 2, meter_number: '11', retired_at: null },
  ];

  const readings: MeterReadingRow[] = [
    {
      id: 1,
      property_id: 1,
      meter_type: 'electricity_day',
      value: 100,
      reading_date: '2026-01-10',
      submitted_by: 'a@x',
      idempotency_key: 'k1',
      electricity_meter_id: 'm1',
      created_at: '2026-01-10T10:00:00Z',
    },
    {
      id: 2,
      property_id: 1,
      meter_type: 'electricity_night',
      value: 40,
      reading_date: '2026-01-10',
      submitted_by: 'a@x',
      idempotency_key: 'k1',
      electricity_meter_id: 'm1',
      created_at: '2026-01-10T10:00:00Z',
    },
    {
      id: 3,
      property_id: 1,
      meter_type: 'electricity_day',
      value: 120,
      reading_date: '2026-02-10',
      submitted_by: 'b@x',
      idempotency_key: 'k2',
      electricity_meter_id: 'm1',
      created_at: '2026-02-10T10:00:00Z',
    },
    {
      id: 4,
      property_id: 1,
      meter_type: 'electricity_night',
      value: 50,
      reading_date: '2026-02-10',
      submitted_by: 'b@x',
      idempotency_key: 'k2',
      electricity_meter_id: 'm1',
      created_at: '2026-02-10T10:00:00Z',
    },
  ];

  it('lists every apartment; multi-meter expands; empty meter stays; day/night paired', () => {
    const rows = buildElectricityReadingRegisterRows(meters, readings, properties, '', '');
    expect(new Set(rows.map((r) => r.propertyId)).size).toBe(3);
    expect(rows.filter((r) => r.propertyId === 3)).toEqual([
      expect.objectContaining({ meterId: null, currentDay: null, currentNight: null }),
    ]);
    expect(rows.filter((r) => r.propertyId === 2)).toHaveLength(2);
    const m1 = rows.find((r) => r.meterId === 'm1');
    expect(m1?.currentDay).toBe(120);
    expect(m1?.currentNight).toBe(50);
    expect(m1?.previousDay).toBe(100);
    expect(m1?.previousNight).toBe(40);
    const stats = countElectricityReadingRegisterStats(rows);
    expect(stats.apartments).toBe(3);
    expect(stats.meters).toBe(3);
  });

  it('date range picks latest in range without inventing zeros', () => {
    const rows = buildElectricityReadingRegisterRows(
      meters,
      readings,
      properties,
      '2026-01-01',
      '2026-01-31',
    );
    const m1 = rows.find((r) => r.meterId === 'm1');
    expect(m1?.currentDay).toBe(100);
    expect(m1?.currentNight).toBe(40);
    expect(m1?.previousDay).toBeNull();
    expect(m1?.previousNight).toBeNull();
  });

  it('filters without collapsing sections', () => {
    const rows = buildElectricityReadingRegisterRows(meters, readings, properties);
    const filtered = filterElectricityReadingRegisterRows(rows, {
      query: '2',
      section: '',
      block: '',
      periodFrom: '',
      periodTo: '',
    });
    expect(new Set(filtered.map((r) => r.propertyId))).toEqual(new Set([2, 3]));
  });

  it('flags multi-meter submit as ambiguous for current API', () => {
    expect(electricitySubmitMeterAmbiguous([{ id: 'a' }, { id: 'b' }], '')).toBe(true);
    expect(electricitySubmitMeterAmbiguous([{ id: 'a' }, { id: 'b' }], 'a')).toBe(false);
    expect(electricitySubmitMeterAmbiguous([{ id: 'a' }], 'a')).toBe(false);
  });
});
