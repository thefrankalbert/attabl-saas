-- Lot 4 des roles, PR A : invitation par lien, empreinte du jeton, controle de
-- l'invitant en base (conception-lot4 A.7 et A.10, contre-audit v2 N1).
-- Chaque regle a un temoin positif ET un temoin negatif.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(94);

\ir ../lot2_jeu_commun.sql

-- Identifiants du jeu commun (restaurant A) : 01 owner, 02 manager, 11 waiter.
-- Restaurant B : 21 owner. Ajouts de ce test :
--   comptes 1NN (51 a 69) qui rejoignent ou servent d'invitants ;
--   lignes 2NN : 61 gerant retire, 62 gerant desactive, 63 gerant sans
--   team.manage, 64 gerant dont orders.refund est retire par reglage personnel,
--   65 serveur retire (cas MEMBER_REMOVED) ;
--   invitations 7NN.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('c2000000-0000-4000-8000-0000000001' || g)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'lot4-' || g || '@test.local', 'x', now(), now()
  from generate_series(51, 69) g;

insert into public.admin_users (id, tenant_id, user_id, email, full_name, postes, is_active)
select ('c2000000-0000-4000-8000-0000000002' || x.n)::uuid,
       'c2000000-0000-4000-8000-00000000000a',
       ('c2000000-0000-4000-8000-0000000001' || x.n)::uuid,
       'lot4-' || x.n || '@test.local', 'Membre ' || x.n, array[x.poste], true
  from (values (61, 'manager'), (62, 'manager'), (63, 'manager'), (64, 'manager'), (65, 'waiter')) as x(n, poste);
update public.admin_users set deleted_at = now() where id = 'c2000000-0000-4000-8000-000000000261';
update public.admin_users set is_active = false where id = 'c2000000-0000-4000-8000-000000000262';
update public.admin_users set permission_overrides = '{"team.manage": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000263';
update public.admin_users set permission_overrides = '{"orders.refund": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000264';
update public.admin_users set deleted_at = now() where id = 'c2000000-0000-4000-8000-000000000265';

-- Fabrique d'invitation (superutilisateur, comme le service_role du serveur).
create function pg_temp.inv(p_n int, p_canal text, p_email text, p_postes text[], p_by_n int,
                            p_exp interval default interval '1 day', p_tel text default null,
                            p_prenom text default null, p_status text default 'pending',
                            p_tenant char default 'a')
returns void language sql as $$
  insert into public.invitations (id, tenant_id, canal, email, postes, invited_by, token_hash,
                                  expires_at, status, telephone_contact, prenom_prevu)
  values (('c2000000-0000-4000-8000-000000000' || p_n)::uuid,
          ('c2000000-0000-4000-8000-00000000000' || p_tenant)::uuid,
          p_canal, p_email, p_postes,
          ('c2000000-0000-4000-8000-0000000002' || lpad(p_by_n::text, 2, '0'))::uuid,
          'h' || p_n, now() + p_exp, p_status, p_tel, p_prenom);
$$;

-- Appel des deux fonctions d'adhesion en service_role (seul role autorise).
create function pg_temp.lien(p_n int, p_user_n int, p_email text default null,
                             p_name text default null, p_phone text default null)
returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  r := public.accept_link_invitation('h' || p_n,
         ('c2000000-0000-4000-8000-0000000001' || lpad(p_user_n::text, 2, '0'))::uuid,
         coalesce(p_email, 'lot4-' || p_user_n || '@test.local'), p_name, p_phone);
  reset role;
  return r;
end $$;
create function pg_temp.mail(p_n int, p_user_n int, p_name text default 'Nouveau')
returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  r := public.accept_invitation_membership(('c2000000-0000-4000-8000-000000000' || p_n)::uuid,
         ('c2000000-0000-4000-8000-0000000001' || lpad(p_user_n::text, 2, '0'))::uuid, p_name);
  reset role;
  return r;
