import { NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { exportRequestSchema } from '@/lib/validations/supports.schema';
import { supportsExportLimiter, getClientIp } from '@/lib/rate-limit';
import { logger } from '@/lib/logger';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { verifyOrigin } from '@/lib/csrf';
import { getAuthenticatedUserWithTenant, AuthError } from '@/lib/auth/get-session';
import { Document, Page, Text, Image, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import QRCode from 'qrcode';
import {
  CHEVALET_H_CM,
  CHEVALET_W_CM,
  chevaletTaglineMaxWidthCm,
} from '@/lib/utils/chevalet-layout';
import React from 'react';

const W_CM = CHEVALET_W_CM;
const H_CM = CHEVALET_H_CM;
// 1 cm = 28.3465 pt (PDF points at 72 DPI base)
const CM2PT = 28.3465;

const styles = StyleSheet.create({
  page: {
    position: 'relative',
    padding: 0,
  },
});

// Allowlist of hostnames from which the server may fetch images (SSRF guard).
// To add a CDN or custom domain: push its hostname into this array.
const ALLOWED_IMAGE_HOSTS: string[] = [];
try {
  ALLOWED_IMAGE_HOSTS.push(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname);
} catch {
  logger.warn('NEXT_PUBLIC_SUPABASE_URL missing or malformed - logo fetch disabled in PDF export');
}

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_IMAGE_HOSTS.includes(parsed.hostname)) {
      logger.warn('fetchImageAsDataUrl blocked: hostname not in allowlist', {
        hostname: parsed.hostname,
      });
      return null;
    }
    // Hote deja borne par la liste ci-dessus; 'error' refuse toute redirection (un
    // hote autorise ne doit pas pouvoir renvoyer le serveur vers un autre), et le
    // delai empeche une reponse lente de bloquer la generation du PDF.
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const mimeType = res.headers.get('content-type') ?? 'image/png';
    return `data:${mimeType};base64,${base64}`;
  } catch {
    return null;
  }
}

/** Always dark dots on white: the only colors every phone camera reads. */
async function buildQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 600,
    margin: 1,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

