'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { getPostesConfig } from '@/lib/role-config';
import type { ServiceFloorLabels } from './ServiceFloorPlan';
import type { ServiceSidePanelLabels } from './ServiceSidePanel';
import type { ServiceTableDetailLabels } from './ServiceTableDetail';

// Builds the memoized label bundles handed down to the Service dashboard
// sub-components (floor, metrics bar, side panel, mobile orders, table detail).
// Every visible text goes through next-intl (fr-FR and en-US).
export function useServiceLabels() {
  const t = useTranslations('service');
  const tc = useTranslations('common');
  const tu = useTranslations('users');

  const floorLabels = useMemo<ServiceFloorLabels>(
    () => ({
      allTab: tc('all'),
      roomsAria: t('roomsAria'),
      viewAria: t('viewAria'),
      statusFilterAria: t('statusFilterAria'),
      gridMode: t('gridMode'),
      planMode: t('planMode'),
      searchPlaceholder: t('searchPlaceholder'),
      free: t('statusFree'),
      occupied: t('statusOccupied'),
      reserved: t('statusOccupied'),
      cleaning: t('statusOccupied'),
      noTablesMatch: t('noTablesMatch'),
      seatsShort: t('seatsShort'),
      minShort: t('minShort'),
      dropServerHint: t('dropServerHint'),
      noServerAssigned: t('noServerAssigned'),
      release: t('release'),
      releaseAria: t('releaseAssignment'),
      tableAria: (name: string) => t('tableAria', { name }),
      sinceMinutes: (min: number) => t('sinceMinutes', { min }),
      occupiedSummary: t('occupiedSummary'),
      freeSummary: t('freeSummary'),
      reservedSummary: t('reservedSummary'),
      filteredByServerLabel: (name: string) => t('filteredByServer', { name }),
      clearFilterAria: t('clearFilter'),
      editLayout: t('editLayout'),
      exitEditLayout: t('exitEditLayout'),
      resetLayout: t('resetLayout'),
      editModeHint: t('editModeHint'),
    }),
    [t, tc],
  );

  const metricsLabels = useMemo(
    () => ({
      occupationRate: t('occupationRate'),
      waitTime: t('avgWaitTime'),
      minShort: t('minShort'),
      occupiedSummary: t('occupiedSummary'),
      freeSummary: t('freeSummary'),
      reservedSummary: t('reservedSummary'),
      cleaningSummary: t('cleaningSummary'),
      activeAssignments: t('activeAssignmentsShort'),
      tablesTotal: t('tablesTotal'),
      coversLabel: t('coversLabel'),
      coversSub: t('coversSub'),
    }),
    [t],
  );

  const panelLabels = useMemo<ServiceSidePanelLabels>(
    () => ({
      tabServers: t('tabServers'),
      tabOrders: t('tabOrders'),
      inService: t('inService'),
      available: t('available'),
      onBreak: t('onBreak'),
      availableStateEmpty: t('availableEmpty'),
      inServiceEmpty: t('inServiceEmpty'),
      ordersEmpty: t('ordersEmpty'),
      dragHint: t('dragHint'),
      markDelivered: t('markDelivered'),
      tableShort: t('tableShort'),
      itemsCount: (count: number) => t('itemsCount', { count }),
      minutesAgoShort: (min: number) => t('minutesAgoShort', { min }),
      // Libelles traduits de TOUS les postes du serveur (cumul).
      postesName: (postes: readonly string[] | undefined) =>
        getPostesConfig(postes, tu)
          .map((poste) => poste.label)
          .join(', '),
      availableStatus: t('availableStatus'),
      tablesPlural: (n: number) => t('tablesPlural', { count: n }),
      filteredByServerLabel: (name: string) => t('filteredByServer', { name }),
    }),
    [t, tu],
  );

  const mobileOrdersLabels = useMemo(
    () => ({
      title: t('ordersActiveTitle'),
      empty: t('ordersEmpty'),
      markDelivered: t('markDelivered'),
      tableShort: t('tableShort'),
      minutesAgoShort: (min: number) => t('minutesAgoShort', { min }),
      itemsCount: (n: number) => t('itemsCount', { count: n }),
    }),
    [t],
  );

  const detailLabels = useMemo<ServiceTableDetailLabels>(
    () => ({
      tableLabel: t('tableLabel'),
      detailDescription: t('detailDescription'),
      seatsLabel: t('seatsLabel'),
      statusFree: t('statusFree'),
      statusOccupied: t('statusOccupied'),
      memberFallback: tc('teamMember'),
      arrivalRow: t('arrivalRow'),
      assignedServerSection: t('assignedServerSection'),
      noServerAssigned: t('noServerAssigned'),
      selectServer: t('selectServer'),
      releaseBtn: t('release'),
      currentOrderSection: t('currentOrderSection'),
      orderEmpty: t('orderEmpty'),
      orderOpened: t('orderOpened'),
      orderTotal: tc('total'),
      moveTableBtn: t('moveTableBtn'),
      freeTableBtn: t('freeTableBtn'),
      freeTableSuccess: t('freeTableSuccess'),
      reassignTitle: t('reassignTitle'),
      reassignDescription: t('reassignDescription'),
      reassignPlaceholder: t('reassignPlaceholder'),
      reassignNoFreeTables: t('reassignNoFreeTables'),
      reassignConfirm: t('reassignConfirm'),
      reassignCancel: tc('cancel'),
      reassignMoving: t('reassignMoving'),
      reassignSuccess: t('reassignSuccess'),
      reassignError: t('reassignError'),
      postesName: (postes: readonly string[] | undefined) =>
        getPostesConfig(postes, tu)
          .map((poste) => poste.label)
          .join(', '),
    }),
    [t, tc, tu],
  );

  return { floorLabels, metricsLabels, panelLabels, mobileOrdersLabels, detailLabels };
}
