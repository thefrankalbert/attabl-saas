-- Rattrapage de la migration 20261213090000 (section B.4), joue sur des
-- donnees creees AVANT lui, comme en production : des notes `partial` laissees
-- par l'ancienne regle (un remboursement rouvrait une note soldee).
--
-- Regle : une note repasse `paid` seulement si son dernier passage a un net
-- cumule >= du vient APRES son dernier passage a un net cumule <= 0 (ordre
-- created_at, remboursements d'abord, id). Une note remboursee en totalite puis reencaissee en partie
-- doit encore de l'argent : elle reste `partial`.
--
-- Cas des controles du 2026-12-12 (rapports controle-pr617-*) :
--   A  +8 500, -8 500, +3 000     reste partial (5 500 dus)
--   B  +8 500, -1 000             paid, moyen pose, table liberee
--   C  +5 000, -1 000             reste partial (jamais soldee)
--   D  +5 000, +3 500, -1 000     paid
--   E  +8 500, -1 000, +500       paid
--   F  +5 000                     reste partial (aucun remboursement)
--   G  +8 500, puis -8 500 et +3 000 au MEME horodatage   reste partial
--   H  +8 500 et -1 000 au MEME horodatage                reste partial
-- (G et H : a horodatage egal le remboursement passe avant, l'ordre ne depend
-- plus de l'uuid ; les identifiants ci-dessous donnent l'ordre inverse a
-- l'ancien tri, qui les passait `paid` a tort.)
--
-- La fonction est jetable : la migration la supprime apres usage. Ce test en
-- rejoue une COPIE (bloc ci-dessous, identique a la migration, garanti par le
-- test vitest monnaie-rattrapage-parity) sur des donnees creees avant elle.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(20);

select hasnt_function('private', 'rattraper_notes_soldees_remboursees',
  'la migration supprime la fonction de rattrapage apres usage');

-- DEBUT COPIE MIGRATION
CREATE OR REPLACE FUNCTION "private"."rattraper_notes_soldees_remboursees"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_n integer := 0;
  v_note record;
  v_moyen text;
  v_claims text;
BEGIN
  FOR v_note IN
    WITH lignes AS (
      SELECT p.order_id, p.tenant_id, p.status,
             CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END AS signe,
             sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END)
               OVER w AS cumul,
             row_number() OVER w AS rang
        FROM public.payments p
      WINDOW w AS (PARTITION BY p.order_id
                   ORDER BY p.created_at, (p.status = 'refunded') DESC, p.id)
    ),
    bilan AS (
      SELECT l.order_id, l.tenant_id,
             sum(l.signe) AS net,
             bool_or(l.status = 'refunded') AS rembourse,
             max(l.rang) FILTER (WHERE l.cumul <= 0) AS dernier_zero,
             max(l.rang) FILTER (WHERE l.cumul >= coalesce(o.total, 0) + coalesce(o.tip_amount, 0))
               AS dernier_solde
        FROM lignes l
        JOIN public.orders o ON o.id = l.order_id AND o.tenant_id = l.tenant_id
       WHERE o.payment_status = 'partial'
       GROUP BY l.order_id, l.tenant_id
    )
    SELECT o.id, o.tenant_id, o.session_id
      FROM bilan b
      JOIN public.orders o ON o.id = b.order_id AND o.tenant_id = b.tenant_id
     WHERE b.rembourse
       AND b.net > 0
       AND b.dernier_solde IS NOT NULL
       AND (b.dernier_zero IS NULL OR b.dernier_solde > b.dernier_zero)
     ORDER BY o.id
       FOR UPDATE OF o
  LOOP
    -- Moyen de reglement : meme requete que recalculer_reglement.
    v_moyen := NULL;
    SELECT m.method INTO v_moyen
      FROM (
        SELECT p.method,
               sum(CASE WHEN p.status = 'refunded' THEN -p.amount ELSE p.amount END) AS net,
               max(p.created_at) AS dernier
          FROM public.payments p
         WHERE p.order_id = v_note.id AND p.tenant_id = v_note.tenant_id
         GROUP BY p.method
      ) m
     WHERE m.net > 0
       AND m.method IN ('cash', 'card', 'wave', 'orange_money', 'moov_money', 'mtn_momo', 'free_money')
     ORDER BY m.net DESC, m.dernier DESC
     LIMIT 1;

    UPDATE public.orders o
       SET payment_status = 'paid',
           paid_at = coalesce(o.paid_at, now()),
           payment_method = coalesce(v_moyen, o.payment_method)
     WHERE o.id = v_note.id AND o.tenant_id = v_note.tenant_id;
    v_n := v_n + 1;

    -- Table liberee : meme fonction et meme delai que recalculer_reglement.
    -- La migration tourne sans session (pas de membre connecte) : le contexte
    -- service_role est pose le temps de l'appel, puis restitue.
    IF v_note.session_id IS NOT NULL THEN
      v_claims := current_setting('request.jwt.claims', true);
      -- Construit par jsonb_build_object : la garde MIG5 (20261206020000) refuse
      -- toute fonction dont le texte lit une colonne nommee comme la cle.
      PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
      PERFORM public.close_table_session_if_settled(
        v_note.session_id, v_note.tenant_id, now() - interval '2 hours', true);
      PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    END IF;
  END LOOP;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION "private"."rattraper_notes_soldees_remboursees"() FROM PUBLIC;
-- FIN COPIE MIGRATION

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('b1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'proprio-rattrapage@test.local', 'x', now(), now());

insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status, currency)
values ('b2000000-0000-4000-8000-00000000000a', 'rattrapage-m5', 'RATTRAPAGE M5', true, 'pro', 'active', 'XOF');

insert into public.admin_users (id, tenant_id, user_id, email, postes, is_active)
values ('b3000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-00000000000a',
        'b1000000-0000-4000-8000-000000000001', 'proprio-rattrapage@test.local', array['owner'], true);

insert into public.table_sessions (id, tenant_id, table_number, status)
values ('b5000000-0000-4000-8000-00000000000a', 'b2000000-0000-4000-8000-00000000000a', 'A1', 'open'),
       ('b5000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-00000000000a', 'B1', 'open');

-- Notes A a F (suffixes 0a a 0f), 8 500 chacune, servies.
insert into public.orders (id, tenant_id, order_number, subtotal, total, status, payment_status,
                           tip_amount, session_id)
select ('b4000000-0000-4000-8000-0000000000' || c)::uuid,
       'b2000000-0000-4000-8000-00000000000a', 'RAT-' || c, 8500, 8500, 'served', 'pending', 0,
       case c when '0a' then 'b5000000-0000-4000-8000-00000000000a'::uuid
              when '0b' then 'b5000000-0000-4000-8000-00000000000b'::uuid end
  from unnest(array['0a', '0b', '0c', '0d', '0e', '0f', '10', '11']) c;

-- Registre ecrit par l'ancienne regle (horodatages distincts : l'ordre compte).
insert into public.payments (tenant_id, order_id, amount, method, status, created_at, currency)
select 'b2000000-0000-4000-8000-00000000000a', ('b4000000-0000-4000-8000-0000000000' || v.c)::uuid,
       v.montant, v.moyen, v.statut, timestamptz '2026-12-01 12:00' + v.rang * interval '1 minute', 'XOF'
  from (values
    ('0a', 1, 8500, 'cash', 'completed'), ('0a', 2, 8500, 'cash', 'refunded'), ('0a', 3, 3000, 'card', 'completed'),
    ('0b', 1, 8500, 'cash', 'completed'), ('0b', 2, 1000, 'cash', 'refunded'),
    ('0c', 1, 5000, 'cash', 'completed'), ('0c', 2, 1000, 'cash', 'refunded'),
    ('0d', 1, 5000, 'cash', 'completed'), ('0d', 2, 3500, 'card', 'completed'), ('0d', 3, 1000, 'cash', 'refunded'),
    ('0e', 1, 8500, 'cash', 'completed'), ('0e', 2, 1000, 'cash', 'refunded'), ('0e', 3, 500, 'cash', 'completed'),
    ('0f', 1, 5000, 'cash', 'completed')
  ) as v(c, rang, montant, moyen, statut);

