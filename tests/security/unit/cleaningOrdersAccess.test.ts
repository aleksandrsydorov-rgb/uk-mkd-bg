import { describe, expect, it } from 'vitest';
import { canAccessCleaningOrders, canSeeCleaningAdmin } from '@/lib/cleaning';
import { buildCleanerNavGroups, type AdminNavFlags } from '@/lib/adminNav';

const baseFlags: AdminNavFlags = {
  isComplexAdmin: false,
  showMyTasks: true,
  showAvailableRequests: true,
  showInventoryStaff: false,
  showApartments: false,
  showBook: false,
  showTransfers: false,
  showServiceLock: false,
  showSecurity: false,
  showCleaning: true,
  showInventory: false,
  showWater: false,
  showElectricity: false,
  showWaterFinance: false,
  showElectricityFinance: false,
  showSupportFee: false,
  showOwnerDeposit: false,
  showCapital: false,
  showInternet: false,
  showInternetFinance: false,
  showExpenses: false,
  showMyExpenses: false,
  showReadings: false,
  showEngineerInternet: false,
  showBudget: false,
  showTariffs: false,
  showReporting: false,
  showRequests: false,
  showWorkOrders: false,
  showAnnouncements: false,
  showPolls: false,
  showChat: false,
  showMeetings: false,
  showDocuments: false,
  showLegalDocuments: false,
  showStaff: false,
  showSettings: true,
  showNotifications: false,
  showInitialSetup: false,
  showPlatform: false,
  showUserActivation: false,
};

describe('cleaning orders cabinet access', () => {
  it('lets cleaners and admins access orders; only admin creates via admin gate', () => {
    expect(canAccessCleaningOrders('уборщик')).toBe(true);
    expect(canAccessCleaningOrders('администрация')).toBe(true);
    expect(canAccessCleaningOrders('инженер')).toBe(false);
    expect(canSeeCleaningAdmin('уборщик')).toBe(false);
    expect(canSeeCleaningAdmin('администрация')).toBe(true);
  });

  it('puts apartment cleaning leaf in cleaner nav when showCleaning is on', () => {
    const groups = buildCleanerNavGroups(baseFlags);
    expect(groups.map((g) => g.id)).toContain('cleaning');
    expect(groups.find((g) => g.id === 'cleaning')?.items).toEqual(['уборка']);
  });

  it('keeps apartment cleaning and complex claimable requests as separate nav leaves', () => {
    const groups = buildCleanerNavGroups(baseFlags);
    expect(groups.find((g) => g.id === 'availableRequests')?.items).toEqual([
      'доступные_заявки',
    ]);
    expect(groups.find((g) => g.id === 'cleaning')?.items).toEqual(['уборка']);
    const flat = groups.flatMap((g) => g.items);
    expect(flat.filter((id) => id === 'уборка')).toHaveLength(1);
    expect(flat.filter((id) => id === 'доступные_заявки')).toHaveLength(1);
  });

  it('puts my expenses leaf in cleaner nav when showMyExpenses is on', () => {
    const groups = buildCleanerNavGroups({ ...baseFlags, showMyExpenses: true });
    expect(groups.map((g) => g.id)).toContain('myexpenses');
    expect(groups.find((g) => g.id === 'myexpenses')?.items).toEqual(['мои_расходы']);
  });
});

