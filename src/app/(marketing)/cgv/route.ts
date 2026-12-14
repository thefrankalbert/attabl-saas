// Adresse que les visiteurs essaient: les conditions de vente sont sous /legal.
// Route handler pour un vrai 308, sur le modele de cgu/route.ts.
export function GET() {
  return new Response(null, { status: 308, headers: { Location: '/legal' } });
}
