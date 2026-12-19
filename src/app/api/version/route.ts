import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/app-version';
import { getClientIp, sondePubliqueLimiter } from '@/lib/rate-limit';

// Always reflects the deployment currently serving the request - never cached,
// so a client polling it learns about a new deploy within one poll interval.
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { success } = await sondePubliqueLimiter.check(getClientIp(request));
  if (!success) return NextResponse.json({ error: 'Trop de requetes' }, { status: 429 });
  return NextResponse.json(
    { version: APP_VERSION },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}
