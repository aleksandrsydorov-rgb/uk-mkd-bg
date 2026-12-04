'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
} from '@/components/admin/AdminUi';

export type ElectricityBillingSubject = 'natural' | 'legal';

type HistoryRow = {
  id: number;
  from_subject: string | null;
  to_subject: string;
  reason: string;
  changed_by_email: string;
  changed_at: string;
};

function subjectLabel(subject: string | null | undefined, t: (k: string) => string) {
  if (subject === 'legal') return t('admin.elBillingSubjectLegal');
  if (subject === 'natural') return t('admin.elBillingSubjectNatural');
  return t('admin.bookHistEmptyValue');
}

function reasonLabel(reason: string, t: (k: string) => string) {
  if (reason === 'initial_confirm') return t('admin.elBillingSubjectInitialConfirm');
  return reason;
}

export function ElectricityMeterBillingSubjectPanel({
  supabase,
  meterId,
  billingSubject,
  billingSubjectConfirmed = false,
  canEdit,
  onChanged,
}: {
  supabase: SupabaseClient<Database>;
  meterId: string;
  billingSubject: ElectricityBillingSubject | string | null | undefined;
  billingSubjectConfirmed?: boolean;
  canEdit: boolean;
  onChanged?: (next: ElectricityBillingSubject, confirmed: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const current: ElectricityBillingSubject = billingSubject === 'legal' ? 'legal' : 'natural';
  const [draft, setDraft] = useState<ElectricityBillingSubject>(current);
  const [confirmed, setConfirmed] = useState(Boolean(billingSubjectConfirmed));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);

  const dirty = draft !== current || !confirmed;
  const needsReason = confirmed && draft !== current;

  const loadHistory = useCallback(async () => {
    const { data, error: rpcErr } = await supabase.rpc(
      'admin_list_electricity_meter_billing_subject_history',
      { p_meter_id: meterId, p_limit: 20 },
    );
    if (rpcErr) {
      setHistory([]);
      return;
    }
    setHistory((data as HistoryRow[] | null) ?? []);
  }, [meterId, supabase]);

  useEffect(() => {
    setDraft(current);
    setConfirmed(Boolean(billingSubjectConfirmed));
    setReason('');
    setError(null);
    setNotice(null);
    void loadHistory();
  }, [billingSubjectConfirmed, current, loadHistory, meterId]);

  async function save() {
    if (!canEdit || !dirty) return;
    const trimmed = reason.trim();
    if (needsReason && !trimmed) {
      setError(t('admin.elBillingSubjectReasonRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_set_electricity_meter_billing_subject',
        {
          p_meter_id: meterId,
          p_subject: draft,
          p_reason: trimmed || null,
        },
      );
      if (rpcErr) throw rpcErr;
      const payload = data as {
        billing_subject?: string;
        unchanged?: boolean;
        billing_subject_confirmed_at?: string | null;
      } | null;
      const next = payload?.billing_subject === 'legal' ? 'legal' : 'natural';
      setConfirmed(true);
      setNotice(
        payload?.unchanged
          ? t('admin.elBillingSubjectUnchanged')
          : t('admin.elBillingSubjectSaved'),
      );
      setReason('');
      onChanged?.(next, true);
      await loadHistory();
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-background p-3">
      <div>
        <p className="text-sm font-semibold text-foreground">{t('admin.elBillingSubjectTitle')}</p>
        <p className="mt-1 text-xs text-secondary">{t('admin.elBillingSubjectHint')}</p>
      </div>

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {notice ? <AdminInlineAlert tone="success">{notice}</AdminInlineAlert> : null}
      {!confirmed ? (
        <p className="text-xs text-amber-800">{t('admin.elBillingSubjectNeedsConfirm')}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-secondary">{t('admin.elBillingSubjectLabel')}</span>
          <select
            className={adminFieldClass}
            value={draft}
            disabled={!canEdit || busy}
            onChange={(e) => setDraft(e.target.value === 'legal' ? 'legal' : 'natural')}
          >
            <option value="natural">{t('admin.elBillingSubjectNatural')}</option>
            <option value="legal">{t('admin.elBillingSubjectLegal')}</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-secondary">{t('admin.elBillingSubjectReason')}</span>
          <input
            className={adminFieldClass}
            value={reason}
            disabled={!canEdit || busy || !needsReason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('admin.elBillingSubjectReasonPh')}
          />
        </label>
      </div>

      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <AdminPrimaryButton type="button" disabled={busy || !dirty} onClick={() => void save()}>
            {busy ? t('common.saving') : t('admin.elBillingSubjectConfirm')}
          </AdminPrimaryButton>
          {dirty ? (
            <AdminSecondaryButton
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(current);
                setReason('');
                setError(null);
              }}
            >
              {t('common.cancel')}
            </AdminSecondaryButton>
          ) : null}
        </div>
      ) : null}

      <div>
        <p className="text-xs font-medium text-secondary">{t('admin.elBillingSubjectHistory')}</p>
        {history.length === 0 ? (
          <p className="mt-1 text-xs text-muted">{t('admin.elBillingSubjectHistoryEmpty')}</p>
        ) : (
          <ul className="mt-2 max-h-40 space-y-2 overflow-auto text-xs text-secondary">
            {history.map((row) => (
              <li key={row.id} className="rounded-lg border border-border/70 px-2 py-1.5">
                <p className="text-foreground">
                  {subjectLabel(row.from_subject, t)} → {subjectLabel(row.to_subject, t)}
                </p>
                <p className="mt-0.5 text-muted">
                  {formatOwnerDateTime(row.changed_at, locale)} · {row.changed_by_email}
                </p>
                <p className="mt-0.5">{reasonLabel(row.reason, t)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
