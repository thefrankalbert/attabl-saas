-- Retour arriere de 20261204120000_moyens_mobile_money_par_defaut.sql.
-- Rend seulement le DEFAUT d'avant. Les listes deja etendues ne sont PAS
-- reduites: on ne peut pas distinguer un restaurant mis a jour par la migration
-- d'un restaurant qui a choisi les six moyens lui-meme, et retirer un moyen
-- ferait refuser les encaissements en cours.
ALTER TABLE public.tenants
  ALTER COLUMN enabled_payment_methods
  SET DEFAULT ARRAY['cash', 'card']::text[];
