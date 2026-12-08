import { describe, expect, it } from 'vitest';
import {
  buildAdminNavGroups,
  buildStaffNavGroups,
  isAdminNavLeafActive,
  resolveDualEntryNavGroupId,
  type AdminNavFlags,
} from '@/lib/adminNav';

const allOn: AdminNavFlags = {
  isComplexAdmin: true,
  showMyTasks: true,
  showAvailableRequests: false,
  showInventoryStaff: true,
  showApartments: true,
  showBook: true,
  showTransfers: true,
  showServiceLock: true,
  showSecurity: true,
  showCleaning: true,
  showInventory: true,
  showWater: true,
  showElectricity: true,
  showWaterFinance: true,
  showElectricityFinance: true,
  showInternetFinance: true,
  showSupportFee: true,
  showOwnerDeposit: true,
  showCapital: true,
  showInternet: true,
  showExpenses: true,
  showMyExpenses: false,
  showReadings: false,
  showEngineerInternet: false,
  showBudget: true,
  showTariffs: true,
  showReporting: true,
  showRequests: true,
  showWorkOrders: true,
  showAnnouncements: true,
  showPolls: true,
  showChat: true,
  showMeetings: true,
  showDocuments: true,
  showLegalDocuments: true,
  showStaff: true,
  showSettings: true,
  showNotifications: true,
  showInitialSetup: true,
  showPlatform: true,
  showUserActivation: true,
};

