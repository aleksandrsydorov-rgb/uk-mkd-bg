import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  resolveStaffInvitePublicLink,
  deliverStaffInviteMail,
} from '@/lib/email/staffInviteMail';

describe('resolveStaffInvitePublicLink', () => {
  const prevSite = process.env.NEXT_PUBLIC_SITE_URL;
  const prevAllow = process.env.EMAIL_ALLOW_LOCALHOST_INVITES;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://check.amadeus11.online';
    delete process.env.EMAIL_ALLOW_LOCALHOST_INVITES;
  });

  afterEach(() => {
    if (prevSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = prevSite;
    if (prevAllow === undefined) delete process.env.EMAIL_ALLOW_LOCALHOST_INVITES;
    else process.env.EMAIL_ALLOW_LOCALHOST_INVITES = prevAllow;
  });

  it('rebuilds a public staff invite URL from token via SITE_URL', () => {
    const link = resolveStaffInvitePublicLink({ token: 'abc-token-1' });
    expect(link).toBe('https://check.amadeus11.online/auth/staff-invite?token=abc-token-1');
  });

  it('rejects localhost links when localhost invites are not allowed', () => {
    const link = resolveStaffInvitePublicLink({
      inviteLink: 'http://127.0.0.1:3078/auth/staff-invite?token=abc',
    });
    expect(link).toBeNull();
  });

  it('accepts an already-public staff invite link', () => {
    const link = resolveStaffInvitePublicLink({
      inviteLink: 'https://check.amadeus11.online/auth/staff-invite?token=xyz',
    });
    expect(link).toBe('https://check.amadeus11.online/auth/staff-invite?token=xyz');
  });
});

describe('deliverStaffInviteMail', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns copy_link when no public URL can be resolved', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const result = await deliverStaffInviteMail(
      { rpc } as never,
      {
        inviteId: '00000000-0000-4000-8000-000000000001',
        toEmail: 'engineer@example.com',
        staffName: 'Eng',
        role: 'инженер',
        inviteLink: 'http://localhost:3000/auth/staff-invite?token=x',
        token: null,
        runWorker: false,
      },
    );
    expect(result.delivery).toBe('copy_link');
    expect(result.error).toBe('invite_link_missing_or_non_public');
    expect(rpc).toHaveBeenCalledWith(
      'admin_set_staff_invite_delivery',
      expect.objectContaining({ p_delivery_status: 'copy_link' }),
    );
  });
});
