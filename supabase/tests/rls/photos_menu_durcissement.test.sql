-- Photos du menu (migration 20261204170200, audit Atfood K1.6, K1.7, K1.11,
-- K1.12) : isolation croisee entre deux restaurants pour les brouillons de
-- photos et les fichiers du bucket menu-items, auteur des brouillons, colonne
-- image_uploaded_by fermee a anon, limites du bucket.
--
-- La base pgTAP n'a pas les tables du schema storage. Le test cree une
-- version minimale de storage.objects et storage.buckets DANS sa transaction
-- (annulee a la fin), avec storage.foldername comme Supabase, puis rejoue la
-- migration des politiques du bucket (20261124120200) et celle-ci avec \ir.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(28);

-- ------------------------------------------------- schema storage minimal
create table storage.buckets (
  id text primary key,
  name text,
  public boolean,
  file_size_limit bigint,
  allowed_mime_types text[]
);
insert into storage.buckets (id, name, public) values ('menu-items', 'menu-items', true);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text
);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

create function storage.foldername(name text) returns text[]
language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
grant execute on function storage.foldername(text) to authenticated;

\ir ../../migrations/20261124120200_politiques_photos_menu_si_absentes.sql
\ir ../../migrations/20261204170200_photos_menu_durcissement.sql

-- ------------------------------------------------- deux restaurants
-- A : un gerant et un collegue ; B : un gerant (l'intrus).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('fa111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photos-a@test.local', 'x', now(), now()),
  ('fa222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photos-a2@test.local', 'x', now(), now()),
  ('fa333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'photos-b@test.local', 'x', now(), now());
insert into public.tenants (id, slug, name, is_active, subscription_plan, subscription_status)
values ('fa000000-0000-4000-8000-00000000000a', 'durci-a', 'Durci A', true, 'pro', 'active'),
       ('fa000000-0000-4000-8000-00000000000b', 'durci-b', 'Durci B', true, 'pro', 'active');
insert into public.admin_users (tenant_id, user_id, email, postes, is_active)
values ('fa000000-0000-4000-8000-00000000000a', 'fa111111-1111-4111-8111-111111111111',
        'photos-a@test.local', array['manager'], true),
       ('fa000000-0000-4000-8000-00000000000a', 'fa222222-2222-4222-8222-222222222222',
        'photos-a2@test.local', array['manager'], true),
       ('fa000000-0000-4000-8000-00000000000b', 'fa333333-3333-4333-8333-333333333333',
        'photos-b@test.local', array['manager'], true);

insert into public.dish_photo_drafts (id, tenant_id, created_by, storage_path)
values ('fad00000-0000-4000-8000-00000000000a', 'fa000000-0000-4000-8000-00000000000a',
        'fa111111-1111-4111-8111-111111111111', 'fa000000-0000-4000-8000-00000000000a/drafts/a.jpg');
insert into storage.objects (bucket_id, name)
values ('menu-items', 'fa000000-0000-4000-8000-00000000000a/plat-a.jpg'),
       ('menu-items', 'fa000000-0000-4000-8000-00000000000b/plat-b.jpg');

-- ------------------------------------------------- K1.6 auteur des brouillons
set local role authenticated;
set local request.jwt.claims = '{"sub":"fa111111-1111-4111-8111-111111111111","role":"authenticated"}';
select is((select count(*)::int from public.dish_photo_drafts), 1,
  'temoin positif: le gerant de A lit le brouillon de son restaurant');
select lives_ok(
  $$insert into public.dish_photo_drafts (tenant_id, created_by, storage_path)
    values ('fa000000-0000-4000-8000-00000000000a', 'fa111111-1111-4111-8111-111111111111', 'a/moi.jpg')$$,
  'le gerant cree un brouillon a son nom');
select throws_ok(
  $$insert into public.dish_photo_drafts (tenant_id, created_by, storage_path)
    values ('fa000000-0000-4000-8000-00000000000a', 'fa222222-2222-4222-8222-222222222222', 'a/collegue.jpg')$$,
  '42501', null, 'K1.6: un brouillon attribue a un collegue est refuse');
select throws_ok(
  $$update public.dish_photo_drafts set created_by = 'fa222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'K1.6: l auteur d un brouillon ne se reattribue pas par UPDATE');
select lives_ok(
  $$update public.dish_photo_drafts set status = 'pending' where tenant_id = 'fa000000-0000-4000-8000-00000000000a'$$,
  'temoin positif: le gerant modifie le statut d un brouillon de son restaurant');

-- ------------------------------------------------- K1.11 brouillons, restaurant B contre A
set local request.jwt.claims = '{"sub":"fa333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((select count(*)::int from public.dish_photo_drafts
            where tenant_id = 'fa000000-0000-4000-8000-00000000000a'),
  0, 'B ne lit aucun brouillon de A');
select throws_ok(
  $$insert into public.dish_photo_drafts (tenant_id, created_by, storage_path)
    values ('fa000000-0000-4000-8000-00000000000a', 'fa333333-3333-4333-8333-333333333333', 'a/intrus.jpg')$$,
  '42501', null, 'B ne cree aucun brouillon chez A, meme a son nom');
select lives_ok(
  $$delete from public.dish_photo_drafts where tenant_id = 'fa000000-0000-4000-8000-00000000000a'$$,
  'la suppression de B chez A ne leve pas d erreur (RLS filtre)');
select lives_ok(
  $$update public.dish_photo_drafts set status = 'attached' where tenant_id = 'fa000000-0000-4000-8000-00000000000a'$$,
  'la modification de B chez A ne leve pas d erreur (RLS filtre)');
select lives_ok(
  $$insert into public.dish_photo_drafts (tenant_id, created_by, storage_path)
    values ('fa000000-0000-4000-8000-00000000000b', 'fa333333-3333-4333-8333-333333333333', 'b/moi.jpg')$$,
  'temoin positif: B cree un brouillon chez lui');
reset role;

select is((select count(*)::int from public.dish_photo_drafts
            where tenant_id = 'fa000000-0000-4000-8000-00000000000a'),
  2, 'les brouillons de A sont intacts apres les essais de B');
select is((select status from public.dish_photo_drafts where id = 'fad00000-0000-4000-8000-00000000000a'),
  'pending', 'le statut du brouillon de A n a pas change');

-- ------------------------------------------------- K1.11 fichiers du bucket, B contre A
set local role authenticated;
set local request.jwt.claims = '{"sub":"fa333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((select array_agg(name order by name) from storage.objects where bucket_id = 'menu-items'),
  array['fa000000-0000-4000-8000-00000000000b/plat-b.jpg'],
  'B ne voit que les fichiers de son restaurant');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-items', 'fa000000-0000-4000-8000-00000000000a/intrus.jpg')$$,
  '42501', null, 'B ne depose aucun fichier dans le dossier de A');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-items', 'fa000000-0000-4000-8000-00000000000a/drafts/intrus.jpg')$$,
  '42501', null, 'B ne depose aucun brouillon dans le dossier de A');
