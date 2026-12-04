import { describe, expect, it } from 'vitest';
import {
  buildHouseSummaryExcelRows,
  domainBalanceExcelMatrix,
  houseSummaryExcelMatrix,
} from '@/lib/reportExcelExport';
import type { UtilityBalance } from '@/lib/utilities';

const labels = {
  apartment: 'Апартамент',
  supportFee: 'Такса поддержки',
  capital: 'Капитальный ремонт',
  water: 'Вода',
  electricity: 'Электричество',
  debt: 'Долг',
  overpayment: 'Переплата',
  total: 'Итого',
  sheetName: 'Сводка по дому',
};

function bal(balance_eur: number): UtilityBalance {
  return {
    charged_eur: 0,
    paid_eur: 0,
    adjustments_debit_eur: 0,
    adjustments_credit_eur: 0,
    balance_eur,
  };
}

describe('house summary Excel export', () => {
  it('builds debt/overpayment matrix with TOTAL like the summary layout', () => {
    const capital = new Map<number, UtilityBalance>([[12, bal(34)]]);
    const water = new Map<number, UtilityBalance>([[12, bal(-23)]]);
    const electricity = new Map<number, UtilityBalance>([[12, bal(-12)]]);

    const rows = buildHouseSummaryExcelRows({
      apartments: [
        {
          id: 12,
          label: 'Апартамент 12 секция А',
          supportDebt: 12,
          supportOverpayment: 0,
        },
      ],
      capitalByProperty: capital,
      waterByProperty: water,
      electricityByProperty: electricity,
    });

    expect(rows).toEqual([
      {
        apartmentLabel: 'Апартамент 12 секция А',
        supportDebt: 12,
        supportOverpayment: 0,
        capitalDebt: 34,
        capitalOverpayment: 0,
        waterDebt: 0,
        waterOverpayment: 23,
        electricityDebt: 0,
        electricityOverpayment: 12,
      },
    ]);

    const matrix = houseSummaryExcelMatrix(rows, labels);
    expect(matrix[0]).toEqual([
      'Апартамент',
      'Такса поддержки',
      '',
      'Капитальный ремонт',
      '',
      'Вода',
      '',
      'Электричество',
      '',
    ]);
    expect(matrix[1]).toEqual([
      '',
      'Долг',
      'Переплата',
      'Долг',
      'Переплата',
      'Долг',
      'Переплата',
      'Долг',
      'Переплата',
    ]);
    expect(matrix[2]).toEqual(['Апартамент 12 секция А', 12, '', 34, '', '', 23, '', 12]);
    expect(matrix[3]).toEqual(['Итого', 12, 0, 34, 0, 0, 23, 0, 12]);
  });

  it('builds single-domain balance sheet like the support-fee layout', () => {
    const matrix = domainBalanceExcelMatrix(
      [
        {
          apartmentLabel: 'Апартамент №12 · Секция А · Блок 1',
          sectionBlock: 'А',
          owner: 'Иванов',
          phone: '+359',
          debt: 12,
          overpayment: 0,
        },
      ],
      {
        apartment: 'Апартамент',
        sectionBlock: 'Секция / блок',
        owner: 'Владелец',
        phone: 'Телефон',
        domain: 'Такса поддержки',
        debt: 'Долг',
        overpayment: 'Переплата',
        total: 'Итого',
        sheetName: 'Такса',
      },
    );
    expect(matrix[0]).toEqual([
      'Апартамент',
      'Секция / блок',
      'Владелец',
      'Телефон',
      'Такса поддержки',
      '',
    ]);
    expect(matrix[1]).toEqual(['', '', '', '', 'Долг', 'Переплата']);
    expect(matrix[2]).toEqual([
      'Апартамент №12 · Секция А · Блок 1',
      'А',
      'Иванов',
      '+359',
      12,
      '',
    ]);
    expect(matrix[3]).toEqual(['Итого', '', '', '', 12, 0]);
  });

  it('merges apartment header A1:A2 in summary and domain workbooks', async () => {
    const { buildHouseSummaryWorkbook, buildDomainBalanceWorkbook } = await import(
      '@/lib/reportExcelExport'
    );
    const summary = buildHouseSummaryWorkbook(
      [
        {
          apartmentLabel: 'Апартамент №1 · Секция А · Блок 1',
          supportDebt: 353.5,
          supportOverpayment: 0,
          capitalDebt: 0,
          capitalOverpayment: 0,
          waterDebt: 0,
          waterOverpayment: 0,
          electricityDebt: 0,
          electricityOverpayment: 0,
        },
      ],
      labels,
    );
    const summarySheet = summary.Sheets[labels.sheetName]!;
    expect(summarySheet['!merges']).toEqual(
      expect.arrayContaining([
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 0, c: 2 } },
      ]),
    );
    expect(summarySheet.A1?.s?.alignment?.horizontal).toBe('left');
    expect(summarySheet.B1?.s?.alignment?.horizontal).toBe('center');
    expect(summarySheet.B2?.s?.alignment?.horizontal).toBe('center');

    const domain = buildDomainBalanceWorkbook(
      [
        {
          apartmentLabel: 'Апартамент №1 · Секция А · Блок 1',
          sectionBlock: 'А / 1',
          owner: 'Test',
          phone: '',
          debt: 353.5,
          overpayment: 0,
        },
      ],
      {
        apartment: 'Апартамент',
        sectionBlock: 'Секция / блок',
        owner: 'Владелец',
        phone: 'Телефон',
        domain: 'Такса поддержки',
        debt: 'Долг',
        overpayment: 'Переплата',
        total: 'Итого',
        sheetName: 'Такса',
      },
    );
    const domainSheet = domain.Sheets['Такса']!;
    expect(domainSheet['!merges']).toEqual(
      expect.arrayContaining([
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 4 }, e: { r: 0, c: 5 } },
      ]),
    );
    expect(domainSheet.A1?.s?.alignment?.vertical).toBe('top');
    expect(domainSheet.E2?.s?.alignment?.horizontal).toBe('center');
  });

  it('builds flat apartment registry workbook with header and data rows', async () => {
    const { buildApartmentRegistryWorkbook } = await import('@/lib/reportExcelExport');
    const headers = ['Apt', 'Owner', 'Debt'];
    const book = buildApartmentRegistryWorkbook(
      headers,
      [['Апартамент 1', 'Иванов', 12.5]],
      'Реестр',
    );
    const sheet = book.Sheets['Реестр']!;
    expect(sheet.A1?.v).toBe('Apt');
    expect(sheet.B1?.v).toBe('Owner');
    expect(sheet.C1?.v).toBe('Debt');
    expect(sheet.A2?.v).toBe('Апартамент 1');
    expect(sheet.C2?.v).toBe(12.5);
    expect(sheet['!ref']).toBe('A1:C2');
  });
});
