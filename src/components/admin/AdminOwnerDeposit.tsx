'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatEur } from '@/lib/utilities';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import {
  ApartmentCombobox,
  type ApartmentOption,
} from '@/components/admin/ApartmentCombobox';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminMetricCard,
  AdminPrimaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import {
  OWNER_DEPOSIT_ATTACHMENTS_BUCKET,
  firstDepositBalance,
  ownerDepositAttachmentPath,
  ownerDepositReceiptRef,
  ownerDepositTargetModuleLabel,
  type OwnerDepositBalance,
  type OwnerDepositLedgerRow,
} from '@/lib/ownerDeposit';
import {
  messageForUploadError,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import {
  emptyReceiptPayFields,
  PaymentReceiptPayFields,
  type PaymentReceiptPayFieldValues,
} from '@/components/paymentReceipts/PaymentReceiptPayFields';
import { PaymentSuccessBanner } from '@/components/paymentReceipts/PaymentReceiptActions';
import { LedgerPaymentReceiptCell } from '@/components/paymentReceipts/LedgerPaymentReceiptCell';
import {
  finishReceiptForPayment,
  prepareReceiptIntentFromFields,
} from '@/lib/paymentReceipts/afterPayment';
import type { PaymentReceiptRow } from '@/lib/paymentReceipts/types';

type PropertyOption = ApartmentOption & {
  owner_name: string | null;
};

function kindLabel(kind: string, t: (key: string) => string) {
  if (kind === 'top_up') return t('account.depositKindTopUp');
  if (kind === 'spend') return t('account.depositKindSpend');
  if (kind === 'manual_debit') return t('account.depositKindManualDebit');
  if (kind === 'refund') return t('account.depositKindRefund');
  return kind;
}

export function AdminOwnerDeposit({
  supabase,
  properties,
  canOperate,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
}) {
  const { t, locale } = useI18n();
  const [propertyId, setPropertyId] = useState<number | ''>('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [balance, setBalance] = useState<OwnerDepositBalance>(firstDepositBalance(null));
  const [ledger, setLedger] = useState<OwnerDepositLedgerRow[]>([]);
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpNote, setTopUpNote] = useState('');
  const [topUpReceiptFields, setTopUpReceiptFields] =
    useState<PaymentReceiptPayFieldValues>(emptyReceiptPayFields);
  const [debitAmount, setDebitAmount] = useState('');
  const [debitReason, setDebitReason] = useState('');
  const [debitNote, setDebitNote] = useState('');
  const [debitFile, setDebitFile] = useState<File | null>(null);
  const [lastPayReceipt, setLastPayReceipt] = useState<PaymentReceiptRow | null>(null);
  const [lastPayAmountLabel, setLastPayAmountLabel] = useState<string | null>(null);
  const topUpKeyRef = useRef(crypto.randomUUID());

  const propertyById = useMemo(() => {
    const map = new Map<number, PropertyOption>();
    for (const p of properties) map.set(p.id, p);
    return map;
  }, [properties]);

  const selected = propertyId === '' ? null : propertyById.get(propertyId) ?? null;

  const loadProperty = useCallback(async () => {
    if (propertyId === '') {
      setBalance(firstDepositBalance(null));
      setLedger([]);
      return;
    }
    setLoading(true);
    try {
      const [balRes, ledRes] = await Promise.all([
        supabase.rpc('get_owner_deposit_balance' as never, {
          p_property_id: propertyId,
        } as never),
        supabase.rpc('owner_list_deposit_ledger' as never, {
          p_property_id: propertyId,
          p_limit: 80,
        } as never),
      ]);
      if (balRes.error) throw balRes.error;
      if (ledRes.error) throw ledRes.error;
      setBalance(firstDepositBalance(balRes.data as OwnerDepositBalance[] | null));
      setLedger((ledRes.data as OwnerDepositLedgerRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [propertyId, supabase]);

  const reloadAll = useCallback(async () => {
    setError(null);
    try {
      await loadProperty();
    } catch (err) {
      setError(
        toUserFacingMessage(err, t, {
          context: 'finance',
          fallback: t('common.errFinance'),
        }),
      );
    }
  }, [loadProperty, t]);

  useEffect(() => {
    if (!canOperate) return;
    void reloadAll();
  }, [canOperate, reloadAll]);

  function goFillUk() {
    window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
  }

  async function handleTopUp(e: React.FormEvent) {
    e.preventDefault();
    if (propertyId === '' || busy) return;
    const amount = Number(String(topUpAmount).replace(',', '.'));
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    const idem = topUpKeyRef.current;
    try {
      const intentErr = await prepareReceiptIntentFromFields(supabase, idem, topUpReceiptFields);
      if (intentErr) {
        setError(
          toUserFacingMessage(intentErr, t, {
            context: 'finance',
            fallback: t('admin.errReceiptPrepare'),
          }),
        );
        return;
      }
      const { data, error: rpcErr } = await supabase.rpc('admin_owner_deposit_top_up' as never, {
        p_property_id: propertyId,
        p_amount_eur: amount,
        p_note: topUpNote.trim() || null,
        p_idempotency_key: idem,
      } as never);
      if (rpcErr) throw rpcErr;
      const row = (Array.isArray(data) ? data[0] : data) as OwnerDepositLedgerRow | null;
      const ledgerId = row?.id ? String(row.id) : null;
      const amountLabel = formatEur(amount, locale);
      setLastPayAmountLabel(amountLabel);
      const finished = await finishReceiptForPayment(supabase, 'owner_deposit', ledgerId);
      setLastPayReceipt(finished.receipt);
      topUpKeyRef.current = crypto.randomUUID();
      setTopUpAmount('');
      setTopUpNote('');
      setTopUpReceiptFields(emptyReceiptPayFields());
      setSuccess(
        finished.pdfError && finished.receipt
          ? t('receipt.paySavedPdfFailed')
          : t('admin.depositTopUpOk', { amount: amountLabel }),
      );
      await reloadAll();
    } catch (err) {
      setError(
        toUserFacingMessage(err, t, {
          context: 'finance',
          fallback: t('common.errFinance'),
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleManualDebit(e: React.FormEvent) {
    e.preventDefault();
    if (propertyId === '' || busy) return;
    const amount = Number(String(debitAmount).replace(',', '.'));
    const reason = debitReason.trim();
    if (!(amount > 0) || Number.isNaN(amount)) {
      setError(t('admin.errAmount'));
      return;
    }
    if (!reason) {
      setError(t('admin.depositReasonRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    setLastPayReceipt(null);
    setLastPayAmountLabel(null);
    const uploaded: string[] = [];
    try {
      if (debitFile) {
        const path = ownerDepositAttachmentPath(propertyId, debitFile.name);
        uploaded.push(
          await uploadPrivateFile(supabase, OWNER_DEPOSIT_ATTACHMENTS_BUCKET, path, debitFile),
        );
      }
      const { data, error: rpcErr } = await supabase.rpc('admin_owner_deposit_manual_debit' as never, {
        p_property_id: propertyId,
        p_amount_eur: amount,
        p_reason: reason,
        p_attachment_paths: uploaded.length ? uploaded : null,
        p_note: debitNote.trim() || null,
        p_idempotency_key: crypto.randomUUID(),
      } as never);
      if (rpcErr) throw rpcErr;
      const row = (Array.isArray(data) ? data[0] : data) as OwnerDepositLedgerRow | null;
      const ledgerId = row?.id ? String(row.id) : null;
      const amountLabel = formatEur(amount, locale);
      setLastPayAmountLabel(amountLabel);
      const finished = await finishReceiptForPayment(supabase, 'owner_deposit', ledgerId);
      setLastPayReceipt(finished.receipt);
      setDebitAmount('');
      setDebitReason('');
      setDebitNote('');
      setDebitFile(null);
      setSuccess(
        finished.pdfError && finished.receipt
          ? t('receipt.paySavedPdfFailed')
          : t('admin.depositDebitOk', { amount: amountLabel }),
      );
      await reloadAll();
    } catch (err) {
      if (uploaded.length > 0) {
        await supabase.storage
          .from(OWNER_DEPOSIT_ATTACHMENTS_BUCKET)
          .remove(uploaded)
          .catch(() => undefined);
      }
      const uploadMsg = messageForUploadError(
        err,
        t('admin.depositAttachType'),
        t('admin.depositAttachSize'),
      );
      setError(
        uploadMsg
          ?? toUserFacingMessage(err, t, {
            context: 'finance',
            fallback: t('common.errFinance'),
          }),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!canOperate) {
    return <AdminInlineAlert tone="warning">{t('admin.waterNoAccess')}</AdminInlineAlert>;
  }

  const fieldClass = `${adminFieldClass} h-10`;

  return (
    <div className="space-y-4">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <div className={`${adminCardClass} p-4`}>
        <p className="text-sm text-secondary">{t('admin.utilFinApartment')}</p>
        <ApartmentCombobox
          className="mt-1 max-w-xl"
          properties={properties}
          value={propertyId}
          onChange={(id) => {
            setPropertyId(id);
            setSuccess(null);
            setError(null);
            setLastPayReceipt(null);
            setLastPayAmountLabel(null);
          }}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <AdminMetricCard
          label={t('admin.depositBalance')}
          value={
            propertyId === ''
              ? '—'
              : loading
                ? t('common.loading')
                : formatEur(balance.balance_eur, locale)
          }
        />
        <AdminMetricCard
          label={t('admin.depositSelectedApt')}
          value={selected ? formatPropertyIdentity(selected, t) : '—'}
          secondary={selected?.owner_name ?? undefined}
        />
      </div>

      {propertyId !== '' ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <form onSubmit={handleTopUp} className={`${adminCardClass} space-y-3 p-4`}>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
              {t('admin.depositTopUpTitle')}
            </p>
            {lastPayAmountLabel ? (
              <PaymentSuccessBanner
                amountLabel={lastPayAmountLabel}
                receipt={lastPayReceipt}
                supabase={supabase}
                onFillUk={goFillUk}
                onReceiptChange={setLastPayReceipt}
              />
            ) : null}
            <label className="block text-xs text-secondary">
              {t('admin.amountEur')}
              <input
                className={`mt-1 ${fieldClass}`}
                type="number"
                min="0.01"
                step="0.01"
                value={topUpAmount}
                onChange={(e) => setTopUpAmount(e.target.value)}
                disabled={busy}
                required
              />
            </label>
            <label className="block text-xs text-secondary">
              {t('admin.noteOptional')}
              <input
                className={`mt-1 ${fieldClass}`}
                value={topUpNote}
                onChange={(e) => setTopUpNote(e.target.value)}
                disabled={busy}
              />
            </label>
            <PaymentReceiptPayFields
              values={topUpReceiptFields}
              onChange={setTopUpReceiptFields}
              fieldClass={fieldClass}
              defaultPayerHint={selected?.owner_name ?? undefined}
              allowClientDeposit={false}
            />
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('receipt.forming') : t('admin.depositTopUpSubmit')}
            </AdminPrimaryButton>
          </form>

          <form onSubmit={handleManualDebit} className={`${adminCardClass} space-y-3 p-4`}>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
              {t('admin.depositDebitTitle')}
            </p>
            <p className="text-xs text-secondary">{t('admin.depositDebitLead')}</p>
            <label className="block text-xs text-secondary">
              {t('admin.amountEur')}
              <input
                className={`mt-1 ${fieldClass}`}
                type="number"
                min="0.01"
                step="0.01"
                value={debitAmount}
                onChange={(e) => setDebitAmount(e.target.value)}
                disabled={busy}
                required
              />
            </label>
            <label className="block text-xs text-secondary">
              {t('admin.depositReason')}
              <input
                className={`mt-1 ${fieldClass}`}
                value={debitReason}
                onChange={(e) => setDebitReason(e.target.value)}
                disabled={busy}
                required
              />
            </label>
            <label className="block text-xs text-secondary">
              {t('admin.noteOptional')}
              <input
                className={`mt-1 ${fieldClass}`}
                value={debitNote}
                onChange={(e) => setDebitNote(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="block text-xs text-secondary">
              {t('admin.depositAttachment')}
              <input
                className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setDebitFile(e.target.files?.[0] ?? null)}
                disabled={busy}
              />
            </label>
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.loading') : t('admin.depositDebitSubmit')}
            </AdminPrimaryButton>
          </form>
        </div>
      ) : (
        <AdminEmptyState title={t('admin.depositPickApartment')} />
      )}

      {propertyId !== '' ? (
        <div className={`${adminCardClass} p-4`}>
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {t('admin.depositHistory')}
          </p>
          {loading ? (
            <p className="mt-3 text-sm text-muted">{t('common.loading')}</p>
          ) : ledger.length === 0 ? (
            <div className="mt-3">
              <AdminEmptyState title={t('admin.depositHistoryEmpty')} />
            </div>
          ) : (
            <div className="mt-3">
              <AdminTableShell>
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.depositColWhen')}</th>
                      <th className={adminTableCellClass}>{t('admin.depositColKind')}</th>
                      <th className={adminTableCellClass}>{t('admin.amountEur')}</th>
                      <th className={adminTableCellClass}>{t('admin.depositColDetail')}</th>
                      <th className={`${adminTableCellClass} w-[9.5rem] text-center`}>
                        {t('receipt.document')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => {
                      const receiptRef = ownerDepositReceiptRef(row);
                      return (
                      <tr key={row.id} className={adminTableRowClass}>
                        <td className={adminTableCellClass}>
                          {formatOwnerDate(row.created_at, locale)}
                        </td>
                        <td className={adminTableCellClass}>
                          {kindLabel(row.kind, t)}
                          {row.status && row.status !== 'posted' ? (
                            <span className="mt-0.5 block text-xs text-muted">
                              {row.status === 'pending'
                                ? t('account.depositStatusPending')
                                : row.status === 'rejected'
                                  ? t('account.depositStatusRejected')
                                  : row.status === 'cancelled'
                                    ? t('account.depositStatusCancelled')
                                    : null}
                            </span>
                          ) : null}
                        </td>
                        <td className={`${adminTableCellClass} tabular-nums`}>
                          {formatEur(Number(row.amount_eur), locale)}
                        </td>
                        <td className={adminTableCellClass}>
                          {[row.reason, row.note, ownerDepositTargetModuleLabel(row.target_module, t)]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                          {row.attachment_paths?.length ? (
                            <span className="mt-0.5 block text-xs text-muted">
                              {t('admin.depositHasAttachment')}
                            </span>
                          ) : null}
                        </td>
                        <td className={`${adminTableCellClass} align-top`}>
                          {receiptRef ? (
                            <LedgerPaymentReceiptCell
                              supabase={supabase}
                              module={receiptRef.module}
                              ledgerId={receiptRef.ledgerId}
                              kind="payment"
                              onFillUk={goFillUk}
                            />
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </AdminTableShell>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
