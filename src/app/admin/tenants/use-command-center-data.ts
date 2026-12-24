'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { REVERIFICATION_CODE } from '@/lib/auth/reverification-code';
import type {
  ChartDataPoint,
  ChartPeriod,
  CommandCenterTotals,
  LocationStat,
  RecentOrder,
  Tenant,
  TenantAlert,
} from '@/types/command-center.types';
import { buildOverview, toMajorAmount, windowStart } from './command-center.derive';
import { buildAlerts } from './command-center.alerts';
import {
  createCommandCenterService,
  type CommandCenterChart,
  type CommandCenterOverview,
} from '@/services/command-center.service';

const AUTO_REFRESH_MS = 60_000;
/** Les longues periodes se relisent moins souvent: elles bougent peu. */
const CHART_REFRESH_MS: Record<ChartPeriod, number> = {
  '7d': AUTO_REFRESH_MS,
  '30d': 5 * AUTO_REFRESH_MS,
  '90d': 15 * AUTO_REFRESH_MS,
};

interface UseCommandCenterDataParams {
  /** Restaurants charges par le serveur (50 au plus pour le super administrateur). */
  tenants: Tenant[];
  /**
   * Super administrateur: les chiffres passent par la route serveur
   * /api/admin/command-center (service_role apres requireSuperAdmin), car la RLS
   * de `orders` ne lui ouvre que ses propres restaurants (revue L017, A19).
   * Proprietaire: lecture directe avec sa session, bornee a ses restaurants.
   */
  superAdmin: boolean;
}

interface OverviewState {
  locations: LocationStat[];
  totals: CommandCenterTotals;
  alerts: TenantAlert[];
  recentOrders: RecentOrder[];
  truncated: boolean;
  at: Date;
}

interface ChartState {
  period: ChartPeriod;
  data: ChartDataPoint[];
  truncated: boolean;
}

export interface CommandCenterData {
  loading: boolean;
  locations: LocationStat[];
  /** La lecture a echoue avant tout resultat: aucun chiffre n'est connu. */
  figuresUnavailable: boolean;
  totals: CommandCenterTotals | null;
  alerts: TenantAlert[];
  recentOrders: RecentOrder[];
  /** Heure des chiffres affiches. */
  updatedAt: Date | null;
  truncated: boolean;
  error: boolean;
  chartData: ChartDataPoint[];
  chartTruncated: boolean;
  chartError: boolean;
  isChartLoading: boolean;
  isRefreshing: boolean;
  refresh: () => Promise<void>;
  /** Boite de saisie du code (preuve de plateforme trop ancienne), a rendre une fois. */
  reverificationDialog: ReactElement;
}

/** `code` = `reverification_requise` : le dernier code TOTP est trop ancien. */
async function fetchFromPlatformRoute<T>(body: unknown): Promise<{ data?: T; code?: string }> {
  const res = await fetch('/api/admin/command-center', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const refus = (await res.json().catch(() => null)) as { code?: string } | null;
    if (res.status === 403 && refus?.code === REVERIFICATION_CODE) {
      return { code: REVERIFICATION_CODE };
    }
    throw new Error(`command-center route ${res.status}`);
  }
  const json = (await res.json()) as { data: T };
  return { data: json.data };
}

/** Code refuse dans la boite: le chargement s'arrete sans bruit (ni journal d'erreur). */
class ReverificationDeclinedError extends Error {}

