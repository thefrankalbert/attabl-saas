// Adresses que les visiteurs essaient: tout est sous /legal (constat 4 de l'audit).
// Un route handler et non une page: la page passait par le streaming du loading.tsx
// racine et repondait 200 avec une redirection cote navigateur, pas un vrai 308.
export function GET() {
  return new Response(null, { status: 308, headers: { Location: '/legal' } });
}
