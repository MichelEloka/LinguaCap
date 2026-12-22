-- EVO-129 · pièces jointes des messages (fils à deux et groupes), tenues par Médias (20261231000600) ; Suivi garde le
-- lien entre un message et ses fichiers, avec leur nom affiché, type, taille et genre (image, pdf, audio, document).
--
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - tracking.message_attachments : un fichier par ligne (5 au plus par message, dans leur ordre), messages repérés par
--   leur seul identifiant (fils ou groupes), sans clé étrangère : Suivi efface les lignes avec leur message ;
-- - tracking.encouragements.attachment_count : nombre de pièces jointes ; la contrainte du texte admet un texte vide pour
--   un message fait seulement de pièces jointes (l'ancienne version de Suivi n'en écrit jamais).
-- Lecture : Suivi vérifie que l'appelant lit la conversation, puis Médias signe une adresse de 5 minutes ; jamais
-- d'adresse publique. Message supprimé par son auteur : lignes supprimées, fichiers retirés et effacés chez Médias avec le
-- jeton de l'auteur.
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) : lignes de ses fichiers et des messages
-- effacés avec lui **effacées** (E) ; ses fichiers sont effacés de Storage par l'effacement de Médias (E). Limite connue :
-- le fichier d'un autre auteur joint dans le fil d'un élève effacé n'est plus affiché (ligne effacée), mais reste chez
-- Médias jusqu'à l'effacement du compte de son auteur.
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql.

create table tracking.message_attachments (
    file_id uuid primary key,
    message_id uuid not null,
    owner_id uuid not null,
    position smallint not null check (position between 0 and 4),
    name text not null check (char_length(name) between 1 and 120),
    mime_type text not null check (char_length(mime_type) <= 120),
    size_bytes bigint not null check (size_bytes between 1 and 10485760),
    kind text not null check (kind in ('image', 'pdf', 'audio', 'document')),
    created_at timestamptz not null default now()
);
create index message_attachments_message_idx on tracking.message_attachments (message_id, position);
create index message_attachments_owner_idx on tracking.message_attachments (owner_id);
revoke all on tracking.message_attachments from public, anon, authenticated;

alter table tracking.encouragements
    add column attachment_count smallint not null default 0 check (attachment_count between 0 and 5);
alter table tracking.encouragements drop constraint encouragements_text_check;
alter table tracking.encouragements
    add constraint encouragements_text_check check (
        char_length(btrim(text)) between 1 and 2000 or (deleted_at is not null and text = '')
        or (attachment_count > 0 and char_length(text) <= 2000));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.message_attachments to lingua_tracking;
    end if;
end;
$$;
