import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { LockIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { getSegmentTermKeys, getStockTermParams } from '@/lib/segment-terms';
import { getAdminPermission } from '@/lib/auth/require-admin-permission';
import { BILLING_READ } from '@/lib/admin-roles';

type GatedFeature =
  | 'kds'
  | 'inventory'
  | 'recipes'
  | 'reports'
  | 'service'
  | 'tables'
  | 'venueReports'
  | 'advancedReports';

const FEATURE_EVENT_KEY: Record<GatedFeature, string> = {
  kds: 'kds_access_attempted',
  inventory: 'inventory_access_attempted',
  recipes: 'recipes_access_attempted',
  reports: 'reports_access_attempted',
  service: 'service_access_attempted',
  tables: 'tables_access_attempted',
  venueReports: 'venue_reports_access_attempted',
  advancedReports: 'advanced_reports_access_attempted',
};

// Plan minimal de chaque fonction: le libelle et le bouton le disent.
const BUSINESS_FEATURES: ReadonlySet<GatedFeature> = new Set(['venueReports', 'advancedReports']);

interface FeatureUpgradeWallProps {
  feature: GatedFeature;
  checkoutUrl: string;
  tenantId?: string;
  /** Choisit le mot du stock (ingredient ou article) dans la description. */
  establishmentType?: string | null;
  /**
   * Lien de retour, pour les pages plein ecran sans menu (ecran cuisine): sans
   * lui, le mur serait une impasse, la seule sortie etant "Passer au Pro".
   */
  backHref?: string;
}

export async function FeatureUpgradeWall({
  feature,
  checkoutUrl,
  tenantId,
  backHref,
  establishmentType,
}: FeatureUpgradeWallProps) {
  const t = await getTranslations('admin.upgradeWall');
  // Le bouton mene a /subscription (droit `billing.manage`, niveau borne
  // compris): le personnel ne peut pas
  // l'ouvrir. Il lit a la place qui peut activer la fonction. Le restaurant se
  // lit dans l'en-tete injecte par le middleware, l'URL ne sert que de repli.
  const site = /\/sites\/([^/]+)\//.exec(checkoutUrl)?.[1] ?? '';
  const canUpgrade = await getAdminPermission(site, BILLING_READ);
  const isBusiness = BUSINESS_FEATURES.has(feature);
  const ts = await getTranslations('segment');
  const keys = getSegmentTermKeys(establishmentType);
  const stockTerms = getStockTermParams({
    stockItem: ts(keys.stockItem),
    stockItems: ts(keys.stockItems),
    stockItemFull: ts(keys.stockItemFull),
    stockItemsFull: ts(keys.stockItemsFull),
  });

  if (tenantId) {
    const eventKey = FEATURE_EVENT_KEY[feature];
    try {
      const supabase = createAdminClient();
      // Atomic claim: merges into the live activation_events JSONB (|| server-side)
      // so other keys are preserved, and only sets the slot once. A raw .update()
      // here would overwrite the whole column and drop every other event key.
      await supabase.rpc('claim_activation_event', {
        p_tenant_id: tenantId,
        p_event_key: eventKey,
      });
    } catch (err) {
      logger.warn('FeatureUpgradeWall: failed to record access event', { feature, tenantId, err });
    }
  }

  return (
    <div className="flex h-full min-h-[400px] items-center justify-center p-4">
      <AdminEmptyState
        icon={LockIcon}
        headingLevel={2}
        eyebrow={
          <Badge variant="outline" className="font-normal text-app-text-muted">
            {t(isBusiness ? 'planRequiredBusiness' : 'planRequired')}
          </Badge>
        }
        title={t(`${feature}.title`)}
        description={t(`${feature}.desc`, stockTerms)}
        className="max-w-md flex-none"
        action={
          <>
            {canUpgrade ? (
              <Button asChild size="lg">
                <Link href={checkoutUrl}>
                  {t(isBusiness ? 'upgradeCtaBusiness' : 'upgradeCta')}
                </Link>
              </Button>
            ) : (
              <p className="text-sm text-app-text-muted">{t('askOwner')}</p>
            )}
            {backHref && (
              <Button asChild variant="ghost" size="lg">
                <Link href={backHref}>{t('back')}</Link>
              </Button>
            )}
          </>
        }
      />
    </div>
  );
}
