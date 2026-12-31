import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en-US.json';
import fr from '@/messages/fr-FR.json';
import { MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { PASSWORD_RESET_REQUIRED_MESSAGE } from '@/lib/auth/password-step';
import { TenantLockedError } from '@/lib/billing/assert-tenant-serving';
import { MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';
import * as references from '@/lib/validations/payment-reference.schema';
import { AWAITING_VALIDATION_MESSAGE } from '@/services/order/order-lifecycle';
import { OTHER_GESTURE_MESSAGE } from '@/services/payment.record-tender';
import { orderRefusal } from '../order-refusal';

const getTranslations = vi.hoisted(() => vi.fn());
vi.mock('next-intl/server', () => ({ getTranslations }));

const known = new Set<string>(Object.values(fr.orderRefusals));

/** Textes ecrits en dur dans `new ServiceError(...)`, `new AuthError(...)` ou `orderRefusal(...)`. */
function refusalsIn(path: string): string[] {
  const source = readFileSync(path, 'utf8');
  const call =
    /(?:new (?:ServiceError|AuthError)\(|orderRefusal\(|\berror:)\s*(?:'([^'\n]+)'|"([^"\n]+)")/g;
  return [...source.matchAll(call)].map((m) => m[1] ?? m[2]);
}

describe('orderRefusal', () => {
  beforeEach(() => {
    getTranslations.mockResolvedValue(
      (key: keyof typeof en.orderRefusals) => en.orderRefusals[key],
    );
  });

  it('traduit un refus connu, laisse passer un texte inconnu', async () => {
    expect(await orderRefusal('Commande introuvable')).toBe('Order not found.');
    expect(await orderRefusal('texte inconnu')).toBe('texte inconnu');
  });

  it('hors requete : le texte francais', async () => {
    getTranslations.mockRejectedValue(new Error('hors requete'));
    expect(await orderRefusal('Commande introuvable')).toBe('Commande introuvable');
  });

  it('chaque texte francais mene a une seule cle', () => {
    expect(known.size).toBe(Object.keys(fr.orderRefusals).length);
  });

  it.each([
    'src/app/actions/orders.ts',
    'src/services/payment.service.ts',
    'src/services/payment.record-tender.ts',
    'src/services/payment.queries.ts',
    'src/lib/auth/get-session.ts',
  ])('%s : aucun refus sans traduction', (path) => {
    const refusals = refusalsIn(path);
    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.filter((text) => !known.has(text))).toEqual([]);
  });

  it('aucun refus de orders.ts ne part sans passer par orderRefusal', () => {
    const source = readFileSync('src/app/actions/orders.ts', 'utf8');
    expect(source.match(/\berror:\s*['"`]/g)).toBeNull();
  });

  it('une panne garde son code INTERNAL : traduite, elle doit encore etre retentee', () => {
    // /api/orders/mutations rejoue sur ce code ; le texte francais ne suffit plus.
    const source = readFileSync('src/app/actions/orders.ts', 'utf8');
    const failures = source.match(/orderRefusal\('Erreur interne'\)[^\n]*/g) ?? [];
    expect(failures.length).toBeGreaterThan(5);
    expect(failures.filter((line) => !line.includes("code: 'INTERNAL'"))).toEqual([]);
  });

  it('les refus partages ont leur traduction', () => {
    const shared = [
      MFA_REQUIRED_MESSAGE,
      PASSWORD_RESET_REQUIRED_MESSAGE,
      MERCHANT_ONLY_MESSAGE,
      AWAITING_VALIDATION_MESSAGE,
      OTHER_GESTURE_MESSAGE,
      references.PAYMENT_REFERENCE_REQUIRED_MESSAGE,
      references.PAYMENT_REFERENCE_INVALID_MESSAGE,
      references.PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE,
      references.PAYMENT_REFERENCE_USED_MESSAGE,
      new TenantLockedError().message,
    ];
    expect(shared.filter((text) => !known.has(text))).toEqual([]);
  });

  it('notes de commande : leurs refus ont leur traduction', () => {
    // Les ardoises passent par une autre action.
    const refusals = refusalsIn('src/services/order-annotation.service.ts');
    expect(refusals.filter((text) => !known.has(text) && !/ardoise/i.test(text))).toEqual([]);
  });

  it('order-lifecycle : les refus du parcours commande ont leur traduction', () => {
    // La liberation d'une table passe par une autre action.
    const tables = /table/i;
    const refusals = refusalsIn('src/services/order/order-lifecycle.ts');
    expect(refusals.filter((text) => !known.has(text) && !tables.test(text))).toEqual([]);
  });
});
