/**
 * User Activation — people metrics + email↔apartment link registries.
 * Admin RPCs only for list/dashboard; owners call touch_activity (throttled).
 *
 * Link states (mutually exclusive, one per Book owner row with email):
 * - ACCESS_ACTIVE: property_book_owner_row_access_ready
 * - INVITE_SENT: pending invite, not access-active
 * - ACCESS_REVOKED: cabinet_access_revoked_at set (counted with «Без приглашения» in overview)
 * - NOT_INVITED: otherwise
 * «Всего связей» includes revoked rows. Resend invite does not clear revoke;
 * only invite accept clears revoke + restores voting_eligible.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/database.types';
import { isUkAdminRole } from '@/lib/finance';

export const USER_ACTIVATION_MODULE_KEY = 'user_activation' as const;
export const USER_ACTIVATION_MIGRATION = '20261130347900_user_activation_invite_gate_align';

/** Inactivity → DORMANT (days). */
export const USER_ACTIVATION_INACTIVE_DAYS = 30;
/** UI "recently active / online" window (minutes). Not exact session presence. */
export const USER_ACTIVATION_ONLINE_MINUTES = 5;
/** Invited but not registered → needs attention (days). */
export const USER_ACTIVATION_INVITE_STALE_DAYS = 3;
/** Client/server activity heartbeat throttle (minutes). */
export const USER_ACTIVATION_ACTIVITY_THROTTLE_MINUTES = 5;

export type UserActivationState =
  | 'NOT_INVITED'
  | 'INVITED'
  | 'REGISTERED'
  | 'FIRST_LOGIN_DONE'
  | 'ACTIVE'
  | 'DORMANT';

export type UserActivationLinkState =
  | 'NOT_INVITED'
  | 'INVITE_SENT'
  | 'ACCESS_ACTIVE'
  | 'ACCESS_REVOKED';

export type UserActivationLinkStatusFilter =
  | 'all'
  | 'not_invited'
  | 'invite_sent'
  | 'access_active'
  | 'access_revoked';

/**
 * Why invite is blocked in UI — mirrors admin_create_property_invite:
 * formal card approval OR confirmed access-email transfer (not legacy alone).
 */
export type UserActivationInviteBlockReason =
  | 'card_not_approved'
  | 'no_email'
  | 'no_property'
  | 'already_active'
  | 'already_sent';

export type UserActivationFilter =
  | 'all'
  | 'not_invited'
  | 'invited'
  | 'registered'
  | 'first_login'
  | 'active'
  | 'dormant'
  | 'needs_attention'
  | 'never_logged_in';

export type UserActivationPropertyRef = {
  property_id: number;
  apartment_number: string | null;
  section: string | null;
  block: string | null;
  floor?: number | null;
};

export type UserActivationRow = {
  email: string;
  display_name: string;
  properties: UserActivationPropertyRef[];
  has_invite: boolean;
  has_pending_invite: boolean;
  last_invite_at: string | null;
  is_registered: boolean;
  registered_at: string | null;
  email_confirmed_at: string | null;
  first_login_at: string | null;
  last_login_at: string | null;
  last_activity_at: string | null;
  login_count: number;
  activation_state: UserActivationState;
  recently_active: boolean;
  needs_attention: boolean;
  last_reminder_at: string | null;
};

export type UserActivationLinkRow = {
  registry_people_id: number;
  property_id: number;
  apartment_number: string | null;
  section_code: string | null;
  block_code: string | null;
  floor: number | null;
  email: string;
  display_name: string;
  name_missing: boolean;
  /** Display: formal approve or legacy access badge. Not the invite gate. */
  card_approved: boolean;
  /** Same as property_book_card_is_approved — formal Book card approval. */
  invite_card_ok: boolean;
  /** Confirmed access-email transfer — server allows invite without card approve. */
  invite_transfer_ok: boolean;
  access_active: boolean;
  access_revoked: boolean;
  has_pending_invite: boolean;
  is_registered: boolean;
  link_state: UserActivationLinkState;
};

