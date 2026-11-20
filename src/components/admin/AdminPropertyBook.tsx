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

function bookRowReviewRequired(row: PropertyBookListRow): boolean {
  return (
    row.book_review_required === true ||
    row.clarification?.book_review_required === true ||
    (row.clarification?.issues ?? []).some(
      (i) => String((i as { code?: string }).code ?? '') === 'post_transfer_review',
    )
  );
}

function bookRowNeedsClarification(row: PropertyBookListRow): boolean {
  return (
    bookRowReviewRequired(row) ||
    row.needs_clarification === true ||
    row.clarification?.needs_clarification === true ||
    (!row.book_complete && row.validation?.importable !== false)
  );
}

function bookStatusBadge(row: PropertyBookListRow, t: (k: string) => string): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
} {
  // Formal first-approval only (never treat legacy access as approved).
  if (row.book_card_approved === true || row.book_card_approved_at) {
    return { label: t('admin.bookCardApproved'), tone: 'success' };
  }
  if (row.book_card_legacy_access === true) {
    return { label: t('admin.bookCardLegacyAccess'), tone: 'neutral' };
  }
  if (row.book_card_approved === false || row.needs_clarification === true) {
    return { label: t('admin.bookNeedsClarification'), tone: 'warning' };
  }
  if (bookRowReviewRequired(row)) {
    return { label: t('admin.bookNeedsClarification'), tone: 'warning' };
  }
  if (row.book_complete && !bookRowNeedsClarification(row)) {
    return { label: t('admin.bookComplete'), tone: 'success' };
  }
  if (bookRowNeedsClarification(row)) {
    return { label: t('admin.bookNeedsClarification'), tone: 'warning' };
  }
  return { label: t('admin.bookIncomplete'), tone: 'danger' };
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

type CardTab = 'apartment' | 'owners' | 'history';

const CARD_TABS: CardTab[] = ['apartment', 'owners', 'history'];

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
  buildBookApproveIssues,
  bookApproveFieldHintKey,
  countBookApproveIssuesByTab,
  firstBookApproveIssue,
  type BookApproveIssue,
} from '@/lib/propertyBookApproveIssues';
import {
  computeOwnerVoteWeightPercent,
  ownerDocumentedIdealDiverges,
  parseOptionalPercent,
} from '@/lib/propertyBookVoteWeight';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { normalizeFirstRunErrors, type FirstRunErrorRow } from '@/lib/firstRun';
import { presentImportReason } from '@/lib/firstRunUserMessage';
import { FirstRunErrorTable } from '@/components/admin/FirstRunSteps';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';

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
    ownership_share_percent:
      o.ownership_share_percent != null ? String(o.ownership_share_percent) : '',
    ideal_parts_percent: o.ideal_parts_percent != null ? String(o.ideal_parts_percent) : '',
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
  ownershipType: OwnershipType;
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
    idealParts: args.idealParts,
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
      ownership_share_percent: o.ownership_share_percent,
      ideal_parts_percent: o.ideal_parts_percent,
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
  ownershipType: OwnershipType;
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
    ownershipType?: OwnershipType;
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
    ownershipType: d.ownershipType === 'shared' ? 'shared' : 'sole',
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

