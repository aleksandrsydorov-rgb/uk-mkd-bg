'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
} from '@/components/admin/AdminUi';
import {
  bookCardChangeFieldLabelKey,
  formatBookCardChangeValue,
  parseBookCardChangeDiff,
  type BookCardChangeProposal,
} from '@/lib/bookCardChange';

type ChangeRequest = {
  id: number;
  property_id: number;
  apartment_number: string | null;
  section_code: string | null;
  registry_people_id: number | null;
  message_text: string;
  created_by_email: string | null;
  created_at: string;
};

type PendingConfirm = {
  property_id: number;
  apartment_number: string | null;
  section_code: string | null;
  registry_people_id: number;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  entity_name: string | null;
};

export function AdminOwnerFirstEntryReviews({
  supabase,
  onOpenBook,
}: {
  supabase: SupabaseClient<Database>;
  onOpenBook?: (propertyId: number) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingConfirm[]>([]);
  const [changes, setChanges] = useState<ChangeRequest[]>([]);
  const [cardChanges, setCardChanges] = useState<BookCardChangeProposal[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reviewsRes, cardRes] = await Promise.all([
        supabase.rpc('admin_list_owner_first_entry_reviews' as never, { p_limit: 50 } as never),
        supabase.rpc('admin_list_open_book_card_changes' as never, { p_limit: 50 } as never),
      ]);
      if (reviewsRes.error) throw reviewsRes.error;
      const row = (reviewsRes.data ?? {}) as {
        pending_confirm?: PendingConfirm[];
        change_requests?: ChangeRequest[];
      };
      setPending(Array.isArray(row.pending_confirm) ? row.pending_confirm : []);
      setChanges(Array.isArray(row.change_requests) ? row.change_requests : []);

      if (cardRes.error) {
        setCardChanges([]);
      } else {
        const cardRow = (cardRes.data ?? {}) as { items?: unknown };
        const items = Array.isArray(cardRow.items) ? cardRow.items : [];
        setCardChanges(
          items.map((raw) => {
            const r = raw as Record<string, unknown>;
            return {
              id: Number(r.id),
              property_id: Number(r.property_id),
              apartment_number: r.apartment_number != null ? String(r.apartment_number) : null,
              section_code: r.section_code != null ? String(r.section_code) : null,
              created_by_email: r.created_by_email != null ? String(r.created_by_email) : null,
              created_at: r.created_at != null ? String(r.created_at) : null,
              message_text: r.message_text != null ? String(r.message_text) : null,
              proposed_patch: parseBookCardChangeDiff(r.proposed_patch),
              book_review_required: r.book_review_required === true,
            };
          }),
        );
      }
    } catch (e: unknown) {
      setPending([]);
      setChanges([]);
      setCardChanges([]);
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function applyCardChange(id: number) {
    setBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc(
        'admin_apply_owner_book_card_change' as never,
        { p_request_id: id, p_note: null } as never,
      );
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.uaCardChangeApplied'));
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function rejectCardChange(id: number) {
    setBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc(
        'admin_reject_owner_book_card_change' as never,
        { p_request_id: id, p_note: null } as never,
      );
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.uaCardChangeRejected'));
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted">{t('common.loading')}</p>;
  }
  if (error && pending.length === 0 && changes.length === 0 && cardChanges.length === 0) {
    return <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>;
  }
  if (pending.length === 0 && changes.length === 0 && cardChanges.length === 0) {
    return null;
  }

  return (
    <div className={`${adminCardClass} space-y-3 p-4`}>
      <div>
        <p className="text-sm font-semibold text-foreground">{t('admin.uaFirstEntryTitle')}</p>
        <p className="mt-0.5 text-xs text-secondary">{t('admin.uaFirstEntryLead')}</p>
      </div>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      {cardChanges.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {t('admin.uaCardChangeTitle')} · {cardChanges.length}
          </p>
          <ul className="space-y-2">
            {cardChanges.slice(0, 8).map((c) => {
              const entries = Object.entries(c.proposed_patch);
              return (
                <li key={c.id} className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">
                        {formatPropertyIdentity(
                          {
                            apartment_number: c.apartment_number,
                            section_code: c.section_code,
                          },
                          t,
                        )}
                      </p>
                      <p className="text-xs text-muted">{c.created_by_email || '—'}</p>
                      <ul className="mt-2 space-y-1 text-xs text-secondary">
                        {entries.map(([field, diff]) => {
                          const labelKey = bookCardChangeFieldLabelKey(field);
                          const label = t(labelKey);
                          return (
                            <li key={field} className="rounded-md bg-background/80 px-2 py-1">
                              <span className="font-medium text-foreground">
                                {label === labelKey ? field : label}
                              </span>
                              {': '}
                              <span className="text-muted">{t('book.changeWas')}</span>{' '}
                              {formatBookCardChangeValue(diff?.from ?? null)}
                              {' → '}
                              <span className="text-muted">{t('book.changeBecame')}</span>{' '}
                              <span className="font-medium text-foreground">
                                {formatBookCardChangeValue(diff?.to ?? null)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {c.message_text ? (
                        <p className="mt-1 whitespace-pre-wrap text-xs text-secondary">
                          {c.message_text}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col gap-1.5">
                      <AdminPrimaryButton
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void applyCardChange(c.id)}
                      >
                        {t('admin.uaCardChangeApply')}
                      </AdminPrimaryButton>
                      <AdminSecondaryButton
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void rejectCardChange(c.id)}
                      >
                        {t('admin.uaCardChangeReject')}
                      </AdminSecondaryButton>
                      {onOpenBook ? (
                        <button
                          type="button"
                          className="text-xs font-medium text-accent hover:underline"
                          onClick={() => onOpenBook(c.property_id)}
                        >
                          {t('admin.uaOpenBook')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {changes.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {t('admin.uaFirstEntryChanges', { n: String(changes.length) })}
          </p>
          <ul className="space-y-2">
            {changes.slice(0, 8).map((c) => (
              <li key={c.id} className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {formatPropertyIdentity(
                        {
                          apartment_number: c.apartment_number,
                          section_code: c.section_code,
                        },
                        t,
                      )}
                    </p>
                    <p className="text-xs text-muted">{c.created_by_email || '—'}</p>
                    <p className="mt-1 whitespace-pre-wrap text-secondary">{c.message_text}</p>
                  </div>
                  {onOpenBook ? (
                    <button
                      type="button"
                      className="shrink-0 text-xs font-medium text-accent hover:underline"
                      onClick={() => onOpenBook(c.property_id)}
                    >
                      {t('admin.uaOpenBook')}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {pending.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {t('admin.uaFirstEntryPendingConfirm', { n: String(pending.length) })}
          </p>
          <ul className="space-y-1.5 text-sm">
            {pending.slice(0, 8).map((p) => (
              <li
                key={`${p.property_id}-${p.registry_people_id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2"
              >
                <span className="min-w-0 text-foreground">
                  {formatPropertyIdentity(
                    {
                      apartment_number: p.apartment_number,
                      section_code: p.section_code,
                    },
                    t,
                  )}
                  <span className="text-muted">
                    {' · '}
                    {[p.first_name, p.last_name].filter(Boolean).join(' ') ||
                      p.entity_name ||
                      p.email ||
                      '—'}
                  </span>
                </span>
                {onOpenBook ? (
                  <button
                    type="button"
                    className="shrink-0 text-xs font-medium text-accent hover:underline"
                    onClick={() => onOpenBook(p.property_id)}
                  >
                    {t('admin.uaOpenBook')}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
