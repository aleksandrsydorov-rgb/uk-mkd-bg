import { moneyEur, type BudgetAdjustment } from '@/lib/budget';
import { buildFittedRegistryPdfHtmlPages } from '@/lib/pdfDownload';

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type BudgetAdjPdfRow = {
  categoryId: string;
  categoryName: string;
  amountEur: number;
  kind: string;
  reason: string;
  by: string;
  when: string;
};

export type BudgetAdjPdfGroup = {
  categoryId: string;
  categoryName: string;
  rows: BudgetAdjPdfRow[];
  extraTotal: number;
  creditTotal: number;
  netTotal: number;
};

export type BudgetAdjPdfLabels = {
  /** Complex display name from branding RPC (never hardcode a complex). */
  building: string;
  title: string;
  year: string;
  status: string;
  generated: string;
  colWhen: string;
  colKind: string;
  colAmount: string;
  colReason: string;
  colBy: string;
  extraTotal: string;
  creditTotal: string;
  netTotal: string;
  empty: string;
  kindExtra: string;
  kindCredit: string;
  pageOf: (page: number, total: number) => string;
};

/** Packable line: kind|payload… — measured as HTML rows for A4 fitting. */
type PackLine =
  | { kind: 'section'; categoryId: string; name: string; totals: string }
  | {
      kind: 'row';
      when: string;
      type: string;
      amount: string;
      reason: string;
      by: string;
    }
  | { kind: 'empty' };

function packLineToCells(line: PackLine): string[] {
  if (line.kind === 'section') return ['section', line.categoryId, line.name, line.totals];
  if (line.kind === 'empty') return ['empty'];
  return ['row', line.when, line.type, line.amount, line.reason, line.by];
}

function cellsToPackLine(cells: string[]): PackLine {
  const kind = cells[0];
  if (kind === 'section') {
    return {
      kind: 'section',
      categoryId: cells[1] ?? '',
      name: cells[2] ?? '',
      totals: cells[3] ?? '',
    };
  }
  if (kind === 'empty') return { kind: 'empty' };
  return {
    kind: 'row',
    when: cells[1] ?? '',
    type: cells[2] ?? '',
    amount: cells[3] ?? '',
    reason: cells[4] ?? '',
    by: cells[5] ?? '',
  };
}

export function groupBudgetAdjustmentsForPdf(args: {
  adjustments: BudgetAdjustment[];
  categoryName: (categoryId: string) => string;
  formatWhen: (iso: string) => string;
  kindExtra: string;
  kindCredit: string;
  /** Responsible person from staff card; falls back to email when omitted. */
  responsibleLabel?: (email: string | null | undefined) => string;
}): BudgetAdjPdfGroup[] {
  const byCat = new Map<string, Array<BudgetAdjPdfRow & { _ts: string }>>();
  for (const a of args.adjustments) {
    const categoryId = String(a.category_id);
    const amount = Number(a.amount_eur);
    const ts = String(a.created_at ?? '');
    const email = String(a.created_by_email ?? '').trim();
    const by =
      args.responsibleLabel?.(a.created_by_email)?.trim() ||
      email ||
      '—';
    const row = {
      categoryId,
      categoryName: args.categoryName(categoryId),
      amountEur: amount,
      kind: amount < 0 ? args.kindExtra : args.kindCredit,
      reason: String(a.reason ?? '').trim() || '—',
      by,
      when: ts ? args.formatWhen(ts) : '—',
      _ts: ts,
    };
    const list = byCat.get(categoryId) ?? [];
    list.push(row);
    byCat.set(categoryId, list);
  }

  const groups: BudgetAdjPdfGroup[] = [];
  for (const [categoryId, rows] of byCat) {
    rows.sort((a, b) => b._ts.localeCompare(a._ts));
    let extraTotal = 0;
    let creditTotal = 0;
    for (const r of rows) {
      if (r.amountEur < 0) extraTotal += Math.abs(r.amountEur);
      else creditTotal += r.amountEur;
    }
    groups.push({
      categoryId,
      categoryName: rows[0]?.categoryName ?? categoryId,
      rows: rows.map(({ _ts: _drop, ...rest }) => rest),
      extraTotal,
      creditTotal,
      netTotal: creditTotal - extraTotal,
    });
  }
  groups.sort((a, b) => a.categoryName.localeCompare(b.categoryName, 'ru'));
  return groups;
}