export type UserActivationDashboard = {
  total_owners: number;
  invited: number;
  registered: number;
  first_login_completed: number;
  active_last_30_days: number;
  never_logged_in: number;
  dormant: number;
  activation_percent: number;
  properties_total: number;
  /** Unique apartments with ≥1 active access link (activation numerator N). */
  properties_with_active_owner: number;
  inactive_days: number;
  online_minutes: number;
  /** Email↔apartment links (Book owners with email). Includes revoked. */
  links_total: number;
  links_not_invited: number;
  links_invite_sent: number;
  links_access_active: number;
};

/** Overview KPI keys that open an in-panel drilldown list. */
export type UserActivationOverviewMetric =
  | 'owners'
  | 'registered'
  | 'active_30'
  | 'activation'
  | 'links_total'
  | 'links_not_invited'
  | 'links_invite_sent'
  | 'links_access_active';

export type UserActivationActivationApartmentOwner = {
  email: string;
  display_name: string;
  registry_people_id: number;
  link_state?: UserActivationLinkState;
  access_active?: boolean;
  name_missing?: boolean;
};

export type UserActivationActivationApartmentRow = {
  property_id: number;
  apartment_number: string | null;
  section_code: string | null;
  block_code: string | null;
  floor: number | null;
  access_holders: UserActivationActivationApartmentOwner[];
  /** All Book owner links for the apartment (active + inactive). */
  all_owners?: UserActivationActivationApartmentOwner[];
};

export type UserActivationOverview = {
  metrics: UserActivationDashboard;
  drilldowns: {
    owners: UserActivationRow[];
    registered: UserActivationRow[];
    active_30: UserActivationRow[];
    activation_apartments: UserActivationActivationApartmentRow[];
    links_total: UserActivationLinkRow[];
    links_not_invited: UserActivationLinkRow[];
    links_invite_sent: UserActivationLinkRow[];
    links_access_active: UserActivationLinkRow[];
  };
};

export type UserActivationReminderResult = {
  id: string;
  owner_email: string;
  property_id: number | null;
  reminder_type: string;
  channel: string;
  delivery_status: string;
  invite_token: string | null;
  invite_expires_at: string | null;
};

export function canSeeUserActivationAdmin(role?: string | null) {
  return isUkAdminRole(role);
}

export function activationStateTone(
  state: string,
): 'neutral' | 'info' | 'success' | 'warning' | 'danger' {
  if (state === 'ACTIVE' || state === 'FIRST_LOGIN_DONE' || state === 'ACCESS_ACTIVE') return 'success';
  if (state === 'REGISTERED' || state === 'INVITED' || state === 'INVITE_SENT') return 'info';
  if (state === 'DORMANT') return 'warning';
  // ACCESS_REVOKED is a distinct label — not red «Не приглашён».
  if (state === 'ACCESS_REVOKED') return 'warning';
  if (state === 'SEND_ERROR' || state === 'NOT_READY') return state === 'SEND_ERROR' ? 'danger' : 'warning';
  return 'neutral';
}

export type UserActivationStatusPresentation = {
  /** Canonical display key used for i18n. */
  key:
    | 'NOT_INVITED'
    | 'NOT_READY'
    | 'INVITE_SENT'
    | 'ACCESS_ACTIVE'
    | 'ACCESS_REVOKED'
    | 'SEND_ERROR';
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  /** Optional always-visible reason (gate or send error). */
  reason: string | null;
};

/**
 * Single status for badge + copy across overview drilldowns and activation tables.
 * Never maps ACCESS_REVOKED → «Не приглашён» / danger.
 */
export function presentUserActivationLinkStatus(
  link: UserActivationLinkRow,
  action: {
    kind: 'invite' | 'sent' | 'active';
    enabled: boolean;
    blockReason: UserActivationInviteBlockReason | null;
  },
  opts?: { sendError?: string | null; reasonText?: string | null },
): UserActivationStatusPresentation {
  const sendError = opts?.sendError?.trim() || null;
  if (sendError) {
    return { key: 'SEND_ERROR', tone: 'danger', reason: sendError };
  }
  const state = effectiveUserActivationLinkState(link);
  if (state === 'ACCESS_ACTIVE') {
    return { key: 'ACCESS_ACTIVE', tone: 'success', reason: null };
  }
  if (state === 'INVITE_SENT') {
    return { key: 'INVITE_SENT', tone: 'info', reason: null };
  }
  if (state === 'ACCESS_REVOKED') {
    // Revoked is distinct; invite may still be offered via action column.
    if (action.kind === 'invite' && !action.enabled) {
      return {
        key: 'NOT_READY',
        tone: 'warning',
        reason: opts?.reasonText ?? null,
      };
    }
    return { key: 'ACCESS_REVOKED', tone: 'warning', reason: null };
  }
  // NOT_INVITED
  if (action.kind === 'invite' && !action.enabled) {
    return {
      key: 'NOT_READY',
      tone: 'warning',
      reason: opts?.reasonText ?? null,
    };
  }
  return { key: 'NOT_INVITED', tone: 'neutral', reason: null };
}

