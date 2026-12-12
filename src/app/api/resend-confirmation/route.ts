import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { hashEmail } from '@/lib/hash-email';
import { resendConfirmationSchema } from '@/lib/validations/auth.schema';
import {
  resendConfirmationLimiter,
  resendConfirmationAdresseLimiter,
  getClientIp,
  grouperAdresse,
  envoiAutorisePourCompte,
  libererEnvoi,
  cleCompte,
  minutesAvantLiberation,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { sendWelcomeConfirmationEmail } from '@/services/email.service';

/**
 * POST /api/resend-confirmation
 *
 * Re-sends the confirmation email for an unconfirmed account.
 * Rate-limited to 3 requests per 10 minutes per IP.
 *
 * Returns success for unknown/confirmed emails (prevent enumeration).
 * Returns 500 if link generation actually fails (so the client can show an error).
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    // 1. Garde par ADRESSE, large. La garde serree est passee sur le COMPTE
    // (plus bas): comptee par adresse, elle punissait le Wi-Fi d'un restaurant
    // alors que l'abus vise une boite mail precise.
    const ip = getClientIp(request);
    const adresse = grouperAdresse(ip);
    const refus = (reset: number) =>
      NextResponse.json(
        { error: `Trop de tentatives. Réessayez dans ${minutesAvantLiberation(reset)} minutes.` },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(60, minutesAvantLiberation(reset) * 60)) },
        },
      );

    // La garde d'adresse est consommee PLUS BAS, apres le controle par compte:
    // consommee ici, un seul utilisateur qui reclame son mail dix fois epuisait
    // le budget de toute l'adresse, alors que la regle par compte l'arrete des
    // le 4e essai.

    // 2. Parse and validate
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Corps de requête invalide' }, { status: 400 });
    }

    const parseResult = resendConfirmationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json({ error: 'Email invalide' }, { status: 400 });
    }

    const { email } = parseResult.data;

    // 2.5 Garde serree par COMPTE.
    const SAFE_MSG =
      'Si un compte existe avec cet e-mail, un nouveau lien de confirmation a été envoyé.';

    // LE PLAFOND PAR COMPTE NE REFUSE RIEN, VOLONTAIREMENT. Rendre 429 ici
    // permettait a quiconque connaissant l'email d'un nouveau client de le
    // priver DEFINITIVEMENT de son mail de bienvenue: il recoit 403 a la
    // connexion (email non confirme) et ne peut plus se le faire renvoyer -
    // enferme dehors pour de bon. On s'arrete donc en silence, avec la MEME
    // reponse que d'habitude.
    const etatCompte = await resendConfirmationLimiter.check(`${cleCompte(email)}:${adresse}`);
    if (!etatCompte.success) {
      logger.info('Resend confirmation: plafond par compte atteint, aucun envoi', {
        emailHash: hashEmail(email),
      });
      return NextResponse.json({ success: true, message: SAFE_MSG });
    }

    // Garde de COUT par adresse, consommee seulement maintenant.
    const etatAdresse = await resendConfirmationAdresseLimiter.check(adresse);
    if (!etatAdresse.success) return refus(etatAdresse.reset);
    const supabase = createAdminClient();

    // INTERVALLE MINIMUM PAR COMPTE, toutes adresses confondues - ET AVANT DE
    // GENERER LE LIEN.
    //
    // L ORDRE EST LE POINT. Pose apres `generateLink`, ce verrou laissait un
    // attaquant PERIMER le lien de confirmation que le nouveau client venait de
    // recevoir, sans qu aucun mail ne parte: enferme dehors sans trace. Pose
    // avant, une requete etouffee ne fabrique aucun jeton.
    // CLE NOMMEE PAR USAGE, pour ne pas bloquer la demande de mot de passe
    // oublie - et inversement.
    const cleEnvoi = `confirmation:${cleCompte(email)}`;
    if (!(await envoiAutorisePourCompte(cleEnvoi))) {
      logger.info('Resend confirmation: envoi trop rapproche, ignore', {
        emailHash: hashEmail(email),
      });
      return NextResponse.json({ success: true, message: SAFE_MSG });
    }

    // 3. Generate a fresh confirmation link directly (O(1), no listUsers pagination issues).
    //    generateLink({ type: 'signup' }) will fail if the user doesn't exist or is
    //    already confirmed, which we handle as a silent success (anti-enumeration).
    // password is required by TS types for type:'signup' but the Supabase API
    // accepts an empty string for existing users (it won't update their password).
    //
    // HYPOTHESE NON MESUREE (reserve S3 du contre-audit LOT 6), a ne pas lire
    // comme un fait: la phrase ci-dessus ("it won't update their password") n'a
    // jamais ete eprouvee contre une vraie instance GoTrue. Si un `password: ''`
    // ECRASAIT le mot de passe d'un compte existant, cette route - publique,
    // bornee a 3 par 10 minutes par IP - permettrait de vider le mot de passe de
    // n'importe quel compte connu par son adresse. A trancher par une mesure sur
    // base jetable, pas par relecture de la documentation.
    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'signup',
      email,
      password: '',
    });

    if (linkError || !linkData?.properties?.hashed_token) {
      // AUCUN mail ne partira: on rend le verrou. Le garder confisquerait la
      // minute suivante a une requete qui, elle, aurait abouti - un compte deja
      // confirme bloquerait ainsi le renvoi d un autre compte homonyme, et
      // surtout une erreur serveur passagere bloquerait la nouvelle tentative.
      await libererEnvoi(cleEnvoi);

      // User doesn't exist or is already confirmed -- return success to prevent enumeration.
      // Only log at error level if it looks like a genuine server error (not a "user not found" case).
      const errorMsg = linkError?.message ?? '';
      if (
        errorMsg.includes('already') ||
        errorMsg.includes('not found') ||
        errorMsg.includes('confirmed')
      ) {
        logger.info('Resend confirmation: user not found or already confirmed', {
          emailHash: hashEmail(email),
        });
        return NextResponse.json({ success: true, message: SAFE_MSG });
      }
      // Toute autre erreur recoit la MEME reponse neutre. Une adresse inconnue
      // sort de GoTrue en `validation_failed`, message que les trois mots
      // ci-dessus ne reconnaissent pas: elle recevait un 500 la ou un compte
      // existant recevait 200, ce qui disait quelles adresses ont un compte.
      // L'erreur reste journalisee pour ne pas masquer une vraie panne.
      logger.error('Failed to generate confirmation link for resend', { error: linkError });
      return NextResponse.json({ success: true, message: SAFE_MSG });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';
    const confirmationUrl = `${appUrl}/auth/confirm?token_hash=${linkData.properties.hashed_token}&type=signup`;

    // C-032: la reponse reste identique dans tous les cas (ne pas reveler si un
    // compte existe), mais un envoi rate ne doit plus passer inapercu.
    const delivered = await sendWelcomeConfirmationEmail(email, { confirmationUrl });
    if (!delivered) {
      logger.error('Resend confirmation: email not delivered', { emailHash: hashEmail(email) });
    }

    return NextResponse.json({ success: true, message: SAFE_MSG });
  } catch (error) {
    logger.error('Resend confirmation error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
