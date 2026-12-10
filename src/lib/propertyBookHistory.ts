/** Presentation helpers for property_change_log — storage/audit unchanged. */

export type PropertyBookHistoryEntry = {
  id: string;
  changed_at: string;
  changed_by_email: string | null;
  entity: string;
  action: string;
  changes: Record<string, unknown>;
  note?: string | null;
};

export type PropertyBookHistoryTranslate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

type DiffPair = { old: unknown; new: unknown };

const FIELD_LABEL_KEYS: Record<string, string> = {
  apartment_number: 'admin.bookHistFieldApt',
  floor: 'admin.bookHistFieldFloor',
  section_code: 'admin.bookSection',
  block_code: 'admin.bookBlock',
  area_sqm: 'admin.bookArea',
  living_area_sqm: 'admin.bookLivingArea',
  purpose: 'admin.bookPurpose',
  ideal_parts_percent: 'admin.bookIdealParts',
  ideal_parts_source: 'admin.bookIdealSource',
  ideal_parts_note: 'admin.bookIdealNote',
  ideal_parts_meeting_ref: 'admin.bookHistFieldMeetingRef',
  ownership_type: 'admin.bookOwnershipType',
  status: 'admin.bookHistFieldStatus',
  occupancy_status: 'admin.occupancy',
  owner_name: 'admin.bookHistFieldOwnerName',
  owner_email: 'admin.bookHistFieldOwnerEmail',
  owner_phone: 'admin.bookHistFieldOwnerPhone',
  owner_type: 'admin.bookHistFieldOwnerType',
  company_name: 'admin.bookEntityName',
  occupant_kind: 'admin.bookHistFieldOccupantKind',
  occupant_name: 'admin.bookHistFieldOccupantName',
  occupant_phone: 'admin.bookHistFieldOccupantPhone',
  occupant_email: 'admin.bookHistFieldOccupantEmail',
  occupant_until: 'admin.bookHistFieldOccupantUntil',
  pet_info: 'admin.bookHistFieldPet',
  electricity_meter_number: 'admin.bookHistFieldElecMeter',
  relation_type: 'admin.bookHistFieldRelation',
  entity_kind: 'admin.bookEntityKind',
  first_name: 'admin.bookFirstName',
  middle_name: 'admin.bookHistFieldMiddleName',
  last_name: 'admin.bookLastName',
  entity_name: 'admin.bookEntityName',
  eik_bulstat: 'admin.bookEik',
  email: 'admin.bookHistFieldOwnerEmail',
  old_email: 'admin.bookHistFieldOldEmail',
  new_email: 'admin.bookHistFieldNewEmail',
  ownership_share_percent: 'admin.bookShare',
  deregistered_at: 'admin.bookHistFieldDeregistered',
  id: 'admin.bookHistFieldOwnerId',
  apartment_count: 'admin.bookHistFieldApt',
  revoked_by: 'admin.bookHistFieldRevokedBy',
  approved_by: 'admin.bookHistFieldApprovedBy',
  cleared_by: 'admin.bookHistFieldClearedBy',
  confirmed_by: 'admin.bookHistFieldConfirmedBy',
  initiated_by: 'admin.bookHistFieldInitiatedBy',
  by: 'admin.bookHistFieldBy',
};

/** Internal / audit-only keys — never shown as raw snake_case in the UI. */
const HIDDEN_HISTORY_KEYS = new Set([
  'kind',
  'owner_ids',
  'legacy_access',
  'share_deltas',
  'ideal_deltas',
  'property_snapshot',
  'book_card_version',
  'approved_by',
  'approved_at',
  'roster',
  'validation',
  'registry_people_id',
  'change_id',
  'transfer_id',
  'property_id',
  'book_card_approved',
  'book_card_legacy_access',
  'auth_user_exists_for_new',
  'method',
  'before',
  'after',
  'ownership_unchanged',
  'access_pending_invite',
  'legal_entity_100_pct_preserved',
  'representative_change',
]);