end $$;
create function pg_temp.statut(p_n int) returns text language sql as $$
  select status from public.invitations where id = ('c2000000-0000-4000-8000-000000000' || p_n)::uuid;
$$;
grant execute on function pg_temp.lien(int, int, text, text, text) to service_role;
grant execute on function pg_temp.mail(int, int, text) to service_role;

-- ===========================================================================
-- 1. Contraintes
-- ===========================================================================
select lives_ok($$ select pg_temp.inv(701, 'lien', null, '{waiter}', 2, interval '1 day', '+22670123456', 'Awa') $$,
                'lien sans e-mail accepte');
select lives_ok($$ select pg_temp.inv(702, 'email', 'lot4-mail-702@test.local', '{waiter}', 2) $$,
                'e-mail avec adresse accepte');
select throws_ok($$ select pg_temp.inv(703, 'lien', 'x703@test.local', '{waiter}', 2) $$,
                 '23514', null, 'lien avec e-mail refuse');
select throws_ok($$ select pg_temp.inv(704, 'email', null, '{waiter}', 2) $$,
                 '23514', null, 'e-mail sans adresse refuse');
select throws_ok($$ select pg_temp.inv(705, 'lien', null, '{waiter}', 2, interval '1 day', null, repeat('a', 61)) $$,
                 '23514', null, 'prenom de 61 caracteres refuse');
select throws_ok($$ select pg_temp.inv(706, 'lien', null, '{waiter}', 2, interval '1 day', 'abc') $$,
                 '23514', null, 'telephone non numerique refuse');
select throws_ok($$ insert into public.invitations (tenant_id, canal, postes, invited_by, expires_at)
                    values ('c2000000-0000-4000-8000-00000000000a', 'lien', '{waiter}',
                            'c2000000-0000-4000-8000-000000000202', now() + interval '1 day') $$,
                 '23514', null, 'empreinte absente refusee (invitations_jeton_present)');

-- ===========================================================================
-- 2. Empreinte (compatibilite avec l'ancien code qui ecrit `token`)
-- ===========================================================================
insert into public.invitations (id, tenant_id, email, postes, invited_by, token, expires_at)
values ('c2000000-0000-4000-8000-000000000710', 'c2000000-0000-4000-8000-00000000000a',
        'lot4-old-710@test.local', '{waiter}', 'c2000000-0000-4000-8000-000000000202',
        repeat('ab', 32), now() + interval '1 day');
select is((select token_hash from public.invitations where id = 'c2000000-0000-4000-8000-000000000710'),
          encode(sha256(convert_to(repeat('ab', 32), 'UTF8')), 'hex'),
          'INSERT avec jeton brut : empreinte sha256 calculee');
update public.invitations set token = repeat('cd', 32) where id = 'c2000000-0000-4000-8000-000000000710';
select is((select token_hash from public.invitations where id = 'c2000000-0000-4000-8000-000000000710'),
          encode(sha256(convert_to(repeat('cd', 32), 'UTF8')), 'hex'),
          'UPDATE OF token (ancien renvoi) : empreinte recalculee');
-- Audit PR #550 F2 : le nouveau code renouvelle l'empreinte ET efface le jeton
-- en clair (`token = null`). Le declencheur ne doit alors PAS recalculer
-- l'empreinte (il ne recalcule que si `token` n'est pas nul), sinon l'empreinte
-- ecrasee serait celle d'un jeton nul.
update public.invitations set token_hash = 'hrenouvele710', token = null
 where id = 'c2000000-0000-4000-8000-000000000710';
select is((select token_hash from public.invitations where id = 'c2000000-0000-4000-8000-000000000710'),
          'hrenouvele710', 'renouvellement avec token = null : l empreinte posee est conservee');
select is((select token from public.invitations where id = 'c2000000-0000-4000-8000-000000000710'),
          null, 'renouvellement avec token = null : le jeton en clair est efface');
