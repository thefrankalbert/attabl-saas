import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Verification visuelle du lot B2b-2 (defaut 3): en sombre, les badges de la
// console plateforme ("Bloque", "Desactive par le restaurant", "Actif")
// gardaient la couleur de TEXTE du theme clair: 2 a 2,4:1. La console porte
// maintenant le theme du tableau de bord (`admin-shell`) : on controle que les
// couleurs de texte de son bloc sombre restent lisibles sur ses propres fonds.
// Calcul WCAG: fond de statut translucide (globals.css) pose sur app-bg ou app-card.

const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function oklch(L: number, C: number, h: number): number[] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((x) => {
    const c = Math.min(1, Math.max(0, x));
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
  });
}
const over = (fg: number[], alpha: number, bg: number[]) =>
  fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
const block = css.slice(css.indexOf('.admin-shell.dark,'));
const dark = block.slice(0, block.indexOf('\n}'));
const vars = new Map(
  Array.from(dark.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm), (m) => [m[1], m[2]]),
);

/** Valeur d'une variable du bloc sombre, `var(--x)` suivi une fois. */
function color(name: string): number[] {
  const v = vars.get(name);
  if (!v) throw new Error(`${name} absent`);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) return color(ref[1]);
  const o = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(v);
  return o ? oklch(Number(o[1]), Number(o[2]), Number(o[3])) : hex(v);
}

/** `color-mix(in oklch, var(--x) 14%, transparent)` = la couleur a 14 %. */
function statusBg(status: string) {
  const m = /^color-mix\(in oklch, var\((--[\w-]+)\) (\d+)%/.exec(
    vars.get(`--app-status-${status}-bg`) ?? '',
  );
  if (!m) throw new Error(`fond ${status} absent`);
  return { rgb: color(m[1]), alpha: Number(m[2]) / 100 };
}

const surfaces = () => [color('--app-bg'), color('--app-card')];

describe('console plateforme: badges de statut lisibles en sombre', () => {
  it.each(['success', 'warning', 'error', 'info'])('%s: au moins 4,5:1', (k) => {
    const { rgb, alpha } = statusBg(k);
    for (const surface of surfaces()) {
      expect(ratio(color(`--color-status-${k}`), over(rgb, alpha, surface))).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('temoin negatif: la couleur claire (#92400e) sur fond sombre reste sous 4,5:1', () => {
    const { rgb, alpha } = statusBg('warning');
    expect(ratio(hex('#92400e'), over(rgb, alpha, surfaces()[0]))).toBeLessThan(4.5);
  });

  it('la console porte bien le theme du tableau de bord', () => {
    const lire = (f: string) =>
      readFileSync(join(process.cwd(), 'src/components/admin/platform', f), 'utf8');
    expect(lire('PlatformConsole.tsx')).toContain('compte={{ nom: accountName, isDark,');
    // La coquille pose admin-shell, et .dark quand le theme est sombre.
    const coquille = lire('espace/Coquille.tsx');
    expect(coquille).toContain("'admin-shell h-dvh");
    expect(coquille).toMatch(/compte\.isDark && 'dark'/);
  });
});