/** Display name for people KPIs — never reuse email as the name line. */
export function userActivationPersonDisplayName(
  displayName: string | null | undefined,
  email: string | null | undefined,
  missingLabel: string,
): string {
  const name = String(displayName ?? '').trim();
  const mail = String(email ?? '').trim().toLowerCase();
  if (!name || (mail && name.toLowerCase() === mail)) return missingLabel;
  return name;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = asNumber(value, Number.NaN);
  return Number.isFinite(n) ? n : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function parseProperty(raw: unknown): UserActivationPropertyRef {
  const r = asRecord(raw);
  return {
    property_id: asNumber(r.property_id),
    apartment_number: asNullableString(r.apartment_number),
    section: asNullableString(r.section),
    block: asNullableString(r.block),
    floor: asNullableNumber(r.floor),
  };
}

export function parseUserActivationRow(raw: unknown): UserActivationRow {
  const r = asRecord(raw);
  const props = Array.isArray(r.properties) ? r.properties.map(parseProperty) : [];
  return {
    email: asString(r.email),
    display_name: asString(r.display_name),
    properties: props,
    has_invite: asBoolean(r.has_invite),
    has_pending_invite: asBoolean(r.has_pending_invite),
    last_invite_at: asNullableString(r.last_invite_at),
    is_registered: asBoolean(r.is_registered),
    registered_at: asNullableString(r.registered_at),
    email_confirmed_at: asNullableString(r.email_confirmed_at),
    first_login_at: asNullableString(r.first_login_at),
    last_login_at: asNullableString(r.last_login_at),
    last_activity_at: asNullableString(r.last_activity_at),
    login_count: asNumber(r.login_count),
    activation_state: asString(r.activation_state, 'NOT_INVITED') as UserActivationState,
    recently_active: asBoolean(r.recently_active),
    needs_attention: asBoolean(r.needs_attention),
    last_reminder_at: asNullableString(r.last_reminder_at),
  };
}

export function parseUserActivationLinkRow(raw: unknown): UserActivationLinkRow {
  const r = asRecord(raw);
  const state = asString(r.link_state, 'NOT_INVITED') as UserActivationLinkState;
  const cardApproved = asBoolean(r.card_approved);
  // Fall back: older payloads without invite_* used card_approved (legacy-inclusive) —
  // treat missing invite_card_ok as formal-only false unless explicitly present.
  const inviteCardOk =
    'invite_card_ok' in r ? asBoolean(r.invite_card_ok) : false;
  const inviteTransferOk =
    'invite_transfer_ok' in r ? asBoolean(r.invite_transfer_ok) : false;
  return {
    registry_people_id: asNumber(r.registry_people_id),
    property_id: asNumber(r.property_id),
    apartment_number: asNullableString(r.apartment_number),
    section_code: asNullableString(r.section_code),
    block_code: asNullableString(r.block_code),
    floor: asNullableNumber(r.floor),
    email: asString(r.email),
    display_name: asString(r.display_name),
    name_missing: asBoolean(r.name_missing, !asString(r.display_name).trim()),
    card_approved: cardApproved,
    invite_card_ok: inviteCardOk,
    invite_transfer_ok: inviteTransferOk,
    access_active: asBoolean(r.access_active),
    access_revoked: asBoolean(r.access_revoked),
    has_pending_invite: asBoolean(r.has_pending_invite),
    is_registered: asBoolean(r.is_registered),
    link_state: state,
  };
}

export function parseUserActivationDashboard(raw: unknown): UserActivationDashboard {
  const r = asRecord(raw);
  return {
    total_owners: asNumber(r.total_owners),
    invited: asNumber(r.invited),
    registered: asNumber(r.registered),
    first_login_completed: asNumber(r.first_login_completed),
    active_last_30_days: asNumber(r.active_last_30_days),
    never_logged_in: asNumber(r.never_logged_in),
    dormant: asNumber(r.dormant),
    activation_percent: asNumber(r.activation_percent),
    properties_total: asNumber(r.properties_total),
    properties_with_active_owner: asNumber(r.properties_with_active_owner),
    inactive_days: asNumber(r.inactive_days, USER_ACTIVATION_INACTIVE_DAYS),
    online_minutes: asNumber(r.online_minutes, USER_ACTIVATION_ONLINE_MINUTES),
    links_total: asNumber(r.links_total),
    links_not_invited: asNumber(r.links_not_invited),
    links_invite_sent: asNumber(r.links_invite_sent),
    links_access_active: asNumber(r.links_access_active),
  };
}

export async function fetchUserActivationDashboard(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc('admin_user_activation_dashboard');
  if (error) throw error;
  return parseUserActivationDashboard(data);
}

function parseActivationApartmentOwner(raw: unknown): UserActivationActivationApartmentOwner {
  const hr = asRecord(raw);
  const linkStateRaw = asString(hr.link_state);
  const link_state = (
    ['NOT_INVITED', 'INVITE_SENT', 'ACCESS_ACTIVE', 'ACCESS_REVOKED'] as const
  ).includes(linkStateRaw as UserActivationLinkState)
    ? (linkStateRaw as UserActivationLinkState)
    : undefined;
  return {
    email: asString(hr.email),
    display_name: asString(hr.display_name),
    registry_people_id: asNumber(hr.registry_people_id),
    link_state,
    access_active: 'access_active' in hr ? asBoolean(hr.access_active) : undefined,
    name_missing: 'name_missing' in hr ? asBoolean(hr.name_missing) : undefined,
  };
}

function parseActivationApartmentRow(raw: unknown): UserActivationActivationApartmentRow {
  const r = asRecord(raw);
  const holders = Array.isArray(r.access_holders)
    ? r.access_holders.map(parseActivationApartmentOwner)
    : [];
  const allOwners = Array.isArray(r.all_owners)
    ? r.all_owners.map(parseActivationApartmentOwner)
    : undefined;
  return {
    property_id: asNumber(r.property_id),
    apartment_number: asNullableString(r.apartment_number),
    section_code: asNullableString(r.section_code),
    block_code: asNullableString(r.block_code),
    floor: asNullableNumber(r.floor),
    access_holders: holders,
    all_owners: allOwners,
  };
}

export function parseUserActivationOverview(raw: unknown): UserActivationOverview {
  const root = asRecord(raw);
  const metrics = parseUserActivationDashboard(root.metrics ?? raw);
  const d = asRecord(root.drilldowns);
  const asPeople = (v: unknown) =>
    Array.isArray(v) ? v.map(parseUserActivationRow) : [];
  const asLinks = (v: unknown) =>
    Array.isArray(v) ? v.map(parseUserActivationLinkRow) : [];
  const asApts = (v: unknown) =>
    Array.isArray(v) ? v.map(parseActivationApartmentRow) : [];
  return {
    metrics,
    drilldowns: {
      owners: asPeople(d.owners),
      registered: asPeople(d.registered),
      active_30: asPeople(d.active_30),
      activation_apartments: asApts(d.activation_apartments),
      links_total: asLinks(d.links_total),
      links_not_invited: asLinks(d.links_not_invited),
      links_invite_sent: asLinks(d.links_invite_sent),
      links_access_active: asLinks(d.links_access_active),
    },
  };
}

/** Metrics + drilldown lists from one RPC (counts === array lengths). */
export async function fetchUserActivationOverview(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc('admin_user_activation_overview' as never);
  if (error) throw error;
  return parseUserActivationOverview(data);
}

/** Format activation % from N/M (same values shown as «N of M»). */
export function formatActivationPercent(n: number, m: number): string {
  if (!Number.isFinite(n) || !Number.isFinite(m) || m <= 0) return '0';
  const pct = Math.round((n * 10000) / m) / 100;
  return String(pct);
}

export async function fetchUserActivationList(
  supabase: SupabaseClient<Database>,
  filter: UserActivationFilter,
  search: string,
) {
  const { data, error } = await supabase.rpc('admin_user_activation_list', {
    p_filter: filter,
    p_search: search.trim() || null,
  });
  if (error) throw error;
  return Array.isArray(data) ? data.map(parseUserActivationRow) : [];
}

export async function fetchUserActivationLinks(
  supabase: SupabaseClient<Database>,
  args: {
    mode: 'activation' | 'deactivation';
    status?: UserActivationLinkStatusFilter;
    search?: string;
    section?: string | null;
    block?: string | null;
    floor?: number | null;
  },
) {
  const { data, error } = await supabase.rpc('admin_user_activation_links' as never, {
    p_mode: args.mode,
    p_status: args.status ?? 'all',
    p_search: args.search?.trim() || null,
    p_section: args.section || null,
    p_block: args.block || null,
    p_floor: args.floor ?? null,
  } as never);
  if (error) throw error;
  const rows = data as unknown;
  return Array.isArray(rows) ? rows.map(parseUserActivationLinkRow) : [];
}

export async function revokePropertyOwnerCabinetAccess(
  supabase: SupabaseClient<Database>,
  registryPeopleId: number,
) {
  const { data, error } = await supabase.rpc(
    'admin_revoke_property_owner_cabinet_access' as never,
    { p_registry_people_id: registryPeopleId } as never,
  );
  if (error) throw error;
  return asRecord(data);
}

export async function createUserActivationReminder(
  supabase: SupabaseClient<Database>,
  args: {
    ownerEmail: string;
    reminderType?: string;
    propertyId?: number | null;
    note?: string | null;
    resendInvite?: boolean;
    /** Preferred template locale (recipient unknown → installation/admin UI fallback). */
    locale?: string | null;
  },
): Promise<UserActivationReminderResult> {
  const { data, error } = await supabase.rpc('admin_user_activation_create_reminder', {
    p_owner_email: args.ownerEmail,
    p_reminder_type: args.reminderType ?? 'activation_nudge',
    p_property_id: args.propertyId ?? null,
    p_note: args.note ?? null,
    p_resend_invite: args.resendInvite ?? false,
  });
  if (error) throw error;
  const r = asRecord(data);
  const inviteToken = asNullableString(r.invite_token);
  const result: UserActivationReminderResult = {
    id: asString(r.id),
    owner_email: asString(r.owner_email),
    property_id: r.property_id == null ? null : asNumber(r.property_id),
    reminder_type: asString(r.reminder_type),
    channel: asString(r.channel),
    delivery_status: asString(r.delivery_status),
    invite_token: inviteToken,
    invite_expires_at: asNullableString(r.invite_expires_at),
  };

  try {
    const { emailCoreNotifyUserActivation } = await import('@/lib/emailCoreAdapters');
    const { buildInviteAbsoluteUrl } = await import('@/lib/publicAppUrl');
    const inviteLink = inviteToken ? buildInviteAbsoluteUrl(inviteToken) : null;
    const notify = await emailCoreNotifyUserActivation(supabase, {
      ownerEmail: args.ownerEmail,
      reminderType: result.reminder_type || (args.reminderType ?? 'activation_nudge'),
      propertyId: result.property_id,
      reminderId: result.id,
      inviteLink,
      locale: args.locale ?? null,
    });
    if (notify.honesty === 'QUEUED' || notify.honesty === 'SENT' || notify.honesty === 'ACCEPTED') {
      result.delivery_status = notify.honesty;
    } else if (notify.honesty === 'FAILED') {
      result.delivery_status = 'FAILED';
    } else if (notify.result && !notify.result.ok) {
      /* keep RPC honesty */
    } else if (notify.honesty && result.delivery_status !== 'LOCAL_ONLY') {
      if (
        result.delivery_status === 'PROVIDER_NOT_CONFIGURED' ||
        !result.delivery_status
      ) {
        result.delivery_status = notify.honesty;
      }
    }
  } catch {
    /* keep existing delivery_status */
  }

  return result;
}

/**
 * Invite for a specific email↔apartment link via Book invite RPC (registry_people_id).
 * Prefer this over email-only create so the invite binds the exact Book row.
 */
export async function inviteUserActivationLink(
  supabase: SupabaseClient<Database>,
  link: Pick<UserActivationLinkRow, 'property_id' | 'registry_people_id' | 'email' | 'has_pending_invite'>,
  locale?: string | null,
): Promise<{ delivery_status: string; invite_token: string | null; invite_id: string | null }> {
  let payload: Record<string, unknown> | null = null;

  if (link.has_pending_invite) {
    const { data: invites, error: listErr } = await supabase.rpc('admin_list_property_invites', {
      p_property_id: link.property_id,
    });
    if (listErr) throw listErr;
    const rows = Array.isArray(invites) ? invites : [];
    const pending = rows.find((raw) => {
      const r = asRecord(raw);
      return (
        asString(r.status) === 'pending' &&
        (asNumber(r.registry_people_id) === link.registry_people_id ||
          asString(r.email).toLowerCase() === link.email.toLowerCase())
      );
    });
    if (pending) {
      const { data, error } = await supabase.rpc('admin_resend_property_invite', {
        p_invite_id: asString(asRecord(pending).id),
      });
      if (error) throw error;
      payload = asRecord(data);
    }
  }

  if (!payload) {
    const { data, error } = await supabase.rpc('admin_create_property_invite', {
      p_property_id: link.property_id,
      p_registry_people_id: link.registry_people_id,
    });
    if (error) throw error;
    payload = asRecord(data);
  }

  const inviteId = asNullableString(payload.id);
  const token = asNullableString(payload.token);
  let honesty = asString(payload.delivery_status, 'COPY_LINK');

  if (!inviteId || !token) {
    const err = new Error('invite_link_missing: invite token was not created');
    (err as { code?: string }).code = 'invite_link_missing';
    throw err;
  }

  const { emailCoreNotifyPb1Invite } = await import('@/lib/emailCoreAdapters');
  const { buildInviteAbsoluteUrl, isPublicInviteUrl } = await import('@/lib/publicAppUrl');
  const browserOrigin =
    typeof window !== 'undefined' ? String(window.location?.origin ?? '') : null;
  const inviteLink = buildInviteAbsoluteUrl(token, undefined, browserOrigin);

  if (!isPublicInviteUrl(inviteLink)) {
    try {
      await supabase.rpc('admin_set_property_invite_delivery' as never, {
        p_invite_id: inviteId,
        p_delivery_status: 'FAILED',
        p_delivery_channel: 'email',
      } as never);
    } catch {
      /* ignore */
    }
    const err = new Error(
      'invite_link_not_public: cannot email a localhost/private invite URL — set NEXT_PUBLIC_SITE_URL',
    );
    (err as { code?: string }).code = 'invite_link_not_public';
    throw err;
  }

  try {
    const notify = await emailCoreNotifyPb1Invite(supabase, {
      inviteId,
      toEmail: link.email,
      inviteLink,
      apartment: null,
      locale: locale ?? null,
    });
    honesty = String(notify.honesty ?? honesty);
    if (notify.honesty === 'FAILED' || notify.errorCode) {
      honesty = 'FAILED';
    }
    try {
      await supabase.rpc('admin_set_property_invite_delivery' as never, {
        p_invite_id: inviteId,
        p_delivery_status: honesty,
        p_delivery_channel: honesty === 'COPY_LINK' ? 'copy_link' : 'email',
      } as never);
    } catch {
      /* delivery badge may stay COPY_LINK */
    }
    if (honesty === 'FAILED') {
      const err = new Error(
        notify.errorCode === 'invite_link_missing_or_non_public'
          ? 'invite_link_not_public: email was not sent'
          : 'invite_email_failed: email was not sent',
      );
      (err as { code?: string }).code = notify.errorCode || 'invite_email_failed';
      throw err;
    }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e) throw e;
    honesty = 'FAILED';
    try {
      await supabase.rpc('admin_set_property_invite_delivery' as never, {
        p_invite_id: inviteId,
        p_delivery_status: 'FAILED',
        p_delivery_channel: 'email',
      } as never);
    } catch {
      /* ignore */
    }
    const err = new Error('invite_email_failed: email was not sent');
    (err as { code?: string }).code = 'invite_email_failed';
    throw err;
  }

  return {
    delivery_status: honesty,
    invite_token: token,
    invite_id: inviteId,
  };
}

