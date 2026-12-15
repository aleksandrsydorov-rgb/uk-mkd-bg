import {
  pollDecisionLabel,
  propertyIdealPartsWeight,
  tallyPoll,
  type Poll,
  type PollOption,
  type PollVote,
} from '@/lib/polls';
import {
  comparePropertyIdentityOrder,
  formatPropertyIdentity,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';
import { buildFittedRegistryPdfHtmlPages } from '@/lib/pdfDownload';

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type PollPdfProperty = PropertyIdentityFields & {
  id: number;
  ideal_parts_percent?: number | null;
};

export type PollPdfVoteRow = {
  propertyId: number;
  apartmentLabel: string;
  optionLabel: string;
  weightPct: string;
  votedAt: string | null;
};

export type PollPdfLabels = {
  /** Complex display name from branding RPC (never hardcode a complex). */
  building: string;
  title: string;
  generated: string;
  period: string;
  status: string;
  decision: string;
  resultsTitle: string;
  votesTitle: string;
  colApartment: string;
  colVote: string;
  colWeight: string;
  colWhen: string;
  optionApts: (n: number) => string;
  emptyVotes: string;
  pageOf: (page: number, total: number) => string;
  snapshotHint: string;
};

function voteDisplayWeight(
  vote: PollVote,
  idealById: Map<number, number>,
): { weight: number; excluded: boolean } {
  if (vote.exclusion_reason) return { weight: 0, excluded: true };
  const stored = Number(vote.weight ?? NaN);
  if (Number.isFinite(stored)) {
    return { weight: stored > 0 ? stored : 0, excluded: stored <= 0 };
  }
  const fallback = idealById.get(vote.property_id) ?? 0;
  return { weight: fallback, excluded: fallback <= 0 };
}

/** Current ballots only (one row per vote), sorted by apartment identity. */
export function buildPollPdfVoteRows(args: {
  votes: PollVote[];
  options: PollOption[];
  properties: PollPdfProperty[];
  formatApartment: (propertyId: number) => string;
  formatWhen: (iso: string) => string;
}): PollPdfVoteRow[] {
  const optionById = new Map(args.options.map((o) => [o.id, o.label]));
  const propById = new Map(args.properties.map((p) => [p.id, p]));
  const idealById = new Map(
    args.properties.map((p) => [p.id, propertyIdealPartsWeight(p.ideal_parts_percent)]),
  );

  const rows = args.votes.map((vote) => {
    const { weight, excluded } = voteDisplayWeight(vote, idealById);
    return {
      propertyId: vote.property_id,
      apartmentLabel: args.formatApartment(vote.property_id),
      optionLabel: optionById.get(vote.option_id) ?? String(vote.option_id),
      weightPct: excluded ? '0%' : `${weight.toFixed(2)}%`,
      votedAt: vote.created_at ? args.formatWhen(vote.created_at) : null,
      _sort: propById.get(vote.property_id) ?? {
        apartment_number: String(vote.property_id),
        section_code: null,
        block_code: null,
      },
    };
  });

  rows.sort((a, b) => comparePropertyIdentityOrder(a._sort, b._sort));
  return rows.map((row) => ({
    propertyId: row.propertyId,
    apartmentLabel: row.apartmentLabel,
    optionLabel: row.optionLabel,
    weightPct: row.weightPct,
    votedAt: row.votedAt,
  }));
}

function resultsBlockHtml(
  options: PollOption[],
  votes: PollVote[],
  properties: PollPdfProperty[],
  labels: PollPdfLabels,
  decisionLabel: string,
): string {
  const tally = tallyPoll(options, votes, properties);
  const resultRows = tally.rows
    .map(
      (row) =>
        `<tr style="page-break-inside:avoid;">
          <td style="padding:4px 6px;border-bottom:1px solid #eee;font-size:10px;">${escapeHtml(row.option.label)}</td>
          <td style="padding:4px 6px;border-bottom:1px solid #eee;font-size:10px;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(row.pctOfTotal.toFixed(1))}%</td>
          <td style="padding:4px 6px;border-bottom:1px solid #eee;font-size:10px;text-align:right;">${escapeHtml(labels.optionApts(row.apartments))}</td>
        </tr>`,
    )
    .join('');

  return `
    <div style="margin:0 0 8px;color:#444;font-size:10px;line-height:1.4;">
      <div>${escapeHtml(labels.period)}</div>
      <div>${escapeHtml(labels.status)} · ${escapeHtml(labels.decision)}: ${escapeHtml(decisionLabel)}</div>
      <div style="margin-top:2px;color:#666;">${escapeHtml(labels.snapshotHint)}</div>
    </div>
    <p style="margin:10px 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#555;">${escapeHtml(labels.resultsTitle)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:12px;">
      <tbody>${resultRows || `<tr><td style="padding:8px;color:#888;">—</td></tr>`}</tbody>
    </table>
    <p style="margin:0 0 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#555;">${escapeHtml(labels.votesTitle)}</p>
  `;
}

function votesTableHtml(labels: PollPdfLabels, rows: string[][]): string {
  const headers = [
    { label: labels.colApartment, align: 'left' as const },
    { label: labels.colVote, align: 'left' as const },
    { label: labels.colWeight, align: 'center' as const },
    { label: labels.colWhen, align: 'center' as const },
  ];
  const head = headers
    .map(
      (h) =>
        `<th style="text-align:${h.align};padding:4px 5px;border-bottom:1px solid #ccc;font-size:9.5px;color:#444;">${escapeHtml(h.label)}</th>`,
    )
    .join('');
  const body = rows.length
    ? rows
        .map(
          (row) =>
            `<tr style="page-break-inside:avoid;">
              <td style="padding:3px 5px;border-bottom:1px solid #eee;font-size:9.5px;text-align:left;vertical-align:top;">${escapeHtml(row[0])}</td>
              <td style="padding:3px 5px;border-bottom:1px solid #eee;font-size:9.5px;text-align:left;vertical-align:top;">${escapeHtml(row[1])}</td>
              <td style="padding:3px 5px;border-bottom:1px solid #eee;font-size:9.5px;text-align:center;font-variant-numeric:tabular-nums;vertical-align:top;">${escapeHtml(row[2])}</td>
              <td style="padding:3px 5px;border-bottom:1px solid #eee;font-size:9.5px;text-align:center;vertical-align:top;">${escapeHtml(row[3])}</td>
            </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" style="padding:10px;color:#888;">${escapeHtml(labels.emptyVotes)}</td></tr>`;

  return `<table style="width:100%;border-collapse:collapse;">
    <thead style="display:table-header-group;"><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

export function buildPollResultsPdfPageHtml(args: {
  options: PollOption[];
  votes: PollVote[];
  properties: PollPdfProperty[];
  labels: PollPdfLabels;
  decisionLabel: string;
  tableRows: string[][];
  pageIndex: number;
  pageCount: number;
}): string {
  const includeTitle = args.pageIndex === 0;
  const pageLabel =
    args.pageCount > 1
      ? `<div style="margin-bottom:6px;color:#666;font-size:10px;">${escapeHtml(
          args.labels.pageOf(args.pageIndex + 1, args.pageCount),
        )}</div>`
      : '';

  const building = String(args.labels.building ?? '').trim();
  const titleBlock = includeTitle
    ? `${building ? `<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#667;">${escapeHtml(building)}</div>` : ''}
       <h1 style="margin:4px 0 2px;font-size:16px;font-weight:700;">${escapeHtml(args.labels.title)}</h1>
       <div style="margin-bottom:6px;color:#666;font-size:10px;">${escapeHtml(args.labels.generated)}</div>
       ${resultsBlockHtml(
         args.options,
         args.votes,
         args.properties,
         args.labels,
         args.decisionLabel,
       )}`
    : pageLabel;

  return `<div style="font-family:'Segoe UI',Arial,sans-serif;padding:14px 18px 16px;color:#111;font-size:11px;line-height:1.25;background:#fff;box-sizing:border-box;">
    ${titleBlock}
    ${votesTableHtml(args.labels, args.tableRows)}
  </div>`;
}

/** Pack vote rows into A4-fitting HTML pages (summary on page 1). */
export async function buildPollResultsPdfHtmlPages(args: {
  options: PollOption[];
  votes: PollVote[];
  properties: PollPdfProperty[];
  labels: PollPdfLabels;
  decisionLabel: string;
  voteRows: PollPdfVoteRow[];
}): Promise<string[]> {
  const tableRows =
    args.voteRows.length > 0
      ? args.voteRows.map((row) => [
          row.apartmentLabel,
          row.optionLabel,
          row.weightPct,
          row.votedAt ?? '—',
        ])
      : [];

  // Empty vote list still produces one page with summary + empty table.
  const packRows = tableRows.length > 0 ? tableRows : [['__empty__', '', '', '']];

  return buildFittedRegistryPdfHtmlPages({
    rows: packRows,
    initialRowsPerPage: tableRows.length === 0 ? 1 : 36,
    minRowsPerPage: 1,
    buildPageHtml: (slice, pageIndex, pageCountHint) => {
      const rows =
        tableRows.length === 0
          ? []
          : slice.filter((r) => r[0] !== '__empty__');
      return buildPollResultsPdfPageHtml({
        options: args.options,
        votes: args.votes,
        properties: args.properties,
        labels: args.labels,
        decisionLabel: args.decisionLabel,
        tableRows: rows,
        pageIndex,
        pageCount: pageCountHint,
      });
    },
  });
}

export function pollPdfDecisionCode(
  poll: Poll,
  options: PollOption[],
  votes: PollVote[],
  properties: PollPdfProperty[],
): ReturnType<typeof pollDecisionLabel> {
  return pollDecisionLabel(poll, tallyPoll(options, votes, properties).accepted);
}

export function pollPdfApartmentLabel(
  properties: PollPdfProperty[],
  propertyId: number,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  return formatPropertyIdentity(
    properties.find((p) => p.id === propertyId) ?? {
      apartment_number: String(propertyId),
      section_code: null,
      block_code: null,
    },
    t,
  );
}
