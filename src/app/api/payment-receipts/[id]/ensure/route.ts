import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { buildPaymentReceiptPdfBlob } from '@/lib/paymentReceipts/buildReceiptPdf';
import { receiptBlockingMissingFields } from '@/lib/paymentReceipts/receiptFormat';
import {
  PAYMENT_RECEIPTS_BUCKET,
  type PaymentReceiptRow,
} from '@/lib/paymentReceipts/types';

export const runtime = 'nodejs';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function asReceipt(data: unknown): PaymentReceiptRow | null {
  if (!data || typeof data !== 'object') return null;
  return data as PaymentReceiptRow;
}

/**
 * Server-side PDF ensure — Node crypto + jsPDF.
 * Avoids browser `crypto.subtle` failures on insecure LAN HTTP origins.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: rawId } = await context.params;
  const id = String(rawId ?? '').trim();
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'invalid_id' }, { status: 400 });
  }

  let force = false;
  try {
    const body = (await request.json()) as { force?: boolean } | null;
    force = Boolean(body?.force);
  } catch {
    /* empty body ok */
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const rpc = supabase as unknown as RpcClient;

  const loaded = await rpc.rpc('get_payment_receipt', { p_receipt_id: id });
  if (loaded.error || !loaded.data) {
    const msg = loaded.error?.message || '';
    if (/not found|not authorized|permission|denied/i.test(msg)) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    return NextResponse.json(
      { error: loaded.error?.message ?? 'receipt_not_found' },
      { status: 400 },
    );
  }

  let receipt = asReceipt(loaded.data);
  if (!receipt?.id) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  if (receipt.status === 'voided' && receipt.storage_path) {
    return NextResponse.json({ receipt, error: null });
  }

  if ((receipt.missing_uk_fields?.length ?? 0) > 0 || receipt.status === 'pending_details') {
    const refreshed = await rpc.rpc('refresh_payment_receipt_party_snapshot', {
      p_receipt_id: id,
    });
    if (refreshed.error || !refreshed.data) {
      return NextResponse.json(
        {
          receipt,
          error: refreshed.error?.message ?? 'uk_refresh_failed',
          missingUk: receiptBlockingMissingFields(receipt),
        },
        { status: 422 },
      );
    }
    receipt = asReceipt(refreshed.data) ?? receipt;
  }

  const blocking = receiptBlockingMissingFields(receipt);
  if (blocking.length > 0) {
    return NextResponse.json(
      { receipt, error: 'uk_details_incomplete', missingUk: blocking },
      { status: 422 },
    );
  }

  if (!force && receipt.status === 'ready' && receipt.storage_path) {
    return NextResponse.json({ receipt, error: null });
  }

  try {
    const pathRes = await rpc.rpc('payment_receipt_storage_path', {
      p_receipt_id: id,
    });
    const path =
      (pathRes.data ? String(pathRes.data) : null) ||
      `payment-receipts/${receipt.property_id}/${receipt.id}.pdf`;

    const blob = await buildPaymentReceiptPdfBlob(receipt);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha = createHash('sha256').update(bytes).digest('hex');

    const { error: upErr } = await supabase.storage
      .from(PAYMENT_RECEIPTS_BUCKET)
      .upload(path, bytes, { contentType: 'application/pdf', upsert: true });
    if (upErr) {
      await rpc.rpc('mark_payment_receipt_pdf_failed', {
        p_receipt_id: id,
        p_error: upErr.message,
      });
      return NextResponse.json({ receipt, error: upErr.message }, { status: 502 });
    }

    const finalized = await rpc.rpc('finalize_payment_receipt_pdf', {
      p_receipt_id: id,
      p_storage_path: path,
      p_pdf_sha256: sha,
    });
    if (finalized.error) {
      await rpc.rpc('mark_payment_receipt_pdf_failed', {
        p_receipt_id: id,
        p_error: finalized.error.message,
      });
      return NextResponse.json(
        { receipt, error: finalized.error.message },
        { status: 502 },
      );
    }

    return NextResponse.json({
      receipt: asReceipt(finalized.data) ?? receipt,
      error: null,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'pdf_failed';
    await rpc.rpc('mark_payment_receipt_pdf_failed', {
      p_receipt_id: id,
      p_error: message,
    });
    return NextResponse.json({ receipt, error: message }, { status: 500 });
  }
}
