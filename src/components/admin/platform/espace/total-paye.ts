// L'historique d'un client : son total, par devise. Aucune conversion.
import { receivedAmount, type ClientPayment } from '@/services/client-history.service';
import { sommesDe, type Somme } from './montants';

/** FCFA d'Afrique de l'Ouest et du Centre additionnes, EUR et USD a part. */
export function totalPaye(paiements: ClientPayment[]): Somme[] {
  const total = { fcfa: 0, eur: 0, usd: 0 };
  for (const p of paiements) {
    const cle = p.currency === 'EUR' ? 'eur' : p.currency === 'USD' ? 'usd' : 'fcfa';
    total[cle] += receivedAmount(p);
  }
  return sommesDe(total);
}
