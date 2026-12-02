import { escapeIlike, normalizeEmail } from '@/lib/email';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import {
  isAllowedStaffRoleValue,
  STAFF_ROLE_GUARD,
} from '@/lib/staffRoles';
import { isGuardRole, staffHomePath } from '@/lib/security';

export type Property = Database['public']['Tables']['properties']['Row'];

export interface StaffRecord {
  id: number;
  name: string;
  role: string;
  phone: string | null;
  active: boolean | null;
  email?: string | null;
  secondary_roles?: string[] | null;
}

export interface AccessProfile {
  email: string;
  properties: Property[];
  guestProperties: Property[];
  staff: StaffRecord | null;
  isStaff: boolean;
  isOwner: boolean;
  isGuest: boolean;
}

/** Unique primary + secondary roles for a staff row. */
export function staffEffectiveRoles(
  staff?: Pick<StaffRecord, 'role' | 'secondary_roles'> | null,
): string[] {
  const out: string[] = [];
  const primary = String(staff?.role ?? '').trim();
  if (primary) out.push(primary);
  const secondary = Array.isArray(staff?.secondary_roles) ? staff.secondary_roles : [];
  for (const raw of secondary) {
    const role = String(raw ?? '').trim();
    if (role && !out.includes(role)) out.push(role);
  }
  return out;
}

export function staffHasRole(
  staff: Pick<StaffRecord, 'role' | 'secondary_roles'> | null | undefined,
  role: string,
): boolean {
  const want = String(role ?? '').trim();
  if (!want) return false;
  return staffEffectiveRoles(staff).includes(want);
}

/** Guard post cabinet (`/guard`) — primary or secondary «охрана». */
export function canAccessGuardWorkplace(access: AccessProfile): boolean {
  return (
    access.isStaff === true &&
    access.staff?.active === true &&
    staffHasRole(access.staff, STAFF_ROLE_GUARD)
  );
}

/** UK workplace (`/admin`) — any active non-guard staff role (primary or secondary). */
export function canAccessUkWorkplace(access: AccessProfile): boolean {
  if (access.isStaff !== true || access.staff?.active !== true) return false;
  return staffEffectiveRoles(access.staff).some(
    (role) => role !== STAFF_ROLE_GUARD && isAllowedStaffRoleValue(role),
  );
}

/** First non-guard staff role used to label the UK workplace cabinet. */
export function primaryUkStaffRole(
  staff?: Pick<StaffRecord, 'role' | 'secondary_roles'> | null,
): string | null {
  return (
    staffEffectiveRoles(staff).find(
      (role) => role !== STAFF_ROLE_GUARD && isAllowedStaffRoleValue(role),
    ) ?? null
  );
}

/** Owner/guest cabinet and/or multiple staff workplaces in one login. */
export function hasDualCabinetAccess(access: AccessProfile): boolean {
  const ownerSide = access.isOwner || access.isGuest;
  if (access.isStaff && ownerSide) return true;
  return canAccessGuardWorkplace(access) && canAccessUkWorkplace(access);
}

export { isGuardRole, staffHomePath };

/** Staff cabinet after login: `/guard` for primary охрана, otherwise `/admin` when UK roles exist. */
export function resolveStaffHome(access: AccessProfile): '/guard' | '/admin' | '/account' {
  if (!access.isStaff) {
    if (access.isOwner || access.isGuest) return '/account';
    return '/account';
  }
  if (canAccessGuardWorkplace(access) && !canAccessUkWorkplace(access)) return '/guard';
  if (canAccessUkWorkplace(access)) return staffHomePath(access.staff?.role);
  if (canAccessGuardWorkplace(access)) return '/guard';
  return staffHomePath(access.staff?.role);
}

export function mergeAccountProperties(access: AccessProfile): Property[] {
  const ownedIds = new Set(access.properties.map((p) => p.id));
  const guestOnly = access.guestProperties.filter((p) => !ownedIds.has(p.id));
  return [...access.properties, ...guestOnly];
}

