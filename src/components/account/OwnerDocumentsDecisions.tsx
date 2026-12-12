'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatIdealPartsPercent } from '@/lib/propertyBook';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import {
  BUILDING_DOCUMENTS_BUCKET,
  BUILDING_DOC_SLOTS,
  currentPublishedDocuments,
  formatAgendaLine,
  isBuildingDocSlotKey,
  isUpcomingMeeting,
  labelBuildingDocSlot,
  labelFileType,
  labelProtocolResult,
  successorMeeting,
  type BuildingDocSlotKey,
  type BuildingDocument,
  type GeneralMeeting,
  type MeetingAgendaItem,
  type MeetingDecision,
  type MeetingFileLink,
} from '@/lib/buildingDocuments';
import { OwnerMeetingLive } from '@/components/account/OwnerMeetingLive';
import { EmptyState, PillTabs, SectionHeader, StatusBadge } from '@/components/account/ownerUi';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { OWNER_MEETING_COLUMNS, labelMeetingWorkflowStatus } from '@/lib/generalMeetingWorkflow';
import { labelLegalState } from '@/lib/meetingCore';
import { toUserFacingMessage } from '@/lib/userFacingError';

type Tab = 'meetings' | 'decisions' | 'documents';

function fmtWhen(meeting: GeneralMeeting, locale: string) {
  const date = formatOwnerDate(meeting.meeting_date, locale);
  const time = meeting.meeting_time ? meeting.meeting_time.slice(0, 5) : null;
  return time ? `${date} · ${time}` : date;
}