/** Throttled owner heartbeat — safe to call on account load / interval. */
export async function touchUserActivationActivity(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc('user_activation_touch_activity');
  if (error) throw error;
  return data as Json;
}

export function formatOwnerProperties(properties: UserActivationPropertyRef[]): string {
  if (!properties.length) return '—';
  return properties
    .map((p) => {
      const apt = p.apartment_number?.trim() || String(p.property_id);
      const parts = [apt];
      if (p.section) parts.push(`S${p.section}`);
      if (p.block) parts.push(`B${p.block}`);
      return parts.join(' · ');
    })
    .join(', ');
}

/**
 * Canonical per-owner/email link state for UI (badge + action).
 * Pending invite outranks «not invited» / revoke; access-active always wins.
 */
export function effectiveUserActivationLinkState(
  link: Pick<
    UserActivationLinkRow,
    'link_state' | 'access_active' | 'access_revoked' | 'has_pending_invite'
  > & { inviteSentLocal?: boolean },
): UserActivationLinkState {
  if (link.link_state === 'ACCESS_ACTIVE' || link.access_active) return 'ACCESS_ACTIVE';
  if (
    link.inviteSentLocal ||
    link.has_pending_invite ||
    link.link_state === 'INVITE_SENT'
  ) {
    return 'INVITE_SENT';
  }
  if (link.link_state === 'ACCESS_REVOKED' || link.access_revoked) return 'ACCESS_REVOKED';
  return link.link_state === 'NOT_INVITED' ? 'NOT_INVITED' : link.link_state;
}

