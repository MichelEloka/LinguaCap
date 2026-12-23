-- EVO-154 · Tous les jeux en direct : parties rapides et défis en direct des jeux d'Apprentissage (Relier les mots,
-- Écrire le mot, Écoute, Contre-la-montre, Paires cachées, Der/die/das chrono, Phrase en désordre). Le quiz reste chez
-- Évaluations (assessment.live_matches) ; le mot mystère du jour ne se joue pas en direct (un mot par jour et par école).
--
-- - learning.live_matches : salle d'attente d'une partie en direct, comme celles du quiz (EVO-141, EVO-154) :
--   kind quick (partie rapide, 2 à 4 élèves du même niveau, invitations progressives : connectés tout de suite,
--   notification après 30 s, partie contre le parcours enregistré d'un vrai joueur après 2 minutes) ou duel (défi en
--   direct d'un camarade de la même école ou d'une classe commune, au niveau le plus bas des deux, 2 minutes pour
--   accepter, déclinable) ; jeu (game), niveau, langue, graine et tirage commun (items : corrigé compris, jamais servi
--   tel quel ; sources : clé du contenu de chaque élément, pour la règle des révisions des jeux de cartes).
-- - learning.live_match_players : places de la salle (présence par battement de 3 s, 20 s sans nouvelles : parti),
--   manche de chaque joueur (round_id) une fois la partie lancée ; joueur « fantôme » (ghost) d'une partie contre un
--   parcours enregistré : nommé « Un joueur du niveau A2 », jamais le nom ni l'identifiant du joueur d'origine, son
--   déroulé (ghost_timeline : instants, réponses, bonnes réponses, points) copié au départ.
-- - learning.game_rounds gagne match_id (partie en direct de la manche ; une manche par joueur, mêmes éléments, même
--   graine, même départ après un compte à rebours de 5 s) et level_code (niveau de la manche : partie en direct, ou
--   niveau en cours de l'élève pour une manche seule, pour tirer les parcours enregistrés du même niveau).
--   Les manches en direct se terminent par les routes habituelles (score recalculé par le serveur, records).
-- Événements (sujet « live », learner_id vide) : learning.live_match_waiting (invitations d'une partie rapide, même
-- forme que assessment.live_match_waiting avec le jeu), learning.live_duel_invited, learning.live_duel_declined,
-- learning.live_duel_missed (mêmes avis que le quiz : game_duel_invite, game_duel_declined, game_duel_missed).
--
-- Sort à l'effacement d'un compte (POST /v1/internal/learning/erasure) :
-- - live_matches : salle lancée par le compte ou défi reçu (invitee_id) E, supprimée avec ses places ;
-- - live_match_players : places du compte E ; parcours rejoué d'une manche effacée A (ghost_round_id mis à vide, le
--   déroulé copié est anonyme) ;
-- - game_rounds.match_id, level_code : avec la manche (E, comme avant).
-- Salles terminées purgées après 7 jours. Export : liveMatches (salles lancées ou défis reçus : jeu, sorte, niveau,
-- état, dates ; jamais l'identifiant de l'autre élève).
-- Additif : nouvelles tables, colonnes facultatives ; l'ancienne version d'Apprentissage les ignore. Droits : SELECT,
-- INSERT, UPDATE, DELETE à lingua_learning (aussi dans infra/pilot/db-grants.sql).

alter table learning.game_rounds
    add column match_id uuid,
    add column level_code text constraint game_rounds_level_check check (level_code is null or level_code ~ '^[ABC][12]$');
create index game_rounds_match_idx on learning.game_rounds (match_id) where match_id is not null;
create index game_rounds_recorded_idx on learning.game_rounds (game, level_code, finished_at desc)
    where status = 'finished' and level_code is not null;

create table learning.live_matches (
    id uuid primary key default gen_random_uuid(),
    kind text not null constraint live_matches_kind_check check (kind in ('quick', 'duel')),
    game text not null constraint live_matches_game_check
        check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence')),
    level_code text not null constraint live_matches_level_check check (level_code ~ '^[ABC][12]$'),
    language_id text not null constraint live_matches_language_check check (language_id ~ '^[a-z]{2}$'),
    launcher_id uuid not null,
    invitee_id uuid,
    invitee_name text constraint live_matches_invitee_name_check
        check (invitee_name is null or char_length(invitee_name) between 1 and 80),
    status text not null default 'waiting' constraint live_matches_status_check
        check (status in ('waiting', 'started', 'cancelled', 'expired', 'declined', 'missed')),
    seed bigint not null,
    items jsonb not null constraint live_matches_items_check
        check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
    sources jsonb constraint live_matches_sources_check check (sources is null or jsonb_typeof(sources) = 'object'),
    item_count smallint not null constraint live_matches_item_count_check check (item_count between 1 and 50),
    ghost boolean not null default false,
    client_id uuid,
    created_at timestamptz not null default now(),
    filled_at timestamptz,
    invited_online_at timestamptz,
    invited_offline_at timestamptz,
    decided_at timestamptz,
    starts_at timestamptz,
    ended_at timestamptz,
    constraint live_matches_client_unique unique (launcher_id, client_id),
    constraint live_matches_duel_check check (kind <> 'duel' or invitee_id is not null)
);
create index live_matches_waiting_idx on learning.live_matches (game, level_code, language_id, created_at)
    where status = 'waiting' and kind = 'quick';
create index live_matches_launcher_idx on learning.live_matches (launcher_id, created_at desc);
create index live_matches_invitee_idx on learning.live_matches (invitee_id) where invitee_id is not null;
create index live_matches_ended_idx on learning.live_matches (ended_at) where ended_at is not null;
revoke all on learning.live_matches from public, anon, authenticated;

create table learning.live_match_players (
    match_id uuid not null references learning.live_matches (id) on delete cascade,
    player_id uuid not null,
    display_name text not null constraint live_match_players_name_check check (char_length(display_name) between 1 and 80),
    joined_at timestamptz not null default now(),
    seen_at timestamptz,
    left_at timestamptz,
    invited boolean not null default false,
    round_id uuid,
    ghost boolean not null default false,
    ghost_round_id uuid,
    ghost_timeline jsonb constraint live_match_players_timeline_check
        check (ghost_timeline is null or (jsonb_typeof(ghost_timeline) = 'object'
            and octet_length(ghost_timeline::text) <= 65536)),
    primary key (match_id, player_id)
);
create index live_match_players_player_idx on learning.live_match_players (player_id, joined_at desc);
create index live_match_players_ghost_idx on learning.live_match_players (ghost_round_id) where ghost_round_id is not null;
revoke all on learning.live_match_players from public, anon, authenticated;

alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation',
                            'challenge', 'meeting', 'live'));
