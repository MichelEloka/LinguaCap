-- Vague 4 · Suiveurs (EVO-022) dans Suivi : rôle « follower », canal « follower » de la messagerie EVO-012 (un fil par
-- couple élève–suiveur, dans les deux sens), accusés de lecture de ce canal, synthèse hebdomadaire du lundi, liens
-- actifs connus de l'import des avis, signalements par un suiveur.
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - contraintes élargies (rôles, canal, rôle d'auteur) et colonnes nulles ou avec valeur par défaut : l'ancien service
--   n'écrit que ses canaux (teacher, reviewer, team) et filtre ses fils par canal, il ignore donc le canal follower ;
-- - aucune table de messages nouvelle : le canal follower réutilise tracking.encouragements (texte, client_id,
--   masquage, signalement) ; la clé du fil gagne follower_id ;
-- - les accusés « Lu » du canal vont dans une table voisine, tracking.follower_message_reads : la clé primaire de
--   tracking.message_reads (learner_id, channel, reader_id) sert à l'« on conflict » du service en place et ne change pas ;
-- - tracking.learner_contacts.follower_ids : suiveurs actifs de chaque élève, tirés des événements d'Identités
--   (follower_linked, follower_unlinked) par l'import des avis, comme teacher_id et reviewer_id : destinataires des
--   jalons et de la synthèse du lundi sans appel à Identités. L'accès d'un suiveur reste contrôlé en direct chez
--   Identités, à chaque lecture.
-- Sort à l'effacement (route interne /v1/internal/tracking/erasure) :
-- - messages du canal follower : règle des fils (élève effacé : E, ses fils par learner_id ; suiveur effacé : G, ses
--   messages restent dans le fil de l'élève, affichés « Ancien suiveur », fil fermé en écriture) ;
-- - follower_message_reads : E (élève ou suiveur) ; follower_digests : E (élève ou suiveur) ;
-- - learner_contacts.follower_ids : le suiveur effacé est retiré de chaque élève (A), la ligne de l'élève effacé est
--   supprimée (règle existante).
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking sur follower_message_reads et follower_digests (aussi dans
-- infra/pilot/db-grants.sql, la recette créant les rôles après les migrations) ; encouragements, learner_contacts,
-- people, reports et report_events : droits existants.

-- Contraintes de colonne nommées par PostgreSQL (people_role_check, encouragements_channel_check,
-- encouragements_author_role_check, reports_reporter_role_check, report_events_author_role_check) : retrouvées d'après
-- leur définition « CHECK ((<colonne> = ANY (ARRAY[…]))) », comme dans 20261204000400, puis remplacées sous leur nom.
do $$
declare
    item record;
begin
    for item in
        select c.conrelid::regclass as relation, c.conname
        from pg_constraint c
        join (values ('tracking.people'::regclass, 'role'),
                     ('tracking.encouragements'::regclass, 'channel'),
                     ('tracking.encouragements'::regclass, 'author_role'),
                     ('tracking.reports'::regclass, 'reporter_role'),
                     ('tracking.report_events'::regclass, 'author_role')) as target (relation, column_name)
          on target.relation = c.conrelid
        where c.contype = 'c'
          and pg_get_constraintdef(c.oid) like 'CHECK ((' || target.column_name || ' = ANY (ARRAY[%'
    loop
        execute format('alter table %s drop constraint %I', item.relation, item.conname);
    end loop;
end;
$$;

alter table tracking.people
    add constraint people_role_check check (role in ('learner', 'teacher', 'staff', 'admin', 'follower'));

-- Messagerie : canal « follower », un fil par couple (élève, suiveur). Seuls l'élève et ce suiveur y écrivent ; un
-- message de suiveur est toujours de ce suiveur (author_id = follower_id), jamais d'un autre canal.
alter table tracking.encouragements
    add constraint encouragements_channel_check check (channel in ('teacher', 'reviewer', 'team', 'follower')),
    add constraint encouragements_author_role_check
        check (author_role in ('learner', 'teacher', 'reviewer', 'admin', 'follower')),
    add column follower_id uuid,
    add constraint encouragements_follower_check check ((channel = 'follower') = (follower_id is not null)),
    add constraint encouragements_follower_side_check check (channel <> 'follower' or author_role in ('learner', 'follower')),
    add constraint encouragements_follower_author_check check (author_role <> 'follower' or author_id = follower_id);
create index encouragements_follower_thread_idx on tracking.encouragements (learner_id, follower_id, sent_at desc, id)
    where channel = 'follower';
create index encouragements_follower_idx on tracking.encouragements (follower_id, sent_at desc)
    where channel = 'follower';

-- Accusés « Lu » du canal follower : jusqu'où l'élève ou le suiveur a lu le fil du couple.
create table tracking.follower_message_reads (
    learner_id uuid not null,
    follower_id uuid not null,
    reader_id uuid not null,
    read_until timestamptz not null,
    updated_at timestamptz not null default now(),
    primary key (learner_id, follower_id, reader_id),
    check (reader_id in (learner_id, follower_id))
);
create index follower_message_reads_follower_idx on tracking.follower_message_reads (follower_id);

-- Synthèse hebdomadaire du lundi : une par suiveur, par élève suivi et par semaine (lundi, heure de Paris).
create table tracking.follower_digests (
    follower_id uuid not null,
    learner_id uuid not null,
    week_start date not null,
    sent_at timestamptz not null default now(),
    primary key (follower_id, learner_id, week_start)
);
create index follower_digests_learner_idx on tracking.follower_digests (learner_id);

-- Suiveurs actifs de chaque élève (au plus 3, règle d'Identités), tenus par les événements d'Identités.
alter table tracking.learner_contacts add column follower_ids uuid[] not null default '{}';
create index learner_contacts_followers_idx on tracking.learner_contacts using gin (follower_ids)
    where cardinality(follower_ids) > 0;

-- Signalements : un suiveur signale un message de son fil ou un écran (EVO-048).
alter table tracking.reports
    add constraint reports_reporter_role_check
        check (reporter_role in ('learner', 'teacher', 'staff', 'admin', 'follower'));
alter table tracking.report_events
    add constraint report_events_author_role_check
        check (author_role in ('learner', 'teacher', 'staff', 'admin', 'follower'));

revoke all on tracking.follower_message_reads, tracking.follower_digests from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.follower_message_reads, tracking.follower_digests
            to lingua_tracking;
    end if;
end;
$$;
