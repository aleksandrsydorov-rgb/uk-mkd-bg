'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelTransfer } from '@/i18n/labels';
import { type OwnerTransfer, type OwnershipTargetOwner } from '@/lib/ownership';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  OWNERSHIP_CHANGE_REASONS,
  emptyRosterOwner,
  formsToTargetOwners,
  isBuildingDocumentsRegisterFailure,
  isMissingRpcError,
  targetOwnersToForms,
  validateRosterForms,
  type OwnershipChangeReason,
  type RosterOwnerForm,
} from '@/lib/ownershipChange';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { OwnershipRosterEditor } from '@/components/ownership/OwnershipRosterEditor';
import { AdminOwnershipStage3Panel } from '@/components/admin/AdminOwnershipStage3Panel';
import { AdminCertifiedExtracts } from '@/components/admin/AdminCertifiedExtracts';
import { ApartmentCombobox } from '@/components/admin/ApartmentCombobox';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import {
  BUILDING_DOCUMENTS_BUCKET,
  MAX_BUILDING_DOCUMENT_BYTES,
  buildPrivateStoragePath,
} from '@/lib/buildingDocuments';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminMetricCard,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
  adminCardPad,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AppFilePicker, formatAcceptHint, formatFileSizeMb } from '@/components/ui/AppFilePicker';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import {
  OwnershipCompare,
  OwnershipHint,
  OwnershipWizardSteps,
  ownerDisplayName,
  rosterDisplayName,
} from '@/components/ownership/OwnershipTransferUi';

type PanelTab = 'requests' | 'create' | 'correction' | 'linked' | 'certified';

type DebtStatus = {
  overdue_unpaid_eur?: number;
  future_due_eur?: number;
  ordinary_debt_gate_enabled?: boolean;
  reason?: string | null;
};

