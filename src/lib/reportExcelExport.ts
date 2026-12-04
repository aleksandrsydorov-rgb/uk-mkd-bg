/**
 * Admin report Excel export (browser).
 * SheetJS community ignores cell styles — use xlsx-js-style for alignment + merges.
 */

import * as XLSX from 'xlsx-js-style';
import {
  overpaymentFromUtilityBalance,
  outstandingFromUtilityBalance,
} from '@/lib/financeReporting';
import { downloadImportTemplateBuffer } from '@/lib/importTemplates/workbook';
import type { UtilityBalance } from '@/lib/utilities';

export type HouseSummaryExcelLabels = {
  apartment: string;
  supportFee: string;
  capital: string;
  water: string;
  electricity: string;
  debt: string;
  overpayment: string;
  total: string;
  sheetName: string;
};

export type HouseSummaryExcelRow = {
  apartmentLabel: string;
  supportDebt: number;
  supportOverpayment: number;
  capitalDebt: number;
  capitalOverpayment: number;
  waterDebt: number;
  waterOverpayment: number;
  electricityDebt: number;
  electricityOverpayment: number;
};

type CellStyle = {
  alignment?: {
    horizontal?: 'left' | 'center' | 'right';
    vertical?: 'top' | 'center' | 'bottom';
    wrapText?: boolean;
  };
  numFmt?: string;
  font?: { bold?: boolean };
};

const STYLE_APT_HEADER: CellStyle = {
  alignment: { horizontal: 'left', vertical: 'top', wrapText: true },
  font: { bold: true },
};
const STYLE_CENTER: CellStyle = {
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
};
const STYLE_CENTER_BOLD: CellStyle = {
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  font: { bold: true },
};
const STYLE_APT_BODY: CellStyle = {
  alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
};
const STYLE_NUM: CellStyle = {
  alignment: { horizontal: 'center', vertical: 'center' },
  numFmt: '0.##',
};
const STYLE_NUM_BOLD: CellStyle = {
  alignment: { horizontal: 'center', vertical: 'center' },
  numFmt: '0.##',
  font: { bold: true },
};

