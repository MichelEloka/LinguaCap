-- Vague 3 · fichiers des ressources du professeur (EVO-014) et effacement d'un compte (EVO-049).
--
-- Espace Storage privé linguacap-resources, à noms aléatoires sans identifiant de compte. Médias réserve le dépôt
-- (upload_path), le navigateur y dépose le fichier avec le jeton de son auteur, puis Médias contrôle le type réel lu
-- dans les octets : un PDF ou un son est gardé tel quel (object_path = upload_path) ; une image est réencodée sans
-- métadonnées sous un autre nom aléatoire (object_path), et l'original est effacé.
-- Statuts : pending (dépôt attendu), available (fichier contrôlé), rejected (fichier refusé), removed (envoi abandonné
-- ou compte supprimé). deleted_at : fichiers effacés de Storage.
-- Lecture : Apprentissage décide qui lit une ressource (son professeur, l'administration, un élève qui l'a dans son
-- parcours ou une proposition ouverte) ; Médias pose alors une autorisation de 60 secondes (teacher_file_grants) et
-- signe une adresse de 300 secondes avec le jeton du lecteur.
-- Effacement d'un compte : Médias ferme les lignes du compte et liste ses objets ; Identités les efface avec sa clé
-- d'administration, puis Médias supprime les lignes (DELETE sur productions et profile_photos).

create table media.teacher_files (
    id uuid primary key,
    owner_id uuid not null,
    kind text not null check (kind in ('document', 'image', 'audio')),
    declared_mime text not null check (declared_mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp',
                                                         'audio/mpeg', 'audio/wav', 'audio/mp4')),
    declared_size bigint not null check (declared_size between 1 and 15728640),
    upload_path text not null unique check (upload_path ~ '^[a-f0-9]{32}\.(pdf|jpg|png|webp|mp3|wav|m4a)$'),
    object_path text not null unique check (object_path ~ '^[a-f0-9]{32}\.(pdf|jpg|png|webp|mp3|wav|m4a)$'),
    mime_type text check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp',
                                        'audio/mpeg', 'audio/wav', 'audio/mp4')),
    size_bytes bigint check (size_bytes between 1 and 15728640),
    width integer check (width between 1 and 2000),
    height integer check (height between 1 and 2000),
    status text not null default 'pending' check (status in ('pending', 'available', 'rejected', 'removed')),
    reason text check (length(reason) <= 300),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    finalized_at timestamptz,
    removed_at timestamptz,
    deleted_at timestamptz,
    -- Un PDF ou un son est servi tel que déposé ; une image réencodée l'est sous un autre nom.
    check ((kind = 'image') = (upload_path <> object_path)),
    check (status <> 'available' or (finalized_at is not null and mime_type is not null and size_bytes is not null)),
    check ((width is null) = (height is null)),
    check (kind = 'image' or width is null),
    check (status <> 'available' or kind <> 'image' or width is not null),
    check ((status = 'removed') = (removed_at is not null)),
    check (deleted_at is null or status in ('rejected', 'removed'))
);
create index teacher_files_owner_idx on media.teacher_files (owner_id, created_at desc);
-- Fichiers à effacer de Storage (refusés, abandonnés), purgés lors des dépôts suivants de leur propriétaire.
create index teacher_files_purge_idx on media.teacher_files (owner_id, removed_at)
    where status in ('rejected', 'removed') and deleted_at is null;
revoke all on media.teacher_files from public, anon, authenticated;

-- Autorisations de lecture de 60 secondes, posées après le contrôle des droits par Apprentissage.
create table media.teacher_file_grants (
    actor_id uuid not null,
    file_id uuid not null references media.teacher_files(id),
    expires_at timestamptz not null,
    primary key (actor_id, file_id)
);
create index teacher_file_grants_file_idx on media.teacher_file_grants (file_id);
create index teacher_file_grants_expiry_idx on media.teacher_file_grants (expires_at);
revoke all on media.teacher_file_grants from public, anon, authenticated;

