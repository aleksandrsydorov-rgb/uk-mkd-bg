import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { ledgerIdFromPaymentRpc } from '@/lib/paymentReceipts/afterPayment';
import type { PaymentReceiptModule } from '@/lib/paymentReceipts/types';

export const OWNER_DEPOSIT_ATTACHMENTS_BUCKET = 'owner-deposit-attachments';
export const CLIENT_DEPOSIT_PAYMENT_METHOD = 'client_deposit';

export type OwnerDepositModule =
  | 'water'
  | 'electricity'
  | 'internet'
  | 'support_fee'
  | 'capital_repair';

export type OwnerDepositBalance = {
  property_id: number;
  balance_eur: number;
  pending_top_up_eur: number;
  pending_refund_eur: number;
};

export type OwnerDepositLedgerRow = {
  id: string;
  property_id: number;
  kind: string;
  status: string;
  amount_eur: number;
  reason: string | null;
  note: string | null;
  attachment_paths: string[] | null;
  actor_email: string | null;
  target_module: string | null;
  target_ledger_id: string | null;
  idempotency_key: string;
  created_at: string;
  decided_at: string | null;
  decided_by_email: string | null;
};

export function isClientDepositMethod(method: string | null | undefined): boolean {
  return String(method ?? '').trim() === CLIENT_DEPOSIT_PAYMENT_METHOD;
}

/** Human-readable label for owner-deposit spend target modules (never show raw slugs). */
export function ownerDepositTargetModuleLabel(
  module: string | null | undefined,
  t: (key: string) => string,
): string | null {
  const m = String(module ?? '').trim();
  if (!m) return null;
  if (m === 'water') return t('admin.moduleWater');
  if (m === 'electricity') return t('admin.moduleElectricity');
  if (m === 'internet') return t('admin.moduleInternet');
  if (m === 'support_fee') return t('admin.moduleSupportFee');
  if (m === 'capital_repair') return t('admin.moduleCapitalRepair');
  return null;
}

const DEPOSIT_RECEIPT_MODULES: ReadonlySet<string> = new Set([
  'water',
  'electricity',
  'internet',
  'support_fee',
  'capital_repair',
]);

/**
 * Where to look up the payment receipt for a deposit ledger row.
 * Top-ups / UK debits / refunds → `owner_deposit`; spends reuse the target module ledger receipt.
 */
export function ownerDepositReceiptRef(
  row: Pick<OwnerDepositLedgerRow, 'kind' | 'id' | 'target_module' | 'target_ledger_id'>,
): { module: PaymentReceiptModule; ledgerId: string } | null {
  if (row.kind === 'top_up' || row.kind === 'manual_debit' || row.kind === 'refund') {
    return { module: 'owner_deposit', ledgerId: String(row.id) };
  }
  if (row.kind === 'spend') {
    const module = String(row.target_module ?? '').trim();
    const ledgerId = String(row.target_ledger_id ?? '').trim();
    if (!ledgerId || !DEPOSIT_RECEIPT_MODULES.has(module)) return null;
    return { module: module as PaymentReceiptModule, ledgerId };
  }
  return null;
}

/** Cap a typed amount to the available deposit; returns null when no change needed. */
export function capAmountToOwnerDeposit(
  amountRaw: string | number,
  balanceEur: number,
): string | null {
  const amount = typeof amountRaw === 'number' ? amountRaw : Number(String(amountRaw).replace(',', '.'));
  if (!Number.isFinite(amount) || !(amount > 0)) return null;
  const balance = Math.max(0, Math.round(Number(balanceEur) * 100) / 100);
  if (amount <= balance + 1e-9) return null;
  return balance.toFixed(2);
}

/** Load deposit balance and ensure a payment amount does not exceed it. */
export async function guardDepositPaymentAmount(
  supabase: SupabaseClient<Database>,
  propertyId: number,
  amountEur: number,
): Promise<
  | { ok: true; amountEur: number; balanceEur: number }
  | { ok: false; balanceEur: number; reason: 'empty' | 'exceeds' | 'load_failed' }
