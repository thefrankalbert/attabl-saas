/**
 * Les designs enregistres portent le nom de police "Geist", mais la police est
 * servie par next/font sous un nom interne: seule la variable CSS
 * `--font-geist-sans` y mene. Ecrit tel quel, "Geist" ne correspond a rien et le
 * navigateur retombe sur une police a empattements (apercu et export PNG/PDF).
 */
export function resolveQrFontFamily(name: string): string {
  if (name === 'Geist') {
    return "var(--font-geist-sans), 'Geist', ui-sans-serif, system-ui, sans-serif";
  }
  return name;
}
