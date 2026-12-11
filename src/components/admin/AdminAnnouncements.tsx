'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Megaphone } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  announcementBodyPreview,
  announcementStatus,
  announcementStatusLabelKey,
  announcementStatusTone,
  formatAnnouncementReadStats,
  validateAnnouncementInput,
} from '@/lib/announcementsUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { SignedStorageImage, SignedStorageLink } from '@/components/SignedStorageMedia';
import {
  ANNOUNCEMENT_ATTACHMENTS_BUCKET,
  announcementAttachmentPath,
  messageForUploadError,
  privateUploadRejectReason,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import {
  AdminPrimaryButton,
  AdminSecondaryButton,
  StatusBadge,
  adminBtnDangerClass,
  adminBtnSecondaryClass,
  adminCardClass,
  adminFieldClass,
  adminFormPanelClass,
  adminModalHeaderClass,
  adminModalOverlayClass,
  adminModalPanelClass,
} from '@/components/admin/AdminUi';

type Announcement = Database['public']['Tables']['announcements']['Row'];

export type AnnouncementReadStat = {
  announcement_id: number;
  read_count: number;
  audience_count: number;
};

type ListFilter = 'active' | 'archived' | 'all';

export function AdminAnnouncements({
  supabase,
  announcements,
  readStats = [],
  canManage,
  createNonce = 0,
  onChanged,
  onError,
}: {
  supabase: SupabaseClient<Database>;
  announcements: Announcement[];
  readStats?: AnnouncementReadStat[];
  canManage: boolean;
  createNonce?: number;
  onChanged: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [detailId, setDetailId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [busy, setBusy] = useState(false);
  const [listFilter, setListFilter] = useState<ListFilter>('active');
  const [form, setForm] = useState({ title: '', body: '', created_by: 'УК' });
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const ANN_ATTACH_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/gif';

  const statsById = useMemo(() => {
    const map = new Map<number, AnnouncementReadStat>();
    for (const row of readStats) map.set(row.announcement_id, row);
    return map;
  }, [readStats]);

  const filtered = useMemo(() => {
    if (listFilter === 'all') return announcements;
    if (listFilter === 'archived') return announcements.filter((a) => !!a.archived_at);
    return announcements.filter((a) => !a.archived_at);
  }, [announcements, listFilter]);

  const selected = announcements.find((a) => a.id === detailId) ?? null;
  const selectedStats = selected ? statsById.get(selected.id) : undefined;

  function openCreate() {
    setEditing(null);
    setForm({ title: '', body: '', created_by: 'УК' });
    setAttachFile(null);
    setShowForm(true);
    setDetailId(null);
  }

  useEffect(() => {
    if (createNonce > 0 && canManage) openCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open only on external quick-action bump
  }, [createNonce]);

  function openEdit(row: Announcement) {
    setEditing(row);
    setForm({
      title: row.title ?? '',
      body: row.body ?? '',
      created_by: row.created_by ?? 'УК',
    });
    setAttachFile(null);
    setShowForm(true);
    setDetailId(null);
  }

  async function cleanupFailedAnnouncement(rowId: number, storagePath: string | null) {
    if (storagePath) {
      await supabase.storage.from(ANNOUNCEMENT_ATTACHMENTS_BUCKET).remove([storagePath]);
    }
    await supabase.from('announcements').delete().eq('id', rowId);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    const check = validateAnnouncementInput(form);
    if (!check.ok) {
      onError(t(check.errorKey));
      return;
    }
    if (attachFile) {
      const rejected = privateUploadRejectReason(ANNOUNCEMENT_ATTACHMENTS_BUCKET, attachFile);
      if (rejected === 'size') {
        onError(t('err.uploadSize'));
        return;
      }
      if (rejected === 'type') {
        onError(t('err.uploadType'));
        return;
      }
    }

    setBusy(true);
    try {
      const payload = {
        title: form.title.trim(),
        body: form.body.trim(),
        created_by: form.created_by.trim() || 'УК',
      };
      if (editing) {
        const previousPath = editing.attachment_path?.trim() || null;
        const { error } = await supabase.from('announcements').update(payload).eq('id', editing.id);
        if (error) throw error;
        if (attachFile) {
          const path = announcementAttachmentPath(editing.id, attachFile.name);
          try {
            await uploadPrivateFile(supabase, ANNOUNCEMENT_ATTACHMENTS_BUCKET, path, attachFile);
            const { error: upErr } = await supabase
              .from('announcements')
              .update({
                attachment_path: path,
                attachment_name: attachFile.name,
                attachment_mime: attachFile.type || null,
                attachment_size: attachFile.size,
              })
              .eq('id', editing.id);
            if (upErr) {
              await supabase.storage.from(ANNOUNCEMENT_ATTACHMENTS_BUCKET).remove([path]);
              throw upErr;
            }
            if (previousPath && previousPath !== path) {
              await supabase.storage.from(ANNOUNCEMENT_ATTACHMENTS_BUCKET).remove([previousPath]);
            }
          } catch (attErr) {
            await supabase.storage.from(ANNOUNCEMENT_ATTACHMENTS_BUCKET).remove([path]);
            throw attErr;
          }
        }
      } else {
        const { data: inserted, error } = await supabase
          .from('announcements')
          .insert(payload)
          .select('id')
          .single();
        if (error) throw error;
        const rowId = inserted?.id;
        if (rowId == null) throw new Error('ann_insert_failed');
        if (attachFile) {
          const path = announcementAttachmentPath(rowId, attachFile.name);
          try {
            await uploadPrivateFile(supabase, ANNOUNCEMENT_ATTACHMENTS_BUCKET, path, attachFile);
            const { error: upErr } = await supabase
              .from('announcements')
              .update({
                attachment_path: path,
                attachment_name: attachFile.name,
                attachment_mime: attachFile.type || null,
                attachment_size: attachFile.size,
              })
              .eq('id', rowId);
            if (upErr) {
              await cleanupFailedAnnouncement(rowId, path);
              throw upErr;
            }
          } catch (attErr) {
            await cleanupFailedAnnouncement(rowId, path);
            throw attErr;
          }
        }
      }
      setShowForm(false);
      setEditing(null);
      setForm({ title: '', body: '', created_by: 'УК' });
      setAttachFile(null);
      await onChanged();
    } catch (err: unknown) {
      const uploadMsg = messageForUploadError(err, t('err.uploadType'), t('err.uploadSize'));
      onError(
        uploadMsg ?? toUserFacingMessage(err, t, { fallback: t('admin.annSaveFailed') }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: number) {
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    const ok = await confirm({
      title: t('confirm.deleteAnn'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const row = announcements.find((a) => a.id === id);
      const storagePath = row?.attachment_path?.trim() || null;
      const { error } = await supabase.from('announcements').delete().eq('id', id);
      if (error) throw error;
      if (storagePath) {
        await supabase.storage.from(ANNOUNCEMENT_ATTACHMENTS_BUCKET).remove([storagePath]);
      }
      setDetailId((cur) => (cur === id ? null : cur));
      await onChanged();
    } catch (err: unknown) {
      onError(toUserFacingMessage(err, t, { fallback: t('admin.annDeleteFailed') }));
    } finally {
      setBusy(false);
    }
  }

  async function onSetArchived(id: number, archived: boolean) {
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    if (archived) {
      const ok = await confirm({
        title: t('confirm.archiveAnn'),
        confirmLabel: t('admin.annArchive'),
        cancelLabel: t('common.cancel'),
        tone: 'default',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_set_announcement_archived', {
        p_announcement_id: id,
        p_archived: archived,
      });
      if (error) throw error;
      await onChanged();
    } catch (err: unknown) {
      onError(
        toUserFacingMessage(err, t, {
          fallback: archived ? t('admin.annArchiveFailed') : t('admin.annUnarchiveFailed'),
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  const filterTabs: Array<{ id: ListFilter; label: string }> = [
    { id: 'active', label: t('admin.annFilterActive') },
    { id: 'archived', label: t('admin.annFilterArchived') },
    { id: 'all', label: t('admin.annFilterAll') },
  ];

  return (
    <div className="space-y-4">
      {dialog}
      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setListFilter(tab.id)}
                className={
                  listFilter === tab.id
                    ? 'rounded-lg bg-accent px-2.5 py-1 text-xs font-medium text-white'
                    : 'rounded-lg px-2.5 py-1 text-xs font-medium text-secondary hover:bg-hover'
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          {canManage ? (
            <AdminPrimaryButton type="button" onClick={openCreate} disabled={busy}>
              + {t('admin.annNew')}
            </AdminPrimaryButton>
          ) : null}
        </div>

        {showForm ? (
          <form onSubmit={(e) => void onSubmit(e)} className={adminFormPanelClass}>
            <h3 className="text-sm font-semibold text-foreground">
              {editing ? t('admin.annEdit') : t('admin.annNew')}
            </h3>
            <p className="text-xs text-muted">
              {editing ? t('admin.annEditHint') : t('admin.annPublishHint')}
            </p>
            <input
              className={adminFieldClass}
              placeholder={t('admin.annTitlePh')}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
            <textarea
              className={adminFieldClass}
              placeholder={t('admin.annBodyPh')}
              rows={4}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              required
            />
            <input
              className={adminFieldClass}
              placeholder={t('admin.annFromPh')}
              value={form.created_by}
              onChange={(e) => setForm({ ...form, created_by: e.target.value })}
            />
            <AppFilePicker
              accept={ANN_ATTACH_ACCEPT}
              hint={formatAcceptHint(ANN_ATTACH_ACCEPT, t)}
              label={t('admin.annAttachmentLabel')}
              files={attachFile ? [attachFile] : []}
              onChange={(files) => setAttachFile(files[0] ?? null)}
              disabled={busy}
            />
            <p className="text-xs text-muted">{t('admin.annAttachmentHint')}</p>
            <div className="flex flex-wrap gap-2">
              <AdminPrimaryButton type="submit" disabled={busy}>
                {busy
                  ? t('common.saving')
                  : editing
                    ? t('admin.annSave')
                    : t('admin.annPublish')}
              </AdminPrimaryButton>
              <AdminSecondaryButton
                type="button"
                disabled={busy}
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
              >
                {t('common.cancel')}
              </AdminSecondaryButton>
            </div>
          </form>
        ) : null}

        {filtered.length === 0 ? (
          showForm ? null : (
            <div className="flex flex-col items-start justify-center gap-3 px-2 py-10 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-accent-bg text-accent">
                <Megaphone className="h-6 w-6" aria-hidden strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {listFilter === 'archived'
                    ? t('admin.annEmptyArchivedTitle')
                    : t('admin.annEmptyTitle')}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {listFilter === 'archived'
                    ? t('admin.annEmptyArchivedHint')
                    : t('admin.annEmptyCreateHint')}
                </p>
              </div>
            </div>
          )
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((a) => {
              const status = announcementStatus(a);
              const preview = announcementBodyPreview(a.body);
              const stats = statsById.get(a.id);
              const readLabel = stats
                ? formatAnnouncementReadStats(stats.read_count, stats.audience_count).label
                : null;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setDetailId(a.id)}
                  className="flex w-full flex-col gap-2 rounded-[12px] border border-border bg-surface p-3 text-left transition hover:bg-hover/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 truncate text-sm font-semibold text-foreground">
                      {a.title?.trim() || t('admin.annUntitled')}
                    </div>
                    <StatusBadge
                      label={t(announcementStatusLabelKey(status))}
                      tone={announcementStatusTone(status)}
                    />
                  </div>
                  <div className="text-xs text-muted">
                    {formatOwnerDateTime(a.created_at, locale)}
                  </div>
                  {preview ? (
                    <div className="line-clamp-2 text-xs text-secondary">{preview}</div>
                  ) : null}
                  {readLabel ? (
                    <div className="text-xs font-medium text-secondary">
                      {t('admin.annReadStats', { n: readLabel })}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selected ? (
        <div className={adminModalOverlayClass} onClick={() => setDetailId(null)}>
          <div
            className={`${adminModalPanelClass} max-w-lg`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={adminModalHeaderClass}>
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <StatusBadge
                    label={t(announcementStatusLabelKey(announcementStatus(selected)))}
                    tone={announcementStatusTone(announcementStatus(selected))}
                  />
                  {selectedStats ? (
                    <span className="text-xs text-muted">
                      {t('admin.annReadStats', {
                        n: formatAnnouncementReadStats(
                          selectedStats.read_count,
                          selectedStats.audience_count,
                        ).label,
                      })}
                    </span>
                  ) : null}
                </div>
                <h3 className="text-lg font-semibold text-foreground">
                  {selected.title?.trim() || t('admin.annUntitled')}
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  {selected.created_by
                    ? `${t('admin.annFrom', { name: selected.created_by })} · `
                    : ''}
                  {formatOwnerDateTime(selected.created_at, locale)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailId(null)}
                className={adminBtnSecondaryClass}
              >
                {t('common.close')}
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="whitespace-pre-wrap text-sm text-secondary">{selected.body}</p>
              {selected.attachment_path ? (
                <AnnouncementAttachmentView
                  stored={selected.attachment_path}
                  name={selected.attachment_name}
                  mime={selected.attachment_mime}
                  t={t}
                />
              ) : null}
              {canManage ? (
                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <AdminPrimaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(selected)}
                  >
                    {t('admin.annEdit')}
                  </AdminPrimaryButton>
                  {selected.archived_at ? (
                    <AdminSecondaryButton
                      type="button"
                      disabled={busy}
                      onClick={() => void onSetArchived(selected.id, false)}
                    >
                      {t('admin.annUnarchive')}
                    </AdminSecondaryButton>
                  ) : (
                    <AdminSecondaryButton
                      type="button"
                      disabled={busy}
                      onClick={() => void onSetArchived(selected.id, true)}
                    >
                      {t('admin.annArchive')}
                    </AdminSecondaryButton>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDelete(selected.id)}
                    className={adminBtnDangerClass}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AnnouncementAttachmentView({
  stored,
  name,
  mime,
  t,
}: {
  stored: string;
  name: string | null;
  mime: string | null;
  t: (key: string) => string;
}) {
  const isPdf = (mime ?? '').toLowerCase() === 'application/pdf' || stored.toLowerCase().endsWith('.pdf');
  const label = name?.trim() || t('admin.annAttachmentLabel');
  if (isPdf) {
    return (
      <SignedStorageLink stored={stored} className="text-sm text-accent hover:underline">
        {label} ({t('common.fileFmtPdf')})
      </SignedStorageLink>
    );
  }
  return (
    <div className="space-y-2">
      <SignedStorageImage stored={stored} alt={label} className="max-h-48 w-auto rounded-lg border border-border" />
      <SignedStorageLink stored={stored} className="text-sm text-accent hover:underline">
        {t('admin.annOpen')}
      </SignedStorageLink>
    </div>
  );
}
