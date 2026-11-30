import { escapeIlike, normalizeEmail } from '@/lib/email';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { isGuardRole, staffHomePath } from '@/lib/security';

export type Property = Database['public']['Tables']['properties']['Row'];

export interface StaffRecord {
  id: number;
  name: string;
  role: string;
  phone: string | null;
  active: boolean | null;
  email?: string | null;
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

/** Owner and active staff in one login — show both owner cabinet and staff workplace links. */
export function hasDualCabinetAccess(access: AccessProfile): boolean {
  return access.isStaff && (access.isOwner || access.isGuest);
}

export { isGuardRole, staffHomePath };

/** Staff cabinet after login: `/guard` for охрана, otherwise `/admin`. */
export function resolveStaffHome(access: AccessProfile): '/guard' | '/admin' | '/account' {
  if (access.isStaff) return staffHomePath(access.staff?.role);
  if (access.isOwner || access.isGuest) return '/account';
  return '/account';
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

export async function resolveAccess(
  emailRaw: string,
  supabase: SupabaseClient<Database>,
): Promise<AccessProfile> {
  const email = normalizeEmail(emailRaw);

  const [properties, guestProperties] = await Promise.all([
    loadOwnedProperties(email, supabase),
    loadGuestProperties(supabase),
  ]);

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
