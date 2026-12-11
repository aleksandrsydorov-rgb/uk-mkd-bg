'use client';

import { useEffect, useState } from 'react';
import { PublicFooter } from '@/components/public/PublicFooter';
import { LegalBody } from '@/components/legal/LegalBody';
import { useI18n } from '@/i18n/I18nProvider';
import type { PortalLegalSlug } from '@/lib/portalLegal/kinds';
import { usePublicOperatorFacts } from '@/lib/portalLegal/usePublicOperatorFacts';
import type { LegalSnapshot } from '@/lib/portalLegal/server';
import { formatOwnerDate } from '@/lib/ownerFormat';

function formatDate(value: string | null, _locale: string) {
  return formatOwnerDate(value);
}

export function LegalDocumentView({
  slug,
  revisionId,
}: {
  slug: PortalLegalSlug;
  revisionId?: string;
}) {
  const { locale, t } = useI18n();
  const [snapshot, setSnapshot] = useState<LegalSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'unavailable'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    const snapshotUrl = revisionId
      ? `/api/public/legal/revision/${revisionId}?locale=${locale}`
      : `/api/public/legal/${slug}?locale=${locale}`;
    fetch(snapshotUrl, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          setState('missing');
          return;
        }
        if (!response.ok) {
          setState('unavailable');
          return;
        }
        setSnapshot((await response.json()) as LegalSnapshot);
        setState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('unavailable');
      });
    return () => controller.abort();
  }, [locale, revisionId, slug]);

  return (
    <div className="legal-page">
      <main className="legal-main">
        <LegalPageKicker />
        <h1>
          {t(
            `legal.link${
              slug === 'operator'
                ? 'Contacts'
                : slug === 'terms'
                  ? 'Terms'
                  : slug === 'privacy'
                    ? 'Privacy'
                    : slug === 'cookies'
                      ? 'Cookies'
                      : 'Rules'
            }`,
          )}
        </h1>
        {state === 'loading' ? <p>{t('common.loading')}</p> : null}
        {state === 'unavailable' ? <p className="legal-note">{t('legal.unavailable')}</p> : null}
        {state === 'missing' ? <p className="legal-note">{t('legal.notFound')}</p> : null}
        {state === 'ready' && snapshot ? (
          <article className="legal-article">
            {snapshot.test_edition ? <p className="legal-test">{t('legal.testBanner')}</p> : null}
            {slug !== 'operator' && snapshot.translation_missing ? (
              <p className="legal-note">{t('legal.translationMissing')}</p>
            ) : null}
            <div className="legal-doc-card">
              {slug !== 'operator' && locale !== 'bg' && !snapshot.translation_missing ? (
                <p className="legal-doc-meta">{t('legal.originalBg')}</p>
              ) : null}
              <LegalBody textId={snapshot.text_id} body={snapshot.body} />
              {slug !== 'operator' ? (
                <p className="legal-doc-corner legal-doc-corner-br">
                  {t('legal.revision', { number: snapshot.revision_number })}
                  {' · '}
                  {t('legal.effective', { date: formatDate(snapshot.effective_on, locale) })}
                </p>
              ) : null}
            </div>
          </article>
        ) : null}
      </main>
      <PublicFooter />
    </div>
  );
}

function LegalPageKicker() {
  const { t } = useI18n();
  const { facts } = usePublicOperatorFacts();
  return (
    <p className="legal-kicker">
      {facts.complex_display_name || t('legal.footerComplexFallback')}
    </p>
  );
}
