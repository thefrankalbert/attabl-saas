// Adresse francaise de la politique de confidentialite, servie sous /privacy.
// Route handler pour un vrai 308, sur le modele de cgu/route.ts.
export function GET() {
  return new Response(null, { status: 308, headers: { Location: '/privacy' } });
}
