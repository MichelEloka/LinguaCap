-- Espace exercices (EVO-045) · séries proposées à un élève par son professeur référent, son correcteur désigné ou
-- l'administration, comme les séquences du Ciné-club (20261203000200_learning_film_words.sql). Rien n'est planifié :
-- l'espace exercices est hors parcours, hors contrat et hors durées conseillées.
-- Additif : aucune table existante ne change.
-- Droits : lingua_learning lit, ajoute et met à jour (écarter une proposition) ; aussi dans infra/pilot/db-grants.sql,
-- la recette créant les rôles après les migrations.

-- Série d'une banque d'entraînement ou partie d'un modèle de certification, désignée par son identifiant d'activité,
-- stable d'une version de la banque à la suivante (les résultats y sont rattachés). L'élève l'écarte quand il le
-- souhaite ; une seule proposition en cours par série.
create table learning.practice_recommendations (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    level_code text not null check (level_code ~ '^[ABC][12]$'),
    activity_id text not null check (activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(activity_id) <= 80),
    recommended_by uuid not null,
    recommended_by_role text not null check (recommended_by_role in ('teacher', 'reviewer', 'admin')),
    note text not null default '' check (length(note) <= 300),
    created_at timestamptz not null default now(),
    dismissed_at timestamptz,
    check (dismissed_at is null or dismissed_at >= created_at)
);
create unique index practice_recommendations_open_idx
    on learning.practice_recommendations (learner_id, level_code, activity_id) where dismissed_at is null;
create index practice_recommendations_learner_idx on learning.practice_recommendations (learner_id, created_at desc);
revoke all on learning.practice_recommendations from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update on learning.practice_recommendations to lingua_learning;
    end if;
end;
$$;
