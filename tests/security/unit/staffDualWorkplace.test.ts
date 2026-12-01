import { describe, expect, it } from 'vitest';
import {
  canAccessGuardWorkplace,
  canAccessUkWorkplace,
  hasDualCabinetAccess,
  resolveStaffHome,
  staffEffectiveRoles,
  staffHasRole,
  type AccessProfile,
  type StaffRecord,
} from '@/lib/access';

function profile(partial: Partial<AccessProfile> & { staff?: StaffRecord | null }): AccessProfile {
  return {
    email: 'a@example.com',
    properties: [],
    guestProperties: [],
    staff: null,
    isStaff: false,
    isOwner: false,
    isGuest: false,
    ...partial,
  };
}

describe('staff dual workplaces', () => {
  it('treats secondary охрана as guard access', () => {
    const staff: StaffRecord = {
      id: 1,
      name: 'Ivan',
      role: 'инженер',
      phone: null,
      active: true,
      secondary_roles: ['охрана'],
    };
    const access = profile({ staff, isStaff: true });
    expect(staffEffectiveRoles(staff)).toEqual(['инженер', 'охрана']);
    expect(staffHasRole(staff, 'охрана')).toBe(true);
    expect(canAccessGuardWorkplace(access)).toBe(true);
    expect(canAccessUkWorkplace(access)).toBe(true);
    expect(hasDualCabinetAccess(access)).toBe(true);
    expect(resolveStaffHome(access)).toBe('/admin');
  });

  it('keeps primary guard on /guard when no UK secondary', () => {
    const staff: StaffRecord = {
      id: 2,
      name: 'Petar',
      role: 'охрана',
      phone: null,
      active: true,
      secondary_roles: [],
    };
    const access = profile({ staff, isStaff: true });
    expect(canAccessGuardWorkplace(access)).toBe(true);
    expect(canAccessUkWorkplace(access)).toBe(false);
    expect(resolveStaffHome(access)).toBe('/guard');
  });

  it('pairs guard with owner cabinet', () => {
    const staff: StaffRecord = {
      id: 3,
      name: 'Maria',
      role: 'охрана',
      phone: null,
      active: true,
      secondary_roles: [],
    };
    const access = profile({
      staff,
      isStaff: true,
      isOwner: true,
      properties: [{ id: 10 } as AccessProfile['properties'][number]],
    });
    expect(hasDualCabinetAccess(access)).toBe(true);
    expect(resolveStaffHome(access)).toBe('/guard');
  });
});
