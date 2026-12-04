/** Cleaning service module (resident apartment cleaning). UX helpers — RPCs are the boundary. */

export const CLEANING_SERVICE_KINDS = ['standard', 'deep', 'after_guests'] as const;
export type CleaningServiceKind = (typeof CLEANING_SERVICE_KINDS)[number];

export const CLEANING_TIME_SLOTS = ['morning', 'afternoon', 'any'] as const;
export type CleaningTimeSlot = (typeof CLEANING_TIME_SLOTS)[number];

export const CLEANING_ORDER_STATUSES = ['pending', 'confirmed', 'done', 'cancelled'] as const;
export type CleaningOrderStatus = (typeof CLEANING_ORDER_STATUSES)[number];

export type CleaningOrder = {
  id: string;
  property_id: number;
  service_kind: string;
  status: string;
  preferred_date: string | null;
  time_slot: string;
  note: string | null;
  admin_note: string | null;
  created_by_role: string;
  created_by_email: string;
  work_order_id: string | null;
  confirmed_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  owner_completed_seen_at?: string | null;
  created_at: string;
};

/** YYYY-MM-DD for date inputs / RPC preferred_date (complex timezone). */
export function cleaningMinPreferredDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isCleaningPreferredDateInPast(
  preferredDate: string | null | undefined,
  now = new Date(),
): boolean {
  const raw = String(preferredDate ?? '').trim();
  if (!raw) return false;
  return raw < cleaningMinPreferredDate(now);
}

export type CleaningOrderAdminRow = CleaningOrder & {
  apartment_number: string | null;
  assigned_staff_id?: number | null;
  assigned_to_me?: boolean;
};

export type ClaimableCleaningOrder = {
  id: string;
  property_id: number;
  apartment_number: string | null;
  service_kind: string;
  status: string;
  preferred_date: string | null;
  time_slot: string;
  note: string | null;
  created_at: string;
};

/** Admin can create orders and open the services workplace. */
export function canSeeCleaningAdmin(role?: string | null) {
  return role === 'администрация';
}

/** Admin + cleaner: list/operate apartment cleaning service orders. */
export function canAccessCleaningOrders(role?: string | null) {
  return role === 'администрация' || role === 'уборщик';
}

export function cleaningStatusTone(
  status: string,
): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'pending') return 'warning';
  if (status === 'confirmed') return 'info';
  if (status === 'done') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}
