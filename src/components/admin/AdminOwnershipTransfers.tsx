'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { buildInviteAbsoluteUrl } from '@/lib/publicAppUrl';
import { emailCoreNotifyPb1Invite } from '@/lib/emailCoreAdapters';
import { ApartmentCombobox } from '@/components/admin/ApartmentCombobox';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  StatusBadge,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';

type PanelTab = 'requests' | 'create';

type PropertyOpt = {
  id: number;
  apartment_number: string | number | null;
  ideal_parts_percent: number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

type AccessChange = {
  id: number;
  property_id: number;
  registry_people_id: number;
  old_email: string | null;
  new_email: string;
  status: string;
  initiated_by_email: string;
  note: string | null;
  confirmed_at: string | null;
  created_at: string;
  access_switched_at: string | null;
};

/** Book ownership change requests (owner_transfers) — same «Смены» workplace as access email. */
type OwnershipChange = {
  id: number;
  property_id: number;
  status: string;
  from_owner_name: string | null;
  from_owner_email: string | null;
  to_owner_name: string;
  to_owner_email: string;
  submitted_by_email: string | null;
  note: string | null;
  created_at: string;
  reject_reason: string | null;
};

type QueueRow =
  | { kind: 'access'; row: AccessChange }
  | { kind: 'ownership'; row: OwnershipChange };

function ownershipFilterBucket(status: string): 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'other' {
  if (status === 'ожидает' || status === 'pending') return 'pending';
  if (status === 'утверждена' || status === 'confirmed') return 'confirmed';
  if (status === 'отклонена' || status === 'отменена' || status === 'cancelled') return 'cancelled';
  if (status === 'expired') return 'expired';
  return 'other';
}

type OwnerRow = {
  id: number;
  property_id: number;
  email: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  entity_name: string | null;
  entity_kind: string | null;
  voting_eligible: boolean | null;
};

type InviteRow = {
  id: string;
  property_id: number;
  email: string;
  status: string;
  registry_people_id: number | null;
  delivery_status: string | null;
  created_at: string;
};

type Props = {
  supabase: SupabaseClient<Database>;
  properties: PropertyOpt[];
  canManage: boolean;
  propertyLabel: (id: number) => string;
  sessionEmail: string | null;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  /** When opening from attention badge, start on «Ожидает». */
  initialStatusFilter?: 'all' | 'pending' | 'confirmed' | 'cancelled' | 'expired';
  /** Open Property Book card for the apartment (overlay; does not leave this section). */
  onOpenBook?: (propertyId: number) => void;
};

function ownerDisplayName(o: OwnerRow, fallbackEmail: string | null): string {
  if (o.entity_kind === 'legal_entity' || o.entity_kind === 'sole_trader') {
    return (o.entity_name || '').trim() || fallbackEmail || '—';
  }
  const parts = [o.last_name, o.first_name, o.middle_name].map((x) => (x || '').trim()).filter(Boolean);
  if (parts.length) return parts.join(' ');
  return fallbackEmail || '—';
}

function statusTone(status: string): 'warning' | 'success' | 'danger' | 'info' | 'neutral' {
  if (status === 'pending' || status === 'ожидает') return 'warning';
  if (status === 'confirmed' || status === 'утверждена') return 'success';
  if (status === 'cancelled' || status === 'expired' || status === 'отклонена' || status === 'отменена')
    return 'danger';
  return 'neutral';
}

export function AdminOwnershipTransfers({
  supabase,
  properties,
  canManage,
  propertyLabel,
  sessionEmail,
  onChanged,
  onError,
  initialStatusFilter = 'all',
  onOpenBook,
}: Props) {
  const { t, locale } = useI18n();
  const { confirm: ask, dialog } = useAppConfirm(t('common.close'));
  const [panelTab, setPanelTab] = useState<PanelTab>('requests');
  const [changes, setChanges] = useState<AccessChange[]>([]);
  const [ownershipChanges, setOwnershipChanges] = useState<OwnershipChange[]>([]);
  const [owners, setOwners] = useState<OwnerRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'confirmed' | 'cancelled' | 'expired'>(
    initialStatusFilter,
  );
  // Badge / deep-link `?filter=pending` must win after remount-less section switches.
  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detailKind, setDetailKind] = useState<'access' | 'ownership'>('access');
  const [attestNote, setAttestNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const [createPropertyId, setCreatePropertyId] = useState<number | ''>('');
  const [createNewEmail, setCreateNewEmail] = useState('');
  const [currentAccess, setCurrentAccess] = useState<{
    ok: true;
    registryPeopleId: number;
    email: string;
    name: string;
  } | { ok: false; reason: string } | null>(null);

  const [inviteBusyId, setInviteBusyId] = useState<number | null>(null);
  const [inviteSentLocal, setInviteSentLocal] = useState<Record<number, true>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Load ownership transfers independently so a Book/access failure cannot hide
      // owner-submitted «смена собственника» rows (highest-priority queue).
      const [chRes, ownRes, invRes, trRes] = await Promise.all([
        supabase
          .from('property_owner_access_email_changes')
          .select(
            'id, property_id, registry_people_id, old_email, new_email, status, initiated_by_email, note, confirmed_at, created_at, access_switched_at',
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('property_registry_people')
          .select(
            'id, property_id, email, first_name, middle_name, last_name, entity_name, entity_kind, voting_eligible',
          )
          .eq('relation_type', 'owner')
          .is('deregistered_at', null),
        supabase
          .from('property_access_invites')
          .select('id, property_id, email, status, registry_people_id, delivery_status, created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('owner_transfers')
          .select(
            'id, property_id, status, from_owner_name, from_owner_email, to_owner_name, to_owner_email, submitted_by_email, note, created_at, reject_reason',
          )
          .order('created_at', { ascending: false })
          .limit(500),
      ]);

      if (trRes.error) {
        setOwnershipChanges([]);
        setError(toUserFacingMessage(trRes.error, t, { fallback: t('xfer.errLoadOwnership') }));
      } else {
        setOwnershipChanges(
          (trRes.data ?? []).map((r) => ({
            id: Number(r.id),
            property_id: Number(r.property_id),
            status: String(r.status),
            from_owner_name: r.from_owner_name != null ? String(r.from_owner_name) : null,
            from_owner_email: r.from_owner_email != null ? String(r.from_owner_email) : null,
            to_owner_name: String(r.to_owner_name ?? ''),
            to_owner_email: String(r.to_owner_email ?? ''),
            submitted_by_email: r.submitted_by_email != null ? String(r.submitted_by_email) : null,
            note: r.note != null ? String(r.note) : null,
            created_at: String(r.created_at),
            reject_reason: r.reject_reason != null ? String(r.reject_reason) : null,
          })),
        );
      }

      const softErrors: string[] = [];
      if (chRes.error) softErrors.push(toUserFacingMessage(chRes.error, t, { fallback: t('admin.errGeneric') }));
      else {
        setChanges(
          (chRes.data ?? []).map((r) => ({
            id: Number(r.id),
            property_id: Number(r.property_id),
            registry_people_id: Number(r.registry_people_id),
            old_email: r.old_email != null ? String(r.old_email) : null,
            new_email: String(r.new_email),
            status: String(r.status),
            initiated_by_email: String(r.initiated_by_email ?? ''),
            note: r.note != null ? String(r.note) : null,
            confirmed_at: r.confirmed_at != null ? String(r.confirmed_at) : null,
            created_at: String(r.created_at),
            access_switched_at: r.access_switched_at != null ? String(r.access_switched_at) : null,
          })),
        );
      }
      if (ownRes.error) softErrors.push(toUserFacingMessage(ownRes.error, t, { fallback: t('admin.errGeneric') }));
      else {
        setOwners(
          (ownRes.data ?? []).map((r) => ({
            id: Number(r.id),
            property_id: Number(r.property_id),
            email: r.email != null ? String(r.email) : null,
            first_name: r.first_name != null ? String(r.first_name) : null,
            middle_name: r.middle_name != null ? String(r.middle_name) : null,
            last_name: r.last_name != null ? String(r.last_name) : null,
            entity_name: r.entity_name != null ? String(r.entity_name) : null,
            entity_kind: r.entity_kind != null ? String(r.entity_kind) : null,
            voting_eligible: r.voting_eligible == null ? null : Boolean(r.voting_eligible),
          })),
        );
      }
      if (invRes.error) softErrors.push(toUserFacingMessage(invRes.error, t, { fallback: t('admin.errGeneric') }));
      else {
        setInvites(
          ((invRes.data as unknown as Array<Record<string, unknown>> | null) ?? []).map((r) => ({
            id: String(r.id),
            property_id: Number(r.property_id),
            email: String(r.email).toLowerCase(),
            status: String(r.status),
            registry_people_id: r.registry_people_id != null ? Number(r.registry_people_id) : null,
            delivery_status: r.delivery_status != null ? String(r.delivery_status) : null,
            created_at: String(r.created_at),
          })),
        );
      }
      if (!trRes.error && softErrors.length > 0) {
        setError(softErrors[0] ?? null);
      }
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      void load();
    }, 12000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const ownerById = useMemo(() => {
    const m = new Map<number, OwnerRow>();
    for (const o of owners) m.set(o.id, o);
    return m;
  }, [owners]);

  const queueRows = useMemo<QueueRow[]>(() => {
    const access: QueueRow[] = changes.map((row) => ({ kind: 'access', row }));
    const ownership: QueueRow[] = ownershipChanges.map((row) => ({ kind: 'ownership', row }));
    return [...access, ...ownership].sort(
      (a, b) => String(b.row.created_at).localeCompare(String(a.row.created_at)),
    );
  }, [changes, ownershipChanges]);

  const totals = useMemo(() => {
    const total = queueRows.length;
    const pending = queueRows.filter(
      (r) => ownershipFilterBucket(r.row.status) === 'pending',
    ).length;
    const confirmed = queueRows.filter(
      (r) => ownershipFilterBucket(r.row.status) === 'confirmed',
    ).length;
    return { total, pending, confirmed };
  }, [queueRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queueRows.filter((item) => {
      if (item.kind === 'access') {
        const c = item.row;
        // Same bucket as ownership rows so badge «Ожидает» matches the filter.
        if (statusFilter !== 'all' && ownershipFilterBucket(c.status) !== statusFilter) return false;
        if (!q) return true;
        const prop = properties.find((p) => p.id === c.property_id);
        const label = prop
          ? formatPropertyIdentity(prop, t).toLowerCase()
          : propertyLabel(c.property_id).toLowerCase();
        const owner = ownerById.get(c.registry_people_id);
        const name = owner ? ownerDisplayName(owner, c.new_email).toLowerCase() : '';
        return (
          label.includes(q) ||
          name.includes(q) ||
          (c.old_email || '').toLowerCase().includes(q) ||
          c.new_email.toLowerCase().includes(q) ||
          c.initiated_by_email.toLowerCase().includes(q)
        );
      }
      const c = item.row;
      if (statusFilter !== 'all' && ownershipFilterBucket(c.status) !== statusFilter) return false;
      if (!q) return true;
      const prop = properties.find((p) => p.id === c.property_id);
      const label = prop
        ? formatPropertyIdentity(prop, t).toLowerCase()
        : propertyLabel(c.property_id).toLowerCase();
      return (
        label.includes(q) ||
        (c.from_owner_name || '').toLowerCase().includes(q) ||
        (c.from_owner_email || '').toLowerCase().includes(q) ||
        c.to_owner_name.toLowerCase().includes(q) ||
        c.to_owner_email.toLowerCase().includes(q) ||
        (c.submitted_by_email || '').toLowerCase().includes(q)
      );
    });
  }, [queueRows, statusFilter, search, properties, propertyLabel, ownerById, t]);

  function resolveCurrentAccess(propertyId: number) {
    const rows = owners.filter((o) => o.property_id === propertyId);
    const withEmail = rows
      .map((o) => ({
        ...o,
        emailNorm: (o.email || '').trim().toLowerCase(),
      }))
      .filter((o) => o.emailNorm.includes('@'));
    if (withEmail.length === 0) {
      setCurrentAccess({ ok: false, reason: t('xfer.accessEmailMissing') });
      return;
    }
    const unique = [...new Set(withEmail.map((o) => o.emailNorm))];
    if (unique.length > 1) {
      setCurrentAccess({ ok: false, reason: t('xfer.accessEmailAmbiguous') });
      return;
    }
    const pick = withEmail[0];
    setCurrentAccess({
      ok: true,
      registryPeopleId: pick.id,
      email: pick.emailNorm,
      name: ownerDisplayName(pick, pick.emailNorm),
    });
  }

  useEffect(() => {
    if (createPropertyId === '') {
      setCurrentAccess(null);
      return;
    }
    resolveCurrentAccess(createPropertyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolve when property or owners change
  }, [createPropertyId, owners]);

  function statusLabel(status: string) {
    if (status === 'pending' || status === 'ожидает') return t('xfer.statusPending');
    if (status === 'confirmed' || status === 'утверждена') return t('xfer.statusConfirmed');
    if (status === 'cancelled' || status === 'отменена' || status === 'отклонена') {
      return t('xfer.statusCancelled');
    }
    if (status === 'expired') return t('xfer.statusExpired');
    return status;
  }

  function accessColumnState(ch: AccessChange): {
    kind: 'invite' | 'sent' | 'active' | 'pending' | 'na';
    label: string;
  } {
    if (ch.status !== 'confirmed') {
      return { kind: 'pending', label: '—' };
    }
    const email = ch.new_email.toLowerCase();
    const owner = ownerById.get(ch.registry_people_id);
    if (owner && (owner.email || '').toLowerCase() === email && owner.voting_eligible === true) {
      return { kind: 'active', label: t('xfer.accessActive') };
    }
    const related = invites.filter(
      (i) =>
        i.property_id === ch.property_id &&
        (i.registry_people_id === ch.registry_people_id || i.email === email),
    );
    const accepted = related.find((i) => i.status === 'accepted');
    if (accepted) {
      return { kind: 'active', label: t('xfer.accessActive') };
    }
    const pending = related.find((i) => i.status === 'pending');
    const delivery = String(pending?.delivery_status || '').toUpperCase();
    if (pending && delivery === 'FAILED') {
      return { kind: 'invite', label: t('xfer.inviteSend') };
    }
    if ((pending && delivery !== 'FAILED') || inviteSentLocal[ch.id]) {
      return { kind: 'sent', label: t('xfer.inviteSent') };
    }
    return { kind: 'invite', label: t('xfer.inviteSend') };
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    setSuccess(null);
    if (createPropertyId === '') {
      setError(t('xfer.errPickProperty'));
      return;
    }
    if (!currentAccess || !currentAccess.ok) {
      setError(currentAccess && !currentAccess.ok ? currentAccess.reason : t('xfer.accessEmailMissing'));
      return;
    }
    const next = createNewEmail.trim().toLowerCase();
    if (!next || !next.includes('@')) {
      setError(t('xfer.errNewEmail'));
      return;
    }
    if (next === currentAccess.email) {
      setError(t('xfer.errSameEmail'));
      return;
    }
    setBusy(true);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_request_owner_access_email_change', {
        p_registry_people_id: currentAccess.registryPeopleId,
        p_new_email: next,
        p_note: null,
      });
      if (rpcErr) throw rpcErr;
      setCreatePropertyId('');
      setCreateNewEmail('');
      setCurrentAccess(null);
      setPanelTab('requests');
      setSuccess(t('xfer.createOk'));
      await load();
      await onChanged();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      if (/email_already_owner_on_property/i.test(raw)) setError(t('xfer.errEmailOnProperty'));
      else if (/same email/i.test(raw)) setError(t('xfer.errSameEmail'));
      else setError(toUserFacingMessage(err, t, { fallback: t('xfer.errCreate') }));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(ch: AccessChange) {
    if (!canManage) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const note = attestNote.trim() || t('xfer.defaultAttestation', { email: sessionEmail || 'admin' });
      const { error: rpcErr } = await supabase.rpc('admin_confirm_owner_access_email_change', {
        p_change_id: ch.id,
        p_confirmation_token: null,
        p_attestation_note: note,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('xfer.confirmOk'));
      setAttestNote('');
      setDetailId(null);
      await load();
      await onChanged();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      if (/not pending/i.test(raw)) setError(t('xfer.errAlreadyDecided'));
      else if (/expired/i.test(raw)) setError(t('xfer.errExpired'));
      else setError(toUserFacingMessage(err, t, { fallback: t('xfer.errConfirm') }));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(ch: AccessChange) {
    if (!canManage) return;
    const ok = await ask({
      title: t('xfer.cancelRequest'),
      description: t('xfer.cancelConfirm'),
      confirmLabel: t('xfer.cancelRequest'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_cancel_owner_access_email_change', {
        p_change_id: ch.id,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('xfer.cancelOk'));
      setDetailId(null);
      await load();
      await onChanged();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('xfer.errCancel') }));
    } finally {
      setBusy(false);
    }
  }

  async function deliverInvitePayload(
    ch: AccessChange,
    payload: { id?: string; token?: string; email?: string },
  ): Promise<'ok' | 'failed'> {
    const inviteId = String(payload.id ?? '');
    const token = String(payload.token ?? '');
    if (!inviteId || !token) return 'failed';
    const browserOrigin =
      typeof window !== 'undefined' ? String(window.location?.origin ?? '') : null;
    const link = buildInviteAbsoluteUrl(token, undefined, browserOrigin);
    let honesty = 'COPY_LINK';
    let mailOn = false;
    try {
      const { data: settings } = await supabase.rpc('admin_get_email_settings');
      const row = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
      mailOn = row.sending_ready === true && row.email_enabled === true;
    } catch {
      mailOn = false;
    }
    if (mailOn) {
      try {
        const { isPublicInviteUrl } = await import('@/lib/publicAppUrl');
        if (!isPublicInviteUrl(link)) {
          honesty = 'FAILED';
        } else {
          const prop = properties.find((p) => p.id === ch.property_id);
          const notify = await emailCoreNotifyPb1Invite(supabase, {
            inviteId,
            toEmail: String(payload.email ?? ch.new_email),
            inviteLink: link,
            apartment: prop
              ? formatPropertyIdentity(prop, t)
              : null,
            locale,
          });
          honesty = String(notify.honesty ?? 'QUEUED');
          if (notify.honesty === 'FAILED' || notify.errorCode) honesty = 'FAILED';
        }
      } catch {
        honesty = 'FAILED';
      }
    }
    try {
      await supabase.rpc('admin_set_property_invite_delivery' as never, {
        p_invite_id: inviteId,
        p_delivery_status: honesty,
        p_delivery_channel: mailOn && honesty !== 'COPY_LINK' ? 'email' : 'copy_link',
      } as never);
    } catch {
      /* invite row still exists; delivery badge may stay COPY_LINK */
    }
    if (honesty === 'FAILED') return 'failed';
    return 'ok';
  }

  async function handleInvite(ch: AccessChange) {
    if (!canManage || ch.status !== 'confirmed') return;
    if (inviteBusyId != null) return;
    setInviteBusyId(ch.id);
    setError(null);
    setSuccess(null);
    try {
      const email = ch.new_email.toLowerCase();
      const existingPending = invites.find(
        (i) =>
          i.property_id === ch.property_id &&
          i.status === 'pending' &&
          (i.registry_people_id === ch.registry_people_id || i.email === email),
      );
      let payload: { id?: string; token?: string; email?: string } | null = null;
      if (existingPending) {
        const { data, error: rpcErr } = await supabase.rpc('admin_resend_property_invite', {
          p_invite_id: existingPending.id,
        });
        if (rpcErr) throw rpcErr;
        payload = data as { id?: string; token?: string; email?: string } | null;
      } else {
        const { data, error: rpcErr } = await supabase.rpc('admin_create_property_invite', {
          p_property_id: ch.property_id,
          p_registry_people_id: ch.registry_people_id,
        });
        if (rpcErr) throw rpcErr;
        payload = data as { id?: string; token?: string; email?: string } | null;
      }
      if (!payload?.id || !payload.token) {
        setError(t('xfer.inviteSendFailed'));
        return;
      }
      const delivered = await deliverInvitePayload(ch, payload);
      if (delivered === 'failed') {
        setError(t('xfer.inviteSendFailed'));
        await load();
        return;
      }
      setInviteSentLocal((prev) => ({ ...prev, [ch.id]: true }));
      setSuccess(t('xfer.inviteQueued'));
      await load();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      if (/card_not_approved/i.test(raw)) setError(t('xfer.inviteNeedsBookOrTransfer'));
      else setError(toUserFacingMessage(err, t, { fallback: t('xfer.inviteSendFailed') }));
      // Do not flip to «Приглашение отправлено» on failure.
    } finally {
      setInviteBusyId(null);
    }
  }

  function closeDetail() {
    setDetailId(null);
    setAttestNote('');
    setRejectReason('');
  }

  async function handleApproveOwnership(tr: OwnershipChange) {
    if (!canManage || ownershipFilterBucket(tr.status) !== 'pending') return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_approve_owner_transfer', {
        p_transfer_id: tr.id,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('xfer.confirmOwnershipOk'));
      closeDetail();
      await load();
      await onChanged();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      if (/stale Book baseline/i.test(raw)) setError(t('xfer.errApproveStale'));
      else if (/overdue unpaid obligations/i.test(raw)) setError(t('xfer.errApproveDebt'));
      else setError(toUserFacingMessage(err, t, { fallback: t('xfer.errApprove') }));
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectOwnership(tr: OwnershipChange) {
    if (!canManage || ownershipFilterBucket(tr.status) !== 'pending') return;
    const reason = rejectReason.trim();
    if (!reason) {
      setError(t('xfer.errRejectReason'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_reject_owner_transfer', {
        p_transfer_id: tr.id,
        p_reason: reason,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('xfer.cancelOk'));
      closeDetail();
      await load();
      await onChanged();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('xfer.errReject') }));
    } finally {
      setBusy(false);
    }
  }

  const detailAccess =
    detailId == null || detailKind !== 'access'
      ? null
      : changes.find((c) => c.id === detailId) ?? null;
  const detailOwnership =
    detailId == null || detailKind !== 'ownership'
      ? null
      : ownershipChanges.find((c) => c.id === detailId) ?? null;

  const panelItems = [
    { id: 'requests', label: t('xfer.tabRequests') },
    ...(canManage ? [{ id: 'create', label: t('xfer.tabNewTransfer') }] : []),
  ];

  function openBookCard(propertyId: number) {
    if (!onOpenBook || !Number.isFinite(propertyId) || propertyId <= 0) return;
    onOpenBook(propertyId);
  }

  function renderAptCell(propertyId: number, aptLabel: string, secondary?: string | null) {
    const canOpen = Boolean(onOpenBook) && propertyId > 0;
    return (
      <td className={`${adminTableCellClass} font-medium text-foreground`}>
        {canOpen ? (
          <button
            type="button"
            className="block max-w-full text-left text-accent hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              openBookCard(propertyId);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {aptLabel}
          </button>
        ) : (
          <div>{aptLabel}</div>
        )}
        {secondary ? <div className="text-xs text-muted">{secondary}</div> : null}
      </td>
    );
  }

  return (
    <div className="space-y-4">
      {dialog}
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm md:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-foreground">{t('xfer.ownerTitle')}</h1>
            <p className="mt-1 text-sm text-secondary">{t('xfer.queueLead')}</p>
          </div>
        </div>

        <SectionPanelTabs
          aria-label={t('xfer.ownerTitle')}
          value={panelTab}
          onChange={(id) => {
            setPanelTab(id as PanelTab);
            setError(null);
            setSuccess(null);
          }}
          items={panelItems}
        />

        {panelTab === 'requests' ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-secondary">
              {t('xfer.summaryLine', {
                total: String(totals.total),
                pending: String(totals.pending),
                confirmed: String(totals.confirmed),
              })}
            </p>

            <div className="flex flex-wrap gap-2">
              <input
                className={`${adminFieldClass} min-w-[16rem] flex-1`}
                placeholder={t('xfer.searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className={`${adminFieldClass} w-auto min-w-[10rem]`}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">{t('xfer.filterAllStatuses')}</option>
                <option value="pending">{t('xfer.statusPending')}</option>
                <option value="confirmed">{t('xfer.statusConfirmed')}</option>
                <option value="cancelled">{t('xfer.statusCancelled')}</option>
                <option value="expired">{t('xfer.statusExpired')}</option>
              </select>
            </div>

            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : filtered.length === 0 ? (
              <AdminEmptyState title={t('xfer.emptyShort')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.aptLabel')}</th>
                      <th className={adminTableCellClass}>{t('xfer.colTransfer')}</th>
                      <th className={adminTableCellClass}>{t('xfer.colDate')}</th>
                      <th className={adminTableCellClass}>{t('admin.status')}</th>
                      <th className={adminTableCellClass}>{t('xfer.colAccess')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => {
                      if (item.kind === 'ownership') {
                        const ch = item.row;
                        const prop = properties.find((p) => p.id === ch.property_id);
                        const aptLabel = prop
                          ? formatPropertyIdentity(prop, t)
                          : propertyLabel(ch.property_id);
                        const fromName = ch.from_owner_name || ch.from_owner_email || '—';
                        const toName = ch.to_owner_name || ch.to_owner_email || '—';
                        const applicant = ch.submitted_by_email || ch.from_owner_email || '—';
                        return (
                          <tr
                            key={`own-${ch.id}`}
                            className={`${adminTableRowClass} cursor-pointer`}
                            tabIndex={0}
                            onClick={() => {
                              setDetailKind('ownership');
                              setDetailId(ch.id);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setDetailKind('ownership');
                                setDetailId(ch.id);
                              }
                            }}
                          >
                            {renderAptCell(ch.property_id, aptLabel, applicant)}
                            <td className={adminTableCellClass}>
                              <div className="mb-1">
                                <StatusBadge tone="info" label={t('xfer.kindOwnership')} />
                              </div>
                              <span className="text-secondary">{fromName}</span>
                              <span className="mx-1 text-muted">→</span>
                              <span className="text-foreground">{toName}</span>
                              <div className="text-xs text-muted">{ch.to_owner_email}</div>
                            </td>
                            <td className={`${adminTableCellClass} tabular-nums text-secondary`}>
                              {formatOwnerDateTime(ch.created_at, locale)}
                            </td>
                            <td className={adminTableCellClass}>
                              <StatusBadge
                                tone={statusTone(ch.status)}
                                label={statusLabel(ch.status)}
                              />
                            </td>
                            <td className={adminTableCellClass}>
                              <span className="text-muted">—</span>
                            </td>
                          </tr>
                        );
                      }
                      const ch = item.row;
                      const prop = properties.find((p) => p.id === ch.property_id);
                      const aptLabel = prop
                        ? formatPropertyIdentity(prop, t)
                        : propertyLabel(ch.property_id);
                      const owner = ownerById.get(ch.registry_people_id);
                      const fromName = ch.old_email || '—';
                      const toName = owner
                        ? `${ownerDisplayName(owner, ch.new_email)}`
                        : ch.new_email;
                      const access = accessColumnState(ch);
                      return (
                        <tr
                          key={`acc-${ch.id}`}
                          className={`${adminTableRowClass} cursor-pointer`}
                          tabIndex={0}
                          onClick={() => {
                            setDetailKind('access');
                            setDetailId(ch.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDetailKind('access');
                              setDetailId(ch.id);
                            }
                          }}
                        >
                          {renderAptCell(
                            ch.property_id,
                            aptLabel,
                            owner
                              ? ownerDisplayName(owner, ch.old_email || ch.new_email)
                              : null,
                          )}
                          <td className={adminTableCellClass}>
                            <div className="mb-1">
                              <StatusBadge tone="neutral" label={t('xfer.kindAccessEmail')} />
                            </div>
                            <span className="text-secondary">{fromName}</span>
                            <span className="mx-1 text-muted">→</span>
                            <span className="text-foreground">{ch.new_email}</span>
                            {toName !== ch.new_email ? (
                              <div className="text-xs text-muted">{toName}</div>
                            ) : null}
                          </td>
                          <td className={`${adminTableCellClass} tabular-nums text-secondary`}>
                            {formatOwnerDateTime(ch.confirmed_at || ch.created_at, locale)}
                          </td>
                          <td className={adminTableCellClass}>
                            <StatusBadge
                              tone={statusTone(ch.status)}
                              label={statusLabel(ch.status)}
                            />
                          </td>
                          <td
                            className={adminTableCellClass}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {access.kind === 'invite' && canManage ? (
                              <AdminSecondaryButton
                                type="button"
                                disabled={inviteBusyId != null}
                                onClick={() => void handleInvite(ch)}
                              >
                                {inviteBusyId === ch.id ? t('common.saving') : t('xfer.inviteSend')}
                              </AdminSecondaryButton>
                            ) : access.kind === 'sent' ? (
                              <span className="inline-flex rounded-lg bg-accent-bg px-2.5 py-1 text-xs font-medium text-accent">
                                {t('xfer.inviteSent')}
                              </span>
                            ) : access.kind === 'active' ? (
                              <span className="text-xs font-medium text-success">{access.label}</span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {panelTab === 'create' && canManage ? (
          <form onSubmit={(e) => void handleCreate(e)} className="mt-4 max-w-xl space-y-4">
            <label className="grid gap-1 text-sm text-secondary">
              {t('xfer.adminStepApt')}
              <ApartmentCombobox
                className="mt-0"
                properties={properties}
                value={createPropertyId}
                onChange={setCreatePropertyId}
                required
              />
            </label>

            <label className="grid gap-1 text-sm text-secondary">
              {t('xfer.currentAccessEmail')}
              <div className="rounded-xl border border-border bg-accent-bg/40 px-3 py-2.5 text-sm text-foreground">
                {!currentAccess
                  ? t('xfer.currentAccessPlaceholder')
                  : currentAccess.ok
                    ? currentAccess.email
                    : currentAccess.reason}
              </div>
            </label>

            <label className="grid gap-1 text-sm text-secondary">
              {t('xfer.newOwnerEmail')}
              <input
                type="email"
                required
                className={adminFieldClass}
                placeholder="name@example.com"
                value={createNewEmail}
                onChange={(e) => setCreateNewEmail(e.target.value)}
                disabled={!currentAccess || !currentAccess.ok}
              />
            </label>

            <p className="text-xs text-muted">{t('xfer.accessSwitchHint')}</p>

            <AdminPrimaryButton type="submit" disabled={busy || !currentAccess || !currentAccess.ok}>
              {busy ? t('common.saving') : t('xfer.submitAdmin')}
            </AdminPrimaryButton>
          </form>
        ) : null}
      </div>

      <WorkplaceCardShell
        open={detailAccess != null || detailOwnership != null}
        title={
          detailOwnership ? t('xfer.requestDetailOwnership') : t('xfer.requestDetail')
        }
        onClose={closeDetail}
        footer={
          detailOwnership && canManage && ownershipFilterBucket(detailOwnership.status) === 'pending' ? (
            <div className="flex flex-wrap gap-2">
              <AdminSecondaryButton
                type="button"
                disabled={busy}
                onClick={() => void handleRejectOwnership(detailOwnership)}
              >
                {t('xfer.cancelRequest')}
              </AdminSecondaryButton>
              <AdminPrimaryButton
                type="button"
                disabled={busy}
                onClick={() => void handleApproveOwnership(detailOwnership)}
              >
                {busy ? t('common.saving') : t('xfer.confirmOwnership')}
              </AdminPrimaryButton>
            </div>
          ) : detailAccess && canManage && detailAccess.status === 'pending' ? (
            <div className="flex flex-wrap gap-2">
              <AdminSecondaryButton
                type="button"
                disabled={busy}
                onClick={() => void handleCancel(detailAccess)}
              >
                {t('xfer.cancelRequest')}
              </AdminSecondaryButton>
              <AdminPrimaryButton
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm(detailAccess)}
              >
                {busy ? t('common.saving') : t('xfer.confirmAccess')}
              </AdminPrimaryButton>
            </div>
          ) : detailAccess && canManage && detailAccess.status === 'confirmed' ? (
            <div className="flex flex-wrap gap-2">
              {accessColumnState(detailAccess).kind === 'invite' ? (
                <AdminPrimaryButton
                  type="button"
                  disabled={inviteBusyId != null}
                  onClick={() => void handleInvite(detailAccess)}
                >
                  {inviteBusyId === detailAccess.id ? t('common.saving') : t('xfer.inviteSend')}
                </AdminPrimaryButton>
              ) : (
                <span className="text-sm text-secondary">{accessColumnState(detailAccess).label}</span>
              )}
              <AdminSecondaryButton type="button" onClick={closeDetail}>
                {t('common.close')}
              </AdminSecondaryButton>
            </div>
          ) : (
            <AdminSecondaryButton type="button" onClick={closeDetail}>
              {t('common.close')}
            </AdminSecondaryButton>
          )
        }
      >
        {detailOwnership ? (
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-secondary">{t('admin.aptLabel')}: </span>
              {(() => {
                const prop = properties.find((p) => p.id === detailOwnership.property_id);
                const label = prop
                  ? formatPropertyIdentity(prop, t)
                  : propertyLabel(detailOwnership.property_id);
                if (!onOpenBook) return label;
                return (
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => openBookCard(detailOwnership.property_id)}
                  >
                    {label}
                  </button>
                );
              })()}
            </p>
            <p>
              <span className="text-secondary">{t('xfer.colTransfer')}: </span>
              {(detailOwnership.from_owner_name || detailOwnership.from_owner_email || '—') +
                ' → ' +
                (detailOwnership.to_owner_name || detailOwnership.to_owner_email)}
            </p>
            <p>
              <span className="text-secondary">{t('admin.status')}: </span>
              {statusLabel(detailOwnership.status)}
            </p>
            <p>
              <span className="text-secondary">{t('xfer.colDate')}: </span>
              {formatOwnerDateTime(detailOwnership.created_at, locale)}
            </p>
            {detailOwnership.submitted_by_email ? (
              <p>
                <span className="text-secondary">{t('xfer.currentAccessEmail')}: </span>
                {detailOwnership.submitted_by_email}
              </p>
            ) : null}
            {detailOwnership.note ? (
              <p className="text-secondary whitespace-pre-wrap">{detailOwnership.note}</p>
            ) : null}
            {ownershipFilterBucket(detailOwnership.status) === 'pending' && canManage ? (
              <label className="grid gap-1 text-secondary">
                {t('xfer.rejectReasonPrompt')}
                <textarea
                  className={adminFieldClass}
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={t('xfer.rejectReasonPrompt')}
                />
              </label>
            ) : null}
          </div>
        ) : detailAccess ? (
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-secondary">{t('admin.aptLabel')}: </span>
              {(() => {
                const prop = properties.find((p) => p.id === detailAccess.property_id);
                const label = prop
                  ? formatPropertyIdentity(prop, t)
                  : propertyLabel(detailAccess.property_id);
                if (!onOpenBook) return label;
                return (
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => openBookCard(detailAccess.property_id)}
                  >
                    {label}
                  </button>
                );
              })()}
            </p>
            <p>
              <span className="text-secondary">{t('xfer.colTransfer')}: </span>
              {(detailAccess.old_email || '—') + ' → ' + detailAccess.new_email}
            </p>
            <p>
              <span className="text-secondary">{t('admin.status')}: </span>
              {statusLabel(detailAccess.status)}
            </p>
            <p>
              <span className="text-secondary">{t('xfer.colDate')}: </span>
              {formatOwnerDateTime(detailAccess.confirmed_at || detailAccess.created_at, locale)}
            </p>
            {detailAccess.status === 'pending' && canManage ? (
              <label className="grid gap-1 text-secondary">
                {t('xfer.attestNote')}
                <textarea
                  className={adminFieldClass}
                  rows={2}
                  value={attestNote}
                  onChange={(e) => setAttestNote(e.target.value)}
                  placeholder={t('xfer.attestPlaceholder')}
                />
              </label>
            ) : null}
            <p className="text-xs text-muted">{t('xfer.confirmDoesNotInvite')}</p>
          </div>
        ) : null}
      </WorkplaceCardShell>
    </div>
  );
}
