-- EVO-161 · Défi LinguaKlar du jour et défis envoyés par l'équipe (Apprentissage). Additif : aucune table existante ne perd
-- de donnée ; game_rounds accepte en plus le jeu « quiz » (quiz court d'un défi, jamais une manche seule ni un record).
--
-- Chaque jour à 17 h (Paris), pour chaque niveau dont un cours est publié : un jeu ou un quiz court tiré au hasard des
-- cours, des exercices et du vocabulaire du niveau (réservoir des jeux EVO-157, banque de quiz EVO-156), ouvert 24 h à
-- tous les élèves du niveau, avec le classement du niveau (« Prénom I. »). L'équipe LinguaKlar (droit
-- « quizzes.linguaklar ») envoie aussi des défis : niveaux, jeu ou quiz ou « au hasard », longueur, ouverture, durée de
-- 1 h à 7 jours, aperçu des éléments tirés (retirables) — un aperçu est un brouillon (state draft), jamais montré aux
-- élèves, effacé au bout d'un jour.
--
-- items : éléments du défi avec leur corrigé (jamais servis au client) ; sources : clé du mot de chaque élément d'un jeu de
-- cartes ; announce_at : annonce (avis, vignette, notification), à l'ouverture, ou à 8 h si le défi ouvre entre 21 h et
-- 8 h et reste ouvert au moins jusqu'à 9 h ; closed_at : résultats annoncés.
-- Données d'élèves : participations (daily_challenge_plays), effacées avec le compte (E). created_by : administrateur qui
-- a envoyé le défi (mis à vide à l'effacement de son compte, A). Purge paresseuse par le traitement : brouillons d'un jour,
-- défis fermés depuis plus de 12 mois (avec leurs participations).
create table learning.daily_challenges (
    id uuid primary key default gen_random_uuid(),
    kind text not null constraint daily_challenges_kind_check check (kind in ('daily', 'team')),
    state text not null default 'scheduled' constraint daily_challenges_state_check
        check (state in ('draft', 'scheduled', 'cancelled')),
    language_id text not null constraint daily_challenges_language_check check (language_id ~ '^[a-z]{2}$'),
    level_code text not null constraint daily_challenges_level_check check (level_code ~ '^[ABC][12]$'),
    game text not null constraint daily_challenges_game_check
        check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'quiz')),
    length text not null constraint daily_challenges_length_check check (length in ('short', 'normal', 'long')),
    title text not null constraint daily_challenges_title_check check (char_length(title) between 1 and 120),
    items jsonb not null constraint daily_challenges_items_check
        check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 60),
    sources jsonb not null default '{}' constraint daily_challenges_sources_check check (jsonb_typeof(sources) = 'object'),
    item_count smallint not null constraint daily_challenges_item_count_check check (item_count between 1 and 60),
    pool_version uuid,
    slot_day date,
    opens_at timestamptz not null,
    closes_at timestamptz not null,
    announce_at timestamptz not null,
    announced_at timestamptz,
    closed_at timestamptz,
    cancelled_at timestamptz,
    created_by uuid,
    batch_id uuid,
    created_at timestamptz not null default now(),
    constraint daily_challenges_window_check check (closes_at > opens_at and closes_at <= opens_at + interval '7 days'),
    constraint daily_challenges_daily_check check (kind <> 'daily' or slot_day is not null),
    constraint daily_challenges_cancel_check check (state <> 'cancelled' or cancelled_at is not null)
);
-- Un défi du jour par niveau, par langue et par jour.
create unique index daily_challenges_slot_idx on learning.daily_challenges (language_id, level_code, slot_day)
    where kind = 'daily';
create index daily_challenges_level_idx on learning.daily_challenges (level_code, closes_at desc) where state = 'scheduled';
create index daily_challenges_announce_idx on learning.daily_challenges (announce_at)
    where state = 'scheduled' and announced_at is null;
create index daily_challenges_close_idx on learning.daily_challenges (closes_at)
    where state = 'scheduled' and closed_at is null;
create index daily_challenges_batch_idx on learning.daily_challenges (batch_id) where batch_id is not null;
revoke all on learning.daily_challenges from public, anon, authenticated;

-- Participation d'un élève : une seule partie par défi (celle qui compte au classement). status : playing (manche
-- ouverte), finished, abandoned (abandonnée : ne compte pas), void (temps écoulé ou partie trop rapide : ne compte pas).
-- learner_name : « Prénom I. » au moment de la partie (classement du niveau).
create table learning.daily_challenge_plays (
    challenge_id uuid not null references learning.daily_challenges(id) on delete cascade,
    learner_id uuid not null,
    learner_name text not null default '' constraint daily_challenge_plays_name_check check (char_length(learner_name) <= 80),
    round_id uuid,
    status text not null default 'playing' constraint daily_challenge_plays_status_check
        check (status in ('playing', 'finished', 'abandoned', 'void')),
    score integer constraint daily_challenge_plays_score_check check (score is null or score >= 0),
    correct integer,
    total integer,
    duration_ms integer constraint daily_challenge_plays_duration_check
        check (duration_ms is null or duration_ms between 0 and 3600000),
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    primary key (challenge_id, learner_id),
    constraint daily_challenge_plays_finished_check check (status <> 'finished' or (score is not null and duration_ms is not null))
);
create unique index daily_challenge_plays_round_idx on learning.daily_challenge_plays (round_id) where round_id is not null;
create index daily_challenge_plays_learner_idx on learning.daily_challenge_plays (learner_id, started_at desc);
create index daily_challenge_plays_board_idx on learning.daily_challenge_plays (challenge_id, score desc, duration_ms)
    where status = 'finished';
revoke all on learning.daily_challenge_plays from public, anon, authenticated;

-- Le quiz d'un défi est une manche (corrigée question par question, comme Phrase en désordre).
alter table learning.game_rounds drop constraint if exists game_rounds_game_check;
alter table learning.game_rounds add constraint game_rounds_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery', 'quiz'));

-- Événements des défis (sujet « daily ») : ouvert, fermé (résultats), programmé et annulé par l'équipe.
alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation',
                            'challenge', 'meeting', 'live', 'daily'));

-- Temps réel (genre games) : le joueur à chaque changement de sa participation ; les administrateurs à chaque changement
-- d'un défi (aucun signal à tout le niveau : l'annonce passe par l'avis, le classement se relit à l'affichage).
select lingua_realtime.watch('learning.daily_challenge_plays', 'changed',
    array['games', 'users', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.daily_challenges', 'changed', array['games', 'admins', 'select null::uuid[]']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.daily_challenges, learning.daily_challenge_plays to lingua_learning;
    end if;
end;
$$;
