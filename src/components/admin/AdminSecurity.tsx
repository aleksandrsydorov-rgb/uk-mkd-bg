'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import {
  SECURITY_DELIVERY_MODES,
  SECURITY_HANDOVER_ITEMS,
  SECURITY_REQUEST_KINDS,
  canSeeSecurityAdmin,
  isOpenSecurityRequestStatus,
  securityStatusTone,
  type SecurityDeliveryMode,
  type SecurityHandoverItem,
  type SecurityPost,
  type SecurityRequestAdminRow,
  type SecurityRequestKind,
} from '@/lib/security';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  AdminToggle,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AdminModal } from '@/components/admin/AdminModal';
import { ApartmentCombobox, type ApartmentOption } from '@/components/admin/ApartmentCombobox';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import {
  comparePropertyIdentityOrder,
  formatPropertyIdentityFromList,
} from '@/lib/propertyIdentity';
import { ChevronRight, Shield } from 'lucide-react';

type PropertyOption = ApartmentOption;

type PanelTab = 'posts' | 'requests';

export function AdminSecurity({
  supabase,
  properties,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const canSee = canSeeSecurityAdmin(staffRole);

  const sorted = useMemo(
    () => [...properties].sort(comparePropertyIdentityOrder),
    [properties],
  );

  const [panelTab, setPanelTab] = useState<PanelTab>('posts');
  const [posts, setPosts] = useState<SecurityPost[]>([]);
  const [postsLoadFailed, setPostsLoadFailed] = useState(false);
  const [requests, setRequests] = useState<SecurityRequestAdminRow[]>([]);
  const [postName, setPostName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [propertyId, setPropertyId] = useState<number | ''>('');
  const [kind, setKind] = useState<SecurityRequestKind>('guest_pass');
  const [postId, setPostId] = useState<string>('');
  const [guestName, setGuestName] = useState('');
  const [courierName, setCourierName] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<SecurityDeliveryMode>('hold_at_post');
  const [handoverItem, setHandoverItem] = useState<SecurityHandoverItem>('parcel');
  const [note, setNote] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activePosts = useMemo(() => posts.filter((p) => p.active), [posts]);
  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedRequestId) ?? null,
    [requests, selectedRequestId],
  );

  const kindLabel = useCallback(
    (k: string) => {
      const key = `admin.secKind_${k}` as const;
      const v = t(key);
      return v === key ? k : v;
    },
    [t],
  );

  const statusLabel = useCallback(
    (s: string) => {
      const key = `admin.secStatus_${s}` as const;
      const v = t(key);
      return v === key ? s : v;
    },
    [t],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPostsLoadFailed(false);
    try {
      const [postsRes, reqRes] = await Promise.all([
        supabase.rpc('admin_list_security_posts'),
        supabase.rpc('admin_list_security_requests', { p_limit: 100 }),
      ]);
      if (postsRes.error) {
        // Missing RPC/table or any other failure: do not pretend "no posts created".
        setPosts([]);
        setPostsLoadFailed(true);
        if (!isMissingRelation(postsRes.error, 'admin_list_security_posts')) {
          setError(ownerVisibleError(postsRes.error, t('admin.secPostsLoadFailed')));
        }
      } else {
        setPosts((postsRes.data as SecurityPost[] | null) ?? []);
      }
      if (reqRes.error) {
        if (isMissingRelation(reqRes.error, 'admin_list_security_requests')) {
          setRequests([]);
        } else throw reqRes.error;
      } else {
        setRequests((reqRes.data as SecurityRequestAdminRow[] | null) ?? []);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!postId && activePosts.length === 1) {
      setPostId(activePosts[0].id);
    }
    if (postId && !activePosts.some((p) => p.id === postId)) {
      setPostId(activePosts.length === 1 ? activePosts[0].id : '');
    }
  }, [activePosts, postId]);

  async function handleCreatePost() {
    const name = postName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_create_security_post', {
        p_name: name,
        p_sort_order: posts.length,
      });
      if (rpcErr) throw rpcErr;
      setPostName('');
      setSuccess(t('admin.secPostCreated'));
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePost(post: SecurityPost, active: boolean) {
    setBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_update_security_post', {
        p_post_id: post.id,
        p_active: active,
      });
      if (rpcErr) throw rpcErr;
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  function resetCreateForm() {
    setPropertyId('');
    setKind('guest_pass');
    setPostId(activePosts.length === 1 ? activePosts[0].id : '');
    setGuestName('');
    setCourierName('');
    setDeliveryNote('');
    setDeliveryMode('hold_at_post');
    setHandoverItem('parcel');
    setNote('');
    setFormError(null);
  }

  function openCreateRequest() {
    resetCreateForm();
    setSuccess(null);
    setCreateOpen(true);
  }

  function closeCreateRequest() {
    if (busy) return;
    setCreateOpen(false);
    setFormError(null);
  }

  async function handleCompleteRequest(requestId: string) {
    const ok = await confirm({
      title: t('admin.secCompleteTitle'),
      description: t('admin.secCompleteBody'),
      confirmLabel: t('admin.secComplete'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc(
        'admin_complete_security_request' as never,
        { p_request_id: requestId, p_note: null } as never,
      );
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.secCompleteDone'));
      setSelectedRequestId(null);
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRequest() {
    if (!propertyId) return;
    if (activePosts.length > 1 && !postId) {
      setFormError(t('admin.secPostRequired'));
      return;
    }
    setBusy(true);
    setFormError(null);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_create_security_request', {
        p_property_id: propertyId,
        p_kind: kind,
        p_post_id: postId || null,
        p_guest_name: kind === 'guest_pass' ? guestName.trim() || null : null,
        p_courier_name: kind === 'delivery' ? courierName.trim() || null : null,
        p_delivery_note: kind === 'delivery' ? deliveryNote.trim() || null : null,
        p_handover_item: kind === 'handover' ? handoverItem : null,
        p_note: note.trim() || null,
        p_delivery_mode: kind === 'delivery' ? deliveryMode : null,
      });
      if (rpcErr) throw rpcErr;
      resetCreateForm();
      setCreateOpen(false);
      setSuccess(t('admin.secRequestCreated'));
      await load();
    } catch (e: unknown) {
      setFormError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  if (!canSee) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-secondary">{t('admin.securityLead')}</p>
        <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
      </div>
    );
  }

  const tabItems = [
    { id: 'posts', label: t('admin.secTabPosts') },
    { id: 'requests', label: t('admin.secTabRequests') },
  ];

  return (
    <div className="space-y-4">
      {dialog}
      <p className="text-sm text-secondary">{t('admin.securityLead')}</p>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        <SectionPanelTabs
          aria-label={t('admin.security')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as PanelTab)}
          items={tabItems}
        />

        {panelTab === 'posts' ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">{t('admin.secPostsTitle')}</h3>
              <p className="mt-1 text-sm text-secondary">{t('admin.secPostsHint')}</p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="grid min-w-0 flex-1 gap-1 text-sm text-secondary">
                {t('admin.secPostName')}
                <input
                  className={adminFieldClass}
                  value={postName}
                  onChange={(e) => setPostName(e.target.value)}
                  placeholder={t('admin.secPostNamePh')}
                  disabled={busy}
                />
              </label>
              <AdminPrimaryButton
                type="button"
                disabled={busy || !postName.trim()}
                onClick={() => void handleCreatePost()}
              >
                {busy ? t('common.saving') : t('admin.secPostAdd')}
              </AdminPrimaryButton>
            </div>

            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : postsLoadFailed ? (
              <div className="space-y-2">
                <AdminInlineAlert tone="danger">
                  {t('admin.secPostsLoadFailed')}
                  <span className="mt-1 block text-xs opacity-90">{t('admin.secPostsLoadFailedHint')}</span>
                </AdminInlineAlert>
                <AdminSecondaryButton type="button" disabled={busy} onClick={() => void load()}>
                  {t('admin.secRefresh')}
                </AdminSecondaryButton>
              </div>
            ) : posts.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <Shield className="h-6 w-6" aria-hidden strokeWidth={1.75} />
                </span>
                <p className="text-sm font-semibold text-foreground">{t('admin.secPostsEmpty')}</p>
                <p className="max-w-md text-xs text-muted">{t('admin.secPostsEmptyHint')}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                {posts.map((post) => (
                  <li
                    key={post.id}
                    className="flex items-center justify-between gap-3 bg-surface px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{post.name}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {post.active ? t('admin.secPostActive') : t('admin.secPostInactive')}
                      </p>
                    </div>
                    <AdminToggle
                      checked={post.active}
                      disabled={busy}
                      label={post.name}
                      onChange={(next) => void handleTogglePost(post, next)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-foreground">{t('admin.secRequests')}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <AdminSecondaryButton type="button" disabled={busy || loading} onClick={() => void load()}>
                  {t('admin.secRefresh')}
                </AdminSecondaryButton>
                <AdminPrimaryButton
                  type="button"
                  disabled={busy || loading}
                  onClick={() => openCreateRequest()}
                >
                  {t('admin.secNewRequest')}
                </AdminPrimaryButton>
              </div>
            </div>

            {postsLoadFailed ? (
              <div className="space-y-2">
                <AdminInlineAlert tone="danger">
                  {t('admin.secPostsLoadFailed')}
                  <span className="mt-1 block text-xs opacity-90">{t('admin.secPostsLoadFailedHint')}</span>
                </AdminInlineAlert>
              </div>
            ) : null}
            {!postsLoadFailed && posts.length === 0 && !loading ? (
              <div className="space-y-2">
                <AdminInlineAlert tone="warning">
                  {t('admin.secNoPosts')}
                  <span className="mt-1 block text-xs opacity-90">{t('admin.secNoPostsHint')}</span>
                </AdminInlineAlert>
                <AdminSecondaryButton type="button" disabled={busy} onClick={() => setPanelTab('posts')}>
                  {t('admin.secTabPosts')}
                </AdminSecondaryButton>
              </div>
            ) : null}
            {!postsLoadFailed && posts.length > 0 && activePosts.length === 0 && !loading ? (
              <div className="space-y-2">
                <AdminInlineAlert tone="warning">
                  {t('admin.secNoActivePosts')}
                  <span className="mt-1 block text-xs opacity-90">{t('admin.secNoActivePostsHint')}</span>
                </AdminInlineAlert>
                <AdminSecondaryButton type="button" disabled={busy} onClick={() => setPanelTab('posts')}>
                  {t('admin.secTabPosts')}
                </AdminSecondaryButton>
              </div>
            ) : null}

            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">{t('admin.secRequestsList')}</h4>
              {loading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : requests.length === 0 ? (
                <AdminEmptyState title={t('admin.secRequestsEmpty')} />
              ) : (
                <AdminTableShell>
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.date')}</th>
                        <th className={adminTableCellClass}>{t('admin.apartments')}</th>
                        <th className={adminTableCellClass}>{t('admin.secPost')}</th>
                        <th className={adminTableCellClass}>{t('admin.secKind')}</th>
                        <th className={adminTableCellClass}>{t('admin.status')}</th>
                        <th className={adminTableCellClass}>{t('admin.note')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requests.map((row) => (
                        <tr
                          key={row.id}
                          className={`${adminTableRowClass} cursor-pointer focus-visible:bg-hover`}
                          tabIndex={0}
                          role="button"
                          aria-label={t('admin.secOpenRow')}
                          onClick={() => setSelectedRequestId(row.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedRequestId(row.id);
                            }
                          }}
                        >
                          <td className={adminTableCellClass}>
                            {formatOwnerDateTime(row.created_at, locale)}
                          </td>
                          <td className={`${adminTableCellClass} min-w-0 max-w-[16rem] whitespace-normal break-words`}>
                            {formatPropertyIdentityFromList(
                              properties,
                              row.property_id,
                              t,
                              row.apartment_number,
                            )}
                          </td>
                          <td className={adminTableCellClass}>{row.post_name}</td>
                          <td className={adminTableCellClass}>{kindLabel(row.kind)}</td>
                          <td className={adminTableCellClass}>
                            <StatusBadge
                              label={statusLabel(row.status)}
                              tone={securityStatusTone(row.status)}
                            />
                            {row.kind === 'delivery' && row.delivery_mode ? (
                              <p className="mt-1 text-xs text-muted">
                                {t(`admin.secDeliveryMode_${row.delivery_mode}`)}
                              </p>
                            ) : null}
                          </td>
                          <td className={adminTableCellClass}>
                            <span className="inline-flex items-center gap-1">
                              {row.guest_name || row.courier_name || row.note || '—'}
                              <ChevronRight
                                className="h-4 w-4 shrink-0 text-muted"
                                aria-hidden
                                strokeWidth={1.75}
                              />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </AdminTableShell>
              )}
            </div>
          </div>
        )}
      </section>

      <AdminModal
        open={createOpen}
        title={t('admin.secNewRequest')}
        onClose={closeCreateRequest}
        onRequestClose={closeCreateRequest}
        size="lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <AdminSecondaryButton type="button" disabled={busy} onClick={closeCreateRequest}>
              {t('common.cancel')}
            </AdminSecondaryButton>
            <AdminPrimaryButton
              type="button"
              disabled={busy || postsLoadFailed || !propertyId || activePosts.length === 0}
              onClick={() => void handleCreateRequest()}
            >
              {busy ? t('common.saving') : t('admin.secRequestCreate')}
            </AdminPrimaryButton>
          </div>
        }
      >
        <div className="space-y-3">
          {formError ? <AdminInlineAlert tone="danger">{formError}</AdminInlineAlert> : null}
          {postsLoadFailed ? (
            <div className="space-y-2">
              <AdminInlineAlert tone="danger">
                {t('admin.secPostsLoadFailed')}
                <span className="mt-1 block text-xs opacity-90">{t('admin.secPostsLoadFailedHint')}</span>
              </AdminInlineAlert>
              <AdminSecondaryButton type="button" disabled={busy || loading} onClick={() => void load()}>
                {t('admin.secRefresh')}
              </AdminSecondaryButton>
            </div>
          ) : null}
          {!postsLoadFailed && posts.length === 0 && !loading ? (
            <AdminInlineAlert tone="warning">
              {t('admin.secNoPosts')}
              <span className="mt-1 block text-xs opacity-90">{t('admin.secNoPostsHint')}</span>
            </AdminInlineAlert>
          ) : null}
          {!postsLoadFailed && posts.length > 0 && activePosts.length === 0 && !loading ? (
            <AdminInlineAlert tone="warning">
              {t('admin.secNoActivePosts')}
              <span className="mt-1 block text-xs opacity-90">{t('admin.secNoActivePostsHint')}</span>
            </AdminInlineAlert>
          ) : null}
          <ApartmentCombobox properties={sorted} value={propertyId} onChange={(id) => setPropertyId(id)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.secKind')}
              <select
                className={adminFieldClass}
                value={kind}
                onChange={(e) => setKind(e.target.value as SecurityRequestKind)}
                disabled={busy || postsLoadFailed || activePosts.length === 0}
              >
                {SECURITY_REQUEST_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.secPost')}
              <select
                className={adminFieldClass}
                value={postId}
                onChange={(e) => setPostId(e.target.value)}
                disabled={busy || postsLoadFailed || activePosts.length === 0}
              >
                {activePosts.length !== 1 ? (
                  <option value="">{t('admin.secPostPick')}</option>
                ) : null}
                {activePosts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {kind === 'guest_pass' ? (
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.secGuestName')}
              <input
                className={adminFieldClass}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                disabled={busy}
              />
            </label>
          ) : null}
          {kind === 'delivery' ? (
            <>
              <fieldset className="grid gap-2">
                <legend className="text-sm text-secondary">{t('admin.secDeliveryMode')}</legend>
                {SECURITY_DELIVERY_MODES.map((mode) => (
                  <label key={mode} className="flex items-start gap-2 text-sm text-foreground">
                    <input
                      type="radio"
                      name="admin_delivery_mode"
                      className="mt-1"
                      checked={deliveryMode === mode}
                      onChange={() => setDeliveryMode(mode)}
                      disabled={busy}
                    />
                    <span>
                      <span className="font-medium">{t(`admin.secDeliveryMode_${mode}`)}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {t(`admin.secDeliveryModeHint_${mode}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.secCourier')}
                <input
                  className={adminFieldClass}
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.secDeliveryNote')}
                <input
                  className={adminFieldClass}
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                  disabled={busy}
                />
              </label>
            </>
          ) : null}
          {kind === 'handover' ? (
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.secHandoverItem')}
              <select
                className={adminFieldClass}
                value={handoverItem}
                onChange={(e) => setHandoverItem(e.target.value as SecurityHandoverItem)}
                disabled={busy}
              >
                {SECURITY_HANDOVER_ITEMS.map((item) => (
                  <option key={item} value={item}>
                    {t(`admin.secHandover_${item}`)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="grid gap-1 text-sm text-secondary">
            {t('admin.noteOptional')}
            <input
              className={adminFieldClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </label>
        </div>
      </AdminModal>

      <AdminModal
        open={selectedRequest != null}
        title={t('admin.secRequestDetail')}
        onClose={() => setSelectedRequestId(null)}
        size="lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {selectedRequest && isOpenSecurityRequestStatus(selectedRequest.status) ? (
              <AdminPrimaryButton
                type="button"
                disabled={busy}
                onClick={() => void handleCompleteRequest(selectedRequest.id)}
              >
                {busy ? t('common.saving') : t('admin.secComplete')}
              </AdminPrimaryButton>
            ) : null}
            <AdminSecondaryButton
              type="button"
              disabled={busy}
              onClick={() => setSelectedRequestId(null)}
            >
              {t('common.close')}
            </AdminSecondaryButton>
          </div>
        }
      >
        {selectedRequest ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">{t('admin.date')}</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {formatOwnerDateTime(selectedRequest.created_at, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.status')}</dt>
              <dd className="mt-0.5">
                <StatusBadge
                  label={statusLabel(selectedRequest.status)}
                  tone={securityStatusTone(selectedRequest.status)}
                />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted">{t('admin.apartments')}</dt>
              <dd className="mt-0.5 font-medium text-foreground break-words">
                {formatPropertyIdentityFromList(
                  properties,
                  selectedRequest.property_id,
                  t,
                  selectedRequest.apartment_number,
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.secPost')}</dt>
              <dd className="mt-0.5 font-medium text-foreground">{selectedRequest.post_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.secKind')}</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {kindLabel(selectedRequest.kind)}
              </dd>
            </div>
            {selectedRequest.kind === 'delivery' && selectedRequest.delivery_mode ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secDeliveryMode')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {t(`admin.secDeliveryMode_${selectedRequest.delivery_mode}`)}
                </dd>
              </div>
            ) : null}
            {selectedRequest.guest_name ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secGuestName')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{selectedRequest.guest_name}</dd>
              </div>
            ) : null}
            {selectedRequest.courier_name ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secCourier')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {selectedRequest.courier_name}
                </dd>
              </div>
            ) : null}
            {selectedRequest.delivery_note ? (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted">{t('admin.secDeliveryNote')}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-foreground">
                  {selectedRequest.delivery_note}
                </dd>
              </div>
            ) : null}
            {selectedRequest.handover_item ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secHandoverItem')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {(() => {
                    const key = `admin.secHandover_${selectedRequest.handover_item}`;
                    const label = t(key);
                    return label === key ? selectedRequest.handover_item : label;
                  })()}
                </dd>
              </div>
            ) : null}
            {selectedRequest.expected_at ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secExpectedAt')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatOwnerDateTime(selectedRequest.expected_at, locale)}
                </dd>
              </div>
            ) : null}
            {selectedRequest.note ? (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted">{t('admin.note')}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-foreground">{selectedRequest.note}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs text-muted">{t('admin.secCreatedBy')}</dt>
              <dd className="mt-0.5 font-medium text-foreground break-all">
                {selectedRequest.created_by_role || '—'}
                {selectedRequest.created_by_email
                  ? ` · ${selectedRequest.created_by_email}`
                  : ''}
              </dd>
            </div>
            {selectedRequest.accepted_at ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secAcceptedAt')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatOwnerDateTime(selectedRequest.accepted_at, locale)}
                </dd>
              </div>
            ) : null}
            {selectedRequest.handed_over_at ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secHandedOverAt')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatOwnerDateTime(selectedRequest.handed_over_at, locale)}
                </dd>
              </div>
            ) : null}
            {selectedRequest.completion_mode ? (
              <div>
                <dt className="text-xs text-muted">{t('admin.secCompletionMode')}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {(() => {
                    const key = `admin.secCompletion_${selectedRequest.completion_mode}`;
                    const label = t(key);
                    return label === key ? selectedRequest.completion_mode : label;
                  })()}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </AdminModal>
    </div>
  );
}
