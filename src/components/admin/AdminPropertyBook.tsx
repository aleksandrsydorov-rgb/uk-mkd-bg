'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import {
  BOOK_ENTITY_KINDS,
  BOOK_PURPOSE_VALUES,
  EMPTY_PROPERTY_BOOK_LIST_FILTERS,
  OWNERSHIP_TYPES,
  isBookPurposeValue,
  canSeePropertyBookAdmin,
  collectPropertyBookFilterOptions,
  downloadPropertyBookExcelTemplate,
  filterPropertyBookListRows,
  parsePropertyBookWorkbook,
  propertyBookListFiltersActive,
  type BookEntityKind,
  type OwnershipType,
  type PropertyBookClarificationIssue,
  type PropertyBookListFilters,
  type PropertyBookListRow,
} from '@/lib/propertyBookAdmin';
import { resolveBookInviteRowState } from '@/lib/propertyBookInviteStatus';
function bookRowReviewRequired(row: PropertyBookListRow): boolean {
  return (
    row.book_review_required === true ||
    row.clarification?.book_review_required === true ||
    (row.clarification?.issues ?? []).some(
      (i) => String((i as { code?: string }).code ?? '') === 'post_transfer_review',
    )
  );
}

function bookStatusBadge(row: PropertyBookListRow, t: (k: string) => string): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info';
} {
  // Post-transfer / owner-change review outranks a stale «утверждена» badge.
  if (bookRowReviewRequired(row)) {
    return { label: t('admin.bookNeedsClarification'), tone: 'warning' };
  }
  // Formal first-approval only (never treat legacy access as approved).
  if (row.book_card_approved === true || row.book_card_approved_at) {
    return { label: t('admin.bookCardApproved'), tone: 'success' };
  }
  // Preserve legacy designation — readiness ≠ approval and does not invent approval.
  if (row.book_card_legacy_access === true) {
    return { label: t('admin.bookCardLegacyAccess'), tone: 'neutral' };
  }
  // Same blockers as the card «Утвердить» button (ideal parts empty OK).
  if (bookListRowHasApproveBlockers(row)) {
    return { label: t('admin.bookNeedsClarification'), tone: 'warning' };
  }
  return { label: t('admin.bookReadyToApprove'), tone: 'info' };
}

function formatBookOwnersCount(
  count: number,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  if (count <= 0) return '—';
  if (count === 1) return t('admin.bookOwnersCountOne');
  return t('admin.bookOwnersCountMany', { n: count });
}

function bookRowClarificationTooltip(
  row: PropertyBookListRow,
  t: (k: string) => string,
): string | null {
  const issues = (row.clarification?.issues ?? []) as PropertyBookClarificationIssue[];
  if (issues.length === 0) return null;
  const parts = issues
    .map((i) => {
      const code = String(i.code ?? i.field ?? '').trim();
      if (!code) return '';
      const labelKey = `admin.bookIssue_${code}`;
      const label = t(labelKey);
      return label === labelKey ? code : label;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join('; ') : null;
}

import { FileSpreadsheet, Info, Pencil, RefreshCw } from 'lucide-react';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  AdminInfoRow,
  adminCardClass,
  adminCardPad,
  adminInfoGridClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import {
  AdminUtilityRegisterFiltersBar,
  utilityRegisterFilterLabelClass,
  utilityRegisterFilterSelectClass,
} from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { formatSupportFeeSectionBlock } from '@/lib/supportFeeRegister';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';

type CardTab = 'apartment' | 'owners' | 'invites' | 'history';

const CARD_TABS: CardTab[] = ['apartment', 'owners', 'invites', 'history'];

/** Map clarification / validation codes to the card tab that owns the field. */
function cardTabForIssueCode(code: string): CardTab {
  const c = code.toLowerCase();
  if (c === 'post_transfer_review' || c === 'book_review_required') {
    return 'apartment';
  }
  if (
    c.includes('object_ideal') ||
    c === 'ideal_parts_percent' ||
    c === 'ideal_parts_source' ||
    c === 'ideal_parts_note' ||
    (c.includes('ideal_parts') && !c.includes('owner_ideal'))
  ) {
    return 'apartment';
  }
  if (
    c.includes('owner') ||
    c.includes('ownership') ||
    c.includes('entity') ||
    c.includes('eik') ||
    c.includes('email') ||
    c.includes('share') ||
    c === 'shares_must_sum_100' ||
    c === 'sole_share_must_be_100' ||
    c === 'legal_must_own_100' ||
    c === 'sole_requires_one_owner' ||
    c === 'shared_requires_two_owners' ||
    c === 'mixed_natural_legal_forbidden' ||
    c.includes('natural_name') ||
    c.includes('legal_name') ||
    c.includes('sole_trader') ||
    c.includes('mixed')
  ) {
    return 'owners';
  }
  return 'apartment';
}

const shortFieldClass = `${adminFieldClass} max-w-[12rem]`;
const midFieldClass = `${adminFieldClass} max-w-sm`;
import { AdminModal } from '@/components/admin/AdminModal';
import { StatusBadge } from '@/components/account/ownerUi';
import { buildInviteAbsoluteUrl } from '@/lib/publicAppUrl';
import {
  emailCoreCancelPb1InviteOutbox,
  emailCoreNotifyPb1Invite,
} from '@/lib/emailCoreAdapters';
import { presentPropertyBookHistoryEntry } from '@/lib/propertyBookHistory';
import { formatIdealPartsPercent, ownershipComposition } from '@/lib/propertyBook';
import { formatAreaSqm } from '@/lib/utilities';
import {
  bookListRowHasApproveBlockers,
  buildBookApproveIssues,
  bookApproveFieldHintKey,
  countBookApproveIssuesByTab,
  firstBookApproveIssue,
  type BookApproveIssue,
} from '@/lib/propertyBookApproveIssues';
import {
  computeOwnerVoteWeightPercent,
  parseOptionalPercent,
} from '@/lib/propertyBookVoteWeight';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { normalizeFirstRunErrors, type FirstRunErrorRow } from '@/lib/firstRun';
import { presentImportReason } from '@/lib/firstRunUserMessage';
import { FirstRunErrorTable } from '@/components/admin/FirstRunSteps';
import { formatPropertyIdentity, formatPropertyIdentityFromList } from '@/lib/propertyIdentity';
import {
  bookCardChangeFieldLabelKey,
  formatBookCardChangeValue,
  parseBookCardChangeDiff,
  type BookCardChangeProposal,
} from '@/lib/bookCardChange';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
};

type OwnerForm = {
  id?: number | null;
  entity_kind: BookEntityKind | '';
  first_name: string;
  middle_name: string;
  last_name: string;
  entity_name: string;
  eik_bulstat: string;
  email: string;
  phone: string;
  phone_secondary: string;
  ownership_share_percent: string;
  ideal_parts_percent: string;
  /** Owner attested cabinet data (not edited in Book form). */
  owner_data_confirmed_at?: string | null;
  /** Cabinet access for this apartment link (from Book owner row). */
  voting_eligible?: boolean;
  cabinet_access_revoked?: boolean;
};

const approveWarnFieldClass =
  'border-amber-400/90 focus-visible:border-amber-500 focus-visible:ring-amber-400/30';
const approveWarnHintClass = 'text-xs text-amber-800';
const approveWarnRowClass = 'rounded-lg ring-1 ring-amber-300/70 bg-amber-50/40';

const emptyOwner = (): OwnerForm => ({
  id: null,
  entity_kind: 'natural_person',
  first_name: '',
  middle_name: '',
  last_name: '',
  entity_name: '',
  eik_bulstat: '',
  email: '',
  phone: '',
  phone_secondary: '',
  ownership_share_percent: '100',
  ideal_parts_percent: '',
});

/** Stable percent string for dirty-compare (avoids 100 vs 100.000000 false dirty). */
function formatShareInput(v: unknown): string {
  if (v == null || v === '') return '';
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n)) return String(v);
  return String(parseFloat(n.toFixed(6)));
}

function mapOwnerFromRpc(o: Record<string, unknown>): OwnerForm {
  const rawKind = String(o.entity_kind ?? '').trim();
  return {
    id: o.id != null ? Number(o.id) : null,
    entity_kind: (rawKind || '') as BookEntityKind | '',
    first_name: String(o.first_name ?? ''),
    middle_name: String(o.middle_name ?? ''),
    last_name: String(o.last_name ?? ''),
    entity_name: String(o.entity_name ?? ''),
    eik_bulstat: String(o.eik_bulstat ?? ''),
    email: String(o.email ?? ''),
    phone: String(o.phone ?? ''),
    phone_secondary: String(o.phone_secondary ?? ''),
    ownership_share_percent: formatShareInput(o.ownership_share_percent),
    ideal_parts_percent: formatShareInput(o.ideal_parts_percent),
    owner_data_confirmed_at:
      o.owner_data_confirmed_at != null && String(o.owner_data_confirmed_at).trim()
        ? String(o.owner_data_confirmed_at)
        : null,
    voting_eligible: Boolean(o.voting_eligible),
    cabinet_access_revoked:
      o.cabinet_access_revoked_at != null && String(o.cabinet_access_revoked_at).trim() !== '',
  };
}

function aptLabel(v: string | number | null | undefined) {
  return String(v ?? '');
}

function serializeCardDraft(args: {
  apartmentNumber: string;
  floor: string;
  sectionCode: string;
  blockCode: string;
  purpose: string;
  areaSqm: string;
  livingAreaSqm: string;
  idealParts: string;
  idealPartsSource: string;
  idealPartsNote: string;
  ownershipType: OwnershipType | '';
  owners: OwnerForm[];
}) {
  return JSON.stringify({
    apartmentNumber: args.apartmentNumber,
    floor: args.floor,
    sectionCode: args.sectionCode,
    blockCode: args.blockCode,
    purpose: args.purpose,
    areaSqm: args.areaSqm,
    livingAreaSqm: args.livingAreaSqm,
    idealParts: formatShareInput(args.idealParts),
    idealPartsSource: args.idealPartsSource,
    idealPartsNote: args.idealPartsNote,
    ownershipType: args.ownershipType,
    owners: args.owners.map((o) => ({
      id: o.id ?? null,
      entity_kind: o.entity_kind,
      first_name: o.first_name,
      middle_name: o.middle_name,
      last_name: o.last_name,
      entity_name: o.entity_name,
      eik_bulstat: o.eik_bulstat,
      email: o.email,
      phone: o.phone,
      phone_secondary: o.phone_secondary,
      ownership_share_percent: formatShareInput(o.ownership_share_percent),
      ideal_parts_percent: formatShareInput(o.ideal_parts_percent),
    })),
  });
}

function parseCardDraft(raw: string): {
  apartmentNumber: string;
  floor: string;
  sectionCode: string;
  blockCode: string;
  purpose: string;
  areaSqm: string;
  livingAreaSqm: string;
  idealParts: string;
  idealPartsSource: string;
  idealPartsNote: string;
  ownershipType: OwnershipType | '';
  owners: OwnerForm[];
} {
  const d = JSON.parse(raw) as {
    apartmentNumber?: string;
    floor?: string;
    sectionCode?: string;
    blockCode?: string;
    purpose?: string;
    areaSqm?: string;
    livingAreaSqm?: string;
    idealParts?: string;
    idealPartsSource?: string;
    idealPartsNote?: string;
    ownershipType?: OwnershipType | '';
    owners?: Array<Partial<OwnerForm>>;
  };
  return {
    apartmentNumber: String(d.apartmentNumber ?? ''),
    floor: String(d.floor ?? ''),
    sectionCode: String(d.sectionCode ?? ''),
    blockCode: String(d.blockCode ?? ''),
    purpose: String(d.purpose ?? ''),
    areaSqm: String(d.areaSqm ?? ''),
    livingAreaSqm: String(d.livingAreaSqm ?? ''),
    idealParts: String(d.idealParts ?? ''),
    idealPartsSource: String(d.idealPartsSource ?? ''),
    idealPartsNote: String(d.idealPartsNote ?? ''),
    ownershipType:
      d.ownershipType === 'shared' ? 'shared' : d.ownershipType === 'sole' ? 'sole' : '',
    owners: (d.owners ?? []).map((o) =>
      mapOwnerFromRpc({
        ...o,
        id: o.id ?? null,
        entity_kind: o.entity_kind,
        phone_secondary: o.phone_secondary ?? '',
      }),
    ),
  };
}

function emptyValueClass(isEmpty: boolean) {
  return isEmpty ? 'italic font-normal text-muted' : '';
}

function displayValue(raw: string | null | undefined, emptyLabel: string) {
  const v = String(raw ?? '').trim();
  return v || emptyLabel;
}

function ownerDisplayName(o: OwnerForm, fallback: string) {
  const name = [o.first_name, o.middle_name, o.last_name, o.entity_name]
    .map((x) => x.trim())
    .filter(Boolean)
    .join(' ');
  return name || o.email.trim() || fallback;
}

function ownersShareSum(owners: OwnerForm[]): number {
  return owners.reduce((acc, o) => {
    const n = parseOptionalPercent(o.ownership_share_percent);
    return n != null ? acc + n : acc;
  }, 0);
}

function bookApproveIssueLabel(
  code: string,
  t: (key: string, params?: Record<string, string | number>) => string,
  locale: string,
  shareSum: number | null | undefined,
): string {
  const sumFmt =
    shareSum != null && Number.isFinite(shareSum)
      ? (formatIdealPartsPercent(String(shareSum), locale) ?? String(shareSum))
      : '—';
  const withSum =
    code === 'shares_must_sum_100' ||
    code === 'sole_share_must_be_100' ||
    code === 'legal_must_own_100';
  const labelKey = `admin.bookIssue_${code}`;
  const label = withSum ? t(labelKey, { sum: sumFmt }) : t(labelKey);
  return label === labelKey ? code : label;
}

function formatBookAreaDisplay(raw: string, locale: string, sqmLabel: string, empty: string) {
  const n = Number(String(raw).trim().replace(/\s/g, '').replace(',', '.'));
  if (!String(raw).trim()) return empty;
  if (!Number.isFinite(n)) return `${raw.trim()} ${sqmLabel}`;
  const formatted = formatAreaSqm(n, locale);
  return formatted != null ? `${formatted} ${sqmLabel}` : `${raw.trim()} ${sqmLabel}`;
}

/** Ideal-parts area (м²) = object area − living area. Null when inputs are incomplete or invalid. */
function idealPartsAreaFromBook(areaRaw: string, livingRaw: string): number | null {
  if (!String(areaRaw).trim() || !String(livingRaw).trim()) return null;
  const area = Number(String(areaRaw).trim().replace(/\s/g, '').replace(',', '.'));
  const living = Number(String(livingRaw).trim().replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(area) || !Number.isFinite(living)) return null;
  if (living < 0 || area < 0 || living > area + 1e-9) return null;
  return Math.round((area - living) * 100) / 100;
}

