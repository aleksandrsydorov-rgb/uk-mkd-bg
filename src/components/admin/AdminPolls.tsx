'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BarChart3, ChevronRight, Info } from 'lucide-react';
import type { Database, Json } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { useComplexBranding } from '@/components/ComplexBrandingProvider';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  MAX_POLL_ATTACHMENTS,
  POLL_ATTACHMENT_ACCEPT,
  pollAttachmentFromFile,
  pollDecisionLabel,
  pollLegacyPhotoUrl,
  tallyPoll,
  type Poll,
  type PollAttachment,
  type PollOption,
  type PollVote,
  type PollVoteHistory,
} from '@/lib/polls';
import {
  pollCardSummary,
  pollDecisionTone,
  validatePollCreateInput,
} from '@/lib/pollsUi';
import { PillTabs } from '@/components/account/ownerUi';
import { PollDetails, PollOptionBars } from '@/components/PollPanel';
import { PollAttachmentsView, PollPendingAttachments } from '@/components/PollAttachments';
import { AppFilePicker, formatAcceptHint, formatFileSizeMb } from '@/components/ui/AppFilePicker';
import {
  labelPollCategory,
  labelPollDecision,
  labelPollStatus,
} from '@/i18n/labels';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  MAX_PRIVATE_UPLOAD_BYTES,
  messageForUploadError,
  POLL_IMAGES_BUCKET,
  pollImagePath,
  privateUploadRejectReason,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { AdminModal } from '@/components/admin/AdminModal';