const TECHNICAL_NOTES = new Set([
  'property_book_card_saved',
  'property_book_card_saved_legacy_preapprove',
  'property_book_card_saved_draft',
  'property_book_card_approved',
  'cabinet_access_revoked',
  'property_book_review_cleared',
  'owner_access_email_change_cancelled',
  'ownership_transfer_approved_book_status_unchanged',
  'legal_entity_representative_updated',
]);

function isDiffPair(v: unknown): v is DiffPair {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && ('old' in (v as object) || 'new' in (v as object));
}

function displayScalar(raw: unknown, t: PropertyBookHistoryTranslate): string {
  if (raw == null) return t('admin.bookHistEmptyValue');
  if (typeof raw === 'boolean') return raw ? t('common.yes') : t('common.no');
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return t('admin.bookHistEmptyValue');
    return String(raw);
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s || s === 'null') return t('admin.bookHistEmptyValue');
    if (s === 'sole') return t('admin.bookType_sole');
    if (s === 'shared') return t('admin.bookType_shared');
    if (s === 'natural_person' || s === '1') return t('admin.bookEntity_natural_person');
    if (s === 'legal_entity' || s === '0') return t('admin.bookEntity_legal_entity');
    if (s === 'sole_trader') return t('admin.bookEntity_sole_trader');
    if (s === 'owner') return t('admin.bookHistRelationOwner');
    if (s === 'document') return t('admin.bookHistSrcDocument');
    if (s === 'calculated') return t('admin.bookHistSrcCalculated');
    if (s === 'general_meeting_approved') return t('admin.bookHistSrcMeeting');
    if (s === 'unknown') return t('admin.bookHistSrcUnknown');
    return s;
  }
  if (typeof raw === 'object') {
    try {
      return JSON.stringify(raw);
    } catch {
      return t('admin.bookHistEmptyValue');
    }
  }
  return String(raw);
}

function fieldLabel(key: string, t: PropertyBookHistoryTranslate): string {
  const i18nKey = FIELD_LABEL_KEYS[key];
  return i18nKey ? t(i18nKey) : key.replace(/_/g, ' ');
}

function pushHumanNote(
  lines: string[],
  note: string | null | undefined,
  t: PropertyBookHistoryTranslate,
) {
  const n = String(note ?? '').trim();
  if (!n || TECHNICAL_NOTES.has(n)) return;
  lines.push(t('admin.bookHistoryDetailNote', { note: n }));
}

/** User-facing Property Book / import field label (never returns raw enum/SQL keys when mapped). */
export function propertyBookFieldLabel(key: string, t: PropertyBookHistoryTranslate): string {
  return fieldLabel(key, t);
}

function ownerDisplayName(snapshot: Record<string, unknown>, t: PropertyBookHistoryTranslate): string {
  const entity = displayScalar(snapshot.entity_name, t);
  if (entity !== t('admin.bookHistEmptyValue')) return entity;
  const parts = [snapshot.first_name, snapshot.middle_name, snapshot.last_name]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  if (parts.length) return parts.join(' ');
  const email = displayScalar(snapshot.email, t);
  if (email !== t('admin.bookHistEmptyValue')) return email;
  return t('admin.bookHistOwnerFallback');
}