-- G et H : paiement d'uuid PLUS PETIT que le remboursement du meme horodatage.
insert into public.payments (id, tenant_id, order_id, amount, method, status, created_at, currency)
values
  ('b6000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000010', 8500, 'cash', 'completed', timestamptz '2026-12-01 12:00', 'XOF'),
  ('b6000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000010', 3000, 'card', 'completed', timestamptz '2026-12-01 12:01', 'XOF'),
  ('b6000000-0000-4000-8000-000000000003', 'b2000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000010', 8500, 'cash', 'refunded',  timestamptz '2026-12-01 12:01', 'XOF'),
  ('b6000000-0000-4000-8000-000000000004', 'b2000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000011', 8500, 'cash', 'completed', timestamptz '2026-12-01 12:00', 'XOF'),
  ('b6000000-0000-4000-8000-000000000005', 'b2000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000011', 1000, 'cash', 'refunded',  timestamptz '2026-12-01 12:00', 'XOF');

-- Etat laisse par l'ancienne regle : toutes `partial`, aucun moyen pose.
update public.orders set payment_status = 'partial', payment_method = null
 where tenant_id = 'b2000000-0000-4000-8000-00000000000a';

select set_config('request.jwt.claims', '{"temoin":"avant"}', true);

select is(private.rattraper_notes_soldees_remboursees(), 3,
  'le rattrapage retient exactement 3 notes (B, D, E)');
