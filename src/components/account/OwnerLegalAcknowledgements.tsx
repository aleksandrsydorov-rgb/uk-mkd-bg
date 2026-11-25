'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Check, Download, ExternalLink, FileText } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { loadMyAcknowledgements, type AcknowledgementItem } from '@/lib/portalLegal/acceptance';
import { portalLegalSlug } from '@/lib/portalLegal/kinds';
import { OwnerWorkPanel, PillTabs, StatusBadge } from '@/components/account/ownerUi';

const ACTION_KEY = {
  accept_terms: 'legal.actionAccept',
  ack_privacy: 'legal.actionPrivacy',
  ack_house_rules: 'legal.actionRules',
} as const;

type LegalTab = 'current' | 'history';

const CURRENT_DOCS = [
  {
    id: 'terms',
    href: '/legal/terms',
    titleKey: 'legal.linkTerms' as const,
    leadKey: 'legal.cabinetDocTermsLead' as const,
  },
  {
    id: 'privacy',
    href: '/legal/privacy',
    titleKey: 'legal.linkPrivacy' as const,
    leadKey: 'legal.cabinetDocPrivacyLead' as const,
  },
  {
    id: 'house-rules',
    href: '/legal/house-rules',
    titleKey: 'legal.linkRules' as const,
    leadKey: 'legal.cabinetDocRulesLead' as const,
  },
] as const;

const btnPrimary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover';
const btnSecondary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-surface px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg';

export function OwnerLegalAcknowledgements({ supabase }: { supabase: SupabaseClient }) {
  const { locale, t } = useI18n();
  const [tab, setTab] = useState<LegalTab>('current');
  const [rows, setRows] = useState<AcknowledgementItem[] | null>(null);
  const [downloadBySlug, setDownloadBySlug] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void loadMyAcknowledgements(supabase).then((items) => {
      if (!cancelled) setRows(items ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    void Promise.all(
      CURRENT_DOCS.map(async (doc) => {
        try {
          const response = await fetch(`/api/public/legal/${doc.id}?locale=${locale}`, {
            signal: controller.signal,
            cache: 'no-store',
          });
          if (!response.ok) return [doc.id, ''] as const;
          const snapshot = (await response.json()) as { revision_id?: string; locale?: string };
          if (!snapshot.revision_id) return [doc.id, ''] as const;
          const loc = snapshot.locale || locale;
          return [
            doc.id,
            `/api/public/legal/revision/${snapshot.revision_id}/download?locale=${loc}`,
          ] as const;
        } catch {
          return [doc.id, ''] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [id, href] of entries) {
        if (href) next[id] = href;
      }
      setDownloadBySlug(next);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [locale]);

  const historyCount = rows?.length ?? 0;
  const currentCount = CURRENT_DOCS.length;

  return (
    <OwnerWorkPanel
      tabs={
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <PillTabs
              aria-label={t('legal.cabinetSection')}
              items={[
                { id: 'current' as const, label: t('legal.cabinetCurrent') },
                { id: 'history' as const, label: t('legal.cabinetHistory') },
              ]}
              value={tab}
              onChange={setTab}
            />
          </div>
          <p className="flex min-w-[10.5rem] shrink-0 items-center justify-end gap-1.5 px-1 text-xs text-secondary">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            <span>
              {tab === 'current'
                ? t('legal.cabinetDocsCount', { n: currentCount })
                : t('legal.cabinetAckCount', { n: historyCount })}
            </span>
          </p>
        </div>
      }
    >
      <div className="space-y-3">
        <div hidden={tab !== 'current'}>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {CURRENT_DOCS.map((doc) => {
              const downloadHref = downloadBySlug[doc.id];
              return (
                <li
                  key={doc.id}
                  className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-accent">
                      <FileText className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-foreground">{t(doc.titleKey)}</p>
                        <StatusBadge label={t('legal.cabinetStatusActive')} tone="success" />
                      </div>
                      <p className="text-xs leading-5 text-secondary">{t(doc.leadKey)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                    <Link href={doc.href} className={btnPrimary} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      {t('common.open')}
                    </Link>
                    {downloadHref ? (
                      <a href={downloadHref} className={btnSecondary}>
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        {t('legal.linkDownload')}
                      </a>
                    ) : (
                      <span className={`${btnSecondary} pointer-events-none opacity-50`}>
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        {t('legal.linkDownload')}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div hidden={tab !== 'history'}>
          {rows == null ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
          {rows?.length === 0 ? (
            <p className="text-sm text-secondary">{t('legal.cabinetEmpty')}</p>
          ) : null}
          {rows && rows.length > 0 ? (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {rows.map((row) => {
                const slug = portalLegalSlug(row.document_kind) ?? 'terms';
                const when = new Intl.DateTimeFormat(
                  locale === 'bg' ? 'bg-BG' : locale === 'ru' ? 'ru-RU' : 'en-GB',
                  { dateStyle: 'long', timeStyle: 'short' },
                ).format(new Date(row.confirmed_at));
                return (
                  <li
                    key={row.acknowledgement_id}
                    className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success-bg text-success">
                        <Check className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-foreground">{row.title}</p>
                        <p className="text-xs leading-5 text-secondary">
                          {t(ACTION_KEY[row.action])}
                          {' · '}
                          {t('legal.revision', { number: row.revision_number })}
                          {' · '}
                          {row.document_locale.toUpperCase()}
                          {' · '}
                          {when}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                      <Link
                        href={`/legal/${slug}/${row.revision_id}`}
                        className={btnPrimary}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        {t('legal.openText')}
                      </Link>
                      <a
                        href={`/api/account/legal-snapshot/${row.acknowledgement_id}`}
                        className={btnSecondary}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        {t('legal.linkDownload')}
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>
    </OwnerWorkPanel>
  );
}
