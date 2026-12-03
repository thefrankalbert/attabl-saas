import { z } from 'zod';

/** Ce que le restaurateur peut exporter en CSV depuis ses reglages. */
export const dataExportKindSchema = z.enum(['menu', 'orders']);

export type DataExportKind = z.infer<typeof dataExportKindSchema>;
