/**
 * Book card «Invitations» row state — aligned with User Activation link_state:
 * access_active (voting_eligible, not revoked) beats invite.accepted;
 * pending invite outranks revoke so the primary action stays «accept/resend».
 */

export type BookInviteRecord = {
  id: string;
  status: string;
  delivery_status?: string | null;
};

export type BookOwnerAccessFields = {
  voting_eligible?: boolean | null;
  cabinet_access_revoked?: boolean | null;
};

export type BookInviteRowState =
  | { kind: 'access_active' }
  | { kind: 'pending'; invite: BookInviteRecord; wasRevoked: boolean }
  | { kind: 'access_revoked' }
  | { kind: 'invite'; status: 'accepted' | 'revoked' | 'expired' | string; invite: BookInviteRecord }
  | { kind: 'not_sent' };

export function bookOwnerAccessActive(owner: BookOwnerAccessFields): boolean {
  return Boolean(owner.voting_eligible) && !owner.cabinet_access_revoked;
}

export function resolveBookInviteRowState(
  owner: BookOwnerAccessFields,
  latest: BookInviteRecord | null | undefined,
): BookInviteRowState {
  if (bookOwnerAccessActive(owner)) {
    return { kind: 'access_active' };
  }
  const status = String(latest?.status ?? '').toLowerCase();
  const wasRevoked = Boolean(owner.cabinet_access_revoked);
  if (latest && status === 'pending') {
    return { kind: 'pending', invite: latest, wasRevoked };
  }
  if (wasRevoked) {
    return { kind: 'access_revoked' };
  }
  if (latest && status) {
    return { kind: 'invite', status, invite: latest };
  }
  return { kind: 'not_sent' };
}
