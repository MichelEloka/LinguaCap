-- P2 · Échanges (EVO-011, EVO-012, EVO-013) : messagerie encadrée, questions sur un élément du cours, notifications.
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - la messagerie prolonge tracking.encouragements (aucune copie, aucune perte) : les lignes existantes deviennent les
--   messages du canal « teacher » écrits par le professeur (seul auteur possible jusqu'ici) ; l'ancien service continue
--   d'y écrire grâce aux valeurs par défaut ; l'élève peut désormais écrire (auteur = élève, rôle « learner ») ;
-- - questions, avis, curseurs propres de l'import des avis et réglages : nouvelles tables du schéma tracking ;
-- - tracking.people (nom, rôle et photo des personnes vues par Suivi, pour nommer les auteurs) et
--   tracking.learner_contacts (professeur référent et correcteur de chaque élève, tirés des événements d'Identités par
--   l'import des avis) : Suivi désigne les destinataires d'un avis sans appeler Identités au nom d'un tiers.
-- Droits : lingua_tracking lit et écrit ces tables (aussi dans infra/pilot/db-grants.sql, la recette créant les rôles
-- après les migrations) ; les avis se purgent (DELETE) après 90 jours.

-- Messagerie (EVO-012) : un fil par élève et par canal. teacher : élève accompagné et professeur référent ; reviewer :
-- élève autonome et correcteur désigné ; team : tout élève et l'administration (« L'équipe LinguaCap »).
-- Contraintes de 20261120000600_tracking.sql, aux noms générés par PostgreSQL (vérifiés en base jetable :
-- encouragements_check « author_id <> learner_id » et encouragements_text_check « 1 à 500 caractères ») : retirées
-- d'après leur définition, puis remplacées (l'élève devient auteur possible, 2 000 caractères).
do $$
declare
    constraint_name text;
begin
    for constraint_name in
        select conname from pg_constraint
        where conrelid = 'tracking.encouragements'::regclass and contype = 'c'
          and (pg_get_constraintdef(oid) = 'CHECK ((author_id <> learner_id))' or conname = 'encouragements_text_check')
    loop
        execute format('alter table tracking.encouragements drop constraint %I', constraint_name);
    end loop;
end;
$$;
alter table tracking.encouragements
    add column channel text not null default 'teacher' check (channel in ('teacher', 'reviewer', 'team')),
    add column author_role text not null default 'teacher'
        check (author_role in ('learner', 'teacher', 'reviewer', 'admin')),
    add column client_id uuid,
    add constraint encouragements_author_check check ((author_role = 'learner') = (author_id = learner_id)),
    add constraint encouragements_text_check check (char_length(btrim(text)) between 1 and 2000);
-- clientId : identifiant d'envoi donné par l'interface ; une répétition renvoie le message déjà enregistré.
create unique index encouragements_client_idx on tracking.encouragements (author_id, client_id)
    where client_id is not null;
create index encouragements_thread_idx on tracking.encouragements (learner_id, channel, sent_at desc, id);
-- Débit : messages d'un auteur sur les dix dernières minutes.
create index encouragements_author_idx on tracking.encouragements (author_id, sent_at desc);

-- Accusé de lecture : jusqu'où un lecteur a lu un fil (« Lu » et non-lus).
create table tracking.message_reads (
    learner_id uuid not null,
    channel text not null check (channel in ('teacher', 'reviewer', 'team')),
    reader_id uuid not null,
    read_until timestamptz not null,
    updated_at timestamptz not null default now(),
    primary key (learner_id, channel, reader_id)
);

-- Questions sur un élément du cours (EVO-013), rattachées au niveau et à l'activité (identifiant stable entre versions),
-- avec l'élément cité (bloc de texte, question, support) et un extrait figé. Privées : seuls l'élève, son professeur
-- référent ou son correcteur désigné et l'administration les lisent.
create table tracking.course_questions (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    level_code text not null check (level_code ~ '^[ABC][12]$'),
    track_version_id uuid not null,
    activity_id text not null check (activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(activity_id) <= 80),
    activity_title text not null check (length(activity_title) <= 160),
    anchor_kind text not null check (anchor_kind in ('activity', 'block', 'question', 'media')),
    anchor_ref text check (length(anchor_ref) <= 80),
    anchor_index integer check (anchor_index between 0 and 500),
    excerpt text not null default '' check (length(excerpt) <= 300),
    context text not null check (context in ('session', 'library', 'practice')),
    session_id uuid,
    status text not null default 'open' check (status in ('open', 'answered', 'closed')),
    client_id uuid not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    learner_seen_at timestamptz,
    staff_seen_at timestamptz,
    unique (learner_id, client_id),
    check ((anchor_kind = 'activity') = (anchor_ref is null)),
    check ((context = 'session') = (session_id is not null))
);
create index course_questions_activity_idx on tracking.course_questions (learner_id, level_code, activity_id);
create index course_questions_open_idx on tracking.course_questions (status, updated_at) where status <> 'closed';
create index course_questions_learner_idx on tracking.course_questions (learner_id, created_at desc);