function tableHeadHtml(labels: BudgetAdjPdfLabels): string {
  return `<thead>
    <tr style="background:#f1f5f9;">
      <th style="width:18%;padding:5px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:left;border-bottom:1px solid #e2e8f0;">${escapeHtml(labels.colWhen)}</th>
      <th style="width:16%;padding:5px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:left;border-bottom:1px solid #e2e8f0;">${escapeHtml(labels.colKind)}</th>
      <th style="width:12%;padding:5px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:right;border-bottom:1px solid #e2e8f0;">${escapeHtml(labels.colAmount)}</th>
      <th style="width:34%;padding:5px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:left;border-bottom:1px solid #e2e8f0;">${escapeHtml(labels.colReason)}</th>
      <th style="width:20%;padding:5px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:left;border-bottom:1px solid #e2e8f0;">${escapeHtml(labels.colBy)}</th>
    </tr>
  </thead>`;
}

function openTableHtml(labels: BudgetAdjPdfLabels): string {
  return `<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin:0 0 2px;">${tableHeadHtml(labels)}<tbody>`;
}

function renderPackLinesHtml(lines: PackLine[], labels: BudgetAdjPdfLabels): string {
  if (lines.length === 1 && lines[0]?.kind === 'empty') {
    return `<p style="margin:8px 0 0;color:#64748b;font-size:11px;">${escapeHtml(labels.empty)}</p>`;
  }

  let html = '';
  let openTable = false;
  const closeTable = () => {
    if (openTable) {
      html += '</tbody></table>';
      openTable = false;
    }
  };

  for (const line of lines) {
    if (line.kind === 'section') {
      closeTable();
      html += `<div style="margin:12px 0 4px;">
        <div style="font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(line.name)}</div>
        <div style="margin-top:2px;font-size:10px;color:#64748b;">${escapeHtml(line.totals)}</div>
      </div>`;
      html += openTableHtml(labels);
      openTable = true;
      continue;
    }
    if (line.kind === 'row') {
      if (!openTable) {
        html += openTableHtml(labels);
        openTable = true;
      }
      html += `<tr>
        <td style="padding:4px 6px;border-bottom:1px solid #eef2f7;font-size:10px;vertical-align:top;">${escapeHtml(line.when)}</td>
        <td style="padding:4px 6px;border-bottom:1px solid #eef2f7;font-size:10px;vertical-align:top;">${escapeHtml(line.type)}</td>
        <td style="padding:4px 6px;border-bottom:1px solid #eef2f7;font-size:10px;text-align:right;font-variant-numeric:tabular-nums;vertical-align:top;">${escapeHtml(line.amount)}</td>
        <td style="padding:4px 6px;border-bottom:1px solid #eef2f7;font-size:10px;vertical-align:top;word-wrap:break-word;">${escapeHtml(line.reason)}</td>
        <td style="padding:4px 6px;border-bottom:1px solid #eef2f7;font-size:10px;vertical-align:top;word-wrap:break-word;">${escapeHtml(line.by)}</td>
      </tr>`;
    }
  }
  closeTable();
  return html;
}

