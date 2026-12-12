/**
 * Identite de l'entreprise affichee dans la politique de confidentialite.
 *
 * UN SEUL fichier a completer. Chaque champ vide est simplement omis de la page:
 * aucun texte provisoire n'est montre au public. Le proprietaire renseigne les
 * valeurs reelles ici, puis la page les affiche d'elle-meme.
 */
export interface CompanyIdentity {
  /** Raison sociale. */
  legalName: string;
  /** Forme juridique (SARL, entreprise individuelle, ...). */
  legalForm: string;
  /** Numero RCCM. */
  rccm: string;
  /** Numero d'identification fiscale (NIF au Tchad). */
  niu: string;
  /** Adresse du siege social. */
  headOffice: string;
  /** Adresse de l'etablissement ou du representant au Burkina Faso. */
  burkinaAddress: string;
}

export const COMPANY: CompanyIdentity = {
  legalName: 'JEUX DE MAIN (JDM)',
  legalForm: 'Entreprise individuelle',
  rccm: 'TD-NDJ-01-2023-A11-00440',
  niu: '9046124 O',
  headOffice: "Quartier Paris Congo, N'Djamena, Tchad",
  burkinaAddress: '',
};

/** Adresse dediee aux demandes sur les donnees personnelles. */
export const PRIVACY_EMAIL = 'privacy@attabl.com';

/** Les lignes d'identite renseignees, dans l'ordre d'affichage. */
export function filledCompanyFields(
  company: CompanyIdentity = COMPANY,
): { key: keyof CompanyIdentity; value: string }[] {
  const keys: (keyof CompanyIdentity)[] = [
    'legalName',
    'legalForm',
    'rccm',
    'niu',
    'headOffice',
    'burkinaAddress',
  ];
  return keys
    .map((key) => ({ key, value: company[key].trim() }))
    .filter((field) => field.value.length > 0);
}

/**
 * Ligne de pied des e-mails. Meme source que la politique de confidentialite:
 * le nom du produit, puis la raison sociale et le siege quand ils sont
 * renseignes ci-dessus (aucune forme juridique ni ville inventee).
 */
export function emailFooterLine(company: CompanyIdentity = COMPANY): string {
  // Le nom du produit reste en tete: c'est lui que le destinataire reconnait.
  return ['ATTABL', company.legalName.trim(), company.headOffice.trim()]
    .filter(Boolean)
    .join(' - ');
}
