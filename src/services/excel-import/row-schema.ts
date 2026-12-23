import { z } from 'zod';

// --- Row Validation Schema ------------------------------------

export const excelRowSchema = z.object({
  category: z
    .string({ error: 'Categorie obligatoire' })
    .min(1, 'Categorie obligatoire')
    .max(100, 'Catégorie trop longue (100 caractères maximum)'),
  categoryEn: z
    .string()
    .max(100, 'Catégorie EN trop longue (100 caractères maximum)')
    .nullable()
    .optional(),
  name: z
    .string({ error: "Nom de l'article obligatoire" })
    .min(1, "Nom de l'article obligatoire")
    .max(200, "Nom de l'article trop long (200 caractères maximum)"),
  nameEn: z
    .string()
    .max(200, "Nom de l'article EN trop long (200 caractères maximum)")
    .nullable()
    .optional(),
  description: z
    .string()
    .max(1000, 'Description trop longue (1000 caractères maximum)')
    .nullable()
    .optional(),
  descriptionEn: z
    .string()
    .max(1000, 'Description EN trop longue (1000 caractères maximum)')
    .nullable()
    .optional(),
  price: z
    .number({ error: 'Prix manquant ou illisible' })
    .positive('Le prix doit être supérieur à zéro')
    // Audit B46: colonne numeric(10,2). Sans borne, une faute de frappe passait
    // ici et Postgres refusait tout le lot de 50 plats a l'insertion.
    .max(99_999_999, 'Prix trop élevé (99 999 999 maximum)'),
  // null = case laissee vide (voir le parser).
  isAvailable: z.boolean().nullable(),
  isFeatured: z.boolean().nullable(),
  menu: z.string().max(100, 'Nom de carte trop long (100 caractères maximum)').nullable(),
});
