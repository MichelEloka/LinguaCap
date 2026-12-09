-- Cartes de révision (EVO-047) · jeu de cartes de chaque élève, journal de ses révisions et réglages.
-- Additif : aucune table existante ne change. Les cartes sont hors parcours, hors contrat, hors durées conseillées :
-- aucune donnée ici ne touche aux séances, au planning ni aux résultats, et aucun événement n'est émis.
-- Droits : lingua_learning lit, crée et met à jour les cartes et les réglages ; il lit, ajoute et purge le journal
-- (conservé 12 mois), sans jamais le modifier. Aussi dans infra/pilot/db-grants.sql : la recette crée les rôles après
-- les migrations.

-- Une carte = une face d'une source. Source « lexicon » : entrée du lexique d'un module, « <niveau>/<module>/<entrée> »
-- (stable d'une version du cours à l'autre) ; source « word » : identifiant d'un mot du carnet. Faces : meaning
-- (allemand → français), recall (français → allemand), gender (der, die, das) et pronunciation (écoute du segment).
-- Répétition espacée SM-2 simplifiée : step (étape d'apprentissage), interval_days (jours du pilote), ease (facilité),
-- due_at (minute près pour une étape, minuit à Paris pour un intervalle ; null pour une carte nouvelle).
-- suspended_reason : learner (« Ne plus montrer ») ou removed (entrée retirée du cours, mot supprimé du carnet ou sans
-- traduction) ; le service seul réactive une carte « removed » quand sa source revient. 9 000 cartes au plus par élève
-- (contrôlé par le service).
create table learning.review_cards (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    source_kind text not null check (source_kind in ('lexicon', 'word')),
    source_ref text not null check (length(source_ref) between 1 and 160),
    facet text not null check (facet in ('meaning', 'recall', 'gender', 'pronunciation')),
    state text not null default 'new' check (state in ('new', 'learning', 'review', 'relearning', 'suspended')),
    suspended_reason text check (suspended_reason in ('learner', 'removed')),
    step integer not null default 0 check (step between 0 and 9),
    interval_days integer not null default 0 check (interval_days between 0 and 365),
    ease numeric(3,2) not null default 2.50 check (ease between 1.30 and 3.50),
    reps integer not null default 0 check (reps >= 0),
    lapses integer not null default 0 check (lapses >= 0),
    due_at timestamptz,
    last_reviewed_at timestamptz,
    created_at timestamptz not null default now(),
    unique (learner_id, source_kind, source_ref, facet),
    check (source_kind <> 'lexicon'
           or source_ref ~ '^[ABC][12]/[a-z0-9]+(-[a-z0-9]+)*/[a-z0-9]+(-[a-z0-9]+)*$'),
    check (source_kind <> 'word'
           or source_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    check ((state = 'suspended') = (suspended_reason is not null)),
    check (state in ('new', 'suspended') or due_at is not null),
    check (state <> 'new' or (due_at is null and reps = 0))
);
create index review_cards_due_idx on learning.review_cards (learner_id, due_at) where state <> 'suspended';
revoke all on learning.review_cards from public, anon, authenticated;

-- Journal des révisions : une ligne par note donnée (state_before : état de la carte avant la note, pour les plafonds
-- du jour et le taux de réussite). client_id rend une révision idempotente (même requête rejouée : aucun double compte).
-- Purgé au-delà de 12 mois par le service.
create table learning.review_logs (
    id uuid primary key default gen_random_uuid(),
    card_id uuid not null references learning.review_cards(id),
    learner_id uuid not null,
    reviewed_at timestamptz not null default now(),
    grade text not null check (grade in ('again', 'hard', 'good', 'easy')),
    state_before text not null check (state_before in ('new', 'learning', 'review', 'relearning')),
    context text not null check (context in ('session', 'deck')),
    session_id uuid,
    duration_ms integer check (duration_ms between 0 and 600000),
    interval_before integer check (interval_before between 0 and 365),
    interval_after integer check (interval_after between 0 and 365),
    client_id uuid,
    unique (learner_id, client_id),
    check (context = 'session' or session_id is null)
);
create index review_logs_learner_idx on learning.review_logs (learner_id, reviewed_at desc);
create index review_logs_card_idx on learning.review_logs (card_id);
revoke all on learning.review_logs from public, anon, authenticated;

-- Réglages de l'élève : nouvelles cartes par jour, révisions au plus par jour, faces actives. Sans ligne, le service
-- applique 10 nouvelles, 80 révisions et les faces par défaut (français → allemand ajouté à partir de A2).
create table learning.card_settings (
    learner_id uuid primary key,
    new_per_day integer not null default 10 check (new_per_day between 0 and 30),
    max_reviews integer not null default 80 check (max_reviews between 20 and 200),
    facets text[] not null default '{meaning,gender,pronunciation}'
        check (cardinality(facets) between 1 and 4
               and facets <@ array['meaning', 'recall', 'gender', 'pronunciation']::text[]),
    updated_at timestamptz not null default now()
);
revoke all on learning.card_settings from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update on learning.review_cards, learning.card_settings to lingua_learning;
        grant select, insert, delete on learning.review_logs to lingua_learning;
    end if;
end;
$$;