export function isGuestOnlyProperty(access: AccessProfile, propertyId: number): boolean {
  if (access.properties.some((p) => p.id === propertyId)) return false;
  return access.guestProperties.some((p) => p.id === propertyId);
}

function isMissingColumn(error: { message?: string } | null | undefined, column: string) {
  const msg = error?.message ?? '';
  return msg.includes(column) || msg.includes('schema cache') || msg.includes('Could not find');
}

function isMissingRpc(error: { message?: string; code?: string } | null | undefined, name: string) {
  const msg = error?.message ?? '';
  return msg.includes(name) || msg.includes('schema cache') || error?.code === 'PGRST202';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return 'Sign in failed';
}

async function loadOwnedProperties(
  email: string,
  supabase: SupabaseClient<Database>,
): Promise<Property[]> {
  // PB-1: ownership access is enforced in list_my_owned_properties / owns_property (Book).
  // No client-side owner_email fallback — that would bypass the access-truth rules.
  const ownedRes = await supabase.rpc('list_my_owned_properties');
  if (!ownedRes.error) {
    return (ownedRes.data as Property[] | null) ?? [];
  }
  if (!isMissingRpc(ownedRes.error, 'list_my_owned_properties')) {
    throw new Error(errorMessage(ownedRes.error));
  }
  // Pre-PB-1 databases only: empty list rather than legacy email scan.
  void email;
  return [];
}

async function loadGuestProperties(
  supabase: SupabaseClient<Database>,
): Promise<Property[]> {
  const guestRes = await supabase.rpc('list_my_guest_properties');
  if (!guestRes.error) {
    const rows = (guestRes.data as Property[] | null) ?? [];
    // Defense in depth: never surface finance balances to guest cabinet
    // (RPC also zeros debt/overpayment after Phase E2.1 migration).
    return rows.map((p) => ({ ...p, debt: 0, overpayment: 0 }));
  }
  // Guest list must never block staff/owner login.
  if (!isMissingRpc(guestRes.error, 'list_my_guest_properties')) {
    console.warn('list_my_guest_properties:', errorMessage(guestRes.error));
  }
  return [];
}

function parseSecondaryRoles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => String(r ?? '').trim())
    .filter((r) => r.length > 0);
}

export async function resolveAccess(
  emailRaw: string,
  supabase: SupabaseClient<Database>,
): Promise<AccessProfile> {
  const email = normalizeEmail(emailRaw);

  const [properties, guestProperties] = await Promise.all([
    loadOwnedProperties(email, supabase),
    loadGuestProperties(supabase),
  ]);

  // Base staff columns first — never block login if secondary_roles is missing
  // (schema cache lag) or optional enrichment fails.
  let staff: StaffRecord | null = null;
  const staffRes = await supabase
    .from('staff')
    .select('id, name, role, phone, active, email')
    .ilike('email', escapeIlike(email))
    .limit(5);

  if (staffRes.error) {
    const staffMessage = staffRes.error.message ?? '';
    const staffMissing =
      isMissingColumn(staffRes.error, 'email') ||
      staffRes.error.code === '42P01' ||
      staffRes.error.code === 'PGRST205' ||
      staffMessage.includes('does not exist');
    if (!staffMissing) throw new Error(errorMessage(staffRes.error));
  } else {
    const rows = (staffRes.data as StaffRecord[]) ?? [];
    staff = rows.find((s) => s.active === true) ?? null;
    if (staff) staff = { ...staff, secondary_roles: [] };
  }

  if (staff?.id != null) {
    try {
      const secRes = await supabase
        .from('staff')
        .select('secondary_roles')
        .eq('id', staff.id)
        .limit(1)
        .maybeSingle();
      if (!secRes.error) {
        staff = {
          ...staff,
          secondary_roles: parseSecondaryRoles(
            (secRes.data as { secondary_roles?: unknown } | null)?.secondary_roles,
          ),
        };
      }
    } catch {
      // optional column / cache lag — keep empty secondary_roles
    }
  }

  return {
    email,
    properties,
    guestProperties,
    staff,
    isStaff: Boolean(staff),
    isOwner: properties.length > 0,
    isGuest: guestProperties.length > 0,
  };
}
