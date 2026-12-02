'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { AdminInlineAlert, adminCardClass } from '@/components/admin/AdminUi';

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
  const [pending, setPending] = useState<PendingConfirm[]>([]);
  const [changes, setChanges] = useState<ChangeRequest[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_list_owner_first_entry_reviews' as never,
        { p_limit: 50 } as never,
      );
      if (rpcErr) throw rpcErr;
      const row = (data ?? {}) as {
        pending_confirm?: PendingConfirm[];
        change_requests?: ChangeRequest[];
      };
      setPending(Array.isArray(row.pending_confirm) ? row.pending_confirm : []);
      setChanges(Array.isArray(row.change_requests) ? row.change_requests : []);
    } catch (e: unknown) {
      setPending([]);
      setChanges([]);
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <p className="text-sm text-muted">{t('common.loading')}</p>;
  }
  if (error) {
    return <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>;
  }
  if (pending.length === 0 && changes.length === 0) {
    return null;
  }

  return (
    <div className={`${adminCardClass} space-y-3 p-4`}>
      <div>
        <p className="text-sm font-semibold text-foreground">{t('admin.uaFirstEntryTitle')}</p>
        <p className="mt-0.5 text-xs text-secondary">{t('admin.uaFirstEntryLead')}</p>
      </div>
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
