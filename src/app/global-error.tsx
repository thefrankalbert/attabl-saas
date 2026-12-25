'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { logger } from '@/lib/logger';
import { attemptChunkReload } from '@/lib/utils/chunk-reload';
import { useOfflineError } from '@/hooks/useOfflineError';

// Erreur critique: remplace le layout racine, donc ni police, ni Tailwind, ni
// i18n, ni composant. Tout est ici, en dur, pour qu'elle ne puisse pas planter
// elle-meme. Rendu calque sur l'erreur publique (ErrorLayout variante public).
const CSS = `
.ge{--bg:#fff;--fg:#111;--muted:rgba(17,17,17,.7);--soft:rgba(17,17,17,.6);--line:#e4e2df;--btn:#111;--btn-fg:#fff}
@media (prefers-color-scheme:dark){.ge{--bg:#0b0b0b;--fg:#fff;--muted:rgba(255,255,255,.7);--soft:rgba(255,255,255,.6);--line:rgba(255,255,255,.15);--btn:#fff;--btn-fg:#111}}
.ge{min-height:100dvh;display:flex;flex-direction:column;overflow-x:clip;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.ge header{height:64px;display:flex;align-items:center;padding:0 20px}
.ge .mark{display:inline-flex;align-items:center;gap:8px;font-size:20px;font-weight:600;letter-spacing:-.03em;color:var(--fg);text-decoration:none}
.ge .tile{width:30px;height:30px;border-radius:8px;background:var(--btn);color:var(--btn-fg);display:inline-flex;align-items:center;justify-content:center;font-size:15px;font-weight:700}
.ge main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px 20px 64px;text-align:center}
.ge .box{max-width:42rem}
.ge .eyebrow{font-family:ui-monospace,Menlo,monospace;font-size:13px;font-weight:500;letter-spacing:.12em;text-transform:uppercase;color:var(--soft);margin:0}
.ge h1{margin:16px 0 0;font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:40px;line-height:1.03;letter-spacing:-.015em}
.ge p.lead{margin:20px auto 0;max-width:52ch;font-size:17px;line-height:1.55;color:var(--muted)}
.ge .actions{margin-top:32px;display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
.ge .btn{height:44px;padding:0 24px;border-radius:9999px;font-size:15px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;text-decoration:none;font-family:inherit}
.ge .primary{background:var(--btn);color:var(--btn-fg);border:0}
.ge .secondary{background:transparent;color:var(--fg);border:1px solid var(--line)}
@media (min-width:640px){.ge h1{font-size:56px}.ge p.lead{font-size:19px}.ge header{padding:0 32px}}
`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const offline = useOfflineError(error);

  useEffect(() => {
    if (offline) return;
    if (attemptChunkReload(error)) return;
    Sentry.captureException(error);
    logger.error('Global error', error);
  }, [error, offline]);

  return (
    <html lang="fr">
      <body style={{ margin: 0 }}>
        <style>{CSS}</style>
        <div className="ge">
          <header>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- erreur critique autonome: pas de next/link, rechargement complet voulu (2026-12-05) */}
            <a href="/" className="mark" aria-label="Attabl">
              <span className="tile" aria-hidden="true">
                A
              </span>
              Attabl
            </a>
          </header>
          <main>
            <div className="box">
              <p className="eyebrow">{offline ? 'Hors ligne' : 'Erreur 500'}</p>
              <h1>{offline ? "Pas de réseau pour l'instant." : 'Ça a coincé de notre côté.'}</h1>
              <p className="lead">
                {offline
                  ? 'Vérifiez votre Wi-Fi ou vos données mobiles. La page se recharge toute seule dès que le réseau revient.'
                  : "Ce n'est pas vous. On a été prévenus automatiquement. Réessayez dans un instant."}
              </p>
              <div className="actions">
                {/* eslint-disable-next-line react/forbid-elements -- erreur critique autonome: aucun composant importe (2026-12-05) */}
                <button type="button" onClick={reset} className="btn primary">
                  Réessayer
                </button>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- erreur critique autonome: rechargement complet voulu (2026-12-05) */}
                <a href="/" className="btn secondary">
                  Retour à l&apos;accueil
                </a>
              </div>
            </div>
          </main>
        </div>
      </body>
    </html>
  );
}