select throws_ok($$ insert into public.invitations (tenant_id, canal, postes, invited_by, token_hash, expires_at)
                    values ('c2000000-0000-4000-8000-00000000000a', 'lien', '{waiter}',
                            'c2000000-0000-4000-8000-000000000202', 'h701', now() + interval '1 day') $$,
                 '23505', null, 'deux lignes a la meme empreinte refusees');

-- ===========================================================================
-- 3. Adhesion par lien : succes, usage unique, role projete
-- ===========================================================================
select is(pg_temp.lien(701, 51) ->> 'tenantSlug', 'lot2-a', 'service_role + bonne empreinte : adhesion');
select ok(exists (select 1 from public.admin_users
                   where user_id = 'c2000000-0000-4000-8000-000000000151'
                     and tenant_id = 'c2000000-0000-4000-8000-00000000000a'
                     and postes = '{waiter}' and phone = '+22670123456' and full_name = 'Awa'
                     and email = 'lot4-51@test.local' and is_active),
          'ligne admin_users : postes, telephone de l invitation, prenom prevu');
select is((select role from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000151'),
          'waiter', 'role projete depuis les postes (avant MIG5)');
select ok(exists (select 1 from public.invitations where id = 'c2000000-0000-4000-8000-000000000701'
                     and status = 'accepted' and accepted_at is not null
                     and accepted_user_id = 'c2000000-0000-4000-8000-000000000151'),
          'invitation acceptee, accepted_user_id renseigne');
select is(pg_temp.lien(701, 52) ->> 'error', 'INVITATION_NOT_FOUND', 'meme lien une seconde fois : refuse');

-- Nom et telephone saisis priment sur ceux de l'invitation.
select pg_temp.inv(711, 'lien', null, '{cook}', 2, interval '1 day', '+22670000000', 'Prevu');
select is(pg_temp.lien(711, 54, null, 'Moussa Traore', '+22671111111') ->> 'tenantSlug', 'lot2-a',
          'adhesion avec nom et telephone saisis');
select ok(exists (select 1 from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000154'
                     and full_name = 'Moussa Traore' and phone = '+22671111111'),
          'nom et telephone saisis retenus');

-- Une invitation {manager} ne cree jamais un proprietaire.
select pg_temp.inv(712, 'lien', null, '{manager}', 1);
select is(pg_temp.lien(712, 53) ->> 'tenantSlug', 'lot2-a', 'invitation gerant acceptee');
select ok(exists (select 1 from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000153'
                     and postes = '{manager}' and role = 'manager' and not ('owner' = any (postes))),
          'gerant cree, jamais proprietaire');

-- ===========================================================================
-- 4. Expiration, annulation, canal (N1 : le statut pose reste en base)
-- ===========================================================================
select pg_temp.inv(713, 'lien', null, '{waiter}', 2, interval '-1 hour');
select is(pg_temp.lien(713, 55) ->> 'error', 'INVITATION_EXPIRED', 'lien expire : refuse');
select is(pg_temp.statut(713), 'expired', 'N1 : le statut expired est bien ecrit (pas annule par une exception)');
select pg_temp.inv(714, 'lien', null, '{waiter}', 2, interval '1 day', null, null, 'cancelled');
select is(pg_temp.lien(714, 55) ->> 'error', 'INVITATION_NOT_FOUND', 'lien annule : refuse');
select is(pg_temp.lien(702, 55) ->> 'error', 'INVITATION_NOT_FOUND',
          'invitation e-mail presentee comme lien : refusee');
select pg_temp.inv(715, 'lien', null, '{waiter}', 2);
select throws_ok($$ select pg_temp.mail(715, 55) $$, 'P0002', null,
                 'lien presente au parcours e-mail : refuse');

-- ===========================================================================
-- 5. Invitant (deux canaux) : intact = adhesion, sinon refus et 'cancelled'
-- ===========================================================================
select is(pg_temp.mail(702, 52) ->> 'tenantSlug', 'lot2-a', 'e-mail : invitant gerant intact, adhesion');
select is(pg_temp.statut(702), 'accepted', 'temoin : invitation e-mail acceptee');

-- Gerant retire (61), desactive (62), prive de team.manage (63).
select pg_temp.inv(720, 'lien', null, '{waiter}', 61);
select pg_temp.inv(721, 'lien', null, '{waiter}', 62);
select pg_temp.inv(722, 'lien', null, '{waiter}', 63);
select pg_temp.inv(730, 'email', 'lot4-mail-730@test.local', '{waiter}', 61);
select pg_temp.inv(731, 'email', 'lot4-mail-731@test.local', '{waiter}', 62);
select pg_temp.inv(732, 'email', 'lot4-mail-732@test.local', '{waiter}', 63);
select is(pg_temp.lien(720, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'lien : invitant retire, refus');
select is(pg_temp.statut(720), 'cancelled', 'lien : invitant retire, invitation annulee');
select is(pg_temp.lien(721, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'lien : invitant desactive, refus');
select is(pg_temp.statut(721), 'cancelled', 'lien : invitant desactive, invitation annulee');
select is(pg_temp.lien(722, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'lien : invitant sans team.manage, refus');
select is(pg_temp.statut(722), 'cancelled', 'lien : invitant sans team.manage, invitation annulee');
select is(pg_temp.mail(730, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'e-mail : invitant retire, refus');
select is(pg_temp.statut(730), 'cancelled', 'e-mail : invitant retire, invitation annulee');
select is(pg_temp.mail(731, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'e-mail : invitant desactive, refus');
select is(pg_temp.statut(731), 'cancelled', 'e-mail : invitant desactive, invitation annulee');
select is(pg_temp.mail(732, 56) ->> 'error', 'INVITER_NOT_ALLOWED', 'e-mail : invitant sans team.manage, refus');
select is(pg_temp.statut(732), 'cancelled', 'e-mail : invitant sans team.manage, invitation annulee');
select ok(not exists (select 1 from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000156'),
          'aucune ligne creee pour un invitant refuse');

-- Le poste de l'invitant perd un droit que l'invitation donne : le gerant (02)
-- n'a plus l'encaissement, l'invitation {cashier} le donnerait.
select pg_temp.inv(723, 'lien', null, '{cashier}', 2);
select pg_temp.inv(733, 'email', 'lot4-mail-733@test.local', '{cashier}', 2);
select ok(private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000723'),
          'temoin : avant le reglage, le gerant peut donner le poste caissier');
insert into public.poste_permissions (tenant_id, poste, permissions)
values ('c2000000-0000-4000-8000-00000000000a', 'manager', '{"orders.pay": false}'::jsonb);
select is(pg_temp.lien(723, 57) ->> 'error', 'INVITER_NOT_ALLOWED', 'lien : droit perdu par le poste, refus');
select is(pg_temp.statut(723), 'cancelled', 'lien : droit perdu, invitation annulee');
select is(pg_temp.mail(733, 57) ->> 'error', 'INVITER_NOT_ALLOWED', 'e-mail : droit perdu par le poste, refus');
select is(pg_temp.statut(733), 'cancelled', 'e-mail : droit perdu, invitation annulee');
delete from public.poste_permissions
 where tenant_id = 'c2000000-0000-4000-8000-00000000000a' and poste = 'manager';

-- Expiration au parcours e-mail (N1 aussi).
select pg_temp.inv(734, 'email', 'lot4-mail-734@test.local', '{waiter}', 2, interval '-1 hour');
select is(pg_temp.mail(734, 58) ->> 'error', 'INVITATION_EXPIRED', 'e-mail expire : refuse');
select is(pg_temp.statut(734), 'expired', 'N1 : e-mail expire, statut expired ecrit');

-- Numero de contact recopie au parcours e-mail.
select pg_temp.inv(735, 'email', 'lot4-mail-735@test.local', '{cook}', 2, interval '1 day', '+22670999999');
select is(pg_temp.mail(735, 59) ->> 'tenantSlug', 'lot2-a', 'e-mail avec numero de contact : adhesion');
select is((select phone::text from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000159'),
          '+22670999999', 'numero de contact recopie dans admin_users.phone');

-- ===========================================================================
-- 6. Invitant lui-meme, membre retire, deja membre
-- ===========================================================================
select pg_temp.inv(740, 'lien', null, '{waiter}', 2);
select is(pg_temp.lien(740, 2) ->> 'error', 'INVITER_SELF', 'le gerant ne consomme pas son propre lien');
select is(pg_temp.statut(740), 'pending', 'temoin : le lien reste utilisable par l employe');
select pg_temp.inv(741, 'lien', null, '{waiter}', 2);
select is(pg_temp.lien(741, 65) ->> 'error', 'MEMBER_REMOVED', 'compte retire de ce restaurant : refuse');
select is(pg_temp.lien(741, 11) ->> 'error', 'ALREADY_MEMBER', 'membre vivant : refuse');
select is(pg_temp.lien(741, 60) ->> 'tenantSlug', 'lot2-a', 'temoin : un nouvel utilisateur entre');

-- ---------------------------------------------------------------------------
-- 6 bis. Audit PR #550 (securite F7) : isolation, reglage par personne, adresse
-- ---------------------------------------------------------------------------
-- (1) L'invitant doit etre une ligne de CE restaurant. Temoin : le proprietaire
-- de A, qui a tous les droits, peut donner le poste gerant ; la meme invitation
-- portee par le proprietaire de B (qui a aussi tous les droits chez lui) est
-- refusee : seule l'appartenance au restaurant les distingue.
select pg_temp.inv(760, 'lien', null, '{manager}', 1);
select pg_temp.inv(761, 'lien', null, '{manager}', 21);
select ok(private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000760'),
          'temoin : le proprietaire de A peut donner le poste gerant dans A');
select ok(not private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000761'),
          'invitant d un AUTRE restaurant : invitation hors de ses droits');
select is(pg_temp.lien(761, 66) ->> 'error', 'INVITER_NOT_ALLOWED',
          'invitant d un autre restaurant : adhesion refusee');
select is(pg_temp.statut(761), 'cancelled', 'invitant d un autre restaurant : invitation annulee');
select ok(not exists (select 1 from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000166'),
          'invitant d un autre restaurant : aucune ligne creee');

-- (2) Le reglage PAR PERSONNE de l'invitation ne peut pas depasser les droits
-- de l'invitant. Le gerant 64 a perdu orders.refund par reglage personnel.
insert into public.invitations (id, tenant_id, canal, postes, permission_overrides, invited_by,
                                token_hash, expires_at)
values ('c2000000-0000-4000-8000-000000000762', 'c2000000-0000-4000-8000-00000000000a', 'lien',
        '{waiter}', '{"orders.refund": true}'::jsonb, 'c2000000-0000-4000-8000-000000000264',
        'h762', now() + interval '1 day'),
       ('c2000000-0000-4000-8000-000000000763', 'c2000000-0000-4000-8000-00000000000a', 'lien',
        '{waiter}', '{"orders.refund": false}'::jsonb, 'c2000000-0000-4000-8000-000000000264',
        'h763', now() + interval '1 day');
select ok(private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000763'),
          'temoin : un reglage qui retire le droit reste dans les droits de l invitant');
select ok(not private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000762'),
          'reglage de l invitation qui donne un droit que l invitant n a pas : hors de ses droits');
select is(pg_temp.lien(762, 67) ->> 'error', 'INVITER_NOT_ALLOWED',
          'reglage par personne depassant l invitant : adhesion refusee');
select is(pg_temp.statut(762), 'cancelled', 'reglage depassant : invitation annulee');
select is(pg_temp.lien(763, 67) ->> 'tenantSlug', 'lot2-a', 'temoin : reglage dans les droits, adhesion');

-- (3) MEMBER_REMOVED et ALREADY_MEMBER se reconnaissent aussi par l'ADRESSE seule
-- (un autre compte, la meme adresse, casse differente). Temoin : adresse neuve.
select pg_temp.inv(764, 'lien', null, '{waiter}', 2);
select is(pg_temp.lien(764, 68, 'LOT4-65@test.local') ->> 'error', 'MEMBER_REMOVED',
          'adresse d un membre retire, autre compte : refuse');
select is(pg_temp.lien(764, 68, 'Lot2-11@test.local') ->> 'error', 'ALREADY_MEMBER',
          'adresse d un membre vivant, autre compte : refuse');
select is(pg_temp.statut(764), 'pending', 'temoin : ces refus laissent le lien utilisable');
select is(pg_temp.lien(764, 68, 'lot4-neuve-68@test.local') ->> 'tenantSlug', 'lot2-a',
          'temoin : une adresse neuve entre');

-- (4) Minimisation (audit PR #550 M4) : le numero de contact est recopie dans
-- admin_users.phone puis EFFACE de l'invitation, pour les deux canaux.
select pg_temp.inv(770, 'lien', null, '{cook}', 2, interval '1 day', '+22670555555');
select pg_temp.inv(771, 'email', 'lot4-mail-771@test.local', '{cook}', 2, interval '1 day', '+22670666666');
select is((select telephone_contact from public.invitations where id = 'c2000000-0000-4000-8000-000000000770'),
          '+22670555555', 'temoin : le numero est present tant que le lien est en attente');
select is(pg_temp.lien(770, 69) ->> 'tenantSlug', 'lot2-a', 'adhesion par lien avec numero de contact');
select is((select telephone_contact from public.invitations where id = 'c2000000-0000-4000-8000-000000000770'),
          null, 'lien accepte : numero efface de l invitation');
select is((select phone::text from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000169'),
          '+22670555555', 'lien accepte : le numero reste chez le membre');
select is((select telephone_contact from public.invitations where id = 'c2000000-0000-4000-8000-000000000771'),
          '+22670666666', 'temoin : le numero est present tant que l invitation e-mail est en attente');
select is(pg_temp.mail(771, 55) ->> 'tenantSlug', 'lot2-a', 'adhesion par e-mail avec numero de contact');
select is((select telephone_contact from public.invitations where id = 'c2000000-0000-4000-8000-000000000771'),
          null, 'e-mail accepte : numero efface de l invitation');
select is((select phone::text from public.admin_users where user_id = 'c2000000-0000-4000-8000-000000000155'),
          '+22670666666', 'e-mail accepte : le numero reste chez le membre');

-- ===========================================================================
-- 7. Parite niveau_droit_postes / niveau_droit_membre
-- ===========================================================================
update public.admin_users set permission_overrides = '{"orders.refund": true, "orders.cancel": false}'::jsonb
 where id = 'c2000000-0000-4000-8000-000000000208';
insert into public.poste_permissions (tenant_id, poste, permissions)
values ('c2000000-0000-4000-8000-00000000000a', 'bartender', '{"orders.discount": true}'::jsonb);
select is(
  (select count(*)::int from public.admin_users au cross join unnest(private.codes_droits()) c(code)
    where au.tenant_id in ('c2000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-00000000000b')
      and au.is_active and au.deleted_at is null
      and private.niveau_droit_postes(au.tenant_id, au.postes, au.permission_overrides, c.code)
          is distinct from private.niveau_droit_membre(au.id, c.code)),
  0, 'parite : niveau_droit_postes = niveau_droit_membre (tous membres vivants, 22 droits)');
select ok(
  (select count(*) from public.admin_users au cross join unnest(private.codes_droits()) c(code)
    where au.id in ('c2000000-0000-4000-8000-000000000208', 'c2000000-0000-4000-8000-000000000209')
      and private.niveau_droit_postes(au.tenant_id, au.postes, null, c.code)
          is distinct from private.niveau_droit_membre(au.id, c.code)) > 0,
  'temoin : sans le reglage par personne, la comparaison voit des ecarts');

-- ===========================================================================
-- 8. Droit d'execution : service_role seul
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select throws_ok($$ select public.accept_link_invitation('h741', 'c2000000-0000-4000-8000-000000000161', 'x@y.z', null, null) $$,
                 '42501', null, 'authenticated : accept_link_invitation refusee');
select throws_ok($$ select private.niveau_droit_postes('c2000000-0000-4000-8000-00000000000a', '{waiter}', null, 'menu.view') $$,
                 '42501', null, 'authenticated : niveau_droit_postes refusee');
select throws_ok($$ select private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000740') $$,
                 '42501', null, 'authenticated : invitation_dans_les_droits_de_l_invitant refusee');
select throws_ok($$ select public.accept_invitation_membership('c2000000-0000-4000-8000-000000000740', 'c2000000-0000-4000-8000-000000000161', 'x') $$,
                 '42501', null, 'authenticated : accept_invitation_membership refusee');
reset role;
set local role anon;
select throws_ok($$ select public.accept_link_invitation('h741', 'c2000000-0000-4000-8000-000000000161', 'x@y.z', null, null) $$,
                 '42501', null, 'anon : accept_link_invitation refusee');
select throws_ok($$ select public.accept_invitation_membership('c2000000-0000-4000-8000-000000000740', 'c2000000-0000-4000-8000-000000000161', 'x') $$,
                 '42501', null, 'anon : accept_invitation_membership refusee');
select throws_ok($$ select private.niveau_droit_postes('c2000000-0000-4000-8000-00000000000a', '{waiter}', null, 'menu.view') $$,
                 '42501', null, 'anon : niveau_droit_postes refusee');
select throws_ok($$ select private.invitation_dans_les_droits_de_l_invitant('c2000000-0000-4000-8000-000000000740') $$,
                 '42501', null, 'anon : invitation_dans_les_droits_de_l_invitant refusee');
reset role;

-- ===========================================================================
-- 9. Lecture par les clients (droits de colonnes et RLS)
-- ===========================================================================
select pg_temp.inv(750, 'lien', null, '{cook}', 21, interval '1 day', null, 'Autre', 'pending', 'b');
set local role authenticated;
set local request.jwt.claims = '{"sub":"c2000000-0000-4000-8000-000000000102","role":"authenticated"}';
select ok((select count(*) from public.invitations
            where id = 'c2000000-0000-4000-8000-000000000740' and canal = 'lien') = 1,
          'gerant de A lit canal de ses invitations');
select is((select prenom_prevu from public.invitations where id = 'c2000000-0000-4000-8000-000000000701'),
          'Awa', 'gerant de A lit prenom_prevu');
select throws_ok($$ select token_hash from public.invitations limit 1 $$, '42501', null,
                 'gerant : token_hash illisible');
select throws_ok($$ select telephone_contact from public.invitations limit 1 $$, '42501', null,
                 'gerant : telephone_contact illisible');
select is((select count(*)::int from public.invitations
            where tenant_id = 'c2000000-0000-4000-8000-00000000000b'),
          0, 'gerant de A : aucune invitation de B');
reset role;
set local role anon;
select throws_ok($$ select canal from public.invitations limit 1 $$, '42501', null, 'anon : canal illisible');
select throws_ok($$ select prenom_prevu from public.invitations limit 1 $$, '42501', null,
                 'anon : prenom_prevu illisible');
reset role;

select * from finish();
rollback;