export function useCommandCenterData(
  { tenants, superAdmin }: UseCommandCenterDataParams,
  period: ChartPeriod,
): CommandCenterData {
  const supabase = useMemo(() => createClient(), []);
  const { reverifiable, dialog: reverificationDialog, isOpen } = useReverification();
  // Apres une annulation, plus aucune requete ni boite tant que l'utilisateur ne
  // relance pas lui-meme (bouton Actualiser): pas de boite toutes les 60 s.
  const declinedRef = useRef(false);
  // Boite ouverte: le rafraichissement automatique s'abstient (pas d'attendants en plus).
  const dialogOpenRef = useRef(false);
  useEffect(() => {
    dialogOpenRef.current = isOpen;
  }, [isOpen]);

  const tenantIds = useMemo(() => tenants.map((t) => t.id), [tenants]);
  const [overview, setOverview] = useState<OverviewState | null>(null);
  const [error, setError] = useState(false);
  const [chart, setChart] = useState<ChartState | null>(null);
  const [chartErrorFor, setChartErrorFor] = useState<ChartPeriod | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const callPlatformRoute = useCallback(
    async <T>(body: unknown): Promise<T> => {
      if (declinedRef.current) throw new ReverificationDeclinedError();
      const res = await reverifiable(() => fetchFromPlatformRoute<T>(body));
      if (res.data === undefined) {
        declinedRef.current = true;
        throw new ReverificationDeclinedError();
      }
      return res.data;
    },
    [reverifiable],
  );

  const reportFailure = useCallback(
    (scope: string, err: unknown) => {
      if (err instanceof ReverificationDeclinedError) return;
      logger.error('command-center fetch failed', err, { scope, tenantCount: tenantIds.length });
    },
    [tenantIds],
  );

  // Garde de requete: une reponse lente ne remplace jamais une plus recente.
  const overviewRequestRef = useRef(0);
  const hasSalesRef = useRef(true);

  const fetchOverview = useCallback(async () => {
    if (tenantIds.length === 0) return;
    const requestId = ++overviewRequestRef.current;
    const now = new Date();
    const start = windowStart(tenants, 1, now).toISOString();
    try {
      const raw = superAdmin
        ? await callPlatformRoute<CommandCenterOverview>({ kind: 'overview', tenantIds, start })
        : await createCommandCenterService(supabase).loadOverview(tenantIds, start);
      const byId = new Map(tenants.map((t) => [t.id, t]));
      const built = buildOverview(tenants, raw.orders, raw.payments, now);
      if (requestId !== overviewRequestRef.current) return;
      // Sans vente, "Premiers pas" remplace le graphique: inutile de le relire.
      hasSalesRef.current = superAdmin || built.totals.had_activity;
      setOverview({
        locations: built.locations,
        totals: built.totals,
        alerts: buildAlerts(tenants, built.alertOrders, now),
        recentOrders: raw.recentOrders.map((o) => ({
          id: o.id,
          order_number: o.order_number || '-',
          total: toMajorAmount(o),
          status: o.status || 'pending',
          created_at: o.created_at,
          tenant_name: o.tenants?.name || byId.get(o.tenant_id)?.name || '',
          tenant_slug: o.tenants?.slug || byId.get(o.tenant_id)?.slug || '',
          currency: o.display_currency ?? byId.get(o.tenant_id)?.currency ?? null,
        })),
        truncated: raw.truncated,
        at: now,
      });
      setError(false);
    } catch (err) {
      if (requestId !== overviewRequestRef.current) return;
      reportFailure('fetchOverview', err);
      setError(true);
    }
  }, [superAdmin, supabase, tenants, tenantIds, callPlatformRoute, reportFailure]);

  // Garde de requete (revue L017, A20): seule la DERNIERE demande de graphique
  // ecrit l'etat. Une lecture de la meme periode deja en cours n'est pas
  // relancee: sur connexion lente, chaque relance annulait la precedente.
  const chartRequestRef = useRef(0);
  const chartInFlightRef = useRef<string | null>(null);
  const chartReadAtRef = useRef(0);

  const fetchChart = useCallback(async () => {
    if (tenantIds.length === 0) return;
    const key = `${period}:${tenantIds.join()}`;
    if (chartInFlightRef.current === key) return;
    chartInFlightRef.current = key;
    const requestId = ++chartRequestRef.current;
    chartReadAtRef.current = Date.now();
    try {
      // ponytail: la periode est relue en entier; a 30 restaurants actifs,
      // passer a une agregation SQL (audit D6).
      const raw = superAdmin
        ? await callPlatformRoute<CommandCenterChart>({ kind: 'chart', tenantIds, period })
        : await createCommandCenterService(supabase).loadChart(tenants, period);
      if (requestId !== chartRequestRef.current) return;
      setChart({ period, data: raw.data, truncated: raw.truncated });
      setChartErrorFor(null);
    } catch (err) {
      if (requestId !== chartRequestRef.current) return;
      reportFailure('fetchChart', err);
      setChartErrorFor(period);
    } finally {
      if (requestId === chartRequestRef.current) chartInFlightRef.current = null;
    }
  }, [superAdmin, supabase, tenants, tenantIds, period, callPlatformRoute, reportFailure]);

  const refresh = useCallback(async () => {
    // Relance voulue par l'utilisateur: la boite peut s'ouvrir a nouveau.
    declinedRef.current = false;
    setIsRefreshing(true);
    try {
      await Promise.all([fetchOverview(), fetchChart()]);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchOverview, fetchChart]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    void fetchChart();
  }, [fetchChart]);

  // Reference stable: l'intervalle appelle toujours la derniere version.
  const autoRef = useRef(refresh);
  useEffect(() => {
    autoRef.current = async () => {
      const chartDue = Date.now() - chartReadAtRef.current >= CHART_REFRESH_MS[period];
      await Promise.all([fetchOverview(), chartDue && hasSalesRef.current && fetchChart()]);
    };
  }, [fetchOverview, fetchChart, period]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !declinedRef.current &&
        !dialogOpenRef.current
      ) {
        void autoRef.current();
      }
    }, AUTO_REFRESH_MS);
    return () => clearInterval(interval);
  }, []);

  // Panne avant tout resultat: les restaurants fournis par le serveur restent
  // affiches et accessibles, sans chiffres, au lieu d'une liste vide et de "0".
  const figuresUnavailable = error && !overview;
  const emptyLocations = useMemo<LocationStat[]>(
    () =>
      tenants.map((tenant) => ({
        tenant,
        revenue: 0,
        revenue_yesterday: 0,
        orders: 0,
        orders_yesterday: 0,
        pending: 0,
        figures_unavailable: true,
      })),
    [tenants],
  );

  return {
    loading: tenantIds.length > 0 && !overview && !error,
    locations: overview?.locations ?? emptyLocations,
    figuresUnavailable,
    totals: overview?.totals ?? null,
    alerts: overview?.alerts ?? [],
    recentOrders: overview?.recentOrders ?? [],
    updatedAt: overview?.at ?? null,
    truncated: overview?.truncated ?? false,
    error,
    // Les points d'une autre periode ne sont jamais montres sous la periode choisie.
    chartData: chart?.period === period ? chart.data : [],
    chartTruncated: chart?.period === period && chart.truncated,
    chartError: chartErrorFor === period,
    isChartLoading: tenantIds.length > 0 && chart?.period !== period && chartErrorFor !== period,
    isRefreshing,
    refresh,
    reverificationDialog,
  };
}
