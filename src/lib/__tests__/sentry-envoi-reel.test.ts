/**
 * Ce qui part VRAIMENT vers Sentry: nos fichiers de configuration sont charges
 * tels quels avec le SDK installe, et un recepteur local lit l'envoi complet.
 *
 * Sentry v11 a change la forme des en-tetes (texte -> liste) et un jeton passait
 * a cote du masquage sans qu'aucun test ecrit a la main ne le voie. Ici, une
 * version du SDK qui range une valeur ailleurs fait echouer le test.
 */
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const JETON = 'jetonfactice0123456789';
const INTERDITS = {
  jeton: JETON,
  cookie: 'cookiefactice',
  autorisation: 'autorisationfactice',
  email: 'client.factice@exemple.test',
  telephone: '+22600000000',
  paiement: 'referencepaiementfactice',
};

let recus: string[];
let recepteur: Server;

const ecouter = (serveur: Server) =>
  new Promise<number>((ok) =>
    serveur.listen(0, '127.0.0.1', () => ok((serveur.address() as AddressInfo).port)),
  );

beforeEach(async () => {
  recus = [];
  recepteur = createServer((req, res) => {
    const morceaux: Buffer[] = [];
    req.on('data', (m: Buffer) => morceaux.push(m));
    req.on('end', () => {
      const brut = Buffer.concat(morceaux);
      const codage = req.headers['content-encoding'];
      const corps =
        codage === 'gzip' ? gunzipSync(brut) : codage === 'br' ? brotliDecompressSync(brut) : brut;
      recus.push(corps.toString());
      res.end('{}');
    });
  });
  const dsn = `http://factice@127.0.0.1:${await ecouter(recepteur)}/1`;
  vi.stubEnv('SENTRY_DSN', dsn);
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
  vi.resetModules();
});

afterEach(() => {
  recepteur.close();
  vi.unstubAllEnvs();
});

const CONFIGURATIONS = {
  serveur: () => import('../../../sentry.server.config'),
  edge: () => import('../../../sentry.edge.config'),
  navigateur: () => import('../../instrumentation-client'),
};

describe('envoi reel vers Sentry', () => {
  it.each(Object.entries(CONFIGURATIONS))(
    '%s : aucune donnee secrete',
    async (nom, charger) => {
      await charger();
      const Sentry = await import('@sentry/nextjs');
      const adresse = `https://attabl.com/auth/confirm-email-change?token=${JETON}&x=1`;

      const appli = createServer((req, res) => {
        req.resume();
        const niveaux = { texte: adresse, liste: [adresse], objet: { liste: [{ adresse }] } };
        Sentry.addBreadcrumb({ category: 'navigation', message: adresse, data: niveaux });
        // Racine de trace, comme sous Next.js: le SDK y recopie les en-tetes de la
        // requete entrante.
        const attributes = { 'next.span_type': 'BaseServer.handleRequest', liste: [adresse] };
        Sentry.startSpan({ name: `appel ${adresse}`, attributes, parentSpan: null }, () => {
          Sentry.captureMessage(`journal ${adresse}`, { level: 'warning', extra: niveaux });
          Sentry.captureException(new Error(`echec ${adresse}`), {
            extra: niveaux,
            tags: { adresse },
            contexts: { appel: niveaux },
          });
        });
        res.setHeader('set-cookie', `sb=${INTERDITS.cookie}`);
        res.end('ok');
      });
      const port = await ecouter(appli);
      await new Promise<void>((ok, echec) => {
        const envoi = request(
          {
            port,
            method: 'POST',
            path: `/api/essai?token=${JETON}&email=${encodeURIComponent(INTERDITS.email)}`,
            headers: {
              referer: adresse,
              cookie: `sb=${INTERDITS.cookie}`,
              authorization: `Bearer ${INTERDITS.autorisation}`,
              'x-telephone': INTERDITS.telephone,
              'content-type': 'application/json',
            },
          },
          (reponse) => {
            reponse.resume();
            reponse.on('end', () => ok());
          },
        );
        envoi.on('error', echec);
        envoi.end(
          JSON.stringify({
            email: INTERDITS.email,
            telephone: INTERDITS.telephone,
            reference: INTERDITS.paiement,
            password: INTERDITS.autorisation,
          }),
        );
      });
      appli.close();
      // Temoins positifs: sans eux, un envoi vide passerait pour un envoi propre.
      // Attendus, car sous charge l'envoi arrive apres la fin de `flush`.
      await Sentry.flush(3000);
      await vi.waitFor(
        () => {
          const recu = recus.join('\n');
          // Le navigateur n'envoie que ses erreurs (next.config.mjs, excludeTracing).
          if (nom !== 'navigateur') {
            expect(recu).toContain('"type":"transaction"');
            expect(recu).toContain('http.request.header.referer');
          }
          expect(recu).toContain('journal https://attabl.com/auth/confirm-email-change');
          expect(recu).toContain('echec https://attabl.com/auth/confirm-email-change');
          expect(recu).toContain('token=[Filtered]&x=1');
        },
        { timeout: 15_000, interval: 50 },
      );
      await Sentry.close(1000);
      const tout = recus.join('\n');
      if (nom === 'navigateur') expect(tout).not.toContain('"type":"transaction"');

      const partis = Object.entries(INTERDITS)
        .filter(([, valeur]) => tout.includes(valeur) || tout.includes(encodeURIComponent(valeur)))
        .map(([nom]) => nom);
      expect(partis).toEqual([]);
    },
    30_000,
  );
});