export function resolveUserActivationLinkInviteAction(link: UserActivationLinkRow): {
  kind: 'invite' | 'sent' | 'active';
  enabled: boolean;
  blockReason: UserActivationInviteBlockReason | null;
} {
  const state = effectiveUserActivationLinkState(link);
  if (state === 'ACCESS_ACTIVE') {
    return { kind: 'active', enabled: false, blockReason: 'already_active' };
  }
  if (state === 'INVITE_SENT') {
    return { kind: 'sent', enabled: false, blockReason: 'already_sent' };
  }
  const emailOk = Boolean(link.email?.trim()) && link.email.includes('@');
  if (!emailOk) return { kind: 'invite', enabled: false, blockReason: 'no_email' };
  if (!link.property_id) return { kind: 'invite', enabled: false, blockReason: 'no_property' };
  // Same OR as server: formal approve OR confirmed transfer (legacy alone is NOT enough).
  if (!link.invite_card_ok && !link.invite_transfer_ok) {
    return { kind: 'invite', enabled: false, blockReason: 'card_not_approved' };
  }
  return { kind: 'invite', enabled: true, blockReason: null };
}

/**
 * @deprecated Prefer resolveUserActivationLinkInviteAction for per-link rows.
 */
export function resolveUserActivationRowAction(
  row: UserActivationRow,
  approvedPropertyIds: ReadonlySet<number>,
): {
  kind: 'invite' | 'remind';
  resendInvite: boolean;
  enabled: boolean;
  blockReason: UserActivationInviteBlockReason | null;
  propertyId: number | null;
} {
  const emailOk = Boolean(row.email?.trim()) && row.email.includes('@');
  const approvedProp =
    row.properties.find((p) => approvedPropertyIds.has(p.property_id)) ?? null;
  const anyProp = row.properties[0] ?? null;
  const propertyId = approvedProp?.property_id ?? anyProp?.property_id ?? null;

  if (row.is_registered) {
    return {
      kind: 'remind',
      resendInvite: false,
      enabled: true,
      blockReason: null,
      propertyId,
    };
  }

  const kind = row.activation_state === 'NOT_INVITED' ? 'invite' : 'remind';
  let blockReason: UserActivationInviteBlockReason | null = null;
  if (!emailOk) blockReason = 'no_email';
  else if (!propertyId) blockReason = 'no_property';
  else if (!approvedProp) blockReason = 'card_not_approved';

  return {
    kind,
    resendInvite: true,
    enabled: blockReason == null,
    blockReason,
    propertyId: approvedProp?.property_id ?? propertyId,
  };
}
