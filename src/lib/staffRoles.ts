/** Canonical UK staff role values (DB `staff.role`) and UI helpers. */

export const STAFF_ROLE_ADMIN = 'администрация';
export const STAFF_ROLE_ACCOUNTANT = 'бухгалтер';
export const STAFF_ROLE_ENGINEER = 'инженер';
export const STAFF_ROLE_CLEANER = 'уборщик';
export const STAFF_ROLE_GUARD = 'охрана';
export const STAFF_ROLE_GARDENER = 'садовник';

/** Ordered options for the personnel form (value = DB role). */
export const STAFF_ROLE_OPTIONS = [
  { value: STAFF_ROLE_ADMIN },
  { value: STAFF_ROLE_ACCOUNTANT },
  { value: STAFF_ROLE_ENGINEER },
  { value: STAFF_ROLE_CLEANER },
  { value: STAFF_ROLE_GARDENER },
  { value: STAFF_ROLE_GUARD },
] as const;

export type StaffRoleValue = (typeof STAFF_ROLE_OPTIONS)[number]['value'];

export function isUkAdminRole(role?: string | null) {
  return role === STAFF_ROLE_ADMIN;
}

export function isUkAccountantRole(role?: string | null) {
  return role === STAFF_ROLE_ACCOUNTANT;
}

export function isEngineerRole(role?: string | null) {
  return role === STAFF_ROLE_ENGINEER;
}

export function isCleanerRole(role?: string | null) {
  return role === STAFF_ROLE_CLEANER;
}

export function isGardenerRole(role?: string | null) {
  return role === STAFF_ROLE_GARDENER;
}

export function isGuardRoleValue(role?: string | null) {
  return role === STAFF_ROLE_GUARD;
}

/** Engineer + gardener + cleaner: own expense submit / my-expenses workplace. */
export function isFieldExpenseStaffRole(role?: string | null) {
  return isEngineerRole(role) || isGardenerRole(role) || isCleanerRole(role);
}

/** Normalize a workplace role used to isolate «Мои расходы» per cabinet. */
export function normalizeFieldExpenseCabinetRole(role?: string | null): string | null {
  if (isEngineerRole(role) || isGardenerRole(role) || isCleanerRole(role)) {
    return String(role).trim();
  }
  return null;
}

/** Map request work category → field cabinet role for legacy expense scoping. */
export function fieldExpenseRoleFromRequestCategory(category?: string | null): string | null {
  const c = String(category ?? '').trim().toLowerCase();
  if (c === 'озеленение') return STAFF_ROLE_GARDENER;
  if (c === 'уборка') return STAFF_ROLE_CLEANER;
  if (c === 'сантехника' || c === 'электрика' || c === 'отопление' || c === 'другое') {
    return STAFF_ROLE_ENGINEER;
  }
  return null;
}

/**
 * Whether an expense belongs to the open staff cabinet.
 * Prefer stamped `created_as_role`; else inferred WO category; else primary field cabinet only.
 */
export function ukExpenseBelongsToCabinet(args: {
  createdBy?: string | null;
  createdAsRole?: string | null;
  inferredRole?: string | null;
  sessionEmail: string;
  cabinetRole?: string | null;
  primaryFieldRole?: string | null;
}): boolean {
  const email = args.sessionEmail.trim().toLowerCase();
  if (!email) return false;
  if ((args.createdBy ?? '').trim().toLowerCase() !== email) return false;

  const cabinet = normalizeFieldExpenseCabinetRole(args.cabinetRole);
  if (!cabinet) return true;

  const stamped = normalizeFieldExpenseCabinetRole(args.createdAsRole);
  if (stamped) return stamped === cabinet;

  const inferred = normalizeFieldExpenseCabinetRole(args.inferredRole);
  if (inferred) return inferred === cabinet;

  const primary = normalizeFieldExpenseCabinetRole(args.primaryFieldRole);
  return primary === cabinet;
}

export function isAllowedStaffRoleValue(role?: string | null) {
  const r = String(role ?? '').trim();
  return STAFF_ROLE_OPTIONS.some((o) => o.value === r);
}
