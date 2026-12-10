-- Examens blancs complets d'entraînement (EVO-018, décision Q8 = A) · tentatives libres et réglage d'auto-évaluation.
-- Une tentative d'examen blanc passe un sujet de la banque « mock » du catalogue (source mock, clé « b1-m3 ») ou un
-- modèle de certification de l'espace exercices en conditions d'examen (source model, clé « b1-c1 »). Le sujet est figé
-- dans la tentative (definition, corrigé compris : jamais servi avant la remise) ; les épreuves suivent l'ordre du
-- format, chronométrées par le serveur [{section, label, minutes, maxPoints, passPercent, preparationMinutes, status,
-- startBy, startedAt, deadline, submittedAt, closedAt, points, max, percent, passed, parts}] ; une seule tentative
-- ouverte par élève. Le résultat suit la règle du format (sections, global, blocks, bands). Les productions sont
-- corrigées par le référent, le correcteur désigné ou l'administration (grading {parts, graderRole}, feedback), sinon
-- auto-évaluées par l'élève (self_assessed : « estimation personnelle », hors des chiffres du personnel). Aucune
-- décision de parcours.
-- Réglage par élève (décision Q8, Q17 de P2) : le référent (pour un élève autonome, son correcteur désigné) ou
-- l'administration passe les productions d'entraînement de l'élève (espace exercices et examens blancs) en
-- auto-évaluation : elles n'entrent plus dans la file « Corrections » (celles qui y sont déjà y restent).
-- Additif : nouvelles tables ; sujet « mock » ajouté aux événements de la boîte d'envoi (assessment.mock_submitted,
-- assessment.mock_graded) ; la version précédente du service n'écrit ni ne lit rien de nouveau.
-- Droits : SELECT, INSERT, UPDATE à lingua_assessment sur mock_attempts ; SELECT, INSERT, UPDATE, DELETE sur
-- practice_grading_settings ; à reporter dans infra/pilot/db-grants.sql (lot S0).
-- Effacement d'un compte (EVO-049), par POST /v1/internal/assessments/erasure :
--   mock_attempts : sort A pour l'élève (answers, texts, recordings, grading et feedback vidés ; sujet figé, épreuves
--   chiffrées, scores, résultat et dates gardés) ; G pour le correcteur (grader_id) et l'auteur d'une proposition
--   (proposed_by) ; enregistrements oraux chez Médias (préfixe <id>/) : E par la règle existante de Médias.
--   practice_grading_settings : sort E pour l'élève ; G pour set_by.

create table assessment.mock_attempts (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    language_id text not null constraint mock_attempts_language_check check (language_id ~ '^[a-z]{2}$'),
    level_code text not null constraint mock_attempts_level_check check (level_code ~ '^[ABC][12]$'),
    source text not null constraint mock_attempts_source_check check (source in ('mock', 'model')),
    version_id uuid not null,
    subject_key text not null constraint mock_attempts_subject_key_check
        check (subject_key ~ '^[abc][12]-(m[0-9]{1,2}|c[1-9])$'),
    family text not null constraint mock_attempts_family_check check (family ~ '^[a-z]{2,20}$'),
    definition jsonb not null constraint mock_attempts_definition_check check (jsonb_typeof(definition) = 'object'),
    sections jsonb not null default '[]' constraint mock_attempts_sections_check
        check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 4),
    status text not null default 'in_progress' constraint mock_attempts_status_check
        check (status in ('in_progress', 'submitted', 'graded', 'abandoned')),
    answers jsonb not null default '{}' constraint mock_attempts_answers_check check (jsonb_typeof(answers) = 'object'),
    texts jsonb not null default '{}' constraint mock_attempts_texts_check check (jsonb_typeof(texts) = 'object'),
    recordings jsonb not null default '{}' constraint mock_attempts_recordings_check
        check (jsonb_typeof(recordings) = 'object'),
    scores jsonb constraint mock_attempts_scores_check check (scores is null or jsonb_typeof(scores) = 'object'),
    result jsonb constraint mock_attempts_result_check check (result is null or jsonb_typeof(result) = 'object'),
    grading jsonb constraint mock_attempts_grading_check check (grading is null or jsonb_typeof(grading) = 'object'),
    feedback text constraint mock_attempts_feedback_check check (length(feedback) <= 4000),
    grader_id uuid,
    self_assessed boolean not null default false,
    proposed_by uuid,
    started_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    expires_at timestamptz not null,
    submitted_at timestamptz,
    graded_at timestamptz,
    constraint mock_attempts_submitted_check
        check (status = 'in_progress' or status = 'abandoned' or submitted_at is not null),
    constraint mock_attempts_graded_check check (status <> 'graded' or graded_at is not null)
);
create unique index mock_attempts_open_idx on assessment.mock_attempts (learner_id) where status = 'in_progress';
create index mock_attempts_learner_idx on assessment.mock_attempts (learner_id, started_at desc);
create index mock_attempts_subject_idx on assessment.mock_attempts (learner_id, subject_key, started_at desc);
create index mock_attempts_grading_idx on assessment.mock_attempts (submitted_at) where status = 'submitted';
revoke all on assessment.mock_attempts from public, anon, authenticated;

create table assessment.practice_grading_settings (
    learner_id uuid primary key,
    self_assess boolean not null default false,
    set_by uuid not null,
    set_by_role text not null constraint practice_grading_settings_role_check
        check (set_by_role in ('teacher', 'reviewer', 'admin')),
    set_at timestamptz not null default now()
);
revoke all on assessment.practice_grading_settings from public, anon, authenticated;

alter table assessment.outbox_events drop constraint outbox_events_subject_kind_check,
    add constraint outbox_events_subject_kind_check
        check (subject_kind in ('attempt', 'grading', 'exercise', 'mission', 'mock'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_assessment') then
        grant select, insert, update on assessment.mock_attempts to lingua_assessment;
        grant select, insert, update, delete on assessment.practice_grading_settings to lingua_assessment;
    end if;
end;
$$;