describe('R1-UX admin/staff navigation groups', () => {
  it('admin has approved top-level groups when fully enabled', () => {
    const groups = buildAdminNavGroups(allOn);
    expect(groups.map((g) => g.id)).toEqual([
      'overview',
      'objects',
      'finance',
      'economy',
      'utilities',
      'services',
      'operations',
      'comms',
      'docs',
      'system',
    ]);
    expect(groups).toHaveLength(10);
    expect(groups.find((g) => g.id === 'services')?.items).toEqual(['охрана', 'уборка']);
    expect(groups.find((g) => g.id === 'operations')?.items).not.toContain('охрана');
    expect(groups.find((g) => g.id === 'operations')?.items).not.toContain('уборка');
    // RC8+: Meetings is a docs leaf when enabled; decisions stay out of top nav.
    const leaves = groups.flatMap((g) => g.items);
    expect(leaves).toContain('собрания');
    expect(leaves).not.toContain('решения');
    expect(groups.find((g) => g.id === 'docs')?.items).toEqual(['собрания', 'документы', 'правни']);
    // Same modules appear in Finance (finance tab) and Utilities (meters tab).
    expect(groups.find((g) => g.id === 'utilities')?.items).toContain('электроэнергия');
    expect(groups.find((g) => g.id === 'utilities')?.items).toContain('вода');
    expect(groups.find((g) => g.id === 'finance')?.items).toContain('электроэнергия');
    expect(groups.find((g) => g.id === 'finance')?.items).toContain('вода');
    expect(groups.find((g) => g.id === 'finance')?.items).not.toContain('тарифы');
    expect(groups.find((g) => g.id === 'objects')?.items).not.toContain('блокировка');
    expect(groups.find((g) => g.id === 'system')?.items).not.toContain('активация');
    expect(groups.find((g) => g.id === 'finance')?.items).toContain('такса');
    expect(groups.find((g) => g.id === 'finance')?.items).toContain('депозит');
    expect(groups.find((g) => g.id === 'finance')?.items).toContain('капремонт');
    expect(groups.find((g) => g.id === 'economy')?.items).toEqual([
      'такса',
      'капремонт',
      'расходы',
      'бюджет',
      'тарифы',
      'блокировка',
      'активация',
      'отчётность',
    ]);
  });

  it('omits economy group when none of its leaves are allowed', () => {
    const groups = buildAdminNavGroups({
      ...allOn,
      showSupportFee: false,
      showOwnerDeposit: false,
      showCapital: false,
      showExpenses: false,
      showMyExpenses: false,
      showReadings: false,
      showBudget: false,
      showTariffs: false,
      showServiceLock: false,
      showUserActivation: false,
      showReporting: false,
    });
    expect(groups.find((g) => g.id === 'economy')).toBeUndefined();
    expect(groups.find((g) => g.id === 'finance')?.items).toEqual([
      'вода',
      'электроэнергия',
      'интернет',
    ]);
  });

  it('omits water/electricity from finance when only utilities flags are on', () => {
    const groups = buildAdminNavGroups({
      ...allOn,
      showWaterFinance: false,
      showElectricityFinance: false,
    });
    expect(groups.find((g) => g.id === 'finance')?.items).not.toContain('вода');
    expect(groups.find((g) => g.id === 'finance')?.items).not.toContain('электроэнергия');
    expect(groups.find((g) => g.id === 'utilities')?.items).toContain('вода');
    expect(groups.find((g) => g.id === 'utilities')?.items).toContain('электроэнергия');
  });

  it('admin omits empty groups when modules/permissions are off', () => {
    const groups = buildAdminNavGroups({
      ...allOn,
      showMeetings: false,
      showDocuments: false,
      showLegalDocuments: false,
      showAnnouncements: false,
      showPolls: false,
      showChat: false,
      showWater: false,
      showElectricity: false,
      showWaterFinance: false,
      showElectricityFinance: false,
      showInternet: false,
    });
    expect(groups.find((g) => g.id === 'docs')).toBeUndefined();
    expect(groups.find((g) => g.id === 'comms')).toBeUndefined();
    expect(groups.find((g) => g.id === 'utilities')).toBeUndefined();
    // Services remains when security/cleaning are still on.
    expect(groups.find((g) => g.id === 'services')?.items).toEqual(['охрана', 'уборка']);
  });

  it('omits services group when security and cleaning are off', () => {
    const groups = buildAdminNavGroups({
      ...allOn,
      showSecurity: false,
      showCleaning: false,
    });
    expect(groups.find((g) => g.id === 'services')).toBeUndefined();
    expect(groups.find((g) => g.id === 'operations')?.items).not.toContain('охрана');
    expect(groups.find((g) => g.id === 'operations')?.items).not.toContain('уборка');
  });

  it('admin shows Meetings alone under docs when documents module is off', () => {
    const groups = buildAdminNavGroups({
      ...allOn,
      showMeetings: true,
      showDocuments: false,
      showLegalDocuments: false,
    });
    expect(groups.find((g) => g.id === 'docs')?.items).toEqual(['собрания']);
  });

  it('staff nav is capability-filtered and capped at 6 groups', () => {
    const full = buildStaffNavGroups({ ...allOn, isComplexAdmin: false });
    expect(full.length).toBeLessThanOrEqual(6);
    expect(full[0]?.id).toBe('overview');

    const restricted = buildStaffNavGroups({
      ...allOn,
      isComplexAdmin: false,
      showMyTasks: false,
      showInventoryStaff: false,
      showApartments: false,
      showBook: false,
      showTransfers: false,
      showServiceLock: false,
      showSupportFee: false,
      showOwnerDeposit: false,
      showCapital: false,
      showExpenses: false,
      showMyExpenses: false,
      showReadings: false,
      showBudget: false,
      showTariffs: false,
      showUserActivation: false,
      showReporting: false,
      showRequests: true,
      showWorkOrders: false,
      showWater: false,
      showElectricity: false,
      showWaterFinance: false,
      showElectricityFinance: false,
      showInternet: false,
      showInternetFinance: false,
      showCleaning: false,
      showSecurity: false,
      showInventory: false,
      showAnnouncements: false,
      showPolls: false,
      showChat: false,
      showMeetings: false,
      showDocuments: false,
      showStaff: false,
      showSettings: true,
    });
    expect(restricted.map((g) => g.id)).toEqual(['overview', 'maintenance', 'settings']);
    expect(restricted.find((g) => g.id === 'maintenance')?.items).toEqual(['заявки']);
  });

  it('staff with no permissions besides overview keeps a usable shell', () => {
    const emptyish = buildStaffNavGroups({
      ...allOn,
      isComplexAdmin: false,
      showMyTasks: false,
      showInventoryStaff: false,
      showApartments: false,
      showBook: false,
      showTransfers: false,
      showServiceLock: false,
      showSecurity: false,
      showCleaning: false,
      showInventory: false,
      showWater: false,
      showElectricity: false,
      showWaterFinance: false,
      showSupportFee: false,
      showOwnerDeposit: false,
      showCapital: false,
      showInternet: false,
      showInternetFinance: false,
      showElectricityFinance: false,
      showExpenses: false,
      showMyExpenses: false,
      showReadings: false,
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
      showStaff: false,
      showSettings: false,
      showNotifications: false,
      showInitialSetup: false,
      showPlatform: false,
      showUserActivation: false,
    });
    expect(emptyish.map((g) => g.id)).toEqual(['overview']);
  });

  it('dual-entry active leaf follows section + finance/utilities group, not the other twin', () => {
    const groups = buildAdminNavGroups(allOn);
    expect(resolveDualEntryNavGroupId({ section: 'вода', tab: 'finance', groups })).toBe('finance');
    expect(resolveDualEntryNavGroupId({ section: 'вода', tab: 'overview', groups })).toBe('utilities');
    expect(resolveDualEntryNavGroupId({ section: 'электроэнергия', tab: 'meter', groups })).toBe(
      'utilities',
    );
    expect(resolveDualEntryNavGroupId({ section: 'интернет', tab: 'finance', groups })).toBe('finance');
    expect(resolveDualEntryNavGroupId({ section: 'интернет', tab: 'operations', groups })).toBe(
      'utilities',
    );
    expect(resolveDualEntryNavGroupId({ section: 'такса', tab: 'finance', groups })).toBe('finance');
    expect(resolveDualEntryNavGroupId({ section: 'такса', tab: 'overview', groups })).toBe('economy');
    expect(resolveDualEntryNavGroupId({ section: 'капремонт', tab: 'finance', groups })).toBe('finance');
    expect(resolveDualEntryNavGroupId({ section: 'капремонт', tab: 'overview', groups })).toBe('economy');

    expect(
      isAdminNavLeafActive({
        section: 'вода',
        groupId: 'finance',
        activeSection: 'вода',
        tab: 'finance',
      }),
    ).toBe(true);
    expect(
      isAdminNavLeafActive({
        section: 'вода',
        groupId: 'utilities',
        activeSection: 'вода',
        tab: 'finance',
      }),
    ).toBe(false);
    expect(
      isAdminNavLeafActive({
        section: 'вода',
        groupId: 'utilities',
        activeSection: 'вода',
        tab: 'overview',
      }),
    ).toBe(true);
    expect(
      isAdminNavLeafActive({
        section: 'вода',
        groupId: 'finance',
        activeSection: 'вода',
        tab: 'overview',
      }),
    ).toBe(false);
  });

  it('staff dual-entry metering group is maintenance, not utilities', () => {
    const groups = buildStaffNavGroups({ ...allOn, isComplexAdmin: false });
    expect(resolveDualEntryNavGroupId({ section: 'вода', tab: 'readings', groups })).toBe(
      'maintenance',
    );
    expect(resolveDualEntryNavGroupId({ section: 'вода', tab: 'finance', groups })).toBe('finance');
  });

  it('staff keeps polls in Communication and meetings/docs outside it', () => {
    const groups = buildStaffNavGroups({
      ...allOn,
      isComplexAdmin: false,
      // Shrink other groups so comms + docs survive the 6-group cap.
      showMyTasks: false,
      showInventoryStaff: false,
      showApartments: false,
      showBook: false,
      showTransfers: false,
      showSupportFee: false,
      showOwnerDeposit: false,
      showCapital: false,
      showWaterFinance: false,
      showElectricityFinance: false,
      showInternetFinance: false,
      showExpenses: false,
      showMyExpenses: false,
      showReadings: false,
      showBudget: false,
      showTariffs: false,
      showServiceLock: false,
      showUserActivation: false,
      showReporting: false,
      showWater: false,
      showElectricity: false,
      showInternet: false,
      showInventory: false,
      showWorkOrders: false,
      showSecurity: false,
      showCleaning: false,
      showRequests: true,
      showAnnouncements: true,
      showPolls: true,
      showChat: true,
      showMeetings: true,
      showDocuments: true,
      showSettings: true,
    });
    const comms = groups.find((g) => g.id === 'comms');
    const docs = groups.find((g) => g.id === 'docs');
    expect(comms?.items).toEqual(['объявления', 'опросы', 'чат']);
    expect(comms?.items).not.toContain('собрания');
    expect(comms?.items).not.toContain('документы');
    expect(docs?.items).toEqual(['собрания', 'документы']);
  });
});
