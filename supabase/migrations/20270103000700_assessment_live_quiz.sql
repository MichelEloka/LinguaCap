-- EVO-122 · Quiz en direct façon Kahoot ; EVO-126 (part du lot C) · quiz partagés de l'école.
--
-- Un professeur prépare un quiz (questions à choix ou vrai-faux, 2 à 4 réponses, bonne réponse cochée, durée, points
-- doubles), écrit à la main ou proposé par LinguaKlar à partir des cours publiés (brouillon jamais enregistré d'office).
-- Un quiz d'un professeur membre d'une école est partagé avec l'école (school_id non null) : tout professeur actif de
-- l'école le lit, le modifie (contrôle de version, historique) et l'anime ; l'auteur qui quitte l'école n'y a plus accès.
-- Une partie (live_games) fige les questions et leur corrigé (jamais servi avant la révélation), la liste des membres
-- autorisés de la classe ou de l'école (roster, « Prénom I. » imposé, vidée à la fin) et l'état public construit par
-- Évaluations (public_state), envoyé par la base à chaque étape (migration 20270103000800). Les réponses sont datées par
-- le serveur ; les points se calculent à la réponse et ne comptent qu'à la révélation.
--
-- Sort à l'effacement d'un compte (EVO-049, POST /v1/internal/assessments/erasure) :
-- - live_quizzes : quiz personnel E (supprimé avec ses questions et son historique) ; quiz d'école G (owner_id reste un
--   identifiant, l'auteur s'affiche « Ancien membre de l'école »).
-- - live_quiz_questions : suit son quiz.
-- - live_quiz_revisions : suit son quiz ; edited_by G (identifiant gardé).
-- - live_games : animateur effacé G (host_id gardé ; une partie en cours est annulée et sa liste vidée) ; parties
--   terminées purgées après 12 mois (purge paresseuse à la création d'une partie).
-- - live_players, live_answers : E pour le joueur (lignes supprimées, retiré des listes et des podiums gardés).
-- Additif : nouvelles tables seulement. Droits : SELECT, INSERT, UPDATE, DELETE à lingua_assessment (aussi dans
-- infra/pilot/db-grants.sql : la recette crée les rôles après les migrations).

create table assessment.live_quizzes (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null,
    school_id uuid,
    title text not null constraint live_quizzes_title_check check (char_length(btrim(title)) between 3 and 80),
    language_id text not null default 'de' constraint live_quizzes_language_check check (language_id ~ '^[a-z]{2}$'),
    level_code text not null constraint live_quizzes_level_check check (level_code ~ '^[ABC][12]$'),
    source text not null constraint live_quizzes_source_check check (source in ('teacher', 'generated')),
    question_seconds int not null default 20 constraint live_quizzes_seconds_check check (question_seconds between 5 and 120),
    version int not null default 1 constraint live_quizzes_version_check check (version > 0),
    client_id uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    updated_by uuid,
    shared_at timestamptz,
    shared_by uuid,
    archived_at timestamptz,
    archived_by uuid,
    constraint live_quizzes_client_unique unique (owner_id, client_id)
);
create index live_quizzes_owner_idx on assessment.live_quizzes (owner_id, updated_at desc);
create index live_quizzes_school_idx on assessment.live_quizzes (school_id, updated_at desc)
    where school_id is not null and archived_at is null;

create table assessment.live_quiz_questions (
    quiz_id uuid not null references assessment.live_quizzes (id) on delete cascade,
    position int not null constraint live_quiz_questions_position_check check (position between 0 and 49),
    kind text not null constraint live_quiz_questions_kind_check check (kind in ('choice', 'true_false')),
    prompt text not null constraint live_quiz_questions_prompt_check check (char_length(btrim(prompt)) between 1 and 200),
    options jsonb not null constraint live_quiz_questions_options_check
        check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 4),
    correct_ids text[] not null constraint live_quiz_questions_correct_check check (cardinality(correct_ids) >= 1),
    seconds int constraint live_quiz_questions_seconds_check check (seconds between 5 and 120),
    points text not null default 'standard' constraint live_quiz_questions_points_check check (points in ('standard', 'double')),
    explanation text not null default '' constraint live_quiz_questions_explanation_check check (char_length(explanation) <= 300),
    source_ref text constraint live_quiz_questions_source_check check (char_length(source_ref) <= 200),
    primary key (quiz_id, position)
);

create table assessment.live_quiz_revisions (
    quiz_id uuid not null references assessment.live_quizzes (id) on delete cascade,
    version int not null constraint live_quiz_revisions_version_check check (version > 0),
    edited_by uuid not null,
    edited_at timestamptz not null default now(),
    change text not null constraint live_quiz_revisions_change_check
        check (change in ('created', 'edited', 'shared', 'unshared', 'archived', 'restored', 'duplicated')),
    fields text[] not null default '{}',
    snapshot jsonb not null,
    constraint live_quiz_revisions_unique unique (quiz_id, version)
);

create table assessment.live_games (
    id uuid primary key default gen_random_uuid(),
    quiz_id uuid references assessment.live_quizzes (id) on delete set null,
    host_id uuid not null,
    scope_kind text not null constraint live_games_scope_check check (scope_kind in ('class', 'school')),
    scope_id uuid not null,
    scope_name text not null default '' constraint live_games_scope_name_check check (char_length(scope_name) <= 160),
    school_id uuid,
    title text not null constraint live_games_title_check check (char_length(title) between 1 and 80),
    level_code text not null constraint live_games_level_check check (level_code ~ '^[ABC][12]$'),
    code char(6) not null constraint live_games_code_check check (code ~ '^[0-9]{6}$'),
    status text not null default 'lobby'
        constraint live_games_status_check check (status in ('lobby', 'question', 'reveal', 'leaderboard', 'finished', 'cancelled')),
    question_index int not null default -1,
    question_opened_at timestamptz,
    question_deadline timestamptz,
    questions jsonb not null constraint live_games_questions_check
        check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 50),
    roster jsonb not null default '[]' constraint live_games_roster_check check (jsonb_typeof(roster) = 'array'),
    public_state jsonb,
    seq int not null default 1,
    max_players int not null default 60 constraint live_games_max_check check (max_players between 1 and 200),
    client_id uuid,
    created_at timestamptz not null default now(),
    started_at timestamptz,
    finished_at timestamptz,
    expires_at timestamptz not null,
    host_seen_at timestamptz not null default now(),
    constraint live_games_client_unique unique (host_id, client_id),
    constraint live_games_index_check check (question_index >= -1 and question_index < jsonb_array_length(questions))
);
-- Code à 6 chiffres unique parmi les parties non terminées ; une partie active par animateur.
create unique index live_games_open_code_idx on assessment.live_games (code) where status not in ('finished', 'cancelled');
create unique index live_games_open_host_idx on assessment.live_games (host_id) where status not in ('finished', 'cancelled');
create index live_games_scope_idx on assessment.live_games (scope_kind, scope_id, created_at desc);
create index live_games_host_idx on assessment.live_games (host_id, created_at desc);
create index live_games_finished_idx on assessment.live_games (finished_at) where finished_at is not null;