type PropertyOpt = {
  id: number;
  apartment_number: string | number | null;
  ideal_parts_percent: number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

type Props = {
  supabase: SupabaseClient<Database>;
  transfers: OwnerTransfer[];
  properties: PropertyOpt[];
  canManage: boolean;
  propertyLabel: (id: number) => string;
  propertyIdealParts: (id: number) => number;
  sessionEmail: string | null;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
};

function asTargetOwners(raw: OwnerTransfer['target_owners']): OwnershipTargetOwner[] | null {
  if (!raw || !Array.isArray(raw)) return null;
  return raw as OwnershipTargetOwner[];
}

function reasonLabel(reason: string, t: (k: string) => string) {
  const map: Record<string, string> = {
    sale: t('xfer.reasonSale'),
    donation: t('xfer.reasonDonation'),
    partial_transfer: t('xfer.reasonPartial'),
    inheritance: t('xfer.reasonInheritance'),
    correction: t('xfer.reasonCorrection'),
    other: t('xfer.reasonOther'),
  };
  return map[reason] ?? reason;
}

function kindLabel(kind: string | null | undefined, t: (k: string) => string) {
  const map: Record<string, string> = {
    ordinary: t('xfer.kindOrdinary'),
    inheritance: t('xfer.kindInheritance'),
    admin_initiated: t('xfer.kindAdmin'),
    correction_link: t('xfer.reasonCorrection'),
    entity_person: t('xfer.kindEntityPerson'),
  };
  return map[kind ?? 'ordinary'] ?? t('xfer.kindOrdinary');
}

export function AdminOwnershipTransfers({
  supabase,
  transfers,
  properties,
  canManage,
  propertyLabel,
  propertyIdealParts,
  sessionEmail,
  onChanged,
  onError,
}: Props) {
  const { t, locale } = useI18n();
  const { prompt, confirm, dialog } = useAppConfirm(t('common.close'));
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approveId, setApproveId] = useState<number | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>('requests');
  const savedScrollTop = useRef(0);
  const [roster, setRoster] = useState<RosterOwnerForm[]>([emptyRosterOwner()]);
  const [legalDate, setLegalDate] = useState('');
  const [changeReason, setChangeReason] = useState<OwnershipChangeReason>('sale');
  const [docType, setDocType] = useState('');
  const [docNumber, setDocNumber] = useState('');
  const [docDate, setDocDate] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const [uploadedDocId, setUploadedDocId] = useState<string | null>(null);
  const [initStep, setInitStep] = useState(0);
  const [initPropertyId, setInitPropertyId] = useState('');
  const [initCurrentOwners, setInitCurrentOwners] = useState<OwnershipTargetOwner[]>([]);
  const [initCurrentLoading, setInitCurrentLoading] = useState(false);
  const [initRoster, setInitRoster] = useState<RosterOwnerForm[]>([emptyRosterOwner()]);
  const [initReason, setInitReason] = useState<OwnershipChangeReason>('sale');
  const [initNote, setInitNote] = useState('');
  const [initError, setInitError] = useState<string | null>(null);
  const [corrPropertyId, setCorrPropertyId] = useState('');
  const [corrRoster, setCorrRoster] = useState<RosterOwnerForm[]>([emptyRosterOwner()]);
  const [corrReason, setCorrReason] = useState('');
  const [corrEvidenceNote, setCorrEvidenceNote] = useState('');
  const [corrFile, setCorrFile] = useState<File | null>(null);
  const [corrAttempted, setCorrAttempted] = useState(false);
  const [initRosterAttempted, setInitRosterAttempted] = useState(false);
  const [linkedRosterAttempted, setLinkedRosterAttempted] = useState(false);
  const [approveRosterAttempted, setApproveRosterAttempted] = useState(false);
  const [linkedSourceId, setLinkedSourceId] = useState('');
  const [linkedRoster, setLinkedRoster] = useState<RosterOwnerForm[]>([emptyRosterOwner()]);
  const [linkedNote, setLinkedNote] = useState('');
  const [linkedLegalDate, setLinkedLegalDate] = useState('');
  const [linkedDocType, setLinkedDocType] = useState('');
  const [linkedDocNumber, setLinkedDocNumber] = useState('');
  const [linkedDocDate, setLinkedDocDate] = useState('');
  const [linkedFile, setLinkedFile] = useState<File | null>(null);
  const [approveDebt, setApproveDebt] = useState<DebtStatus | null>(null);
  const [approveDebtLoading, setApproveDebtLoading] = useState(false);
  /** Transfer id whose approve form was last hydrated from server — blocks refresh overwrites. */
  const hydratedApproveIdRef = useRef<number | null>(null);

  const approvedTransfers = useMemo(
    () => transfers.filter((tr) => tr.status === 'утверждена'),
    [transfers]
  );

  const [rpcPendingCount, setRpcPendingCount] = useState<number | null>(null);
  const [rpcMissing, setRpcMissing] = useState(false);

  const pendingCount = useMemo(
    () => transfers.filter((tr) => tr.status === 'ожидает').length,
    [transfers]
  );

  const approvePropertyId = useMemo(() => {
    if (approveId == null) return null;
    return transfers.find((x) => x.id === approveId)?.property_id ?? null;
  }, [approveId, transfers]);

  useEffect(() => {
    if (!canManage) return;
    void (async () => {
      const { data, error } = await supabase.rpc('admin_pending_ownership_change_count');
      if (!error && typeof data === 'number') {
        setRpcPendingCount(data);
        setRpcMissing(false);
        return;
      }
      // Show migration banner only for verified missing-RPC; other errors stay in action handlers.
      setRpcMissing(isMissingRpcError(error));
    })();
  }, [canManage, supabase, transfers]);

  // Hydrate approve form only when opening a different transfer (not on list refresh).
  useEffect(() => {
    if (approveId == null) {
      hydratedApproveIdRef.current = null;
      return;
    }

    const tr = transfers.find((x) => x.id === approveId);
    if (!tr) {
      // Already-open transfer disappeared from the list — close form; do not wipe mid-edit otherwise.
      if (hydratedApproveIdRef.current === approveId) {
        hydratedApproveIdRef.current = null;
        setApproveId(null);
      }
      return;
    }

    if (hydratedApproveIdRef.current === approveId) {
      return;
    }

    hydratedApproveIdRef.current = approveId;
    const existing = asTargetOwners(tr.target_owners);
    setRoster(
      existing?.length
        ? targetOwnersToForms(existing)
        : [
            emptyRosterOwner(String(propertyIdealParts(tr.property_id) || '')),
          ].map((o) => ({
            ...o,
            first_name: tr.to_owner_name.split(/\s+/)[0] ?? '',
            last_name: tr.to_owner_name.split(/\s+/).slice(1).join(' ') || tr.to_owner_name,
            email: tr.to_owner_email,
            ownership_share_percent: '100',
            ideal_parts_percent: String(propertyIdealParts(tr.property_id) || ''),
          }))
    );
    setLegalDate(tr.legal_effective_date ?? '');
    setChangeReason((tr.change_reason as OwnershipChangeReason) || 'sale');
    setDocType(tr.document_type ?? '');
    setDocNumber(tr.document_number ?? '');
    setDocDate(tr.document_date ?? '');
    setDocFile(null);
    setUploadedPath(tr.supporting_document_path ?? null);
  }, [approveId, transfers, propertyIdealParts]);

  // Debt status may refresh independently; never touches document/roster fields.
  useEffect(() => {
    if (approveId == null || approvePropertyId == null) {
      setApproveDebt(null);
      setApproveDebtLoading(false);
      return;
    }
    let cancelled = false;
    setApproveDebtLoading(true);
    void (async () => {
      const { data, error } = await supabase.rpc('admin_get_ownership_debt_status', {
        p_property_id: approvePropertyId,
      });
      if (cancelled) return;
      if (!error && data && typeof data === 'object') {
        setApproveDebt(data as DebtStatus);
      } else {
        setApproveDebt(null);
      }
      setApproveDebtLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [approveId, approvePropertyId, supabase]);

  type SupportingDocAttempt = { storagePath: string; documentId: string };

  /**
   * Remove artifacts created by this approve attempt only when still unlinked.
   * Never deletes paths/docs already referenced by other durable records.
   */
  async function cleanupUnlinkedSupportingAttempt(attempt: SupportingDocAttempt | null) {
    if (!attempt?.storagePath) return;
    try {
      const { data, error } = await supabase.rpc('admin_cleanup_unlinked_building_document_attempt', {
        p_document_id: attempt.documentId,
        p_storage_path: attempt.storagePath,
      });
      if (error) {
        console.error('[xfer approve cleanup]', error.message);
        return;
      }
      const payload = (data ?? {}) as {
        ok?: boolean;
        reason?: string;
        storage_safe_to_remove?: boolean;
      };
      if (payload.ok && payload.storage_safe_to_remove) {
        const { error: rmErr } = await supabase.storage
          .from(BUILDING_DOCUMENTS_BUCKET)
          .remove([attempt.storagePath]);
        if (rmErr) console.error('[xfer approve cleanup storage]', rmErr.message);
      } else if (payload.reason === 'referenced') {
        console.error('[xfer approve cleanup] skipped: path already referenced');
      }
    } catch (cleanupErr: unknown) {
      console.error(
        '[xfer approve cleanup]',
        cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
      );
    }
  }

  async function uploadSupportingDoc(file: File, titlePrefix: string): Promise<SupportingDocAttempt> {
    if (file.size > MAX_BUILDING_DOCUMENT_BYTES) {
      throw new Error(t('docs.fileTooLarge'));
    }
    const built = buildPrivateStoragePath({
      scopeId: crypto.randomUUID(),
      file,
      folder: 'documents',
    });
    if (!built.ok) {
      throw new Error(t('docs.uploadFailed'));
    }
    const up = await supabase.storage
      .from(BUILDING_DOCUMENTS_BUCKET)
      .upload(built.storagePath, file, { upsert: false });
    if (up.error) throw new Error(up.error.message);
    const { error: docErr } = await supabase.from('building_documents').insert({
      id: built.objectId,
      category: 'other',
      title: `${titlePrefix}: ${built.originalName}`,
      storage_path: built.storagePath,
      mime_type: file.type || null,
      file_size: file.size,
      status: 'draft',
      document_date: docDate || null,
      created_by_email: sessionEmail,
    });
    if (docErr) {
      // Insert never linked this path — safe to drop this attempt's storage object.
      await cleanupUnlinkedSupportingAttempt({
        storagePath: built.storagePath,
        documentId: built.objectId,
      });
      const err = new Error(docErr.message) as Error & { code?: string; details?: string; hint?: string };
      err.code = typeof docErr.code === 'string' ? docErr.code : undefined;
      err.details = typeof docErr.details === 'string' ? docErr.details : undefined;
      err.hint = typeof docErr.hint === 'string' ? docErr.hint : undefined;
      throw err;
    }
    return { storagePath: built.storagePath, documentId: built.objectId };
  }

  async function handleApprove(tr: OwnerTransfer) {
    if (!canManage) {
      onError(t('xfer.errAdminOnly'));
      return;
    }
    const ideal = propertyIdealParts(tr.property_id);
    const validation = validateRosterForms(roster, ideal);
    if (!validation.ok) {
      setApproveRosterAttempted(true);
      onError(t('xfer.errRosterInvalid'));
      return;
    }
    if (!docType.trim() || !docNumber.trim() || !docDate) {
      onError(t('xfer.errDocsRequired'));
      return;
    }
    if (!docFile && !uploadedPath) {
      onError(t('xfer.errDocUploadRequired'));
      return;
    }
    setBusyId(tr.id);
    let attempt: SupportingDocAttempt | null =
      uploadedPath && uploadedDocId
        ? { storagePath: uploadedPath, documentId: uploadedDocId }
        : null;
    let createdThisCall = false;
    try {
      let path = uploadedPath;
      if (docFile) {
        attempt = await uploadSupportingDoc(docFile, `Ownership ${tr.id}`);
        createdThisCall = true;
        path = attempt.storagePath;
        setUploadedPath(attempt.storagePath);
        setUploadedDocId(attempt.documentId);
      }
      if (!path) {
        onError(t('xfer.errDocUploadRequired'));
        return;
      }
      const targets = formsToTargetOwners(roster);
      const { error } = await supabase.rpc('admin_approve_owner_transfer', {
        p_transfer_id: tr.id,
        p_target_owners: targets as unknown as Json,
        p_document_type: docType.trim(),
        p_document_number: docNumber.trim(),
        p_document_date: docDate,
        p_supporting_document_path: path,
        p_legal_effective_date: legalDate || null,
        p_record_inherited_liabilities: null,
      });
      if (error) throw error;
      setApproveId(null);
      setUploadedPath(null);
      setUploadedDocId(null);
      setDocFile(null);
      await onChanged();
    } catch (e: unknown) {
      // Approve failed after this attempt registered a doc/path: drop only unlinked artifacts.
      if (createdThisCall || (attempt && uploadedPath === attempt.storagePath)) {
        await cleanupUnlinkedSupportingAttempt(attempt);
        setUploadedPath(null);
        setUploadedDocId(null);
      }
      if (isMissingRpcError(e)) onError(t('xfer.errMigrationRequired'));
      else if (isBuildingDocumentsRegisterFailure(e)) onError(t('xfer.errApproveDocumentRegister'));
      else onError(toUserFacingMessage(e, t, { fallback: t('xfer.errApprove') }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePendingRoster(tr: OwnerTransfer) {
    if (!canManage) return;
    const ideal = propertyIdealParts(tr.property_id);
    if (!validateRosterForms(roster, ideal).ok) {
      setApproveRosterAttempted(true);
      onError(t('xfer.errRosterInvalid'));
      return;
    }
    setBusyId(tr.id);
    try {
      const { error } = await supabase.rpc('admin_update_pending_ownership_targets', {
        p_transfer_id: tr.id,
        p_target_owners: formsToTargetOwners(roster) as unknown as Json,
        p_legal_effective_date: legalDate || null,
        p_change_reason: changeReason,
        p_note: null,
      });
      if (error) throw error;
      await onChanged();
    } catch (e: unknown) {
      if (isMissingRpcError(e)) onError(t('xfer.errMigrationRequired'));
      else onError(toUserFacingMessage(e, t, { fallback: t('xfer.errSubmit') }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(tr: OwnerTransfer) {
    if (!canManage) {
      onError(t('xfer.errAdminOnly'));
      return;
    }
    const r = await prompt({
      title: t('admin.reject'),
      confirmLabel: t('admin.reject'),
      cancelLabel: t('common.cancel'),
      promptLabel: t('xfer.rejectReasonPrompt'),
      promptRequired: true,
      tone: 'danger',
    });
    if (!r.ok) return;
    setBusyId(tr.id);
    try {
      const { error } = await supabase.rpc('admin_reject_owner_transfer', {
        p_transfer_id: tr.id,
        p_reason: r.value,
      });
      if (error) throw error;
      await onChanged();
    } catch (e: unknown) {
      if (isMissingRpcError(e)) onError(t('xfer.errMigrationRequired'));
      else onError(toUserFacingMessage(e, t, { fallback: t('xfer.errReject') }));
    } finally {
      setBusyId(null);
    }
  }

  async function fetchPropertyOwners(propertyId: number): Promise<OwnershipTargetOwner[]> {
    const { data, error } = await supabase
      .from('property_registry_people')
      .select(
        'entity_kind, first_name, middle_name, last_name, entity_name, eik_bulstat, email, ownership_share_percent, ideal_parts_percent'
      )
      .eq('property_id', propertyId)
      .eq('relation_type', 'owner')
      .is('deregistered_at', null)
      .order('id', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((r) => ({
      entity_kind: (r.entity_kind as OwnershipTargetOwner['entity_kind']) || 'natural_person',
      first_name: r.first_name,
      middle_name: r.middle_name,
      last_name: r.last_name,
      entity_name: r.entity_name,
      eik_bulstat: r.eik_bulstat,
      email: String(r.email ?? ''),
      ownership_share_percent: Number(r.ownership_share_percent ?? 0),
      ideal_parts_percent: Number(r.ideal_parts_percent ?? 0),
    }));
  }

  function resetAdminInitiate() {
    setInitStep(0);
    setInitPropertyId('');
    setInitCurrentOwners([]);
    setInitRoster([emptyRosterOwner()]);
    setInitReason('sale');
    setInitNote('');
    setInitError(null);
    setInitRosterAttempted(false);
  }

  async function selectInitProperty(rawId: string) {
    setInitPropertyId(rawId);
    setInitError(null);
    const propertyId = Number(rawId);
    const ideal = propertyIdealParts(propertyId);
    setInitRoster([
      {
        ...emptyRosterOwner(String(ideal || '')),
        ownership_share_percent: '100',
        ideal_parts_percent: String(ideal || ''),
      },
    ]);
    setInitCurrentOwners([]);
    if (!propertyId) return;
    setInitCurrentLoading(true);
    try {
      const owners = await fetchPropertyOwners(propertyId);
      setInitCurrentOwners(owners);
    } catch (err: unknown) {
      setInitError(toUserFacingMessage(err, t, { context: 'load', fallback: t('xfer.errLoadCurrentOwners') }));
    } finally {
      setInitCurrentLoading(false);
    }
  }

  function canAdvanceInitStep(from: number): boolean {
    if (from === 0) {
      if (!Number(initPropertyId)) {
        setInitError(t('xfer.errPickProperty'));
        return false;
      }
      setInitError(null);
      return true;
    }
    if (from === 2) {
      const ideal = propertyIdealParts(Number(initPropertyId) || 0);
      if (!validateRosterForms(initRoster, ideal).ok) {
        setInitRosterAttempted(true);
        setInitError(t('xfer.errRosterInvalid'));
        return false;
      }
      setInitError(null);
      return true;
    }
    setInitError(null);
    return true;
  }

  async function handleAdminInitiate(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const propertyId = Number(initPropertyId);
    if (!propertyId) {
      setInitError(t('xfer.errPickProperty'));
      setInitStep(0);
      return;
    }
    const ideal = propertyIdealParts(propertyId);
    if (!validateRosterForms(initRoster, ideal).ok) {
      setInitRosterAttempted(true);
      setInitError(t('xfer.errRosterInvalid'));
      setInitStep(2);
      onError(t('xfer.errRosterInvalid'));
      return;
    }
    setBusyId(-1);
    setInitError(null);
    try {
      const { error } = await supabase.rpc('submit_ownership_change', {
        p_property_id: propertyId,
        p_target_owners: formsToTargetOwners(initRoster) as unknown as Json,
        p_change_kind: initReason === 'inheritance' ? 'inheritance' : 'admin_initiated',
        p_change_reason: initReason,
        p_note: initNote.trim() || null,
        p_as_admin: true,
      });
      if (error) throw error;
      resetAdminInitiate();
      setPanelTab('requests');
      await onChanged();
    } catch (err: unknown) {
      const message = isMissingRpcError(err)
        ? t('xfer.errMigrationRequired')
        : toUserFacingMessage(err, t, { fallback: t('xfer.errSubmit') });
      setInitError(message);
      onError(message);
    } finally {
      setBusyId(null);
    }
  }

  async function loadBookIntoCorrection(propertyId: number) {
    try {
      const owners = await fetchPropertyOwners(propertyId);
      setCorrRoster(targetOwnersToForms(owners));
    } catch (err: unknown) {
      onError(toUserFacingMessage(err, t, { context: 'load', fallback: t('xfer.errLoadCurrentOwners') }));
    }
  }

  async function handleCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setCorrAttempted(true);
    const propertyId = Number(corrPropertyId);
    if (!propertyId || !corrReason.trim()) {
      onError(t('xfer.errCorrectionReason'));
      return;
    }
    if (!corrFile) {
      onError(t('xfer.errCorrectionEvidence'));
      return;
    }
    const ideal = propertyIdealParts(propertyId);
    if (!validateRosterForms(corrRoster, ideal).ok) {
      onError(t('xfer.errRosterInvalid'));
      return;
    }
    setBusyId(-2);
    let attempt: SupportingDocAttempt | null = null;
    try {
      attempt = await uploadSupportingDoc(corrFile, `Book correction ${propertyId}`);
      const { error } = await supabase.rpc('admin_record_ownership_correction', {
        p_property_id: propertyId,
        p_after_owners: formsToTargetOwners(corrRoster) as unknown as Json,
        p_reason: corrReason.trim(),
        p_evidence_document_path: attempt.storagePath,
        p_evidence_note: corrEvidenceNote.trim() || null,
      });
      if (error) throw error;
      setCorrFile(null);
      setCorrPropertyId('');
      setCorrReason('');
      setCorrEvidenceNote('');
      setCorrRoster([emptyRosterOwner()]);
      setCorrAttempted(false);
      setPanelTab('requests');
      await onChanged();
    } catch (err: unknown) {
      if (attempt) await cleanupUnlinkedSupportingAttempt(attempt);
      if (isMissingRpcError(err)) onError(t('xfer.errMigrationRequired'));
      else onError(toUserFacingMessage(err, t, { fallback: t('xfer.errCorrection') }));
    } finally {
      setBusyId(null);
    }
  }

  function loadApprovedIntoLinked(transferId: number) {
    const tr = approvedTransfers.find((x) => x.id === transferId);
    if (!tr) return;
    const owners = asTargetOwners(tr.target_owners);
    setLinkedRoster(
      owners?.length
        ? targetOwnersToForms(owners)
        : [
            {
              ...emptyRosterOwner(String(propertyIdealParts(tr.property_id) || '')),
              first_name: tr.to_owner_name.split(/\s+/)[0] ?? '',
              last_name: tr.to_owner_name.split(/\s+/).slice(1).join(' ') || tr.to_owner_name,
              email: tr.to_owner_email,
              ownership_share_percent: '100',
              ideal_parts_percent: String(propertyIdealParts(tr.property_id) || ''),
            },
          ]
    );
    setLinkedLegalDate(tr.legal_effective_date ?? '');
    setLinkedDocType(tr.document_type ?? '');
    setLinkedDocNumber(tr.document_number ?? '');
    setLinkedDocDate(tr.document_date ?? '');
    setLinkedNote('');
    setLinkedFile(null);
  }

  async function handleLinkedCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const sourceId = Number(linkedSourceId);
    const source = approvedTransfers.find((x) => x.id === sourceId);
    if (!sourceId || !source) {
      onError(t('xfer.errLinkedSource'));
      return;
    }
    if (!linkedNote.trim()) {
      onError(t('xfer.errCorrectionReason'));
      return;
    }
    if (!linkedDocType.trim() || !linkedDocNumber.trim() || !linkedDocDate || !linkedFile) {
      onError(t('xfer.errLinkedDocs'));
      return;
    }
    const ideal = propertyIdealParts(source.property_id);
    if (!validateRosterForms(linkedRoster, ideal).ok) {
      setLinkedRosterAttempted(true);
      onError(t('xfer.errRosterInvalid'));
      return;
    }
    setBusyId(-3);
    let attempt: SupportingDocAttempt | null = null;
    try {
      attempt = await uploadSupportingDoc(linkedFile, `Linked correction of #${sourceId}`);
      const { error } = await supabase.rpc('admin_submit_linked_ownership_correction', {
        p_approved_transfer_id: sourceId,
        p_target_owners: formsToTargetOwners(linkedRoster) as unknown as Json,
        p_document_type: linkedDocType.trim(),
        p_document_number: linkedDocNumber.trim(),
        p_document_date: linkedDocDate,
        p_supporting_document_path: attempt.storagePath,
        p_legal_effective_date: linkedLegalDate || null,
        p_note: linkedNote.trim(),
      });
      if (error) throw error;
      setLinkedSourceId('');
      setLinkedFile(null);
      setLinkedNote('');
      setPanelTab('requests');
      await onChanged();
    } catch (err: unknown) {
      if (attempt) await cleanupUnlinkedSupportingAttempt(attempt);
      if (isMissingRpcError(err)) onError(t('xfer.errMigrationRequired'));
      else onError(toUserFacingMessage(err, t, { fallback: t('xfer.errLinkedCorrection') }));
    } finally {
      setBusyId(null);
    }
  }

  const pendingTotal = rpcPendingCount ?? pendingCount;
  const approvedTotal = transfers.filter((tr) => tr.status === 'утверждена').length;
  const approveTransfer = approveId == null ? null : transfers.find((x) => x.id === approveId) ?? null;

  function rememberScroll() {
    const work = document.querySelector<HTMLElement>('[data-workplace-work-area="true"]');
    savedScrollTop.current = work?.scrollTop ?? window.scrollY;
  }

  function restoreScroll() {
    requestAnimationFrame(() => {
      const work = document.querySelector<HTMLElement>('[data-workplace-work-area="true"]');
      if (work) work.scrollTop = savedScrollTop.current;
      else window.scrollTo({ top: savedScrollTop.current });
    });
  }

  function createDirty() {
    return (
      initStep > 0 ||
      Boolean(initPropertyId) ||
      Boolean(initNote.trim()) ||
      initRoster.some(
        (o) =>
          o.first_name.trim() ||
          o.last_name.trim() ||
          o.email.trim() ||
          o.entity_name.trim(),
      )
    );
  }

  function correctionDirty() {
    return Boolean(corrPropertyId) || Boolean(corrReason.trim()) || Boolean(corrFile);
  }

  function linkedDirty() {
    return Boolean(linkedSourceId) || Boolean(linkedNote.trim()) || Boolean(linkedFile);
  }

  async function requestPanelTab(next: PanelTab) {
    if (next === panelTab) return;
    if (!canManage && next !== 'requests') return;

    const leavingDirty =
      (panelTab === 'create' && createDirty()) ||
      (panelTab === 'correction' && correctionDirty()) ||
      (panelTab === 'linked' && linkedDirty());

    if (leavingDirty) {
      const ok = await confirm({
        title: t('common.close'),
        description: t('xfer.leaveTabConfirm'),
        confirmLabel: t('common.close'),
        cancelLabel: t('common.cancel'),
        tone: 'default',
      });
      if (!ok) return;
      if (panelTab === 'create') resetAdminInitiate();
      if (panelTab === 'correction') {
        setCorrPropertyId('');
        setCorrReason('');
        setCorrEvidenceNote('');
        setCorrFile(null);
        setCorrRoster([emptyRosterOwner()]);
        setCorrAttempted(false);
      }
      if (panelTab === 'linked') {
        setLinkedSourceId('');
        setLinkedNote('');
        setLinkedFile(null);
        setLinkedRosterAttempted(false);
      }
    }

    if (next === 'create' && panelTab !== 'create') {
      resetAdminInitiate();
    }
    setPanelTab(next);
  }

  function openApprove(trId: number) {
    rememberScroll();
    setApproveRosterAttempted(false);
    setApproveId(trId);
  }

  function closeApprove() {
    setApproveId(null);
    setApproveRosterAttempted(false);
    restoreScroll();
  }

  function openLinkedFromRow(transferId: number) {
    setLinkedSourceId(String(transferId));
    loadApprovedIntoLinked(transferId);
    setPanelTab('linked');
  }

  const panelItems = [
    { id: 'requests', label: t('xfer.tabRequests') },
    ...(canManage
      ? [
          { id: 'create', label: t('xfer.tabNewTransfer') },
          { id: 'correction', label: t('xfer.tabBookCorrection') },
          { id: 'linked', label: t('xfer.tabLinkedCorrection') },
          { id: 'certified', label: t('xfer.tabCertifiedExtract') },
        ]
      : []),
  ];

  const createForm = (
    <form
      onSubmit={(e) => {
        if (initStep < 3) {
          e.preventDefault();
          return;
        }
        void handleAdminInitiate(e);
      }}
      className={`${adminCardClass} ${adminCardPad} space-y-4`}
    >
      <OwnershipWizardSteps
        steps={[
          t('xfer.adminStepApt'),
          t('xfer.adminStepCurrent'),
          t('xfer.adminStepNew'),
          t('xfer.adminStepReview'),
        ]}
        current={initStep}
      />

      {initError ? <AdminInlineAlert tone="danger">{initError}</AdminInlineAlert> : null}

      {initStep === 0 ? (
        <div className="space-y-3">
          <label className="grid gap-1 text-sm text-secondary">
            {t('xfer.adminStepApt')}
            <ApartmentCombobox
              className="mt-0"
              properties={properties}
              value={initPropertyId ? Number(initPropertyId) : ''}
              onChange={(id) => void selectInitProperty(id === '' ? '' : String(id))}
              required
            />
          </label>
          <OwnershipHint>{t('xfer.adminStepAptText')}</OwnershipHint>
        </div>
      ) : null}

      {initStep === 1 ? (
        <div className="space-y-3">
          <p className="text-sm font-medium text-foreground">
            {(() => {
              const selected = properties.find((p) => String(p.id) === initPropertyId);
              return selected
                ? formatPropertyIdentity(selected, t)
                : t('picker.apt', { n: initPropertyId });
            })()}
          </p>
          {initCurrentLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : initCurrentOwners.length === 0 ? (
            <AdminEmptyState title={t('xfer.adminNoCurrentOwners')} />
          ) : (
            <ul className="space-y-1.5">
              {initCurrentOwners.map((owner, idx) => (
                <li
                  key={`${owner.email}-${idx}`}
                  className="rounded-xl border border-border bg-surface-secondary/40 px-3 py-2"
                >
                  <p className="text-sm font-medium text-foreground">{ownerDisplayName(owner)}</p>
                  <p className="text-xs text-muted">
                    {owner.email || '—'} · {t('xfer.sharePercent')}: {owner.ownership_share_percent}% ·{' '}
                    {t('xfer.idealParts')}: {owner.ideal_parts_percent}%
                  </p>
                </li>
              ))}
            </ul>
          )}
          <OwnershipHint>{t('xfer.adminStepCurrentText')}</OwnershipHint>
        </div>
      ) : null}

      {initStep === 2 ? (
        <div className="space-y-3">
          <label className="grid gap-1 text-sm text-secondary">
            {t('xfer.adminStepReason')}
            <select
              className={adminFieldClass}
              value={initReason}
              onChange={(e) => setInitReason(e.target.value as OwnershipChangeReason)}
            >
              {OWNERSHIP_CHANGE_REASONS.filter((r) => r !== 'correction').map((r) => (
                <option key={r} value={r}>
                  {reasonLabel(r, t)}
                </option>
              ))}
            </select>
          </label>
          <OwnershipHint>{t('xfer.shareHint')}</OwnershipHint>
          <OwnershipRosterEditor
            owners={initRoster}
            onChange={(next) => {
              setInitRoster(next);
              setInitError(null);
            }}
            propertyIdealParts={propertyIdealParts(Number(initPropertyId) || 0)}
            showSummaryErrors={initRosterAttempted}
          />
          <textarea
            className={adminFieldClass}
            placeholder={t('account.phCommentUk')}
            rows={2}
            value={initNote}
            onChange={(e) => setInitNote(e.target.value)}
          />
        </div>
      ) : null}

      {initStep === 3 ? (
        <div className="space-y-3">
          <div className="rounded-[14px] border border-border bg-surface-secondary/40 px-3 py-3 text-sm">
            <p className="font-medium text-foreground">
              {(() => {
                const selected = properties.find((p) => String(p.id) === initPropertyId);
                return selected
                  ? formatPropertyIdentity(selected, t)
                  : t('picker.apt', { n: initPropertyId });
              })()}
            </p>
            <p className="mt-1 text-secondary">{reasonLabel(initReason, t)}</p>
            {initNote.trim() ? <p className="mt-1 text-xs text-muted">{initNote}</p> : null}
            <p className="mt-2 text-xs text-muted">
              {t('xfer.adminReviewNewOwners')}:{' '}
              {initRoster.map((o) => rosterDisplayName(o)).filter(Boolean).join(', ') || '—'}
            </p>
          </div>
          <OwnershipCompare
            beforeLabel={t('xfer.compareBefore')}
            afterLabel={t('xfer.compareAfter')}
            before={initCurrentOwners}
            after={initRoster}
            emptyBefore={t('xfer.compareEmptyBefore')}
            emptyAfter={t('xfer.compareEmptyAfter')}
            shareLabel={t('xfer.sharePercent')}
            idealLabel={t('xfer.idealParts')}
          />
          <OwnershipHint>{t('xfer.adminStepReviewText')}</OwnershipHint>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <AdminSecondaryButton
          type="button"
          disabled={initStep === 0 || busyId === -1}
          onClick={() => {
            setInitError(null);
            setInitStep((s) => Math.max(0, s - 1));
          }}
        >
          {t('common.back')}
        </AdminSecondaryButton>
        {initStep < 3 ? (
          <AdminPrimaryButton
            type="button"
            disabled={busyId === -1 || (initStep === 0 && initCurrentLoading)}
            onClick={() => {
              if (!canAdvanceInitStep(initStep)) return;
              setInitStep((s) => Math.min(3, s + 1));
            }}
          >
            {t('xfer.nextStep')}
          </AdminPrimaryButton>
        ) : (
          <AdminPrimaryButton type="submit" disabled={busyId === -1}>
            {t('xfer.submitAdmin')}
          </AdminPrimaryButton>
        )}
      </div>
    </form>
  );

  const correctionForm = (
    <form onSubmit={handleCorrection} className={`${adminCardClass} ${adminCardPad} space-y-3`}>
      <OwnershipHint>{t('xfer.correctionLead')}</OwnershipHint>
      <div className="grid gap-1 text-sm text-secondary">
        <span className="xfer-field-label text-xs font-medium" id="xfer-corr-property-label">
          {t('xfer.pickProperty')}
          <span className="text-danger"> *</span>
        </span>
        <ApartmentCombobox
          properties={properties}
          value={corrPropertyId ? Number(corrPropertyId) : ''}
          onChange={(id) => {
            const raw = id === '' ? '' : String(id);
            setCorrPropertyId(raw);
            setCorrAttempted(false);
            if (id !== '') void loadBookIntoCorrection(id);
            else setCorrRoster([emptyRosterOwner()]);
          }}
          required
          aria-labelledby="xfer-corr-property-label"
        />
      </div>
      <label className="grid gap-1 text-sm text-secondary" htmlFor="xfer-corr-reason">
        <span className="xfer-field-label text-xs font-medium">
          {t('xfer.correctionReason')}
          <span className="text-danger"> *</span>
        </span>
        <input
          id="xfer-corr-reason"
          className={adminFieldClass}
          value={corrReason}
          onChange={(e) => setCorrReason(e.target.value)}
          required
          aria-required
        />
      </label>
      <OwnershipRosterEditor
        owners={corrRoster}
        onChange={setCorrRoster}
        propertyIdealParts={propertyIdealParts(Number(corrPropertyId) || 0)}
        showSummaryErrors={corrAttempted}
      />
      <OwnershipHint>{t('xfer.docsHintAdmin')}</OwnershipHint>
      <AppFilePicker
        accept=".pdf,image/*"
        required
        files={corrFile ? [corrFile] : []}
        hint={t('common.fileHintFormatsSize', {
          formats: formatAcceptHint('.pdf,image/*'),
          size: formatFileSizeMb(MAX_BUILDING_DOCUMENT_BYTES),
        })}
        onChange={(picked) => setCorrFile(picked[0] ?? null)}
      />
      <label className="grid gap-1 text-sm text-secondary" htmlFor="xfer-corr-evidence-note">
        <span className="xfer-field-label text-xs font-medium">{t('xfer.evidenceNote')}</span>
        <textarea
          id="xfer-corr-evidence-note"
          className={adminFieldClass}
          rows={2}
          value={corrEvidenceNote}
          onChange={(e) => setCorrEvidenceNote(e.target.value)}
        />
      </label>
      <AdminPrimaryButton
        type="submit"
        disabled={busyId === -2}
        onClick={() => setCorrAttempted(true)}
      >
        {t('xfer.applyCorrection')}
      </AdminPrimaryButton>
    </form>
  );

  const linkedForm = (
    <form onSubmit={handleLinkedCorrection} className={`${adminCardClass} ${adminCardPad} space-y-3`}>
      <OwnershipHint>{t('xfer.linkedLead')}</OwnershipHint>
      <select
        className={adminFieldClass}
        value={linkedSourceId}
        onChange={(e) => {
          setLinkedSourceId(e.target.value);
          const id = Number(e.target.value);
          if (id) loadApprovedIntoLinked(id);
        }}
        required
      >
        <option value="">{t('xfer.pickApprovedTransfer')}</option>
        {approvedTransfers.map((tr) => (
          <option key={tr.id} value={tr.id}>
            {propertyLabel(tr.property_id)} · {tr.to_owner_name}
            {tr.legal_effective_date ? ` · ${tr.legal_effective_date}` : ''}
          </option>
        ))}
      </select>
      {approvedTransfers.length === 0 && (
        <AdminInlineAlert tone="info">{t('xfer.noApprovedForLink')}</AdminInlineAlert>
      )}
      <textarea
        className={adminFieldClass}
        placeholder={t('xfer.linkedReason')}
        rows={2}
        value={linkedNote}
        onChange={(e) => setLinkedNote(e.target.value)}
        required
      />
      <OwnershipRosterEditor
        owners={linkedRoster}
        onChange={setLinkedRoster}
        propertyIdealParts={
          propertyIdealParts(
            approvedTransfers.find((x) => x.id === Number(linkedSourceId))?.property_id ?? 0,
          )
        }
        showSummaryErrors={linkedRosterAttempted}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className={adminFieldClass}
          type="date"
          value={linkedLegalDate}
          onChange={(e) => setLinkedLegalDate(e.target.value)}
          title={t('xfer.legalDate')}
          aria-label={t('xfer.legalDate')}
        />
        <input
          className={adminFieldClass}
          placeholder={t('xfer.docType')}
          value={linkedDocType}
          onChange={(e) => setLinkedDocType(e.target.value)}
          required
          aria-label={t('xfer.docType')}
        />
        <input
          className={adminFieldClass}
          placeholder={t('xfer.docNumber')}
          value={linkedDocNumber}
          onChange={(e) => setLinkedDocNumber(e.target.value)}
          required
          aria-label={t('xfer.docNumber')}
        />
        <input
          className={adminFieldClass}
          type="date"
          value={linkedDocDate}
          onChange={(e) => setLinkedDocDate(e.target.value)}
          required
          aria-label={t('xfer.docDate')}
        />
      </div>
      <AppFilePicker
        accept=".pdf,image/*"
        required
        files={linkedFile ? [linkedFile] : []}
        hint={t('common.fileHintFormatsSize', {
          formats: formatAcceptHint('.pdf,image/*'),
          size: formatFileSizeMb(MAX_BUILDING_DOCUMENT_BYTES),
        })}
        onChange={(picked) => setLinkedFile(picked[0] ?? null)}
      />
      <AdminInlineAlert tone="warning">{t('xfer.linkedImmutableNote')}</AdminInlineAlert>
      <AdminPrimaryButton type="submit" disabled={busyId === -3 || !linkedSourceId}>
        {t('xfer.submitLinkedCorrection')}
      </AdminPrimaryButton>
    </form>
  );

  return (
    <div className="space-y-4">
      {dialog}

      <SectionPanelTabs
        aria-label={t('admin.transfers')}
        value={panelTab}
        onChange={(id) => void requestPanelTab(id as PanelTab)}
        items={panelItems}
      />

      {rpcMissing ? (
        <AdminInlineAlert tone="warning">{t('xfer.migrationPending')}</AdminInlineAlert>
      ) : null}

      {panelTab === 'requests' ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <AdminMetricCard label={t('xfer.metricTotal')} value={String(transfers.length)} />
            <AdminMetricCard
              label={t('xfer.metricPending')}
              value={String(pendingTotal)}
              alert={pendingTotal > 0}
            />
            <AdminMetricCard label={t('xfer.metricApproved')} value={String(approvedTotal)} />
          </div>

          {canManage ? (
            <details className="rounded-xl border border-border bg-surface-secondary/30 px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-foreground">
                {t('xfer.stage3Title')}
              </summary>
              <div className="mt-3 space-y-3">
                <AdminInlineAlert tone="info">{t('xfer.debtGateNote')}</AdminInlineAlert>
                <AdminOwnershipStage3Panel
                  supabase={supabase}
                  properties={properties}
                  canManage={canManage}
                  sessionEmail={sessionEmail}
                  onError={onError}
                  onChanged={onChanged}
                  embedded
                />
              </div>
            </details>
          ) : null}

          <section className={`${adminCardClass} ${adminCardPad} space-y-3`}>
            <h2 className="text-sm font-semibold text-foreground">{t('xfer.requestsRegistryTitle')}</h2>
            {transfers.length === 0 ? (
              <AdminEmptyState title={t('xfer.emptyShort')} />
            ) : (
              <>
                <div className="space-y-1.5 md:hidden">
                  {transfers.map((tr) => {
                    const afterOwners = asTargetOwners(tr.target_owners);
                    const afterTitle = afterOwners?.length
                      ? afterOwners.map(ownerDisplayName).join(', ')
                      : tr.to_owner_name;
                    return (
                      <div
                        key={tr.id}
                        className="rounded-xl border border-border bg-surface-secondary/30 px-3 py-2.5"
                      >
                        <p className="text-sm font-semibold text-foreground">
                          {propertyLabel(tr.property_id)}
                        </p>
                        <p className="text-xs text-muted">
                          {tr.from_owner_name ?? '—'} → {afterTitle}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          {formatOwnerDateTime(tr.created_at, locale)} · {labelTransfer(tr.status, t)}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {tr.status === 'ожидает' && canManage ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openApprove(tr.id)}
                                className="rounded-full border border-accent/25 bg-accent-bg px-3 py-1.5 text-xs font-medium text-accent"
                                aria-label={t('admin.approve')}
                              >
                                {t('admin.approve')}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === tr.id}
                                onClick={() => void handleReject(tr)}
                                className="rounded-full border border-danger/25 bg-danger-bg px-3 py-1.5 text-xs font-medium text-danger"
                                aria-label={t('admin.reject')}
                              >
                                {t('admin.reject')}
                              </button>
                            </>
                          ) : null}
                          {tr.status === 'утверждена' && canManage ? (
                            <button
                              type="button"
                              onClick={() => openLinkedFromRow(tr.id)}
                              className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-secondary"
                              aria-label={t('xfer.correctThisTransfer')}
                            >
                              {t('xfer.correctThisTransfer')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.bookColApt')}</th>
                        <th className={adminTableCellClass}>{t('xfer.colTransfer')}</th>
                        <th className={`${adminTableCellClass} text-center`}>{t('xfer.colDate')}</th>
                        <th className={`${adminTableCellClass} text-center`}>{t('admin.status')}</th>
                        <th className={`${adminTableCellClass} text-right`}>{t('xfer.colActions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transfers.map((tr) => {
                        const afterOwners = asTargetOwners(tr.target_owners);
                        const afterTitle = afterOwners?.length
                          ? afterOwners.map(ownerDisplayName).join(', ')
                          : tr.to_owner_name;
                        return (
                          <tr key={tr.id} className={adminTableRowClass}>
                            <td className={`${adminTableCellClass} font-medium text-foreground`}>
                              {propertyLabel(tr.property_id)}
                            </td>
                            <td className={adminTableCellClass}>
                              <span className="text-secondary">
                                {tr.from_owner_name ?? '—'} → {afterTitle}
                              </span>
                            </td>
                            <td className={`${adminTableCellClass} text-center tabular-nums text-muted`}>
                              {formatOwnerDateTime(tr.created_at, locale)}
                            </td>
                            <td className={`${adminTableCellClass} text-center`}>
                              {labelTransfer(tr.status, t)}
                            </td>
                            <td className={`${adminTableCellClass} text-right`}>
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                {tr.status === 'ожидает' && canManage ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openApprove(tr.id)}
                                      className="rounded-full border border-accent/25 bg-accent-bg px-3 py-1.5 text-xs font-medium text-accent"
                                      aria-label={t('admin.approve')}
                                    >
                                      {t('admin.approve')}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyId === tr.id}
                                      onClick={() => void handleReject(tr)}
                                      className="rounded-full border border-danger/25 bg-danger-bg px-3 py-1.5 text-xs font-medium text-danger"
                                      aria-label={t('admin.reject')}
                                    >
                                      {t('admin.reject')}
                                    </button>
                                  </>
                                ) : null}
                                {tr.status === 'утверждена' && canManage ? (
                                  <button
                                    type="button"
                                    onClick={() => openLinkedFromRow(tr.id)}
                                    className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-secondary"
                                    aria-label={t('xfer.correctThisTransfer')}
                                  >
                                    {t('xfer.correctThisTransfer')}
                                  </button>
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
        </>
      ) : null}

      {panelTab === 'create' && canManage ? createForm : null}
      {panelTab === 'correction' && canManage ? correctionForm : null}
      {panelTab === 'linked' && canManage ? linkedForm : null}
      {panelTab === 'certified' && canManage ? (
        <div className={`${adminCardClass} ${adminCardPad}`}>
          <AdminCertifiedExtracts
            supabase={supabase}
            canManage={canManage}
            propertyLabel={propertyLabel}
            onError={onError}
            embedded
          />
        </div>
      ) : null}

      <WorkplaceCardShell
        open={approveTransfer != null}
        title={
          approveTransfer
            ? `${t('admin.approve')} · ${propertyLabel(approveTransfer.property_id)}`
            : t('admin.approve')
        }
        onClose={closeApprove}
        closeLabel={t('common.close')}
        entityKey={approveTransfer?.id}
      >
        {approveTransfer ? (
          <div className="space-y-3">
            {(asTargetOwners(approveTransfer.baseline_owners)?.length ||
              asTargetOwners(approveTransfer.target_owners)?.length) ? (
              <OwnershipCompare
                beforeLabel={t('xfer.compareBefore')}
                afterLabel={t('xfer.compareAfter')}
                before={asTargetOwners(approveTransfer.baseline_owners)}
                after={asTargetOwners(approveTransfer.target_owners)}
                emptyBefore={t('xfer.compareEmptyBefore')}
                emptyAfter={t('xfer.compareEmptyAfter')}
                shareLabel={t('xfer.sharePercent')}
                idealLabel={t('xfer.idealParts')}
              />
            ) : null}
            {approveDebtLoading ? (
              <div className="text-xs text-muted">{t('common.loading')}</div>
            ) : null}
            {approveDebt && Number(approveDebt.overdue_unpaid_eur ?? 0) > 0 && (
              <AdminInlineAlert tone="warning">
                {t('xfer.debtOverdueWarning', {
                  amount: String(approveDebt.overdue_unpaid_eur ?? 0),
                  reason: t('xfer.debtReasonOverdue'),
                })}
                {approveTransfer.change_kind === 'inheritance' ||
                approveTransfer.change_reason === 'inheritance'
                  ? ` ${t('xfer.debtInheritanceExempt')}`
                  : approveDebt.ordinary_debt_gate_enabled
                    ? ` ${t('xfer.debtGateWillBlock')}`
                    : ` ${t('xfer.debtGateDisabledWarn')}`}
              </AdminInlineAlert>
            )}
            <div className="text-sm font-medium text-foreground">{t('xfer.rosterEditor')}</div>
            <select
              className={adminFieldClass}
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value as OwnershipChangeReason)}
              aria-label={t('xfer.adminStepReason')}
            >
              {OWNERSHIP_CHANGE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {reasonLabel(r, t)}
                </option>
              ))}
            </select>
            <OwnershipRosterEditor
              owners={roster}
              onChange={setRoster}
              propertyIdealParts={propertyIdealParts(approveTransfer.property_id)}
              showSummaryErrors={approveRosterAttempted}
            />
            <div className="space-y-1">
              <label
                htmlFor={`xfer-legal-date-${approveTransfer.id}`}
                className="block text-xs font-medium text-foreground"
              >
                {t('xfer.legalDate')}
              </label>
              <p id={`xfer-legal-date-help-${approveTransfer.id}`} className="text-xs text-muted">
                {t('xfer.legalDateHelp')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  id={`xfer-legal-date-${approveTransfer.id}`}
                  className={adminFieldClass}
                  type="date"
                  value={legalDate}
                  onChange={(e) => setLegalDate(e.target.value)}
                  aria-describedby={`xfer-legal-date-help-${approveTransfer.id}`}
                />
                <AdminSecondaryButton
                  type="button"
                  disabled={busyId === approveTransfer.id}
                  onClick={() => void handleSavePendingRoster(approveTransfer)}
                >
                  {busyId === approveTransfer.id ? t('common.saving') : t('xfer.savePendingRoster')}
                </AdminSecondaryButton>
              </div>
            </div>
            <div className="text-sm font-medium text-foreground">{t('xfer.docSection')}</div>
            <OwnershipHint>{t('xfer.docsHintAdmin')}</OwnershipHint>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor={`xfer-doc-type-${approveTransfer.id}`}
                  className="block text-xs font-medium text-foreground"
                >
                  {t('xfer.docType')}
                </label>
                <input
                  id={`xfer-doc-type-${approveTransfer.id}`}
                  className={adminFieldClass}
                  placeholder={t('xfer.docType')}
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`xfer-doc-number-${approveTransfer.id}`}
                  className="block text-xs font-medium text-foreground"
                >
                  {t('xfer.docNumber')}
                </label>
                <input
                  id={`xfer-doc-number-${approveTransfer.id}`}
                  className={adminFieldClass}
                  placeholder={t('xfer.docNumber')}
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`xfer-doc-date-${approveTransfer.id}`}
                  className="block text-xs font-medium text-foreground"
                >
                  {t('xfer.docDate')}
                </label>
                <input
                  id={`xfer-doc-date-${approveTransfer.id}`}
                  className={adminFieldClass}
                  type="date"
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <AppFilePicker
                  id={`xfer-doc-file-${approveTransfer.id}`}
                  label={t('xfer.supportingFile')}
                  accept=".pdf,image/*"
                  files={docFile ? [docFile] : []}
                  hint={t('common.fileHintFormatsSize', {
                    formats: formatAcceptHint('.pdf,image/*'),
                    size: formatFileSizeMb(MAX_BUILDING_DOCUMENT_BYTES),
                  })}
                  onChange={(picked) => {
                    setDocFile(picked[0] ?? null);
                    setUploadedPath(null);
                    setUploadedDocId(null);
                  }}
                />
              </div>
            </div>
            {!docFile && !uploadedPath ? (
              <AdminInlineAlert tone="warning">{t('xfer.docUploadBlocked')}</AdminInlineAlert>
            ) : (
              <div className="text-xs text-success">
                {uploadedPath ? t('xfer.docAttached') : t('xfer.docReady')}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <AdminPrimaryButton
                type="button"
                disabled={busyId === approveTransfer.id || (!docFile && !uploadedPath)}
                onClick={() => void handleApprove(approveTransfer)}
              >
                {busyId === approveTransfer.id ? t('common.saving') : t('xfer.confirmApprove')}
              </AdminPrimaryButton>
              <AdminSecondaryButton type="button" onClick={closeApprove}>
                {t('common.cancel')}
              </AdminSecondaryButton>
            </div>
          </div>
        ) : null}
      </WorkplaceCardShell>
    </div>
  );
}
