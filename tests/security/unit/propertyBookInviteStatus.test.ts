import { describe, expect, it } from 'vitest';
import { resolveBookInviteRowState } from '@/lib/propertyBookInviteStatus';

describe('resolveBookInviteRowState', () => {
  it('shows access active from owner row, not merely accepted invite', () => {
    expect(
      resolveBookInviteRowState(
        { voting_eligible: true, cabinet_access_revoked: false },
        { id: '1', status: 'accepted' },
      ),
    ).toEqual({ kind: 'access_active' });

    expect(
      resolveBookInviteRowState(
        { voting_eligible: false, cabinet_access_revoked: false },
        { id: '1', status: 'accepted' },
      ),
    ).toEqual({
      kind: 'invite',
      status: 'accepted',
      invite: { id: '1', status: 'accepted' },
    });
  });

  it('keeps pending invite primary while still flagging prior revoke', () => {
    expect(
      resolveBookInviteRowState(
        { voting_eligible: false, cabinet_access_revoked: true },
        { id: '2', status: 'pending' },
      ),
    ).toEqual({
      kind: 'pending',
      invite: { id: '2', status: 'pending' },
      wasRevoked: true,
    });
  });

  it('shows access revoked when no pending invite remains', () => {
    expect(
      resolveBookInviteRowState(
        { voting_eligible: false, cabinet_access_revoked: true },
        { id: '3', status: 'revoked' },
      ),
    ).toEqual({ kind: 'access_revoked' });
  });
});