create table tracking.course_question_messages (
    id uuid primary key default gen_random_uuid(),
    question_id uuid not null references tracking.course_questions(id),
    author_id uuid not null,
    author_role text not null check (author_role in ('learner', 'teacher', 'reviewer', 'admin')),
    text text not null check (char_length(btrim(text)) between 1 and 2000),
    client_id uuid,
    created_at timestamptz not null default now(),
    unique (author_id, client_id)
);
create index course_question_messages_question_idx on tracking.course_question_messages (question_id, created_at, id);
create index course_question_messages_author_idx on tracking.course_question_messages (author_id, created_at desc);

-- Avis (EVO-011) : faits passés tirés des tables de sortie (planning modifié, contrat décidé, mission corrigée…), un par
-- destinataire et par événement. Les « À traiter » (contrats, corrections, questions, messages) sont comptés en direct
-- et ne créent pas d'avis.
create table tracking.notifications (
    id uuid primary key default gen_random_uuid(),
    recipient_id uuid not null,
    kind text not null check (kind ~ '^[a-z_]{3,40}$'),
    title text not null check (length(title) <= 120),
    body text not null default '' check (length(body) <= 300),
    link text check (link ~ '^/espace(/[A-Za-z0-9._?=&#/-]*)?$'),
    learner_id uuid,
    source_event_id uuid,
    created_at timestamptz not null default now(),
    read_at timestamptz,
    unique (recipient_id, source_event_id)
);
create index notifications_recipient_idx on tracking.notifications (recipient_id, created_at desc);
create index notifications_created_idx on tracking.notifications (created_at);

-- Curseurs propres de l'import des avis, indépendants de tracking.checkpoints (projections du Suivi inchangées).
-- created_at : mise en service ; aucun avis pour un événement antérieur (pas d'avis rétroactifs).
create table tracking.notification_cursors (
    producer text primary key check (producer in ('identity', 'learning', 'assessment')),
    last_tx bigint not null default 0 check (last_tx >= 0),
    last_sequence bigint not null default 0 check (last_sequence >= 0),
    pulled_at timestamptz,
    failures integer not null default 0,
    last_error text,
    created_at timestamptz not null default now()
);
insert into tracking.notification_cursors (producer) values ('identity'), ('learning'), ('assessment');

-- Catégories d'avis masquées par chaque compte (les « À traiter » ne se masquent pas).
create table tracking.notification_settings (
    user_id uuid primary key,
    muted text[] not null default '{}',
    updated_at timestamptz not null default now()
);

-- Personnes vues par Suivi : nom affiché, rôle et photo lus chez Identités à chacun de leurs appels (ou dans une liste
-- d'élèves), pour nommer les auteurs des messages, des réponses et des avis.
create table tracking.people (
    id uuid primary key,
    display_name text not null check (length(display_name) between 1 and 160),
    role text not null check (role in ('learner', 'teacher', 'staff', 'admin')),
    photo_url text check (photo_url is null or length(photo_url) <= 2048),
    seen_at timestamptz not null default now()
);

-- Professeur référent et correcteur désigné de chaque élève, tirés des événements d'Identités (activation, rattachement,
-- correcteur) par l'import des avis : destinataires des avis, élèves d'un correcteur. Les droits restent décidés en
-- direct par Identités.
create table tracking.learner_contacts (
    learner_id uuid primary key,
    teacher_id uuid,
    reviewer_id uuid,
    updated_at timestamptz not null default now()
);
create index learner_contacts_teacher_idx on tracking.learner_contacts (teacher_id) where teacher_id is not null;
create index learner_contacts_reviewer_idx on tracking.learner_contacts (reviewer_id) where reviewer_id is not null;

revoke all on tracking.message_reads, tracking.course_questions, tracking.course_question_messages,
    tracking.notifications, tracking.notification_cursors, tracking.notification_settings, tracking.people,
    tracking.learner_contacts from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update on tracking.message_reads, tracking.course_questions,
            tracking.course_question_messages, tracking.notification_cursors, tracking.notification_settings,
            tracking.people, tracking.learner_contacts to lingua_tracking;
        grant select, insert, update, delete on tracking.notifications to lingua_tracking;
    end if;
end;
$$;
