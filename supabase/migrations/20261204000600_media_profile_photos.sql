-- P2 · photo de profil (EVO-015) : espace Storage public à noms aléatoires, dépôt direct réservé par Médias.
-- Le navigateur dépose l'original sous upload_path ; Médias le contrôle, le réencode (JPEG 256 × 256, sans
-- métadonnées) sous object_path, un autre nom aléatoire sans lien avec le compte, puis supprime l'original. Seule
-- l'adresse publique de object_path est communiquée, et seulement à ceux qui voient déjà le profil (Identités).
-- Statuts : pending (dépôt attendu), available (fichier réencodé ; attached_at marque la photo du profil), rejected
-- (fichier refusé), removed (remplacée, retirée, ou jamais associée). deleted_at : fichiers effacés de Storage.

create table media.profile_photos (
    id uuid primary key,
    owner_id uuid not null,
    upload_path text not null unique check (upload_path ~ '^[a-f0-9]{32}\.(jpg|png)$'),
    object_path text not null unique check (object_path ~ '^[a-f0-9]{32}\.jpg$'),
    declared_mime text not null check (declared_mime in ('image/jpeg', 'image/png')),
    declared_size bigint not null check (declared_size between 1 and 524288),
    size_bytes bigint check (size_bytes between 1 and 524288),
    status text not null default 'pending' check (status in ('pending', 'available', 'rejected', 'removed')),
    reason text,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    finalized_at timestamptz,
    attached_at timestamptz,
    removed_at timestamptz,
    deleted_at timestamptz,
    check (upload_path <> object_path),
    check (status <> 'available' or (finalized_at is not null and size_bytes is not null)),
    check (attached_at is null or status in ('available', 'removed')),
    check ((status = 'removed') = (removed_at is not null)),
    check (deleted_at is null or status in ('rejected', 'removed'))
);
-- Une seule photo associée par compte.
create unique index profile_photos_attached_idx on media.profile_photos (owner_id)
    where status = 'available' and attached_at is not null;
create index profile_photos_owner_idx on media.profile_photos (owner_id, created_at desc);
-- Fichiers à effacer de Storage (refusés, remplacés, retirés), purgés au fil des appels.
create index profile_photos_purge_idx on media.profile_photos (removed_at)
    where status in ('rejected', 'removed') and deleted_at is null;
revoke all on media.profile_photos from public, anon, authenticated;

do $storage$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values ('linguacap-avatars', 'linguacap-avatars', true, 524288, array['image/jpeg', 'image/png'])
        on conflict (id) do update
            set public = true, file_size_limit = excluded.file_size_limit,
                allowed_mime_types = excluded.allowed_mime_types;
    end if;

    if to_regclass('storage.objects') is not null and to_regprocedure('auth.uid()') is not null then
        -- Dépôt : l'original par son auteur avant l'expiration ; le fichier réencodé, par Médias avec le jeton de
        -- l'auteur, pendant la finalisation (object_path n'est communiqué à personne avant).
        create function media.can_upload_profile_photo(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.profile_photos photo
                where photo.owner_id = auth.uid()
                      and photo.status = 'pending'
                      and ((photo.upload_path = requested_path and photo.expires_at > now())
                           or photo.object_path = requested_path)
            )
        $policy$;

        -- Lecture authentifiée et suppression : le dépôt en cours par son auteur (contrôle, réencodage, refus ou
        -- abandon) ; les fichiers refusés ou retirés par tout compte connecté, pour qu'ils soient effacés au plus vite
        -- (leur photo n'est plus montrée à personne). Les photos disponibles se lisent par l'adresse publique.
        create function media.can_manage_profile_photo(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.profile_photos photo
                where (photo.upload_path = requested_path or photo.object_path = requested_path)
                      and (photo.status in ('rejected', 'removed')
                           or photo.status = 'pending' and photo.owner_id = auth.uid())
            )
        $policy$;

        revoke all on function media.can_upload_profile_photo(text) from public;
        revoke all on function media.can_manage_profile_photo(text) from public;
        grant execute on function media.can_upload_profile_photo(text) to authenticated;
        grant execute on function media.can_manage_profile_photo(text) to authenticated;

        create policy "LinguaCap reserved profile photo upload"
            on storage.objects for insert to authenticated
            with check (bucket_id = 'linguacap-avatars' and media.can_upload_profile_photo(name));
        -- Remplacement aux mêmes conditions : un envoi ou une finalisation interrompus peuvent être rejoués.
        create policy "LinguaCap reserved profile photo replace"
            on storage.objects for update to authenticated
            using (bucket_id = 'linguacap-avatars' and media.can_upload_profile_photo(name))
            with check (bucket_id = 'linguacap-avatars' and media.can_upload_profile_photo(name));
        create policy "LinguaCap profile photo check"
            on storage.objects for select to authenticated
            using (bucket_id = 'linguacap-avatars' and media.can_manage_profile_photo(name));
        create policy "LinguaCap profile photo discard"
            on storage.objects for delete to authenticated
            using (bucket_id = 'linguacap-avatars' and media.can_manage_profile_photo(name));
    end if;
end;
$storage$;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_media') then
        grant select, insert, update on media.profile_photos to lingua_media;
    end if;
end;
$$;