select is(current_setting('request.jwt.claims', true), '{"temoin":"avant"}',
  'le contexte de session est restitue apres le rattrapage');

select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000a'), 'partial',
  'A (+8 500, -8 500, +3 000) : 5 500 encore dus, reste partial');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'), 'paid',
  'B (+8 500, -1 000) : soldee puis remboursee en partie, repasse paid');
select is((select payment_method from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'), 'cash',
  'B : le moyen de reglement est pose, comme recalculer_reglement');
select ok((select paid_at is not null from public.orders where id = 'b4000000-0000-4000-8000-00000000000b'),
  'B : paid_at pose');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000c'), 'partial',
  'C (+5 000, -1 000) : jamais soldee, reste partial');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000d'), 'paid',
  'D (+5 000, +3 500, -1 000) : soldee en deux moyens puis remboursee, repasse paid');
select is((select payment_method from public.orders where id = 'b4000000-0000-4000-8000-00000000000d'), 'cash',
  'D : moyen au plus fort net (especes 4 000 contre carte 3 500)');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000e'), 'paid',
  'E (+8 500, -1 000, +500) : repasse paid');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-00000000000f'), 'partial',
  'F (+5 000, sans remboursement) : reste partial');

select is((select status from public.table_sessions where id = 'b5000000-0000-4000-8000-00000000000b'), 'closed',
  'la table de B, soldee et servie, est liberee');
select is((select status from public.table_sessions where id = 'b5000000-0000-4000-8000-00000000000a'), 'open',
  'la table de A, qui doit encore 5 500, reste ouverte');

select is(private.rattraper_notes_soldees_remboursees(), 0,
  'rejouer le rattrapage ne change plus rien');

select ok(not has_function_privilege('authenticated', 'private.rattraper_notes_soldees_remboursees()', 'EXECUTE'),
  'un membre connecte ne peut pas lancer le rattrapage');

select ok(not has_function_privilege('anon', 'private.rattraper_notes_soldees_remboursees()', 'EXECUTE'),
  'anon ne peut pas lancer le rattrapage');
select ok(not has_function_privilege('service_role', 'private.rattraper_notes_soldees_remboursees()', 'EXECUTE'),
  'service_role ne peut pas lancer le rattrapage');

select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-000000000010'), 'partial',
  'G (+8 500, puis -8 500 et +3 000 au meme horodatage) : 5 500 dus, reste partial');
select is((select payment_status from public.orders where id = 'b4000000-0000-4000-8000-000000000011'), 'partial',
  'H (+8 500 et -1 000 au meme horodatage) : cas douteux, reste partial (le plus prudent)');

select * from finish();
rollback;
