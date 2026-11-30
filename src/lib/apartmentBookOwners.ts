/**
 * Apartments register/card — display Book roster (property_registry_people),
 * not the single mirror fields on properties (owner_name / owner_email).
 */

import { formatIdealPartsPercent } from '@/lib/propertyBook';

export type ApartmentBookOwnerRow = {
  id: number;
  property_id: number;
  entity_kind: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  entity_name: string | null;
  eik_bulstat: string | null;
  email: string | null;
  ownership_share_percent: number | string | null;
};

export type ApartmentBookOwnersLoad =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; byProperty: Map<number, ApartmentBookOwnerRow[]> };

function trim(v: unknown): string {
  return String(v ?? '').trim();
}

/** Display name for one Book owner — never borrow another person's name. */
export function apartmentBookOwnerDisplayName(
  owner: ApartmentBookOwnerRow,
  unnamedFallback: string,
): string {
  const kind = trim(owner.entity_kind).toLowerCase();
  if (kind === 'legal_entity' || kind === 'sole_trader') {
    const legal = trim(owner.entity_name);
    if (legal) return legal;
  }
  const person = [owner.first_name, owner.middle_name, owner.last_name]
    .map(trim)
    .filter(Boolean)
    .join(' ');
  if (person) return person;
  const entity = trim(owner.entity_name);
  if (entity) return entity;
  const email = trim(owner.email);
  if (email) return email;
  return unnamedFallback;
}

export function apartmentBookOwnerShareLabel(
  owner: ApartmentBookOwnerRow,
  locale: string,
): string | null {
  const fmt = formatIdealPartsPercent(owner.ownership_share_percent, locale);
  return fmt;
}

/** True when Book roster may be shown as the current ownership composition. */
export function apartmentBookOwnersAreOfficial(property: {
  book_card_approved_at?: string | null;
  book_card_approved?: boolean | null;
  book_card_legacy_access?: boolean | null;
}): boolean {
  if (property.book_card_approved === true) return true;
  if (property.book_card_approved_at) return true;
  if (property.book_card_legacy_access === true) return true;
  return false;
}

export function groupApartmentBookOwnersByProperty(
  rows: ApartmentBookOwnerRow[],
): Map<number, ApartmentBookOwnerRow[]> {
  const map = new Map<number, ApartmentBookOwnerRow[]>();
  for (const row of rows) {
    const pid = Number(row.property_id);
    if (!Number.isFinite(pid)) continue;
    const list = map.get(pid);
    if (list) list.push(row);
    else map.set(pid, [row]);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.id - b.id);
  }
  return map;
}

export function apartmentBookOwnersSearchBlob(
  owners: ApartmentBookOwnerRow[] | undefined,
): string {
  if (!owners?.length) return '';
  return owners
    .map((o) =>
      [
        o.first_name,
        o.middle_name,
        o.last_name,
        o.entity_name,
        o.email,
        o.eik_bulstat,
      ]
        .map(trim)
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
    .join(' · ')
    .toLowerCase();
}

/**
 * Plain multi-line label for apartment owner cells (name + email per owner).
 * Use with CSS `whitespace-pre-line` so each owner stays on its own lines.
 */
export function formatApartmentOwnersMultiline(
  owners: ApartmentBookOwnerRow[] | undefined,
  unnamedFallback: string,
): string | null {
  if (!owners?.length) return null;
  return owners
    .map((o) => {
      const name = apartmentBookOwnerDisplayName(o, unnamedFallback);
      const email = trim(o.email);
      return email ? `${name}\n${email}` : name;
    })
    .join('\n');
}

/** Compact single-line fallback (search / titles): «Name · Name2». */
export function formatApartmentOwnersInline(
  owners: ApartmentBookOwnerRow[] | undefined,
  unnamedFallback: string,
): string | null {
  if (!owners?.length) return null;
  return owners.map((o) => apartmentBookOwnerDisplayName(o, unnamedFallback)).join(' · ');
}

/** Registry PDF/CSV: each owner on its own line with share % when present. */
export function formatApartmentOwnersForRegistryExport(
  owners: ApartmentBookOwnerRow[] | undefined,
  unnamedFallback: string,
  locale: string,
): string {
  if (!owners?.length) return '';
  return owners
    .map((o) => {
      const name = apartmentBookOwnerDisplayName(o, unnamedFallback);
      const share = apartmentBookOwnerShareLabel(o, locale);
      const sharePart = share ? ` · ${share}%` : '';
      const email = trim(o.email);
      return email ? `${name}${sharePart}\n${email}` : `${name}${sharePart}`;
    })
    .join('\n');
}

export function parseApartmentBookOwnerRows(data: unknown): ApartmentBookOwnerRow[] {
  if (!Array.isArray(data)) return [];
  const out: ApartmentBookOwnerRow[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const id = Number(row.id);
    const property_id = Number(row.property_id);
    if (!Number.isFinite(id) || !Number.isFinite(property_id)) continue;
    out.push({
      id,
      property_id,
      entity_kind: row.entity_kind != null ? String(row.entity_kind) : null,
      first_name: row.first_name != null ? String(row.first_name) : null,
      middle_name: row.middle_name != null ? String(row.middle_name) : null,
      last_name: row.last_name != null ? String(row.last_name) : null,
      entity_name: row.entity_name != null ? String(row.entity_name) : null,
      eik_bulstat: row.eik_bulstat != null ? String(row.eik_bulstat) : null,
      email: row.email != null ? String(row.email) : null,
      ownership_share_percent:
        row.ownership_share_percent == null ? null : (row.ownership_share_percent as number | string),
    });
  }
  return out;
}
