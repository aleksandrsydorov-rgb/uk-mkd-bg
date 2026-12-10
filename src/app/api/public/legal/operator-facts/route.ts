import { NextResponse } from 'next/server';
import { loadPublicOperatorFacts } from '@/lib/portalLegal/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const facts = await loadPublicOperatorFacts();
  if (!facts) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  return NextResponse.json(facts);
}
