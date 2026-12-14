import { NextResponse } from 'next/server';
import { listServiceCards } from '@/server/serviceCards';

export const dynamic = 'force-dynamic';

/** Public: the published, listed service pages as cards. */
export async function GET() {
  const cards = await listServiceCards();
  return NextResponse.json(cards, { headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' } });
}
