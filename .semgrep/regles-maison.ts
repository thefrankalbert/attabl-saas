// Temoins des regles maison (.semgrep/regles-maison.yml), lances par
// `semgrep --test .semgrep` en CI: une regle qui ne detecte plus le cas
// "ruleid" fait echouer la porte.

declare function getAuthenticatedUserForTenant(tenantId: string): Promise<{ user: string }>;
declare function deleteRows(tenantId: string): Promise<number>;

// ok: action-tenantid-sans-garde
export async function actionAvecGarde(tenantId: string): Promise<string> {
  const { user } = await getAuthenticatedUserForTenant(tenantId);
  return user;
}

// ruleid: action-tenantid-sans-garde
export async function actionSansGarde(tenantId: string): Promise<number> {
  return deleteRows(tenantId);
}

// ok: garde-locale-sans-garde-de-base
async function checkMenuPermissions(tenantId: string): Promise<string> {
  const { user } = await getAuthenticatedUserForTenant(tenantId);
  return user;
}

// ruleid: garde-locale-sans-garde-de-base
async function checkSupplierPermissions(tenantId: string): Promise<number> {
  return deleteRows(tenantId);
}

export const gardesLocales = [checkMenuPermissions, checkSupplierPermissions];
