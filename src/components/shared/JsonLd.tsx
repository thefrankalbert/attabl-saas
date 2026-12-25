/**
 * Donnees structurees. Le `<` est echappe: aucune chaine (nom de restaurant,
 * adresse saisie) ne peut fermer la balise. Un bloc ld+json n'est pas execute,
 * la CSP a nonce ne le concerne pas.
 */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
