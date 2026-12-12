import { describe, it, expect } from 'vitest';
import { cn } from '@/lib/utils';

// tailwind-merge 3.7.2+ retire un `leading-*` place AVANT une taille de police
// (text-lg). En Tailwind v4 ce `leading-*` s'applique pourtant encore, et les
// composants de base (DialogTitle, CardTitle, Label) le posent en premier puis
// laissent l'appelant surcharger la taille. Voir .github/dependabot.yml.
describe('cn: une taille de police ne retire pas le leading de base', () => {
  it('garde leading-none quand l appelant surcharge text-lg', () => {
    expect(cn('text-lg font-semibold leading-none tracking-tight', 'text-lg font-bold')).toContain(
      'leading-none',
    );
  });

  it('garde leading-none quand l appelant change la taille', () => {
    expect(cn('text-sm font-medium leading-none', 'text-xs')).toContain('leading-none');
  });
});
