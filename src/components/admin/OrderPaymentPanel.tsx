'use client';

import { useState, useRef, useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Loading03Icon,
  PlusSignIcon,
  RotateLeft01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { useOfferReceipt } from '@/hooks/useOfferReceipt';
import { formatCurrencyMinor, toMinorUnits, fromMinorUnits } from '@/lib/utils/money';
import {
  ALL_PAYMENT_METHOD_IDS,
  isValidPaymentReference,
  normalizePaymentReference,
  requiresPaymentReference,
  type PaymentMethodId,
} from '@/lib/payments/methods';
import { PaymentReferenceInput } from '@/components/admin/payment/PaymentReferenceInput';
import {
  PaymentMethodPicker,
  effectivePaymentMethod,
  usePaymentMethodChoices,
} from '@/components/admin/payment/PaymentMethodPicker';
import {
  actionGetPaymentSummary,
  actionRecordTender,
  actionRefundOrder,
} from '@/app/actions/orders';
import CompOrderDialog from '@/components/admin/orders/CompOrderDialog';
import CancelCompDialog from '@/components/admin/orders/CancelCompDialog';
import OrderNotesSection from '@/components/admin/orders/OrderNotesSection';
import AttachToHouseAccount from '@/components/admin/orders/AttachToHouseAccount';
import type { PaymentSummary } from '@/services/payment.service';
import { remainingDue } from '@/services/payment.calc';
import type { CurrencyCode } from '@/types/admin.types';
import { usePermissions } from '@/hooks/usePermissions';
import { MONEY_PERMISSIONS, PAY_REQ, REFUND_REQ, actMode } from '@/lib/admin-roles';
import { useManagerOverride } from '@/components/admin/useManagerOverride';

interface OrderPaymentPanelProps {
  tenantId: string;
  orderId: string;
  currency?: CurrencyCode;
  /**
   * Whether the current actor may comp (offer) the order. Comp is a MANAGER
   * privilege - the caller passes true only with the money authority (four rights). The server
   * action re-checks, so this only controls button visibility.
   */
  canComp?: boolean;
  /** Called after a tender/refund/comp so the parent can refresh the order. */
  onUpdate: () => void;
  /**
   * Commande annulee: plus d'encaissement, d'offert ni d'ardoise (le serveur
   * les refuse). Le remboursement reste possible. Sans cela, la fenetre de la
   * page Commandes gardait le formulaire d'encaissement apres une annulation.
   */
  orderCancelled?: boolean;
}

/**
 * Payment ledger panel for a single order (audit H2/H8): shows the amount due,
 * what is settled, and every tender; lets staff record a split/partial payment
 * and managers refund. Each action appends an append-only row to the payments
 * ledger and the order's payment_status is recomputed server-side.
 */
/** Au-dela, le reseau est considere comme muet : on le dit au lieu d'attendre. */
const ANSWER_TIMEOUT_MS = 20_000;

function answered<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ANSWER_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

export default function OrderPaymentPanel(props: OrderPaymentPanelProps) {
  // Une commande = une fiche : montants saisis et cles de geste ne passent
  // jamais d'une commande a l'autre.
  return <PaymentPanel key={`${props.tenantId}:${props.orderId}`} {...props} />;
}

function PaymentPanel({
  tenantId,
  orderId,
  currency = 'XAF',
  canComp = false,
  onUpdate,
  orderCancelled = false,
}: OrderPaymentPanelProps) {
  const t = useTranslations('payment');
  // Libelles des moyens de paiement: meme source que les reglages du restaurant.
  const tMethod = useTranslations('admin.settings.paymentMethod');
  const { toast } = useToast();
  const offerReceipt = useOfferReceipt();
  // Memes regles que le serveur (lot 3) : encaisser = `orders.pay` (borne :
  // mobile money seulement, filtre par usePaymentMethodChoices) ; l'ardoise =
  // `orders.pay` entier ; rembourser = "Rembourser" (borne : avec le code d'un
  // responsable). Les autres voient le detail en lecture seule.
  const { can, postes, levels } = usePermissions();
  // D9: annuler un offert = poste proprietaire ou gerant (la base exige en plus
  // l'autorite argent et la journee de service).
  const canCancelComp =
    can(MONEY_PERMISSIONS) && (postes.includes('owner') || postes.includes('manager'));
  const canPay = can(PAY_REQ);
  const canPayFull = levels['orders.pay'] === 'full';
  const canGiveMoneyBack = can(REFUND_REQ);
  const refundMode = actMode(levels, 'refund');
  const { askOverride, overrideDialog } = useManagerOverride(tenantId);

  const [loading, setLoading] = useState(false);
  const [tenderAmount, setTenderAmount] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  // Moyen d'encaissement / de remboursement: especes ou carte (terminal).
  const methodChoices = usePaymentMethodChoices();
  const [tenderMethodChoice, setTenderMethodChoice] = useState<PaymentMethodId | null>(null);
  // null = aucun moyen choisi : le caissier choisit le portefeuille lui-meme.
  const tenderMethod = effectivePaymentMethod(tenderMethodChoice, methodChoices);
  // Ordre 2026-12-05 : reference de la transaction, obligatoire hors especes.
  const [tenderReference, setTenderReference] = useState('');
  // Somme remise par le client (especes, facultative) : recu "Remis / Rendu".
  const [cashGiven, setCashGiven] = useState('');
  const cashGivenErrorId = useId();
  const tenderNeedsReference = tenderMethod !== null && requiresPaymentReference(tenderMethod);
  // Somme remise saisie mais inferieure au versement : on bloque avec un
  // message au lieu de l'envoyer pour que la base l'ignore en silence.
  // Compare en unites mineures (entiers) : 12,50 pour 12,504 n'est pas trop bas.
  const givenMajor = parseFloat(cashGiven);
  const tenderMajor = parseFloat(tenderAmount);
  const cashGivenTooLow =
    tenderMethod === 'cash' &&
    Number.isFinite(givenMajor) &&
    givenMajor > 0 &&
    Number.isFinite(tenderMajor) &&
    toMinorUnits(givenMajor, currency) < toMinorUnits(tenderMajor, currency);
  const tenderReady =
    tenderMethod !== null &&
    (!tenderNeedsReference || isValidPaymentReference(tenderReference)) &&
    !cashGivenTooLow;
  // null = pas encore choisi: on propose le moyen du dernier encaissement.
  const [refundMethodChoice, setRefundMethodChoice] = useState<PaymentMethodId | null>(null);
  // Cles d'idempotence, une par geste d'encaissement en cours. Declarees avec
  // les autres hooks: `if (!summary) return null` plus bas rend tout hook
  // ulterieur conditionnel (react-hooks/rules-of-hooks).
  const tenderKeyRef = useRef<string | null>(null);
  const refundKeyRef = useRef<string | null>(null);

  // D12 : la reponse gardee sur l'appareil peut dater d'avant un paiement fait
  // ailleurs. La fiche relit la base a l'ouverture et n'encaisse pas avant.
  // Par l'heure, pas par `isFetchedAfterMount` : la copie relue d'IndexedDB
  // apres l'ouverture y passe pour une lecture fraiche.
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const {
    data: summary,
    dataUpdatedAt,
    refetch,
    isError,
    isFetching,
  } = useQuery<PaymentSummary | null>({
    queryKey: ['paymentSummary', tenantId, orderId],
    queryFn: async () => {
      const res = await answered(actionGetPaymentSummary(tenantId, orderId));
      if (res.error) throw new Error(res.error);
      return res.summary ?? null;
    },
    staleTime: 0,
    refetchOnMount: 'always',
    // Une coupure se dit tout de suite : sans cela la relecture reste en pause.
    retry: false,
  });

  const load = refetch;
  const verified = !isError && dataUpdatedAt >= openedAt;

  const unreadable = (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-app-text-muted">{t(summary ? 'checkFailed' : 'loadError')}</p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setOpenedAt(Date.now());
          void load();
        }}
        disabled={isFetching}
        className="h-9 text-xs"
      >
        {t('checkAgain')}
      </Button>
    </div>
  );

  if (!summary) {
    return isError ? (
      <div className="rounded-xl border border-app-border p-3">{unreadable}</div>
    ) : null;
  }

  // summary.due / net / remaining and each tender.amount are integer MINOR units.
  const fmt = (amount: number) => formatCurrencyMinor(amount, currency);
  // Une methode inconnue (donnee historique) reste lisible telle quelle plutot
  // que d'afficher une cle i18n brute.
  const methodLabel = (method: string) =>
    (ALL_PAYMENT_METHOD_IDS as readonly string[]).includes(method)
      ? tMethod(`${method}.label`)
      : method;
  // Settled ('paid') or comped: nothing left, even after a partial refund (M5).
  const remaining = remainingDue(summary);
  // Rembourser par defaut avec le moyen du dernier encaissement abouti.
  const lastTenderMethod = summary.tenders.findLast(
    (tender) => tender.status === 'completed',
  )?.method;
  // Un moyen deja utilise sur CETTE commande reste remboursable, meme s'il n'est
  // plus propose (desactive, ou pays du restaurant change).
  const refundChoices = ALL_PAYMENT_METHOD_IDS.filter(
    (id) =>
      methodChoices.includes(id) ||
      summary.tenders.some((tender) => tender.status === 'completed' && tender.method === id),
  );
  const refundMethod: PaymentMethodId | null = effectivePaymentMethod(
    refundMethodChoice ?? refundChoices.find((id) => id === lastTenderMethod) ?? null,
    refundChoices,
  );
  const isComp = summary.paymentStatus === 'comp';
  // A comped order is closed for free: hide the settle/refund inputs.
  // Lot 3 : un poste borne sans moyen mobile money active n'a rien a encaisser.
  const canSettle =
    verified &&
    canPay &&
    methodChoices.length > 0 &&
    remaining > 0 &&
    summary.paymentStatus !== 'paid' &&
    !isComp &&
    !orderCancelled;
  const canRefund = verified && canGiveMoneyBack && summary.net > 0;
  // Comp only applies to a fully-unsettled order (the server rejects partial).
  const canOfferComp =
    verified && canComp && summary.paymentStatus === 'pending' && !orderCancelled;
  // Put an unpaid order on a running tab (never once paid or comped).
  const canAttach =
    verified && canPayFull && summary.paymentStatus !== 'paid' && !isComp && !orderCancelled;

  /**
   * Relit la base. Le geste en cours y figure deja (reponse perdue, cle rejouee
   * avec un autre montant) : on le dit, et seulement alors la cle est liberee.
   * Renvoie null si la base n'a pas repondu : la cle reste, rien ne part.
   */
  const reread = async (
    key: { current: string | null },
    clear: () => void,
  ): Promise<{ summary: PaymentSummary; booked: boolean } | null> => {
    const { data: fresh, isError: failed } = await load();
    if (failed || !fresh) return null;
    const row = key.current && fresh.tenders.find((x) => x.clientRequestId === key.current);
    if (!row) return { summary: fresh, booked: false };
    key.current = null;
    clear();
    toast({
      title: t('alreadyRecorded', { amount: fmt(row.amount) }),
      description: t('alreadyRecordedDesc'),
    });
    onUpdate();
    return { summary: fresh, booked: true };
  };

  /** Vrai si la base dit encore ce que la fiche affiche. */
  const stillCurrent = async (
    key: { current: string | null },
    clear: () => void,
  ): Promise<boolean> => {
    const now = await reread(key, clear);
    if (!now) {
      toast({ title: t('checkFailed'), variant: 'destructive' });
      return false;
    }
    if (now.booked) return false;
    if (
      now.summary.due === summary.due &&
      now.summary.net === summary.net &&
      now.summary.paymentStatus === summary.paymentStatus
    )
      return true;
    toast({ title: t('sheetChanged'), description: t('sheetChangedDesc'), variant: 'destructive' });
    onUpdate();
    return false;
  };

  /** Un geste d'argent : envoyer, puis relire la base. Vrai s'il a abouti. */
  const submit = async (
    key: { current: string | null },
    clear: () => void,
    title: { done: string; failed: string },
    send: (requestId: string) => Promise<{ error?: string }>,
  ): Promise<boolean> => {
    // F5: la cle est frappee UNE FOIS par geste et conservee tant que la base
    // n'a pas dit ce qu'il est devenu. Un double-tap ou une tablette relancee
    // rejoue la MEME cle, et l'index unique refuse le second mouvement.
    key.current ??= crypto.randomUUID();
    let error: string | undefined;
    try {
      error = (await answered(send(key.current))).error;
    } catch {
      // Reponse perdue : le geste est peut-etre inscrit, la relecture le dira.
      error = t('answerLost');
    }
    if (error) {
      const now = await reread(key, clear);
      if (!now?.booked) toast({ title: title.failed, description: error, variant: 'destructive' });
      return false;
    }
    // Geste abouti: la prochaine saisie est un NOUVEAU mouvement de caisse.
    key.current = null;
    clear();
    toast({ title: title.done });
    await load();
    onUpdate();
    return true;
  };

  const clearTender = () => {
    setTenderAmount('');
    setTenderReference('');
    setCashGiven('');
  };

  const handleRecord = async () => {
    // The cashier types a MAJOR-unit amount (e.g. 12.50); the ledger stores minor.
    const amount = parseFloat(tenderAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (tenderMethod === null || !tenderReady) return;
    // Facultative. Inferieure au versement : bouton desactive (tenderReady).
    const cashTenderedMinor =
      tenderMethod === 'cash' && Number.isFinite(givenMajor) && givenMajor > 0
        ? toMinorUnits(givenMajor, currency)
        : undefined;
    setLoading(true);
    try {
      if (!(await stillCurrent(tenderKeyRef, clearTender))) return;
      const recorded = await submit(
        tenderKeyRef,
        clearTender,
        { done: t('tenderRecorded'), failed: t('paymentError') },
        (requestId) =>
          actionRecordTender(
            tenantId,
            orderId,
            toMinorUnits(amount, currency),
            tenderMethod,
            requestId,
            tenderNeedsReference ? normalizePaymentReference(tenderReference) : undefined,
            cashTenderedMinor,
          ),
      );
      if (recorded) void offerReceipt(tenantId, orderId);
    } finally {
      setLoading(false);
    }
  };

  const handleRefund = async () => {
    // Major-unit input -> minor-unit ledger row.
    const amount = parseFloat(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (refundMethod === null) return;
    const minor = toMinorUnits(amount, currency);
    const clearRefund = () => setRefundAmount('');
    setLoading(true);
    try {
      if (!(await stillCurrent(refundKeyRef, clearRefund))) return;
      // Lot 3 : niveau borne, la validation d'un responsable d'abord (pour CE
      // montant au plus, sur CETTE commande, 2 minutes).
      let overrideId: string | undefined;
      if (refundMode === 'code') {
        const granted = await askOverride({ act: 'refund', orderId, amount: minor });
        if (!granted) return;
        overrideId = granted;
        // La saisie du code prend du temps : la note a pu changer entre-temps.
        if (!(await stillCurrent(refundKeyRef, clearRefund))) return;
      }
      await submit(
        refundKeyRef,
        clearRefund,
        { done: t('refunded'), failed: t('refundError') },
        (requestId) =>
          actionRefundOrder(tenantId, orderId, minor, refundMethod, requestId, overrideId),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <SectionCard
        icon={Wallet01Icon}
        title={t('ledger')}
        compact
        contentClassName="space-y-3"
        action={
          isComp ? (
            <Badge className="bg-status-info-bg text-status-info border-0 text-[10px]">
              {t('compedBadge')}
            </Badge>
          ) : undefined
        }
      >
        {/* Totals */}
        <div className="space-y-1 text-xs">
          <div className="flex justify-between text-app-text-muted">
            <span>{t('amountDue')}</span>
            <span className="tabular-nums font-mono text-app-text">{fmt(summary.due)}</span>
          </div>
          <div className="flex justify-between text-app-text-muted">
            <span>{t('netPaid')}</span>
            <span className="tabular-nums font-mono text-app-text">{fmt(summary.net)}</span>
          </div>
          {/* Une commande annulee ne doit plus rien: pas de "Reste a payer". */}
          {remaining > 0 && !orderCancelled && (
            <p className="font-semibold text-[var(--warning)] tabular-nums">
              {t('remaining', { amount: fmt(remaining) })}
            </p>
          )}
        </div>

        {/* Tender history */}
        <div className="space-y-1">
          <p className="text-[10px] font-medium text-app-text-secondary uppercase tracking-wider">
            {t('tenderHistory')}
          </p>
          {summary.tenders.length === 0 ? (
            <p className="text-xs text-app-text-muted">{t('noTenders')}</p>
          ) : (
            <ul className="divide-y divide-app-border">
              {summary.tenders.map((tender) => (
                <li key={tender.id} className="flex items-center justify-between py-1 text-xs">
                  <span className="text-app-text-muted">
                    {methodLabel(tender.method)}
                    {tender.reference && (
                      <span className="ml-1.5 font-mono text-[10px] text-app-text-secondary">
                        {t('tenderReference', { reference: tender.reference })}
                      </span>
                    )}
                    {tender.status === 'completed' && tender.cashTendered != null && (
                      <span className="ml-1.5 font-mono text-[10px] text-app-text-secondary">
                        {t('tenderCashGiven', {
                          given: fmt(tender.cashTendered),
                          change: fmt(tender.cashTendered - tender.amount),
                        })}
                      </span>
                    )}
                  </span>
                  <span
                    className={
                      tender.status === 'refunded'
                        ? 'tabular-nums font-mono text-[var(--muted-foreground)]'
                        : 'tabular-nums font-mono text-app-text'
                    }
                  >
                    {tender.status === 'refunded' ? '-' : ''}
                    {fmt(tender.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {(isError || (!verified && !isFetching)) && unreadable}
        {!isError && !verified && isFetching && (
          <p role="status" className="text-xs text-app-text-muted">
            {t('checking')}
          </p>
        )}

        {/* Record a (partial) payment */}
        {canSettle && (
          <div className="flex flex-wrap gap-1.5">
            <PaymentMethodPicker
              value={tenderMethod}
              onChange={(m) => {
                // A Wave reference must never leave with another wallet: retype it.
                setTenderMethodChoice(m);
                setTenderReference('');
                setCashGiven('');
              }}
              choices={methodChoices}
              disabled={loading}
            />
            {tenderMethod === null && (
              <p className="w-full text-xs text-app-text-secondary">{t('chooseMethod')}</p>
            )}
            {tenderNeedsReference && (
              <PaymentReferenceInput
                method={tenderMethod}
                value={tenderReference}
                onChange={setTenderReference}
                disabled={loading}
                compact
              />
            )}
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder={String(fromMinorUnits(remaining, currency))}
              value={tenderAmount}
              onChange={(e) => setTenderAmount(e.target.value)}
              aria-label={t('amount')}
              className="h-9 min-w-0 flex-1 basis-24 text-base md:text-sm"
            />
            {tenderMethod === 'cash' && (
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder={t('cashTenderedShort')}
                value={cashGiven}
                onChange={(e) => setCashGiven(e.target.value)}
                aria-label={t('cashTendered')}
                aria-invalid={cashGivenTooLow}
                aria-describedby={cashGivenTooLow ? cashGivenErrorId : undefined}
                className="h-9 min-w-0 flex-1 basis-24 text-base md:text-sm"
              />
            )}
            {cashGivenTooLow && (
              <p id={cashGivenErrorId} role="alert" className="w-full text-xs text-status-error">
                {t('cashTenderedTooLow')}
              </p>
            )}
            <Button
              size="sm"
              onClick={handleRecord}
              disabled={loading || !tenderAmount || !tenderReady}
              className="h-9 flex-1 text-xs"
            >
              {loading ? (
                <HugeiconsIcon
                  size={14}
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="animate-spin"
                />
              ) : (
                <HugeiconsIcon size={14} icon={PlusSignIcon} strokeWidth={1.5} />
              )}
              {t('recordPayment')}
            </Button>
          </div>
        )}

        {/* Refund */}
        {canRefund && (
          <div className="flex flex-wrap gap-1.5">
            <PaymentMethodPicker
              value={refundMethod}
              onChange={setRefundMethodChoice}
              choices={refundChoices}
              disabled={loading}
            />
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder={String(fromMinorUnits(summary.net, currency))}
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              aria-label={t('refundAmount')}
              className="h-9 min-w-0 flex-1 basis-24 text-base md:text-sm"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefund}
              disabled={loading || !refundAmount || refundMethod === null}
              className="h-9 flex-1 text-xs"
            >
              <HugeiconsIcon size={14} icon={RotateLeft01Icon} strokeWidth={1.5} />
              {t('refund')}
            </Button>
          </div>
        )}

        {/* D9: annuler un offert (proprietaire ou gerant, journee de service) */}
        {canCancelComp && isComp && !orderCancelled && (
          <CancelCompDialog
            tenantId={tenantId}
            orderId={orderId}
            onCancelled={async () => {
              await load();
              onUpdate();
            }}
          />
        )}

        {/* Comp / offrir (manager) - only for a still-unsettled order */}
        {canOfferComp && (
          <CompOrderDialog
            tenantId={tenantId}
            orderId={orderId}
            onComped={async () => {
              await load();
              onUpdate();
            }}
          />
        )}
      </SectionCard>

      {/* Put the order on a running house-account tab */}
      {canAttach && (
        <AttachToHouseAccount tenantId={tenantId} orderId={orderId} onAttached={onUpdate} />
      )}

      {/* Manager notes (append-only trail) */}
      <OrderNotesSection tenantId={tenantId} orderId={orderId} />
      {overrideDialog}
    </div>
  );
}
