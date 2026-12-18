// Types dashboard & statistiques pour l'administration multi-tenant ATTABL SaaS

// --- Dashboard -----------------------------------------------

export interface DashboardStats {
  /** Total de la periode refuse ou illisible : ne pas afficher 0. */
  revenueUnavailable?: boolean;
  ordersUnavailable?: boolean;
  ordersToday: number;
  revenueToday: number;
  /** Paid revenue / paid orders of the day (minor units), see averagePaidTicket. */
  avgTicketToday: number;
  activeItems: number;
  activeCards: number;
  ordersTrend?: number;
  revenueTrend?: number;
  avgTicketTrend?: number;
}
