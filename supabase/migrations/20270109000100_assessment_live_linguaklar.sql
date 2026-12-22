-- EVO-140 · Quiz « LinguaKlar » ouverts à tout un niveau ; EVO-141 · Parties rapides entre élèves du même niveau.
--
-- Parties sans animateur (mode « auto ») : les questions avancent seules (question, révélation 5 s, classement 5 s), à
-- la lecture de la partie par un joueur (Évaluations rattrape les étapes échues), l'état public part toujours par le
-- canal « live:<id> » (déclencheurs de 20270103000800, inchangés). L'animateur d'une partie auto est un identifiant
-- technique propre à la partie (jamais un compte) : l'index « une partie ouverte par animateur » reste valable.
-- - Quiz LinguaKlar (scope_kind « level ») : lundi, mercredi et vendredi à 19 h (Paris), un par niveau publié, créés par
--   le traitement de 15 minutes de Suivi (route interne d'Évaluations) ou programmés par l'administration (droit
--   « quizzes.linguaklar », created_by). Salle ouverte et invitations 15 minutes avant (announced_at), ouverte à tous
--   les élèves du niveau (liste vide : le niveau est vérifié à l'arrivée). slot_at : créneau du calendrier (une partie
--   par niveau et par créneau, rattrapage sans doublon).
-- - Rejeu (replay_of) : pendant 7 jours après la fin, un élève du niveau qui n'a pas joué en direct rejoue seul la même
--   partie ; classement des rejeux à part.
-- - Partie rapide (scope_kind « match ») : 2 à 4 élèves du même niveau, 10 questions de 15 s ; salle d'attente dans
--   live_matches et live_match_players. Sans adversaire après 2 minutes : partie contre le parcours enregistré d'un vrai
--   joueur (ghost_game_id, ghost_player_id : réponses et temps rejoués ; joueur « fantôme » live_players.ghost, nommé
--   « Un joueur du niveau A2 », jamais son nom ni son identifiant).
-- Événements (sujet « live », learner_id vide) : assessment.live_level_opened (invitations au quiz du niveau : avis et
-- push, Suivi), assessment.live_level_cancelled, assessment.live_match_waiting (invitations d'une partie rapide :
-- connectés tout de suite, push après 30 s).
--
-- Sort à l'effacement d'un compte (POST /v1/internal/assessments/erasure) :
-- - live_matches : salle lancée par le compte E (supprimée avec ses joueurs) ; live_match_players : E.
-- - live_games.created_by (administrateur qui a programmé un quiz LinguaKlar) A (mis à vide) ; ghost_player_id (parcours
--   rejoué d'un joueur effacé) A : le fantôme ne répond plus.
-- - Parties, joueurs et réponses : comme EVO-122 (joueur et réponses E, parties gardées, purge à 12 mois) ; salles
--   terminées purgées après 7 jours.
-- Additif : colonnes facultatives ou à valeur par défaut, contraintes élargies, nouvelles tables ; l'ancienne version
-- d'Évaluations continue de servir les parties animées pendant le déploiement. Droits : SELECT, INSERT, UPDATE, DELETE à
-- lingua_assessment (aussi dans infra/pilot/db-grants.sql).

alter table assessment.live_games drop constraint if exists live_games_scope_check;
alter table assessment.live_games add constraint live_games_scope_check
    check (scope_kind in ('class', 'school', 'level', 'match'));
alter table assessment.live_games drop constraint if exists live_games_max_check;
alter table assessment.live_games add constraint live_games_max_check check (max_players between 1 and 500);

alter table assessment.live_games
    add column mode text not null default 'hosted' constraint live_games_mode_check check (mode in ('hosted', 'auto')),
    add column starts_at timestamptz,
    add column step_until timestamptz,
    add column slot_at timestamptz,
    add column announced_at timestamptz,
    add column replay_of uuid references assessment.live_games (id) on delete cascade,
    add column ghost_game_id uuid references assessment.live_games (id) on delete set null,
    add column ghost_player_id uuid,
    add column created_by uuid;

-- Un quiz LinguaKlar par niveau et par créneau du calendrier (rattrapage d'un passage manqué sans doublon).
create unique index live_games_slot_idx on assessment.live_games (level_code, slot_at) where slot_at is not null;
create index live_games_level_idx on assessment.live_games (level_code, starts_at desc)
    where scope_kind = 'level' and replay_of is null;
create index live_games_announce_idx on assessment.live_games (starts_at)
    where scope_kind = 'level' and replay_of is null and announced_at is null and status = 'lobby';
create index live_games_replay_idx on assessment.live_games (replay_of) where replay_of is not null;
create index live_games_recorded_idx on assessment.live_games (level_code, finished_at desc)
    where mode = 'auto' and status = 'finished' and ghost_game_id is null;
create index live_games_creator_idx on assessment.live_games (created_by) where created_by is not null;
create index live_games_ghost_idx on assessment.live_games (ghost_player_id) where ghost_player_id is not null;

alter table assessment.live_players add column ghost boolean not null default false;

create table assessment.live_matches (
    id uuid primary key default gen_random_uuid(),
    level_code text not null constraint live_matches_level_check check (level_code ~ '^[ABC][12]$'),
    launcher_id uuid not null,
    status text not null default 'waiting'
        constraint live_matches_status_check check (status in ('waiting', 'started', 'cancelled', 'expired')),
    questions jsonb not null constraint live_matches_questions_check
        check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 50),
    game_id uuid references assessment.live_games (id) on delete set null,
    ghost boolean not null default false,
    client_id uuid,
    created_at timestamptz not null default now(),
    filled_at timestamptz,
    invited_online_at timestamptz,
    invited_offline_at timestamptz,
    ended_at timestamptz,
    constraint live_matches_client_unique unique (launcher_id, client_id)
);
create index live_matches_waiting_idx on assessment.live_matches (level_code, created_at) where status = 'waiting';
create index live_matches_launcher_idx on assessment.live_matches (launcher_id, created_at desc);
create index live_matches_ended_idx on assessment.live_matches (ended_at) where ended_at is not null;

create table assessment.live_match_players (
    match_id uuid not null references assessment.live_matches (id) on delete cascade,
    player_id uuid not null,
    display_name text not null constraint live_match_players_name_check check (char_length(display_name) between 1 and 80),
    joined_at timestamptz not null default now(),
    seen_at timestamptz not null default now(),
    left_at timestamptz,
    invited boolean not null default false,
    primary key (match_id, player_id)
);
create index live_match_players_player_idx on assessment.live_match_players (player_id);

-- Événements des quiz LinguaKlar et des parties rapides : sujet « live », sans élève (learner_id vide : aucun signal
-- « learner » à l'équipe d'un élève).
alter table assessment.outbox_events alter column learner_id drop not null;
alter table assessment.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table assessment.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('attempt', 'grading', 'exercise', 'mission', 'mock', 'live'));

revoke all on assessment.live_matches, assessment.live_match_players from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_assessment') then
        grant select, insert, update, delete on assessment.live_matches, assessment.live_match_players to lingua_assessment;
    end if;
end;
$$;