-- Effacement d'un compte et purge des autorisations expirées (jusqu'ici jamais supprimées).
create index productions_owner_idx on media.productions (owner_id);
create index production_read_grants_path_idx on media.production_read_grants (object_path);
create index production_read_grants_expiry_idx on media.production_read_grants (expires_at);
create index storage_read_grants_expiry_idx on media.storage_read_grants (expires_at);

-- La base de test légère (PostgreSQL sans Supabase) passe ce bloc : ni Storage ni auth.uid().
do $storage$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values ('linguacap-resources', 'linguacap-resources', false, 15728640,
                array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'audio/mpeg', 'audio/wav',
                      'audio/mp4', 'audio/x-wav', 'audio/wave', 'audio/x-m4a', 'audio/mp3'])
        on conflict (id) do update
            set public = false, file_size_limit = excluded.file_size_limit,
                allowed_mime_types = excluded.allowed_mime_types;
    end if;

    if to_regclass('storage.objects') is not null and to_regprocedure('auth.uid()') is not null then
        -- Dépôt : au nom réservé, par son auteur, avant l'expiration ; le fichier réencodé d'une image, par Médias
        -- avec le jeton de l'auteur pendant la finalisation (ce nom n'est communiqué à personne avant).
        create function media.can_upload_teacher_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.teacher_files file
                where file.owner_id = auth.uid()
                      and file.status = 'pending'
                      and ((file.upload_path = requested_path and file.expires_at > now())
                           or (file.object_path = requested_path and file.object_path <> file.upload_path))
            )
        $policy$;

        -- Contrôle et effacement par le seul auteur : le dépôt en cours (sonde du type, réencodage, refus ou abandon)
        -- et ses fichiers refusés ou abandonnés. Un fichier disponible ne s'efface jamais par cette voie.
        create function media.can_manage_teacher_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.teacher_files file
                where file.owner_id = auth.uid()
                      and (file.upload_path = requested_path or file.object_path = requested_path)
                      and file.status in ('pending', 'rejected', 'removed')
            )
        $policy$;

        -- Lecture d'un fichier disponible par un lecteur autorisé depuis moins de 60 secondes (adresse signée).
        create function media.can_read_teacher_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.teacher_file_grants grant_row
                join media.teacher_files file on file.id = grant_row.file_id
                where grant_row.actor_id = auth.uid()
                      and grant_row.expires_at > now()
                      and file.object_path = requested_path
                      and file.status = 'available'
            )
        $policy$;

        revoke all on function media.can_upload_teacher_file(text) from public;
        revoke all on function media.can_manage_teacher_file(text) from public;
        revoke all on function media.can_read_teacher_file(text) from public;
        grant execute on function media.can_upload_teacher_file(text) to authenticated;
        grant execute on function media.can_manage_teacher_file(text) to authenticated;
        grant execute on function media.can_read_teacher_file(text) to authenticated;

        create policy "LinguaCap reserved teacher file upload"
            on storage.objects for insert to authenticated
            with check (bucket_id = 'linguacap-resources' and media.can_upload_teacher_file(name));
        -- Remplacement aux mêmes conditions : un envoi ou une finalisation interrompus peuvent être rejoués.
        create policy "LinguaCap reserved teacher file replace"
            on storage.objects for update to authenticated
            using (bucket_id = 'linguacap-resources' and media.can_upload_teacher_file(name))
            with check (bucket_id = 'linguacap-resources' and media.can_upload_teacher_file(name));
        create policy "LinguaCap teacher file check or read"
            on storage.objects for select to authenticated
            using (bucket_id = 'linguacap-resources'
                   and (media.can_manage_teacher_file(name) or media.can_read_teacher_file(name)));
        create policy "LinguaCap teacher file discard"
            on storage.objects for delete to authenticated
            using (bucket_id = 'linguacap-resources' and media.can_manage_teacher_file(name));
    end if;
end;
$storage$;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_media') then
        grant select, insert, update, delete on media.teacher_files, media.teacher_file_grants to lingua_media;
        grant delete on media.productions, media.profile_photos to lingua_media;
    end if;
end;
$$;
