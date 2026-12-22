// Temoins des regles maison (.semgrep/regles-maison.yml), lances par
// `semgrep --test` en CI: une regle qui ne detecte plus un cas "ruleid", ou qui
// signale un cas "ok", fait echouer la porte.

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

// ruleid: action-tenantid-sans-garde
export async function actionSnakeSansGarde(tenant_id: string): Promise<number> {
  return deleteRows(tenant_id);
}

// ruleid: action-tenantid-sans-garde
export async function actionObjetSansGarde({ tenantId }: { tenantId: string }): Promise<number> {
  return deleteRows(tenantId);
}

// ruleid: action-tenantid-sans-garde
export const actionFlecheSansGarde = async (tenantId: string): Promise<number> =>
  deleteRows(tenantId);

// ok: action-tenantid-sans-garde
export const actionFlecheAvecGarde = async (tenantId: string): Promise<string> => {
  const { user } = await getAuthenticatedUserForTenant(tenantId);
  return user;
};

// ok: garde-locale-sans-garde-de-base
async function checkMenuPermissions(tenantId: string): Promise<{ error: string | null }> {
  await getAuthenticatedUserForTenant(tenantId);
  return { error: null };
}

// ruleid: garde-locale-sans-garde-de-base
async function checkSupplierPermissions(tenantId: string): Promise<{ error: string | null }> {
  await deleteRows(tenantId);
  return { error: null };
}

export async function actionResultatTeste(tenantId: string): Promise<number> {
  // ok: garde-resultat-ignore
  const check = await checkMenuPermissions(tenantId);
  if (check.error) return 0;
  return deleteRows(tenantId);
}

export async function actionResultatIgnore(tenantId: string): Promise<number> {
  // ruleid: garde-resultat-ignore
  await checkMenuPermissions(tenantId);
  return deleteRows(tenantId);
}

export async function actionResultatSansAwait(tenantId: string): Promise<number> {
  // ruleid: garde-resultat-ignore
  void checkMenuPermissions(tenantId);
  return deleteRows(tenantId);
}

export const gardesLocales = [checkSupplierPermissions];
