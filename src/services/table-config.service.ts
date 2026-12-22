import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError, uniqueConflictOr } from './errors';
import { logger } from '@/lib/logger';
import type { ZoneInput } from '@/lib/validations/table-config.schema';
import {
  DEFAULT_CAPACITY,
  type ZoneRow,
  type TableRow,
  type ZoneWithTables,
  type ZoneWithVenueRef,
  type TableWithZoneRef,
  type TableConfigService,
} from './table-config.types';
import { createTableConfigGuards } from './table-config.guards';
import { sortByTableNumber } from '@/lib/utils/table-order';

/** Zone creee quand le restaurateur ne decrit pas sa salle (onboarding "skip"). */
const DEFAULT_ZONE_NAME = 'Salle principale';
const DEFAULT_ZONE_PREFIX = 'TAB';

/**
 * Audit B66: never send a Postgres message to the browser. The error is logged
 * server-side and the caller gets a fixed sentence.
 */
function internalError(message: string, error: { message?: string } | null | undefined) {
  logger.error(message, { error: error?.message });
  return new ServiceError(message, 'INTERNAL', error);
}

/** 23505 -> the actionable conflict message; anything else -> logged INTERNAL. */
function conflictOrInternal(
  error: { code?: string; message?: string } | null | undefined,
  conflictMessage: string,
  fallbackMessage: string,
): ServiceError {
  if (error?.code === '23505') return uniqueConflictOr(error, conflictMessage, fallbackMessage);
  return internalError(fallbackMessage, error);
}

/**
 * A generated table number may equal the NAME of another table (refused by the
 * database since migration 20261124150400, marker
 * `table_number_is_other_table_display_name: <number>`): say which table to
 * rename instead of "this number already exists". Any other error keeps the
 * usual unique-conflict handling.
 */
function tableInsertError(
  error: { code?: string; message?: string } | null | undefined,
  fallbackMessage: string,
): ServiceError {
  const marker = 'table_number_is_other_table_display_name:';
  const message = error?.message ?? '';
  if (error?.code === '23505' && message.includes(marker)) {
    const name = message.slice(message.indexOf(marker) + marker.length).trim();
    return new ServiceError(
      `Une autre table s'appelle déjà "${name}". Renommez-la, puis ajoutez vos tables.`,
      'CONFLICT',
      error,
    );
  }
  return conflictOrInternal(
    error,
    'Ce numéro de table existe déjà dans le restaurant.',
    fallbackMessage,
  );
}

/**
 * Service for managing restaurant zones and table configurations.
 * Handles bulk creation from onboarding, default configurations,
 * and incremental table additions with auto-numbering.
 */