export function propertyBookHistoryTitle(
  entry: Pick<PropertyBookHistoryEntry, 'entity' | 'action' | 'changes'>,
  apartmentNumber: string | null | undefined,
  t: PropertyBookHistoryTranslate,
): string {
  const apt = String(apartmentNumber ?? '').trim();
  const withApt = Boolean(apt);
  const entity = String(entry.entity || 'property').toLowerCase();
  const action = String(entry.action || 'update').toLowerCase();

  if (entity === 'owner') {
    if (action === 'insert') {
      return withApt
        ? t('admin.bookHistoryTitleOwnerAddApt', { n: apt })
        : t('admin.bookHistoryTitleOwnerAdd');
    }
    if (action === 'delete') {
      return withApt
        ? t('admin.bookHistoryTitleOwnerRemoveApt', { n: apt })
        : t('admin.bookHistoryTitleOwnerRemove');
    }
    if (action === 'replace_owners') {
      return withApt
        ? t('admin.bookHistoryTitleOwnersReplaceApt', { n: apt })
        : t('admin.bookHistoryTitleOwnersReplace');
    }
    return withApt
      ? t('admin.bookHistoryTitleOwnerUpdateApt', { n: apt })
      : t('admin.bookHistoryTitleOwnerUpdate');
  }

  if (entity === 'book') {
    const kind = String((entry.changes as { kind?: unknown } | undefined)?.kind ?? '');
    if (kind === 'card_approved') {
      return withApt
        ? t('admin.bookHistoryTitleCardApprovedApt', { n: apt })
        : t('admin.bookHistoryTitleCardApproved');
    }
    if (kind === 'transfer_approved_card_stays_approved') {
      return withApt
        ? t('admin.bookHistoryTitleTransferKeepsApprovedApt', { n: apt })
        : t('admin.bookHistoryTitleTransferKeepsApproved');
    }
    if (
      kind === 'transfer_approved_clears_card_approval' ||
      kind === 'transfer_approved_book_review_required'
    ) {
      return withApt
        ? t('admin.bookHistoryTitleTransferNeedsReviewApt', { n: apt })
        : t('admin.bookHistoryTitleTransferNeedsReview');
    }
    if (
      kind === 'card_save_owners' ||
      kind === 'card_save_owners_legacy_preapprove' ||
      kind === 'card_save_owners_draft'
    ) {
      return withApt
        ? t('admin.bookHistoryTitleOwnersSavedApt', { n: apt })
        : t('admin.bookHistoryTitleOwnersSaved');
    }
    if (kind === 'cabinet_access_revoked') {
      return withApt
        ? t('admin.bookHistoryTitleAccessRevokedApt', { n: apt })
        : t('admin.bookHistoryTitleAccessRevoked');
    }
    if (kind === 'access_email_change_requested') {
      return withApt
        ? t('admin.bookHistoryTitleAccessEmailRequestedApt', { n: apt })
        : t('admin.bookHistoryTitleAccessEmailRequested');
    }
    if (kind === 'access_email_change_confirmed') {
      return withApt
        ? t('admin.bookHistoryTitleAccessEmailConfirmedApt', { n: apt })
        : t('admin.bookHistoryTitleAccessEmailConfirmed');
    }
    if (kind === 'access_email_change_cancelled') {
      return withApt
        ? t('admin.bookHistoryTitleAccessEmailCancelledApt', { n: apt })
        : t('admin.bookHistoryTitleAccessEmailCancelled');
    }
    if (kind === 'clear_review_required') {
      return withApt
        ? t('admin.bookHistoryTitleReviewClearedApt', { n: apt })
        : t('admin.bookHistoryTitleReviewCleared');
    }
    if (kind === 'clarification_request') {
      return withApt
        ? t('admin.bookHistoryTitleClarificationApt', { n: apt })
        : t('admin.bookHistoryTitleClarification');
    }
    if (kind === 'owner_book_card_change_proposed') {
      return withApt
        ? t('admin.bookHistoryTitleOwnerChangeProposedApt', { n: apt })
        : t('admin.bookHistoryTitleOwnerChangeProposed');
    }
    if (kind === 'owner_book_card_change_applied') {
      return withApt
        ? t('admin.bookHistoryTitleOwnerChangeAppliedApt', { n: apt })
        : t('admin.bookHistoryTitleOwnerChangeApplied');
    }
    if (kind === 'owner_book_card_change_rejected') {
      return withApt
        ? t('admin.bookHistoryTitleOwnerChangeRejectedApt', { n: apt })
        : t('admin.bookHistoryTitleOwnerChangeRejected');
    }
    return withApt ? t('admin.bookHistoryTitleBookApt', { n: apt }) : t('admin.bookHistoryTitleBook');
  }

  if (action === 'insert') {
    return withApt ? t('admin.bookHistoryTitlePropertyAdd', { n: apt }) : t('admin.bookHistoryTitlePropertyAddGeneric');
  }
  if (action === 'delete') {
    return withApt
      ? t('admin.bookHistoryTitlePropertyRemove', { n: apt })
      : t('admin.bookHistoryTitlePropertyRemoveGeneric');
  }
  return withApt
    ? t('admin.bookHistoryTitlePropertyUpdate', { n: apt })
    : t('admin.bookHistoryTitlePropertyUpdateGeneric');
}

