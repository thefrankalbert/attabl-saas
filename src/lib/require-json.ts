import { NextResponse } from 'next/server';

/**
 * Exige un corps JSON (`Content-Type: application/json`). Un formulaire HTML
 * envoye par un site tiers ne peut pas poser ce type sans declencher la
 * pre-verification CORS : avec `verifyOrigin`, c'est la garde des routes qui
 * posent un cookie ou rattachent un compte (lot 4, constat H3). 415 sinon.
 */
export function requireJson(request: Request): NextResponse | null {
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type === 'application/json') return null;
  return NextResponse.json({ error: 'Type de contenu non pris en charge' }, { status: 415 });
}
