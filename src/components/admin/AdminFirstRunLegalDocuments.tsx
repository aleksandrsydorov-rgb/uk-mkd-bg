'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { FileText } from 'lucide-react';
import { FirstRunStageActions } from '@/components/admin/FirstRunFrame';
import { FirstRunScreen } from '@/components/admin/FirstRunSteps';
import { FirstRunErrorNote } from '@/components/admin/FirstRunFinance';
import { FirstRunStatusBanner, FirstRunStatusStack } from '@/components/admin/FirstRunStatusBanner';
import styles from './FirstRunFrame.module.css';
import { completeFirstRunStage, type FirstRunState } from '@/lib/firstRun';
import {
  loadLegalPackStatus,
  prepareLegalPackDrafts,
  publishLegalPack,
  type LegalPackStatus,
} from '@/lib/portalLegal/firstRunPack';
import { FIRST_RUN_LEGAL_KINDS, type FirstRunLegalKind } from '@/lib/portalLegal/firstRunTemplates';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { adminBtnPrimaryClass, adminBtnSecondaryClass } from '@/components/admin/AdminUi';

function kindLabel(t: (key: string) => string, kind: FirstRunLegalKind): string {
  if (kind === 'portal_terms') return t('legal.admin.kindTerms');
  if (kind === 'privacy') return t('legal.admin.kindPrivacy');
  if (kind === 'cookies') return t('legal.admin.kindCookies');
  if (kind === 'house_rules') return t('legal.admin.kindRules');
  return t('legal.admin.kindOperator');
}

function statusLabel(t: (key: string) => string, published: boolean): string {
  return published ? t('admin.firstRunLegalStatusPublished') : t('admin.firstRunLegalStatusDraft');
}

function explainLegal(t: (key: string) => string, message: string): string {
  if (message.includes('portal_legal_forbidden') || message.includes('42501')) {
    return t('legal.admin.forbidden');
  }
  if (message.includes('portal_legal_original_bg_required')) return t('admin.firstRunLegalNeedBg');
  return t('legal.admin.failed');
}

export function AdminFirstRunLegalDocuments({
  supabase,
  t,
  busy,
  onBusy,
  onState,
  onFinished,
}: {
  supabase: SupabaseClient<Database>;
  t: (key: string) => string;
  busy: boolean;
  onBusy: (v: boolean) => void;
  onState: (state: FirstRunState | null) => void;
  onFinished: () => Promise<void>;
}) {
  const [pack, setPack] = useState<LegalPackStatus | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const loaded = await loadLegalPackStatus(supabase);
    if (!loaded.ok) {
      setFormError(explainLegal(t, loaded.message));
      setPack(null);
      return null;
    }
    setPack(loaded.status);
    setFormError(null);
    return loaded.status;
  }, [supabase, t]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const status = await refresh();
      if (cancelled) return;
      if (status && !status.allPublished) {
        const prepared = await prepareLegalPackDrafts(supabase, status);
        if (!cancelled) {
          if (prepared.ok) {
            setPack(prepared.status);
            setNote(t('admin.firstRunLegalDraftsReady'));
          } else {
            setFormError(explainLegal(t, prepared.message));
          }
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh, supabase, t]);

  async function onPrepare() {
    if (!pack) return;
    onBusy(true);
    setFormError(null);
    try {
      const prepared = await prepareLegalPackDrafts(supabase, pack);
      if (!prepared.ok) {
        setFormError(explainLegal(t, prepared.message));
        return;
      }
      setPack(prepared.status);
      setNote(t('admin.firstRunLegalDraftsReady'));
    } catch (e: unknown) {
      setFormError(toUserFacingMessage(e, t, { context: 'first_run', fallback: t('admin.errGeneric') }));
    } finally {
      onBusy(false);
    }
  }

  async function onPublishAndContinue() {
    if (!pack) return;
    onBusy(true);
    setFormError(null);
    try {
      if (!pack.allPublished) {
        const published = await publishLegalPack(supabase, pack);
        if (!published.ok) {
          setFormError(explainLegal(t, published.message));
          return;
        }
        setPack(published.status);
        if (!published.status.allPublished) {
          setFormError(t('admin.firstRunLegalNeedAllPublished'));
          return;
        }
      }

      const state = await completeFirstRunStage(supabase, {
        stage: 'legal_documents',
        nextStage: 'complete',
        draft: {
          legal_pack_published: true,
          legal_pack_kinds: [...FIRST_RUN_LEGAL_KINDS],
        },
      });
      onState(state);
      setNote(t('admin.firstRunLegalCommitted'));
      await onFinished();
    } catch (e: unknown) {
      setFormError(toUserFacingMessage(e, t, { context: 'first_run', fallback: t('admin.errGeneric') }));
    } finally {
      onBusy(false);
    }
  }

  const allPublished = pack?.allPublished === true;

  return (
    <FirstRunScreen
      icon={FileText}
      iconClass="text-slate-700"
      title={t('admin.firstRunLegalTitle')}
      lead={t('admin.firstRunLegalLead')}
      busy={busy}
    >
      <FirstRunStatusStack>
        {note ? <FirstRunStatusBanner tone="success" title={note} /> : null}
        {formError ? <FirstRunErrorNote raw={formError} t={t} /> : null}
      </FirstRunStatusStack>

      {loading || !pack ? (
        <p className="text-sm text-secondary">{t('admin.firstRunLegalLoading')}</p>
      ) : (
        <>
          <ul className={styles.legalPackList}>
            {pack.kinds.map((row) => (
              <li key={row.kind} className={styles.legalPackRow}>
                <span className={styles.legalPackName}>{kindLabel(t, row.kind)}</span>
                <span
                  className={
                    row.published ? styles.legalPackBadgeOk : styles.legalPackBadgePending
                  }
                >
                  {statusLabel(t, row.published)}
                </span>
              </li>
            ))}
          </ul>

          <p className={styles.hint}>{t('admin.firstRunLegalHint')}</p>

          <div className={styles.legalCheckBox}>
            <p className={styles.legalCheckTitle}>{t('admin.firstRunLegalCheckTitle')}</p>
            <ul className={styles.legalCheckList}>
              <li>{t('admin.firstRunLegalCheckOperator')}</li>
              <li>{t('admin.firstRunLegalCheckTerms')}</li>
              <li>{t('admin.firstRunLegalCheckPrivacy')}</li>
              <li>{t('admin.firstRunLegalCheckCookies')}</li>
              <li>{t('admin.firstRunLegalCheckRules')}</li>
            </ul>
          </div>
        </>
      )}

      <FirstRunStageActions>
        {!allPublished ? (
          <button
            type="button"
            className={adminBtnSecondaryClass}
            disabled={busy || loading || !pack}
            onClick={() => void onPrepare()}
          >
            {t('admin.firstRunLegalPrepare')}
          </button>
        ) : null}
        <button
          type="button"
          className={adminBtnPrimaryClass}
          disabled={busy || loading || !pack}
          onClick={() => void onPublishAndContinue()}
        >
          {allPublished ? t('admin.firstRunContinue') : t('admin.firstRunLegalPublish')}
        </button>
      </FirstRunStageActions>
    </FirstRunScreen>
  );
}
