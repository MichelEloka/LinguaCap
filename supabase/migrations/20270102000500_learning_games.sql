-- EVO-121 et EVO-123 (lot B) · Jeux de LinguaKlar : manches jouées, meilleurs scores, défis en différé et mot mystère
-- du jour (Apprentissage). Additif : aucune table existante ne perd de donnée. Le serveur recalcule toujours le score :
-- le client n'envoie que ses réponses, jamais un score. Le corrigé d'une manche (items) n'est jamais servi.
-- Droits : lingua_learning lit, crée, met à jour et efface ces tables (aussi dans infra/pilot/db-grants.sql : la recette
-- crée les rôles après les migrations). Données des élèves de moins de 15 ans : aucune règle particulière (décision du
-- 22/12/2026).

-- Manche d'un jeu. game : match (Associer), typing (Écrire le mot), listening (Écoute), speed (Contre-la-montre),
-- memory (Paires), articles (Der, die, das chrono), sentence (Phrase en désordre), mystery (Mot mystère du jour) ; les
-- cartes classiques n'ont ni score ni manche. items : éléments servis avec leur corrigé (jamais renvoyé au client) ;
-- answers : réponses reçues (64 Ko au plus) ; result : réponse de fin rejouée telle quelle ; flags : too_fast (manche
-- gardée hors classements et défis), late (réponses au-delà du temps ignorées), clock (temps déclaré ramené à l'horloge).
-- Purge paresseuse à la création d'une manche : manches ouvertes de plus d'un jour, manches closes de plus de 12 mois.
-- Sort à l'effacement d'un compte : E (lignes de l'élève effacées).
create table learning.game_rounds (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    game text not null check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery')),
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    challenge_id uuid,
    daily_word_id uuid,
    seed bigint not null,
    items jsonb not null check (jsonb_typeof(items) = 'array'),
    status text not null default 'open' check (status in ('open', 'finished', 'abandoned', 'void')),
    started_at timestamptz not null default now(),
    expires_at timestamptz not null,
    finished_at timestamptz,
    duration_ms integer check (duration_ms between 0 and 3600000),
    score integer check (score >= 0),
    max_score integer check (max_score >= 0),
    correct integer check (correct >= 0),
    total integer check (total >= 0),
    answers jsonb check (answers is null or octet_length(answers::text) <= 65536),
    result jsonb,
    flags text[] not null default '{}',
    client_id uuid not null,
    unique (learner_id, client_id),
    check (expires_at > started_at),
    check (status <> 'finished' or (finished_at is not null and score is not null and duration_ms is not null))
);
create index game_rounds_learner_idx on learning.game_rounds (learner_id, game, finished_at desc);
create index game_rounds_challenge_idx on learning.game_rounds (challenge_id) where challenge_id is not null;
create index game_rounds_open_idx on learning.game_rounds (learner_id, started_at) where status = 'open';
revoke all on learning.game_rounds from public, anon, authenticated;

-- Meilleur score d'un élève par jeu et par période : all (depuis toujours, period_start 2000-01-01), week (semaine du
-- lundi, heure de Paris), day (jour de Paris). Mis à jour à la fin d'une manche ni annulée ni trop rapide : meilleur
-- score, puis durée plus courte à égalité. Sort à l'effacement : E.
create table learning.game_bests (
    learner_id uuid not null,
    game text not null check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery')),
    period text not null check (period in ('all', 'week', 'day')),
    period_start date not null,
    score integer not null check (score >= 0),
    duration_ms integer not null check (duration_ms between 0 and 3600000),
    round_id uuid not null,
    achieved_at timestamptz not null default now(),
    primary key (learner_id, game, period, period_start)
);
create index game_bests_board_idx on learning.game_bests (game, period, period_start, score desc);
revoke all on learning.game_bests from public, anon, authenticated;

-- Défi en différé : battre un score (target_score, celui de la manche de l'auteur ou un score choisi ; null : faire de
-- son mieux) dans un jeu avant due_at (14 jours au plus). Élève : vers un camarade (scope learner) ou sa classe ;
-- professeur : vers sa classe ou son école. Pas de texte libre. author_role : learner ou teacher (principal compris).
-- author_name, scope_name et learner_name (participations) : noms figés au lancement (« Prénom I. » pour un élève).
-- Sort à l'effacement : E pour l'auteur (ses défis et leurs participations).
create table learning.challenges (
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null,
    author_role text not null check (author_role in ('learner', 'teacher')),
    author_name text not null default '' check (length(author_name) <= 160),
    game text not null check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence')),
    target_score integer check (target_score is null or target_score >= 0),
    author_round_id uuid,
    scope_kind text not null check (scope_kind in ('learner', 'class', 'school')),
    scope_id uuid not null,
    scope_name text not null default '' check (length(scope_name) <= 160),
    school_id uuid,
    created_at timestamptz not null default now(),
    due_at timestamptz not null,
    status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
    closed_at timestamptz,
    reminded_at timestamptz,
    client_id uuid not null,
    unique (author_id, client_id),
    check (due_at > created_at and due_at <= created_at + interval '14 days 1 hour'),
    check ((status = 'open') = (closed_at is null))
);
create index challenges_status_due_idx on learning.challenges (status, due_at);
create index challenges_scope_idx on learning.challenges (scope_kind, scope_id) where status = 'open';
create index challenges_author_idx on learning.challenges (author_id, created_at desc);
revoke all on learning.challenges from public, anon, authenticated;

-- Participation d'un destinataire : pending (pas encore joué), played (joué sans battre le score), won (score battu),
-- declined (refusé), expired (pas joué à l'échéance). Défi d'école : la ligne naît au premier jeu ou au refus.
-- Sort à l'effacement : E pour le destinataire (et avec le défi de l'auteur).
create table learning.challenge_entries (
    challenge_id uuid not null references learning.challenges(id) on delete cascade,
    learner_id uuid not null,
    learner_name text not null default '' check (length(learner_name) <= 160),
    status text not null default 'pending' check (status in ('pending', 'played', 'won', 'declined', 'expired')),
    best_score integer check (best_score >= 0),
    best_round_id uuid,
    played_at timestamptz,
    decided_at timestamptz,
    primary key (challenge_id, learner_id)
);
create index challenge_entries_learner_idx on learning.challenge_entries (learner_id, status);
revoke all on learning.challenge_entries from public, anon, authenticated;

-- Mot mystère du jour : le même pour toute une école (scope school), tiré des mots vus par au moins la moitié de ses
-- élèves (repli : premiers modules A1), ou un mot personnel pour un élève sans école (scope learner). Fixé à la
-- première demande du jour de Paris. La solution n'est servie qu'à la fin de la partie.
-- Sort à l'effacement : E pour un mot personnel (scope learner), G pour un mot d'école (aucune donnée de personne).
create table learning.daily_words (
    id uuid primary key default gen_random_uuid(),
    scope_kind text not null check (scope_kind in ('school', 'learner')),
    scope_id uuid not null,
    day date not null,
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    source_ref text not null check (length(source_ref) between 1 and 160),
    word text not null check (word ~ '^[a-zäöüß]{4,8}$'),
    article text check (article in ('der', 'die', 'das')),
    translation text not null default '' check (length(translation) <= 200),
    length integer not null check (length between 4 and 8),
    created_at timestamptz not null default now(),
    unique (scope_kind, scope_id, day),
    check (length = char_length(word))
);
revoke all on learning.daily_words from public, anon, authenticated;

-- Événements des défis : un défi lancé par un professeur n'a pas d'élève auteur (learner_id null). Compatible : Suivi
-- ignore un événement sans enrollmentId pour ses projections, et le signal temps réel des événements filtre déjà les
-- événements sans élève.
alter table learning.outbox_events alter column learner_id drop not null;
alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation',
                            'challenge'));

-- Temps réel (genre games) : le joueur, l'auteur du défi et ses participants seulement. Aucun signal de classement à
-- toute l'école (trop de charge) : un classement se relit quand on l'affiche.
select lingua_realtime.watch('learning.game_bests', 'changed',
    array['games', 'users', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.challenge_entries', 'changed',
    array['games', 'users', 'select array_agg(distinct x) from changed e join learning.challenges c on c.id = e.challenge_id
      cross join unnest(array[e.learner_id, c.author_id]) as x']);
select lingua_realtime.watch('learning.challenges', 'changed',
    array['games', 'users', 'select array_agg(distinct x) from (select author_id as x from changed
      union select e.learner_id from changed c join learning.challenge_entries e on e.challenge_id = c.id) t']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.game_rounds, learning.game_bests, learning.challenges,
            learning.challenge_entries, learning.daily_words to lingua_learning;
    end if;
end;
$$;
