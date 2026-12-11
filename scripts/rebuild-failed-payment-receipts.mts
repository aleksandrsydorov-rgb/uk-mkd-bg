/**
 * Rebuild failed payment_receipts PDFs (Node crypto + service role).
 * Usage:
 *   npx tsx --env-file=.env.local scripts/rebuild-failed-payment-receipts.mts [id...]
 */
import { createHash } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { buildPaymentReceiptPdfBlob } from '../src/lib/paymentReceipts/buildReceiptPdf';
import type { PaymentReceiptRow } from '../src/lib/paymentReceipts/types';
import { PAYMENT_RECEIPTS_BUCKET } from '../src/lib/paymentReceipts/types';

const DEFAULT_IDS = [
  'a1d53233-dcea-4388-ba1c-f4abafdc20ab', // support_fee
  'a64c8794-3060-4290-af14-336a0f1a4e3d', // owner_deposit
];

const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
if (!url || !key) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const admin = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function rebuildOne(id: string) {
  const { data: row, error } = await admin
    .from('payment_receipts')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error || !row) {
    console.error(id, 'load_failed', error?.message);
    return;
  }
  const receipt = row as PaymentReceiptRow;
  console.log(id, 'status=', receipt.status, 'module=', receipt.source_module);

  const blob = await buildPaymentReceiptPdfBlob(receipt);
  const bytes = Buffer.from(await blob.arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  const storagePath = `payment-receipts/${receipt.property_id}/${receipt.id}.pdf`;

  const { error: upErr } = await admin.storage
    .from(PAYMENT_RECEIPTS_BUCKET)
    .upload(storagePath, bytes, { contentType: 'application/pdf', upsert: true });
  if (upErr) {
    console.error(id, 'upload_failed', upErr.message);
    return;
  }

  const { error: updErr } = await admin
    .from('payment_receipts')
    .update({
      status: 'ready',
      storage_path: storagePath,
      pdf_sha256: sha,
      pdf_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (updErr) {
    console.error(id, 'update_failed', updErr.message);
    return;
  }
  console.log(id, 'READY', storagePath, sha.slice(0, 12));
}

async function main() {
  const ids = process.argv.slice(2);
  for (const id of ids.length ? ids : DEFAULT_IDS) {
    await rebuildOne(id);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