function roundMoney(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Empty cell when amount is zero (matches the hand-made summary layout). */
function cellAmount(n: number): number | '' {
  const v = roundMoney(n);
  return v === 0 ? '' : v;
}

function setCell(
  sheet: XLSX.WorkSheet,
  r: number,
  c: number,
  value: string | number,
  style: CellStyle,
) {
  const addr = XLSX.utils.encode_cell({ r, c });
  if (value === '') {
    sheet[addr] = { t: 's', v: '', s: style };
    return;
  }
  if (typeof value === 'number') {
    sheet[addr] = { t: 'n', v: value, z: style.numFmt ?? '0.##', s: style };
    return;
  }
  sheet[addr] = { t: 's', v: value, s: style };
}

export function buildHouseSummaryExcelRows(input: {
  apartments: Array<{
    id: number;
    label: string;
    supportDebt: number;
    supportOverpayment: number;
  }>;
  capitalByProperty: Map<number, UtilityBalance> | null;
  waterByProperty: Map<number, UtilityBalance> | null;
  electricityByProperty: Map<number, UtilityBalance> | null;
}): HouseSummaryExcelRow[] {
  return input.apartments.map((apt) => {
    const capital = input.capitalByProperty?.get(apt.id);
    const water = input.waterByProperty?.get(apt.id);
    const electricity = input.electricityByProperty?.get(apt.id);
    return {
      apartmentLabel: apt.label,
      supportDebt: roundMoney(apt.supportDebt),
      supportOverpayment: roundMoney(apt.supportOverpayment),
      capitalDebt: input.capitalByProperty
        ? outstandingFromUtilityBalance(capital)
        : 0,
      capitalOverpayment: input.capitalByProperty
        ? overpaymentFromUtilityBalance(capital)
        : 0,
      waterDebt: input.waterByProperty ? outstandingFromUtilityBalance(water) : 0,
      waterOverpayment: input.waterByProperty
        ? overpaymentFromUtilityBalance(water)
        : 0,
      electricityDebt: input.electricityByProperty
        ? outstandingFromUtilityBalance(electricity)
        : 0,
      electricityOverpayment: input.electricityByProperty
        ? overpaymentFromUtilityBalance(electricity)
        : 0,
    };
  });
}

export function houseSummaryExcelMatrix(
  rows: HouseSummaryExcelRow[],
  labels: HouseSummaryExcelLabels,
): (string | number)[][] {
  const headerTop: (string | number)[] = [
    labels.apartment,
    labels.supportFee,
    '',
    labels.capital,
    '',
    labels.water,
    '',
    labels.electricity,
    '',
  ];
  const headerSub: (string | number)[] = [
    '',
    labels.debt,
    labels.overpayment,
    labels.debt,
    labels.overpayment,
    labels.debt,
    labels.overpayment,
    labels.debt,
    labels.overpayment,
  ];

  const body = rows.map((r) => [
    r.apartmentLabel,
    cellAmount(r.supportDebt),
    cellAmount(r.supportOverpayment),
    cellAmount(r.capitalDebt),
    cellAmount(r.capitalOverpayment),
    cellAmount(r.waterDebt),
    cellAmount(r.waterOverpayment),
    cellAmount(r.electricityDebt),
    cellAmount(r.electricityOverpayment),
  ]);

  const totals = rows.reduce(
    (acc, r) => {
      acc.supportDebt += r.supportDebt;
      acc.supportOverpayment += r.supportOverpayment;
      acc.capitalDebt += r.capitalDebt;
      acc.capitalOverpayment += r.capitalOverpayment;
      acc.waterDebt += r.waterDebt;
      acc.waterOverpayment += r.waterOverpayment;
      acc.electricityDebt += r.electricityDebt;
      acc.electricityOverpayment += r.electricityOverpayment;
      return acc;
    },
    {
      supportDebt: 0,
      supportOverpayment: 0,
      capitalDebt: 0,
      capitalOverpayment: 0,
      waterDebt: 0,
      waterOverpayment: 0,
      electricityDebt: 0,
      electricityOverpayment: 0,
    },
  );

  const totalRow: (string | number)[] = [
    labels.total,
    roundMoney(totals.supportDebt),
    roundMoney(totals.supportOverpayment),
    roundMoney(totals.capitalDebt),
    roundMoney(totals.capitalOverpayment),
    roundMoney(totals.waterDebt),
    roundMoney(totals.waterOverpayment),
    roundMoney(totals.electricityDebt),
    roundMoney(totals.electricityOverpayment),
  ];

  return [headerTop, headerSub, ...body, totalRow];
}

export function buildHouseSummaryWorkbook(
  rows: HouseSummaryExcelRow[],
  labels: HouseSummaryExcelLabels,
): XLSX.WorkBook {
  const aoa = houseSummaryExcelMatrix(rows, labels);
  const sheet: XLSX.WorkSheet = {};
  const lastRow = aoa.length - 1;
  const lastCol = 8;

  // Header row 0–1
  setCell(sheet, 0, 0, labels.apartment, STYLE_APT_HEADER);
  setCell(sheet, 0, 1, labels.supportFee, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 2, '', STYLE_CENTER);
  setCell(sheet, 0, 3, labels.capital, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 4, '', STYLE_CENTER);
  setCell(sheet, 0, 5, labels.water, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 6, '', STYLE_CENTER);
  setCell(sheet, 0, 7, labels.electricity, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 8, '', STYLE_CENTER);

  setCell(sheet, 1, 0, '', STYLE_APT_HEADER);
  for (let c = 1; c <= 8; c += 1) {
    const v = aoa[1]![c]!;
    setCell(sheet, 1, c, v, STYLE_CENTER);
  }

  for (let r = 2; r <= lastRow; r += 1) {
    const row = aoa[r]!;
    const isTotal = r === lastRow;
    setCell(sheet, r, 0, String(row[0] ?? ''), isTotal ? STYLE_CENTER_BOLD : STYLE_APT_BODY);
    for (let c = 1; c <= 8; c += 1) {
      const v = row[c]!;
      setCell(sheet, r, c, v, isTotal ? STYLE_NUM_BOLD : STYLE_NUM);
    }
  }

  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: lastRow, c: lastCol },
  });
  // A1:A2 apartment header; category pairs on row 0
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
    { s: { r: 0, c: 1 }, e: { r: 0, c: 2 } },
    { s: { r: 0, c: 3 }, e: { r: 0, c: 4 } },
    { s: { r: 0, c: 5 }, e: { r: 0, c: 6 } },
    { s: { r: 0, c: 7 }, e: { r: 0, c: 8 } },
  ];
  sheet['!cols'] = [
    { wch: 36 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  sheet['!rows'] = [{ hpt: 18 }, { hpt: 18 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, labels.sheetName.slice(0, 31));
  return book;
}

export function downloadHouseSummaryExcel(args: {
  rows: HouseSummaryExcelRow[];
  labels: HouseSummaryExcelLabels;
  fileBaseName: string;
}): void {
  const book = buildHouseSummaryWorkbook(args.rows, args.labels);
  const buf = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  downloadImportTemplateBuffer(
    buf,
    args.fileBaseName.endsWith('.xlsx') ? args.fileBaseName : `${args.fileBaseName}.xlsx`,
  );
}

/** Single-domain: Apt | Section/Block | Owner | Phone | Domain Debt|Overpayment + TOTAL. */
export type DomainBalanceExcelLabels = {
  apartment: string;
  sectionBlock: string;
  owner: string;
  phone: string;
  domain: string;
  debt: string;
  overpayment: string;
  total: string;
  sheetName: string;
};

export type DomainBalanceExcelRow = {
  apartmentLabel: string;
  sectionBlock: string;
  owner: string;
  phone: string;
  debt: number;
  overpayment: number;
};

export function domainBalanceExcelMatrix(
  rows: DomainBalanceExcelRow[],
  labels: DomainBalanceExcelLabels,
): (string | number)[][] {
  const headerTop: (string | number)[] = [
    labels.apartment,
    labels.sectionBlock,
    labels.owner,
    labels.phone,
    labels.domain,
    '',
  ];
  const headerSub: (string | number)[] = [
    '',
    '',
    '',
    '',
    labels.debt,
    labels.overpayment,
  ];
  const body = rows.map((r) => [
    r.apartmentLabel,
    r.sectionBlock,
    r.owner,
    r.phone,
    cellAmount(r.debt),
    cellAmount(r.overpayment),
  ]);
  const totals = rows.reduce(
    (acc, r) => {
      acc.debt += r.debt;
      acc.overpayment += r.overpayment;
      return acc;
    },
    { debt: 0, overpayment: 0 },
  );
  const totalRow: (string | number)[] = [
    labels.total,
    '',
    '',
    '',
    roundMoney(totals.debt),
    roundMoney(totals.overpayment),
  ];
  return [headerTop, headerSub, ...body, totalRow];
}

export function buildDomainBalanceWorkbook(
  rows: DomainBalanceExcelRow[],
  labels: DomainBalanceExcelLabels,
): XLSX.WorkBook {
  const aoa = domainBalanceExcelMatrix(rows, labels);
  const sheet: XLSX.WorkSheet = {};
  const lastRow = aoa.length - 1;

  // Row 0: apt + meta headers + domain merge; row 1: debt/overpayment under domain
  setCell(sheet, 0, 0, labels.apartment, STYLE_APT_HEADER);
  setCell(sheet, 0, 1, labels.sectionBlock, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 2, labels.owner, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 3, labels.phone, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 4, labels.domain, STYLE_CENTER_BOLD);
  setCell(sheet, 0, 5, '', STYLE_CENTER);

  setCell(sheet, 1, 0, '', STYLE_APT_HEADER);
  setCell(sheet, 1, 1, '', STYLE_CENTER);
  setCell(sheet, 1, 2, '', STYLE_CENTER);
  setCell(sheet, 1, 3, '', STYLE_CENTER);
  setCell(sheet, 1, 4, labels.debt, STYLE_CENTER);
  setCell(sheet, 1, 5, labels.overpayment, STYLE_CENTER);

  for (let r = 2; r <= lastRow; r += 1) {
    const row = aoa[r]!;
    const isTotal = r === lastRow;
    setCell(sheet, r, 0, String(row[0] ?? ''), isTotal ? STYLE_CENTER_BOLD : STYLE_APT_BODY);
    setCell(sheet, r, 1, String(row[1] ?? ''), isTotal ? STYLE_CENTER : STYLE_CENTER);
    setCell(sheet, r, 2, String(row[2] ?? ''), isTotal ? STYLE_CENTER : STYLE_APT_BODY);
    setCell(sheet, r, 3, String(row[3] ?? ''), isTotal ? STYLE_CENTER : STYLE_CENTER);
    setCell(sheet, r, 4, row[4]!, isTotal ? STYLE_NUM_BOLD : STYLE_NUM);
    setCell(sheet, r, 5, row[5]!, isTotal ? STYLE_NUM_BOLD : STYLE_NUM);
  }

  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: lastRow, c: 5 },
  });
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } }, // Апартамент
    { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } }, // Секция / блок
    { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } }, // Владелец
    { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } }, // Телефон
    { s: { r: 0, c: 4 }, e: { r: 0, c: 5 } }, // Domain over Долг/Переплата
  ];
  sheet['!cols'] = [
    { wch: 40 },
    { wch: 14 },
    { wch: 22 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
  ];
  sheet['!rows'] = [{ hpt: 18 }, { hpt: 18 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, labels.sheetName.slice(0, 31));
  return book;
}

export function downloadDomainBalanceExcel(args: {
  rows: DomainBalanceExcelRow[];
  labels: DomainBalanceExcelLabels;
  fileBaseName: string;
}): void {
  const book = buildDomainBalanceWorkbook(args.rows, args.labels);
  const buf = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  downloadImportTemplateBuffer(
    buf,
    args.fileBaseName.endsWith('.xlsx') ? args.fileBaseName : `${args.fileBaseName}.xlsx`,
  );
}

export function debtOverpaymentFromUtilityBalance(
  balance: UtilityBalance | null | undefined,
  loaded: boolean,
): { debt: number; overpayment: number } {
  if (!loaded) return { debt: 0, overpayment: 0 };
  return {
    debt: outstandingFromUtilityBalance(balance),
    overpayment: overpaymentFromUtilityBalance(balance),
  };
}

/** Flat apartment registry: all identity / book / balance columns + header row. */
export type ApartmentRegistryExcelLabels = {
  sheetName: string;
  headers: string[];
};

export function buildApartmentRegistryWorkbook(
  headers: string[],
  rows: (string | number)[][],
  sheetName: string,
): XLSX.WorkBook {
  const sheet: XLSX.WorkSheet = {};
  const colCount = Math.max(1, headers.length);
  for (let c = 0; c < colCount; c += 1) {
    setCell(sheet, 0, c, headers[c] ?? '', STYLE_CENTER_BOLD);
  }
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]!;
    for (let c = 0; c < colCount; c += 1) {
      const v = row[c] ?? '';
      const isNum = typeof v === 'number';
      setCell(sheet, r + 1, c, v, isNum ? STYLE_NUM : STYLE_APT_BODY);
    }
  }
  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: rows.length, c: colCount - 1 },
  });
  sheet['!cols'] = headers.map((_, i) => ({ wch: i === 0 ? 36 : 14 }));
  sheet['!rows'] = [{ hpt: 20 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName.slice(0, 31));
  return book;
}

export function downloadApartmentRegistryExcel(args: {
  headers: string[];
  rows: (string | number)[][];
  sheetName: string;
  fileBaseName: string;
}): void {
  const book = buildApartmentRegistryWorkbook(args.headers, args.rows, args.sheetName);
  const buf = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  downloadImportTemplateBuffer(
    buf,
    args.fileBaseName.endsWith('.xlsx') ? args.fileBaseName : `${args.fileBaseName}.xlsx`,
  );
}
