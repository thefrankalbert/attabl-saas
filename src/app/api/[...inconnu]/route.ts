import { NextResponse } from 'next/server';

/**
 * Filet des chemins /api qui n'existent pas: 404 JSON, jamais la page HTML du
 * site avec un statut 200 (audit services connectes, 2026-12-03, point 6).
 * Une route reelle (plus specifique) l'emporte toujours sur ce filet.
 */
function notFound() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

export {
  notFound as GET,
  notFound as POST,
  notFound as PUT,
  notFound as PATCH,
  notFound as DELETE,
  notFound as OPTIONS,
};