select lives_ok(
  $$delete from storage.objects where name like 'fa000000-0000-4000-8000-00000000000a/%'$$,
  'la suppression de B chez A ne leve pas d erreur (RLS filtre)');
select lives_ok(
  $$update storage.objects set name = 'fa000000-0000-4000-8000-00000000000b/vole.jpg'
     where name = 'fa000000-0000-4000-8000-00000000000a/plat-a.jpg'$$,
  'le deplacement par B d un fichier de A ne leve pas d erreur (RLS filtre)');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('menu-items', 'fa000000-0000-4000-8000-00000000000b/nouveau.jpg')$$,
  'temoin positif: B depose un fichier dans son dossier');
reset role;

select is((select count(*)::int from storage.objects
            where name = 'fa000000-0000-4000-8000-00000000000a/plat-a.jpg'),
  1, 'le fichier de A est intact apres les essais de B');

-- ------------------------------------------------- K1.7 image_uploaded_by fermee a anon
select ok(not has_column_privilege('anon', 'public.menu_items', 'image_uploaded_by', 'select'),
  'anon ne peut pas lire menu_items.image_uploaded_by');
select is(
  (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
    where a.attrelid = 'public.menu_items'::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname <> 'image_uploaded_by'
      and not has_column_privilege('anon', 'public.menu_items', a.attname::text, 'select')),
  null,
  'anon lit toutes les autres colonnes (une colonne ajoutee sans GRANT a anon fait echouer ce test)');
select ok(has_column_privilege('authenticated', 'public.menu_items', 'image_uploaded_by', 'select'),
  'authenticated garde la colonne (application et tableau de bord)');

set local role anon;
select throws_ok($$select image_uploaded_by from public.menu_items$$,
  '42501', null, 'anon: lire image_uploaded_by est refuse');
select lives_ok(
  $$select id, tenant_id, category_id, name, name_en, description, description_en, price, prices,
           image_url, images, is_available, is_featured, is_vegetarian, is_spicy, allergens,
           calories, rating, rating_count, created_at, deleted_at, masque_par_stock
      from public.menu_items$$,
  'temoin positif: anon lit les colonnes de la vitrine');
reset role;

-- ------------------------------------------------- K1.12 limites du bucket
select is((select file_size_limit from storage.buckets where id = 'menu-items'), 5242880::bigint,
  'menu-items: 5 Mo au plus par fichier');
select is((select allowed_mime_types from storage.buckets where id = 'menu-items'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'menu-items: JPEG, PNG et WebP seulement');

-- ------------------------------------------------- rejeu
\ir ../../migrations/20261204170200_photos_menu_durcissement.sql
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'dish_photo_drafts'),
  4, 'rejeu: quatre politiques sur dish_photo_drafts, sans doublon ni ancienne politique');
select ok(not has_column_privilege('anon', 'public.menu_items', 'image_uploaded_by', 'select'),
  'rejeu: image_uploaded_by reste fermee a anon');

select * from finish();
rollback;
