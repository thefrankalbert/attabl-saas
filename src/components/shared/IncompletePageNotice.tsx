import { getTranslations } from 'next-intl/server';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { INCOMPLETE_PAGE_ID } from '@/lib/utils/boot-guard';

/** Message cache dans le HTML : s'il sert, React n'est pas la pour l'afficher. */
export async function IncompletePageNotice() {
  const t = await getTranslations('pageBoot');
  return (
    <div
      id={INCOMPLETE_PAGE_ID}
      hidden
      suppressHydrationWarning
      data-nosnippet
      className="fixed inset-x-0 top-0 z-[100] p-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
    >
      <Alert className="mx-auto max-w-md shadow-lg">
        <AlertTitle>{t('title')}</AlertTitle>
        <AlertDescription>{t('description')}</AlertDescription>
        <div className="mt-3 flex gap-2">
          <Button asChild className="min-h-11 flex-1">
            {/* href vide : recharge l'adresse affichee, sans JavaScript. */}
            <a href="">{t('retry')}</a>
          </Button>
          <Button type="button" variant="outline" className="min-h-11">
            {t('close')}
          </Button>
        </div>
      </Alert>
    </div>
  );
}