export function propertyBookHistoryDetails(
  entry: Pick<PropertyBookHistoryEntry, 'entity' | 'action' | 'changes' | 'note'>,
  t: PropertyBookHistoryTranslate,
): string[] {
  const lines: string[] = [];
  const changes = entry.changes && typeof entry.changes === 'object' ? entry.changes : {};
  const kind = String((changes as { kind?: unknown }).kind ?? '');

  if (kind === 'card_approved') {
    const by = displayScalar((changes as { approved_by?: unknown }).approved_by, t);
    const ver = displayScalar((changes as { book_card_version?: unknown }).book_card_version, t);
    lines.push(t('admin.bookHistoryDetailCardApprovedBy', { by }));
    lines.push(t('admin.bookHistoryDetailCardApprovedVersion', { version: ver }));
    const snap = (changes as { property_snapshot?: unknown }).property_snapshot;
    if (snap && typeof snap === 'object') {
      const s = snap as Record<string, unknown>;
      if (s.ideal_parts_percent != null) {
        lines.push(
          `${fieldLabel('ideal_parts_percent', t)}: ${displayScalar(s.ideal_parts_percent, t)}`,
        );
      }
      if (s.ownership_type != null) {
        lines.push(`${fieldLabel('ownership_type', t)}: ${displayScalar(s.ownership_type, t)}`);
      }
    }
    pushHumanNote(lines, entry.note, t);
    return lines.length ? lines : [t('admin.bookHistoryDetailGeneric')];
  }

  if (
    kind === 'card_save_owners' ||
    kind === 'card_save_owners_legacy_preapprove' ||
    kind === 'card_save_owners_draft'
  ) {
    const ownerIds = (changes as { owner_ids?: unknown }).owner_ids;
    const ownerCount = Array.isArray(ownerIds) ? ownerIds.length : 0;
    if (ownerCount > 0) {
      lines.push(t('admin.bookHistoryDetailOwnersCount', { n: ownerCount }));
    }
    const shareDeltas = (changes as { share_deltas?: unknown }).share_deltas;
    const idealDeltas = (changes as { ideal_deltas?: unknown }).ideal_deltas;
    let deltaLines = 0;
    if (Array.isArray(shareDeltas)) {
      for (const row of shareDeltas) {
        if (!row || typeof row !== 'object') continue;
        const d = row as { from?: unknown; to?: unknown };
        lines.push(
          t('admin.bookHistoryDetailShareChange', {
            from: displayScalar(d.from, t),
            to: displayScalar(d.to, t),
          }),
        );
        deltaLines += 1;
      }
    }
    if (Array.isArray(idealDeltas)) {
      for (const row of idealDeltas) {
        if (!row || typeof row !== 'object') continue;
        const d = row as { from?: unknown; to?: unknown };
        lines.push(
          t('admin.bookHistoryDetailIdealChange', {
            from: displayScalar(d.from, t),
            to: displayScalar(d.to, t),
          }),
        );
        deltaLines += 1;
      }
    }
    if (deltaLines === 0) {
      lines.push(t('admin.bookHistoryDetailOwnersSavedNoShareChange'));
    }
    pushHumanNote(lines, entry.note, t);
    return lines.length ? lines : [t('admin.bookHistoryDetailGeneric')];
  }

  if (kind === 'cabinet_access_revoked') {
    const email = displayScalar((changes as { email?: unknown }).email, t);
    const by = displayScalar((changes as { revoked_by?: unknown }).revoked_by, t);
    lines.push(t('admin.bookHistoryDetailAccessRevokedEmail', { email }));
    lines.push(t('admin.bookHistoryDetailAccessRevokedBy', { by }));
    pushHumanNote(lines, entry.note, t);
    return lines;
  }

  if (
    kind === 'access_email_change_requested' ||
    kind === 'access_email_change_confirmed' ||
    kind === 'access_email_change_cancelled'
  ) {
    const oldEmail = (changes as { old_email?: unknown }).old_email;
    const newEmail = (changes as { new_email?: unknown }).new_email;
    if (oldEmail != null || newEmail != null) {
      lines.push(
        t('admin.bookHistoryDetailAccessEmailChange', {
          from: displayScalar(oldEmail, t),
          to: displayScalar(newEmail, t),
        }),
      );
    }
    const by =
      (changes as { confirmed_by?: unknown }).confirmed_by ??
      (changes as { initiated_by?: unknown }).initiated_by ??
      (changes as { by?: unknown }).by;
    if (by != null) {
      lines.push(t('admin.bookHistoryDetailAccessEmailBy', { by: displayScalar(by, t) }));
    }
    pushHumanNote(lines, entry.note, t);
    return lines.length ? lines : [t('admin.bookHistoryDetailGeneric')];
  }

  if (kind === 'clear_review_required') {
    const by = displayScalar((changes as { cleared_by?: unknown }).cleared_by, t);
    lines.push(t('admin.bookHistoryDetailReviewClearedBy', { by }));
    const clearedNote = (changes as { note?: unknown }).note;
    if (typeof clearedNote === 'string' && clearedNote.trim()) {
      lines.push(t('admin.bookHistoryDetailNote', { note: clearedNote.trim() }));
    }
    pushHumanNote(lines, entry.note, t);
    return lines;
  }

  if (
    kind === 'transfer_approved_card_stays_approved' ||
    kind === 'transfer_approved_clears_card_approval' ||
    kind === 'transfer_approved_book_review_required'
  ) {
    lines.push(t('admin.bookHistoryDetailTransferBookStatus'));
    pushHumanNote(lines, entry.note, t);
    return lines;
  }

  if ('snapshot' in changes && changes.snapshot && typeof changes.snapshot === 'object') {
    const snap = changes.snapshot as Record<string, unknown>;
    if (String(entry.entity).toLowerCase() === 'owner') {
      lines.push(
        t('admin.bookHistoryDetailOwnerSnapshot', {
          name: ownerDisplayName(snap, t),
        }),
      );
    } else {
      const apt = snap.apartment_number != null ? String(snap.apartment_number) : '';
      if (apt) {
        lines.push(t('admin.bookHistoryDetailAptSnapshot', { n: apt }));
      } else {
        lines.push(t('admin.bookHistoryDetailCreated'));
      }
    }
  } else {
    for (const [key, raw] of Object.entries(changes)) {
      if (key === 'snapshot' || HIDDEN_HISTORY_KEYS.has(key)) continue;
      if (!isDiffPair(raw)) {
        // Never dump raw JSON / unmapped technical keys into the UI.
        if (raw != null && typeof raw === 'object') continue;
        if (!(key in FIELD_LABEL_KEYS)) continue;
        lines.push(`${fieldLabel(key, t)}: ${displayScalar(raw, t)}`);
        continue;
      }
      lines.push(
        t('admin.bookHistoryDetailChange', {
          field: fieldLabel(key, t),
          from: displayScalar(raw.old, t),
          to: displayScalar(raw.new, t),
        }),
      );
    }
  }

  pushHumanNote(lines, entry.note, t);

  if (lines.length === 0) lines.push(t('admin.bookHistoryDetailGeneric'));
  return lines;
}

export function presentPropertyBookHistoryEntry(
  entry: PropertyBookHistoryEntry,
  apartmentNumber: string | null | undefined,
  t: PropertyBookHistoryTranslate,
): { title: string; details: string[] } {
  return {
    title: propertyBookHistoryTitle(entry, apartmentNumber, t),
    details: propertyBookHistoryDetails(entry, t),
  };
}