> {
  const { data, error } = await supabase.rpc('get_owner_deposit_balance' as never, {
    p_property_id: propertyId,
  } as never);
  if (error) return { ok: false, balanceEur: 0, reason: 'load_failed' };
  const balanceEur = firstDepositBalance(data as never).balance_eur;
  if (!(balanceEur > 0)) return { ok: false, balanceEur, reason: 'empty' };
  if (amountEur > balanceEur + 1e-9) {
    return { ok: false, balanceEur, reason: 'exceeds' };
  }
  return { ok: true, amountEur, balanceEur };
}

export function ownerDepositAttachmentPath(propertyId: number, fileName: string) {
  const dot = fileName.lastIndexOf('.');
  const raw = dot >= 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin';
  const ext = raw.length >= 1 && raw.length <= 8 ? raw : 'bin';
  return `deposits/${propertyId}/${crypto.randomUUID()}.${ext}`;
}

export function firstDepositBalance(
  data: OwnerDepositBalance[] | OwnerDepositBalance | null | undefined,
): OwnerDepositBalance {
  const row = !data ? null : Array.isArray(data) ? data[0] ?? null : data;
  return {
    property_id: Number(row?.property_id ?? 0),
    balance_eur: Number(row?.balance_eur ?? 0),
    pending_top_up_eur: Number(row?.pending_top_up_eur ?? 0),
    pending_refund_eur: Number(row?.pending_refund_eur ?? 0),
  };
}

/** Record a module payment, optionally debiting the owner deposit first. */
export async function recordPaymentMaybeFromDeposit(
  supabase: SupabaseClient<Database>,
  args: {
    paymentMethod: string | null | undefined;
    module: OwnerDepositModule;
    propertyId: number;
    amountEur: number;
    note: string | null;
    idempotencyKey: string;
    /** Extra args for record_support_payment when not paying from deposit. */
    supportArgs?: Record<string, unknown>;
  },
): Promise<{ data: unknown; error: { message: string } | null }> {
  if (isClientDepositMethod(args.paymentMethod)) {
    const { data, error } = await supabase.rpc('pay_from_owner_deposit' as never, {
      p_property_id: args.propertyId,
      p_module: args.module,
      p_amount_eur: args.amountEur,
      p_note: args.note,
      p_idempotency_key: args.idempotencyKey,
    } as never);
    return { data, error: error ? { message: error.message } : null };
  }

  if (args.module === 'support_fee') {
    const { data, error } = await supabase.rpc('record_support_payment', {
      p_property_id: args.propertyId,
      p_amount: args.amountEur,
      p_note: args.note,
      p_idempotency_key: args.idempotencyKey,
      ...(args.supportArgs ?? {}),
    });
    return { data, error: error ? { message: error.message } : null };
  }

  if (args.module === 'capital_repair') {
    const { data, error } = await supabase.rpc('record_capital_repair_payment', {
      p_property_id: args.propertyId,
      p_amount_eur: args.amountEur,
      p_note: args.note,
      p_idempotency_key: args.idempotencyKey,
    });
    return { data, error: error ? { message: error.message } : null };
  }

  if (args.module === 'water') {
    const { data, error } = await supabase.rpc('record_water_payment', {
      p_property_id: args.propertyId,
      p_amount_eur: args.amountEur,
      p_note: args.note,
      p_idempotency_key: args.idempotencyKey,
    });
    return { data, error: error ? { message: error.message } : null };
  }

  if (args.module === 'electricity') {
    const { data, error } = await supabase.rpc('record_electricity_payment', {
      p_property_id: args.propertyId,
      p_amount_eur: args.amountEur,
      p_note: args.note,
      p_idempotency_key: args.idempotencyKey,
    });
    return { data, error: error ? { message: error.message } : null };
  }

  const { data, error } = await supabase.rpc('record_internet_payment', {
    p_property_id: args.propertyId,
    p_amount_eur: args.amountEur,
    p_note: args.note,
    p_idempotency_key: args.idempotencyKey,
  });
  return { data, error: error ? { message: error.message } : null };
}

export function ledgerIdFromDepositOrPaymentRpc(data: unknown): string | null {
  return ledgerIdFromPaymentRpc(data);
}

export function receiptModuleForDepositModule(module: OwnerDepositModule): PaymentReceiptModule {
  return module;
}