export function buildBudgetAdjustmentsPdfPageHtml(args: {
  labels: BudgetAdjPdfLabels;
  lines: PackLine[];
  pageIndex: number;
  pageCount: number;
}): string {
  const includeTitle = args.pageIndex === 0;
  const pageLabel =
    args.pageCount > 1
      ? `<div style="margin:0 0 8px;color:#64748b;font-size:10px;">${escapeHtml(
          args.labels.pageOf(args.pageIndex + 1, args.pageCount),
        )}</div>`
      : '';

  const building = String(args.labels.building ?? '').trim();
  const titleBlock = includeTitle
    ? `${building ? `<div style="font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#64748b;">${escapeHtml(building)}</div>` : ''}
       <h1 style="margin:4px 0 2px;font-size:15px;font-weight:700;color:#0f172a;">${escapeHtml(args.labels.title)}</h1>
       <div style="margin:0 0 10px;color:#64748b;font-size:10px;line-height:1.35;">
         ${escapeHtml(args.labels.year)} · ${escapeHtml(args.labels.status)}<br/>
         ${escapeHtml(args.labels.generated)}
       </div>`
    : pageLabel;

  return `<div style="font-family:'Segoe UI',Arial,sans-serif;padding:16px 18px 18px;color:#0f172a;font-size:11px;line-height:1.3;background:#fff;box-sizing:border-box;width:100%;">
    ${titleBlock}
    ${renderPackLinesHtml(args.lines, args.labels)}
  </div>`;
}

export async function buildBudgetAdjustmentsPdfHtmlPages(args: {
  labels: BudgetAdjPdfLabels;
  groups: BudgetAdjPdfGroup[];
}): Promise<string[]> {
  const pack: PackLine[] = [];
  if (args.groups.length === 0) {
    pack.push({ kind: 'empty' });
  } else {
    for (const g of args.groups) {
      pack.push({
        kind: 'section',
        categoryId: g.categoryId,
        name: g.categoryName,
        totals: `${args.labels.extraTotal}: ${moneyEur(g.extraTotal)} · ${args.labels.creditTotal}: ${moneyEur(g.creditTotal)} · ${args.labels.netTotal}: ${moneyEur(g.netTotal)}`,
      });
      for (const r of g.rows) {
        pack.push({
          kind: 'row',
          when: r.when,
          type: r.kind,
          amount: moneyEur(Math.abs(r.amountEur)),
          reason: r.reason,
          by: r.by,
        });
      }
    }
  }

  const rows = pack.map(packLineToCells);
  return buildFittedRegistryPdfHtmlPages({
    rows,
    initialRowsPerPage: 28,
    minRowsPerPage: 1,
    buildPageHtml: (slice, pageIndex, pageCountHint) =>
      buildBudgetAdjustmentsPdfPageHtml({
        labels: args.labels,
        lines: slice.map(cellsToPackLine),
        pageIndex,
        pageCount: pageCountHint,
      }),
  });
}

/** @deprecated Prefer buildBudgetAdjustmentsPdfHtmlPages for A4 fitting. */
export function buildBudgetAdjustmentsPdfHtml(args: {
  labels: Omit<BudgetAdjPdfLabels, 'pageOf'> & { pageOf?: BudgetAdjPdfLabels['pageOf'] };
  groups: BudgetAdjPdfGroup[];
}): string {
  return buildBudgetAdjustmentsPdfPageHtml({
    labels: {
      ...args.labels,
      pageOf: args.labels.pageOf ?? ((p, t) => `${p}/${t}`),
    },
    lines:
      args.groups.length === 0
        ? [{ kind: 'empty' }]
        : args.groups.flatMap((g) => {
            const lines: PackLine[] = [
              {
                kind: 'section',
                categoryId: g.categoryId,
                name: g.categoryName,
                totals: `${args.labels.extraTotal}: ${moneyEur(g.extraTotal)} · ${args.labels.creditTotal}: ${moneyEur(g.creditTotal)} · ${args.labels.netTotal}: ${moneyEur(g.netTotal)}`,
              },
            ];
            for (const r of g.rows) {
              lines.push({
                kind: 'row',
                when: r.when,
                type: r.kind,
                amount: moneyEur(Math.abs(r.amountEur)),
                reason: r.reason,
                by: r.by,
              });
            }
            return lines;
          }),
    pageIndex: 0,
    pageCount: 1,
  });
}
