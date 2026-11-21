/**
 * Client-side mapping of Book card first-approval blockers → tab/field.
 * Deduplicates overlapping codes; does not invent extra required fields.
 * Server validation remains source of truth on approve.
 */

import { isValidEmailAddress } from '@/lib/email/setupValidation';

export type BookApproveCardTab = 'apartment' | 'owners' | 'invites' | 'history';

export type BookApproveIssue = {
  /** Stable unique key for counting (field-scoped). */
  id: string;
  code: string;
  tab: BookApproveCardTab;
  /** DOM / form field key for focus + aria. */
  field: string;
  /** Owner index when field is per-owner (0-based). */
  ownerIndex?: number;
};

export type BookApproveIssueInput = {
  purpose: string;
  areaSqm: string;
  idealParts: string;
  ownershipType: string;
  owners: Array<{
    entity_kind?: string;
    first_name?: string;
    last_name?: string;
    entity_name?: string;
    eik_bulstat?: string;
    email?: string;
    ownership_share_percent?: string;
  }>;
  /** Server codes from property_book_validate (errors + warnings). */
  serverCodes?: string[];
};

function trim(v: unknown): string {
  return String(v ?? '').trim();
}

function parseShare(raw: unknown): number | null {
  const s = trim(raw).replace(/\s/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function ownerHasIdentity(o: BookApproveIssueInput['owners'][number]): boolean {
  const kind = trim(o.entity_kind).toLowerCase();
  if (kind === 'legal_entity' || kind === 'sole_trader') {
    return Boolean(trim(o.entity_name) || trim(o.eik_bulstat));
  }
  if (kind === 'natural_person') {
    return Boolean(trim(o.first_name) || trim(o.last_name) || trim(o.email));
  }
  return Boolean(
    trim(o.first_name) ||
      trim(o.last_name) ||
      trim(o.entity_name) ||
      trim(o.email) ||
      trim(o.eik_bulstat) ||
      parseShare(o.ownership_share_percent) != null,
  );
}

/** Map a server/local code to tab + default field (no owner index). */
export function bookApproveFieldForCode(code: string): { tab: BookApproveCardTab; field: string } {
  const c = code.toLowerCase();
  if (c === 'purpose_required' || c === 'purpose') return { tab: 'apartment', field: 'purpose' };
  if (c === 'area_required' || c === 'area_sqm' || c === 'area') {
    return { tab: 'apartment', field: 'area_sqm' };
  }
  if (c === 'living_area_sqm' || c.includes('living_area')) {
    return { tab: 'apartment', field: 'living_area_sqm' };
  }
  if (
    c === 'object_ideal_parts_required' ||
    c === 'ideal_parts_percent' ||
    (c.includes('ideal_parts') && !c.includes('owner_ideal') && !c.includes('vote_weight'))
  ) {
    return { tab: 'apartment', field: 'ideal_parts_percent' };
  }
  if (c === 'apartment_number' || c.includes('apartment')) {
    return { tab: 'apartment', field: 'apartment_number' };
  }
  if (c === 'ownership_type_required' || c === 'ownership_type') {
    return { tab: 'owners', field: 'ownership_type' };
  }
  if (c === 'entity_kind_required' || c === 'invalid_entity_kind') {
    return { tab: 'owners', field: 'entity_kind' };
  }
  if (c === 'sole_trader_name_required') {
    return { tab: 'owners', field: 'owner_name' };
  }
  // natural_name_required is not a first-approval blocker (FIO optional).
  if (c === 'natural_name_required') {
    return { tab: 'owners', field: 'owner_name' };
  }
  if (c === 'legal_name_required') return { tab: 'owners', field: 'entity_name' };
  if (c === 'eik_required') return { tab: 'owners', field: 'eik_bulstat' };
  if (c === 'owner_email_required' || c === 'owner_email_invalid') {
    return { tab: 'owners', field: 'email' };
  }
  if (c === 'owner_share_required' || c === 'owner_share_invalid') {
    return { tab: 'owners', field: 'ownership_share_percent' };
  }
  if (
    c === 'shares_must_sum_100' ||
    c === 'sole_share_must_be_100' ||
    c === 'legal_must_own_100'
  ) {
    return { tab: 'owners', field: 'share_sum' };
  }
  if (
    c === 'owners_required' ||
    c === 'ownership_identity_incomplete' ||
    c === 'sole_requires_one_owner' ||
    c === 'shared_requires_two_owners' ||
    c === 'mixed_natural_legal_forbidden'
  ) {
    return { tab: 'owners', field: 'owners' };
  }
  if (c === 'owner_vote_weight_mismatch' || c === 'owner_ideal_parts_required') {
    return { tab: 'owners', field: 'ideal_parts_percent' };
  }
  // Unknown: keep visible, send admin to characteristics as safe default.
  return { tab: 'apartment', field: 'apartment_number' };
}

export function buildBookApproveIssues(input: BookApproveIssueInput): BookApproveIssue[] {
  const issues: BookApproveIssue[] = [];
  const push = (issue: BookApproveIssue) => {
    if (!issues.some((x) => x.id === issue.id)) issues.push(issue);
  };

  const owners = input.owners ?? [];
  const meaningfulOwners = owners.filter(ownerHasIdentity);

  // Object-level soft gates (same as server soft warnings).
  if (!trim(input.purpose)) {
    push({
      id: 'purpose',
      code: 'purpose_required',
      tab: 'apartment',
      field: 'purpose',
    });
  }
  const area = Number(trim(input.areaSqm).replace(',', '.'));
  if (!trim(input.areaSqm) || !(area > 0)) {
    push({
      id: 'area_sqm',
      code: 'area_required',
      tab: 'apartment',
      field: 'area_sqm',
    });
  }
  // object_ideal_parts_required is a voting gate only — not a first-approval blocker.

  const ownType = trim(input.ownershipType);
  if (ownType !== 'sole' && ownType !== 'shared') {
    push({
      id: 'ownership_type',
      code: 'ownership_type_required',
      tab: 'owners',
      field: 'ownership_type',
    });
  }

  // No owner rows → one create problem. Existing rows (even empty) → field-level only.
  if (owners.length === 0) {
    push({
      id: 'owners_required',
      code: 'owners_required',
      tab: 'owners',
      field: 'owners',
    });
  } else {
    owners.forEach((o, idx) => emitOwnerFieldIssues(o, idx, push));
  }

  // Share sum: only after every owner row has a share entered.
  const shareTargets = owners.length > 0 ? owners : meaningfulOwners;
  const allSharesFilled =
    shareTargets.length > 0 &&
    shareTargets.every((o) => parseShare(o.ownership_share_percent) != null);
  if (allSharesFilled) {
    const sum = shareTargets.reduce((acc, o) => acc + (parseShare(o.ownership_share_percent) ?? 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      const code = ownType === 'sole' ? 'sole_share_must_be_100' : 'shares_must_sum_100';
      push({
        id: 'share_sum',
        code,
        tab: 'owners',
        field: 'share_sum',
      });
    }
  }

  // Merge unknown server codes that we did not already cover (never drop).
  for (const raw of input.serverCodes ?? []) {
    const code = String(raw ?? '').trim();
    if (!code) continue;
    // Soft object ideal is informational for voting — exclude from approve counters.
    if (code === 'object_ideal_parts_required') continue;
    // Natural-person FIO is optional for first approval — exclude legacy codes.
    if (code === 'natural_name_required') continue;
    if (code === 'owners_required' && issues.some((i) => i.field !== 'owners' && i.tab === 'owners')) {
      // Dedupe: owners exist with field gaps — drop blanket owners_required from server.
      continue;
    }
    if (
      (code === 'shares_must_sum_100' ||
        code === 'sole_share_must_be_100' ||
        code === 'legal_must_own_100') &&
      !allSharesFilled
    ) {
      // Until all shares filled, show fill-hint at sum — not sum≠100.
      continue;
    }
    const mapped = bookApproveFieldForCode(code);
    const id =
      mapped.field === 'entity_kind' ||
      mapped.field === 'email' ||
      mapped.field === 'ownership_share_percent' ||
      mapped.field === 'owner_name' ||
      mapped.field === 'entity_name' ||
      mapped.field === 'eik_bulstat'
        ? `${mapped.field}:0`
        : mapped.field === 'share_sum'
          ? 'share_sum'
          : mapped.field;
    // If we already have a more specific field issue, skip duplicate code-level.
    if (issues.some((i) => i.code === code || i.id === id || i.field === mapped.field)) {
      continue;
    }
    push({
      id: `server:${code}`,
      code,
      tab: mapped.tab,
      field: mapped.field,
    });
  }

  return issues;
}

function emitOwnerFieldIssues(
  o: BookApproveIssueInput['owners'][number],
  idx: number,
  push: (issue: BookApproveIssue) => void,
) {
  const kind = trim(o.entity_kind).toLowerCase();
  if (!kind) {
    push({
      id: `entity_kind:${idx}`,
      code: 'entity_kind_required',
      tab: 'owners',
      field: 'entity_kind',
      ownerIndex: idx,
    });
  } else if (kind === 'natural_person') {
    // First/middle/last name are optional for first card approval.
  } else if (kind === 'legal_entity') {
    if (!trim(o.entity_name)) {
      push({
        id: `entity_name:${idx}`,
        code: 'legal_name_required',
        tab: 'owners',
        field: 'entity_name',
        ownerIndex: idx,
      });
    }
    if (!trim(o.eik_bulstat)) {
      push({
        id: `eik_bulstat:${idx}`,
        code: 'eik_required',
        tab: 'owners',
        field: 'eik_bulstat',
        ownerIndex: idx,
      });
    }
  } else if (kind === 'sole_trader') {
    if (!trim(o.entity_name) && (!trim(o.first_name) || !trim(o.last_name))) {
      push({
        id: `owner_name:${idx}`,
        code: 'sole_trader_name_required',
        tab: 'owners',
        field: 'owner_name',
        ownerIndex: idx,
      });
    }
  } else {
    push({
      id: `entity_kind:${idx}`,
      code: 'invalid_entity_kind',
      tab: 'owners',
      field: 'entity_kind',
      ownerIndex: idx,
    });
  }

  const email = trim(o.email);
  if (!email) {
    push({
      id: `email:${idx}`,
      code: 'owner_email_required',
      tab: 'owners',
      field: 'email',
      ownerIndex: idx,
    });
  } else if (!isValidEmailAddress(email)) {
    push({
      id: `email:${idx}`,
      code: 'owner_email_invalid',
      tab: 'owners',
      field: 'email',
      ownerIndex: idx,
    });
  }

  if (parseShare(o.ownership_share_percent) == null) {
    push({
      id: `ownership_share_percent:${idx}`,
      code: 'owner_share_required',
      tab: 'owners',
      field: 'ownership_share_percent',
      ownerIndex: idx,
    });
  }
}

export function countBookApproveIssuesByTab(
  issues: BookApproveIssue[],
): Record<BookApproveCardTab, number> {
  const out: Record<BookApproveCardTab, number> = {
    apartment: 0,
    owners: 0,
    invites: 0,
    history: 0,
  };
  for (const i of issues) {
    if (i.tab === 'history' || i.tab === 'invites') continue;
    out[i.tab] += 1;
  }
  return out;
}

export function firstBookApproveIssue(issues: BookApproveIssue[]): BookApproveIssue | null {
  const order: BookApproveCardTab[] = ['apartment', 'owners'];
  for (const tab of order) {
    const hit = issues.find((i) => i.tab === tab);
    if (hit) return hit;
  }
  return issues[0] ?? null;
}

/**
 * Codes that block first approval (same soft exclusions as buildBookApproveIssues).
 * Empty object ideal parts and optional natural-person FIO do not block.
 */
export function isBookApproveBlockerCode(code: string): boolean {
  const c = String(code ?? '').trim();
  if (!c) return false;
  if (c === 'object_ideal_parts_required') return false;
  if (c === 'natural_name_required') return false;
  return true;
}

/** List-row shape needed to mirror Approve-button readiness without opening the card. */
export type BookListApproveReadinessRow = {
  purpose?: string | null;
  area_sqm?: number | null;
  ownership_type?: string | null;
  owner_count?: number | null;
  book_review_required?: boolean;
  validation?: {
    errors?: string[] | null;
    warnings?: string[] | null;
    importable?: boolean | null;
  } | null;
  clarification?: {
    book_review_required?: boolean;
    hard_errors?: string[] | null;
    issues?: Array<{ code?: string | null }> | null;
  } | null;
};

/** True when the Approve button would stay disabled for persisted list data. */
export function bookListRowHasApproveBlockers(row: BookListApproveReadinessRow): boolean {
  if (
    row.book_review_required === true ||
    row.clarification?.book_review_required === true ||
    (row.clarification?.issues ?? []).some(
      (i) => String(i?.code ?? '') === 'post_transfer_review',
    )
  ) {
    return true;
  }

  if (!trim(row.purpose)) return true;
  if (!(Number(row.area_sqm) > 0)) return true;
  const ownershipType = trim(row.ownership_type);
  if (ownershipType !== 'sole' && ownershipType !== 'shared') return true;
  if ((row.owner_count ?? 0) <= 0) return true;

  const codes = new Set<string>();
  for (const raw of row.validation?.errors ?? []) {
    const c = String(raw ?? '').trim();
    if (c) codes.add(c);
  }
  for (const raw of row.validation?.warnings ?? []) {
    const c = String(raw ?? '').trim();
    if (c) codes.add(c);
  }
  for (const raw of row.clarification?.hard_errors ?? []) {
    const c = String(raw ?? '').trim();
    if (c) codes.add(c);
  }
  for (const issue of row.clarification?.issues ?? []) {
    const c = String(issue?.code ?? '').trim();
    if (c) codes.add(c);
  }
  for (const code of codes) {
    if (isBookApproveBlockerCode(code)) return true;
  }
  return false;
}

/** Unapproved + no blockers → blue «Готова к утверждению» (not formal approval). */
export function bookListRowReadyToApprove(row: BookListApproveReadinessRow & {
  book_card_approved?: boolean | null;
  book_card_approved_at?: string | null;
}): boolean {
  if (row.book_card_approved === true || row.book_card_approved_at) return false;
  return !bookListRowHasApproveBlockers(row);
}

/** Short field hint keys under admin.* */
export function bookApproveFieldHintKey(code: string): string {
  switch (code) {
    case 'purpose_required':
      return 'bookFieldHint_purpose';
    case 'area_required':
      return 'bookFieldHint_area';
    case 'object_ideal_parts_required':
      return 'bookFieldHint_ideal';
    case 'ownership_type_required':
      return 'bookFieldHint_ownership_type';
    case 'entity_kind_required':
    case 'invalid_entity_kind':
      return 'bookFieldHint_entity_kind';
    case 'natural_name_required':
      return 'bookFieldHint_natural_name';
    case 'legal_name_required':
      return 'bookFieldHint_legal_name';
    case 'sole_trader_name_required':
      return 'bookFieldHint_sole_trader_name';
    case 'eik_required':
      return 'bookFieldHint_eik';
    case 'owner_email_required':
      return 'bookFieldHint_email';
    case 'owner_email_invalid':
      return 'bookFieldHint_email_invalid';
    case 'owner_share_required':
    case 'owner_share_invalid':
      return 'bookFieldHint_share';
    case 'shares_must_sum_100':
    case 'sole_share_must_be_100':
    case 'legal_must_own_100':
      return 'bookFieldHint_share_sum';
    case 'owners_required':
      return 'bookFieldHint_owners_required';
    default:
      return 'bookFieldHint_generic';
  }
}