export function AdminPropertyBook({
  supabase,
  properties,
  staffRole,
  focusPropertyId = '',
  focusToken = 0,
  onDeepLinkCardClose,
  presentation = 'full',
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
  /** Open this property card once (apartments → Book deep-link by stable id). */
  focusPropertyId?: number | '';
  /** Bumps when the same id should be opened again. */
  focusToken?: number;
  /** When the deep-linked card closes, return the user to apartments. */
  onDeepLinkCardClose?: () => void;
  /**
   * `full` — registry + card (default Book section).
   * `cardOverlay` — same card modal only, for embedding over another admin section
   * (e.g. User Activation) without navigating to Book.
   */
  presentation?: 'full' | 'cardOverlay';
}) {
  const cardOnly = presentation === 'cardOverlay';
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const canSee = canSeePropertyBookAdmin(staffRole);
  const [rows, setRows] = useState<PropertyBookListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedOwnerComposition, setLoadedOwnerComposition] = useState<string>('empty');
  const [success, setSuccess] = useState<string | null>(null);
  const [listFilters, setListFilters] = useState<PropertyBookListFilters>(
    EMPTY_PROPERTY_BOOK_LIST_FILTERS,
  );

  const [selectedId, setSelectedId] = useState<number | ''>('');
  const [openCardChange, setOpenCardChange] = useState<BookCardChangeProposal | null>(null);
  const [apartmentNumber, setApartmentNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [sectionCode, setSectionCode] = useState('');
  const [blockCode, setBlockCode] = useState('');
  const [purpose, setPurpose] = useState('');
  const [areaSqm, setAreaSqm] = useState('');
  const [livingAreaSqm, setLivingAreaSqm] = useState('');
  const [idealParts, setIdealParts] = useState('');
  const [idealPartsSource, setIdealPartsSource] = useState('');
  const [idealPartsNote, setIdealPartsNote] = useState('');
  const [ownershipType, setOwnershipType] = useState<OwnershipType | ''>('');
  const [owners, setOwners] = useState<OwnerForm[]>([emptyOwner()]);
  const [cardApproved, setCardApproved] = useState(false);
  const [cardReviewRequired, setCardReviewRequired] = useState(false);
  const [cardLegacyAccess, setCardLegacyAccess] = useState(false);
  const [cardVersion, setCardVersion] = useState(0);
  const [staleConflict, setStaleConflict] = useState(false);
  const [cardValidation, setCardValidation] = useState<{
    ok?: boolean;
    errors?: string[];
    warnings?: string[];
    share_sum?: number;
  } | null>(null);
  const [changeLog, setChangeLog] = useState<
    Array<{
      id: string;
      changed_at: string;
      changed_by_email: string | null;
      entity: string;
      action: string;
      changes: Record<string, unknown>;
    }>
  >([]);
  const [importErrors, setImportErrors] = useState<string | null>(null);
  const [importErrorRows, setImportErrorRows] = useState<FirstRunErrorRow[]>([]);
  const [inviteOwnerId, setInviteOwnerId] = useState<number | ''>('');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [invites, setInvites] = useState<
    Array<{
      id: string;
      email: string;
      status: string;
      expires_at: string;
      created_at: string;
      registry_people_id?: number | null;
      delivery_status?: string | null;
      delivery_channel?: string | null;
    }>
  >([]);
  /** Server Email Core ready (`admin_get_email_settings.sending_ready`) — not a UI guess. */
  const [emailModuleReady, setEmailModuleReady] = useState<boolean | null>(null);
  const [importAllowCreate, setImportAllowCreate] = useState(false);
  const [importAllowOverwrite, setImportAllowOverwrite] = useState(false);
  const [importPreview, setImportPreview] = useState<string | null>(null);
  const [massFloor, setMassFloor] = useState('');
  const [massSection, setMassSection] = useState('');
  const [massBlock, setMassBlock] = useState('');
  const [massResult, setMassResult] = useState<{
    dry_run: boolean;
    property_count: number;
    created_count: number;
    skipped_count: number;
    created: Array<{
      property_id: number;
      apartment_number: string;
      email: string;
      token?: string;
      status?: string;
    }>;
    skipped: Array<{
      property_id: number;
      apartment_number: string;
      email: string | null;
      reason: string;
    }>;
  } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [massConfirmAll, setMassConfirmAll] = useState(false);
  const [cardBaseline, setCardBaseline] = useState<string | null>(null);
  const [cardTab, setCardTab] = useState<CardTab>('apartment');
  const [cardEditing, setCardEditing] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [emailChangeOwnerId, setEmailChangeOwnerId] = useState<number | null>(null);
  const [emailChangeNew, setEmailChangeNew] = useState('');
  const [emailChangeNote, setEmailChangeNote] = useState('');
  const [emailChangeAttest, setEmailChangeAttest] = useState('');
  const [emailChangePending, setEmailChangePending] = useState<{
    id: number;
    registry_people_id: number;
    old_email: string | null;
    new_email: string;
    status: string;
    auth_user_exists_for_new?: boolean;
    confirmation_token?: string;
  } | null>(null);
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const importBtnRef = useRef<HTMLButtonElement>(null);
  const inviteBtnRef = useRef<HTMLButtonElement>(null);
  const rowFocusRef = useRef<HTMLElement | null>(null);
  const aptNoRef = useRef<HTMLInputElement>(null);
  const purposeRef = useRef<HTMLSelectElement>(null);
  const areaRef = useRef<HTMLInputElement>(null);
  const livingAreaRef = useRef<HTMLInputElement>(null);
  const idealPartsRef = useRef<HTMLInputElement>(null);
  const ownershipTypeRef = useRef<HTMLSelectElement>(null);

  const massFiltersEmpty =
    !massFloor.trim() && !massSection.trim() && !massBlock.trim();
  const cardDirty =
    selectedId !== '' &&
    cardBaseline != null &&
    serializeCardDraft({
      apartmentNumber,
      floor,
      sectionCode,
      blockCode,
      purpose,
      areaSqm,
      livingAreaSqm,
      idealParts,
      idealPartsSource,
      idealPartsNote,
      ownershipType,
      owners,
    }) !== cardBaseline;
  const importPrepared =
    importFile != null ||
    importPreview != null ||
    importErrorRows.length > 0 ||
    Boolean(importErrors);

  useEffect(() => {
    if (!cardDirty && !importPrepared) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [cardDirty, importPrepared]);

  const sortedProps = useMemo(
    () =>
      [...properties].sort(
        (a, b) => Number(a.apartment_number) - Number(b.apartment_number),
      ),
    [properties],
  );

  const filterOptions = useMemo(() => collectPropertyBookFilterOptions(rows), [rows]);

  const approveIssues = useMemo(() => {
    if (cardApproved) return [] as BookApproveIssue[];
    const serverCodes = [
      ...(cardValidation?.errors ?? []).map(String),
      ...(cardValidation?.warnings ?? []).map(String),
    ];
    return buildBookApproveIssues({
      purpose,
      areaSqm,
      idealParts,
      ownershipType,
      owners,
      serverCodes,
    });
  }, [
    cardApproved,
    cardValidation,
    purpose,
    areaSqm,
    idealParts,
    ownershipType,
    owners,
  ]);

  const approveIssueCounts = useMemo(
    () => countBookApproveIssuesByTab(approveIssues),
    [approveIssues],
  );

  const approveIssueTotal = approveIssues.length;

  function approveIssueFor(
    field: string,
    ownerIndex?: number,
  ): BookApproveIssue | undefined {
    return approveIssues.find(
      (i) =>
        i.field === field &&
        (ownerIndex == null ? i.ownerIndex == null : i.ownerIndex === ownerIndex),
    );
  }

  function approveHint(code: string): string {
    const key = `admin.${bookApproveFieldHintKey(code)}`;
    const label = t(key);
    return label === key ? t('admin.bookFieldHint_generic') : label;
  }

  function jumpToApproveIssue(issue: BookApproveIssue, opts?: { forceEdit?: boolean }) {
    const goEdit = opts?.forceEdit || !cardEditing;
    if (goEdit && !cardEditing) {
      setCardEditing(true);
    }
    setCardTab(issue.tab === 'history' ? 'apartment' : issue.tab);
    window.setTimeout(() => {
      const sel =
        issue.ownerIndex != null
          ? `[data-book-field="${issue.field}"][data-owner-index="${issue.ownerIndex}"]`
          : `[data-book-field="${issue.field}"]`;
      const el = document.querySelector<HTMLElement>(sel);
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (typeof (el as HTMLInputElement).focus === 'function') {
          (el as HTMLInputElement).focus();
        }
      } else if (issue.field === 'owners') {
        document
          .querySelector<HTMLElement>('[data-book-field="owners"]')
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else if (issue.field === 'share_sum') {
        document
          .querySelector<HTMLElement>('[data-book-field="share_sum"]')
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, goEdit && !cardEditing ? 80 : 40);
  }

  function jumpToFirstApproveIssue() {
    const first = firstBookApproveIssue(approveIssues);
    if (!first) return;
    jumpToApproveIssue(first, { forceEdit: true });
  }

  const bookBlockFilterOptions = useMemo(() => {
    const section = listFilters.section.trim();
    if (!section) return filterOptions.blocks;
    const blocks = new Set<string>();
    for (const row of rows) {
      if (String(row.section_code ?? '').trim() !== section) continue;
      const block = String(row.block_code ?? '').trim();
      if (block) blocks.add(block);
    }
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    return [...blocks].sort(collator.compare);
  }, [rows, listFilters.section, filterOptions.blocks]);
  const filtered = useMemo(
    () => filterPropertyBookListRows(rows, listFilters),
    [rows, listFilters],
  );
  const filtersActive = propertyBookListFiltersActive(listFilters);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_list_property_book', {
        p_limit: 1000,
      });
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'admin_list_property_book')) {
          setRows([]);
          setError(t('admin.bookMigrationNeeded'));
          return;
        }
        throw rpcErr;
      }
      setRows((data as PropertyBookListRow[] | null) ?? []);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    // Overlay mode opens one card via RPC; skip registry list fetch.
    if (canSee && !cardOnly) void load();
  }, [canSee, load, cardOnly]);

  // Invites tab: refresh mail readiness + invite list only — never create tokens/emails on open.
  useEffect(() => {
    if (!selectedId || cardTab !== 'invites') return;
    void refreshEmailModuleReady();
    void refreshInvitesForSelected();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional tab-enter refresh
  }, [cardTab, selectedId]);

  const deepLinkCardRef = useRef(false);

  // Apartments Object-tab / list pencil / UA overlay: open exact Book card by property id.
  useEffect(() => {
    if (focusPropertyId == null || focusPropertyId === '') return;
    const id = Number(focusPropertyId);
    if (!Number.isFinite(id) || id <= 0) return;
    deepLinkCardRef.current = true;
    void openProperty(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once per focus token/id
  }, [focusPropertyId, focusToken]);

  async function openProperty(id: number, opts?: { preferTab?: CardTab }) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_get_property_book', {
        p_property_id: id,
      });
      if (rpcErr) throw rpcErr;
      const payload = data as {
        property: {
          id: number;
          apartment_number?: number | string | null;
          floor?: number | null;
          section_code?: string | null;
          block_code?: string | null;
          purpose: string | null;
          area_sqm: number | null;
          living_area_sqm?: number | null;
          ideal_parts_percent: number | null;
          ideal_parts_source?: string | null;
          ideal_parts_note?: string | null;
          ownership_type: string | null;
          book_card_approved?: boolean;
          book_card_approved_at?: string | null;
          book_card_legacy_access?: boolean;
          book_card_version?: number | null;
          book_review_required?: boolean;
        };
        owners: Array<Record<string, unknown>>;
        validation?: {
          ok?: boolean;
          errors?: string[];
          warnings?: string[];
          share_sum?: number;
        };
        approval_blockers?: string[];
      };
      setSelectedId(id);
      setCardTab(opts?.preferTab ?? 'apartment');
      setCardEditing(false);
      setFieldErrors({});
      setStaleConflict(false);
      setCardApproved(
        payload.property.book_card_approved === true ||
          payload.property.book_card_approved_at != null,
      );
      setCardReviewRequired(payload.property.book_review_required === true);
      setCardLegacyAccess(payload.property.book_card_legacy_access === true);
      setCardVersion(Number(payload.property.book_card_version ?? 0));
      setCardValidation(payload.validation ?? null);
      setApartmentNumber(
        payload.property.apartment_number != null
          ? String(payload.property.apartment_number)
          : '',
      );
      setFloor(payload.property.floor != null ? String(payload.property.floor) : '');
      setSectionCode(payload.property.section_code ?? '');
      setBlockCode(payload.property.block_code ?? '');
      setPurpose(payload.property.purpose ?? '');
      setAreaSqm(payload.property.area_sqm != null ? String(payload.property.area_sqm) : '');
      setLivingAreaSqm(
        payload.property.living_area_sqm != null ? String(payload.property.living_area_sqm) : '',
      );
      setIdealParts(
        payload.property.ideal_parts_percent != null
          ? String(payload.property.ideal_parts_percent)
          : '',
      );
      setIdealPartsSource(payload.property.ideal_parts_source ?? '');
      setIdealPartsNote(payload.property.ideal_parts_note ?? '');
      // Do not invent ownership_type when DB has null.
      setOwnershipType(
        payload.property.ownership_type === 'shared'
          ? 'shared'
          : payload.property.ownership_type === 'sole'
            ? 'sole'
            : '',
      );
      const mapped = (payload.owners ?? []).map((o) => mapOwnerFromRpc(o as Record<string, unknown>));
      setOwners(mapped.length > 0 ? mapped : [emptyOwner()]);
      setLoadedOwnerComposition(ownershipComposition(mapped.map((o) => o.entity_kind)));
      setInviteOwnerId(mapped.find((o) => o.id != null)?.id ?? '');
      const { data: invData, error: invErr } = await supabase.rpc('admin_list_property_invites', {
        p_property_id: id,
      });
      if (!invErr) {
        setInvites(mapInviteRows(invData));
      } else {
        setInvites([]);
      }
      await refreshEmailModuleReady();
      const { data: logData, error: logErr } = await supabase.rpc('admin_list_property_change_log', {
        p_property_id: id,
        p_limit: 40,
      });
      if (!logErr && Array.isArray(logData)) {
        setChangeLog(
          (logData as Array<Record<string, unknown>>).map((row) => ({
            id: String(row.id),
            changed_at: String(row.changed_at ?? ''),
            changed_by_email: row.changed_by_email != null ? String(row.changed_by_email) : null,
            entity: String(row.entity ?? 'property'),
            action: String(row.action ?? 'update'),
            changes: (row.changes as Record<string, unknown>) ?? {},
          })),
        );
      } else {
        setChangeLog([]);
      }
      setInviteLink(null);
      const mappedForBaseline =
        mapped.length > 0 ? mapped : [emptyOwner()];
      setCardBaseline(
        serializeCardDraft({
          apartmentNumber:
            payload.property.apartment_number != null
              ? String(payload.property.apartment_number)
              : '',
          floor: payload.property.floor != null ? String(payload.property.floor) : '',
          sectionCode: payload.property.section_code ?? '',
          blockCode: payload.property.block_code ?? '',
          purpose: payload.property.purpose ?? '',
          areaSqm: payload.property.area_sqm != null ? String(payload.property.area_sqm) : '',
          livingAreaSqm:
            payload.property.living_area_sqm != null
              ? String(payload.property.living_area_sqm)
              : '',
          idealParts:
            payload.property.ideal_parts_percent != null
              ? String(payload.property.ideal_parts_percent)
              : '',
          idealPartsSource: payload.property.ideal_parts_source ?? '',
          idealPartsNote: payload.property.ideal_parts_note ?? '',
          ownershipType:
            payload.property.ownership_type === 'shared'
              ? 'shared'
              : payload.property.ownership_type === 'sole'
                ? 'sole'
                : '',
          owners: mappedForBaseline,
        }),
      );
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  function mapInviteRows(invData: unknown) {
    return ((invData as Array<Record<string, unknown>>) ?? []).map((i) => ({
      id: String(i.id),
      email: String(i.email ?? ''),
      status: String(i.status ?? ''),
      expires_at: String(i.expires_at ?? ''),
      created_at: String(i.created_at ?? ''),
      registry_people_id: i.registry_people_id != null ? Number(i.registry_people_id) : null,
      delivery_status: i.delivery_status != null ? String(i.delivery_status) : null,
      delivery_channel: i.delivery_channel != null ? String(i.delivery_channel) : null,
    }));
  }

  async function refreshEmailModuleReady() {
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_get_email_settings');
      if (rpcErr) throw rpcErr;
      const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      // Trust server sending_ready (email_core_is_ready), not client env/token guesses.
      setEmailModuleReady(row.sending_ready === true && row.email_enabled === true);
    } catch {
      setEmailModuleReady(false);
    }
  }

  function inviteMailStatusLabel(delivery: string | null | undefined): string | null {
    const d = String(delivery ?? '')
      .trim()
      .toUpperCase();
    if (d === 'QUEUED') return t('admin.bookInviteMailStatus_queued');
    if (d === 'SENT' || d === 'ACCEPTED') return t('admin.bookInviteMailStatus_sent');
    if (d === 'FAILED') return t('admin.bookInviteMailStatus_failed');
    return null;
  }

  function latestInviteForOwner(ownerId: number, email: string) {
    const emailNorm = email.trim().toLowerCase();
    const matched = invites.filter(
      (inv) =>
        inv.registry_people_id === ownerId ||
        (emailNorm && inv.email.trim().toLowerCase() === emailNorm),
    );
    if (matched.length === 0) return null;
    const rank = (s: string) =>
      s === 'pending' ? 0 : s === 'accepted' ? 1 : s === 'expired' ? 2 : 3;
    return [...matched].sort((a, b) => {
      const rd = rank(a.status) - rank(b.status);
      if (rd !== 0) return rd;
      return String(b.created_at).localeCompare(String(a.created_at));
    })[0];
  }

  async function refreshInvitesForSelected() {
    if (!selectedId) return;
    const { data: invData } = await supabase.rpc('admin_list_property_invites', {
      p_property_id: selectedId,
    });
    setInvites(mapInviteRows(invData));
  }

  async function applyInviteLinkResult(payload: {
    id?: string;
    token?: string;
    email?: string;
    delivery_status?: string;
  }) {
    const token = String(payload.token ?? '');
    const browserOrigin =
      typeof window !== 'undefined' ? String(window.location?.origin ?? '') : null;
    const link = buildInviteAbsoluteUrl(token, undefined, browserOrigin);
    const inviteId = String(payload.id ?? '');
    setInviteLink(link);
    let honesty = 'COPY_LINK';
    const mailOn = emailModuleReady === true;
    if (mailOn) {
      try {
        const { isPublicInviteUrl } = await import('@/lib/publicAppUrl');
        if (!token || !isPublicInviteUrl(link)) {
          honesty = 'FAILED';
          setError(t('admin.uaInviteLinkNotPublic'));
        } else {
          const notify = await emailCoreNotifyPb1Invite(supabase, {
            inviteId: inviteId || token,
            toEmail: String(payload.email ?? ''),
            inviteLink: link,
            apartment: apartmentNumber || null,
            locale: 'bg',
          });
          honesty = String(notify.honesty ?? 'QUEUED');
          if (notify.honesty === 'FAILED' || notify.errorCode) {
            honesty = 'FAILED';
            setError(t('admin.uaInviteLinkNotPublic'));
          }
        }
      } catch {
        honesty = 'FAILED';
      }
    } else {
      honesty = 'COPY_LINK';
    }
    if (inviteId) {
      try {
        await supabase.rpc('admin_set_property_invite_delivery' as never, {
          p_invite_id: inviteId,
          p_delivery_status: honesty,
          p_delivery_channel: mailOn && honesty !== 'COPY_LINK' ? 'email' : 'copy_link',
        } as never);
      } catch {
        /* list refresh still shows invite; delivery badge may stay COPY_LINK */
      }
    }
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      /* clipboard optional */
    }
    const linkMsg = t('admin.bookInviteLinkCopied');
    const emailMsg = !mailOn
      ? t('admin.bookInviteEmailNotSent')
      : honesty === 'FAILED'
        ? t('admin.bookInviteEmailError')
        : honesty === 'QUEUED'
          ? t('admin.bookInviteEmailQueued')
          : honesty === 'SENT' || honesty === 'ACCEPTED'
            ? t('admin.bookInviteEmailSent')
            : t('admin.bookInviteEmailNotSent');
    setSuccess(`${linkMsg} ${emailMsg}`);
    await refreshInvitesForSelected();
  }

  async function resendOwnerInvite(inviteId: string) {
    if (!selectedId || !cardApproved) {
      setError(t('admin.bookInviteAfterApprove'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_resend_property_invite', {
        p_invite_id: inviteId,
      });
      if (rpcErr) throw rpcErr;
      await applyInviteLinkResult(
        data as { id?: string; token?: string; email?: string; delivery_status?: string },
      );
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  async function createOwnerInvite(registryPeopleId: number) {
    if (!selectedId) return;
    if (!cardApproved) {
      setError(t('admin.bookInviteAfterApprove'));
      return;
    }
    const owner = owners.find((o) => o.id === registryPeopleId);
    const existing = owner
      ? latestInviteForOwner(registryPeopleId, owner.email)
      : invites.find((inv) => inv.registry_people_id === registryPeopleId) ?? null;
    // Pending invite: reuse resend path — do not create a parallel invite/email.
    if (owner && resolveBookInviteRowState(owner, existing).kind === 'access_active') {
      setError(t('admin.bookInviteAccessActive'));
      return;
    }
    if (existing?.status === 'pending') {
      await resendOwnerInvite(existing.id);
      return;
    }
    setInviteOwnerId(registryPeopleId);
    setBusy(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_create_property_invite', {
        p_property_id: selectedId,
        p_registry_people_id: registryPeopleId,
      });
      if (rpcErr) throw rpcErr;
      await applyInviteLinkResult(
        data as {
          id?: string;
          token?: string;
          email?: string;
          email_sent?: boolean;
          delivery_status?: string;
        },
      );
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  function focusCardField(field: string) {
    const map: Record<string, HTMLElement | null | undefined> = {
      apartment_number: aptNoRef.current,
      purpose: purposeRef.current,
      area_sqm: areaRef.current,
      area: areaRef.current,
      living_area_sqm: livingAreaRef.current,
      ideal_parts_percent: idealPartsRef.current,
      object_ideal_parts: idealPartsRef.current,
      ownership_type: ownershipTypeRef.current,
    };
    const el = map[field];
    if (el && typeof el.focus === 'function') {
      window.setTimeout(() => el.focus(), 0);
    }
  }

  function applyCardDraft(raw: string) {
    const d = parseCardDraft(raw);
    setApartmentNumber(d.apartmentNumber);
    setFloor(d.floor);
    setSectionCode(d.sectionCode);
    setBlockCode(d.blockCode);
    setPurpose(d.purpose);
    setAreaSqm(d.areaSqm);
    setLivingAreaSqm(d.livingAreaSqm);
    setIdealParts(d.idealParts);
    setIdealPartsSource(d.idealPartsSource);
    setIdealPartsNote(d.idealPartsNote);
    setOwnershipType(d.ownershipType);
    setOwners(d.owners.length > 0 ? d.owners : [emptyOwner()]);
  }

  async function cancelCardEdit() {
    if (cardDirty) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('admin.bookUnsavedClose'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (cardBaseline) applyCardDraft(cardBaseline);
    setFieldErrors({});
    setError(null);
    setCardEditing(false);
  }

  function openCardTabForCodes(codes: string[]) {
    setCardEditing(true);
    for (const code of codes) {
      const tab = cardTabForIssueCode(code);
      if (tab !== 'apartment' || codes.length === 1) {
        setCardTab(tab);
        const field =
          code.includes('living_area')
            ? 'living_area_sqm'
            : code.includes('area')
            ? 'area_sqm'
            : code.includes('purpose')
              ? 'purpose'
              : code.includes('object_ideal') || code === 'ideal_parts_percent'
                ? 'ideal_parts_percent'
                : code.includes('ownership_type')
                  ? 'ownership_type'
                  : code.includes('share')
                    ? 'ownership_share_percent'
                    : code.includes('apartment')
                    ? 'apartment_number'
                    : '';
        if (field === 'ownership_share_percent') {
          window.setTimeout(() => {
            document
              .querySelector<HTMLElement>('[data-book-field="ownership_share_percent"]')
              ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            document
              .querySelector<HTMLInputElement>('[data-book-field="ownership_share_percent"]')
              ?.focus();
          }, 50);
        } else if (field) {
          focusCardField(field);
        }
        return tab;
      }
    }
    setCardTab('apartment');
    return 'apartment' as CardTab;
  }

  const loadOpenCardChange = useCallback(
    async (propertyId: number) => {
      try {
        const { data, error: rpcErr } = await supabase.rpc(
          'admin_get_open_book_card_change_for_property' as never,
          { p_property_id: propertyId } as never,
        );
        if (rpcErr) {
          setOpenCardChange(null);
          return;
        }
        if (data == null || data === 'null') {
          setOpenCardChange(null);
          return;
        }
        const r = data as Record<string, unknown>;
        setOpenCardChange({
          id: Number(r.id),
          property_id: Number(r.property_id),
          message_text: r.message_text != null ? String(r.message_text) : null,
          created_by_email: r.created_by_email != null ? String(r.created_by_email) : null,
          created_at: r.created_at != null ? String(r.created_at) : null,
          proposed_patch: parseBookCardChangeDiff(r.proposed_patch),
          status: r.status != null ? String(r.status) : 'open',
        });
      } catch {
        setOpenCardChange(null);
      }
    },
    [supabase],
  );

  useEffect(() => {
    if (typeof selectedId === 'number') {
      void loadOpenCardChange(selectedId);
    } else {
      setOpenCardChange(null);
    }
  }, [selectedId, loadOpenCardChange]);

  async function applyOpenCardChange() {
    if (!openCardChange) return;
    const ok = await confirm({
      title: t('admin.uaCardChangeApply'),
      description: t('admin.uaCardChangeApplied'),
      confirmLabel: t('admin.uaCardChangeApply'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_apply_owner_book_card_change' as never,
        { p_request_id: openCardChange.id, p_note: null } as never,
      );
      if (rpcErr) throw rpcErr;
      const payload = data as { book_review_required?: boolean } | null;
      setCardReviewRequired(payload?.book_review_required !== false);
      setOpenCardChange(null);
      const okMsg = t('admin.uaCardChangeApplied');
      await load();
      if (typeof selectedId === 'number') {
        await loadOpenCardChange(selectedId);
        await openProperty(selectedId, { preferTab: cardTab });
      }
      setSuccess(okMsg);
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  async function rejectOpenCardChange() {
    if (!openCardChange) return;
    const ok = await confirm({
      title: t('admin.uaCardChangeRejectTitle'),
      description: t('admin.uaCardChangeRejectBody'),
      confirmLabel: t('admin.uaCardChangeReject'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_reject_owner_book_card_change' as never,
        { p_request_id: openCardChange.id, p_note: null } as never,
      );
      if (rpcErr) throw rpcErr;
      const payload = data as { book_review_required?: boolean } | null;
      setCardReviewRequired(payload?.book_review_required === true);
      setOpenCardChange(null);
      const okMsg = t('admin.uaCardChangeRejected');
      await load();
      if (typeof selectedId === 'number') {
        await loadOpenCardChange(selectedId);
        await openProperty(selectedId, { preferTab: cardTab });
      }
      setSuccess(okMsg);
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  async function clearBookReviewRequired() {
    if (!selectedId) return;
    if (openCardChange) {
      setError(t('admin.uaCardChangeApply'));
      return;
    }
    const ok = await confirm({
      title: t('admin.bookClearReviewTitle'),
      description: t('admin.bookClearReviewBody'),
      confirmLabel: t('admin.uaCardChangeConfirmCard'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_clear_property_book_review_required', {
        p_property_id: selectedId,
        p_note: null,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.bookClearReviewDone'));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  function openEmailChange(ownerId: number) {
    const owner = owners.find((o) => o.id === ownerId);
    setEmailChangeOwnerId(ownerId);
    setEmailChangeNew('');
    setEmailChangeNote('');
    setEmailChangeAttest('');
    setEmailChangePending(null);
    setError(null);
    setSuccess(null);
    void (async () => {
      const { data } = await supabase
        .from('property_owner_access_email_changes')
        .select('id, registry_people_id, old_email, new_email, status')
        .eq('registry_people_id', ownerId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        setEmailChangePending({
          id: Number(data.id),
          registry_people_id: Number(data.registry_people_id),
          old_email: data.old_email != null ? String(data.old_email) : null,
          new_email: String(data.new_email),
          status: String(data.status),
        });
        setEmailChangeNew(String(data.new_email));
      } else if (owner) {
        setEmailChangeNew('');
      }
    })();
  }

  async function requestAccessEmailChange() {
    if (emailChangeOwnerId == null) return;
    const next = emailChangeNew.trim().toLowerCase();
    if (!next || !next.includes('@')) {
      setError(t('admin.bookAccessEmailInvalid'));
      return;
    }
    setEmailChangeBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_request_owner_access_email_change', {
        p_registry_people_id: emailChangeOwnerId,
        p_new_email: next,
        p_note: emailChangeNote.trim() || null,
      });
      if (rpcErr) throw rpcErr;
      const payload = data as Record<string, unknown>;
      setEmailChangePending({
        id: Number(payload.change_id),
        registry_people_id: Number(payload.registry_people_id),
        old_email: payload.old_email != null ? String(payload.old_email) : null,
        new_email: String(payload.new_email),
        status: String(payload.status ?? 'pending'),
        auth_user_exists_for_new: payload.auth_user_exists_for_new === true,
        confirmation_token:
          payload.confirmation_token != null ? String(payload.confirmation_token) : undefined,
      });
      setSuccess(
        payload.auth_user_exists_for_new === true
          ? t('admin.bookAccessEmailRequestedConflict')
          : t('admin.bookAccessEmailRequested'),
      );
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/email_already_owner_on_property/i.test(raw)) {
        setError(t('admin.bookAccessEmailConflictOnProperty'));
      } else if (/same email/i.test(raw)) {
        setError(t('admin.bookAccessEmailSame'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric'), t));
      }
    } finally {
      setEmailChangeBusy(false);
    }
  }

  async function confirmAccessEmailChange() {
    if (!emailChangePending) return;
    const useToken = Boolean(emailChangePending.confirmation_token);
    if (!useToken && !emailChangeAttest.trim()) {
      setError(t('admin.bookAccessEmailAttestRequired'));
      return;
    }
    setEmailChangeBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_confirm_owner_access_email_change', {
        p_change_id: emailChangePending.id,
        p_confirmation_token: useToken ? emailChangePending.confirmation_token! : null,
        p_attestation_note: useToken ? null : emailChangeAttest.trim(),
      });
      if (rpcErr) throw rpcErr;
      const payload = data as Record<string, unknown>;
      setSuccess(t('admin.bookAccessEmailConfirmed'));
      setEmailChangeOwnerId(null);
      setEmailChangePending(null);
      setEmailChangeNew('');
      setEmailChangeAttest('');
      await load();
      if (selectedId !== '' && payload.new_email) {
        // reload card owners via load already; keep invite hint visible
      }
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/email_already_owner_on_property/i.test(raw)) {
        setError(t('admin.bookAccessEmailConflictOnProperty'));
      } else if (/expired/i.test(raw)) {
        setError(t('admin.bookAccessEmailExpired'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric'), t));
      }
    } finally {
      setEmailChangeBusy(false);
    }
  }

  async function cancelAccessEmailChange() {
    if (!emailChangePending) {
      setEmailChangeOwnerId(null);
      return;
    }
    setEmailChangeBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_cancel_owner_access_email_change', {
        p_change_id: emailChangePending.id,
      });
      if (rpcErr) throw rpcErr;
      setEmailChangePending(null);
      setEmailChangeOwnerId(null);
      setSuccess(t('admin.bookAccessEmailCancelled'));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setEmailChangeBusy(false);
    }
  }

  async function approveCard() {
    if (!selectedId || cardApproved) return;
    if (cardDirty) {
      setError(t('admin.bookApproveSaveFirst'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_approve_property_book_card', {
        p_property_id: selectedId,
        p_expected_version: cardVersion,
      });
      if (rpcErr) throw rpcErr;
      const payload = data as Record<string, unknown>;
      if (payload.ok === false) throw new Error(String(payload.error ?? 'approve failed'));
      setCardApproved(true);
      setCardReviewRequired(false);
      setCardVersion(Number(payload.book_card_version ?? cardVersion + 1));
      await load();
      // Keep the same open card; switch to Invitations. Approve does not create/send invites.
      await openProperty(selectedId, { preferTab: 'invites' });
      setCardTab('invites');
      setSuccess(t('admin.bookCardApprovedDone'));
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/already_approved/i.test(raw)) {
        setError(t('admin.bookCardAlreadyApproved'));
        setCardApproved(true);
      } else if (/owner_confirm_required/i.test(raw)) {
        setError(t('admin.bookAwaitOwnerConfirm'));
        setCardTab('owners');
      } else if (/open_owner_card_change/i.test(raw)) {
        setError(t('admin.uaCardChangeApply'));
        setCardTab('owners');
      } else if (/stale_card_version/i.test(raw)) {
        setError(t('admin.bookCardStaleVersion'));
      } else if (/validation_failed/i.test(raw)) {
        setError(t('admin.bookCardApproveValidationFailed'));
        setCardTab('owners');
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric'), t));
      }
    } finally {
      setBusy(false);
    }
  }

  async function refreshCardFromServer(keepLocalEdits: boolean) {
    if (!selectedId) return;
    const held = keepLocalEdits
      ? serializeCardDraft({
          apartmentNumber,
          floor,
          sectionCode,
          blockCode,
          purpose,
          areaSqm,
          livingAreaSqm,
          idealParts,
          idealPartsSource,
          idealPartsNote,
          ownershipType,
          owners,
        })
      : null;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await openProperty(selectedId);
      if (held) {
        const draft = parseCardDraft(held);
        setApartmentNumber(draft.apartmentNumber);
        setFloor(draft.floor);
        setSectionCode(draft.sectionCode);
        setBlockCode(draft.blockCode);
        setPurpose(draft.purpose);
        setAreaSqm(draft.areaSqm);
        setLivingAreaSqm(draft.livingAreaSqm);
        setIdealParts(draft.idealParts);
        setIdealPartsSource(draft.idealPartsSource);
        setIdealPartsNote(draft.idealPartsNote);
        setOwnershipType(
          draft.ownershipType === 'sole' || draft.ownershipType === 'shared'
            ? draft.ownershipType
            : '',
        );
        setOwners(draft.owners.length > 0 ? draft.owners : [emptyOwner()]);
        setCardEditing(true);
        setSuccess(t('admin.bookCardRefreshedKeepEdits'));
      } else {
        setSuccess(t('admin.bookCardRefreshed'));
      }
      setStaleConflict(false);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  async function saveCard() {
    if (!selectedId) return;
    if (!cardDirty) {
      setError(null);
      setSuccess(null);
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    setFieldErrors({});
    setStaleConflict(false);
    const nextComposition = ownershipComposition(owners.map((o) => o.entity_kind));
    if (nextComposition === 'mixed' && loadedOwnerComposition !== 'mixed') {
      setBusy(false);
      setCardEditing(true);
      setCardTab('owners');
      setError(t('admin.errMixedOwnership'));
      setFieldErrors({ ownership_type: t('admin.errMixedOwnership') });
      focusCardField('ownership_type');
      return;
    }
    const livingText = livingAreaSqm.trim();
    const livingNumber = Number(livingText);
    if (livingText && !(livingNumber > 0)) {
      setBusy(false);
      setCardEditing(true);
      setCardTab('apartment');
      setFieldErrors({ living_area_sqm: t('admin.bookImport_invalid_living_area') });
      focusCardField('living_area_sqm');
      return;
    }
    const livingParsed = { value: livingText ? livingNumber : null };
    try {
      const { error: objErr } = await supabase.rpc('admin_upsert_property_book_object', {
        p_property_id: selectedId,
        p_purpose: purpose,
        p_area_sqm: Number(areaSqm),
        p_ideal_parts_percent: idealParts.trim() ? Number(idealParts) : 0,
        p_ownership_type: ownershipType || '',
        p_ideal_parts_source: idealPartsSource || null,
        p_apartment_number: apartmentNumber.trim() || null,
        p_floor: Number(floor) || null,
        p_ideal_parts_note: idealPartsNote || null,
        p_ideal_parts_meeting_ref: null,
        p_section_code: sectionCode.trim() || '',
        p_block_code: blockCode.trim() || '',
        p_living_area_sqm: livingParsed.value,
        p_touch_living_area: true,
      });
      if (objErr) throw objErr;

      // Pure draft: roster edits without granting access.
      // Legacy pre-approve: composition/email guarded; source share/ideal may be corrected.
      // Approved: FIO/phones only — composition/email/share blocked server-side (transfer).
      const { data, error: ownErr } = await supabase.rpc('admin_save_property_book_card_owners', {
        p_property_id: selectedId,
        p_owners: owners.map((o) => ({
          id: o.id ?? null,
          entity_kind: o.entity_kind,
          first_name: o.first_name || null,
          middle_name: o.middle_name || null,
          last_name: o.last_name || null,
          entity_name: o.entity_name || null,
          eik_bulstat: o.eik_bulstat || null,
          email: o.email || null,
          phone: o.phone || null,
          phone_secondary: o.phone_secondary || null,
          ownership_share_percent: o.ownership_share_percent,
          ideal_parts_percent: o.ideal_parts_percent,
        })),
        p_expected_version: cardVersion,
      });
      if (ownErr) throw ownErr;
      const payload = data as {
        property?: { book_card_version?: number | null };
        validation?: { ok?: boolean; errors?: string[]; warnings?: string[]; share_sum?: number };
        owners?: Array<Record<string, unknown>>;
      };
      // Always sync optimistic lock after own save — otherwise the next save
      // raises stale_card_version and surfaces as a false "another user" conflict.
      if (payload.property?.book_card_version != null) {
        setCardVersion(Number(payload.property.book_card_version));
      } else {
        setCardVersion((v) => v + 1);
      }
      if (payload.validation) setCardValidation(payload.validation);
      const validation = payload?.validation;
      const mappedOwners = Array.isArray(payload.owners)
        ? payload.owners.map((o) => mapOwnerFromRpc(o))
        : null;
      if (mappedOwners) {
        setOwners(mappedOwners.length > 0 ? mappedOwners : [emptyOwner()]);
        setLoadedOwnerComposition(
          ownershipComposition(mappedOwners.map((o) => o.entity_kind)),
        );
        setInviteOwnerId(mappedOwners.find((o) => o.id != null)?.id ?? '');
      }
      const ownersForBaseline = mappedOwners ?? owners;
      if (validation && validation.ok === false) {
        setSuccess(null);
        const codes = [
          ...(validation.errors ?? []).map((code) => String(code)),
          ...(validation.warnings ?? []).map((code) => String(code)),
        ];
        const reasons = codes.map((code) => presentImportReason(code, t)).filter(Boolean);
        setError(
          reasons.length
            ? `${t('admin.bookSavedIncomplete')}: ${Array.from(new Set(reasons)).join('; ')}`
            : t('admin.bookSavedIncomplete'),
        );
        const nextErrors: Partial<Record<string, string>> = {};
        for (const code of codes) {
          const msg = presentImportReason(code, t) || code;
          if (code.includes('living_area')) nextErrors.living_area_sqm = msg;
          else if (code.includes('area')) nextErrors.area_sqm = msg;
          else if (code.includes('purpose')) nextErrors.purpose = msg;
          else if (code.includes('object_ideal') || code === 'ideal_parts_percent') {
            nextErrors.ideal_parts_percent = msg;
          } else if (code.includes('ownership_type')) nextErrors.ownership_type = msg;
        }
        setFieldErrors(nextErrors);
        openCardTabForCodes(codes.length > 0 ? codes : ['owners_required']);
      } else {
        const postOwners = ownersForBaseline;
        const postIssues = buildBookApproveIssues({
          purpose,
          areaSqm,
          idealParts,
          ownershipType,
          owners: postOwners,
          serverCodes: [
            ...(validation?.errors ?? []).map(String),
            ...(validation?.warnings ?? []).map(String),
          ],
        });
        setSuccess(
          cardApproved
            ? t('admin.bookSaved')
            : postIssues.length === 0
              ? t('admin.bookSavedReady')
              : t('admin.bookSaved'),
        );
        setFieldErrors({});
        setCardEditing(false);
      }
      await load();
      const { data: logData } = await supabase.rpc('admin_list_property_change_log', {
        p_property_id: selectedId,
        p_limit: 40,
      });
      if (Array.isArray(logData)) {
        setChangeLog(
          (logData as Array<Record<string, unknown>>).map((row) => ({
            id: String(row.id),
            changed_at: String(row.changed_at ?? ''),
            changed_by_email: row.changed_by_email != null ? String(row.changed_by_email) : null,
            entity: String(row.entity ?? 'property'),
            action: String(row.action ?? 'update'),
            changes: (row.changes as Record<string, unknown>) ?? {},
          })),
        );
      }
      setCardBaseline(
        serializeCardDraft({
          apartmentNumber,
          floor,
          sectionCode,
          blockCode,
          purpose,
          areaSqm,
          livingAreaSqm,
          idealParts,
          idealPartsSource,
          idealPartsNote,
          ownershipType,
          owners: ownersForBaseline,
        }),
      );
      setStaleConflict(false);
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/stale_card_version/i.test(raw)) {
        setStaleConflict(true);
        setError(t('admin.bookCardStaleVersionDetail'));
      } else if (/email_change_blocked/i.test(raw)) {
        setError(t('admin.bookErrEmailChangeBlocked'));
        setCardTab('owners');
      } else if (/owner_removal_blocked/i.test(raw)) {
        setError(t('admin.bookErrOwnerRemovalBlocked'));
        setCardTab('owners');
      } else if (/composition_add_blocked|composition_change_blocked/i.test(raw)) {
        setError(t('admin.bookErrCompositionBlocked'));
        setCardTab('owners');
      } else if (/share_change_blocked|ideal_change_blocked/i.test(raw)) {
        setCardEditing(true);
        setCardTab('owners');
        setError(t('admin.bookErrShareChangeBlocked'));
        setFieldErrors({
          ownership_share_percent: t('admin.bookErrShareChangeBlockedNear'),
          share_sum: t('admin.bookErrShareChangeBlockedNear'),
        });
        focusCardField('share_sum');
      } else {
        const msg = ownerVisibleError(e, t('admin.errGeneric'), t);
        setError(msg);
        const lower = msg.toLowerCase();
        const codes: string[] = [];
        if (lower.includes('mixed') || lower.includes('смеш')) codes.push('mixed_ownership');
        if (lower.includes('living') || lower.includes('жил')) {
          codes.push('living_area_sqm');
        } else if (lower.includes('area') || lower.includes('площад') || lower.includes('площ')) {
          codes.push('area_required');
        }
        if (lower.includes('ideal') || lower.includes('идеал')) codes.push('object_ideal_parts_required');
        if (lower.includes('owner') || lower.includes('собствен') || lower.includes('собств')) {
          codes.push('owners_required');
        }
        if (codes.length > 0) openCardTabForCodes(codes);
      }
    } finally {
      setBusy(false);
    }
  }

  async function requestCloseCard() {
    if (cardDirty) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('admin.bookUnsavedClose'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    const wasDeepLink = deepLinkCardRef.current;
    deepLinkCardRef.current = false;
    setSelectedId('');
    setCardBaseline(null);
    setCardTab('apartment');
    setCardEditing(false);
    setFieldErrors({});
    setInviteLink(null);
    setChangeLog([]);
    setInvites([]);
    // Overlay mode always notifies host; Book deep-link only when opened via focus.
    if (cardOnly || wasDeepLink) onDeepLinkCardClose?.();
  }

  async function requestCloseImport() {
    if (importPrepared) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('admin.bookImportDiscardClose'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setImportOpen(false);
    setImportFile(null);
    setImportPreview(null);
    setImportErrors(null);
    setImportErrorRows([]);
  }

  function requestCloseInvite() {
    setInviteOpen(false);
  }

  function ensureMassScopeAllowed(): boolean {
    if (!massFiltersEmpty) return true;
    if (massConfirmAll) return true;
    setError(t('admin.bookMassInviteNeedConfirmAll'));
    return false;
  }

  async function runMassInvite(dryRun: boolean) {
    if (!ensureMassScopeAllowed()) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_mass_create_property_invites', {
        p_floor: massFloor.trim() ? Number(massFloor) : null,
        p_section_code: massSection.trim() || null,
        p_block_code: massBlock.trim() || null,
        p_dry_run: dryRun,
        p_skip_existing: true,
      });
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'admin_mass_create_property_invites')) {
          setError(t('admin.bookMigrationNeeded'));
          return;
        }
        throw rpcErr;
      }
      const result = data as {
        dry_run: boolean;
        property_count: number;
        created_count: number;
        skipped_count: number;
        created: Array<{
          property_id: number;
          apartment_number: string;
          email: string;
          token?: string;
          status?: string;
        }>;
        skipped: Array<{
          property_id: number;
          apartment_number: string;
          email: string | null;
          reason: string;
        }>;
      };
      setMassResult(result);
      if (dryRun) {
        setSuccess(
          t('admin.bookMassInvitePreview', {
            n: String(result.created_count ?? 0),
            p: String(result.property_count ?? 0),
          }),
        );
      } else {
        const links = (result.created ?? [])
          .filter((c) => c.token)
          .map(
            (c) =>
              `${formatPropertyIdentityFromList(sortedProps, c.property_id, t, c.apartment_number)}\t${c.email}\t${buildInviteAbsoluteUrl(String(c.token))}`,
          )
          .join('\n');
        if (links) {
          try {
            await navigator.clipboard.writeText(links);
            setSuccess(t('admin.bookMassInviteCopied', { n: String(result.created_count ?? 0) }));
          } catch {
            setSuccess(t('admin.bookMassInviteDone', { n: String(result.created_count ?? 0) }));
          }
        } else {
          setSuccess(t('admin.bookMassInviteDone', { n: String(result.created_count ?? 0) }));
        }
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  async function runImport(file: File, dryRun: boolean) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setImportErrors(null);
    setImportErrorRows([]);
    // Keep prepared file; only clear preview/errors before a new check/apply.
    setImportPreview(null);
    try {
      const { objects: objectRows, owners: ownerRows } = await parsePropertyBookWorkbook(file);
      if (objectRows.length === 0) throw new Error(t('admin.bookExcelEmptyObjects'));
      const { data, error: rpcErr } = await supabase.rpc('admin_import_property_book', {
        p_objects: objectRows,
        p_owners: ownerRows,
        p_dry_run: dryRun,
        p_allow_create_missing: importAllowCreate,
        p_allow_overwrite: importAllowOverwrite,
      });
      if (rpcErr) throw rpcErr;
      const result = data as {
        ok: boolean;
        dry_run: boolean;
        errors: unknown[];
        warnings?: unknown[];
        complete_count?: number;
        importable_count?: number;
        clarification_count?: number;
        blocking_error_count?: number;
        existing_properties?: unknown[];
        new_properties?: unknown[];
        changes?: unknown[];
        duplicates?: unknown[];
        requires_create_confirmation?: boolean;
        requires_overwrite_confirmation?: boolean;
      };
      const errors = Array.isArray(result.errors) ? result.errors : [];
      const warnings = Array.isArray(result.warnings) ? result.warnings : [];
      const blocking = Number(result.blocking_error_count ?? errors.length) || 0;
      const clarify = Number(result.clarification_count ?? warnings.length) || 0;
      const importable = Number(result.importable_count ?? 0) || 0;
      const mixed = errors.some((e) => {
        const r = e && typeof e === 'object' ? (e as { code?: unknown; reason?: unknown }) : null;
        return r?.code === 'mixed_natural_legal_forbidden' || r?.reason === 'mixed_natural_legal_forbidden';
      });
      setImportErrorRows(normalizeFirstRunErrors([...errors, ...warnings]));
      setImportPreview(
        t('admin.bookImportDryOkDetailed', {
          importable: String(importable),
          clarify: String(clarify),
          blocking: String(blocking),
        }),
      );
      if (!result.ok) {
        setImportErrors(mixed ? t('admin.errMixedOwnership') : t('admin.bookImportHasErrors'));
        setError(mixed ? t('admin.errMixedOwnership') : t('admin.bookImportHasErrors'));
      } else if (dryRun) {
        setSuccess(
          t('admin.bookImportDryOkDetailed', {
            importable: String(result.importable_count ?? 0),
            clarify: String(result.clarification_count ?? 0),
            blocking: String(result.blocking_error_count ?? 0),
          }),
        );
      } else {
        setSuccess(
          t('admin.bookImportAppliedDetailed', {
            n: String(result.importable_count ?? result.complete_count ?? 0),
            clarify: String(result.clarification_count ?? 0),
          }),
        );
        await load();
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric'), t));
    } finally {
      setBusy(false);
    }
  }

  if (!canSee) {
    return (
      <div className="space-y-4">
        <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
      </div>
    );
  }

  const bookIconBtnClass =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45';

  return (
    <div className={cardOnly ? undefined : 'space-y-3'}>
      {dialog}
      {!cardOnly ? (
        <>
      {error && !importOpen && !inviteOpen && !selectedId ? (
        <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>
      ) : null}
      {success && !importOpen && !inviteOpen && !selectedId ? (
        <AdminInlineAlert tone="success">{success}</AdminInlineAlert>
      ) : null}

      <section className={`${adminCardClass} ${adminCardPad} space-y-3`}>
        <AdminUtilityRegisterFiltersBar
          embedded
          search={{
            value: listFilters.apartmentQuery,
            onChange: (apartmentQuery) =>
              setListFilters((prev) => ({ ...prev, apartmentQuery })),
            placeholder: t('admin.bookFilterAptPh'),
            label: t('admin.utilRegFilterSearch'),
          }}
          section={{
            value: listFilters.section,
            onChange: (section) =>
              setListFilters((prev) => ({
                ...prev,
                section,
                block:
                  section &&
                  prev.block.trim() &&
                  !rows.some(
                    (r) =>
                      String(r.section_code ?? '').trim() === section &&
                      String(r.block_code ?? '').trim() === prev.block.trim(),
                  )
                    ? ''
                    : prev.block,
              })),
            options: filterOptions.sections.map((s) => ({ value: s, label: s })),
            label: t('admin.utilRegFilterSection'),
          }}
          block={{
            value: listFilters.block,
            onChange: (block) => setListFilters((prev) => ({ ...prev, block })),
            options: bookBlockFilterOptions.map((b) => ({ value: b, label: b })),
            label: t('admin.bookBlock'),
          }}
          extras={
            <>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.phFloor')}
                <select
                  value={listFilters.floor}
                  onChange={(e) =>
                    setListFilters((prev) => ({ ...prev, floor: e.target.value }))
                  }
                  className={utilityRegisterFilterSelectClass}
                >
                  <option value="">{t('admin.bookFilterAll')}</option>
                  {filterOptions.floors.map((floorOption) => (
                    <option key={floorOption} value={floorOption}>
                      {floorOption}
                    </option>
                  ))}
                </select>
              </label>
              <label className={utilityRegisterFilterLabelClass}>
                {t('admin.status')}
                <select
                  value={listFilters.completeness}
                  onChange={(e) =>
                    setListFilters((prev) => ({
                      ...prev,
                      completeness: e.target.value as PropertyBookListFilters['completeness'],
                    }))
                  }
                  className={utilityRegisterFilterSelectClass}
                >
                  <option value="all">{t('admin.bookFilterAll')}</option>
                  <option value="needs_clarification">{t('admin.bookFilterNeedsClarification')}</option>
                  <option value="ready_to_approve">{t('admin.bookFilterReadyToApprove')}</option>
                  <option value="approved">{t('admin.bookFilterApproved')}</option>
                  <option value="legacy_access">{t('admin.bookFilterLegacyAccess')}</option>
                  <option value="complete">{t('admin.bookFilterComplete')}</option>
                  <option value="incomplete">{t('admin.bookFilterIncomplete')}</option>
                </select>
              </label>
            </>
          }
          reset={{
            disabled: !filtersActive,
            onClick: () => setListFilters(EMPTY_PROPERTY_BOOK_LIST_FILTERS),
          }}
          afterReset={
            <p className="self-center pb-2 text-xs tabular-nums text-muted sm:pb-0 sm:self-end sm:mb-2.5">
              {t('admin.shownOf', { n: filtered.length, total: rows.length })}
            </p>
          }
          trailingActions={
            <>
              <button
                ref={importBtnRef}
                type="button"
                title={t('admin.bookImport')}
                aria-label={t('admin.bookImport')}
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setImportOpen(true);
                }}
                className={bookIconBtnClass}
              >
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" strokeWidth={1.75} aria-hidden />
              </button>
              <button
                type="button"
                disabled={busy || loading}
                title={t('admin.secRefresh')}
                aria-label={t('admin.secRefresh')}
                onClick={() => void load()}
                className={bookIconBtnClass}
              >
                <RefreshCw className="h-5 w-5" strokeWidth={1.75} aria-hidden />
              </button>
            </>
          }
        />

        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : filtered.length === 0 ? (
          <AdminEmptyState title={t('admin.bookEmpty')} />
        ) : (
          <>
            <div className="space-y-1.5 md:hidden">
              {filtered.map((row) => {
                const active = selectedId === row.property_id;
                const aptShort = formatPropertyIdentity(
                  {
                    apartment_number: row.apartment_number,
                    section_code: row.section_code,
                    block_code: row.block_code,
                  },
                  t,
                );
                const issueTip = bookRowClarificationTooltip(row, t);
                const status = bookStatusBadge(row, t);
                return (
                  <button
                    key={row.property_id}
                    type="button"
                    disabled={busy}
                    data-book-row={row.property_id}
                    onClick={(e) => {
                      rowFocusRef.current = e.currentTarget;
                      void openProperty(row.property_id);
                    }}
                    className={`w-full rounded-xl border border-border bg-surface-secondary/30 px-3 py-2.5 text-left ${
                      active ? 'border-accent/40 ring-1 ring-accent/25' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">{aptShort}</p>
                        <p className="truncate text-xs text-muted">
                          {formatSupportFeeSectionBlock(
                            String(row.section_code ?? ''),
                            String(row.block_code ?? ''),
                          ) || '—'}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {row.ownership_type
                            ? t(`admin.bookType_${row.ownership_type}`)
                            : '—'}
                          {' · '}
                          {formatBookOwnersCount(row.owner_count, t)}
                        </p>
                        {Array.isArray(row.owners) && row.owners.length > 0 ? (
                          <div className="mt-1 space-y-0.5">
                            {row.owners.map((o) => (
                              <div key={o.id} className="min-w-0">
                                <p className="truncate text-xs font-medium text-foreground">
                                  {String(o.display_name ?? '').trim() || t('admin.aptOwnerUnnamed')}
                                </p>
                                {String(o.email ?? '').trim() ? (
                                  <p className="truncate text-[11px] text-muted">{o.email}</p>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {issueTip ? (
                          <span
                            title={issueTip}
                            aria-label={issueTip}
                            className="inline-flex text-warning"
                          >
                            <Info className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                          </span>
                        ) : null}
                        <StatusBadge label={status.label} tone={status.tone} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('admin.bookColApt')}</th>
                    <th className={`${adminTableCellClass} text-center`}>
                      {t('admin.bookColSectionBlock')}
                    </th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.phFloor')}</th>
                    <th className={`${adminTableCellClass} text-center`}>
                      {t('admin.bookOwnershipType')}
                    </th>
                    <th className={`${adminTableCellClass} text-left`}>{t('admin.bookOwners')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => {
                    const active = selectedId === row.property_id;
                    const identity = {
                      apartment_number: row.apartment_number,
                      section_code: row.section_code,
                      block_code: row.block_code,
                    };
                    const aptShort = formatPropertyIdentity(identity, t);
                    const aptFull = aptShort;
                    const issueTip = bookRowClarificationTooltip(row, t);
                    const status = bookStatusBadge(row, t);
                    return (
                      <tr
                        key={row.property_id}
                        tabIndex={0}
                        data-book-row={row.property_id}
                        className={`${adminTableRowClass} cursor-pointer ${
                          active ? 'bg-accent-bg/60' : ''
                        }`}
                        onClick={(e) => {
                          if (busy) return;
                          rowFocusRef.current = e.currentTarget;
                          void openProperty(row.property_id);
                        }}
                        onKeyDown={(e) => {
                          if (busy) return;
                          if (e.key !== 'Enter' && e.key !== ' ') return;
                          e.preventDefault();
                          rowFocusRef.current = e.currentTarget;
                          void openProperty(row.property_id);
                        }}
                      >
                        <td
                          className={`${adminTableCellClass} font-semibold text-foreground`}
                          title={aptFull}
                        >
                          <span title={aptFull} aria-label={aptFull}>
                            {aptShort}
                          </span>
                        </td>
                        <td className={`${adminTableCellClass} text-center`}>
                          {formatSupportFeeSectionBlock(
                            String(row.section_code ?? ''),
                            String(row.block_code ?? ''),
                          ) || '—'}
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums`}>
                          {row.floor != null ? String(row.floor) : '—'}
                        </td>
                        <td className={`${adminTableCellClass} text-center`}>
                          {row.ownership_type ? t(`admin.bookType_${row.ownership_type}`) : '—'}
                        </td>
                        <td className={adminTableCellClass}>
                          {Array.isArray(row.owners) && row.owners.length > 0 ? (
                            <div className="space-y-1">
                              {row.owners.map((o) => (
                                <div key={o.id} className="min-w-0">
                                  <p className="break-words font-medium leading-5 text-foreground">
                                    {String(o.display_name ?? '').trim() ||
                                      t('admin.aptOwnerUnnamed')}
                                  </p>
                                  {String(o.email ?? '').trim() ? (
                                    <p className="break-words text-[11px] leading-4 text-muted">
                                      {o.email}
                                    </p>
                                  ) : null}
                                </div>
                              ))}
                              <p className="text-[11px] text-muted" title={t('admin.bookOwnersCountHint')}>
                                {formatBookOwnersCount(row.owner_count, t)}
                              </p>
                            </div>
                          ) : row.owner_count <= 0 ? (
                            '—'
                          ) : (
                            <span title={t('admin.bookOwnersCountHint')}>
                              {formatBookOwnersCount(row.owner_count, t)}
                            </span>
                          )}
                        </td>
                        <td className={`${adminTableCellClass} text-center`}>
                          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                            <StatusBadge label={status.label} tone={status.tone} />
                            {issueTip ? (
                              <span
                                title={issueTip}
                                aria-label={issueTip}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center text-warning"
                              >
                                <Info className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <AdminModal
        open={importOpen}
        title={t('admin.bookImport')}
        size="workplace"
        entityKey="book-import"
        closeLabel={t('common.close')}
        returnFocusRef={importBtnRef}
        onRequestClose={requestCloseImport}
        onClose={() => setImportOpen(false)}
        footer={
          <>
            <AdminSecondaryButton type="button" disabled={busy} onClick={requestCloseImport}>
              {t('common.close')}
            </AdminSecondaryButton>
            <AdminSecondaryButton
              type="button"
              disabled={busy || !importFile}
              onClick={() => {
                if (!importFile) {
                  setError(t('admin.bookFileRequired'));
                  return;
                }
                void runImport(importFile, true);
              }}
            >
              {t('admin.bookCheck')}
            </AdminSecondaryButton>
            <AdminPrimaryButton
              type="button"
              disabled={busy || !importFile}
              onClick={() => {
                if (!importFile) {
                  setError(t('admin.bookFileRequired'));
                  return;
                }
                void runImport(importFile, false);
              }}
            >
              {t('admin.bookApplyImport')}
            </AdminPrimaryButton>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-secondary">{t('admin.bookImportHint')}</p>
          {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
          {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}
          <AdminSecondaryButton
            type="button"
            onClick={() => downloadPropertyBookExcelTemplate(locale)}
          >
            {t('admin.bookTplExcel')}
          </AdminSecondaryButton>
          <AppFilePicker
            label={t('admin.bookFileExcel')}
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            files={importFile ? [importFile] : []}
            hint={t('common.fileHintFormats', {
              formats: formatAcceptHint('.xlsx,.xls'),
            })}
            onChange={(picked) => {
              const f = picked[0] ?? null;
              setImportFile(f);
              setImportPreview(null);
              setImportErrors(null);
              setImportErrorRows([]);
            }}
          />
          <label className="flex items-center gap-2 text-sm text-secondary">
            <input
              type="checkbox"
              checked={importAllowCreate}
              onChange={(e) => setImportAllowCreate(e.target.checked)}
            />
            {t('admin.bookImportAllowCreate')}
          </label>
          <label className="flex items-center gap-2 text-sm text-secondary">
            <input
              type="checkbox"
              checked={importAllowOverwrite}
              onChange={(e) => setImportAllowOverwrite(e.target.checked)}
            />
            {t('admin.bookImportAllowOverwrite')}
          </label>
          {importPreview ? (
            <p className="whitespace-pre-wrap rounded-lg bg-background p-3 text-xs text-secondary">
              {importPreview}
            </p>
          ) : null}
          {importErrors ? <AdminInlineAlert tone="danger">{importErrors}</AdminInlineAlert> : null}
          {importErrorRows.length > 0 ? <FirstRunErrorTable rows={importErrorRows} t={t} /> : null}
        </div>
      </AdminModal>

      <AdminModal
        open={inviteOpen}
        title={t('admin.bookCabinetInvites')}
        size="lg"
        closeLabel={t('common.close')}
        returnFocusRef={inviteBtnRef}
        onRequestClose={requestCloseInvite}
        onClose={requestCloseInvite}
        footer={
          <>
            <AdminSecondaryButton type="button" disabled={busy} onClick={requestCloseInvite}>
              {t('common.close')}
            </AdminSecondaryButton>
            <AdminSecondaryButton
              type="button"
              disabled={busy}
              onClick={() => void runMassInvite(true)}
            >
              {t('admin.bookMassInvitePreviewBtn')}
            </AdminSecondaryButton>
            <AdminPrimaryButton
              type="button"
              disabled={busy || !massResult || massResult.created_count < 1}
              onClick={() => {
                void (async () => {
                  if (!massResult?.dry_run) {
                    setError(t('admin.bookMassInvitePreviewFirst'));
                    return;
                  }
                  const ok = await confirm({
                    title: t('common.confirmAction'),
                    description: t('admin.bookMassInviteConfirm'),
                    confirmLabel: t('admin.bookMassInviteSend'),
                    cancelLabel: t('common.cancel'),
                    tone: 'default',
                  });
                  if (!ok) return;
                  void runMassInvite(false);
                })();
              }}
            >
              {t('admin.bookMassInviteSend')}
            </AdminPrimaryButton>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-secondary">{t('admin.bookMassInviteHint')}</p>
          {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
          {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.bookSection')}
              <input
                className={adminFieldClass}
                placeholder={t('admin.bookSectionPh')}
                value={massSection}
                onChange={(e) => {
                  setMassSection(e.target.value);
                  setMassResult(null);
                }}
              />
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.bookBlock')}
              <input
                className={adminFieldClass}
                placeholder={t('admin.bookBlockPh')}
                value={massBlock}
                onChange={(e) => {
                  setMassBlock(e.target.value);
                  setMassResult(null);
                }}
              />
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.phFloor')}
              <input
                className={adminFieldClass}
                type="number"
                placeholder={t('admin.bookMassFloorPh')}
                value={massFloor}
                onChange={(e) => {
                  setMassFloor(e.target.value);
                  setMassResult(null);
                }}
              />
            </label>
          </div>
          {massFiltersEmpty ? (
            <div className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <p className="text-xs text-secondary">{t('admin.bookMassInviteEmptyFilter')}</p>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={massConfirmAll}
                  onChange={(e) => setMassConfirmAll(e.target.checked)}
                />
                <span>{t('admin.bookMassInviteConfirmAll')}</span>
              </label>
            </div>
          ) : (
            <p className="text-xs text-muted">{t('admin.bookMassInviteScopedHint')}</p>
          )}
          {massResult ? (
            <div className="space-y-2 text-xs">
              <p className="text-sm font-medium text-foreground">
                {t('admin.bookMassInviteStats', {
                  p: String(massResult.property_count),
                  c: String(massResult.created_count),
                  s: String(massResult.skipped_count),
                })}
              </p>
              <p className="text-secondary">
                {t('admin.bookMassInviteRecipients', {
                  n: String(massResult.created_count),
                })}
              </p>
              {massResult.created.length > 0 ? (
                <AdminTableShell>
                  <table className="w-full min-w-[28rem] text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.apartments')}</th>
                        <th className={adminTableCellClass}>{t('login.emailLabel')}</th>
                        <th className={adminTableCellClass}>{t('admin.status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {massResult.created.slice(0, 40).map((row, idx) => (
                        <tr
                          key={`${row.property_id}-${row.email}-${idx}`}
                          className={adminTableRowClass}
                        >
                          <td className={adminTableCellClass}>
                            {formatPropertyIdentityFromList(
                              sortedProps,
                              row.property_id,
                              t,
                              row.apartment_number,
                            )}
                          </td>
                          <td className={adminTableCellClass}>{row.email}</td>
                          <td className={adminTableCellClass}>
                            {massResult.dry_run
                              ? t('admin.bookMassInviteWould')
                              : t('admin.bookInviteStatus_pending')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </AdminTableShell>
              ) : null}
              {massResult.skipped.length > 0 ? (
                <p className="text-muted">
                  {t('admin.bookMassInviteSkipped')}:{' '}
                  {massResult.skipped
                    .slice(0, 12)
                    .map(
                      (s) =>
                        `${formatPropertyIdentityFromList(sortedProps, s.property_id, t, s.apartment_number)}${s.email ? ` (${s.email})` : ''} — ${s.reason}`,
                    )
                    .join('; ')}
                  {massResult.skipped.length > 12 ? '…' : ''}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted">{t('admin.bookMassInvitePreviewHint')}</p>
          )}
        </div>
      </AdminModal>
        </>
      ) : null}

            <AdminModal
        open={Boolean(selectedId)}
        title={formatPropertyIdentity(
          {
            apartment_number:
              apartmentNumber.trim() ||
              sortedProps.find((p) => p.id === selectedId)?.apartment_number ||
              rows.find((r) => r.property_id === selectedId)?.apartment_number,
            section_code:
              sectionCode.trim() ||
              rows.find((r) => r.property_id === selectedId)?.section_code,
            block_code:
              blockCode.trim() || rows.find((r) => r.property_id === selectedId)?.block_code,
          },
          t,
        )}
        size="workplace"
        entityKey={selectedId ?? undefined}
        closeLabel={t('common.close')}
        returnFocusRef={rowFocusRef}
        onRequestClose={requestCloseCard}
        onClose={requestCloseCard}
        titleMeta={(() => {
          const metaParts: string[] = [];
          if (areaSqm.trim()) {
            metaParts.push(formatBookAreaDisplay(areaSqm, locale, t('common.sqm'), areaSqm.trim()));
          }
          if (floor.trim()) metaParts.push(`${floor.trim()} ${t('common.floor')}`);
          let badge: {
            label: string;
            tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info';
          };
          if (cardReviewRequired) {
            badge = { label: t('admin.bookNeedsClarification'), tone: 'warning' };
          } else if (cardApproved) {
            badge = { label: t('admin.bookCardApproved'), tone: 'success' };
          } else if (cardLegacyAccess) {
            // Same designation as the registry column for pre-scheme access.
            badge = { label: t('admin.bookCardLegacyAccess'), tone: 'neutral' };
          } else if (approveIssueTotal > 0) {
            badge = { label: t('admin.bookNeedsClarification'), tone: 'warning' };
          } else if (cardDirty) {
            badge = { label: t('admin.bookSaveForApproval'), tone: 'warning' };
          } else {
            badge = { label: t('admin.bookReadyToApprove'), tone: 'info' };
          }
          return (
            <>
              {metaParts.length > 0 ? <span>{metaParts.join(' · ')}</span> : null}
              <StatusBadge label={badge.label} tone={badge.tone} />
            </>
          );
        })()}
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            {!cardApproved ? (
              (() => {
                const ownersConfirmed =
                  owners.length > 0 &&
                  owners.every(
                    (o) =>
                      !o.id ||
                      (o.owner_data_confirmed_at != null &&
                        String(o.owner_data_confirmed_at).trim() !== ''),
                  );
                const awaitOwner =
                  cardReviewRequired && (!ownersConfirmed || Boolean(openCardChange));
                const shortUk = cardReviewRequired;
                return (
                  <AdminPrimaryButton
                    type="button"
                    disabled={
                      busy || cardDirty || approveIssueTotal > 0 || awaitOwner
                    }
                    title={
                      awaitOwner
                        ? openCardChange
                          ? t('admin.uaCardChangeApply')
                          : t('admin.bookAwaitOwnerConfirm')
                        : approveIssueTotal > 0
                          ? t('admin.bookApproveCardDisabledHint')
                          : cardDirty
                            ? t('admin.bookApproveSaveFirst')
                            : shortUk
                              ? t('admin.bookApproveUkShort')
                              : t('admin.bookApproveCard')
                    }
                    onClick={() => void approveCard()}
                  >
                    {shortUk ? t('admin.bookApproveUkShort') : t('admin.bookApproveCard')}
                  </AdminPrimaryButton>
                );
              })()
            ) : null}
            {!cardEditing ? (
              <button
                type="button"
                disabled={busy}
                title={t('common.edit')}
                aria-label={t('common.edit')}
                onClick={() => setCardEditing(true)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-secondary hover:bg-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Pencil className="h-5 w-5" strokeWidth={1.75} aria-hidden />
              </button>
            ) : null}
          </div>
        }
        subheader={
          <SectionPanelTabs
            aria-label={t('admin.book')}
            value={cardTab}
            onChange={(id) => setCardTab(id as CardTab)}
            items={CARD_TABS.map((id) => {
              const n =
                id === 'history' || id === 'invites'
                  ? 0
                  : approveIssueCounts[id as 'apartment' | 'owners'];
              return {
                id,
                label: t(`admin.bookCardTab_${id}`),
                issueCount: !cardApproved && n > 0 ? n : undefined,
                badgeLabel:
                  !cardApproved && n > 0
                    ? `${t(`admin.bookCardTab_${id}`)} · ${n}`
                    : undefined,
              };
            })}
          />
        }
        footer={
          cardEditing ? (
            <>
              <p className={`min-w-0 flex-1 text-xs ${cardDirty ? 'text-warning' : 'text-muted'}`}>
                {cardDirty ? t('admin.bookUnsavedChanges') : t('admin.bookNoUnsavedChanges')}
              </p>
              <div className="flex flex-wrap gap-2">
                <AdminSecondaryButton type="button" disabled={busy} onClick={() => void cancelCardEdit()}>
                  {t('common.cancel')}
                </AdminSecondaryButton>
                <AdminPrimaryButton
                  type="button"
                  disabled={busy || !cardDirty}
                  onClick={() => void saveCard()}
                >
                  {busy ? t('common.saving') : t('common.save')}
                </AdminPrimaryButton>
              </div>
            </>
          ) : (
            <div className="flex w-full justify-end">
              <AdminSecondaryButton type="button" disabled={busy} onClick={requestCloseCard}>
                {t('common.close')}
              </AdminSecondaryButton>
            </div>
          )
        }
      >
        <div className="mx-auto w-full max-w-5xl space-y-4">
          {error && !staleConflict ? (
            <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>
          ) : null}
          {staleConflict ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger/5 px-3 py-2.5">
              <p className="min-w-0 flex-1 text-sm text-foreground">
                {t('admin.bookCardStaleVersionDetail')}
              </p>
              <AdminSecondaryButton
                type="button"
                disabled={busy}
                onClick={() => void refreshCardFromServer(true)}
              >
                {t('admin.bookCardRefreshKeepEdits')}
              </AdminSecondaryButton>
              <AdminSecondaryButton
                type="button"
                disabled={busy}
                onClick={() => void refreshCardFromServer(false)}
              >
                {t('admin.bookCardRefreshDiscard')}
              </AdminSecondaryButton>
            </div>
          ) : null}
          {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}
          {!cardApproved && cardLegacyAccess ? (
            <AdminInlineAlert tone="info">{t('admin.bookCardLegacyAccessHint')}</AdminInlineAlert>
          ) : null}
          {cardReviewRequired && !cardApproved ? (
            <AdminInlineAlert tone="warning">
              {owners.length > 0 &&
              owners.every(
                (o) =>
                  !o.id ||
                  (o.owner_data_confirmed_at != null &&
                    String(o.owner_data_confirmed_at).trim() !== ''),
              ) &&
              !openCardChange
                ? t('admin.bookOwnerConfirmedReadyUk')
                : t('admin.bookAwaitOwnerConfirm')}
            </AdminInlineAlert>
          ) : null}
          {!cardApproved && !cardReviewRequired && approveIssueTotal === 0 && cardDirty ? (
            <AdminInlineAlert tone="warning">{t('admin.bookSaveForApproval')}</AdminInlineAlert>
          ) : null}
          {!cardApproved &&
          !cardReviewRequired &&
          !cardLegacyAccess &&
          approveIssueTotal === 0 &&
          !cardDirty ? (
            <AdminInlineAlert tone="info">{t('admin.bookReadyToApprove')}</AdminInlineAlert>
          ) : null}
          {!cardApproved && approveIssueTotal > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-accent-bg/40 px-3 py-2.5">
              <p className="text-sm text-foreground">
                {approveIssueTotal === 1
                  ? t('admin.bookApproveBeforeCountOne')
                  : locale === 'ru' &&
                      approveIssueTotal % 10 >= 2 &&
                      approveIssueTotal % 10 <= 4 &&
                      (approveIssueTotal % 100 < 10 || approveIssueTotal % 100 >= 20)
                    ? t('admin.bookApproveBeforeCount', { n: approveIssueTotal })
                    : locale === 'ru'
                      ? t('admin.bookApproveBeforeCountMany', { n: approveIssueTotal })
                      : t('admin.bookApproveBeforeCount', { n: approveIssueTotal })}
              </p>
              <button
                type="button"
                className="text-sm font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => jumpToFirstApproveIssue()}
              >
                {t('admin.bookApproveJumpFirstField')}
              </button>
            </div>
          ) : null}
          {(() => {
            const selectedRow = rows.find((r) => r.property_id === selectedId);
            const issues = (selectedRow?.clarification?.issues ??
              []) as PropertyBookClarificationIssue[];
            // Field incompleteness / post-transfer review — show even when not formally approved.
            if ((!cardApproved && !cardReviewRequired) || !selectedRow || issues.length === 0) {
              return null;
            }
            const tabIssues = issues.filter(
              (i) => cardTabForIssueCode(String(i.code ?? i.field ?? '')) === cardTab,
            );
            if (tabIssues.length === 0) return null;
            const missingCodes = tabIssues
              .map((i) => String(i.code ?? i.field ?? ''))
              .filter(Boolean);
            const requestText = [
              t('admin.bookClarificationRequestTitle', {
                n: String(selectedRow.apartment_number ?? ''),
              }),
              ...tabIssues.map((i) => {
                const who = i.label ? `${i.label}: ` : '';
                const code = String(i.code ?? 'unknown');
                const labelKey =
                  code === 'post_transfer_review' && openCardChange
                    ? 'admin.bookIssue_owner_card_change_review'
                    : `admin.bookIssue_${code}`;
                const label = t(labelKey);
                return `• ${who}${label === labelKey ? code : label}`;
              }),
            ].join('\n');
            return (
              <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-3">
                <p className="text-sm font-semibold text-foreground">
                  {t('admin.bookNeedsClarification')}
                </p>
                <ul className="space-y-1 text-xs text-secondary">
                  {tabIssues.map((issue, idx) => {
                    const code = String(issue.code ?? 'unknown');
                    const labelKey =
                      code === 'post_transfer_review' && openCardChange
                        ? 'admin.bookIssue_owner_card_change_review'
                        : `admin.bookIssue_${code}`;
                    const label = t(labelKey);
                    return (
                      <li key={`${issue.code}-${issue.registry_people_id ?? idx}-${issue.field}`}>
                        {issue.label ? `${issue.label}: ` : ''}
                        {label === labelKey ? code : label}
                      </li>
                    );
                  })}
                </ul>
                {openCardChange ? (
                  <div className="mb-2 space-y-2 rounded-lg border border-warning/40 bg-background px-2 py-2">
                    <p className="text-xs font-semibold text-foreground">
                      {t('admin.uaCardChangeTitle')}
                    </p>
                    <ul className="space-y-1 text-xs text-secondary">
                      {Object.entries(openCardChange.proposed_patch).map(([field, diff]) => {
                        const labelKey = bookCardChangeFieldLabelKey(field);
                        const label = t(labelKey);
                        return (
                          <li key={field}>
                            <span className="font-medium text-foreground">
                              {label === labelKey ? field : label}
                            </span>
                            {': '}
                            {t('book.changeWas')} {formatBookCardChangeValue(diff?.from ?? null)}
                            {' → '}
                            {t('book.changeBecame')}{' '}
                            <span className="font-medium text-foreground">
                              {formatBookCardChangeValue(diff?.to ?? null)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="flex flex-wrap gap-2">
                      <AdminPrimaryButton
                        type="button"
                        disabled={busy || cardEditing}
                        onClick={() => void applyOpenCardChange()}
                      >
                        {t('admin.uaCardChangeApply')}
                      </AdminPrimaryButton>
                      <AdminSecondaryButton
                        type="button"
                        disabled={busy || cardEditing}
                        onClick={() => void rejectOpenCardChange()}
                      >
                        {t('admin.uaCardChangeReject')}
                      </AdminSecondaryButton>
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {!cardApproved && cardReviewRequired ? (
                    <AdminPrimaryButton
                      type="button"
                      disabled={
                        busy ||
                        cardEditing ||
                        cardDirty ||
                        approveIssueTotal > 0 ||
                        Boolean(openCardChange) ||
                        owners.some(
                          (o) =>
                            o.id != null &&
                            !(
                              o.owner_data_confirmed_at != null &&
                              String(o.owner_data_confirmed_at).trim() !== ''
                            ),
                        )
                      }
                      onClick={() => void approveCard()}
                    >
                      {t('admin.bookApproveUkShort')}
                    </AdminPrimaryButton>
                  ) : null}
                  {cardApproved && bookRowReviewRequired(selectedRow) ? (
                    <AdminPrimaryButton
                      type="button"
                      disabled={busy || cardEditing || Boolean(openCardChange)}
                      onClick={() => void clearBookReviewRequired()}
                    >
                      {t('admin.bookClearReviewConfirm')}
                    </AdminPrimaryButton>
                  ) : null}
                  <AdminSecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(requestText);
                        if (typeof selectedId !== 'number') return;
                        const { error: rpcErr } = await supabase.rpc(
                          'admin_record_property_book_clarification_request',
                          {
                            p_property_id: selectedId,
                            p_channel: 'manual_copy',
                            p_message_text: requestText,
                            p_missing_codes: missingCodes,
                          },
                        );
                        if (
                          rpcErr &&
                          !isMissingRelation(rpcErr, 'admin_record_property_book_clarification_request')
                        ) {
                          throw rpcErr;
                        }
                        setSuccess(t('admin.bookClarificationCopied'));
                      } catch (e: unknown) {
                        setError(ownerVisibleError(e, t('admin.errGeneric'), t));
                      }
                    }}
                  >
                    {t('admin.bookClarificationCopyRequest')}
                  </AdminSecondaryButton>
                </div>
                {cardTab === 'owners' && owners.some((o) => o.id != null && !o.email.trim()) ? (
                  <p className="text-xs text-muted">{t('admin.bookEmailNotSet')}</p>
                ) : null}
              </div>
            );
          })()}

          {cardTab === 'apartment' ? (
            cardEditing ? (
              <div className="grid gap-3 lg:grid-cols-2">
                <div className={`${adminCardClass} space-y-1 p-4`}>
                  <p className="mb-2 text-sm font-semibold text-foreground">
                    {t('admin.bookObjectParams')}
                  </p>
                  <div className="min-w-0">
                    <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                      <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.phAptNo')}</span>
                      <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                        <input
                          ref={aptNoRef}
                          className={`${shortFieldClass} sm:ml-auto`}
                          type="number"
                          value={apartmentNumber}
                          onChange={(e) => setApartmentNumber(e.target.value)}
                        />
                        {fieldErrors.apartment_number ? (
                          <span className="mt-1 block text-xs text-danger">
                            {fieldErrors.apartment_number}
                          </span>
                        ) : null}
                      </div>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                      <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.bookSection')}</span>
                      <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                        <input
                          className={`${shortFieldClass} sm:ml-auto`}
                          value={sectionCode}
                          onChange={(e) => setSectionCode(e.target.value)}
                          placeholder="Б"
                        />
                        <span className="mt-1 block text-[11px] text-muted">
                          {t('admin.propertyIdentity_format_hint')}
                        </span>
                      </div>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                      <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.bookBlock')}</span>
                      <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                        <input
                          className={`${shortFieldClass} sm:ml-auto`}
                          value={blockCode}
                          onChange={(e) => setBlockCode(e.target.value)}
                          placeholder="3"
                        />
                      </div>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                      <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.phFloor')}</span>
                      <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                        <input
                          className={`${shortFieldClass} sm:ml-auto`}
                          type="number"
                          value={floor}
                          onChange={(e) => setFloor(e.target.value)}
                        />
                      </div>
                    </label>
                  </div>
                </div>
                <div className={`${adminCardClass} space-y-1 p-4`}>
                  <p className="mb-2 text-sm font-semibold text-foreground">
                    {t('admin.bookAreasPurpose')}
                  </p>
                  <div className="min-w-0">
                    {(() => {
                      const purposeIssue = approveIssueFor('purpose');
                      const areaIssue = approveIssueFor('area_sqm');
                      const idealEmpty = !idealParts.trim();
                      return (
                        <>
                          <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookPurpose')}
                            </span>
                            <div className="min-w-0 w-full sm:max-w-[45%] sm:text-right">
                              <select
                                ref={purposeRef}
                                data-book-field="purpose"
                                aria-invalid={purposeIssue ? true : undefined}
                                aria-describedby={purposeIssue ? 'book-hint-purpose' : undefined}
                                className={`${adminFieldClass} ${purposeIssue ? approveWarnFieldClass : ''}`}
                                value={purpose}
                                onChange={(e) => setPurpose(e.target.value)}
                              >
                                <option value="">{t('book.notSpecified')}</option>
                                {BOOK_PURPOSE_VALUES.map((p) => (
                                  <option key={p} value={p}>
                                    {t(
                                      p === 'Жилое'
                                        ? 'admin.bookPurpose_residential'
                                        : 'admin.bookPurpose_commercial',
                                    )}
                                  </option>
                                ))}
                                {purpose.trim() && !isBookPurposeValue(purpose.trim()) ? (
                                  <option value={purpose}>{purpose}</option>
                                ) : null}
                              </select>
                              {purposeIssue ? (
                                <span id="book-hint-purpose" className={`${approveWarnHintClass} mt-1 block`}>
                                  {approveHint(purposeIssue.code)}
                                </span>
                              ) : fieldErrors.purpose ? (
                                <span className="mt-1 block text-xs text-danger">
                                  {fieldErrors.purpose}
                                </span>
                              ) : null}
                            </div>
                          </label>
                          <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookArea')}
                              <span className="mt-0.5 block text-[11px] font-normal text-muted">
                                {t('admin.bookAreaHint')}
                              </span>
                            </span>
                            <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                              <div className="flex items-center justify-end gap-2">
                                <input
                                  ref={areaRef}
                                  data-book-field="area_sqm"
                                  aria-invalid={areaIssue ? true : undefined}
                                  aria-describedby={areaIssue ? 'book-hint-area' : undefined}
                                  className={`${shortFieldClass} ${areaIssue ? approveWarnFieldClass : ''}`}
                                  value={areaSqm}
                                  onChange={(e) => setAreaSqm(e.target.value)}
                                />
                                <span className="whitespace-nowrap text-xs text-muted">
                                  {t('common.sqm')}
                                </span>
                              </div>
                              {areaIssue ? (
                                <span id="book-hint-area" className={`${approveWarnHintClass} mt-1 block`}>
                                  {approveHint(areaIssue.code)}
                                </span>
                              ) : fieldErrors.area_sqm ? (
                                <span className="mt-1 block text-xs text-danger">
                                  {fieldErrors.area_sqm}
                                </span>
                              ) : null}
                            </div>
                          </label>
                          <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookLivingArea')}
                              <span className="mt-0.5 block text-[11px] font-normal text-muted">
                                {t('admin.bookLivingAreaHint')}
                              </span>
                            </span>
                            <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                              <div className="flex items-center justify-end gap-2">
                                <input
                                  ref={livingAreaRef}
                                  className={shortFieldClass}
                                  value={livingAreaSqm}
                                  onChange={(e) => setLivingAreaSqm(e.target.value)}
                                />
                                <span className="whitespace-nowrap text-xs text-muted">
                                  {t('common.sqm')}
                                </span>
                              </div>
                              {fieldErrors.living_area_sqm ? (
                                <span className="mt-1 block text-xs text-danger">
                                  {fieldErrors.living_area_sqm}
                                </span>
                              ) : null}
                            </div>
                          </label>
                          <div className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookIdealPartsArea')}
                              <span className="mt-0.5 block text-[11px] font-normal text-muted">
                                {t('admin.bookIdealPartsAreaHint')}
                              </span>
                            </span>
                            <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                              <span className="whitespace-nowrap font-medium tabular-nums text-foreground">
                                {(() => {
                                  const idealArea = idealPartsAreaFromBook(areaSqm, livingAreaSqm);
                                  if (idealArea == null) return t('book.notSpecified');
                                  const formatted = formatAreaSqm(idealArea, locale);
                                  return `${formatted ?? idealArea}\u00a0${t('common.sqm')}`;
                                })()}
                              </span>
                            </div>
                          </div>
                          <label className="flex min-w-0 flex-col gap-1 border-b border-border py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookIdealParts')}
                              <span className="mt-0.5 block text-[11px] font-normal text-muted">
                                {t('admin.bookIdealPartsHint')}
                              </span>
                            </span>
                            <div className="min-w-0 sm:max-w-[45%] sm:text-right">
                              <div className="flex items-center justify-end gap-2">
                                <input
                                  ref={idealPartsRef}
                                  data-book-field="ideal_parts_percent"
                                  aria-describedby={idealEmpty ? 'book-hint-ideal-vote' : undefined}
                                  className={shortFieldClass}
                                  value={idealParts}
                                  onChange={(e) => setIdealParts(e.target.value)}
                                />
                                <span className="whitespace-nowrap text-xs text-muted">%</span>
                              </div>
                              {fieldErrors.ideal_parts_percent ? (
                                <span className="mt-1 block text-xs text-danger">
                                  {fieldErrors.ideal_parts_percent}
                                </span>
                              ) : idealEmpty ? (
                                <span id="book-hint-ideal-vote" className="mt-1 block text-xs text-muted">
                                  {t('admin.bookIdealMissingVoteBlock')}
                                </span>
                              ) : null}
                            </div>
                          </label>
                          <label className="flex min-w-0 flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                            <span className="shrink-0 text-secondary sm:max-w-[55%]">
                              {t('admin.bookIdealSource')}
                            </span>
                            <div className="min-w-0 w-full sm:max-w-[45%] sm:text-right">
                              <input
                                className={adminFieldClass}
                                value={idealPartsSource}
                                onChange={(e) => setIdealPartsSource(e.target.value)}
                              />
                            </div>
                          </label>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                <div className={`${adminCardClass} p-4 text-sm`}>
                  <p className="mb-1 text-sm font-semibold text-foreground">
                    {t('admin.bookObjectParams')}
                  </p>
                  <div className="min-w-0">
                    <AdminInfoRow
                      label={t('admin.phAptNo')}
                      value={displayValue(apartmentNumber, t('book.notSpecified'))}
                    />
                    <AdminInfoRow
                      label={t('admin.bookSection')}
                      value={displayValue(sectionCode, t('book.notSpecified'))}
                    />
                    <AdminInfoRow
                      label={t('admin.bookBlock')}
                      value={displayValue(blockCode, t('book.notSpecified'))}
                    />
                    <AdminInfoRow
                      label={t('admin.phFloor')}
                      value={displayValue(floor, t('book.notSpecified'))}
                    />
                  </div>
                </div>
                <div className={`${adminCardClass} p-4 text-sm`}>
                  <p className="mb-1 text-sm font-semibold text-foreground">
                    {t('admin.bookAreasPurpose')}
                  </p>
                  <div className="min-w-0">
                    <AdminInfoRow
                      label={t('admin.bookPurpose')}
                      value={
                        purpose.trim() === 'Жилое'
                          ? t('admin.bookPurpose_residential')
                          : purpose.trim() === 'Коммерческое'
                            ? t('admin.bookPurpose_commercial')
                            : displayValue(purpose, t('book.notSpecified'))
                      }
                    />
                    <AdminInfoRow
                      label={t('admin.bookArea')}
                      value={formatBookAreaDisplay(
                        areaSqm,
                        locale,
                        t('common.sqm'),
                        t('book.notSpecified'),
                      ).replace(/ (\S+)$/, '\u00a0$1')}
                      valueClassName="whitespace-nowrap"
                    />
                    <AdminInfoRow
                      label={t('admin.bookLivingArea')}
                      value={formatBookAreaDisplay(
                        livingAreaSqm,
                        locale,
                        t('common.sqm'),
                        t('book.notSpecified'),
                      ).replace(/ (\S+)$/, '\u00a0$1')}
                      valueClassName={livingAreaSqm.trim() ? 'whitespace-nowrap' : ''}
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealPartsArea')}
                      value={(() => {
                        const idealArea = idealPartsAreaFromBook(areaSqm, livingAreaSqm);
                        if (idealArea == null) return t('book.notSpecified');
                        const formatted = formatAreaSqm(idealArea, locale);
                        return `${formatted ?? idealArea}\u00a0${t('common.sqm')}`;
                      })()}
                      valueClassName={
                        idealPartsAreaFromBook(areaSqm, livingAreaSqm) != null
                          ? 'whitespace-nowrap'
                          : ''
                      }
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealParts')}
                      value={
                        idealParts.trim()
                          ? `${formatIdealPartsPercent(idealParts, locale) ?? idealParts}\u00a0%`
                          : t('admin.bookIdealEmptyDash')
                      }
                      valueClassName={idealParts.trim() ? 'whitespace-nowrap' : ''}
                      hint={
                        !idealParts.trim() ? t('admin.bookIdealMissingVoteBlock') : null
                      }
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealSource')}
                      value={displayValue(idealPartsSource, t('admin.bookNotSpecifiedMasc'))}
                    />
                  </div>
                </div>
              </div>
            )
          ) : null}

          {cardTab === 'owners' ? (
            <div className="space-y-4" data-book-field="owners">
              {(() => {
                const ownTypeIssue = !cardApproved ? approveIssueFor('ownership_type') : undefined;
                const shareSum = ownersShareSum(owners);
                const shareAllFilled =
                  owners.length > 0 &&
                  owners.every((o) => parseOptionalPercent(o.ownership_share_percent) != null);
                const shareAny = owners.some(
                  (o) => parseOptionalPercent(o.ownership_share_percent) != null,
                );
                const shareSumIssue = !cardApproved ? approveIssueFor('share_sum') : undefined;
                const shareSumLabel =
                  shareAny && shareAllFilled
                    ? `${formatIdealPartsPercent(String(shareSum), locale) ?? String(shareSum)}\u00a0% / 100\u00a0%`
                    : '— / 100\u00a0%';
                const savedShareSum = (() => {
                  if (!cardBaseline) return null;
                  try {
                    return ownersShareSum(parseCardDraft(cardBaseline).owners);
                  } catch {
                    return null;
                  }
                })();
                const savedShareLabel =
                  savedShareSum != null
                    ? `${formatIdealPartsPercent(String(savedShareSum), locale) ?? String(savedShareSum)}\u00a0% / 100\u00a0%`
                    : null;
                const shareSumsDiffer =
                  cardEditing &&
                  savedShareSum != null &&
                  shareAny &&
                  shareAllFilled &&
                  Math.abs(savedShareSum - shareSum) > 0.000001;
                return (
                  <div
                    className={`rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm ${
                      ownTypeIssue || shareSumIssue || fieldErrors.share_sum
                        ? approveWarnRowClass
                        : ''
                    }`}
                    data-book-field="ownership_summary"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:gap-0 sm:divide-x sm:divide-border">
                      <div
                        className="min-w-0 sm:flex-1 sm:px-3 sm:first:pl-0 sm:last:pr-0"
                        data-book-field="ownership_type"
                      >
                        <p className="text-xs text-secondary">{t('admin.bookOwnershipType')}</p>
                        {cardEditing && !cardApproved ? (
                          <select
                            ref={ownershipTypeRef}
                            aria-invalid={ownTypeIssue ? true : undefined}
                            aria-describedby={ownTypeIssue ? 'book-hint-ownership_type' : undefined}
                            className={`${adminFieldClass} mt-1 ${ownTypeIssue ? approveWarnFieldClass : ''}`}
                            value={ownershipType}
                            onChange={(e) =>
                              setOwnershipType(
                                e.target.value === 'sole' || e.target.value === 'shared'
                                  ? e.target.value
                                  : '',
                              )
                            }
                          >
                            <option value="">{t('book.notSpecified')}</option>
                            {OWNERSHIP_TYPES.map((ot) => (
                              <option key={ot} value={ot}>
                                {t(`admin.bookType_${ot}`)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="mt-0.5 font-medium text-foreground">
                            {ownershipType
                              ? t(`admin.bookType_${ownershipType}`)
                              : t('book.notSpecified')}
                          </p>
                        )}
                        {ownTypeIssue ? (
                          <button
                            type="button"
                            id="book-hint-ownership_type"
                            className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                            onClick={() => jumpToApproveIssue(ownTypeIssue, { forceEdit: true })}
                          >
                            {approveHint(ownTypeIssue.code)}
                          </button>
                        ) : cardEditing && !cardApproved && fieldErrors.ownership_type ? (
                          <span className="mt-1 text-xs text-danger">{fieldErrors.ownership_type}</span>
                        ) : null}
                      </div>
                      <div
                        className="min-w-0 sm:flex-1 sm:px-3"
                        data-book-field="share_sum"
                      >
                        <p className="text-xs text-secondary">{t('admin.bookShareSumShort')}</p>
                        <p
                          className={`mt-0.5 font-medium tabular-nums ${
                            shareSumIssue || fieldErrors.share_sum
                              ? 'text-amber-800'
                              : 'text-foreground'
                          }`}
                        >
                          {shareSumLabel}
                        </p>
                        {shareSumsDiffer && savedShareLabel ? (
                          <p className="mt-1 text-[11px] text-secondary">
                            {t('admin.bookShareSumSaved', { sum: savedShareLabel })}
                            {' · '}
                            {t('admin.bookShareSumDraft', { sum: shareSumLabel })}
                            <span className="mt-0.5 block text-amber-800">
                              {t('admin.bookShareSumDifferHint')}
                            </span>
                          </p>
                        ) : null}
                        {fieldErrors.share_sum ? (
                          <p className="mt-1 text-xs text-danger">{fieldErrors.share_sum}</p>
                        ) : shareSumIssue ? (
                          <p className={`${approveWarnHintClass} mt-1`}>
                            {approveHint(shareSumIssue.code)}
                          </p>
                        ) : cardEditing && !cardApproved && shareAny && !shareAllFilled ? (
                          <p className={`${approveWarnHintClass} mt-1`}>
                            {t('admin.bookFieldHint_share_sum_fill')}
                          </p>
                        ) : null}
                      </div>
                      <div className="min-w-0 sm:flex-1 sm:px-3 sm:last:pr-0">
                        <p className="text-xs text-secondary">{t('admin.bookOwnersCountLabel')}</p>
                        <p className="mt-0.5 font-medium tabular-nums text-foreground">
                          {owners.length}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {cardEditing && cardApproved ? (
                    <p className="max-w-md text-xs text-secondary">
                      {t('admin.bookCompositionViaTransfer')}
                    </p>
                  ) : cardEditing && cardLegacyAccess && !cardApproved ? (
                    <p className="max-w-md text-xs text-secondary">
                      {t('admin.bookLegacyShareEditableHint')}
                    </p>
                  ) : (
                    <span className="sr-only">{t('admin.bookOwners')}</span>
                  )}
                  {cardEditing && !cardApproved && !cardLegacyAccess ? (
                    <AdminSecondaryButton
                      type="button"
                      onClick={() => setOwners((prev) => [...prev, emptyOwner()])}
                    >
                      {t('admin.bookAddOwner')}
                    </AdminSecondaryButton>
                  ) : null}
                </div>
                {owners.map((owner, idx) => {
                  const empty = t('book.notSpecified');
                  const title = ownerDisplayName(owner, `${t('admin.bookOwners')} ${idx + 1}`);
                  const shareFmt =
                    formatIdealPartsPercent(owner.ownership_share_percent, locale) ??
                    displayValue(owner.ownership_share_percent, empty);
                  const computedWeight = computeOwnerVoteWeightPercent(
                    parseOptionalPercent(idealParts),
                    parseOptionalPercent(owner.ownership_share_percent),
                  );
                  const weightFmt =
                    computedWeight != null
                      ? (formatIdealPartsPercent(String(computedWeight), locale) ??
                        String(computedWeight))
                      : null;
                  const kindIssue = !cardApproved
                    ? approveIssueFor('entity_kind', idx)
                    : undefined;
                  const emailIssue = !cardApproved ? approveIssueFor('email', idx) : undefined;
                  const shareIssue = !cardApproved
                    ? approveIssueFor('ownership_share_percent', idx)
                    : undefined;
                  const nameIssue = !cardApproved
                    ? approveIssueFor('owner_name', idx)
                    : undefined;
                  const isLegalEntity = owner.entity_kind === 'legal_entity';
                  const isSoleTrader = owner.entity_kind === 'sole_trader';
                  const showEntityFields = isLegalEntity || isSoleTrader;
                  const showNaturalNameFields = !isLegalEntity;
                  const firstDv = {
                    value: displayValue(owner.first_name, empty),
                    empty: !owner.first_name.trim(),
                  };
                  const middleDv = {
                    value: displayValue(owner.middle_name, empty),
                    empty: !owner.middle_name.trim(),
                  };
                  const lastDv = {
                    value: displayValue(owner.last_name, empty),
                    empty: !owner.last_name.trim(),
                  };
                  const entityDv = {
                    value: displayValue(owner.entity_name, empty),
                    empty: !owner.entity_name.trim(),
                  };
                  const eikDv = {
                    value: displayValue(owner.eik_bulstat, empty),
                    empty: !owner.eik_bulstat.trim(),
                  };
                  const emailDv = {
                    value: displayValue(owner.email, empty),
                    empty: !owner.email.trim(),
                  };
                  const phoneDv = {
                    value: displayValue(owner.phone, empty),
                    empty: !owner.phone.trim(),
                  };
                  const phone2Dv = {
                    value: displayValue(owner.phone_secondary, empty),
                    empty: !owner.phone_secondary.trim(),
                  };

                  if (!cardEditing) {
                    return (
                      <div
                        key={owner.id ?? idx}
                        className={`${adminCardClass} overflow-hidden p-0`}
                      >
                        <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                          <div className="min-w-0 space-y-1.5">
                            <p className="min-w-0 break-words text-base font-semibold text-foreground [overflow-wrap:anywhere]">
                              {title}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex max-w-full rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-secondary">
                                {owner.entity_kind
                                  ? t(`admin.bookEntity_${owner.entity_kind}`)
                                  : empty}
                              </span>
                              {owner.id != null ? (
                                <StatusBadge
                                  label={
                                    owner.owner_data_confirmed_at
                                      ? t('admin.bookOwnerDataConfirmed')
                                      : t('admin.bookOwnerDataPending')
                                  }
                                  tone={owner.owner_data_confirmed_at ? 'success' : 'warning'}
                                />
                              ) : null}
                            </div>
                          </div>
                          <div className="shrink-0 space-y-1 text-sm sm:text-right">
                            <p className="text-secondary">
                              {t('admin.bookShareInApartment')}{' '}
                              <span className="font-semibold tabular-nums text-foreground">
                                {owner.ownership_share_percent.trim()
                                  ? `${shareFmt}\u00a0%`
                                  : empty}
                              </span>
                            </p>
                            <p className="text-secondary">
                              {t('admin.bookVoteWeightHeader')}{' '}
                              <span className="font-semibold tabular-nums text-foreground">
                                {weightFmt != null
                                  ? `${weightFmt}\u00a0%`
                                  : t('admin.bookVoteWeightClarify')}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="grid gap-0 lg:grid-cols-2 lg:divide-x lg:divide-border">
                          <div
                            className={`min-w-0 px-4 py-3 ${nameIssue || kindIssue ? approveWarnRowClass : ''}`}
                            data-book-field="owner_name"
                            data-owner-index={idx}
                          >
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                              {t('admin.bookOwnerDataSection')}
                            </p>
                            <div className="min-w-0" data-book-field="entity_kind" data-owner-index={idx}>
                              {showEntityFields ? (
                                <>
                                  <AdminInfoRow
                                    label={t('admin.bookEntityName')}
                                    value={entityDv.value}
                                    valueClassName={emptyValueClass(entityDv.empty)}
                                    className="md:col-span-2"
                                  />
                                  <AdminInfoRow
                                    label={t('admin.bookEik')}
                                    value={eikDv.value}
                                    valueClassName={emptyValueClass(eikDv.empty)}
                                  />
                                </>
                              ) : null}
                              {showNaturalNameFields ? (
                                <>
                                  <AdminInfoRow
                                    label={t('admin.bookFirstName')}
                                    value={firstDv.value}
                                    valueClassName={emptyValueClass(firstDv.empty)}
                                  />
                                  <AdminInfoRow
                                    label={t('admin.bookMiddleNameShort')}
                                    value={middleDv.value}
                                    valueClassName={emptyValueClass(middleDv.empty)}
                                  />
                                  <AdminInfoRow
                                    label={t('admin.bookLastName')}
                                    value={lastDv.value}
                                    valueClassName={emptyValueClass(lastDv.empty)}
                                  />
                                </>
                              ) : null}
                              {kindIssue ? (
                                <button
                                  type="button"
                                  className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                  onClick={() => jumpToApproveIssue(kindIssue, { forceEdit: true })}
                                >
                                  {approveHint(kindIssue.code)}
                                </button>
                              ) : null}
                              {nameIssue ? (
                                <button
                                  type="button"
                                  className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                  onClick={() => jumpToApproveIssue(nameIssue, { forceEdit: true })}
                                >
                                  {approveHint(nameIssue.code)}
                                </button>
                              ) : null}
                            </div>
                          </div>

                          <div className="min-w-0 px-4 py-3">
                            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                              {t('admin.bookContactsAccessSection')}
                            </p>
                            <div
                              className={emailIssue ? `${approveWarnRowClass} p-1` : undefined}
                              data-book-field="email"
                              data-owner-index={idx}
                            >
                              <AdminInfoRow
                                label={t('admin.bookAccessEmailLabel')}
                                value={emailDv.value}
                                valueClassName={emptyValueClass(emailDv.empty)}
                              />
                              {emailIssue ? (
                                <button
                                  type="button"
                                  className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                  onClick={() => jumpToApproveIssue(emailIssue, { forceEdit: true })}
                                >
                                  {approveHint(emailIssue.code)}
                                </button>
                              ) : null}
                              {cardApproved && owner.id != null ? (
                                <button
                                  type="button"
                                  className="mt-1 text-left text-xs font-medium text-accent underline-offset-2 hover:underline"
                                  disabled={busy || emailChangeBusy}
                                  onClick={() => openEmailChange(owner.id!)}
                                >
                                  {t('admin.bookAccessEmailChangeAction')}
                                </button>
                              ) : null}
                            </div>
                            <AdminInfoRow
                              label={t('admin.phPhonePrimary')}
                              value={phoneDv.value}
                              valueClassName={emptyValueClass(phoneDv.empty)}
                            />
                            <AdminInfoRow
                              label={t('admin.phPhoneSecondary')}
                              value={phone2Dv.value}
                              valueClassName={emptyValueClass(phone2Dv.empty)}
                            />
                            {shareIssue ? (
                              <button
                                type="button"
                                className={`${approveWarnHintClass} mt-2 text-left underline-offset-2 hover:underline`}
                                data-book-field="ownership_share_percent"
                                data-owner-index={idx}
                                onClick={() => jumpToApproveIssue(shareIssue, { forceEdit: true })}
                              >
                                {approveHint(shareIssue.code)}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const kindIssueEdit = kindIssue;
                  const emailIssueEdit = emailIssue;
                  const shareIssueEdit = shareIssue;
                  const nameIssueEdit = nameIssue;
                  return (
                    <div
                      key={owner.id ?? idx}
                      className={`${adminCardClass} space-y-3 overflow-hidden p-0`}
                    >
                      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <p className="min-w-0 break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                            {title}
                          </p>
                          <p className="mt-1 text-xs text-secondary">
                            {t('admin.bookShareInApartment')}{' '}
                            <span className="font-medium tabular-nums text-foreground">
                              {owner.ownership_share_percent.trim()
                                ? `${shareFmt}\u00a0%`
                                : '—'}
                            </span>
                            {' · '}
                            {t('admin.bookVoteWeightHeader')}{' '}
                            <span className="font-medium tabular-nums text-foreground">
                              {weightFmt != null ? `${weightFmt}\u00a0%` : '—'}
                            </span>
                          </p>
                        </div>
                        {!cardApproved && owners.length > 1 ? (
                          <button
                            type="button"
                            className="shrink-0 text-xs text-danger hover:underline"
                            onClick={() => setOwners((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            {t('common.delete')}
                          </button>
                        ) : null}
                      </div>

                      <div className="grid gap-4 px-4 pb-4 lg:grid-cols-2">
                        <div className="min-w-0 space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            {t('admin.bookOwnerDataSection')}
                          </p>
                          <label className="grid gap-1 text-xs text-secondary">
                            {t('admin.bookEntityKind')}
                            <select
                              data-book-field="entity_kind"
                              data-owner-index={idx}
                              aria-invalid={kindIssueEdit ? true : undefined}
                              aria-describedby={
                                kindIssueEdit ? `book-hint-entity_kind-${idx}` : undefined
                              }
                              className={`${adminFieldClass} ${kindIssueEdit ? approveWarnFieldClass : ''}`}
                              value={owner.entity_kind}
                              disabled={cardApproved}
                              onChange={(e) => {
                                const v = e.target.value as BookEntityKind | '';
                                setOwners((prev) =>
                                  prev.map((o, i) => (i === idx ? { ...o, entity_kind: v } : o)),
                                );
                              }}
                            >
                              <option value="">{t('book.notSpecified')}</option>
                              {BOOK_ENTITY_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {t(`admin.bookEntity_${k}`)}
                                </option>
                              ))}
                            </select>
                            {kindIssueEdit ? (
                              <span
                                id={`book-hint-entity_kind-${idx}`}
                                className={approveWarnHintClass}
                              >
                                {approveHint(kindIssueEdit.code)}
                              </span>
                            ) : null}
                          </label>
                          {showEntityFields ? (
                            <>
                              <label className="grid gap-1 text-xs text-secondary">
                                {t('admin.bookEntityName')}
                                <input
                                  className={adminFieldClass}
                                  value={owner.entity_name}
                                  onChange={(e) =>
                                    setOwners((prev) =>
                                      prev.map((o, i) =>
                                        i === idx ? { ...o, entity_name: e.target.value } : o,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <label className="grid gap-1 text-xs text-secondary">
                                {t('admin.bookEik')}
                                <input
                                  className={shortFieldClass}
                                  value={owner.eik_bulstat}
                                  onChange={(e) =>
                                    setOwners((prev) =>
                                      prev.map((o, i) =>
                                        i === idx ? { ...o, eik_bulstat: e.target.value } : o,
                                      ),
                                    )
                                  }
                                />
                              </label>
                            </>
                          ) : null}
                          {showNaturalNameFields ? (
                            <>
                              <label className="grid gap-1 text-xs text-secondary">
                                {t('admin.bookFirstName')}
                                <input
                                  data-book-field="owner_name"
                                  data-owner-index={idx}
                                  aria-invalid={nameIssueEdit ? true : undefined}
                                  aria-describedby={
                                    nameIssueEdit
                                      ? `book-hint-owner_name-${idx}`
                                      : `book-hint-owner_name-optional-${idx}`
                                  }
                                  className={`${adminFieldClass} ${nameIssueEdit ? approveWarnFieldClass : ''}`}
                                  value={owner.first_name}
                                  placeholder={
                                    nameIssueEdit ? undefined : t('admin.bookNameOptionalHint')
                                  }
                                  onChange={(e) =>
                                    setOwners((prev) =>
                                      prev.map((o, i) =>
                                        i === idx ? { ...o, first_name: e.target.value } : o,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <label className="grid gap-1 text-xs text-secondary">
                                {t('admin.bookMiddleName')}
                                <input
                                  className={adminFieldClass}
                                  value={owner.middle_name}
                                  placeholder={t('admin.bookNameOptionalHint')}
                                  onChange={(e) =>
                                    setOwners((prev) =>
                                      prev.map((o, i) =>
                                        i === idx ? { ...o, middle_name: e.target.value } : o,
                                      ),
                                    )
                                  }
                                />
                              </label>
                              <label className="grid gap-1 text-xs text-secondary">
                                {t('admin.bookLastName')}
                                <input
                                  className={`${adminFieldClass} ${nameIssueEdit ? approveWarnFieldClass : ''}`}
                                  value={owner.last_name}
                                  placeholder={
                                    nameIssueEdit ? undefined : t('admin.bookNameOptionalHint')
                                  }
                                  onChange={(e) =>
                                    setOwners((prev) =>
                                      prev.map((o, i) =>
                                        i === idx ? { ...o, last_name: e.target.value } : o,
                                      ),
                                    )
                                  }
                                />
                                {nameIssueEdit ? (
                                  <span
                                    id={`book-hint-owner_name-${idx}`}
                                    className={approveWarnHintClass}
                                  >
                                    {approveHint(nameIssueEdit.code)}
                                  </span>
                                ) : (
                                  <span
                                    id={`book-hint-owner_name-optional-${idx}`}
                                    className="text-[11px] text-muted"
                                  >
                                    {t('admin.bookNameOptionalHint')}
                                  </span>
                                )}
                              </label>
                            </>
                          ) : null}
                          <label className="grid gap-1 text-xs text-secondary">
                            {t('admin.bookShare')}
                            <input
                              className={`${shortFieldClass} ${
                                shareIssueEdit || fieldErrors.ownership_share_percent
                                  ? approveWarnFieldClass
                                  : ''
                              }`}
                              data-book-field="ownership_share_percent"
                              data-owner-index={idx}
                              aria-invalid={
                                shareIssueEdit || fieldErrors.ownership_share_percent
                                  ? true
                                  : undefined
                              }
                              aria-describedby={
                                shareIssueEdit || fieldErrors.ownership_share_percent
                                  ? `book-hint-share-${idx}`
                                  : undefined
                              }
                              value={owner.ownership_share_percent}
                              readOnly={cardApproved}
                              disabled={cardApproved}
                              aria-readonly={cardApproved ? 'true' : undefined}
                              onChange={
                                cardApproved
                                  ? undefined
                                  : (e) =>
                                      setOwners((prev) =>
                                        prev.map((o, i) =>
                                          i === idx
                                            ? { ...o, ownership_share_percent: e.target.value }
                                            : o,
                                        ),
                                      )
                              }
                            />
                            {fieldErrors.ownership_share_percent ? (
                              <span id={`book-hint-share-${idx}`} className="text-xs text-danger">
                                {fieldErrors.ownership_share_percent}
                              </span>
                            ) : shareIssueEdit ? (
                              <span id={`book-hint-share-${idx}`} className={approveWarnHintClass}>
                                {approveHint(shareIssueEdit.code)}
                              </span>
                            ) : cardApproved ? (
                              <span className="text-[11px] text-muted">
                                {t('admin.bookShareViaTransfer')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted">
                                {t('admin.bookVoteWeightFormulaHint')}
                              </span>
                            )}
                          </label>
                        </div>

                        <div className="min-w-0 space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            {t('admin.bookContactsAccessSection')}
                          </p>
                          {cardApproved ? (
                            <div className="grid gap-1 text-xs text-secondary">
                              <span>{t('admin.bookAccessEmailLabel')}</span>
                              <input
                                className={`${adminFieldClass} min-w-0`}
                                value={owner.email}
                                readOnly
                                disabled
                                aria-readonly="true"
                              />
                              {owner.id != null ? (
                                <button
                                  type="button"
                                  className="mt-1 w-fit text-left text-xs font-medium text-accent underline-offset-2 hover:underline"
                                  disabled={busy || emailChangeBusy}
                                  onClick={() => openEmailChange(owner.id!)}
                                >
                                  {t('admin.bookAccessEmailChangeAction')}
                                </button>
                              ) : null}
                              <p className="text-[11px] text-muted">
                                {t('admin.bookAccessEmailHint')}
                              </p>
                            </div>
                          ) : (
                            <label className="grid gap-1 text-xs text-secondary">
                              {t('admin.bookAccessEmailLabel')}
                              <input
                                data-book-field="email"
                                data-owner-index={idx}
                                aria-invalid={emailIssueEdit ? true : undefined}
                                aria-describedby={
                                  emailIssueEdit ? `book-hint-email-${idx}` : undefined
                                }
                                className={`${adminFieldClass} ${emailIssueEdit ? approveWarnFieldClass : ''}`}
                                value={owner.email}
                                onChange={(e) =>
                                  setOwners((prev) =>
                                    prev.map((o, i) =>
                                      i === idx ? { ...o, email: e.target.value } : o,
                                    ),
                                  )
                                }
                              />
                              {emailIssueEdit ? (
                                <span id={`book-hint-email-${idx}`} className={approveWarnHintClass}>
                                  {approveHint(emailIssueEdit.code)}
                                </span>
                              ) : (
                                <span className="text-[11px] text-muted">
                                  {t('admin.bookDraftEmailNoAccess')}
                                </span>
                              )}
                            </label>
                          )}
                          <label className="grid gap-1 text-xs text-secondary">
                            {t('admin.phPhonePrimary')}
                            <input
                              className={adminFieldClass}
                              value={owner.phone}
                              onChange={(e) =>
                                setOwners((prev) =>
                                  prev.map((o, i) =>
                                    i === idx ? { ...o, phone: e.target.value } : o,
                                  ),
                                )
                              }
                            />
                          </label>
                          <label className="grid gap-1 text-xs text-secondary">
                            {t('admin.phPhoneSecondary')}
                            <input
                              className={adminFieldClass}
                              value={owner.phone_secondary}
                              onChange={(e) =>
                                setOwners((prev) =>
                                  prev.map((o, i) =>
                                    i === idx ? { ...o, phone_secondary: e.target.value } : o,
                                  ),
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {emailChangeOwnerId != null && cardApproved ? (
                <div className={`${adminCardClass} space-y-3 p-4`} role="dialog" aria-labelledby="book-access-email-title">
                  <h4 id="book-access-email-title" className="text-sm font-semibold">
                    {t('admin.bookAccessEmailChangeTitle')}
                  </h4>
                  <p className="text-xs text-secondary">{t('admin.bookAccessEmailChangeBody')}</p>
                  <p className="text-xs text-secondary">
                    {t('admin.bookAccessEmailCurrent')}:{' '}
                    <span className="font-medium text-foreground">
                      {owners.find((o) => o.id === emailChangeOwnerId)?.email || t('book.notSpecified')}
                    </span>
                  </p>
                  {emailChangePending ? (
                    <div className="space-y-2 rounded-lg border border-border bg-background px-3 py-2 text-xs">
                      <p>
                        {t('admin.bookAccessEmailPending')}:{' '}
                        <span className="font-medium">{emailChangePending.new_email}</span>
                      </p>
                      {emailChangePending.auth_user_exists_for_new ? (
                        <p className="text-warning">{t('admin.bookAccessEmailAuthConflictWarn')}</p>
                      ) : null}
                      <label className="grid gap-1 text-secondary">
                        {t('admin.bookAccessEmailAttest')}
                        <textarea
                          className={adminFieldClass}
                          rows={2}
                          value={emailChangeAttest}
                          onChange={(e) => setEmailChangeAttest(e.target.value)}
                          disabled={emailChangeBusy || Boolean(emailChangePending.confirmation_token)}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <AdminPrimaryButton
                          type="button"
                          disabled={emailChangeBusy}
                          onClick={() => void confirmAccessEmailChange()}
                        >
                          {t('admin.bookAccessEmailConfirm')}
                        </AdminPrimaryButton>
                        <AdminSecondaryButton
                          type="button"
                          disabled={emailChangeBusy}
                          onClick={() => void cancelAccessEmailChange()}
                        >
                          {t('admin.bookAccessEmailCancel')}
                        </AdminSecondaryButton>
                      </div>
                      <p className="text-[11px] text-muted">{t('admin.bookAccessEmailMailBgOnly')}</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="grid gap-1 text-xs text-secondary">
                        {t('admin.bookAccessEmailNew')}
                        <input
                          className={adminFieldClass}
                          type="email"
                          value={emailChangeNew}
                          onChange={(e) => setEmailChangeNew(e.target.value)}
                          disabled={emailChangeBusy}
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-secondary">
                        {t('admin.bookAccessEmailNote')}
                        <input
                          className={adminFieldClass}
                          value={emailChangeNote}
                          onChange={(e) => setEmailChangeNote(e.target.value)}
                          disabled={emailChangeBusy}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <AdminPrimaryButton
                          type="button"
                          disabled={emailChangeBusy}
                          onClick={() => void requestAccessEmailChange()}
                        >
                          {t('admin.bookAccessEmailRequest')}
                        </AdminPrimaryButton>
                        <AdminSecondaryButton
                          type="button"
                          disabled={emailChangeBusy}
                          onClick={() => setEmailChangeOwnerId(null)}
                        >
                          {t('common.cancel')}
                        </AdminSecondaryButton>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

            </div>
          ) : null}

          {cardTab === 'invites' ? (
            <div className="space-y-3" data-book-tab="invites">
              <h4 className="text-sm font-semibold">{t('admin.bookInvites')}</h4>
              {!cardApproved ? (
                <p className="text-sm text-secondary">{t('admin.bookInviteAfterApprove')}</p>
              ) : (
                <p className="text-xs text-secondary">
                  {emailModuleReady
                    ? t('admin.bookInviteHintMailOn')
                    : t('admin.bookInviteHint')}
                </p>
              )}
              {(() => {
                const rows = owners.filter((o) => o.id != null);
                const mailOn = emailModuleReady === true;
                const primaryActionLabel = mailOn
                  ? t('admin.bookInviteSendMail')
                  : t('admin.bookInviteCopyLink');
                const resendActionLabel = mailOn
                  ? t('admin.bookInviteResendMail')
                  : t('admin.bookInviteResend');
                if (rows.length === 0) {
                  return <p className="text-xs text-muted">{t('admin.bookInviteNoOwners')}</p>;
                }
                return (
                  <ul className="space-y-2">
                    {rows.map((o) => {
                      const email = o.email.trim();
                      const nameParts = [o.first_name, o.middle_name, o.last_name, o.entity_name]
                        .map((x) => x.trim())
                        .filter(Boolean)
                        .join(' ');
                      const title = nameParts || email || t('book.notSpecified');
                      const latest = latestInviteForOwner(o.id!, email);
                      const rowState = resolveBookInviteRowState(o, latest);
                      const accessActive = rowState.kind === 'access_active';
                      const pendingInvite =
                        rowState.kind === 'pending' ? rowState.invite : null;
                      const selected = inviteOwnerId === o.id;
                      const mailLabel = inviteMailStatusLabel(
                        pendingInvite?.delivery_status ?? latest?.delivery_status,
                      );
                      return (
                        <li
                          key={o.id!}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 ${
                            selected ? 'border-accent/40' : 'border-border'
                          }`}
                          data-book-invite-owner={o.id!}
                          data-book-mail-ready={mailOn ? '1' : '0'}
                          data-book-invite-state={rowState.kind}
                        >
                          <div className="min-w-0">
                            <p
                              className="truncate text-sm font-medium text-foreground"
                              title={title}
                            >
                              {title}
                            </p>
                            {email ? (
                              <p className="truncate text-xs text-muted">{email}</p>
                            ) : (
                              <p className="truncate text-xs text-muted">
                                {t('admin.bookInviteMissingEmail')}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {accessActive ? (
                              <StatusBadge
                                label={t('admin.bookInviteAccessActive')}
                                tone="success"
                              />
                            ) : rowState.kind === 'pending' ? (
                              <>
                                <StatusBadge
                                  label={t('admin.bookInviteStatus_pending')}
                                  tone="info"
                                />
                                {rowState.wasRevoked ? (
                                  <StatusBadge
                                    label={t('admin.bookInviteAccessRevoked')}
                                    tone="warning"
                                  />
                                ) : null}
                                {mailLabel ? (
                                  <StatusBadge
                                    label={mailLabel}
                                    tone={
                                      /не отправил|failed|error|грешк/i.test(mailLabel)
                                        ? 'danger'
                                        : /ещё не ушл|not sent yet|още не е изпратен/i.test(
                                              mailLabel,
                                            )
                                          ? 'info'
                                          : 'success'
                                    }
                                  />
                                ) : null}
                              </>
                            ) : rowState.kind === 'access_revoked' ? (
                              <StatusBadge
                                label={t('admin.bookInviteAccessRevoked')}
                                tone="warning"
                              />
                            ) : rowState.kind === 'invite' ? (
                              <StatusBadge
                                label={t(
                                  `admin.bookInviteStatus_${rowState.status}` as 'admin.bookInviteStatus_pending',
                                )}
                                tone={
                                  rowState.status === 'revoked' || rowState.status === 'expired'
                                    ? 'warning'
                                    : rowState.status === 'accepted'
                                      ? 'info'
                                      : 'info'
                                }
                              />
                            ) : (
                              <StatusBadge
                                label={t('admin.bookInviteNotSent')}
                                tone="neutral"
                              />
                            )}
                            {!cardApproved ? null : accessActive ? null : !email ? null : pendingInvite ? (
                              <>
                                <AdminSecondaryButton
                                  type="button"
                                  className="min-h-9 px-3 text-sm"
                                  disabled={busy}
                                  onClick={() => void resendOwnerInvite(pendingInvite.id)}
                                >
                                  {resendActionLabel}
                                </AdminSecondaryButton>
                                <button
                                  type="button"
                                  className="text-xs text-danger hover:underline"
                                  disabled={busy}
                                  onClick={() => {
                                    void (async () => {
                                      setBusy(true);
                                      try {
                                        const { error: rpcErr } = await supabase.rpc(
                                          'admin_revoke_property_invite',
                                          { p_invite_id: pendingInvite.id },
                                        );
                                        if (rpcErr) throw rpcErr;
                                        await emailCoreCancelPb1InviteOutbox(
                                          supabase,
                                          pendingInvite.id,
                                        );
                                        setInvites((prev) =>
                                          prev.map((x) =>
                                            x.id === pendingInvite.id
                                              ? { ...x, status: 'revoked' }
                                              : x,
                                          ),
                                        );
                                      } catch (e: unknown) {
                                        setError(ownerVisibleError(e, t('admin.errGeneric'), t));
                                      } finally {
                                        setBusy(false);
                                      }
                                    })();
                                  }}
                                >
                                  {t('admin.bookInviteRevoke')}
                                </button>
                              </>
                            ) : (
                              <AdminSecondaryButton
                                type="button"
                                className="min-h-9 px-3 text-sm"
                                disabled={busy}
                                onClick={() => void createOwnerInvite(o.id!)}
                              >
                                {rowState.kind === 'invite' &&
                                (rowState.status === 'expired' ||
                                  rowState.status === 'revoked' ||
                                  rowState.status === 'accepted')
                                  ? resendActionLabel
                                  : rowState.kind === 'access_revoked'
                                    ? resendActionLabel
                                    : primaryActionLabel}
                              </AdminSecondaryButton>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
              {cardApproved && inviteLink ? (
                <p className="break-all text-xs text-muted">
                  {t('admin.bookInviteLink')}: {inviteLink}
                </p>
              ) : null}
            </div>
          ) : null}

          {cardTab === 'history' ? (
            <div className="space-y-3">
              {changeLog.length === 0 ? (
                <p className="text-xs text-muted">{t('admin.bookHistoryEmpty')}</p>
              ) : (
                <ul className="max-h-[28rem] space-y-2 overflow-auto">
                  {changeLog.map((entry) => {
                    const presented = presentPropertyBookHistoryEntry(entry, apartmentNumber, t);
                    return (
                      <li
                        key={entry.id}
                        className="rounded-lg border border-border bg-background px-3 py-2"
                      >
                        <p className="text-sm font-medium text-foreground">{presented.title}</p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          {entry.changed_at
                            ? formatOwnerDateTime(entry.changed_at, locale)
                            : t('admin.bookHistEmptyValue')}
                          {entry.changed_by_email
                            ? ` · ${t('admin.bookHistoryBy')} ${entry.changed_by_email}`
                            : ''}
                        </p>
                        <ul className="mt-1.5 space-y-0.5 text-xs text-secondary">
                          {presented.details.map((line, idx) => (
                            <li key={`${entry.id}-${idx}`} className="leading-snug">
                              {line}
                            </li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </AdminModal>

    </div>
  );
}
