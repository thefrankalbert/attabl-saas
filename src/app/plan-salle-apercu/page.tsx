import { notFound } from 'next/navigation';
import { ApercuClient } from './apercu-client';

/**
 * Page d'apercu TEMPORAIRE: trois maquettes du plan de salle, faites avec les
 * vrais composants shadcn/ui. Absente partout sauf si ATTABL_APERCU=1 (variable
 * serveur lue a l'execution): elle n'existe jamais en production. Hors de
 * /admin pour ne pas passer par l'authentification. A supprimer quand la
 * maquette choisie est realisee.
 */
export const dynamic = 'force-dynamic';

export default async function PlanSalleApercuPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; theme?: string }>;
}) {
  if (process.env.ATTABL_APERCU !== '1') notFound();
  const { m, theme } = await searchParams;
  const maquette = m === 'b' || m === 'c' ? m : 'a';
  return <ApercuClient maquetteInitiale={maquette} sombreInitial={theme === 'dark'} />;
}
