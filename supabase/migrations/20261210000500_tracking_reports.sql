-- Vague 3 · Signalements (EVO-048) et effacement d'un compte dans Suivi (EVO-049).
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - tracking.reports : signalement d'un élément d'activité (ancre des questions sur le cours, EVO-013), d'un message
--   d'un fil, d'une réponse à une question ou d'un écran ; file de l'administration (états, réponses, élément cité,
--   contexte technique limité) ; numéro lisible (« doublon du n° 12 ») ;
-- - tracking.report_events : réponses visibles du signaleur, notes internes et changements d'état ;
-- - masquage d'un message par la modération (administration seule) : le texte n'est plus servi qu'à l'administration.
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) : signalements et événements
-- **anonymisés** (reporter_id, author_id, assignee_id à null ; contexte technique vidé ; textes gardés, ils décrivent un
-- contenu) ; extrait d'un message effacé vidé. D'où le droit DELETE de lingua_tracking sur les tables des échanges
-- (fils, lectures, questions, réglages, personnes, équipe), aussi dans infra/pilot/db-grants.sql (la recette crée les
-- rôles après les migrations).

create table tracking.reports (
    id uuid primary key default gen_random_uuid(),
    number bigint generated always as identity unique,
    reporter_id uuid,                                                 -- null après l'effacement du compte
    reporter_role text not null check (reporter_role in ('learner', 'teacher', 'staff', 'admin')),
    category text not null check (category in ('bug', 'content', 'media', 'inappropriate', 'other')),
    target_kind text not null check (target_kind in ('activity', 'message', 'question_message', 'screen')),
    language_id text check (language_id ~ '^[a-z]{2}$'),
    level_code text check (level_code ~ '^[ABC][12]$'),
    track_version_id uuid,
    activity_id text check (activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(activity_id) <= 120),
    activity_title text check (length(activity_title) <= 160),
    anchor_kind text check (anchor_kind in ('activity', 'block', 'question', 'media')),
    anchor_ref text check (length(anchor_ref) <= 80),
    anchor_index integer check (anchor_index between 0 and 500),
    excerpt text not null default '' check (length(excerpt) <= 300),
    context text check (context in ('session', 'library', 'practice', 'cine', 'exam', 'screen')),
    session_id uuid,
    message_id uuid,
    question_message_id uuid,
    screen text check (screen ~ '^/[A-Za-z0-9/:._-]{0,119}$'),     -- modèle de route, sans identifiant
    technical jsonb not null default '{}'
        check (jsonb_typeof(technical) = 'object' and octet_length(technical::text) <= 2048),
    text text not null check (char_length(btrim(text)) between 1 and 1000),
    status text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'rejected')),
    resolution text check (resolution in ('fixed', 'duplicate', 'not_reproducible', 'not_an_issue', 'moderated', 'other')),
    duplicate_of uuid references tracking.reports(id),
    assignee_id uuid,
    client_id uuid not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    reporter_seen_at timestamptz,
    unique (reporter_id, client_id),
    check ((target_kind = 'message') = (message_id is not null)),
    check ((target_kind = 'question_message') = (question_message_id is not null)),
    check (target_kind <> 'activity' or activity_id is not null),
    check (target_kind <> 'screen' or screen is not null),
    check ((status = 'resolved') = (resolution is not null)),
    check ((resolution is not distinct from 'duplicate') = (duplicate_of is not null)),
    check (duplicate_of is distinct from id)
);
-- File de l'administration (nouveaux et en cours), signalements d'un compte (débit du jour, « Mes signalements »),
-- signalements d'un message (masquage, effacement) et pris en charge par un compte (cloche).
create index reports_queue_idx on tracking.reports (status, created_at) where status in ('new', 'in_progress');
create index reports_reporter_idx on tracking.reports (reporter_id, created_at desc);
create index reports_message_idx on tracking.reports (message_id) where message_id is not null;
create index reports_question_message_idx on tracking.reports (question_message_id) where question_message_id is not null;
create index reports_assignee_idx on tracking.reports (assignee_id) where status = 'in_progress';

-- Historique d'un signalement : réponse (visible du signaleur, signée « L'équipe LinguaCap »), note interne, changement
-- d'état. client_id : une réponse répétée par l'interface n'est enregistrée qu'une fois.
create table tracking.report_events (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references tracking.reports(id),
    author_id uuid,                                                   -- null après l'effacement du compte
    author_role text not null check (author_role in ('learner', 'teacher', 'staff', 'admin')),
    kind text not null check (kind in ('reply', 'note', 'status')),
    status text check (status in ('new', 'in_progress', 'resolved', 'rejected')),
    resolution text check (resolution in ('fixed', 'duplicate', 'not_reproducible', 'not_an_issue', 'moderated', 'other')),
    text text check (length(text) <= 2000),
    visible_to_reporter boolean not null,
    client_id uuid,
    created_at timestamptz not null default now(),
    check ((kind = 'status') = (status is not null)),
    check ((status is not distinct from 'resolved') = (resolution is not null)),
    check (kind = 'status' or char_length(btrim(text)) between 1 and 2000),
    check (kind <> 'note' or not visible_to_reporter)
);
create index report_events_report_idx on tracking.report_events (report_id, created_at, id);
create unique index report_events_client_idx on tracking.report_events (report_id, client_id) where client_id is not null;
create index report_events_author_idx on tracking.report_events (author_id) where author_id is not null;

-- Modération : un message d'un fil ou d'une question masqué par l'administration (« Message masqué par la
-- modération » pour les autres lecteurs). Colonnes nulles pour les lignes existantes.
alter table tracking.encouragements
    add column hidden_at timestamptz,
    add column hidden_by uuid,
    add constraint encouragements_hidden_check check ((hidden_at is null) = (hidden_by is null));
alter table tracking.course_question_messages
    add column hidden_at timestamptz,
    add column hidden_by uuid,
    add constraint course_question_messages_hidden_check check ((hidden_at is null) = (hidden_by is null));

-- Effacement d'un compte : messages et questions de l'élève (dans les deux sens), auteurs cités par ces messages.
create index notifications_learner_idx on tracking.notifications (learner_id) where learner_id is not null;
create index message_reads_reader_idx on tracking.message_reads (reader_id);

revoke all on tracking.reports, tracking.report_events from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update on tracking.reports, tracking.report_events to lingua_tracking;
        grant delete on tracking.encouragements, tracking.message_reads, tracking.course_questions,
            tracking.course_question_messages, tracking.notification_settings, tracking.people,
            tracking.learner_contacts to lingua_tracking;
    end if;
end;
$$;
