import { getTenant } from '@/lib/cache';
import { headers } from 'next/headers';
import TenantNotFound from '@/components/admin/TenantNotFound';
import CashRegisterClient from '@/components/admin/cash-register/CashRegisterClient';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { CASH_REGISTER_PAGE } from '@/lib/admin-roles';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navCashRegister');
}

export const dynamic = 'force-dynamic';

/**
 * Caisse (lot 3 des roles) : ouvrir, compter a l'aveugle (caissier), apercu,
 * relance et cloture (gerant), et le code de validation de chaque responsable.
 * Chaque bloc suit le droit du membre ; la base refuse le reste.
 */
export default async function CashRegisterPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  await requireAdminPermission(site, CASH_REGISTER_PAGE);
  const headersList = await headers();
  const tenantSlug = headersList.get('x-tenant-slug') || site;

  const tenant = await getTenant(tenantSlug);
  if (!tenant) {
    return <TenantNotFound />;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <CashRegisterClient tenantId={tenant.id} currency={tenant.currency || 'XAF'} />
    </div>
  );
}
