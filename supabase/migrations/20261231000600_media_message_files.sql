-- EVO-129 · pièces jointes de la messagerie (fils à deux et groupes) : images (aperçu), PDF, sons, documents courants.
--
-- Espace Storage PRIVÉ linguacap-message-files, jamais public, à noms aléatoires sans identifiant de compte ; 10 Mo au
-- plus par fichier. Médias réserve le dépôt (upload_path, 30 minutes) à la demande de Suivi, le navigateur y dépose le
-- fichier avec le jeton de son auteur, puis Médias contrôle le type réel lu dans les octets (et la fin d'un PDF) : le
-- fichier est gardé tel quel, jamais réencodé. Suivi le rattache au message (attach_ref : identifiant d'envoi du message)
-- et décide qui le lit (participants de la conversation) ; Médias pose alors une autorisation de 5 minutes
-- (message_file_grants) et signe une adresse de courte durée avec le jeton du lecteur.
-- Statuts : pending (dépôt attendu), available (contrôlé), rejected (refusé), removed (message supprimé, compte effacé,
-- dépôt abandonné, fichier jamais joint après 24 h). erased_at : objet effacé de Storage (avec le jeton de son auteur, ou
-- par Identités avec sa clé d'administration à l'effacement du compte).
-- Sort à l'effacement d'un compte (EVO-049) : message_files et message_file_grants **effacés** (E) : objets listés par
-- Médias, effacés par Identités (espace ajouté à sa liste), lignes supprimées par Médias ; une autorisation posée pour
-- un lecteur effacé est supprimée avec lui.
-- Droits de lingua_media aussi dans infra/pilot/db-grants.sql.

create table media.message_files (
    id uuid primary key,
    owner_id uuid not null,
    file_name text not null check (char_length(file_name) between 1 and 120),
    declared_mime text not null check (char_length(declared_mime) <= 120),
    declared_size bigint not null check (declared_size between 1 and 10485760),
    upload_path text not null unique check (upload_path ~ '^[a-f0-9]{32}\.[a-z0-9]{2,5}$'),
    mime_type text check (char_length(mime_type) <= 120),
    size_bytes bigint check (size_bytes between 1 and 10485760),
    kind text not null check (kind in ('image', 'pdf', 'audio', 'document')),
    status text not null default 'pending' check (status in ('pending', 'available', 'rejected', 'removed')),
    reason text check (length(reason) <= 300),
    attach_ref uuid,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    finalized_at timestamptz,
    attached_at timestamptz,
    removed_at timestamptz,
    erased_at timestamptz,
    check (status <> 'available' or (mime_type is not null and size_bytes is not null and finalized_at is not null)),
    check ((status = 'removed') = (removed_at is not null)),
    check (erased_at is null or status in ('rejected', 'removed'))
);
create index message_files_owner_idx on media.message_files (owner_id, created_at desc);
create index message_files_ref_idx on media.message_files (attach_ref) where attach_ref is not null;
revoke all on media.message_files from public, anon, authenticated;

create table media.message_file_grants (
    actor_id uuid not null,
    file_id uuid not null references media.message_files (id) on delete cascade,
    expires_at timestamptz not null,
    primary key (actor_id, file_id)
);
create index message_file_grants_file_idx on media.message_file_grants (file_id);
create index message_file_grants_expiry_idx on media.message_file_grants (expires_at);
revoke all on media.message_file_grants from public, anon, authenticated;

-- La base de test légère (PostgreSQL sans Supabase) passe ce bloc : ni Storage ni auth.uid().
do $storage$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values ('linguacap-message-files', 'linguacap-message-files', false, 10485760,
                array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'audio/mpeg', 'audio/wav',
                      'audio/ogg', 'audio/mp4', 'audio/webm', 'text/plain', 'application/msword',
                      'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                      'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet',
                      'application/vnd.oasis.opendocument.presentation'])
        on conflict (id) do update
            set public = false, file_size_limit = excluded.file_size_limit,
                allowed_mime_types = excluded.allowed_mime_types;
    end if;

    if to_regclass('storage.objects') is not null and to_regprocedure('auth.uid()') is not null then
        -- Dépôt : au nom réservé, par l'auteur qui l'a réservé, avant l'expiration de la réservation.
        create function media.can_upload_message_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.message_files file
                where file.owner_id = auth.uid() and file.status = 'pending' and file.upload_path = requested_path
                      and file.expires_at > now()
            )
        $policy$;

        -- Contrôle (sonde du type par Médias avec le jeton de l'auteur) et effacement par son auteur : dépôt en cours,
        -- refusé ou retiré ; un fichier disponible n'est effacé qu'une fois retiré (message supprimé).
        create function media.can_manage_message_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.message_files file
                where file.owner_id = auth.uid() and file.upload_path = requested_path
                      and file.status in ('pending', 'rejected', 'removed')
            )
        $policy$;

        -- Lecture d'un fichier disponible par un lecteur autorisé depuis moins de 5 minutes (adresse signée).
        create function media.can_read_message_file(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.message_file_grants grant_row
                join media.message_files file on file.id = grant_row.file_id
                where grant_row.actor_id = auth.uid() and grant_row.expires_at > now()
                      and file.upload_path = requested_path and file.status = 'available'
            )
        $policy$;

        revoke all on function media.can_upload_message_file(text) from public;
        revoke all on function media.can_manage_message_file(text) from public;
        revoke all on function media.can_read_message_file(text) from public;
        grant execute on function media.can_upload_message_file(text) to authenticated;
        grant execute on function media.can_manage_message_file(text) to authenticated;
        grant execute on function media.can_read_message_file(text) to authenticated;

        create policy "LinguaKlar reserved message file upload"
            on storage.objects for insert to authenticated
            with check (bucket_id = 'linguacap-message-files' and media.can_upload_message_file(name));
        create policy "LinguaKlar reserved message file replace"
            on storage.objects for update to authenticated
            using (bucket_id = 'linguacap-message-files' and media.can_upload_message_file(name))
            with check (bucket_id = 'linguacap-message-files' and media.can_upload_message_file(name));
        create policy "LinguaKlar message file check or read"
            on storage.objects for select to authenticated
            using (bucket_id = 'linguacap-message-files'
                   and (media.can_manage_message_file(name) or media.can_read_message_file(name)));
        create policy "LinguaKlar message file discard"
            on storage.objects for delete to authenticated
            using (bucket_id = 'linguacap-message-files' and media.can_manage_message_file(name));
    end if;
end;
$storage$;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_media') then
        grant select, insert, update, delete on media.message_files, media.message_file_grants to lingua_media;
    end if;
end;
$$;
