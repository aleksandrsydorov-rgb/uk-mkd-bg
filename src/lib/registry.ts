import {
  comparePropertyIdentityOrder,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';
import { platformDownloadFileName } from '@/lib/platformDownloadFileName';

export type OccupantKind = 'owner' | 'tenant' | 'user';
export type PetSpecies = 'dog' | 'cat' | 'other';

export interface ApartmentPet {
  id: number;
  created_at?: string;
  property_id: number;
  species: string;
  name: string | null;
  chip_no: string | null;
  passport_no: string | null;
  notes: string | null;
  is_taken_to_public_places?: boolean | null;
}

export function normalizeOccupantKind(raw: string | null | undefined): OccupantKind {
  if (raw === 'tenant' || raw === 'user') return raw;
  return 'owner';
}

export function householdPeople<T extends { first_name: string; last_name: string; is_permanent?: boolean | null }>(
  guests: T[],
) {
  return guests.filter((g) => g.is_permanent !== false);
}

export function householdNames<T extends { first_name: string; last_name: string; is_permanent?: boolean | null }>(
  guests: T[],
) {
  return householdPeople(guests)
    .map((g) => `${g.first_name} ${g.last_name}`.trim())
    .filter(Boolean)
    .join(', ');
}

export function dogsOf(pets: ApartmentPet[]) {
  return pets.filter((p) => p.species === 'dog');
}

export function dogChips(pets: ApartmentPet[]) {
  return dogsOf(pets)
    .map((p) => [p.name, p.chip_no, p.passport_no].filter(Boolean).join(' / '))
    .filter(Boolean)
    .join('; ');
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? '');
          if (/[";\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
          return value;
        })
        .join(';'),
    )
    .join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = platformDownloadFileName(filename);
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Active Book rows only — export must not honor UI filters or include archived units. */
export function activeRegistryExportProperties<T extends { archived_at?: string | null }>(
  properties: T[],
): T[] {
  return properties.filter((p) => !p.archived_at);
}

/** Section A→Б→В, block, then natural apartment number. */
export function sortRegistryExportProperties<T extends PropertyIdentityFields>(
  properties: T[],
): T[] {
  return [...properties].sort(comparePropertyIdentityOrder);
}

/** Upper bound for fitted pagination (actual fit is measured in the browser). */
export const REGISTRY_PDF_ROWS_PER_CHUNK = 48;

export type RegistryPdfBrand = {
  /** Complex display name (not the platform product name). */
  complexName: string;
  /** Data URL or https URL for the complex logo (default mark when unset). */
  logoSrc?: string | null;
};

export function buildRegistryPdfHtml(opts: {
  title: string;
  generated: string;
  hint: string;
  headers: string[];
  rows: string[][];
  /** When false, omit full title block (continuation pages keep brand + continued label). */
  includeTitle?: boolean;
  rowCountNote?: string;
  brand?: RegistryPdfBrand | null;
  pageLabel?: string;
}) {
  const includeTitle = opts.includeTitle !== false;
  const head = opts.headers
    .map(
      (h) =>
        `<th style="text-align:left;padding:4px 5px;border-bottom:1px solid #ccc;font-size:9.5px;color:#444;page-break-inside:avoid;">${escapeHtml(h)}</th>`,
    )
    .join('');
  const body = opts.rows
    .map(
      (row) =>
        `<tr style="page-break-inside:avoid;break-inside:avoid;">${row
          .map(
            (cell) =>
              `<td style="padding:3px 5px;border-bottom:1px solid #eee;font-size:9.5px;line-height:1.25;vertical-align:top;white-space:pre-wrap;page-break-inside:avoid;">${escapeHtml(cell)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');

  const brandName = (opts.brand?.complexName ?? '').trim();
  const logo = (opts.brand?.logoSrc ?? '').trim();
  // Logo + complex name only on the first page; continuations keep a thin page label.
  const brandBlock = includeTitle
    ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
      ${
        logo
          ? `<img src="${escapeHtml(logo)}" alt="" style="height:28px;width:auto;object-fit:contain;border-radius:6px;background:#fff;" />`
          : ''
      }
      <div style="min-width:0;">
        <div style="font-size:13px;font-weight:700;color:#111;letter-spacing:.02em;">${escapeHtml(brandName || '—')}</div>
      </div>
    </div>`
    : '';

  const titleBlock = includeTitle
    ? `${brandBlock}
    <h1 style="margin:4px 0 2px;font-size:17px;font-weight:700;">${escapeHtml(opts.title)}</h1>
    <div style="margin-bottom:4px;color:#666;font-size:10px;">${escapeHtml(opts.generated)}</div>
    ${opts.rowCountNote ? `<div style="margin-bottom:4px;color:#555;font-size:10px;">${escapeHtml(opts.rowCountNote)}</div>` : ''}
    <p style="margin:0 0 10px;color:#555;font-size:10px;">${escapeHtml(opts.hint)}</p>`
    : opts.pageLabel
      ? `<div style="margin-bottom:8px;color:#666;font-size:10px;">${escapeHtml(opts.pageLabel)}</div>`
      : '';

  return `<div style="font-family:'Segoe UI',Arial,sans-serif;padding:14px 18px 16px;color:#111;font-size:11px;line-height:1.25;background:#fff;box-sizing:border-box;">
    ${titleBlock}
    <table style="width:100%;border-collapse:collapse;page-break-inside:auto;">
      <thead style="display:table-header-group;"><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${opts.headers.length}" style="padding:10px;color:#888;">—</td></tr>`}</tbody>
    </table>
  </div>`;
}

/** Split tall registry tables so each chunk can be fitted to one PDF page. */
export function buildRegistryPdfHtmlChunks(
  opts: {
    title: string;
    generated: string;
    hint: string;
    headers: string[];
    rows: string[][];
    rowCountNote?: string;
    brand?: RegistryPdfBrand | null;
  },
  rowsPerChunk = REGISTRY_PDF_ROWS_PER_CHUNK,
): string[] {
  if (!opts.rows.length) {
    return [buildRegistryPdfHtml({ ...opts, rows: [], pageLabel: undefined })];
  }
  const chunks: string[][][] = [];
  for (let i = 0; i < opts.rows.length; i += rowsPerChunk) {
    chunks.push(opts.rows.slice(i, i + rowsPerChunk));
  }
  return chunks.map((rows, idx) =>
    buildRegistryPdfHtml({
      ...opts,
      rows,
      includeTitle: idx === 0,
      title: idx === 0 ? opts.title : `${opts.title}`,
      pageLabel:
        idx === 0
          ? undefined
          : `${opts.title} · ${idx + 1}/${chunks.length}`,
      hint: idx === 0 ? opts.hint : '',
      rowCountNote: idx === 0 ? opts.rowCountNote : undefined,
    }),
  );
}

/** Builder used with measured page fitting — always repeats table headers. */
export function buildRegistryPdfPageHtml(
  opts: {
    title: string;
    generated: string;
    hint: string;
    headers: string[];
    rowCountNote?: string;
    brand?: RegistryPdfBrand | null;
  },
  rows: string[][],
  pageIndex: number,
  pageCount: number,
): string {
  return buildRegistryPdfHtml({
    ...opts,
    rows,
    includeTitle: pageIndex === 0,
    title: opts.title,
    pageLabel:
      pageCount > 1
        ? pageIndex === 0
          ? undefined
          : `${opts.title} · ${pageIndex + 1}/${pageCount}`
        : undefined,
    hint: pageIndex === 0 ? opts.hint : '',
    rowCountNote: pageIndex === 0 ? opts.rowCountNote : undefined,
  });
}
