import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';

/** Au-dela, on rend la main au lieu de tourner sans fin (connexion pendue). */
export const IMPORT_TIMEOUT_MS = 120_000;

type ImportRowError = { row: number; message: string };

type ImportResponse =
  { ok: true; data: Record<string, unknown> } | { ok: false; errors: ImportRowError[] };

/**
 * Envoi commun aux fenetres d'import. Toute panne (reseau coupe, delai depasse,
 * 5xx, reponse illisible, refus du serveur) affiche un message et rend
 * `ok: false`: l'appelant n'a plus qu'a rendre la main.
 */
export function useImportPost() {
  const t = useTranslations('importErrors');
  const { toast } = useToast();

  return async (url: string, body: FormData, fallback: string): Promise<ImportResponse> => {
    const fail = (title: string, errors: ImportRowError[] = []): ImportResponse => {
      toast({ title, variant: 'destructive' });
      return { ok: false, errors };
    };
    // AbortController plutot que AbortSignal.timeout: absent des anciens navigateurs.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IMPORT_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch(url, { method: 'POST', body, signal: controller.signal });
      } catch {
        return fail(t(controller.signal.aborted ? 'timeout' : 'network'));
      }

      let data: Record<string, unknown> | null = null;
      try {
        data = (await response.json()) as Record<string, unknown> | null;
      } catch {
        // Page d'erreur HTML, corps vide ou coupe: traite juste en dessous.
      }
      if (controller.signal.aborted) return fail(t('timeout'));
      if (response.status >= 500) return fail(t('server'));
      if (response.status === 413) return fail(t('tooLarge'));
      if (!data) return fail(t('server'));
      if (!response.ok) {
        return fail(
          typeof data.error === 'string' && data.error ? data.error : fallback,
          Array.isArray(data.errors) ? (data.errors as ImportRowError[]) : [],
        );
      }
      return { ok: true, data };
    } finally {
      clearTimeout(timer);
    }
  };
}