export function OwnerDocumentsDecisions({
  supabase,
  meetingsEnabled = true,
  decisionsEnabled,
  documentsEnabled = true,
  mode,
}: {
  supabase: SupabaseClient<Database>;
  meetingsEnabled?: boolean;
  /** Defaults to meetingsEnabled when omitted (legacy combined view). */
  decisionsEnabled?: boolean;
  documentsEnabled?: boolean;
  /** Lock UI to one section (hides top tabs). */
  mode?: 'meetings' | 'decisions' | 'documents';
}) {
  const { t, dateLocale, locale } = useI18n();
  const showMeetings = mode ? mode === 'meetings' : meetingsEnabled;
  const showDecisions = mode
    ? mode === 'decisions'
    : decisionsEnabled ?? meetingsEnabled;
  const showDocuments = mode ? mode === 'documents' : documentsEnabled;
  const initialTab: Tab = showMeetings
    ? 'meetings'
    : showDecisions
      ? 'decisions'
      : 'documents';
  const [tab, setTab] = useState<Tab>(mode ?? initialTab);
  const [meetings, setMeetings] = useState<GeneralMeeting[]>([]);
  const [agenda, setAgenda] = useState<MeetingAgendaItem[]>([]);
  const [decisions, setDecisions] = useState<MeetingDecision[]>([]);
  const [files, setFiles] = useState<MeetingFileLink[]>([]);
  const [docs, setDocs] = useState<BuildingDocument[]>([]);
  const [participants, setParticipants] = useState<import('@/lib/buildingDocuments').MeetingParticipant[]>([]);
  const [votes, setVotes] = useState<import('@/lib/buildingDocuments').MeetingVoteRecord[]>([]);
  const [owned, setOwned] = useState<
    {
      id: number;
      apartment_number: string | number | null;
      ideal_parts_percent?: number | string | null;
      section_code?: string | null;
      block_code?: string | null;
    }[]
  >([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'adopted' | 'rejected'>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [mRes, aRes, dRes, fRes, docRes, pRes, vRes, propRes] = await Promise.all([
      supabase.from('general_meetings').select(OWNER_MEETING_COLUMNS).order('meeting_date', { ascending: false }),
      supabase.from('general_meeting_agenda_items').select('*').order('position', { ascending: true }),
      supabase.from('general_meeting_decisions').select('*').order('created_at', { ascending: false }),
      supabase.from('general_meeting_files').select('*'),
      supabase.from('building_documents').select('*').eq('status', 'published').order('document_date', { ascending: false }),
      supabase.from('general_meeting_participants').select('*'),
      supabase.from('general_meeting_votes').select('*'),
      supabase.from('properties').select('id,apartment_number,ideal_parts_percent,section_code,block_code'),
    ]);
    if (mRes.error) {
      if (isMissingRelation(mRes.error, 'general_meetings')) {
        setMeetings([]);
        setAgenda([]);
        setDecisions([]);
        setFiles([]);
        setDocs([]);
        return;
      }
      setError(toUserFacingMessage(mRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      return;
    }
    setMeetings((mRes.data as GeneralMeeting[]) ?? []);
    if (!aRes.error) setAgenda((aRes.data as MeetingAgendaItem[]) ?? []);
    if (!dRes.error) setDecisions((dRes.data as MeetingDecision[]) ?? []);
    if (!fRes.error) setFiles((fRes.data as MeetingFileLink[]) ?? []);
    if (!docRes.error) setDocs((docRes.data as BuildingDocument[]) ?? []);
    if (!pRes.error) setParticipants((pRes.data as import('@/lib/buildingDocuments').MeetingParticipant[]) ?? []);
    if (!vRes.error) setVotes((vRes.data as import('@/lib/buildingDocuments').MeetingVoteRecord[]) ?? []);
    if (!propRes.error) setOwned(propRes.data ?? []);
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function fileBaseName(doc: BuildingDocument): string {
    const fromDesc = (doc.description ?? '').trim();
    if (fromDesc) return fromDesc;
    const leaf = doc.storage_path.split('/').pop() ?? '';
    return leaf || doc.title || 'document.pdf';
  }

  async function openDocument(doc: BuildingDocument | undefined) {
    if (!doc) {
      setFileError(t('docs.fileUnavailable'));
      return;
    }
    setFileError(null);
    const { data, error: signErr } = await supabase.storage
      .from(BUILDING_DOCUMENTS_BUCKET)
      .createSignedUrl(doc.storage_path, 60);
    if (signErr || !data?.signedUrl) {
      setFileError(t('docs.fileUnavailable'));
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function downloadDocument(doc: BuildingDocument) {
    setFileError(null);
    const { data, error: signErr } = await supabase.storage
      .from(BUILDING_DOCUMENTS_BUCKET)
      .createSignedUrl(doc.storage_path, 60, { download: fileBaseName(doc) });
    if (signErr || !data?.signedUrl) {
      setFileError(t('docs.fileUnavailable'));
      return;
    }
    const a = document.createElement('a');
    a.href = data.signedUrl;
    a.download = fileBaseName(doc);
    a.rel = 'noopener';
    a.click();
  }

  function fileOf(meetingId: string, type: string) {
    const link = files.find((f) => f.meeting_id === meetingId && f.file_type === type);
    if (!link) return undefined;
    return docs.find((d) => d.id === link.document_id) ?? undefined;
  }

  const upcoming = meetings.filter((m) => isUpcomingMeeting(m));
  const past = meetings.filter((m) => !isUpcomingMeeting(m));
  const publishedDocs = currentPublishedDocuments(docs.filter((d) => d.category !== 'meeting_related'));
  const slotPublished = useMemo(() => {
    const map = new Map<BuildingDocSlotKey, BuildingDocument>();
    for (const slot of BUILDING_DOC_SLOTS) {
      const hit = publishedDocs.find((d) => d.title === slot);
      if (hit) map.set(slot, hit);
    }
    return map;
  }, [publishedDocs]);
  const otherPublished = useMemo(
    () => publishedDocs.filter((d) => !isBuildingDocSlotKey(d.title)),
    [publishedDocs],
  );

  const filteredDecisions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return decisions.filter((d) => {
      if (filter === 'adopted' && d.protocol_result !== 'adopted') return false;
      if (filter === 'rejected' && d.protocol_result !== 'rejected') return false;
      if (!q) return true;
      return `${d.title} ${d.decision_text} ${d.decision_number}`.toLowerCase().includes(q);
    });
  }, [decisions, filter, query]);

  const tabs: { id: Tab; label: string }[] = mode
    ? []
    : [
        ...(showMeetings ? [{ id: 'meetings' as const, label: t('docs.tabMeetings') }] : []),
        ...(showDecisions ? [{ id: 'decisions' as const, label: t('docs.tabDecisions') }] : []),
        ...(showDocuments ? [{ id: 'documents' as const, label: t('docs.tabDocuments') }] : []),
      ];

  useEffect(() => {
    if (mode) {
      setTab(mode);
      return;
    }
    const allowed: Tab[] = [];
    if (showMeetings) allowed.push('meetings');
    if (showDecisions) allowed.push('decisions');
    if (showDocuments) allowed.push('documents');
    if (allowed.length > 0 && !allowed.includes(tab)) setTab(allowed[0]);
  }, [mode, showMeetings, showDecisions, showDocuments, tab]);

  function meetingCard(m: GeneralMeeting, upcomingCard: boolean) {
    const items = agenda.filter((a) => a.meeting_id === m.id);
    const adopted = decisions.filter((d) => d.meeting_id === m.id && d.protocol_result === 'adopted');
    const parts = formatIdealPartsPercent(m.represented_ideal_parts_percent, locale);
    const open = openId === m.id;
    const successor = successorMeeting(meetings, m.id);
    const invitation = fileOf(m.id, 'invitation');
    const cancellationNotice = fileOf(m.id, 'cancellation_notice');
    const agendaDocument = fileOf(m.id, 'agenda');
    const minutes = fileOf(m.id, 'minutes');
    const appendix = fileOf(m.id, 'appendix');
    return (
      <article key={m.id} className="rounded-xl border border-border bg-background px-3 py-3">
        <p className="text-sm font-medium text-foreground">{m.title || t('docs.generalMeeting')}</p>
        <p className="mt-0.5 text-sm text-secondary">{fmtWhen(m, dateLocale)}</p>
        {m.location ? <p className="text-xs text-muted">{m.location}</p> : null}
        <p className="mt-1 text-xs text-muted">{labelMeetingWorkflowStatus(m, t, upcomingCard)}</p>
        {m.legal_state ? (
          <p className="mt-0.5 text-[11px] text-secondary">
            {t('docs.mcTitle')}: {labelLegalState(m.legal_state, t)}
          </p>
        ) : null}
        {m.status === 'cancelled' && m.cancellation_reason ? (
          <p className="mt-1 text-xs text-secondary">{t('docs.cancelReason')}: {m.cancellation_reason}</p>
        ) : null}
        {m.status === 'rescheduled' && successor && successor.status !== 'draft' ? (
          <div className="mt-1 text-xs text-secondary">
            <p>{t('docs.wasOn')}: {fmtWhen(m, dateLocale)}</p>
            <p>{t('docs.newDate')}: {fmtWhen(successor, dateLocale)}</p>
            <button type="button" className="mt-1 text-accent hover:underline" onClick={() => setOpenId(successor.id)}>
              {t('docs.reopenSuccessor')}
            </button>
          </div>
        ) : m.status === 'rescheduled' ? (
          <p className="mt-1 text-xs text-secondary">{t('docs.wasOn')}: {fmtWhen(m, dateLocale)}</p>
        ) : null}
        {upcomingCard && items.length > 0 ? (
          <p className="mt-1 text-xs text-secondary">{t('docs.agendaCount', { n: items.length })}</p>
        ) : null}
        {!upcomingCard && parts ? (
          <p className="mt-1 text-xs text-secondary">{t('docs.represented', { n: parts })}</p>
        ) : null}
        {!upcomingCard && adopted.length > 0 ? (
          <p className="mt-0.5 text-xs text-secondary">{t('docs.decisionsCount', { n: adopted.length })}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {upcomingCard ? (
            <>
              {invitation ? (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => void openDocument(invitation)}>
                  {t('docs.invitation')}
                </button>
              ) : null}
              {agendaDocument ? (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => void openDocument(agendaDocument)}>
                  {t('docs.agendaTitle')}
                </button>
              ) : null}
            </>
          ) : m.status === 'cancelled' ? (
            invitation || cancellationNotice ? (
              <button type="button" className="text-xs text-accent hover:underline" onClick={() => void openDocument(invitation ?? cancellationNotice)}>
                {t('docs.invitation')}
              </button>
            ) : null
          ) : (
            <>
              {minutes ? (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => void openDocument(minutes)}>
                  {t('docs.minutes')}
                </button>
              ) : null}
              {showDecisions && !mode ? (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => { setTab('decisions'); }}>
                  {t('docs.tabDecisions')}
                </button>
              ) : null}
              {appendix ? (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => void openDocument(appendix)}>
                  {t('docs.appendices')}
                </button>
              ) : null}
            </>
          )}
          <button type="button" className="text-xs text-accent hover:underline" onClick={() => setOpenId(open ? null : m.id)}>
            {t('docs.details')}
          </button>
        </div>
        {open ? (
          <div className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
            {m.description ? <p className="text-secondary">{m.description}</p> : null}
            {items.length > 0 ? (
              <ol className="space-y-1 pl-0 text-secondary">
                {items.map((item) => (
                  <li key={item.id}>{formatAgendaLine(item.position, item.title)}</li>
                ))}
              </ol>
            ) : null}
            <OwnerMeetingLive
              supabase={supabase}
              meeting={m}
              agenda={agenda}
              participants={participants}
              votes={votes}
              decisions={decisions}
              owned={owned}
              onReload={load}
            />
            {files
              .filter((f) => f.meeting_id === m.id)
              .map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="block text-xs text-accent hover:underline"
                  onClick={() => void openDocument(docs.find((d) => d.id === f.document_id))}
                >
                  {labelFileType(f.file_type, t)}
                  {f.title ? ` · ${f.title}` : ''}
                </button>
              ))}
          </div>
        ) : null}
      </article>
    );
  }

  const docBtnPrimary =
    'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover';
  const docBtnSecondary =
    'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-surface px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg';

  return (
    <div className="space-y-4">
      {mode === 'documents' ? null : (
        <SectionHeader
          title={
            mode === 'meetings'
              ? t('account.navMeetings')
              : mode === 'decisions'
                ? t('account.navDecisions')
                : t('account.docsMenu')
          }
        />
      )}
      {tabs.length > 1 ? <PillTabs items={tabs} value={tab} onChange={setTab} /> : null}
      {error ? <p className="text-sm text-danger">{t('docs.loadFail')}</p> : null}
      {fileError ? <p className="text-sm text-danger">{fileError}</p> : null}

      {tab === 'meetings' ? (
        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
            <h3 className="text-sm font-semibold text-foreground">{t('docs.upcoming')}</h3>
            <div className="mt-3 grid gap-2">
              {upcoming.length === 0 ? <EmptyState title={t('docs.emptyMeetings')} /> : upcoming.map((m) => meetingCard(m, true))}
            </div>
          </section>
          <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
            <h3 className="text-sm font-semibold text-foreground">{t('docs.past')}</h3>
            <div className="mt-3 grid gap-2">
              {past.length === 0 ? <EmptyState title={t('docs.emptyMeetings')} /> : past.map((m) => meetingCard(m, false))}
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'decisions' ? (
        <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
          <PillTabs
            items={[
              { id: 'all', label: t('docs.filterAll') },
              { id: 'adopted', label: t('docs.filterAdopted') },
              { id: 'rejected', label: t('docs.filterRejected') },
            ]}
            value={filter}
            onChange={setFilter}
          />
          <input
            className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            placeholder={t('docs.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="mt-3 grid gap-2">
            {filteredDecisions.length === 0 ? <EmptyState title={t('docs.emptyDecisions')} /> : null}
            {filteredDecisions.map((d) => {
              const meeting = meetings.find((m) => m.id === d.meeting_id);
              const minutes = fileOf(d.meeting_id, 'minutes');
              const open = decisionId === d.id;
              return (
                <article key={d.id} className="rounded-xl border border-border bg-background px-3 py-3">
                  <p className="text-xs text-muted">
                    {t('docs.decisionN', { n: d.decision_number })}
                    {meeting ? ` · ${formatOwnerDate(meeting.meeting_date, dateLocale)}` : ''}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-foreground">{d.title}</p>
                  <p className="mt-0.5 text-xs text-muted">{labelProtocolResult(d.protocol_result, t)}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-secondary">{d.decision_text}</p>
                  <button type="button" className="mt-2 text-xs text-accent hover:underline" onClick={() => setDecisionId(open ? null : d.id)}>
                    {t('docs.details')}
                  </button>
                  {open ? (
                    <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-secondary">
                      <p className="whitespace-pre-wrap text-foreground">{d.decision_text}</p>
                      {meeting ? <p>{meeting.title}</p> : null}
                      {minutes ? (
                        <button
                          type="button"
                          className="text-xs text-accent hover:underline"
                          onClick={() => void openDocument(minutes)}
                        >
                          {t('docs.openMinutes')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {tab === 'documents' ? (
        (() => {
          const slotRows = BUILDING_DOC_SLOTS.flatMap((slot) => {
            const doc = slotPublished.get(slot);
            if (!doc) return [];
            const copy = labelBuildingDocSlot(slot, t);
            return [{ key: slot, title: copy.title, doc }];
          });
          const otherRows = otherPublished.map((d) => ({
            key: `other-${d.id}`,
            title: d.title,
            doc: d,
          }));
          const rows = [...slotRows, ...otherRows];
          if (rows.length === 0) {
            return <EmptyState title={t('docs.emptyDocuments')} />;
          }
          return (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-accent">
                      <FileText className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-left">
                      <p className="text-sm font-semibold text-foreground">{row.title}</p>
                      <StatusBadge label={t('docs.slotStatusPublished')} tone="success" />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                    <button
                      type="button"
                      className={docBtnPrimary}
                      onClick={() => void openDocument(row.doc)}
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      {t('docs.open')}
                    </button>
                    <button
                      type="button"
                      className={docBtnSecondary}
                      onClick={() => void downloadDocument(row.doc)}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      {t('docs.download')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          );
        })()
      ) : null}
    </div>
  );
}
