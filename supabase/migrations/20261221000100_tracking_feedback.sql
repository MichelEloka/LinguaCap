-- EVO-091 · Avis et notes.
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement (tables nouvelles seulement) :
-- - tracking.feedback : avis libre d'un compte sur LinguaCap (app), sur une fonctionnalité (feature, rubrique
--   « <profil>.<rubrique> » du catalogue des fonctionnalités), commentaire d'une note (rating) ou de la note de
--   recommandation (nps) ; lu par l'administration seule, à traiter (new) ou traité (handled) ; numéro lisible ;
-- - tracking.feedback_replies : réponses de l'administration (reply) et « traité » avec sa note facultative (handled),
--   visibles de l'auteur, signées « L'équipe LinguaCap » pour lui ;
-- - tracking.ratings : note de 1 à 5 d'un module, d'un cours, d'un exercice, d'un examen ou d'une fonctionnalité, une par
--   compte et par contenu (modifiable), motifs rapides pour une note de 3 ou moins, avis lié (commentaire) ;
-- - tracking.nps_responses : réponses à « Recommanderiez-vous LinguaCap ? » (0 à 10), commentaire en avis lié ;
-- - tracking.feedback_prompts : invitations à noter montrées à un compte (« <genre>:<contenu> » ou « nps:<jour> »),
--   et leur réponse ; base des règles de fréquence décidées par Suivi ;
-- - tracking.feedback_states : première visite et prochaine note de recommandation de chaque compte, écritures de notes
--   du jour (100 au plus).
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) :
-- - **effacés** (E) : ses avis (feedback), leurs réponses (feedback_replies), ses invitations montrées
--   (feedback_prompts) et son état (feedback_states) ;
-- - **anonymisés** (A) : ses notes (ratings : rater_id à null, motifs vidés, avis lié retiré ; note, contenu, rôle,
--   compte de test et dates gardés) et ses réponses de recommandation (nps_responses : respondent_id et avis lié à null ;
--   note, rôle, compte de test et date gardés) ;
-- - administrateur effacé : ses réponses restent sans auteur (feedback_replies.author_id à null, affichées « Ancien
--   membre de l'équipe ») et les avis qu'il a traités le restent (feedback.handled_by à null).
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).
-- Signal temps réel « feedback » (avis, réponse ou « traité », note, note de recommandation) : l'auteur et
-- l'administration.

