-- EVO-102 · pièce d'identité d'un suiveur (passeport ou carte d'identité), facultative.
--
-- Espace Storage PRIVÉ linguacap-identity-documents, à noms aléatoires sans identifiant de compte (JPEG, PNG ou PDF de
-- 5 Mo au plus). Médias réserve le dépôt (upload_path, 30 minutes), le navigateur y dépose la pièce avec le jeton du
-- suiveur, puis Médias contrôle le type réel lu dans les octets (et la fin d'un PDF) : la pièce est gardée telle quelle,
-- jamais réencodée ni copiée. Identités tient la décision (identity.identity_checks).
-- Statuts : pending (dépôt attendu), received (pièce contrôlée, à vérifier), rejected (fichier refusé), removed
-- (décision prise, pièce retirée, expirée ou abandonnée). erased_at : fichier effacé de Storage par Identités avec sa
-- clé d'administration (jamais par un lien public).
-- Lecture : l'administration seule, après le contrôle de son droit « identities.verify » par Identités ; Médias pose
-- une autorisation de 60 secondes (identity_document_grants) et signe une adresse de courte durée avec le jeton du
-- lecteur. Le suiveur ne relit pas sa pièce une fois reçue.
-- Sort à l'effacement d'un compte (EVO-049) : identity_documents et identity_document_grants : E (fichiers listés par
-- Médias, effacés par Identités, lignes supprimées par Médias) ; une autorisation posée par un administrateur supprimé
-- est supprimée avec lui.

create table media.identity_documents (
    id uuid primary key,
    owner_id uuid not null,
    declared_mime text not null check (declared_mime in ('image/jpeg', 'image/png', 'application/pdf')),
    declared_size bigint not null check (declared_size between 1 and 5242880),
    upload_path text not null unique check (upload_path ~ '^[a-f0-9]{32}\.(pdf|jpg|png)$'),
    mime_type text check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
    size_bytes bigint check (size_bytes between 1 and 5242880),
    status text not null default 'pending' check (status in ('pending', 'received', 'rejected', 'removed')),
    reason text check (length(reason) <= 300),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    received_at timestamptz,
    removed_at timestamptz,
    erased_at timestamptz,
    check (status <> 'received' or (received_at is not null and mime_type is not null and size_bytes is not null)),
    check ((status = 'removed') = (removed_at is not null)),
    check (erased_at is null or status in ('rejected', 'removed'))
);
create index identity_documents_owner_idx on media.identity_documents (owner_id, created_at desc);
-- Fichiers à effacer de Storage (refusés, retirés), et dépôts abandonnés.
create index identity_documents_erase_idx on media.identity_documents (created_at)
    where erased_at is null and status <> 'received';
revoke all on media.identity_documents from public, anon, authenticated;

create table media.identity_document_grants (
    actor_id uuid not null,
    document_id uuid not null references media.identity_documents(id),
    expires_at timestamptz not null,
    primary key (actor_id, document_id)
);
create index identity_document_grants_document_idx on media.identity_document_grants (document_id);
create index identity_document_grants_expiry_idx on media.identity_document_grants (expires_at);
revoke all on media.identity_document_grants from public, anon, authenticated;

-- La base de test légère (PostgreSQL sans Supabase) passe ce bloc : ni Storage ni auth.uid().
do $storage$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values ('linguacap-identity-documents', 'linguacap-identity-documents', false, 5242880,
                array['image/jpeg', 'image/png', 'application/pdf'])
        on conflict (id) do update
            set public = false, file_size_limit = excluded.file_size_limit,
                allowed_mime_types = excluded.allowed_mime_types;
    end if;

    if to_regclass('storage.objects') is not null and to_regprocedure('auth.uid()') is not null then
        -- Dépôt : au nom réservé, par le suiveur qui l'a réservé, avant l'expiration de la réservation.
        create function media.can_upload_identity_document(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.identity_documents document
                where document.owner_id = auth.uid()
                      and document.status = 'pending'
                      and document.upload_path = requested_path
                      and document.expires_at > now()
            )
        $policy$;

        -- Contrôle (sonde du type par Médias avec le jeton du suiveur) et effacement d'un dépôt en cours ou refusé par
        -- son auteur. Une pièce reçue ne se relit ni ne s'efface par cette voie.
        create function media.can_manage_identity_document(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.identity_documents document
                where document.owner_id = auth.uid()
                      and document.upload_path = requested_path
                      and document.status in ('pending', 'rejected')
            )
        $policy$;

        -- Lecture d'une pièce reçue par un administrateur autorisé depuis moins de 60 secondes (adresse signée).
        create function media.can_read_identity_document(requested_path text)
        returns boolean
        language sql
        stable
        security definer
        set search_path = ''
        as $policy$
            select exists (
                select 1 from media.identity_document_grants grant_row
                join media.identity_documents document on document.id = grant_row.document_id
                where grant_row.actor_id = auth.uid()
                      and grant_row.expires_at > now()
                      and document.upload_path = requested_path
                      and document.status = 'received'
            )
        $policy$;

        revoke all on function media.can_upload_identity_document(text) from public;
        revoke all on function media.can_manage_identity_document(text) from public;
        revoke all on function media.can_read_identity_document(text) from public;
        grant execute on function media.can_upload_identity_document(text) to authenticated;
        grant execute on function media.can_manage_identity_document(text) to authenticated;
        grant execute on function media.can_read_identity_document(text) to authenticated;

        create policy "LinguaCap reserved identity document upload"
            on storage.objects for insert to authenticated
            with check (bucket_id = 'linguacap-identity-documents' and media.can_upload_identity_document(name));
        create policy "LinguaCap reserved identity document replace"
            on storage.objects for update to authenticated
            using (bucket_id = 'linguacap-identity-documents' and media.can_upload_identity_document(name))
            with check (bucket_id = 'linguacap-identity-documents' and media.can_upload_identity_document(name));
        create policy "LinguaCap identity document check or read"
            on storage.objects for select to authenticated
            using (bucket_id = 'linguacap-identity-documents'
                   and (media.can_manage_identity_document(name) or media.can_read_identity_document(name)));
        create policy "LinguaCap identity document discard"
            on storage.objects for delete to authenticated
            using (bucket_id = 'linguacap-identity-documents' and media.can_manage_identity_document(name));
    end if;
end;
$storage$;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_media') then
        grant select, insert, update, delete on media.identity_documents, media.identity_document_grants to lingua_media;
    end if;
end;
$$;
