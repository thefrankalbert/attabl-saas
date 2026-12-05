-- Espaces de fichiers (storage.buckets) de la base de TEST.
--
-- Pourquoi un fichier a part: supabase/schema.sql emporte les POLITIQUES du
-- stockage (storage.objects) mais pas les espaces eux-memes, crees un par un par
-- d'anciennes migrations deja comprises dans l'instantane. Sur un projet Supabase
-- neuf, ils n'existent donc pas, et tout envoi de photo, logo, son ou QR echoue.
--
-- Les cinq espaces sont publics (servis par leur adresse), comme en production
-- (voir l'annexe "politiques du stockage" de schema.sql). Limites reprises des
-- migrations 20261124151100 (tenant-sounds, qr-designs), 20261127120000 (images)
-- et 20261204170200 (menu-items); `logos` recoit les memes limites que les autres
-- espaces d'images.
--
-- Rejouable (ON CONFLICT DO UPDATE). Lance par charger-base-staging.sh en fin de
-- chargement. Sans effet si le schema storage n'existe pas.
do $bucket$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'schema storage absent : espaces de fichiers non crees';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values
    ('logos',        'logos',        true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
    ('menu-items',   'menu-items',   true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
    ('qr-designs',   'qr-designs',   true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
    ('images',       'images',       true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
    ('tenant-sounds','tenant-sounds',true, 2097152, array['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp3'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
end
$bucket$;