export function AdminPropertyBook({
  supabase,
  properties,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
}) {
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
  const [cardLegacyAccess, setCardLegacyAccess] = useState(false);
  const [cardVersion, setCardVersion] = useState(0);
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
    }>
  >([]);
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
    if (canSee) void load();
  }, [canSee, load]);

  async function openProperty(id: number) {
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
      setCardTab('apartment');
      setCardEditing(false);
      setFieldErrors({});
      setCardApproved(
        payload.property.book_card_approved === true ||
          payload.property.book_card_approved_at != null,
      );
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
        setInvites(
          ((invData as Array<Record<string, unknown>>) ?? []).map((i) => ({
            id: String(i.id),
            email: String(i.email ?? ''),
            status: String(i.status ?? ''),
            expires_at: String(i.expires_at ?? ''),
            created_at: String(i.created_at ?? ''),
            registry_people_id:
              i.registry_people_id != null ? Number(i.registry_people_id) : null,
          })),
        );
      } else {
        setInvites([]);
      }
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
            payload.property.ownership_type === 'shared' ? 'shared' : 'sole',
          owners: mappedForBaseline,
        }),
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
    setInviteOwnerId(registryPeopleId);
    setBusy(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_create_property_invite', {
        p_property_id: selectedId,
        p_registry_people_id: registryPeopleId,
      });
      if (rpcErr) throw rpcErr;
      const payload = data as {
        id?: string;
        token?: string;
        email?: string;
        email_sent?: boolean;
        delivery_status?: string;
      };
      const token = String(payload.token ?? '');
      const link = buildInviteAbsoluteUrl(token);
      setInviteLink(link);
      let honesty = String(payload.delivery_status ?? 'COPY_LINK');
      try {
        const notify = await emailCoreNotifyPb1Invite(supabase, {
          inviteId: String(payload.id ?? token),
          toEmail: String(payload.email ?? ''),
          inviteLink: link,
          apartment: apartmentNumber || null,
          locale,
        });
        honesty = notify.honesty;
      } catch {
        /* keep COPY_LINK */
      }
      try {
        await navigator.clipboard.writeText(link);
      } catch {
        /* clipboard optional */
      }
      const linkMsg = t('admin.bookInviteLinkCopied');
      const emailMsg =
        honesty === 'ACCEPTED'
          ? t('admin.emailAcceptedByService')
          : honesty === 'QUEUED' || honesty === 'SENT'
            ? t('admin.bookInviteEmailQueued')
            : t('admin.bookInviteEmailNotSent');
      setSuccess(`${linkMsg} ${emailMsg}`);
      const { data: invData } = await supabase.rpc('admin_list_property_invites', {
        p_property_id: selectedId,
      });
      setInvites(
        ((invData as Array<Record<string, unknown>>) ?? []).map((i) => ({
          id: String(i.id),
          email: String(i.email ?? ''),
          status: String(i.status ?? ''),
          expires_at: String(i.expires_at ?? ''),
          created_at: String(i.created_at ?? ''),
          registry_people_id:
            i.registry_people_id != null ? Number(i.registry_people_id) : null,
        })),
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

  async function clearBookReviewRequired() {
    if (!selectedId) return;
    const ok = await confirm({
      title: t('admin.bookClearReviewTitle'),
      description: t('admin.bookClearReviewBody'),
      confirmLabel: t('admin.bookClearReviewConfirm'),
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
      setSuccess(t('admin.bookCardApprovedDone'));
      setCardApproved(true);
      setCardVersion(Number(payload.book_card_version ?? cardVersion + 1));
      await load();
      await openProperty(selectedId);
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/already_approved/i.test(raw)) {
        setError(t('admin.bookCardAlreadyApproved'));
        setCardApproved(true);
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

  async function saveCard() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    setFieldErrors({});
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
        p_ideal_parts_percent: idealParts.trim() ? Number(idealParts) : null,
        p_ownership_type: ownershipType || null,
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

      // Draft (unapproved): roster edits allowed without granting access.
      // Approved: in-place FIO/phones only — composition/email/share blocked server-side.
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
        validation?: { ok?: boolean; errors?: string[] };
        owners?: Array<Record<string, unknown>>;
      };
      const validation = payload?.validation;
      if (Array.isArray(payload.owners)) {
        const mapped = payload.owners.map((o) => mapOwnerFromRpc(o));
        setOwners(mapped.length > 0 ? mapped : [emptyOwner()]);
        setLoadedOwnerComposition(ownershipComposition(mapped.map((o) => o.entity_kind)));
        setInviteOwnerId(mapped.find((o) => o.id != null)?.id ?? '');
      }
      if (validation && validation.ok === false) {
        setSuccess(null);
        const codes = (validation.errors ?? []).map((code) => String(code));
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
        setSuccess(t('admin.bookSaved'));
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
          owners: Array.isArray(payload.owners)
            ? (payload.owners as Array<Record<string, unknown>>).map((o) => mapOwnerFromRpc(o))
            : owners,
        }),
      );
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e ?? '');
      if (/email_change_blocked/i.test(raw)) {
        setError(t('admin.bookErrEmailChangeBlocked'));
        setCardTab('owners');
      } else if (/owner_removal_blocked/i.test(raw)) {
        setError(t('admin.bookErrOwnerRemovalBlocked'));
        setCardTab('owners');
      } else if (/composition_add_blocked|composition_change_blocked/i.test(raw)) {
        setError(t('admin.bookErrCompositionBlocked'));
        setCardTab('owners');
      } else if (/share_change_blocked|ideal_change_blocked/i.test(raw)) {
        setError(t('admin.bookErrShareChangeBlocked'));
        setCardTab('owners');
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
    setSelectedId('');
    setCardBaseline(null);
    setCardTab('apartment');
    setCardEditing(false);
    setFieldErrors({});
    setInviteLink(null);
    setChangeLog([]);
    setInvites([]);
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
              `${c.apartment_number}\t${c.email}\t${buildInviteAbsoluteUrl(String(c.token))}`,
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
    <div className="space-y-3">
      {dialog}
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
                  <option value="complete">{t('admin.bookFilterComplete')}</option>
                  <option value="incomplete">{t('admin.bookFilterIncomplete')}</option>
                  <option value="needs_clarification">{t('admin.bookFilterNeedsClarification')}</option>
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
                const aptNo = String(row.apartment_number ?? '').trim();
                const aptShort = aptNo
                  ? t('property.identityApt', { n: aptNo })
                  : formatPropertyIdentity(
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
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {row.ownership_type
                            ? t(`admin.bookType_${row.ownership_type}`)
                            : '—'}
                          {' · '}
                          {formatBookOwnersCount(row.owner_count, t)}
                        </p>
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
                    const aptNo = String(row.apartment_number ?? '').trim();
                    const identity = {
                      apartment_number: row.apartment_number,
                      section_code: row.section_code,
                      block_code: row.block_code,
                    };
                    const aptShort = aptNo
                      ? t('property.identityApt', { n: aptNo })
                      : formatPropertyIdentity(identity, t);
                    const aptFull = formatPropertyIdentity(identity, t);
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
                          {row.owner_count <= 0 ? (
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
                          <td className={adminTableCellClass}>{row.apartment_number}</td>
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
                        `${s.apartment_number}${s.email ? ` (${s.email})` : ''} — ${s.reason}`,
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
          const selectedRow = rows.find((r) => r.property_id === selectedId);
          const badge = selectedRow ? bookStatusBadge(selectedRow, t) : null;
          const metaParts: string[] = [];
          if (areaSqm.trim()) {
            metaParts.push(formatBookAreaDisplay(areaSqm, locale, t('common.sqm'), areaSqm.trim()));
          }
          if (floor.trim()) metaParts.push(`${floor.trim()} ${t('common.floor')}`);
          return (
            <>
              {metaParts.length > 0 ? <span>{metaParts.join(' · ')}</span> : null}
              {badge ? <StatusBadge label={badge.label} tone={badge.tone} /> : null}
            </>
          );
        })()}
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            {!cardApproved ? (
              <AdminPrimaryButton
                type="button"
                disabled={
                  busy ||
                  cardDirty ||
                  cardEditing ||
                  approveIssueTotal > 0
                }
                title={
                  approveIssueTotal === 0
                    ? t('admin.bookApproveCard')
                    : t('admin.bookApproveCardDisabledHint')
                }
                onClick={() => void approveCard()}
              >
                {t('admin.bookApproveCard')}
              </AdminPrimaryButton>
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
              const n = id === 'history' ? 0 : approveIssueCounts[id];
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
                <AdminPrimaryButton type="button" disabled={busy} onClick={() => void saveCard()}>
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
          {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
          {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}
          {!cardApproved && cardLegacyAccess ? (
            <AdminInlineAlert tone="info">{t('admin.bookCardLegacyAccessHint')}</AdminInlineAlert>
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
            // Field incompleteness is separate from first-approval status.
            if (!cardApproved || !selectedRow || issues.length === 0) {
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
                const labelKey = `admin.bookIssue_${code}`;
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
                    const labelKey = `admin.bookIssue_${code}`;
                    const label = t(labelKey);
                    return (
                      <li key={`${issue.code}-${issue.registry_people_id ?? idx}-${issue.field}`}>
                        {issue.label ? `${issue.label}: ` : ''}
                        {label === labelKey ? code : label}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {bookRowReviewRequired(selectedRow) ? (
                    <AdminPrimaryButton
                      type="button"
                      disabled={busy || cardEditing}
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
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={`${adminCardClass} space-y-3 p-4 sm:col-span-2`}>
                  <p className="text-sm font-semibold text-foreground">
                    {t('admin.bookObjectParams')}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.phAptNo')}
                      <input
                        ref={aptNoRef}
                        className={shortFieldClass}
                        type="number"
                        value={apartmentNumber}
                        onChange={(e) => setApartmentNumber(e.target.value)}
                      />
                      {fieldErrors.apartment_number ? (
                        <span className="text-xs text-danger">{fieldErrors.apartment_number}</span>
                      ) : null}
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.phFloor')}
                      <input
                        className={shortFieldClass}
                        type="number"
                        value={floor}
                        onChange={(e) => setFloor(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.bookSection')}
                      <input
                        className={shortFieldClass}
                        value={sectionCode}
                        onChange={(e) => setSectionCode(e.target.value)}
                        placeholder="Б"
                      />
                      <span className="text-[11px] text-muted">
                        {t('admin.propertyIdentity_format_hint')}
                      </span>
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.bookBlock')}
                      <input
                        className={shortFieldClass}
                        value={blockCode}
                        onChange={(e) => setBlockCode(e.target.value)}
                        placeholder="3"
                      />
                    </label>
                  </div>
                </div>
                <div className={`${adminCardClass} space-y-3 p-4 sm:col-span-2`}>
                  <p className="text-sm font-semibold text-foreground">
                    {t('admin.bookAreasPurpose')}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(() => {
                      const purposeIssue = approveIssueFor('purpose');
                      const areaIssue = approveIssueFor('area_sqm');
                      const idealEmpty = !idealParts.trim();
                      return (
                        <>
                    <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                      {t('admin.bookPurpose')}
                      <select
                        ref={purposeRef}
                        data-book-field="purpose"
                        aria-invalid={purposeIssue ? true : undefined}
                        aria-describedby={purposeIssue ? 'book-hint-purpose' : undefined}
                        className={`${midFieldClass} ${purposeIssue ? approveWarnFieldClass : ''}`}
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
                        <span id="book-hint-purpose" className={approveWarnHintClass}>
                          {approveHint(purposeIssue.code)}
                        </span>
                      ) : fieldErrors.purpose ? (
                        <span className="text-xs text-danger">{fieldErrors.purpose}</span>
                      ) : null}
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.bookArea')}
                      <span className="text-xs text-muted">{t('admin.bookAreaHint')}</span>
                      <input
                        ref={areaRef}
                        data-book-field="area_sqm"
                        aria-invalid={areaIssue ? true : undefined}
                        aria-describedby={areaIssue ? 'book-hint-area' : undefined}
                        className={`${shortFieldClass} ${areaIssue ? approveWarnFieldClass : ''}`}
                        value={areaSqm}
                        onChange={(e) => setAreaSqm(e.target.value)}
                      />
                      {areaIssue ? (
                        <span id="book-hint-area" className={approveWarnHintClass}>
                          {approveHint(areaIssue.code)}
                        </span>
                      ) : fieldErrors.area_sqm ? (
                        <span className="text-xs text-danger">{fieldErrors.area_sqm}</span>
                      ) : null}
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.bookLivingArea')}
                      <span className="text-xs text-muted">{t('admin.bookLivingAreaHint')}</span>
                      <input
                        ref={livingAreaRef}
                        className={shortFieldClass}
                        value={livingAreaSqm}
                        onChange={(e) => setLivingAreaSqm(e.target.value)}
                      />
                      {fieldErrors.living_area_sqm ? (
                        <span className="text-xs text-danger">{fieldErrors.living_area_sqm}</span>
                      ) : null}
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.bookIdealParts')}
                      <span className="text-xs text-muted">{t('admin.bookIdealPartsHint')}</span>
                      <input
                        ref={idealPartsRef}
                        data-book-field="ideal_parts_percent"
                        aria-describedby={idealEmpty ? 'book-hint-ideal-vote' : undefined}
                        className={shortFieldClass}
                        value={idealParts}
                        onChange={(e) => setIdealParts(e.target.value)}
                      />
                      {fieldErrors.ideal_parts_percent ? (
                        <span className="text-xs text-danger">{fieldErrors.ideal_parts_percent}</span>
                      ) : idealEmpty ? (
                        <span id="book-hint-ideal-vote" className="text-xs text-muted">
                          {t('admin.bookIdealMissingVoteBlock')}
                        </span>
                      ) : null}
                    </label>
                        </>
                      );
                    })()}
                    <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                      {t('admin.bookIdealSource')}
                      <input
                        className={midFieldClass}
                        value={idealPartsSource}
                        onChange={(e) => setIdealPartsSource(e.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                      {t('admin.bookIdealNote')}
                      <input
                        className={adminFieldClass}
                        value={idealPartsNote}
                        onChange={(e) => setIdealPartsNote(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={`${adminCardClass} space-y-2 p-4 text-sm`}>
                  <p className="text-sm font-semibold text-foreground">
                    {t('admin.bookObjectParams')}
                  </p>
                  <div className={adminInfoGridClass}>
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
                <div className={`${adminCardClass} space-y-2 p-4 text-sm`}>
                  <p className="text-sm font-semibold text-foreground">
                    {t('admin.bookAreasPurpose')}
                  </p>
                  <div className={adminInfoGridClass}>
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
                      )}
                    />
                    <AdminInfoRow
                      label={t('admin.bookLivingArea')}
                      value={formatBookAreaDisplay(
                        livingAreaSqm,
                        locale,
                        t('common.sqm'),
                        t('book.notSpecified'),
                      )}
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealParts')}
                      value={
                        idealParts.trim()
                          ? `${formatIdealPartsPercent(idealParts, locale) ?? idealParts} %`
                          : t('book.notSpecified')
                      }
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealSource')}
                      value={displayValue(idealPartsSource, t('book.notSpecified'))}
                    />
                    <AdminInfoRow
                      label={t('admin.bookIdealNote')}
                      value={displayValue(idealPartsNote, t('book.notSpecified'))}
                      className="md:col-span-2"
                    />
                  </div>
                  {!idealParts.trim() ? (
                    <p className="text-xs text-muted">{t('admin.bookIdealMissingVoteBlock')}</p>
                  ) : null}
                </div>
              </div>
            )
          ) : null}

          {cardTab === 'owners' ? (
            <div className="space-y-4" data-book-field="owners">
              {(() => {
                const ownTypeIssue = !cardApproved ? approveIssueFor('ownership_type') : undefined;
                if (cardEditing) {
                  return (
                    <label className="grid max-w-sm gap-1 text-sm text-secondary">
                      {t('admin.bookOwnershipType')}
                      <select
                        ref={ownershipTypeRef}
                        data-book-field="ownership_type"
                        aria-invalid={ownTypeIssue ? true : undefined}
                        aria-describedby={ownTypeIssue ? 'book-hint-ownership_type' : undefined}
                        className={`${adminFieldClass} ${ownTypeIssue ? approveWarnFieldClass : ''}`}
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
                      {ownTypeIssue ? (
                        <span id="book-hint-ownership_type" className={approveWarnHintClass}>
                          {approveHint(ownTypeIssue.code)}
                        </span>
                      ) : fieldErrors.ownership_type ? (
                        <span className="text-xs text-danger">{fieldErrors.ownership_type}</span>
                      ) : null}
                    </label>
                  );
                }
                return (
                  <div
                    className={`${adminInfoGridClass} text-sm ${ownTypeIssue ? approveWarnRowClass + ' p-2' : ''}`}
                    data-book-field="ownership_type"
                  >
                    <AdminInfoRow
                      label={t('admin.bookOwnershipType')}
                      value={
                        ownershipType
                          ? t(`admin.bookType_${ownershipType}`)
                          : t('book.notSpecified')
                      }
                    />
                    {ownTypeIssue ? (
                      <button
                        type="button"
                        className={`${approveWarnHintClass} text-left underline-offset-2 hover:underline md:col-span-2`}
                        onClick={() => jumpToApproveIssue(ownTypeIssue, { forceEdit: true })}
                      >
                        {approveHint(ownTypeIssue.code)} · {t('admin.bookApproveEnterEditToFix')}
                      </button>
                    ) : null}
                  </div>
                );
              })()}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{t('admin.bookOwners')}</h4>
                  {cardEditing && cardApproved ? (
                    <p className="max-w-md text-xs text-secondary">{t('admin.bookCompositionViaTransfer')}</p>
                  ) : null}
                  {cardEditing && !cardApproved ? (
                    <AdminSecondaryButton
                      type="button"
                      onClick={() => setOwners((prev) => [...prev, emptyOwner()])}
                    >
                      {t('admin.bookAddOwner')}
                    </AdminSecondaryButton>
                  ) : null}
                </div>
                {cardEditing ? (
                  <div data-book-field="share_sum" className="space-y-0.5">
                    {(() => {
                      const sum = ownersShareSum(owners);
                      const any = owners.some(
                        (o) => parseOptionalPercent(o.ownership_share_percent) != null,
                      );
                      const allFilled =
                        owners.length > 0 &&
                        owners.every((o) => parseOptionalPercent(o.ownership_share_percent) != null);
                      const shareSumIssue = !cardApproved ? approveIssueFor('share_sum') : undefined;
                      const needsFill = any && !allFilled;
                      return (
                        <>
                          <p
                            className={`text-sm ${
                              shareSumIssue || needsFill ? 'text-amber-800' : 'text-secondary'
                            }`}
                          >
                            {t('admin.bookShareSumShort')}:{' '}
                            {any && allFilled
                              ? `${formatIdealPartsPercent(String(sum), locale) ?? String(sum)}% / 100%`
                              : '— / 100%'}
                          </p>
                          {shareSumIssue ? (
                            <p className={approveWarnHintClass}>{approveHint(shareSumIssue.code)}</p>
                          ) : needsFill || (!any && owners.length > 0) ? (
                            <p className={approveWarnHintClass}>
                              {t('admin.bookFieldHint_share_sum_fill')}
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {owners.map((owner, idx) => {
                  const empty = t('book.notSpecified');
                  const title = ownerDisplayName(owner, `${t('admin.bookOwners')} ${idx + 1}`);
                  const shareFmt =
                    formatIdealPartsPercent(owner.ownership_share_percent, locale) ??
                    displayValue(owner.ownership_share_percent, empty);
                  const idealFmt =
                    formatIdealPartsPercent(owner.ideal_parts_percent, locale) ??
                    displayValue(owner.ideal_parts_percent, empty);
                  const computedWeight = computeOwnerVoteWeightPercent(
                    parseOptionalPercent(idealParts),
                    parseOptionalPercent(owner.ownership_share_percent),
                  );
                  const documentedIdeal = parseOptionalPercent(owner.ideal_parts_percent);
                  const weightMismatch = ownerDocumentedIdealDiverges(
                    documentedIdeal,
                    computedWeight,
                  );
                  const weightFmt =
                    computedWeight != null
                      ? (formatIdealPartsPercent(String(computedWeight), locale) ??
                        String(computedWeight))
                      : null;
                  if (!cardEditing) {
                    const kindIssue = !cardApproved
                      ? approveIssueFor('entity_kind', idx)
                      : undefined;
                    const emailIssue = !cardApproved ? approveIssueFor('email', idx) : undefined;
                    const shareIssue = !cardApproved
                      ? approveIssueFor('ownership_share_percent', idx)
                      : undefined;
                    return (
                      <div key={owner.id ?? idx} className={`${adminCardClass} space-y-2 p-5`}>
                        <p className="min-w-0 break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                          {title}
                        </p>
                        <div className={adminInfoGridClass}>
                          <div
                            className={kindIssue ? `${approveWarnRowClass} p-2` : undefined}
                            data-book-field="entity_kind"
                            data-owner-index={idx}
                          >
                            <AdminInfoRow
                              label={t('admin.bookEntityKind')}
                              value={
                                owner.entity_kind
                                  ? t(`admin.bookEntity_${owner.entity_kind}`)
                                  : empty
                              }
                            />
                            {kindIssue ? (
                              <button
                                type="button"
                                className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                onClick={() =>
                                  jumpToApproveIssue(kindIssue, { forceEdit: true })
                                }
                              >
                                {approveHint(kindIssue.code)}
                              </button>
                            ) : null}
                          </div>
                          <div
                            className={`md:col-span-2 ${emailIssue ? `${approveWarnRowClass} p-2` : ''}`}
                            data-book-field="email"
                            data-owner-index={idx}
                          >
                            <AdminInfoRow
                              label={t('admin.bookAccessEmailLabel')}
                              value={displayValue(owner.email, empty)}
                            />
                            {emailIssue ? (
                              <button
                                type="button"
                                className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                onClick={() =>
                                  jumpToApproveIssue(emailIssue, { forceEdit: true })
                                }
                              >
                                {approveHint(emailIssue.code)}
                              </button>
                            ) : null}
                            {owner.id != null ? (
                              <div className="mt-1">
                                <AdminSecondaryButton
                                  type="button"
                                  disabled={busy || emailChangeBusy}
                                  onClick={() => openEmailChange(owner.id!)}
                                >
                                  {t('admin.bookAccessEmailChangeAction')}
                                </AdminSecondaryButton>
                              </div>
                            ) : null}
                          </div>
                          <AdminInfoRow
                            label={t('admin.phPhonePrimary')}
                            value={displayValue(owner.phone, empty)}
                          />
                          <AdminInfoRow
                            label={t('admin.phPhoneSecondary')}
                            value={displayValue(owner.phone_secondary, empty)}
                          />
                          <div
                            className={shareIssue ? `${approveWarnRowClass} p-2` : undefined}
                            data-book-field="ownership_share_percent"
                            data-owner-index={idx}
                          >
                            <AdminInfoRow
                              label={t('admin.bookShare')}
                              value={
                                owner.ownership_share_percent.trim()
                                  ? `${shareFmt} %`
                                  : empty
                              }
                            />
                            {shareIssue ? (
                              <button
                                type="button"
                                className={`${approveWarnHintClass} mt-1 text-left underline-offset-2 hover:underline`}
                                onClick={() =>
                                  jumpToApproveIssue(shareIssue, { forceEdit: true })
                                }
                              >
                                {approveHint(shareIssue.code)}
                              </button>
                            ) : null}
                          </div>
                          <AdminInfoRow
                            label={t('admin.bookVoteWeight')}
                            value={
                              weightFmt != null
                                ? `${weightFmt} %`
                                : t('admin.bookVoteWeightClarify')
                            }
                          />
                          {weightMismatch && documentedIdeal != null ? (
                            <AdminInfoRow
                              label={t('admin.bookOwnerIdeal')}
                              value={t('admin.bookVoteWeightMismatch', {
                                documented:
                                  formatIdealPartsPercent(String(documentedIdeal), locale) ??
                                  String(documentedIdeal),
                              })}
                            />
                          ) : owner.ideal_parts_percent.trim() ? (
                            <AdminInfoRow
                              label={t('admin.bookOwnerIdeal')}
                              value={`${idealFmt} %`}
                            />
                          ) : null}
                          {owner.entity_kind === 'legal_entity' ||
                          owner.entity_kind === 'sole_trader' ? (
                            <>
                              <AdminInfoRow
                                label={t('admin.bookEntityName')}
                                value={displayValue(owner.entity_name, empty)}
                                className="md:col-span-2"
                              />
                              <AdminInfoRow
                                label={t('admin.bookEik')}
                                value={displayValue(owner.eik_bulstat, empty)}
                              />
                            </>
                          ) : null}
                          {owner.entity_kind !== 'legal_entity' ? (
                            <>
                              <AdminInfoRow
                                label={t('admin.bookFirstName')}
                                value={displayValue(owner.first_name, empty)}
                              />
                              <AdminInfoRow
                                label={t('admin.bookMiddleName')}
                                value={displayValue(owner.middle_name, empty)}
                              />
                              <AdminInfoRow
                                label={t('admin.bookLastName')}
                                value={displayValue(owner.last_name, empty)}
                              />
                            </>
                          ) : null}
                        </div>
                      </div>
                    );
                  }
                  const kindIssueEdit = !cardApproved
                    ? approveIssueFor('entity_kind', idx)
                    : undefined;
                  const emailIssueEdit = !cardApproved
                    ? approveIssueFor('email', idx)
                    : undefined;
                  const shareIssueEdit = !cardApproved
                    ? approveIssueFor('ownership_share_percent', idx)
                    : undefined;
                  return (
                    <div key={owner.id ?? idx} className="space-y-2 rounded-xl border border-border p-3">
                      <div className="grid gap-2 sm:grid-cols-2">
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
                        {cardApproved ? (
                          <div className="grid gap-1 text-xs text-secondary sm:col-span-2">
                            <span>{t('admin.bookAccessEmailLabel')}</span>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                className={`${adminFieldClass} min-w-0 flex-1`}
                                value={owner.email}
                                readOnly
                                disabled
                                aria-readonly="true"
                              />
                              {owner.id != null ? (
                                <AdminSecondaryButton
                                  type="button"
                                  disabled={busy || emailChangeBusy}
                                  onClick={() => openEmailChange(owner.id!)}
                                >
                                  {t('admin.bookAccessEmailChangeAction')}
                                </AdminSecondaryButton>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-muted">{t('admin.bookAccessEmailHint')}</p>
                          </div>
                        ) : (
                          <label className="grid gap-1 text-xs text-secondary sm:col-span-2">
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
                                prev.map((o, i) => (i === idx ? { ...o, phone: e.target.value } : o)),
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
                        <label className="grid gap-1 text-xs text-secondary">
                          {t('admin.bookShare')}
                          <input
                            className={`${shortFieldClass} ${shareIssueEdit ? approveWarnFieldClass : ''}`}
                            data-book-field="ownership_share_percent"
                            data-owner-index={idx}
                            aria-invalid={shareIssueEdit ? true : undefined}
                            aria-describedby={
                              shareIssueEdit ? `book-hint-share-${idx}` : undefined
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
                          {shareIssueEdit ? (
                            <span id={`book-hint-share-${idx}`} className={approveWarnHintClass}>
                              {approveHint(shareIssueEdit.code)}
                            </span>
                          ) : cardApproved ? (
                            <span className="text-[11px] text-muted">
                              {t('admin.bookShareViaTransfer')}
                            </span>
                          ) : null}
                        </label>
                        <label className="grid gap-1 text-xs text-secondary">
                          {t('admin.bookOwnerIdeal')}
                          <input
                            className={shortFieldClass}
                            value={owner.ideal_parts_percent}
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
                                          ? { ...o, ideal_parts_percent: e.target.value }
                                          : o,
                                      ),
                                    )
                            }
                          />
                          {cardApproved ? (
                            <span className="text-[11px] text-muted">
                              {t('admin.bookShareViaTransfer')}
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted">
                              {t('admin.bookVoteWeightFormulaHint')}
                            </span>
                          )}
                        </label>
                        {owner.entity_kind === 'legal_entity' || owner.entity_kind === 'sole_trader' ? (
                          <>
                            <label className="grid gap-1 text-xs text-secondary sm:col-span-2">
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
                        {owner.entity_kind !== 'legal_entity' ? (
                          <>
                            <label className="grid gap-1 text-xs text-secondary">
                              {t('admin.bookFirstName')}
                              <input
                                className={adminFieldClass}
                                value={owner.first_name}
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
                                className={adminFieldClass}
                                value={owner.last_name}
                                onChange={(e) =>
                                  setOwners((prev) =>
                                    prev.map((o, i) =>
                                      i === idx ? { ...o, last_name: e.target.value } : o,
                                    ),
                                  )
                                }
                              />
                            </label>
                          </>
                        ) : null}
                      </div>
                      {!cardApproved && owners.length > 1 ? (
                        <button
                          type="button"
                          className="text-xs text-danger hover:underline"
                          onClick={() => setOwners((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          {t('common.delete')}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-border bg-background px-3 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  {t('admin.bookIdealOwnersSummary')}
                </p>
                <p className="mt-1 text-xs text-secondary">{t('admin.bookIdealOwnersSummaryHint')}</p>
                {!idealParts.trim() ? (
                  <p className="mt-2 text-xs text-warning">{t('admin.bookIdealMissingVoteBlock')}</p>
                ) : null}
                <ul className="mt-2 space-y-1.5 text-sm">
                  {owners.map((o, idx) => {
                    const name = ownerDisplayName(o, `${t('admin.bookOwners')} ${idx + 1}`);
                    const shareFmt = formatIdealPartsPercent(o.ownership_share_percent, locale);
                    const weight = computeOwnerVoteWeightPercent(
                      parseOptionalPercent(idealParts),
                      parseOptionalPercent(o.ownership_share_percent),
                    );
                    const weightFmt =
                      weight != null
                        ? (formatIdealPartsPercent(String(weight), locale) ?? String(weight))
                        : null;
                    return (
                      <li
                        key={o.id ?? idx}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 py-1 last:border-0"
                      >
                        <span className="min-w-0 truncate text-foreground" title={name}>
                          {name}
                        </span>
                        <span className="tabular-nums text-secondary">
                          {o.ownership_share_percent.trim()
                            ? `${t('admin.bookShare')} ${shareFmt ?? o.ownership_share_percent}%`
                            : `${t('admin.bookShare')}: —`}
                          {' · '}
                          {weightFmt != null
                            ? `${t('admin.bookVoteWeight')}: ${weightFmt}%`
                            : t('admin.bookVoteWeightClarify')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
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

              <div className="space-y-3 border-t border-border pt-4">
                <h4 className="text-sm font-semibold">{t('admin.bookInvite')}</h4>
                {!cardApproved ? (
                  <p className="text-sm text-secondary">{t('admin.bookInviteAfterApprove')}</p>
                ) : (
                  <p className="text-xs text-secondary">{t('admin.bookInviteHint')}</p>
                )}
                {cardApproved ? (() => {
                  const inviteable = owners.filter((o) => o.id != null && o.email.trim());
                  const withoutEmail = owners.filter((o) => o.id != null && !o.email.trim());
                  if (inviteable.length === 0) {
                    return (
                      <div className="space-y-1">
                        <p className="text-xs text-muted">{t('admin.bookInviteNoOwners')}</p>
                        {withoutEmail.length > 0 ? (
                          <p className="text-xs text-muted">{t('admin.bookEmailNotSet')}</p>
                        ) : null}
                      </div>
                    );
                  }
                  return (
                    <ul className="space-y-1.5">
                      {inviteable.map((o) => {
                        const name = ownerDisplayName(o, o.email);
                        const latestInvite = invites.find((inv) => inv.registry_people_id === o.id);
                        const selected = inviteOwnerId === o.id;
                        return (
                          <li
                            key={o.id!}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 ${
                              selected ? 'border-accent/40' : 'border-border'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground" title={name}>
                                {name}
                              </p>
                              <p className="truncate text-xs text-muted">{o.email}</p>
                              {o.phone.trim() ? (
                                <p className="truncate text-xs text-muted">
                                  {t('admin.phPhonePrimary')}: {o.phone}
                                </p>
                              ) : null}
                              {o.phone_secondary.trim() ? (
                                <p className="truncate text-xs text-muted">
                                  {t('admin.phPhoneSecondary')}: {o.phone_secondary}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2">
                              {latestInvite ? (
                                <StatusBadge
                                  label={t(
                                    `admin.bookInviteStatus_${latestInvite.status}` as 'admin.bookInviteStatus_pending',
                                  )}
                                  tone={
                                    latestInvite.status === 'accepted'
                                      ? 'success'
                                      : latestInvite.status === 'revoked' ||
                                          latestInvite.status === 'expired'
                                        ? 'warning'
                                        : 'info'
                                  }
                                />
                              ) : null}
                              <AdminSecondaryButton
                                type="button"
                                className="min-h-9 px-3 text-sm"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void createOwnerInvite(o.id!);
                                }}
                              >
                                {t('admin.bookInviteSend')}
                              </AdminSecondaryButton>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })() : null}
                {cardApproved && inviteLink ? (
                  <p className="break-all text-xs text-muted">
                    {t('admin.bookInviteLink')}: {inviteLink}
                  </p>
                ) : null}
                {cardApproved && invites.length > 0 ? (
                  <ul className="space-y-2 text-sm">
                    <li className="text-xs font-medium uppercase tracking-wide text-muted">
                      {t('admin.bookInvites')}
                    </li>
                    {invites.map((inv) => (
                      <li
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                      >
                        <span>
                          {inv.email} ·{' '}
                          {t(
                            `admin.bookInviteStatus_${inv.status}` as 'admin.bookInviteStatus_pending',
                          )}
                        </span>
                        <span className="flex flex-wrap gap-3">
                          {(inv.status === 'pending' || inv.status === 'expired') &&
                          inv.registry_people_id != null ? (
                            <button
                              type="button"
                              className="text-xs text-primary hover:underline"
                              disabled={busy}
                              onClick={() => {
                                void (async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    const { data, error: rpcErr } = await supabase.rpc(
                                      'admin_resend_property_invite',
                                      { p_invite_id: inv.id },
                                    );
                                    if (rpcErr) throw rpcErr;
                                    const payload = data as {
                                      id?: string;
                                      token?: string;
                                      email?: string;
                                    };
                                    const token = String(payload.token ?? '');
                                    const link = buildInviteAbsoluteUrl(token);
                                    setInviteLink(link);
                                    let honesty = 'COPY_LINK';
                                    try {
                                      const notify = await emailCoreNotifyPb1Invite(supabase, {
                                        inviteId: String(payload.id ?? inv.id),
                                        toEmail: String(payload.email ?? inv.email),
                                        inviteLink: link,
                                        apartment: apartmentNumber || null,
                                        locale,
                                      });
                                      honesty = notify.honesty;
                                    } catch {
                                      /* keep COPY_LINK */
                                    }
                                    try {
                                      await navigator.clipboard.writeText(link);
                                    } catch {
                                      /* clipboard optional */
                                    }
                                    const linkMsg = t('admin.bookInviteLinkCopied');
                                    const emailMsg =
                                      honesty === 'ACCEPTED'
                                        ? t('admin.emailAcceptedByService')
                                        : honesty === 'QUEUED' || honesty === 'SENT'
                                          ? t('admin.bookInviteEmailQueued')
                                          : t('admin.bookInviteEmailNotSent');
                                    setSuccess(`${linkMsg} ${emailMsg}`);
                                    const { data: invData } = await supabase.rpc(
                                      'admin_list_property_invites',
                                      { p_property_id: selectedId as number },
                                    );
                                    setInvites(
                                      ((invData as Array<Record<string, unknown>>) ?? []).map(
                                        (i) => ({
                                          id: String(i.id),
                                          email: String(i.email ?? ''),
                                          status: String(i.status ?? ''),
                                          expires_at: String(i.expires_at ?? ''),
                                          created_at: String(i.created_at ?? ''),
                                          registry_people_id:
                                            i.registry_people_id != null
                                              ? Number(i.registry_people_id)
                                              : null,
                                        }),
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
                              {t('admin.bookInviteResend')}
                            </button>
                          ) : null}
                          {inv.status === 'pending' ? (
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
                                      { p_invite_id: inv.id },
                                    );
                                    if (rpcErr) throw rpcErr;
                                    await emailCoreCancelPb1InviteOutbox(supabase, inv.id);
                                    setInvites((prev) =>
                                      prev.map((x) =>
                                        x.id === inv.id ? { ...x, status: 'revoked' } : x,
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
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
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
