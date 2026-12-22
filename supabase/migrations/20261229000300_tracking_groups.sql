-- EVO-129 · Groupes de discussion : conversations à plusieurs, modèle générique réutilisable par les classes (EVO-120).
--
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement (tables nouvelles, contrainte des
-- signalements élargie, colonne nulle) :
-- - tracking.chat_groups : type (group : groupe libre ; school : groupe d'une école ; class : groupe d'une classe), nom,
--   image facultative (adresse publique d'une image tenue par Médias, comme le logo d'une école), référence facultative
--   (identifiant de l'école ou de la classe), auteur, groupe tenu par un autre service (managed : membres et nom réglés par
--   la route interne /v1/internal/tracking/groups/{kind}/{refId}, un seul par type et référence), fermeture (lecture
--   seule, messages gardés) ;
-- - tracking.chat_group_members : membres actifs avec leur rôle (owner : un seul ; admin ; member) et leur lecture
--   (read_until) ; un départ supprime la ligne (l'événement « left » reste dans le fil) ;
-- - tracking.chat_group_messages : messages (kind text : texte, réponse à un message du groupe, masquage par la
--   modération, suppression par l'auteur, nombre de pièces jointes) et événements (kind event : created, added, removed,
--   left, renamed, role, photo, closed ; subject_id : membre concerné ; text : nouveau nom ou rôle), sans clé étrangère vers
--   les comptes ;
-- - tracking.reports : cible « group_message » (l'administration lit alors le message signalé), comme « peer_message ».
-- Règles (service Suivi, GroupRules) : on n'ajoute que des personnes à qui l'on peut déjà écrire ; l'administration ne
-- crée ni ne lit de groupe (elle lit un message signalé) ; les élèves de moins de 15 ans ont les mêmes droits.
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) :
-- - **effacés** (E) : ses messages de groupe, leurs réactions, ses adhésions ; l'extrait d'un signalement qui citait un
--   de ses messages est vidé ;
-- - **anonymisés** (A) : les événements qu'elle a faits ou subis (author_id, subject_id à null : « Compte supprimé »),
--   chat_groups.created_by à null ; un propriétaire effacé est remplacé par l'administrateur ou le membre le plus ancien,
--   un groupe vide est fermé.
-- Temps réel : signal « groups » aux membres du groupe (message, accusé de lecture, réaction, membres, nom, image).
-- Notifications : les non-lus des groupes comptent dans « Messages non lus » de la cloche ; pas de notification push
-- pour un groupe dans cette version (EVO-135 s'en charge).
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql.

create table tracking.chat_groups (
    id uuid primary key default gen_random_uuid(),
    kind text not null check (kind in ('group', 'school', 'class')),
    name text not null check (char_length(btrim(name)) between 1 and 80),
    photo_url text check (length(photo_url) <= 2048),
    ref_id uuid,
    created_by uuid,
    client_id uuid,
    managed boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    closed_at timestamptz,
    check (kind = 'group' or ref_id is not null),
    check (kind <> 'class' or managed),
    unique (created_by, client_id)
);
create unique index chat_groups_managed_idx on tracking.chat_groups (kind, ref_id) where managed;
create index chat_groups_creator_idx on tracking.chat_groups (created_by, created_at desc);

create table tracking.chat_group_members (
    group_id uuid not null references tracking.chat_groups (id) on delete cascade,
    member_id uuid not null,
    role text not null check (role in ('owner', 'admin', 'member')),
    joined_at timestamptz not null default now(),
    added_by uuid,
    read_until timestamptz,
    primary key (group_id, member_id)
);
create index chat_group_members_member_idx on tracking.chat_group_members (member_id);
create unique index chat_group_members_owner_idx on tracking.chat_group_members (group_id) where role = 'owner';

create table tracking.chat_group_messages (
    id uuid primary key default gen_random_uuid(),
    group_id uuid not null references tracking.chat_groups (id) on delete cascade,
    author_id uuid,
    kind text not null default 'text' check (kind in ('text', 'event')),
    event text check (event in ('created', 'added', 'removed', 'left', 'renamed', 'role', 'photo', 'closed')),
    subject_id uuid,
    text text not null default '' check (char_length(text) <= 2000),
    reply_to_id uuid,
    client_id uuid,
    attachment_count smallint not null default 0 check (attachment_count between 0 and 5),
    sent_at timestamptz not null default clock_timestamp(),
    hidden_at timestamptz,
    hidden_by uuid,
    deleted_at timestamptz,
    check ((kind = 'event') = (event is not null)),
    check (kind = 'event' or deleted_at is not null or char_length(btrim(text)) >= 1 or attachment_count > 0),
    check ((hidden_at is null) = (hidden_by is null)),
    unique (author_id, client_id)
);
create index chat_group_messages_group_idx on tracking.chat_group_messages (group_id, sent_at desc, id desc);
create index chat_group_messages_author_idx on tracking.chat_group_messages (author_id, sent_at desc);

-- Signalements : un message d'un groupe.
alter table tracking.reports drop constraint reports_target_kind_check;
alter table tracking.reports
    add constraint reports_target_kind_check
        check (target_kind in ('activity', 'message', 'question_message', 'screen', 'feature', 'peer_message', 'wall_post',
                               'group_message')),
    add column group_message_id uuid,
    add constraint reports_group_message_check check ((target_kind = 'group_message') = (group_message_id is not null));
create index reports_group_message_idx on tracking.reports (group_message_id) where group_message_id is not null;

revoke all on tracking.chat_groups, tracking.chat_group_members, tracking.chat_group_messages
    from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.chat_groups, tracking.chat_group_members,
            tracking.chat_group_messages to lingua_tracking;
    end if;
end;
$$;

-- Membres d'un groupe (signal « groups »).
create function lingua_realtime.group_audience(target uuid) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select coalesce(array_agg(m.member_id), '{}') from tracking.chat_group_members m where m.group_id = $1
$$;
revoke all on function lingua_realtime.group_audience(uuid) from public, anon, authenticated;

select lingua_realtime.watch('tracking.chat_group_messages', 'changed',
    array['groups', 'users', 'select array_agg(distinct x) from changed c
      cross join unnest(lingua_realtime.group_audience(c.group_id)) as x']);
select lingua_realtime.watch('tracking.chat_group_members', 'changed',
    array['groups', 'users', 'select array_agg(distinct x) from (select c.member_id as x from changed c
      union select y from changed c cross join unnest(lingua_realtime.group_audience(c.group_id)) as y) as ids']);
select lingua_realtime.watch('tracking.chat_groups', 'changed',
    array['groups', 'users', 'select array_agg(distinct x) from changed g
      cross join unnest(lingua_realtime.group_audience(g.id)) as x']);

-- Réactions : « messages » aux deux côtés d'un fil (20261229000200), « groups » aux membres du groupe du message.
create or replace function lingua_realtime.reactions_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
    members uuid[];
begin
    for item in
        select distinct e.learner_id, e.channel, e.follower_id, c.user_id
        from changed c join tracking.encouragements e on e.id = c.message_id
    loop
        perform lingua_realtime.publish(lingua_realtime.thread_audience(item.learner_id, item.channel, item.follower_id)
            || item.user_id, 'messages', item.learner_id);
    end loop;
    select array_agg(distinct x) into members from changed c
        join tracking.chat_group_messages g on g.id = c.message_id
        cross join unnest(lingua_realtime.group_audience(g.group_id) || c.user_id) as x;
    perform lingua_realtime.publish(members, 'groups');
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.reactions_changed() from public, anon, authenticated;
