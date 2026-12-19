/**
 * Controle de la configuration "Se connecter avec Apple" (revocation 5.1.1(v)).
 *
 * Signe le client_secret avec les 4 variables APPLE_* et envoie un code bidon a
 * Apple. Aucune donnee personnelle. Resultat attendu:
 *   - invalid_grant (OK): Apple a accepte la signature et le client_id, il
 *     refuse seulement le code;
 *   - invalid_client ou autre (ECHEC): cle .p8, Key ID, Team ID ou client_id faux.
 * A lancer avec les valeurs de production AVANT d'envoyer l'app en revue:
 *   npx tsx --env-file=.env.local scripts/check-apple-signin-config.ts
 */
import { revokeAppleAuthorization } from '@/lib/auth/apple-revocation';
import { ServiceError } from '@/services/errors';

try {
  await revokeAppleAuthorization({ code: 'code-bidon', expectedSub: 'inconnu' });
  console.error('Reponse inattendue: Apple a accepte un code bidon.');
  process.exit(1);
} catch (err) {
  if (err instanceof ServiceError && err.code === 'UNAUTHORIZED') {
    console.log('OK: Apple accepte la configuration (invalid_grant sur le code bidon).');
  } else {
    console.error('ECHEC: configuration refusee ou Apple injoignable (voir le journal ci-dessus).');
    process.exit(1);
  }
}