import {
  AdminEmptyState,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  StatusBadge,
  adminBtnDangerClass,
  adminBtnTertiaryClass,
  adminCardClass,
  adminFieldClass,
  adminFormPanelClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { formatPropertyIdentityFromList } from '@/lib/propertyIdentity';
import { downloadHtmlAsPdf } from '@/lib/pdfDownload';
import {
  buildPollPdfVoteRows,
  buildPollResultsPdfHtmlPages,
  pollPdfApartmentLabel,
  pollPdfDecisionCode,
} from '@/lib/pollResultsPdf';
import { AppDateInput } from '@/components/ui/AppDateInput';

type PropertyLite = {
  id: number;
  apartment_number: string;
  section_code?: string | null;
  block_code?: string | null;
  area_sqm?: number | null;
  ideal_parts_percent?: number | null;
};

export function AdminPolls({
  supabase,
  polls,
  pollOptions,
  pollVotes,
  pollVoteHistory,
  properties,
  canManage,
  createNonce = 0,
  onChanged,
  onError,
}: {
  supabase: SupabaseClient<Database>;
  polls: Poll[];
  pollOptions: PollOption[];
  pollVotes: PollVote[];
  pollVoteHistory: PollVoteHistory[];
  properties: PropertyLite[];
  canManage: boolean;
  createNonce?: number;
  onChanged: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const { t, locale } = useI18n();
  const complexBranding = useComplexBranding();
  const [detailId, setDetailId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [listFilter, setListFilter] = useState<'all' | 'open' | 'done'>('all');
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [showHistory, setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pollFiles, setPollFiles] = useState<File[]>([]);
  /** Resume attachment upload for a poll already inserted (no duplicate poll row). */
  const [resumePollId, setResumePollId] = useState<number | null>(null);
  const [savedAttachments, setSavedAttachments] = useState<PollAttachment[]>([]);
  const [pollForm, setPollForm] = useState({
    title: '',
    body: '',
    category: 'опрос' as string,
    categoryPreset: 'опрос' as string,
    voting_starts: new Date().toISOString().slice(0, 10),
    deadline: '',
    budget_eur: '',
    created_by: t('common.uk'),
    options: [t('form.yes'), t('form.no')],
  });

  const idealProps = useMemo(
    () =>
      properties.map((p) => ({
        id: p.id,
        ideal_parts_percent: p.ideal_parts_percent ?? null,
      })),
    [properties],
  );

  const filteredPolls = useMemo(() => {
    const rows = polls.filter((poll) => {
      if (listFilter === 'open') return poll.status === 'открыт';
      if (listFilter === 'done') return poll.status !== 'открыт';
      return true;
    });
    return [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }, [polls, listFilter]);

  const selected = polls.find((p) => p.id === detailId) ?? null;
  const detailOptions = selected
    ? pollOptions.filter((o) => o.poll_id === selected.id).sort((a, b) => a.sort_order - b.sort_order)
    : [];
  const detailVotes = selected ? pollVotes.filter((v) => v.poll_id === selected.id) : [];
  const detailHistory = selected ? pollVoteHistory.filter((h) => h.poll_id === selected.id) : [];
  const detailDecision = selected
    ? pollDecisionLabel(selected, tallyPoll(detailOptions, detailVotes, idealProps).accepted)
    : 'идёт';

  function formatPollPeriod(poll: Poll) {
    const start = formatOwnerDate(poll.voting_starts, locale);
    const end = formatOwnerDate(poll.deadline, locale);
    if (start !== '—' && end !== '—') {
      // Compact range: DD.MM–DD.MM.YYYY when same year pattern from formatOwnerDate.
      const startShort = start.length >= 10 ? start.slice(0, 5) : start;
      return `${startShort}–${end}`;
    }
    if (start !== '—') return start;
    if (end !== '—') return end;
    return '—';
  }

  async function exportPollPdf(poll: Poll) {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const options = pollOptions
        .filter((o) => o.poll_id === poll.id)
        .sort((a, b) => a.sort_order - b.sort_order);
      const votes = pollVotes.filter((v) => v.poll_id === poll.id);
      const props = properties.map((p) => ({
        id: p.id,
        apartment_number: p.apartment_number,
        section_code: p.section_code,
        block_code: p.block_code,
        ideal_parts_percent: p.ideal_parts_percent,
      }));
      const decisionCode = pollPdfDecisionCode(poll, options, votes, props);
      const voteRows = buildPollPdfVoteRows({
        votes,
        options,
        properties: props,
        formatApartment: (propertyId) => pollPdfApartmentLabel(props, propertyId, t),
        formatWhen: (iso) => formatOwnerDateTime(iso, locale),
      });
      const htmlChunks = await buildPollResultsPdfHtmlPages({
        options,
        votes,
        properties: props,
        decisionLabel: labelPollDecision(decisionCode, t),
        voteRows,
        labels: {
          building: complexBranding.complexName.trim() || t('admin.pdfBuilding'),
          title: poll.title?.trim() || t('admin.polls'),
          generated: `${t('admin.pdfGenerated')}: ${formatOwnerDateTime(new Date().toISOString(), locale)}`,
          period: formatPollPeriod(poll),
          status: labelPollStatus(poll.status, t),
          decision: t('admin.pollPdfDecision'),
          resultsTitle: t('admin.pollPdfResults'),
          votesTitle: t('admin.pollPdfVotes'),
          colApartment: t('admin.aptLabel'),
          colVote: t('admin.pollVote'),
          colWeight: t('admin.pollWeight'),
          colWhen: t('admin.pollWhen'),
          optionApts: (n) => t('admin.pollPdfOptionApts', { n: String(n) }),
          emptyVotes: t('admin.pollPdfEmptyVotes'),
          pageOf: (page, total) =>
            t('admin.pollPdfPage', { page: String(page), total: String(total) }),
          snapshotHint: t('admin.pollPdfSnapshotHint'),
        },
      });
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadHtmlAsPdf(`opros-${poll.id}-${stamp}.pdf`, htmlChunks[0] ?? '', {
        htmlChunks,
      });
    } catch (e: unknown) {
      onError(toUserFacingMessage(e, t, { fallback: t('admin.pollExportPdfFailed') }));
    } finally {
      setPdfBusy(false);
    }
  }

  function openCreate() {
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    setPollForm({
      title: '',
      body: '',
      category: 'опрос',
      categoryPreset: 'опрос',
      voting_starts: new Date().toISOString().slice(0, 10),
      deadline: '',
      budget_eur: '',
      created_by: t('common.uk'),
      options: [t('form.yes'), t('form.no')],
    });
    setPollFiles([]);
    setResumePollId(null);
    setSavedAttachments([]);
    setDetailId(null);
    setShowForm(true);
  }

  function closeCreateForm() {
    // Cancel does not delete an already-created poll or its saved attachments.
    setShowForm(false);
    setPollFiles([]);
    setResumePollId(null);
    setSavedAttachments([]);
  }

  useEffect(() => {
    if (createNonce > 0 && canManage) openCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open only on external quick-action bump
  }, [createNonce]);

  async function persistPollAttachments(
    pollId: number,
    prior: PollAttachment[],
    files: File[],
  ): Promise<{ saved: PollAttachment[]; failedNames: string[] }> {
    const saved = [...prior];
    const failedNames: string[] = [];
    for (const file of files) {
      const rejected = privateUploadRejectReason(POLL_IMAGES_BUCKET, file);
      if (rejected) {
        failedNames.push(file.name);
        continue;
      }
      if (saved.length >= MAX_POLL_ATTACHMENTS) {
        failedNames.push(file.name);
        continue;
      }
      try {
        const filePath = pollImagePath(pollId, file.name);
        const storedPath = await uploadPrivateFile(
          supabase,
          POLL_IMAGES_BUCKET,
          filePath,
          file,
        );
        saved.push(pollAttachmentFromFile(file, storedPath));
      } catch {
        failedNames.push(file.name);
      }
    }
    const { error: attErr } = await supabase
      .from('polls')
      .update({
        attachments: saved as unknown as Json,
        photo_url: pollLegacyPhotoUrl(saved),
      })
      .eq('id', pollId);
    if (attErr) throw attErr;
    return { saved, failedNames };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    const check = validatePollCreateInput(pollForm);
    if (!check.ok) {
      onError(t(check.errorKey));
      return;
    }
    const category =
      pollForm.categoryPreset === '__custom__'
        ? pollForm.category.trim()
        : pollForm.categoryPreset;
    if (!category) {
      onError(t('admin.pollErrCategoryCustom'));
      return;
    }
    if (savedAttachments.length + pollFiles.length > MAX_POLL_ATTACHMENTS) {
      onError(t('admin.pollAttachmentsTooMany', { n: String(MAX_POLL_ATTACHMENTS) }));
      return;
    }
    for (const file of pollFiles) {
      const rejected = privateUploadRejectReason(POLL_IMAGES_BUCKET, file);
      if (rejected === 'size') {
        onError(t('err.uploadSize'));
        return;
      }
      if (rejected === 'type') {
        onError(t('err.uploadType'));
        return;
      }
    }

    const title = pollForm.title.trim();
    const options = pollForm.options.map((o) => o.trim()).filter(Boolean);
    setBusy(true);
    try {
      let pollId = resumePollId;
      if (pollId == null) {
        const { data, error } = await supabase
          .from('polls')
          .insert({
            title,
            body: pollForm.body.trim() || null,
            category,
            status: 'открыт',
            result: 'идёт',
            voting_starts: pollForm.voting_starts || null,
            deadline: pollForm.deadline || null,
            budget_eur: pollForm.budget_eur ? Number(pollForm.budget_eur) : null,
            created_by: pollForm.created_by.trim() || 'УК',
            attachments: [] as unknown as Json,
          })
          .select('id')
          .single();
        if (error) throw error;
        pollId = data.id as number;
        const { error: optErr } = await supabase.from('poll_options').insert(
          options.map((label, i) => ({ poll_id: pollId!, label, sort_order: i })),
        );
        if (optErr) throw optErr;
        setResumePollId(pollId);
      }

      const pending = [...pollFiles];
      const { saved, failedNames } = await persistPollAttachments(
        pollId,
        savedAttachments,
        pending,
      );
      setSavedAttachments(saved);
      setPollFiles([]);

      if (failedNames.length > 0) {
        setResumePollId(pollId);
        onError(
          t('admin.pollAttachmentsPartialFail', {
            ok: String(saved.length),
            fail: String(failedNames.length),
            names: failedNames.slice(0, 3).join(', '),
          }),
        );
        await onChanged();
        return;
      }

      setShowForm(false);
      setResumePollId(null);
      setSavedAttachments([]);
      setPollFiles([]);
      await onChanged();
    } catch (err: unknown) {
      onError(
        messageForUploadError(err, t('err.uploadType'), t('err.uploadSize')) ??
          toUserFacingMessage(err, t, { fallback: t('admin.pollSaveFailed') }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onToggle(poll: Poll) {
    if (!canManage) {
      onError(t('admin.errNoAccess'));
      return;
    }
    const closing = poll.status === 'открыт';
    if (closing) {
      const ok = await confirm({
        title: t('admin.pollCloseConfirmTitle'),
        description: t('admin.pollCloseConfirmBody'),
        confirmLabel: t('admin.pollClose'),
        cancelLabel: t('common.cancel'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('set_poll_lifecycle', {
        p_poll_id: poll.id,
        p_close: closing,
      });
      if (error) throw error;
      await onChanged();
    } catch (err: unknown) {
      onError(toUserFacingMessage(err, t, { fallback: t('admin.pollToggleFailed') }));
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
      title: t('confirm.deletePoll'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('polls').delete().eq('id', id);
      if (error) throw error;
      setDetailId((cur) => (cur === id ? null : cur));
      await onChanged();
    } catch (err: unknown) {
      onError(toUserFacingMessage(err, t, { fallback: t('admin.pollDeleteFailed') }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {dialog}

      <section className={`${adminCardClass} space-y-3 p-3 md:p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PillTabs
            aria-label={t('admin.polls')}
            value={listFilter}
            onChange={setListFilter}
            items={[
              { id: 'all' as const, label: t('admin.pollFilterAll'), count: polls.length },
              {
                id: 'open' as const,
                label: t('admin.pollFilterOpen'),
                count: polls.filter((p) => p.status === 'открыт').length,
              },
              {
                id: 'done' as const,
                label: t('admin.pollFilterDone'),
                count: polls.filter((p) => p.status !== 'открыт').length,
              },
            ]}
          />
          {canManage ? (
            <AdminPrimaryButton type="button" onClick={openCreate} disabled={busy}>
              + {t('admin.pollFormTitle')}
            </AdminPrimaryButton>
          ) : null}
        </div>
        <p className="flex items-start gap-2 text-xs text-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden strokeWidth={1.75} />
          <span>{t('account.pollsNotMeeting')}</span>
        </p>

      {showForm ? (
        <form onSubmit={(e) => void onSubmit(e)} className={adminFormPanelClass}>
          <h3 className="text-sm font-semibold text-foreground">{t('admin.pollFormTitle')}</h3>
          <label className="grid gap-1 text-sm text-secondary">
            <span>{t('admin.pollTopicLabel')}</span>
            <input
              className={adminFieldClass}
              placeholder={t('admin.pollWhatPh')}
              value={pollForm.title}
              onChange={(e) => setPollForm({ ...pollForm, title: e.target.value })}
              required
              autoFocus
            />
          </label>
          <label className="grid gap-1 text-sm text-secondary">
            <span>{t('admin.pollCategoryLabel')}</span>
            <select
              className={adminFieldClass}
              value={pollForm.categoryPreset}
              onChange={(e) => {
                const next = e.target.value;
                setPollForm({
                  ...pollForm,
                  categoryPreset: next,
                  category:
                    next === '__custom__'
                      ? pollForm.categoryPreset === '__custom__'
                        ? pollForm.category
                        : ''
                      : next,
                });
              }}
            >
              <option value="опрос">{labelPollCategory('опрос', t)}</option>
              <option value="ремонт">{labelPollCategory('ремонт', t)}</option>
              <option value="покупка">{labelPollCategory('покупка', t)}</option>
              <option value="__custom__">{t('admin.pollCategoryCustom')}</option>
            </select>
          </label>
          {pollForm.categoryPreset === '__custom__' ? (
            <label className="grid gap-1 text-sm text-secondary">
              <span>{t('admin.pollCategoryCustom')}</span>
              <input
                className={adminFieldClass}
                placeholder={t('admin.pollCategoryCustomPh')}
                value={pollForm.category}
                onChange={(e) => setPollForm({ ...pollForm, category: e.target.value })}
                required
              />
            </label>
          ) : null}
          <textarea
            className={adminFieldClass}
            placeholder={t('admin.pollBodyPh')}
            rows={3}
            value={pollForm.body}
            onChange={(e) => setPollForm({ ...pollForm, body: e.target.value })}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-secondary">{t('admin.pollStarts')}</label>
              <AppDateInput className={adminFieldClass}
                value={pollForm.voting_starts}
                onChange={(iso) => setPollForm({ ...pollForm, voting_starts: iso })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-secondary">{t('admin.pollEnds')}</label>
              <AppDateInput className={adminFieldClass}
                value={pollForm.deadline}
                onChange={(iso) => setPollForm({ ...pollForm, deadline: iso })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-secondary">{t('admin.pollBudget')}</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className={adminFieldClass}
                placeholder="0.00"
                value={pollForm.budget_eur}
                onChange={(e) => setPollForm({ ...pollForm, budget_eur: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <AppFilePicker
              label={t('admin.pollAttachments')}
              accept={POLL_ATTACHMENT_ACCEPT}
              multiple
              resetInputAfterChange
              disabled={busy || savedAttachments.length + pollFiles.length >= MAX_POLL_ATTACHMENTS}
              hint={t('admin.pollAttachmentsHint', {
                formats: formatAcceptHint(POLL_ATTACHMENT_ACCEPT),
                size: formatFileSizeMb(MAX_PRIVATE_UPLOAD_BYTES),
                n: String(MAX_POLL_ATTACHMENTS),
              })}
              onChange={(picked) => {
                const room = MAX_POLL_ATTACHMENTS - savedAttachments.length - pollFiles.length;
                if (room <= 0) return;
                const added = picked.slice(0, room);
                if (added.length) setPollFiles((prev) => [...prev, ...added]);
              }}
            />
            {savedAttachments.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs text-secondary">{t('admin.pollAttachmentsSaved')}</p>
                <PollAttachmentsView attachments={savedAttachments} />
              </div>
            ) : null}
            <PollPendingAttachments
              files={pollFiles}
              disabled={busy}
              onRemove={(index) =>
                setPollFiles((prev) => prev.filter((_, i) => i !== index))
              }
            />
          </div>
          <div className="space-y-2">
            <div className="text-xs text-secondary">{t('admin.pollOptions')}</div>
            {pollForm.options.map((opt, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className={adminFieldClass}
                  value={opt}
                  onChange={(e) => {
                    const next = [...pollForm.options];
                    next[i] = e.target.value;
                    setPollForm({ ...pollForm, options: next });
                  }}
                  required
                />
                {pollForm.options.length > 2 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setPollForm({
                        ...pollForm,
                        options: pollForm.options.filter((_, idx) => idx !== i),
                      })
                    }
                    className="rounded px-2 text-xs text-danger bg-danger-bg"
                  >
                    ✕
                  </button>
                ) : null}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setPollForm({ ...pollForm, options: [...pollForm.options, ''] })}
              className={adminBtnTertiaryClass}
            >
              + {t('admin.pollAddOption')}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy
                ? t('common.saving')
                : resumePollId != null
                  ? t('admin.pollAttachmentsRetry')
                  : t('admin.pollPublish')}
            </AdminPrimaryButton>
            <AdminSecondaryButton
              type="button"
              disabled={busy}
              onClick={closeCreateForm}
            >
              {t('common.cancel')}
            </AdminSecondaryButton>
          </div>
        </form>
      ) : null}

      {showForm ? null : filteredPolls.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-2 py-6 text-center">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-accent-bg text-accent">
            <BarChart3 className="h-5 w-5" aria-hidden strokeWidth={1.75} />
          </span>
          <p className="text-sm font-semibold text-foreground">{t('admin.pollEmptyTitle')}</p>
          {polls.length === 0 ? (
            <p className="max-w-md text-xs text-muted">{t('admin.pollEmptyCreateHint')}</p>
          ) : null}
        </div>
      ) : (
        <div className="-mx-3 overflow-x-auto md:-mx-4">
          <table className="w-full min-w-[640px] border-t border-border text-sm">
            <thead>
              <tr className={adminTableHeadRowClass}>
                <th className={`${adminTableCellClass} text-left`}>{t('admin.pollColPoll')}</th>
                <th className={`${adminTableCellClass} text-left`}>{t('admin.pollColPeriod')}</th>
                <th className={`${adminTableCellClass} text-right`}>{t('admin.pollColVotes')}</th>
                <th className={`${adminTableCellClass} text-left`}>{t('admin.pollColLeader')}</th>
                <th className={`${adminTableCellClass} text-left`}>{t('admin.pollColStatusResult')}</th>
                <th className={`${adminTableCellClass} w-8`} aria-hidden />
              </tr>
            </thead>
            <tbody>
              {filteredPolls.map((poll) => {
                const summary = pollCardSummary(poll, pollOptions, pollVotes, idealProps);
                return (
                  <tr
                    key={poll.id}
                    className={`${adminTableRowClass} cursor-pointer`}
                    onClick={() => {
                      setShowHistory(false);
                      setDetailId(poll.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setShowHistory(false);
                        setDetailId(poll.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`${t('admin.pollOpenRow')}: ${poll.title}`}
                  >
                    <td className={`${adminTableCellClass} min-w-[14rem] w-[36%] align-top`}>
                      <div className="whitespace-normal break-words font-medium leading-snug text-foreground">
                        {poll.title}
                      </div>
                      <div className="mt-0.5 text-xs text-muted">{t('admin.pollThresholdHint')}</div>
                    </td>
                    <td className={`${adminTableCellClass} whitespace-nowrap align-top text-secondary`}>
                      {formatPollPeriod(poll)}
                    </td>
                    <td className={`${adminTableCellClass} text-right tabular-nums align-top`}>
                      {summary.voteCount}
                    </td>
                    <td className={`${adminTableCellClass} min-w-[7rem] align-top`}>
                      {summary.leadingLabel ? (
                        <span className="whitespace-normal break-words text-secondary">
                          {summary.leadingLabel}
                          {summary.leadingPct != null
                            ? ` · ${summary.leadingPct.toFixed(1)}%`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className={`${adminTableCellClass} align-top`}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          label={
                            summary.statusOpen
                              ? t('admin.pollStatusOpen')
                              : t('admin.pollStatusClosed')
                          }
                          tone={summary.statusOpen ? 'info' : 'neutral'}
                        />
                        {summary.finalResult ? (
                          <StatusBadge
                            label={
                              summary.finalResult === 'принято'
                                ? t('admin.pollResultAccepted')
                                : t('admin.pollResultRejected')
                            }
                            tone={pollDecisionTone(summary.finalResult)}
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className={`${adminTableCellClass} align-middle text-muted`}>
                      <ChevronRight className="h-4 w-4" aria-hidden strokeWidth={1.75} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </section>

      <AdminModal
        open={Boolean(selected)}
        size="workplace"
        entityKey={selected?.id}
        title={selected?.title ?? t('admin.polls')}
        closeLabel={t('common.close')}
        onClose={() => setDetailId(null)}
        onRequestClose={() => setDetailId(null)}
        titleMeta={
          selected ? (
            <>
              <StatusBadge label={labelPollCategory(selected.category, t)} />
              <StatusBadge
                label={labelPollStatus(selected.status, t)}
                tone={selected.status === 'открыт' ? 'info' : 'neutral'}
              />
              <StatusBadge
                label={labelPollDecision(detailDecision, t)}
                tone={pollDecisionTone(detailDecision)}
              />
              <span>
                {formatOwnerDate(selected.voting_starts, locale)} –{' '}
                {formatOwnerDate(selected.deadline, locale)}
              </span>
            </>
          ) : null
        }
        footer={
          selected && canManage ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDelete(selected.id)}
              className={adminBtnDangerClass}
            >
              {t('common.delete')}
            </button>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            <PollDetails
              poll={selected}
              options={detailOptions}
              votes={detailVotes}
              properties={idealProps}
            />
            <PollOptionBars
              poll={selected}
              options={detailOptions}
              votes={detailVotes}
              properties={idealProps}
              alwaysShowStats
            />
            <div className="flex flex-wrap gap-2">
              {canManage ? (
                <AdminSecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => void onToggle(selected)}
                >
                  {selected.status === 'открыт' ? t('admin.pollClose') : t('admin.pollReopen')}
                </AdminSecondaryButton>
              ) : null}
              <AdminSecondaryButton
                type="button"
                disabled={pdfBusy}
                onClick={() => void exportPollPdf(selected)}
              >
                {pdfBusy ? t('admin.pollExportPdfBusy') : t('admin.pollExportPdf')}
              </AdminSecondaryButton>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className={adminBtnTertiaryClass}
              >
                {showHistory
                  ? t('admin.pollHideHistory')
                  : t('admin.pollHistory', { n: detailHistory.length })}
              </button>
            </div>
            {showHistory ? (
              detailHistory.length === 0 ? (
                <AdminEmptyState title={t('admin.pollNoHistory')} />
              ) : (
                <AdminTableShell>
                  <table className="w-full min-w-[520px] text-xs">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.pollWhen')}</th>
                        <th className={adminTableCellClass}>{t('admin.aptLabel')}</th>
                        <th className={adminTableCellClass}>{t('admin.pollVote')}</th>
                        <th className={`${adminTableCellClass} text-right`}>
                          {t('admin.pollWeight')}
                        </th>
                        <th className={adminTableCellClass}>{t('admin.pollExclusion')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailHistory.map((h) => {
                        const weight = Number(h.weight ?? 0);
                        const excluded = Boolean(h.exclusion_reason) || weight <= 0;
                        const exclusionKey =
                          h.exclusion_reason === 'missing_ownership_share'
                            ? 'admin.pollExclusionShare'
                            : h.exclusion_reason === 'zero_vote_weight'
                              ? 'admin.pollExclusionZero'
                              : excluded
                                ? 'admin.pollExclusionIdeal'
                                : null;
                        return (
                        <tr key={h.id} className={adminTableRowClass}>
                          <td className={adminTableCellClass}>
                            {formatOwnerDateTime(h.created_at, locale)}
                          </td>
                          <td className={`${adminTableCellClass} min-w-0 max-w-[16rem] whitespace-normal break-words`}>
                            {formatPropertyIdentityFromList(properties, h.property_id, t)}
                          </td>
                          <td className={adminTableCellClass}>
                            {detailOptions.find((o) => o.id === h.option_id)?.label ?? h.option_id}
                          </td>
                          <td className={`${adminTableCellClass} text-right tabular-nums`}>
                            {excluded ? '0%' : `${weight.toFixed(2)}%`}
                          </td>
                          <td className={`${adminTableCellClass} text-secondary`}>
                            {exclusionKey ? t(exclusionKey) : '—'}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AdminTableShell>
              )
            ) : null}
          </div>
        ) : null}
      </AdminModal>
    </div>
  );
}