export function createTableConfigService(supabase: SupabaseClient): TableConfigService {
  const { assertVenueOwnedByTenant, assertZoneOwnedByTenant, assertTableOwnedByTenant } =
    createTableConfigGuards(supabase);

  /**
   * Refuse de supprimer une table qui a une session ouverte (revue L015, A17).
   * `orders.table_id` est ON DELETE SET NULL et `table_sessions` est rattachee
   * par numero de table: supprimer la table detachait ses commandes sans fermer
   * la session, la note restait ouverte sans table en salle.
   * La course (une commande arrivee entre cette verification et la
   * suppression) est fermee en base: le declencheur de 20261121200300 prend le
   * verrou de la table et refuse lui aussi. Ici: un message clair, sans ecrire.
   */
  async function assertNoOpenSession(tenantId: string, tableNumbers: string[]): Promise<void> {
    if (tableNumbers.length === 0) return;
    const { data, error } = await supabase
      .from('table_sessions')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .in('table_number', tableNumbers)
      .limit(1);
    if (error) {
      throw new ServiceError('Erreur lors de la vérification des tables', 'INTERNAL', error);
    }
    if ((data ?? []).length > 0) {
      throw new ServiceError(
        'Une table est occupée. Encaissez et libérez-la avant de la supprimer.',
        'CONFLICT',
      );
    }
  }

  /**
   * Erreur d'une suppression de table ou de zone. Les deux refus du declencheur
   * de 20261121200300 sont des conflits attendus, pas des pannes: ils gardent un
   * message francais clair, sans prefixe technique (troisieme contre-audit).
   * Toute autre erreur reste interne.
   */
  function deleteError(error: { code?: string; message: string }, label: string): ServiceError {
    if (error.code === '55P03') {
      return new ServiceError(
        "Cette table est en cours d'utilisation. Réessayez dans un instant.",
        'CONFLICT',
        error,
      );
    }
    if (error.code === '23514') {
      return new ServiceError(
        'Une table est occupée. Encaissez et libérez-la avant de la supprimer.',
        'CONFLICT',
        error,
      );
    }
    return internalError(`Erreur suppression ${label}`, error);
  }

  /** Numeros des tables visees, lus cote serveur et bornes au restaurant. */
  async function tableNumbersWhere(
    tenantId: string,
    column: 'id' | 'zone_id',
    value: string,
  ): Promise<string[]> {
    const { data, error } = await supabase
      .from('tables')
      .select('table_number')
      .eq(column, value)
      .eq('tenant_id', tenantId);
    if (error) {
      throw new ServiceError('Erreur lors de la vérification des tables', 'INTERNAL', error);
    }
    return ((data ?? []) as Array<{ table_number: string | null }>)
      .map((t) => t.table_number)
      .filter((n): n is string => !!n);
  }

  return {
    /**
     * Generate a table number from a prefix and index.
     * Pure function: `${prefix}-${index}` (e.g., INT-1, TER-5).
     */
    generateTableNumber(prefix: string, index: number): string {
      return `${prefix}-${index}`;
    },

    /**
     * Bulk create zones and their tables from onboarding data.
     *
     * For each zone: inserts a zone row, then creates N tables
     * with auto-numbered names (e.g., INT-1, INT-2, ...).
     */
    async createZonesAndTables(
      tenantId: string,
      venueId: string,
      zones: ZoneInput[],
    ): Promise<ZoneWithTables[]> {
      // 1. Bulk-insert all zones in a single query
      const zoneInserts = zones.map((z) => ({
        tenant_id: tenantId,
        venue_id: venueId,
        name: z.name,
        prefix: z.prefix,
      }));

      const { data: insertedZones, error: zonesError } = await supabase
        .from('zones')
        .insert(zoneInserts)
        .select();

      if (zonesError || !insertedZones) {
        throw conflictOrInternal(
          zonesError,
          'Une zone porte déjà ce nom ou ce préfixe.',
          'Erreur création zones',
        );
      }

      const typedZones = insertedZones as ZoneRow[];

      // 2. Build all table rows for all zones in one batch
      const allTableRows = typedZones.flatMap((zone, i) => {
        const zoneInput = zones[i];
        const capacity = zoneInput.defaultCapacity ?? DEFAULT_CAPACITY;
        return Array.from({ length: zoneInput.tableCount }, (_, j) => {
          const tableNumber = this.generateTableNumber(zoneInput.prefix, j + 1);
          return {
            tenant_id: tenantId,
            zone_id: zone.id,
            table_number: tableNumber,
            display_name: tableNumber,
            capacity,
            is_active: true,
          };
        });
      });

      // 3. Bulk-insert all tables in a single query
      const { data: allTables, error: tablesError } = await supabase
        .from('tables')
        .insert(allTableRows)
        .select();

      if (tablesError || !allTables) {
        // The zones were inserted by the previous query: without their tables
        // they are empty shells that a retry would duplicate (and that make the
        // onboarding believe the dining room already exists). Remove them.
        // Audit B106: `count: 'exact'`, sinon un nettoyage qui ne supprime rien
        // (RLS, zone deja partie) passe inapercu.
        const { error: cleanupError, count: cleaned } = await supabase
          .from('zones')
          .delete({ count: 'exact' })
          .in(
            'id',
            typedZones.map((zone) => zone.id),
          )
          .eq('tenant_id', tenantId);
        if (cleanupError) {
          logger.error('Failed to remove zones after table creation failure', cleanupError, {
            tenantId,
          });
        } else if (cleaned !== typedZones.length) {
          logger.error('Zones left behind after table creation failure', {
            tenantId,
            expected: typedZones.length,
            removed: cleaned,
          });
        }
        throw tableInsertError(tablesError, 'Erreur création tables');
      }

      const typedTables = (Array.isArray(allTables) ? allTables : [allTables]) as TableRow[];

      // 4. Group tables by zone_id for the return value
      return typedZones.map((zone) => ({
        zone,
        tables: typedTables.filter((t) => t.zone_id === zone.id),
      }));
    },

    /**
     * Create a default configuration for "skip" mode during onboarding.
     *
     * Creates one zone named "Salle principale" with prefix "TAB"
     * and N tables (TAB-1, TAB-2, ..., TAB-N) with DEFAULT_CAPACITY seats (4).
     */
    async createDefaultConfig(
      tenantId: string,
      venueId: string,
      tableCount: number,
    ): Promise<ZoneWithTables> {
      // B105: le nom et le prefixe par defaut etaient poses sans regarder
      // l'existant. Une zone "Salle principale" ou un prefixe "TAB" deja crees
      // faisaient echouer l'onboarding (23505) a chaque essai, sans issue.
      const { data: existing, error: existingError } = await supabase
        .from('zones')
        .select('id, name, prefix, venue_id')
        .eq('tenant_id', tenantId);
      if (existingError) {
        throw new ServiceError('Lecture des zones impossible', 'INTERNAL', existingError);
      }
      const zones = (existing ?? []) as Array<ZoneRow & { venue_id: string | null }>;

      // La zone par defaut existe deja dans cet etablissement: on y ajoute les tables.
      const sameName = zones.find(
        (z) =>
          z.venue_id === venueId && z.name.trim().toLowerCase() === DEFAULT_ZONE_NAME.toLowerCase(),
      );
      if (sameName) {
        const tables = await this.addTablesToZone(
          tenantId,
          sameName.id,
          sameName.prefix,
          tableCount,
        );
        return { zone: sameName, tables };
      }

      // Sinon un prefixe libre: TAB, puis TAB2, TAB3...
      const takenPrefixes = new Set(zones.map((z) => String(z.prefix).toUpperCase()));
      let prefix = DEFAULT_ZONE_PREFIX;
      for (let n = 2; takenPrefixes.has(prefix); n += 1) prefix = `${DEFAULT_ZONE_PREFIX}${n}`;

      const defaultZone: ZoneInput = {
        name: DEFAULT_ZONE_NAME,
        prefix,
        tableCount,
        defaultCapacity: DEFAULT_CAPACITY,
      };

      const results = await this.createZonesAndTables(tenantId, venueId, [defaultZone]);
      return results[0];
    },

    /**
     * Add more tables to an existing zone, continuing the auto-numbering.
     *
     * Finds the max existing table number for the zone prefix,
     * then creates new tables starting from max + 1.
     * E.g., if INT-5 exists, new tables start at INT-6.
     */
    async addTablesToZone(
      tenantId: string,
      zoneId: string,
      prefix: string,
      count: number,
      capacity: number = DEFAULT_CAPACITY,
    ): Promise<TableRow[]> {
      // 0. Ownership guard: zone must belong to the verified tenant
      await assertZoneOwnedByTenant(tenantId, zoneId);

      // 1. Find the max existing table number for this prefix. Numeric max, not a
      // text sort: "BAR-9" sorts after "BAR-10" as text, which restarted the
      // numbering on an existing table once a zone had 10 tables.
      // Audit B106: une lecture en echec ne doit pas repartir a 1 (numeros en
      // double, refus 23505 trompeur).
      const { data: existing, error: existingError } = await supabase
        .from('tables')
        .select('table_number')
        .eq('tenant_id', tenantId)
        .eq('zone_id', zoneId)
        .like('table_number', `${prefix}-%`);
      if (existingError) throw internalError('Erreur lecture des tables', existingError);

      const lastNum = Math.max(
        0,
        ...(existing ?? []).map((row) => {
          const parts = String(row.table_number).split('-');
          const n = parseInt(parts[parts.length - 1], 10);
          return Number.isNaN(n) ? 0 : n;
        }),
      );
      const startIndex = lastNum + 1;

      // 2. Build new table rows
      const tableRows = Array.from({ length: count }, (_, i) => {
        const tableNumber = this.generateTableNumber(prefix, startIndex + i);
        return {
          tenant_id: tenantId,
          zone_id: zoneId,
          table_number: tableNumber,
          display_name: tableNumber,
          capacity,
          is_active: true,
        };
      });

      // 3. Bulk insert
      const { data: tables, error: tablesError } = await supabase
        .from('tables')
        .insert(tableRows)
        .select();

      if (tablesError || !tables) {
        throw tableInsertError(tablesError, 'Erreur ajout tables');
      }

      return (Array.isArray(tables) ? tables : [tables]) as TableRow[];
    },

    /**
     * Create a single zone for a venue.
     * Guarded: the venue must belong to the verified tenant.
     */
    async createZone(
      tenantId: string,
      venueId: string,
      name: string,
      prefix: string,
      displayOrder: number,
    ): Promise<void> {
      await assertVenueOwnedByTenant(tenantId, venueId);

      const { error } = await supabase.from('zones').insert([
        {
          tenant_id: tenantId,
          venue_id: venueId,
          name,
          prefix: prefix.toUpperCase(),
          display_order: displayOrder,
        },
      ]);

      if (error) {
        throw conflictOrInternal(
          error,
          'Une zone porte déjà ce nom ou ce préfixe.',
          'Erreur création zone',
        );
      }
    },

    /**
     * Update a zone's name.
     * Guarded: the zone must belong to the verified tenant.
     */
    async updateZoneName(tenantId: string, zoneId: string, name: string): Promise<void> {
      await assertZoneOwnedByTenant(tenantId, zoneId);

      const { error } = await supabase.from('zones').update({ name }).eq('id', zoneId);

      if (error) {
        throw conflictOrInternal(
          error,
          'Une zone porte déjà ce nom ou ce préfixe.',
          'Erreur mise à jour zone',
        );
      }
    },

    /**
     * Delete a zone by ID.
     * Guarded: the zone must belong to the verified tenant.
     */
    async deleteZone(tenantId: string, zoneId: string): Promise<void> {
      await assertZoneOwnedByTenant(tenantId, zoneId);
      await assertNoOpenSession(tenantId, await tableNumbersWhere(tenantId, 'zone_id', zoneId));

      const { error } = await supabase.from('zones').delete().eq('id', zoneId);

      if (error) {
        throw deleteError(error, 'zone');
      }
    },

    /**
     * Insert multiple tables into one or more zones.
     * Guarded: every target zone must belong to the verified tenant, so a
     * foreign zone_id in the batch is rejected before any write.
     */
    async insertTables(
      tenantId: string,
      tables: Array<{
        zone_id: string;
        table_number: string;
        display_name: string;
        capacity: number;
        is_active: boolean;
      }>,
    ): Promise<void> {
      const uniqueZoneIds = Array.from(new Set(tables.map((t) => t.zone_id)));

      const { data: ownedZones, error: zonesError } = await supabase
        .from('zones')
        .select('id, venue:venues!inner(tenant_id)')
        .in('id', uniqueZoneIds)
        .eq('venues.tenant_id', tenantId);

      if (zonesError) {
        throw internalError('Erreur vérification zones', zonesError);
      }

      const ownedZoneIds = new Set(((ownedZones as Array<{ id: string }>) ?? []).map((z) => z.id));
      const hasForeignZone = uniqueZoneIds.some((id) => !ownedZoneIds.has(id));
      if (hasForeignZone) {
        throw new ServiceError('Zone introuvable pour ce tenant', 'NOT_FOUND');
      }

      // tenant_id is NOT NULL in the tables schema and is never sent by the
      // caller: it is stamped here from the verified tenant, so the batch
      // cannot be attributed to another tenant.
      const { error } = await supabase
        .from('tables')
        .insert(tables.map((t) => ({ ...t, tenant_id: tenantId })));

      if (error) {
        throw tableInsertError(error, 'Erreur création tables');
      }
    },

    /**
     * Toggle the is_active flag on a table.
     * Guarded: the table must belong to the verified tenant.
     */
    async toggleTableActive(tenantId: string, tableId: string, isActive: boolean): Promise<void> {
      await assertTableOwnedByTenant(tenantId, tableId);

      const { error } = await supabase
        .from('tables')
        .update({ is_active: isActive })
        .eq('id', tableId);

      if (error) {
        throw internalError('Erreur mise à jour table', error);
      }
    },

    /**
     * Update a table's capacity.
     * Guarded: the table must belong to the verified tenant.
     */
    async updateTableCapacity(tenantId: string, tableId: string, capacity: number): Promise<void> {
      await assertTableOwnedByTenant(tenantId, tableId);

      const { error } = await supabase.from('tables').update({ capacity }).eq('id', tableId);

      if (error) {
        throw internalError('Erreur mise à jour capacité', error);
      }
    },

    /**
     * Update a table's display name.
     * Guarded: the table must belong to the verified tenant.
     */
    async updateTableDisplayName(
      tenantId: string,
      tableId: string,
      displayName: string,
    ): Promise<void> {
      await assertTableOwnedByTenant(tenantId, tableId);

      const { error } = await supabase
        .from('tables')
        .update({ display_name: displayName })
        .eq('id', tableId);

      if (error) {
        // 23505: the name is another table's number (migration
        // 20261124150400): the QR of that table would land on this one.
        throw conflictOrInternal(
          error,
          "Ce nom est déjà le numéro d'une autre table du restaurant.",
          'Erreur mise à jour nom table',
        );
      }
    },

    /**
     * Delete a table by ID.
     * Guarded: the table must belong to the verified tenant.
     */
    async deleteTable(tenantId: string, tableId: string): Promise<void> {
      await assertTableOwnedByTenant(tenantId, tableId);
      await assertNoOpenSession(tenantId, await tableNumbersWhere(tenantId, 'id', tableId));

      const { error } = await supabase.from('tables').delete().eq('id', tableId);

      if (error) {
        throw deleteError(error, 'table');
      }
    },

    /**
     * List all zones for a venue (ordered by display_order).
     * Filters by venue's tenant to enforce multi-tenant isolation even if
     * a venueId leaks or is guessed (defense-in-depth beyond RLS).
     */
    async listZonesForVenue(tenantId: string, venueId: string): Promise<ZoneWithVenueRef[]> {
      const { data, error } = await supabase
        .from('zones')
        .select('*, venue:venues!inner(tenant_id)')
        .eq('venue_id', venueId)
        .eq('venues.tenant_id', tenantId)
        .order('display_order');

      if (error) {
        throw internalError('Erreur chargement zones', error);
      }
      return (data as ZoneWithVenueRef[]) || [];
    },

    /**
     * List all tables for a zone (ordered by table_number).
     * Filters by the zone's venue's tenant for multi-tenant isolation.
     */
    async listTablesForZone(tenantId: string, zoneId: string): Promise<TableWithZoneRef[]> {
      const { data, error } = await supabase
        .from('tables')
        .select('*, zone:zones!inner(venue:venues!inner(tenant_id))')
        .eq('zone_id', zoneId)
        .eq('zones.venues.tenant_id', tenantId)
        .order('table_number');

      if (error) {
        throw internalError('Erreur chargement tables', error);
      }
      return sortByTableNumber((data as TableWithZoneRef[]) || []);
    },
  };
}