create table tracking.feedback (
    id uuid primary key default gen_random_uuid(),
    number bigint generated always as identity unique,
    author_id uuid not null,                                          -- avis effacés avec le compte (E)
    author_role text not null check (author_role in ('learner', 'teacher', 'follower', 'staff', 'admin')),
    test_account boolean not null default false,
    kind text not null check (kind in ('app', 'feature', 'rating', 'nps')),
    area text check (area ~ '^(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*$' and length(area) <= 80),
    screen text check (screen ~ '^/[A-Za-z0-9/:._-]{0,119}$'),     -- modèle de route, sans identifiant
    text text not null check (char_length(btrim(text)) between 1 and 1000),
    status text not null default 'new' check (status in ('new', 'handled')),
    handled_at timestamptz,
    handled_by uuid,                                                  -- null après l'effacement de l'administrateur
    client_id uuid not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (author_id, client_id),
    check ((kind = 'feature') = (area is not null)),
    check ((status = 'handled') = (handled_at is not null)),
    check (handled_by is null or handled_at is not null)
);
-- Boîte de réception (à traiter, plus récents d'abord), « Mes retours » et débit du jour, effacement d'un administrateur.
create index feedback_status_idx on tracking.feedback (status, created_at desc);
create index feedback_author_idx on tracking.feedback (author_id, created_at desc);
create index feedback_handler_idx on tracking.feedback (handled_by) where handled_by is not null;

create table tracking.feedback_replies (
    id uuid primary key default gen_random_uuid(),
    feedback_id uuid not null references tracking.feedback(id) on delete cascade,
    author_id uuid,                                                   -- null après l'effacement de l'administrateur
    kind text not null check (kind in ('reply', 'handled')),
    text text check (char_length(btrim(text)) between 1 and 2000),
    client_id uuid,
    created_at timestamptz not null default now(),
    check (kind = 'handled' or text is not null)
);
create index feedback_replies_feedback_idx on tracking.feedback_replies (feedback_id, created_at, id);
create unique index feedback_replies_client_idx on tracking.feedback_replies (feedback_id, client_id)
    where client_id is not null;
create index feedback_replies_author_idx on tracking.feedback_replies (author_id) where author_id is not null;

create table tracking.ratings (
    id uuid primary key default gen_random_uuid(),
    rater_id uuid,                                                    -- null après l'effacement du compte (A)
    rater_role text not null check (rater_role in ('learner', 'teacher', 'follower', 'staff', 'admin')),
    test_account boolean not null default false,
    target_kind text not null check (target_kind in ('module', 'course', 'exercise', 'exam', 'feature')),
    target_ref text not null check (length(target_ref) <= 80 and case
        when target_kind = 'feature' then target_ref ~ '^(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*$'
        when target_kind = 'exam' then target_ref ~ '^(passage|blanc|entrainement)-[a-z0-9]+(-[a-z0-9]+)*$'
        else target_ref ~ '^[a-z0-9]+(-[a-z0-9]+)*$' end),
    target_title text not null check (char_length(btrim(target_title)) between 1 and 160),
    language_id text check (language_id ~ '^[a-z]{2}$'),
    level_code text check (level_code ~ '^[ABC][12]$'),
    track_version_id uuid,
    rating smallint not null check (rating between 1 and 5),
    reasons text[] not null default '{}'
        check (reasons <@ array['too_hard', 'unclear', 'bug', 'audio', 'too_long', 'too_easy']::text[]
            and cardinality(reasons) <= 6 and (cardinality(reasons) = 0 or rating <= 3)),
    source text not null check (source in ('prompt', 'manual')),
    feedback_id uuid references tracking.feedback(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (rater_id, target_kind, target_ref)
);
-- Notes d'un contenu (administration, contenus en alerte), commentaire lié.
create index ratings_target_idx on tracking.ratings (target_kind, target_ref);
create index ratings_feedback_idx on tracking.ratings (feedback_id) where feedback_id is not null;

create table tracking.nps_responses (
    id uuid primary key default gen_random_uuid(),
    respondent_id uuid,                                               -- null après l'effacement du compte (A)
    respondent_role text not null check (respondent_role in ('learner', 'teacher', 'follower')),
    test_account boolean not null default false,
    score smallint not null check (score between 0 and 10),
    feedback_id uuid references tracking.feedback(id) on delete set null,
    client_id uuid not null,
    created_at timestamptz not null default now(),
    unique (respondent_id, client_id)
);
create index nps_responses_respondent_idx on tracking.nps_responses (respondent_id, created_at desc);
create index nps_responses_created_idx on tracking.nps_responses (created_at);
create index nps_responses_feedback_idx on tracking.nps_responses (feedback_id) where feedback_id is not null;

create table tracking.feedback_prompts (
    user_id uuid not null,
    prompt_key text not null check (length(prompt_key) <= 100 and prompt_key ~
        '^((module|course|exercise|exam):[a-z0-9]+(-[a-z0-9]+)*|feature:(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*|nps:[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
    shown_at timestamptz not null default now(),
    answered_at timestamptz,
    primary key (user_id, prompt_key)
);
-- Fréquence des invitations d'un compte ; invitations montrées sur une période (indicateurs).
create index feedback_prompts_user_idx on tracking.feedback_prompts (user_id, shown_at desc);
create index feedback_prompts_shown_idx on tracking.feedback_prompts (shown_at);

create table tracking.feedback_states (
    user_id uuid primary key,
    first_seen_at timestamptz not null default now(),
    nps_next_at timestamptz not null,
    ratings_day date,                                                 -- jour de Paris des écritures de notes comptées
    ratings_written integer not null default 0 check (ratings_written >= 0)
);

revoke all on tracking.feedback, tracking.feedback_replies, tracking.ratings, tracking.nps_responses,
    tracking.feedback_prompts, tracking.feedback_states from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.feedback, tracking.feedback_replies, tracking.ratings,
            tracking.nps_responses, tracking.feedback_prompts, tracking.feedback_states to lingua_tracking;
    end if;
end;
$$;

-- Temps réel : l'auteur et l'administration (signal « feedback », sans contenu).
select lingua_realtime.watch('tracking.feedback', 'changed',
    array['feedback', 'admins', 'select array_agg(distinct author_id) from changed']);
select lingua_realtime.watch('tracking.feedback_replies', 'changed',
    array['feedback', 'admins', 'select array_agg(distinct f.author_id) from changed r join tracking.feedback f on f.id = r.feedback_id']);
select lingua_realtime.watch('tracking.ratings', 'changed',
    array['feedback', 'admins', 'select array_agg(distinct rater_id) from changed']);
select lingua_realtime.watch('tracking.nps_responses', 'changed',
    array['feedback', 'admins', 'select array_agg(distinct respondent_id) from changed']);
