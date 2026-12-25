/**
 * Controle de la configuration "Se connecter avec Apple" (revocation 5.1.1(v)).
 *
 * Signe le client_secret avec les 4 variables APPLE_* et envoie un code bidon a
 * Apple. Aucune donnee personnelle. Resultat attendu:
 *   - invalid_grant (OK): Apple a verifie la signature (cle .p8, equipe, cle ID)
 *     et refuse seulement le code. Ce n'est PAS une preuve que le client_id est
 *     celui qui emet les codes de l'app: le script refuse donc tout client_id
 *     autre que l'identifiant de l'app iOS;
 *   - invalid_client ou autre (ECHEC): cle .p8, Key ID, Team ID ou client_id faux.
 * A lancer avec les valeurs de production AVANT d'envoyer l'app en revue:
 *   npx tsx --env-file=.env.local scripts/check-apple-signin-config.ts
 */
import { revokeAppleAuthorization } from '@/lib/auth/apple-revocation';
import { ServiceError } from '@/services/errors';

// Identifiant de l'app iOS (Project.swift), pas le Services ID du web.
const APP_CLIENT_ID = 'com.attable.atfood';

async function main(): Promise<number> {
  const clientId = process.env.APPLE_APP_CLIENT_ID;
  if (clientId !== APP_CLIENT_ID) {
    console.error(
      `ECHEC: APPLE_APP_CLIENT_ID doit valoir exactement ${APP_CLIENT_ID} (identifiant de l'app iOS), pas un Services ID. Aucun appel envoye a Apple.`,
    );
    return 1;
  }
  try {
    await revokeAppleAuthorization({ code: 'code-bidon', expectedSubs: ['inconnu'] });
    console.error('Reponse inattendue: Apple a accepte un code bidon.');
    return 1;
  } catch (err) {
    if (err instanceof ServiceError && err.code === 'UNAUTHORIZED') {
      console.log(
        'OK: invalid_grant. Cela prouve la cle .p8, le Team ID et la Key ID (signature acceptee). ' +
          "Cela ne prouve pas que les codes emis par l'app sont acceptes: un test reel sur TestFlight " +
          '(connexion Apple puis suppression du compte) reste obligatoire avant la revue.',
      );
      return 0;
    }
    console.error('ECHEC: configuration refusee ou Apple injoignable (voir le journal ci-dessus).');
    return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error('ECHEC inattendu:', err instanceof Error ? err.name : 'inconnue');
    process.exit(1);
  },
);
