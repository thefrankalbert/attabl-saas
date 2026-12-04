-- Decision D10 (2026-12-03): les quatre moyens mobile money (Wave, Orange Money,
-- MTN Money, Free Money) sont proposes a tous les restaurants, en mode "declare"
-- (la caisse note comment le client a paye, l'argent arrive sur le compte
-- marchand du restaurant). Registre du code: src/lib/payments/methods.ts.
--
-- 1. Le defaut de tenants.enabled_payment_methods passe de {cash, card} aux six
--    moyens: un restaurant cree ensuite voit tout sans rien activer.
-- 2. Les restaurants EXISTANTS qui ont exactement la liste par defaut d'avant
--    ({cash, card}, dans n'importe quel ordre) recoivent les six. Un restaurant
--    dont la liste differe (un choix explicite) n'est PAS touche: rien n'est retire.
--
-- Additive et idempotente (rejouable sans effet). Aucun BEGIN/COMMIT: le runner
-- (supabase db push, psql --single-transaction) fournit la transaction.
--
-- Ordre de mise en production: le CODE d'abord (fusion et deploiement), puis
-- cette migration juste apres. Pourquoi: l'ancien code ne connait que cash et
-- card dans le formulaire des modes de paiement; un restaurant qui enregistre
-- ses reglages avec l'ancien code RETIRE les 4 moyens que cette migration vient
-- d'ajouter. Le nouveau code les garde, donc la migration passe apres lui.
--
-- Retour arriere: supabase/retour-arriere/20261204120000_moyens_mobile_money_par_defaut.sql

ALTER TABLE public.tenants
  ALTER COLUMN enabled_payment_methods
  SET DEFAULT ARRAY['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']::text[];

UPDATE public.tenants
SET enabled_payment_methods =
  ARRAY['cash', 'card', 'wave', 'orange_money', 'mtn_momo', 'free_money']::text[]
WHERE enabled_payment_methods @> ARRAY['cash', 'card']::text[]
  AND enabled_payment_methods <@ ARRAY['cash', 'card']::text[];