create table assessment.live_players (
    game_id uuid not null references assessment.live_games (id) on delete cascade,
    player_id uuid not null,
    display_name text not null constraint live_players_name_check check (char_length(display_name) between 1 and 80),
    joined_at timestamptz not null default now(),
    score int not null default 0 constraint live_players_score_check check (score >= 0),
    correct int not null default 0 constraint live_players_correct_check check (correct >= 0),
    streak int not null default 0 constraint live_players_streak_check check (streak >= 0),
    rank int,
    removed_at timestamptz,
    primary key (game_id, player_id)
);
create index live_players_player_idx on assessment.live_players (player_id);

create table assessment.live_answers (
    game_id uuid not null references assessment.live_games (id) on delete cascade,
    question_index int not null constraint live_answers_index_check check (question_index between 0 and 49),
    player_id uuid not null,
    option_id text not null constraint live_answers_option_check check (option_id ~ '^[a-z0-9]{1,8}$'),
    answered_at timestamptz not null,
    elapsed_ms int not null constraint live_answers_elapsed_check check (elapsed_ms >= 0),
    correct boolean not null,
    points int not null constraint live_answers_points_check check (points between 0 and 2500),
    client_id uuid,
    primary key (game_id, question_index, player_id)
);
create index live_answers_player_idx on assessment.live_answers (player_id);

revoke all on assessment.live_quizzes, assessment.live_quiz_questions, assessment.live_quiz_revisions,
    assessment.live_games, assessment.live_players, assessment.live_answers from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_assessment') then
        grant select, insert, update, delete on assessment.live_quizzes, assessment.live_quiz_questions,
            assessment.live_quiz_revisions, assessment.live_games, assessment.live_players, assessment.live_answers
            to lingua_assessment;
    end if;
end;
$$;
