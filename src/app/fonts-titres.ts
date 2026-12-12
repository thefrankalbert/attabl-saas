import localFont from 'next/font/local';

/**
 * Police des titres (DM Serif Display), pour les pages dont le titre est au-dessus de la ligne de
 * flottaison: vitrine et connexion. Leurs layouts posent cette classe, qui
 * redefinit `--font-dm-serif-display` pour leur seul sous-arbre. Next attache
 * le prechargement au MODULE qui declare la police: declaree dans fonts.ts
 * (importe par le layout racine), elle etait prechargee sur toutes les routes,
 * admin, caisse et menu QR compris. D'ou ce module a part, importe par ces
 * seuls layouts.
 *
 * POURQUOI: en `swap`, elle arrivait apres le premier affichage. A 375 px, le
 * titre de l'inscription passait de 3 lignes (police de secours, 97 px) a 2
 * (65 px) et toute la page remontait de 32 px (CLS 0,124 mesure le 2026-12-06,
 * parcours 10; 0,108 sur l'accueil). Prechargee + `optional` (recommandation
 * web.dev pour un CLS nul): utilisee si elle est la au premier affichage. Sinon
 * (reseau lent) la police de secours reste pour toute la visite en cours,
 * navigation interne comprise, et la vraie police, alors en cache, sert a la
 * prochaine ouverture. Contrepartie choisie: aucun saut plutot que la police de
 * marque coute que coute.
 */
export const dmSerifDisplayTitres = localFont({
  src: './fonts/dm-serif-display-400.woff2',
  variable: '--font-dm-serif-display',
  weight: '400',
  display: 'optional',
  preload: true,
  adjustFontFallback: 'Times New Roman',
});
