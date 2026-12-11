'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FileText, X } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { legalAdminCall } from '@/lib/portalLegal/adminClient';
import {
  ensureLegalWorkingTranslations,
  fillLegalDraftFromTemplates,
} from '@/lib/portalLegal/firstRunPack';
import { isFirstRunLegalKind } from '@/lib/portalLegal/firstRunTemplates';
import { LegalBody } from '@/components/legal/LegalBody';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { AppDateInput } from '@/components/ui/AppDateInput';
import {
  AdminInlineAlert,
  AdminTableShell,
  adminBtnDangerClass,
  adminBtnPrimaryClass,
  adminBtnSecondaryClass,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import type { Translate } from '@/i18n/translate';

type RevisionRow = {
  id: string;
  revision_number: number;
  status: 'draft' | 'published' | 'superseded';
  test_edition: boolean;
  published_at: string | null;
  effective_on: string | null;
  acceptance_required: boolean;
  offer_acknowledgement: boolean;
  approval_act_ref: string | null;
  approval_act_date: string | null;
  title: string | null;
  visitor_current: boolean;
  owner_obligation: boolean;
  scheduled: boolean;
};

type KindBlock = {
  document_kind: string;
  visitor_revision_id: string | null;
  obligation_revision_id: string | null;
  revisions: RevisionRow[];
};

type Catalog = { today: string; kinds: KindBlock[] };

type TextRow = {
  id: string;
  locale: 'bg' | 'ru' | 'en';
  title: string;
  body: string;
  body_sha256: string;
  is_original: boolean;
};

type AttachmentRow = {
  id: string;
  file_name: string;
  content_type: string;
  public_access: boolean;
  content_sha256: string | null;
};

type AuditRow = {
  action: string;
  actor_email: string | null;
  actor_role: string;
  created_at: string;
  detail: Record<string, unknown>;
};

type RevisionDetail = RevisionRow & {
  document_kind: string;
  texts: TextRow[];
  attachments: AttachmentRow[];
  audit: AuditRow[];
};

type AckRow = {
  acknowledgement_id: string;
  owner_email: string | null;
  apartments: string[];
  action: string;
  revision_id: string;
  revision_number: number;
  document_kind: string;
  ui_locale: string;
  document_locale: string;
  statement_text: string;
  body_sha256: string;
  confirmed_at: string;
};

type CoverageRow = {
  email: string | null;
  name: string | null;
  apartments: string[];
  accepted: boolean;
  confirmed_at: string | null;
  document_locale: string | null;
};

/** Full kind set from product code; display order follows the approved workplace mockup. */
const KINDS = ['portal_terms', 'privacy', 'cookies', 'house_rules', 'operator_contacts'] as const;
const KIND_TAB_ORDER = ['cookies', 'house_rules', 'operator_contacts', 'portal_terms', 'privacy'] as const;
const LOCALES = ['bg', 'ru', 'en'] as const;
/** Extra tab in the same panel as document kinds (acknowledgement history). */
const REGISTRY_TAB = 'registry';

function kindKey(kind: string) {
  if (kind === 'portal_terms') return 'legal.admin.kindTerms';
  if (kind === 'privacy') return 'legal.admin.kindPrivacy';
  if (kind === 'cookies') return 'legal.admin.kindCookies';
  if (kind === 'house_rules') return 'legal.admin.kindRules';
  return 'legal.admin.kindOperator';
}

export function AdminLegalDocuments({ supabase }: { supabase: SupabaseClient }) {
  const { t } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [panel, setPanel] = useState<string>(KIND_TAB_ORDER[0]);
  const selectedKind = panel === REGISTRY_TAB ? KIND_TAB_ORDER[0] : panel;
  const showRegistry = panel === REGISTRY_TAB;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'success' | 'danger'>('success');
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<RevisionDetail | null>(null);
  const [locale, setLocale] = useState<(typeof LOCALES)[number]>('bg');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [effective, setEffective] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState('');
  const [filterRevision, setFilterRevision] = useState('');
  const [filterAction, setFilterAction] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [acks, setAcks] = useState<AckRow[]>([]);
  const [coverage, setCoverage] = useState<CoverageRow[]>([]);
  const [obligationId, setObligationId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AckRow | null>(null);

  const showNotice = useCallback((text: string, tone: 'success' | 'danger') => {
    setNotice(text);
    setNoticeTone(tone);
  }, []);

  const explain = useCallback(
    (message: string) => {
      if (message.includes('portal_legal_approval_required')) return t('legal.admin.approvalRequired');
      if (message.includes('portal_legal_not_draft')) return t('legal.admin.notDraft');
      if (message.includes('portal_legal_not_found')) return t('legal.admin.notFound');
      if (
        message.includes('portal_legal_admin_delete_draft') ||
        message.includes('PGRST202') ||
        message.includes('Could not find the function')
      ) {
        return t('legal.admin.deleteUnavailable');
      }
      if (message.includes('portal_legal_forbidden') || message.includes('42501')) {
        return t('legal.admin.forbidden');
      }
      return t('legal.admin.failed');
    },
    [t],
  );

  const loadCatalog = useCallback(async () => {
    const result = await legalAdminCall(supabase, 'portal_legal_admin_catalog', {});
    if (!result.ok) {
      showNotice(explain(result.message), 'danger');
      return;
    }
    const data = result.data as Catalog;
    setCatalog(data);
    setEffective((current) => current || data.today);
    setPanel((current) => {
      if (current === REGISTRY_TAB) return current;
      if (data.kinds.some((k) => k.document_kind === current)) return current;
      const ordered = KIND_TAB_ORDER.find((id) => data.kinds.some((k) => k.document_kind === id));
      return ordered ?? data.kinds[0]?.document_kind ?? current;
    });
  }, [explain, showNotice, supabase]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!detail) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !publishOpen) setDetail(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail, publishOpen]);

  function openText(next: RevisionDetail, nextLocale: (typeof LOCALES)[number]) {
    const row = next.texts.find((item) => item.locale === nextLocale);
    setLocale(nextLocale);
    setTitle(row?.title ?? '');
    setBody(row?.body ?? '');
  }

  async function openRevision(id: string) {
    setBusy(true);
    setNotice('');
    let result = await legalAdminCall(supabase, 'portal_legal_admin_revision', { p_revision_id: id });
    if (!result.ok || !result.data) {
      setBusy(false);
      showNotice(explain(result.ok ? 'portal_legal_not_found' : result.message), 'danger');
      return;
    }
    let next = result.data as RevisionDetail;
    // Drafts: merge operator contacts / seed missing locales from pack templates.
    if (next.status === 'draft' && isFirstRunLegalKind(next.document_kind)) {
      const filled = await fillLegalDraftFromTemplates(supabase, id);
      if (filled.ok) {
        result = await legalAdminCall(supabase, 'portal_legal_admin_revision', { p_revision_id: id });
        if (result.ok && result.data) next = result.data as RevisionDetail;
      }
    }
    setBusy(false);
    setDetail(next);
    setPanel(next.document_kind);
    openText(next, 'bg');
  }

  async function createDraft(kind: string, fromId: string | null) {
    setBusy(true);
    setNotice('');
    const result = await legalAdminCall(supabase, 'portal_legal_admin_create_draft', {
      p_kind: kind,
      p_effective: effective,
      p_from_revision: fromId,
    });
    if (!result.ok) {
      setBusy(false);
      showNotice(explain(result.message), 'danger');
      return;
    }
    const draftId = String(result.data);
    // Empty draft: seed BG/RU/EN from the go-live pack (same as cookies).
    if (!fromId && isFirstRunLegalKind(kind)) {
      const filled = await fillLegalDraftFromTemplates(supabase, draftId);
      if (!filled.ok) {
        setBusy(false);
        showNotice(explain(filled.message), 'danger');
        await loadCatalog();
        await openRevision(draftId);
        return;
      }
    }
    setBusy(false);
    await loadCatalog();
    await openRevision(draftId);
    showNotice(t('legal.admin.saved'), 'success');
  }

  async function saveText() {
    if (!detail) return;
    setBusy(true);
    const result = await legalAdminCall(supabase, 'portal_legal_admin_save_text', {
      p_revision_id: detail.id,
      p_locale: locale,
      p_title: title,
      p_body: body,
    });
    setBusy(false);
    if (!result.ok) {
      showNotice(explain(result.message), 'danger');
      return;
    }
    await openRevision(detail.id);
    showNotice(t('legal.admin.saved'), 'success');
  }

  async function publish() {
    if (!detail) return;
    setBusy(true);
    if (isFirstRunLegalKind(detail.document_kind)) {
      const translations = await ensureLegalWorkingTranslations(supabase, detail.id);
      if (!translations.ok) {
        setBusy(false);
        showNotice(explain(translations.message), 'danger');
        return;
      }
    }
    const result = await legalAdminCall(supabase, 'portal_legal_admin_publish', {
      p_revision_id: detail.id,
      // Locked by kind: terms always require accept; privacy always offers ack.
      p_acceptance_required: detail.document_kind === 'portal_terms',
      p_offer_acknowledgement: detail.document_kind === 'privacy',
      p_approval_ref: null,
      p_approval_date: null,
    });
    setBusy(false);
    if (!result.ok) {
      showNotice(explain(result.message), 'danger');
      return;
    }
    setPublishOpen(false);
    await loadCatalog();
    await openRevision(detail.id);
    showNotice(t('legal.admin.publishedOk'), 'success');
  }

  async function deleteDraft() {
    if (!detail || detail.status !== 'draft') return;
    const ok = await confirm({
      title: t('legal.admin.deleteDraftTitle'),
      description: t('legal.admin.deleteDraftConfirm'),
      confirmLabel: t('legal.admin.deleteDraft'),
      cancelLabel: t('legal.admin.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setNotice('');
    const result = await legalAdminCall(supabase, 'portal_legal_admin_delete_draft', {
      p_revision_id: detail.id,
    });
    setBusy(false);
    if (!result.ok) {
      showNotice(explain(result.message), 'danger');
      return;
    }
    setDetail(null);
    await loadCatalog();
    showNotice(t('legal.admin.deletedOk'), 'success');
  }

  const exportHref = useMemo(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (filterKind) params.set('kind', filterKind);
    if (filterRevision) params.set('revision', filterRevision);
    if (filterAction) params.set('action', filterAction);
    if (filterFrom) params.set('from', filterFrom);
    if (filterTo) params.set('to', filterTo);
    return `/api/admin/legal-export?${params.toString()}`;
  }, [filterAction, filterFrom, filterKind, filterRevision, filterTo, query]);

  async function loadRegistry() {
    setBusy(true);
    setNotice('');
    const [list, cover] = await Promise.all([
      legalAdminCall(supabase, 'portal_legal_admin_acknowledgements', {
        p_query: query,
        p_kind: filterKind || null,
        p_revision_id: filterRevision || null,
        p_action: filterAction || null,
        p_from: filterFrom || null,
        p_to: filterTo || null,
      }),
      legalAdminCall(supabase, 'portal_legal_admin_terms_coverage', { p_query: query }),
    ]);
    setBusy(false);
    if (!list.ok || !cover.ok) {
      showNotice(
        explain(!list.ok ? list.message : !cover.ok ? cover.message : 'portal_legal_forbidden'),
        'danger',
      );
      return;
    }
    setAcks((list.data as AckRow[]) ?? []);
    const coverageData = cover.data as { obligation_id: string | null; rows: CoverageRow[] };
    setObligationId(coverageData.obligation_id);
    setCoverage(coverageData.rows ?? []);
  }

  const panelTabs = useMemo(() => {
    const fromCatalog = catalog?.kinds.map((k) => k.document_kind) ?? [...KINDS];
    const ordered = [
      ...KIND_TAB_ORDER.filter((id) => fromCatalog.includes(id)),
      ...fromCatalog.filter((id) => !(KIND_TAB_ORDER as readonly string[]).includes(id)),
    ];
    return [
      ...ordered.map((id) => ({ id, label: t(kindKey(id)) })),
      { id: REGISTRY_TAB, label: t('legal.admin.registry') },
    ];
  }, [catalog, t]);

  const activeKind =
    showRegistry
      ? null
      : catalog?.kinds.find((k) => k.document_kind === selectedKind) ??
        catalog?.kinds[0] ??
        null;

  const groups = useMemo(() => {
    const revisions = activeKind?.revisions ?? [];
    return {
      published: revisions.filter((row) => row.status === 'published' && !row.scheduled),
      scheduled: revisions.filter((row) => row.scheduled),
      drafts: revisions.filter((row) => row.status === 'draft'),
      archive: revisions.filter((row) => row.status === 'superseded'),
    };
  }, [activeKind]);

  const publishScheduled = Boolean(detail?.effective_on && catalog?.today && detail.effective_on > catalog.today);
  const consequence = !detail
    ? ''
    : [
        detail.document_kind === 'portal_terms'
          ? t('legal.admin.consequenceRequired')
          : detail.document_kind === 'privacy'
            ? t('legal.admin.consequenceOffer')
            : t('legal.admin.consequenceNone'),
        publishScheduled ? t('legal.admin.consequenceLater') : '',
      ]
        .filter(Boolean)
        .join(' ');

  return (
    <div className="space-y-4">
      {dialog}
      {notice ? (
        <AdminInlineAlert tone={noticeTone} onDismiss={() => setNotice('')}>
          {notice}
        </AdminInlineAlert>
      ) : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <SectionPanelTabs
          aria-label={t('legal.admin.title')}
          items={panelTabs}
          value={panel}
          onChange={(id) => {
            setPanel(id);
            if (id === REGISTRY_TAB) {
              setDetail(null);
              return;
            }
            if (detail && detail.document_kind !== id) setDetail(null);
          }}
        />

        {showRegistry ? null : activeKind ? (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-base font-semibold text-foreground">
                    {t(kindKey(activeKind.document_kind))}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-secondary">
                      <span className="whitespace-nowrap">{t('legal.admin.effectiveLabel')}</span>
                      <AppDateInput
                        className={`${adminFieldClass} w-[11rem]`}
                        value={effective}
                        onChange={setEffective}
                      />
                    </label>
                    <button
                      type="button"
                      className={adminBtnSecondaryClass}
                      disabled={busy || !effective}
                      onClick={() => void createDraft(activeKind.document_kind, null)}
                    >
                      {t('legal.admin.newDraft')}
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <RevisionList label={t('legal.admin.published')} rows={groups.published} onOpen={openRevision} />
                  <RevisionList label={t('legal.admin.scheduled')} rows={groups.scheduled} onOpen={openRevision} />
                  <RevisionList label={t('legal.admin.drafts')} rows={groups.drafts} onOpen={openRevision} />
                  <RevisionList label={t('legal.admin.archive')} rows={groups.archive} onOpen={openRevision} />
                </div>
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-muted">{t('legal.admin.empty')}</p>
            )}

        {showRegistry ? (
          <div className="space-y-3">
            <div className="grid gap-2 md:grid-cols-3">
              <input
                className={adminFieldClass}
                placeholder={t('legal.admin.search')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <select className={adminFieldClass} value={filterKind} onChange={(event) => setFilterKind(event.target.value)}>
                <option value="">{t('legal.admin.all')}</option>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(kindKey(kind))}
                  </option>
                ))}
              </select>
              <select
                className={adminFieldClass}
                value={filterAction}
                onChange={(event) => setFilterAction(event.target.value)}
              >
                <option value="">{t('legal.admin.all')}</option>
                <option value="accept_terms">{t('legal.actionAccept')}</option>
                <option value="ack_privacy">{t('legal.actionPrivacy')}</option>
                <option value="ack_house_rules">{t('legal.actionRules')}</option>
              </select>
              <input
                className={adminFieldClass}
                placeholder={t('legal.admin.filterRevision')}
                value={filterRevision}
                onChange={(event) => setFilterRevision(event.target.value)}
              />
              <AppDateInput
                className={adminFieldClass}
                value={filterFrom}
                onChange={setFilterFrom}
              />
              <AppDateInput
                className={adminFieldClass}
                value={filterTo}
                onChange={setFilterTo}
              />
            </div>
            <div className="flex gap-2">
              <button type="button" className={adminBtnPrimaryClass} disabled={busy} onClick={() => void loadRegistry()}>
                {t('legal.admin.apply')}
              </button>
              <a className={adminBtnSecondaryClass} href={exportHref}>
                {t('legal.admin.export')}
              </a>
            </div>
            <p className="text-sm text-secondary">
              {obligationId ? `${t('legal.admin.ownerMustAccept')}: ${obligationId}` : t('legal.admin.notRequired')}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('legal.admin.owner')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.document')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.map((row) => (
                    <tr key={`${row.email}-${row.confirmed_at ?? 'pending'}`} className={adminTableRowClass}>
                      <td className={adminTableCellClass}>
                        {row.name || row.email} {row.apartments?.length ? `(${row.apartments.join(', ')})` : ''}
                      </td>
                      <td className={adminTableCellClass}>{t('legal.admin.kindTerms')}</td>
                      <td className={adminTableCellClass}>
                        {row.accepted ? t('legal.admin.accepted') : t('legal.admin.pending')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {acks.length === 0 ? <p className="text-sm text-secondary">{t('legal.admin.noRows')}</p> : null}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('legal.admin.owner')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.document')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.revision')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.action')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.language')}</th>
                    <th className={adminTableCellClass}>{t('legal.admin.confirmed')}</th>
                  </tr>
                </thead>
                <tbody>
                  {acks.map((row) => (
                    <tr key={row.acknowledgement_id} className={adminTableRowClass}>
                      <td className={adminTableCellClass}>{row.owner_email}</td>
                      <td className={adminTableCellClass}>{t(kindKey(row.document_kind))}</td>
                      <td className={adminTableCellClass}>{row.revision_number}</td>
                      <td className={adminTableCellClass}>{row.action}</td>
                      <td className={adminTableCellClass}>{row.document_locale}</td>
                      <td className={adminTableCellClass}>
                        <button type="button" className="text-accent hover:underline" onClick={() => setSnapshot(row)}>
                          {row.confirmed_at}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      {detail ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-6"
          onClick={() => {
            if (!publishOpen) setDetail(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="flex h-[80vh] w-[80vw] max-w-[80vw] flex-col overflow-hidden rounded-2xl bg-surface shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 space-y-1">
                <h2 className="text-base font-semibold">
                  {t(kindKey(detail.document_kind))} · {t('legal.revision', { number: detail.revision_number })}
                </h2>
                <p className="text-sm text-secondary">
                  {detail.published_at
                    ? t('legal.admin.publishedOn', { date: formatOwnerDate(detail.published_at) })
                    : t('legal.admin.drafts')}
                  {detail.effective_on
                    ? ` · ${t('legal.admin.effectiveOn', { date: formatOwnerDate(detail.effective_on) })}`
                    : ''}
                  {detail.visitor_current ? ` · ${t('legal.admin.visitorNow')}` : ''}
                  {detail.owner_obligation ? ` · ${t('legal.admin.ownerMustAccept')}` : ''}
                  {detail.scheduled ? ` · ${t('legal.admin.scheduled')}` : ''}
                </p>
              </div>
              <button
                type="button"
                className={adminBtnSecondaryClass}
                onClick={() => setDetail(null)}
                aria-label={t('legal.admin.cancel')}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="flex gap-2">
                {LOCALES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={locale === item ? adminBtnPrimaryClass : adminBtnSecondaryClass}
                    onClick={() => openText(detail, item)}
                  >
                    {item.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="space-y-3 rounded-[14px] border border-border bg-surface p-4">
                {detail.document_kind === 'operator_contacts' || detail.status !== 'draft' ? (
                  <>
                    <h3 className="text-base font-semibold text-foreground">{title || '—'}</h3>
                    <LegalBody textId={`${detail.id}-${locale}`} body={body || ''} />
                  </>
                ) : (
                  <>
                    <input
                      className={`${adminFieldClass} border-0 bg-transparent px-0 text-base font-semibold shadow-none focus:ring-0`}
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder={t('legal.admin.titleField')}
                      aria-label={t('legal.admin.titleField')}
                    />
                    <textarea
                      className={`${adminFieldClass} min-h-[min(40vh,22rem)] w-full resize-y border-0 bg-transparent px-0 shadow-none focus:ring-0 whitespace-pre-wrap`}
                      value={body}
                      onChange={(event) => setBody(event.target.value)}
                      placeholder={t('legal.admin.bodyField')}
                      aria-label={t('legal.admin.bodyField')}
                    />
                    {body.trim() ? (
                      <div className="border-t border-border pt-3">
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
                          {t('legal.admin.preview')}
                        </p>
                        <LegalBody textId={`${detail.id}-${locale}-preview`} body={body} />
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              {detail.audit.length > 0 ? (
                <div className="shrink-0 space-y-2 border-t border-border pt-4">
                  <p className="text-sm font-medium">{t('legal.admin.audit')}</p>
                  <ul className="space-y-1 text-sm text-secondary">
                    {detail.audit.map((item) => (
                      <li key={`${item.created_at}-${item.actor_email}`}>
                        {item.actor_email} · {item.actor_role} ·{' '}
                        {formatOwnerDateTime(item.created_at, 'ru')}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {detail.status === 'draft' ? (
              <div className="flex shrink-0 flex-wrap gap-2 border-t border-border px-5 py-4">
                {detail.document_kind === 'operator_contacts' ? null : (
                  <button type="button" className={adminBtnPrimaryClass} disabled={busy} onClick={() => void saveText()}>
                    {t('legal.admin.save')}
                  </button>
                )}
                <button
                  type="button"
                  className={adminBtnDangerClass}
                  disabled={busy}
                  onClick={() => void deleteDraft()}
                >
                  {t('legal.admin.deleteDraft')}
                </button>
                <button
                  type="button"
                  className={adminBtnPrimaryClass}
                  disabled={busy}
                  onClick={() => setPublishOpen(true)}
                >
                  {t('legal.admin.publish')}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {publishOpen && detail ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-lg space-y-3 rounded-2xl bg-surface p-5">
            <h2 className="text-base font-semibold">{t('legal.admin.publishTitle')}</h2>
            <p className="text-sm">
              {t('legal.admin.audience')}: {t('legal.admin.audienceOwners')}
            </p>
            <p className="text-sm">
              {t('legal.admin.effectiveOn', {
                date: formatOwnerDate(detail.effective_on ?? effective),
              })}
            </p>
            <p className="text-sm">{consequence}</p>
            <div className="flex gap-2">
              <button type="button" className={adminBtnPrimaryClass} disabled={busy} onClick={() => void publish()}>
                {t('legal.admin.publish')}
              </button>
              <button type="button" className={adminBtnSecondaryClass} onClick={() => setPublishOpen(false)}>
                {t('legal.admin.cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {snapshot ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-lg space-y-2 rounded-2xl bg-surface p-5">
            <h2 className="text-base font-semibold">{t('legal.admin.openSnapshot')}</h2>
            <p className="text-sm">{snapshot.owner_email}</p>
            <p className="text-sm">
              {t('legal.admin.statement')}: {snapshot.statement_text}
            </p>
            <p className="text-sm">
              {t('legal.admin.language')}: {snapshot.document_locale} / {snapshot.ui_locale}
            </p>
            <p className="break-all text-xs text-muted">
              {t('legal.admin.checksum')}: {snapshot.body_sha256}
            </p>
            <div className="flex gap-2">
              <a className={adminBtnPrimaryClass} href={`/api/admin/legal-snapshot/${snapshot.acknowledgement_id}`}>
                {t('legal.admin.download')}
              </a>
              <button type="button" className={adminBtnSecondaryClass} onClick={() => setSnapshot(null)}>
                {t('legal.admin.cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function revisionStatusLabel(status: RevisionRow['status'], t: Translate) {
  if (status === 'draft') return t('legal.statusDraft');
  if (status === 'published') return t('legal.statusPublished');
  return t('legal.statusSuperseded');
}

function revisionAcceptanceLabel(row: RevisionRow, t: Translate) {
  // Both terms accept and privacy ack block entry until checked — same «required» label.
  if (row.acceptance_required || row.offer_acknowledgement) return t('legal.admin.modeRequired');
  return t('legal.admin.modeInfo');
}

function RevisionList({
  label,
  rows,
  onOpen,
}: {
  label: string;
  rows: RevisionRow[];
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <RevisionTable rows={rows} onOpen={onOpen} t={t} />
    </div>
  );
}

function RevisionTable({
  rows,
  onOpen,
  t,
}: {
  rows: RevisionRow[];
  onOpen: (id: string) => void;
  t: Translate;
}) {
  return (
    <AdminTableShell>
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className={adminTableHeadRowClass}>
            <th className={`${adminTableCellClass} w-24`}>{t('legal.admin.revision')}</th>
            <th className={adminTableCellClass}>{t('legal.admin.document')}</th>
            <th className={`${adminTableCellClass} w-40`}>{t('legal.admin.acceptanceCol')}</th>
            <th className={`${adminTableCellClass} w-36`}>{t('legal.admin.status')}</th>
            <th className={`${adminTableCellClass} w-40`}>{t('legal.admin.effectiveLabel')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={adminTableRowClass}>
              <td className={`${adminTableCellClass} tabular-nums text-muted`}>№ {row.revision_number}</td>
              <td className={adminTableCellClass}>
                <button
                  type="button"
                  className="inline-flex max-w-full items-center gap-2 text-left font-medium text-accent hover:underline"
                  onClick={() => onOpen(row.id)}
                >
                  <FileText className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">{row.title || t('legal.revision', { number: row.revision_number })}</span>
                </button>
              </td>
              <td className={adminTableCellClass}>{revisionAcceptanceLabel(row, t)}</td>
              <td className={adminTableCellClass}>{revisionStatusLabel(row.status, t)}</td>
              <td className={`${adminTableCellClass} whitespace-nowrap tabular-nums`}>
                {formatOwnerDate(row.effective_on)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </AdminTableShell>
  );
}
