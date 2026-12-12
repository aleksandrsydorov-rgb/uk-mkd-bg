'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { OwnerWorkPanel, StatusBadge } from '@/components/account/ownerUi';

const CURRENT_DOCS = [
  {
    id: 'terms',
    href: '/legal/terms',
    titleKey: 'legal.linkTerms' as const,
  },
  {
    id: 'privacy',
    href: '/legal/privacy',
    titleKey: 'legal.linkPrivacy' as const,
  },
  {
    id: 'house-rules',
    href: '/legal/house-rules',
    titleKey: 'legal.linkRules' as const,
  },
] as const;

const btnPrimary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover';
const btnSecondary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-surface px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg';

export function OwnerLegalAcknowledgements({
  supabase: _supabase,
  embedded = false,
}: {
  supabase: SupabaseClient;
  /** When true, skip outer OwnerWorkPanel (parent already provides the panel chrome). */
  embedded?: boolean;
}) {
  const { locale, t } = useI18n();
  const [downloadBySlug, setDownloadBySlug] = useState<Record<string, string>>({});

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

  const body = (
    <ul className="divide-y divide-border rounded-xl border border-border">
      {CURRENT_DOCS.map((doc) => {
        const downloadHref = downloadBySlug[doc.id];
        return (
          <li
            key={doc.id}
            className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-accent">
                <FileText className="h-4 w-4" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-left">
                <p className="text-sm font-semibold text-foreground">{t(doc.titleKey)}</p>
                <StatusBadge label={t('legal.cabinetStatusActive')} tone="success" />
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
  );

  if (embedded) return body;

  return <OwnerWorkPanel>{body}</OwnerWorkPanel>;
}