export async function POST(request: Request) {
  // SUPPORTS-EXPORT. Cette route mutante etait l'une des trois seules sans
  // verification d'origine. Les deux autres le sont legitimement (le webhook
  // Stripe est protege par signature, la simulation d'abonnement par une double
  // garde); celle-ci ne l'etait pas, elle etait simplement oubliee.
  const originErr = verifyOrigin(request);
  if (originErr) return originErr;

  // 1. Rate limiting
  const ip = getClientIp(request);
  const { success: allowed } = await supportsExportLimiter.check(ip);
  if (!allowed) {
    return NextResponse.json({ error: 'Trop de requêtes' }, { status: 429 });
  }

  // 2. Validate input (before auth to fail fast on bad payloads)
  // Contre-audit 3: un message fixe et traduit; le detail Zod (en anglais,
  // structure interne) reste au journal.
  const te = await getTranslations('errors');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: te('invalidRequestBody'), code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = exportRequestSchema.safeParse(body);
  if (!parsed.success) {
    logger.warn('Supports export: configuration refusée', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
    });
    return NextResponse.json(
      { error: te('chevaletConfigInvalid'), code: 'INVALID_CONFIG' },
      { status: 400 },
    );
  }

  const { config } = parsed.data;

  // 3-4. Auth, permission et tenant du CONTEXTE de la requete.
  //
  // SUPPORTS-EXPORT. L'ancien code cumulait trois defauts. Aucune garde de
  // permission: la page /admin/supports exige `menu.edit` cote middleware, mais
  // l'API sous-jacente n'exigeait rien, donc n'importe quel membre actif - un
  // serveur compris - pouvait generer les PDF. Et un `maybeSingle()` sans filtre
  // de tenant: pour un owner multi-etablissements PostgREST renvoie une erreur,
  // ce qui rendait la fonction inutilisable pour la cible principale du produit.
  // `is_active` et `deleted_at` n'etaient pas filtres non plus.
  //
  // getAuthenticatedUserWithTenant resout les trois d'un coup: il exige la
  // permission, scope sur le tenant du header (donc le bon etablissement pour un
  // owner multi-sites) et ne retient que les appartenances vivantes.
  type Auth = Awaited<ReturnType<typeof getAuthenticatedUserWithTenant>>;
  let tenantId: string;
  let supabase: Auth['supabase'];
  let user: Auth['user'];
  try {
    ({ tenantId, supabase, user } = await getAuthenticatedUserWithTenant('settings.edit'));
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { data: tenant } = await supabase
    .from('tenants')
    .select('slug, logo_url')
    .eq('id', tenantId)
    .maybeSingle();
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  try {
    // 5. Fetch assets using server-derived logo_url
    const logoUrl = tenant.logo_url ?? null;
    const [logoDataUrl, qrDataUrl] = await Promise.all([
      (config.logo.visible || config.verso === 'logo') && logoUrl
        ? fetchImageAsDataUrl(logoUrl)
        : Promise.resolve(null),
      buildQrDataUrl(config.qrCode.menuUrl),
    ]);

    // 6. Build PDF page components
    const RectoPage = () =>
      React.createElement(
        Page,
        {
          size: [W_CM * CM2PT, H_CM * CM2PT] as [number, number],
          style: { ...styles.page, backgroundColor: config.background },
        },
        config.logo.visible && logoDataUrl
          ? React.createElement(Image, {
              src: logoDataUrl,
              style: {
                position: 'absolute',
                left: config.logo.x * CM2PT,
                top: config.logo.y * CM2PT,
                width: config.logo.width * CM2PT,
              },
            })
          : null,
        config.name.visible
          ? React.createElement(
              Text,
              {
                style: {
                  position: 'absolute',
                  left: config.name.x * CM2PT,
                  top: config.name.y * CM2PT,
                  fontSize: config.name.fontSize,
                  color: config.accentColor,
                  fontWeight: 700,
                },
              },
              config.name.text,
            )
          : null,
        config.tagline.visible
          ? React.createElement(
              Text,
              {
                style: {
                  position: 'absolute',
                  left: config.tagline.x * CM2PT,
                  top: config.tagline.y * CM2PT,
                  fontSize: config.tagline.fontSize,
                  color: config.accentColor,
                  opacity: 0.75,
                  // @react-pdf ignore maxWidth sur un Text absolu: seule width borne le texte.
                  width: chevaletTaglineMaxWidthCm(config.tagline, config.qrCode) * CM2PT,
                },
              },
              config.tagline.text,
            )
          : null,
        React.createElement(Image, {
          src: qrDataUrl,
          style: {
            position: 'absolute',
            left: config.qrCode.x * CM2PT,
            top: config.qrCode.y * CM2PT,
            width: config.qrCode.width * CM2PT,
            height: config.qrCode.width * CM2PT,
          },
        }),
      );

    const VersoPage = () => {
      if (config.verso === 'mirror') return React.createElement(RectoPage);
      return React.createElement(
        Page,
        {
          size: [W_CM * CM2PT, H_CM * CM2PT] as [number, number],
          style: { ...styles.page, backgroundColor: config.background },
        },
        logoDataUrl
          ? React.createElement(Image, {
              src: logoDataUrl,
              style: {
                position: 'absolute',
                left: (W_CM / 2 - config.logo.width / 2) * CM2PT,
                top: (H_CM / 2 - config.logo.width / 2) * CM2PT,
                width: config.logo.width * CM2PT,
              },
            })
          : null,
      );
    };

    const doc = React.createElement(
      Document,
      {},
      React.createElement(RectoPage),
      ...(config.verso !== 'none' ? [React.createElement(VersoPage)] : []),
    );

    const buffer = await renderToBuffer(doc);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="chevalet-${tenant.slug}.pdf"`,
      },
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('Supports export error', { error, userId: user.id });
    return NextResponse.json({ error: 'Erreur export' }, { status: 500 });
  }
}
