'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ChevronDown, FileText } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { redactDiagnostic } from '@/lib/firstRunUserMessage';
import {
  BUILDING_DOCUMENTS_BUCKET,
  BUILDING_DOC_SLOTS,
  MAX_BUILDING_DOCUMENT_BYTES,
  buildPrivateStoragePath,
  canManageBuildingGovernance,
  isBuildingDocSlotKey,
  originalUploadFileName,
  type BuildingDocSlotKey,
  type BuildingDocument,
} from '@/lib/buildingDocuments';
import {
  AdminInlineAlert,
  StatusBadge,
  adminBtnSecondaryClass,
  adminCardClass,
} from '@/components/admin/AdminUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';

type Props = {
  supabase: SupabaseClient<Database>;
  staffRole: string;
  staffActive: boolean;
};

function fileBaseName(doc: BuildingDocument | null | undefined): string {
  const fromDesc = (doc?.description ?? '').trim();
  if (fromDesc) return fromDesc;
  const path = doc?.storage_path ?? '';
  const leaf = path.split('/').pop() ?? '';
  return leaf || 'document.pdf';
}

export function AdminBuildingDocumentation({ supabase, staffRole, staffActive }: Props) {
  const { t } = useI18n();
  const { confirm, dialog } = useAppConfirm();
  const canWrite = canManageBuildingGovernance(staffRole, staffActive);
  const [docs, setDocs] = useState<BuildingDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingSlotRef = useRef<BuildingDocSlotKey | 'other' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: loadErr } = await supabase
      .from('building_documents')
      .select('*')
      .neq('category', 'meeting_related')
      .order('created_at', { ascending: false });
    if (loadErr) {
      setError(toUserFacingMessage(loadErr, t, { fallback: t('admin.errGeneric') }));
      setDocs([]);
    } else {
      setDocs((data as BuildingDocument[]) ?? []);
    }
    setLoading(false);
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const slotDoc = useMemo(() => {
    const map = new Map<BuildingDocSlotKey, BuildingDocument>();
    for (const slot of BUILDING_DOC_SLOTS) {
      const candidates = docs.filter(
        (d) => d.title === slot && d.status !== 'archived',
      );
      const published = candidates.find((d) => d.status === 'published');
      const draft = candidates.find((d) => d.status === 'draft');
      if (published) map.set(slot, published);
      else if (draft) map.set(slot, draft);
    }
    return map;
  }, [docs]);

  const otherDocs = useMemo(
    () =>
      docs.filter(
        (d) =>
          d.status !== 'archived' &&
          !isBuildingDocSlotKey(d.title),
      ),
    [docs],
  );

  async function removeOrphanStorage(path: string) {
    await supabase.storage.from(BUILDING_DOCUMENTS_BUCKET).remove([path]);
  }

  async function openDoc(doc: BuildingDocument) {
    const { data, error: signErr } = await supabase.storage
      .from(BUILDING_DOCUMENTS_BUCKET)
      .createSignedUrl(doc.storage_path, 60);
    if (signErr || !data?.signedUrl) {
      setError(t('docs.fileUnavailable'));
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function downloadDoc(doc: BuildingDocument) {
    const { data, error: signErr } = await supabase.storage
      .from(BUILDING_DOCUMENTS_BUCKET)
      .createSignedUrl(doc.storage_path, 60, {
        download: fileBaseName(doc),
      });
    if (signErr || !data?.signedUrl) {
      setError(t('docs.fileUnavailable'));
      return;
    }
    const a = document.createElement('a');
    a.href = data.signedUrl;
    a.download = fileBaseName(doc);
    a.rel = 'noopener';
    a.click();
  }

  function requestUpload(slot: BuildingDocSlotKey | 'other') {
    if (!canWrite || busyKey) return;
    pendingSlotRef.current = slot;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }

  async function archiveIfPublished(doc: BuildingDocument | undefined) {
    if (!doc || doc.status !== 'published') return;
    const { error: archErr } = await supabase.rpc('archive_building_document', {
      p_document_id: doc.id,
    });
    if (archErr) throw archErr;
  }

  async function deleteDraft(doc: BuildingDocument | undefined) {
    if (!doc || doc.status !== 'draft') return;
    const { error: delErr } = await supabase
      .from('building_documents')
      .delete()
      .eq('id', doc.id)
      .eq('status', 'draft');
    if (delErr) throw delErr;
    await removeOrphanStorage(doc.storage_path);
  }

  async function removeDocument(doc: BuildingDocument, busyId: string) {
    if (!canWrite || busyKey) return;
    const label = isBuildingDocSlotKey(doc.title)
      ? fileBaseName(doc)
      : doc.title || fileBaseName(doc);
    const ok = await confirm({
      title: t('common.delete'),
      description: label,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;

    setBusyKey(busyId);
    setError(null);
    try {
      if (doc.status === 'published') {
        await archiveIfPublished(doc);
      } else if (doc.status === 'draft') {
        await deleteDraft(doc);
      } else {
        setError(t('admin.errGeneric'));
        return;
      }
      await load();
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusyKey(null);
    }
  }

  async function onFilePicked(fileList: FileList | null) {
    const slot = pendingSlotRef.current;
    pendingSlotRef.current = null;
    const file = fileList?.[0];
    if (!slot || !file || !canWrite) return;

    const name = originalUploadFileName(file.name);
    const isPdf =
      file.type === 'application/pdf' ||
      name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setError(t('docs.pdfOnlyAccepted'));
      return;
    }
    if (file.size > MAX_BUILDING_DOCUMENT_BYTES) {
      setError(t('docs.fileTooLarge'));
      return;
    }

    const busyId = slot;
    setBusyKey(busyId);
    setError(null);
    try {
      if (slot !== 'other') {
        const existing = slotDoc.get(slot);
        await archiveIfPublished(existing);
        await deleteDraft(existing);
      }

      const scopeId = crypto.randomUUID();
      const built = buildPrivateStoragePath({
        scopeId,
        file: { name, type: 'application/pdf' },
        folder: 'documents',
      });
      if (!built.ok || built.extension !== 'pdf') {
        setError(t('docs.pdfOnlyAccepted'));
        return;
      }

      const up = await supabase.storage
        .from(BUILDING_DOCUMENTS_BUCKET)
        .upload(built.storagePath, file, {
          upsert: false,
          contentType: 'application/pdf',
        });
      if (up.error) {
        console.error('[building docs upload]', redactDiagnostic(up.error.message));
        setError(t('docs.uploadFailed'));
        return;
      }

      const title = slot === 'other' ? name : slot;
      const description = slot === 'other' ? null : name;
      const category = slot === 'other' ? 'other' : 'technical';

      // No .select() after insert: RETURNING hits SELECT RLS via STABLE can_read_*(id)
      // which may not see the in-flight row (fixed server-side in 58400 as well).
      const { error: docErr } = await supabase.from('building_documents').insert({
        id: built.objectId,
        category,
        title,
        description,
        storage_path: built.storagePath,
        mime_type: 'application/pdf',
        file_size: file.size,
        status: 'draft',
        document_date: new Date().toISOString().slice(0, 10),
      });

      if (docErr) {
        console.error('[building docs insert]', redactDiagnostic(docErr.message));
        await removeOrphanStorage(built.storagePath);
        setError(t('docs.uploadFailed'));
        return;
      }

      // Stay draft until admin presses Publish — then owners can see it.
      await load();
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusyKey(null);
    }
  }

  async function publishDocument(doc: BuildingDocument, busyId: string) {
    if (!canWrite || busyKey || doc.status !== 'draft') return;
    setBusyKey(busyId);
    setError(null);
    try {
      const { error: pubErr } = await supabase.rpc('publish_building_document', {
        p_document_id: doc.id,
      });
      if (pubErr) {
        setError(toUserFacingMessage(pubErr, t, { fallback: t('admin.errGeneric') }));
        return;
      }
      await load();
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusyKey(null);
    }
  }

  function slotCopy(slot: BuildingDocSlotKey): { title: string; lead: string } {
    if (slot === 'commissioning_act16') {
      return { title: t('docs.slotCommissioning'), lead: t('docs.slotCommissioningLead') };
    }
    if (slot === 'tech_passport') {
      return { title: t('docs.slotTechPassport'), lead: t('docs.slotTechPassportLead') };
    }
    return { title: t('docs.slotEnergyCert'), lead: t('docs.slotEnergyCertLead') };
  }

  return (
    <div className="min-w-0 space-y-4">
      {dialog}
      {error ? (
        <AdminInlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </AdminInlineAlert>
      ) : null}

      <section className={`${adminCardClass} overflow-hidden`}>
        <div className="border-b border-border bg-surface-secondary/60 px-4 py-2.5 text-sm text-secondary">
          {t('docs.pdfOnlyAccepted')}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => void onFilePicked(e.target.files)}
        />

        <ul className="divide-y divide-border">
          {BUILDING_DOC_SLOTS.map((slot) => {
            const copy = slotCopy(slot);
            const doc = slotDoc.get(slot);
            const uploaded = Boolean(doc);
            const busy = busyKey === slot;
            return (
              <li key={slot} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      uploaded ? 'bg-accent-bg text-accent' : 'bg-surface-secondary text-muted'
                    }`}
                    aria-hidden
                  >
                    <FileText className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{copy.title}</p>
                    <p className="mt-0.5 text-sm text-secondary">{copy.lead}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {uploaded && doc ? (
                        <>
                          <StatusBadge
                            label={
                              doc.status === 'published'
                                ? t('docs.slotStatusPublished')
                                : t('docs.draft')
                            }
                            tone={doc.status === 'published' ? 'success' : 'warning'}
                          />
                          <span className="truncate text-xs text-muted">{fileBaseName(doc)}</span>
                        </>
                      ) : (
                        <StatusBadge label={t('docs.slotStatusMissing')} tone="warning" />
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  {uploaded && doc ? (
                    <>
                      <button
                        type="button"
                        className={adminBtnSecondaryClass}
                        disabled={busy}
                        onClick={() => void openDoc(doc)}
                      >
                        {t('docs.open')}
                      </button>
                      <button
                        type="button"
                        className={adminBtnSecondaryClass}
                        disabled={busy}
                        onClick={() => void downloadDoc(doc)}
                      >
                        {t('docs.download')}
                      </button>
                      {canWrite && doc.status === 'draft' ? (
                        <button
                          type="button"
                          className={`${adminBtnSecondaryClass} !rounded-lg !bg-foreground !px-3 !py-1.5 !text-white hover:!opacity-90`}
                          disabled={busy}
                          onClick={() => void publishDocument(doc, slot)}
                        >
                          {busy ? '…' : t('docs.publish')}
                        </button>
                      ) : null}
                      {canWrite ? (
                        <>
                          <button
                            type="button"
                            className={adminBtnSecondaryClass}
                            disabled={busy}
                            onClick={() => requestUpload(slot)}
                          >
                            {busy ? '…' : t('docs.replacePdf')}
                          </button>
                          <button
                            type="button"
                            className="inline-flex items-center justify-center rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger hover:bg-danger-bg/80 disabled:opacity-50"
                            disabled={busy}
                            onClick={() => void removeDocument(doc, slot)}
                          >
                            {t('common.delete')}
                          </button>
                        </>
                      ) : null}
                    </>
                  ) : canWrite ? (
                    <button
                      type="button"
                      className={`${adminBtnSecondaryClass} !rounded-lg !bg-foreground !px-3 !py-1.5 !text-white hover:!opacity-90`}
                      disabled={busy || loading}
                      onClick={() => requestUpload(slot)}
                    >
                      {busy ? '…' : t('docs.uploadPdf')}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-border">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-foreground hover:bg-hover/40"
            aria-expanded={othersOpen}
            onClick={() => setOthersOpen((v) => !v)}
          >
            <span>
              {t('docs.otherDocs')}
              <span className="text-secondary"> · {otherDocs.length}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted transition ${othersOpen ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          {othersOpen ? (
            <div className="space-y-3 border-t border-border px-4 py-3">
              {canWrite ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    className={adminBtnSecondaryClass}
                    disabled={busyKey === 'other'}
                    onClick={() => requestUpload('other')}
                  >
                    {busyKey === 'other' ? '…' : t('docs.uploadPdf')}
                  </button>
                </div>
              ) : null}
              {otherDocs.length === 0 ? (
                <p className="py-2 text-sm text-muted">{t('docs.emptyDocs')}</p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {otherDocs.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{doc.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <StatusBadge
                            label={
                              doc.status === 'published'
                                ? t('docs.slotStatusPublished')
                                : t('docs.draft')
                            }
                            tone={doc.status === 'published' ? 'success' : 'warning'}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={adminBtnSecondaryClass}
                          onClick={() => void openDoc(doc)}
                        >
                          {t('docs.open')}
                        </button>
                        <button
                          type="button"
                          className={adminBtnSecondaryClass}
                          onClick={() => void downloadDoc(doc)}
                        >
                          {t('docs.download')}
                        </button>
                        {canWrite && doc.status === 'draft' ? (
                          <button
                            type="button"
                            className={`${adminBtnSecondaryClass} !rounded-lg !bg-foreground !px-3 !py-1.5 !text-white hover:!opacity-90`}
                            disabled={busyKey === `other:${doc.id}`}
                            onClick={() => void publishDocument(doc, `other:${doc.id}`)}
                          >
                            {busyKey === `other:${doc.id}` ? '…' : t('docs.publish')}
                          </button>
                        ) : null}
                        {canWrite ? (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger hover:bg-danger-bg/80 disabled:opacity-50"
                            disabled={busyKey === `other:${doc.id}`}
                            onClick={() => void removeDocument(doc, `other:${doc.id}`)}
                          >
                            {t('common.delete')}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
