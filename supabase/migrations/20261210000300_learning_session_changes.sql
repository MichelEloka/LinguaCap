-- Vague 3 · séances modifiées par le professeur, ressources du professeur et cours proposés hors planning (EVO-014),
-- règle de l'examen de passage (EVO-017, Q11).
-- Les séances sont recréées à chaque validation du planning : une modification du professeur est donc une ENTRÉE du
-- planificateur (learning.path_adjustments), relue à chaque proposition, jamais une retouche de séance.
-- Additive : les lignes existantes satisfont les contraintes nouvelles (colonnes nulles, valeurs inchangées).
-- Sort à l'effacement d'un compte (EVO-049, LearningErasure) : path_adjustments A (note de l'élève vidée) / G (personnel) ;
-- teacher_resources E (professeur) ; course_recommendations E (élève) / G (personnel).
-- Droits : aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

-- --- Modifications du professeur ------------------------------------------------------------------------------
-- day : exception d'un jour (sessions 0 à 6, minutes de chaque séance), à la place des jours de la semaine.
--   Exception posée directement (delta null) : valeur absolue. « Changer la date » d'une séance (move_session) crée
--   deux lignes liées par group_id : le jour quitté perd un créneau (delta -1), le jour choisi en gagne un de la même
--   durée (delta +1). Le calcul rejoue les lignes actives d'un jour dans l'ordre de création : plusieurs déplacements
--   peuvent toucher le même jour, et en annuler un, dans n'importe quel ordre, rend exactement l'état sans lui.
--   sessions et minutes d'une ligne de déplacement : valeur du jour juste après le déplacement (affichage).
-- skip : activité retirée du niveau ; order : activité (ou module entier, activity_id null) placée juste avant
-- before_activity_id (en tête si null) ; note : texte affiché à l'élève au-dessus de l'activité.
create table learning.path_adjustments (
    id uuid primary key default gen_random_uuid(),
    path_id uuid not null references learning.paths(id),
    step_id uuid references learning.path_steps(id),
    kind text not null check (kind in ('day', 'skip', 'order', 'note')),
    day date,
    sessions integer check (sessions between 0 and 6),
    minutes integer check (minutes between 10 and 240),
    delta integer check (delta in (-1, 1)),
    activity_id text check (activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(activity_id) <= 120),
    module_id text check (module_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(module_id) <= 120),
    before_activity_id text
        check (before_activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(before_activity_id) <= 120),
    group_id uuid,
    note text check (length(note) <= 500),
    created_by uuid not null,
    created_at timestamptz not null default now(),
    cancelled_at timestamptz,
    cancelled_by uuid,
    check (kind <> 'day' or (day is not null and sessions is not null and step_id is null)),
    check (kind = 'day' or step_id is not null and (activity_id is not null or kind = 'order' and module_id is not null)),
    check (kind <> 'note' or note is not null),
    check ((delta is not null) = (kind = 'day' and group_id is not null)),
    check (delta is null or minutes is not null),
    check (cancelled_at is null or cancelled_at >= created_at)
);
-- Une exception posée directement par jour ; les déplacements s'empilent (rejoués dans l'ordre).
create unique index path_adjustments_day_idx on learning.path_adjustments (path_id, day)
    where kind = 'day' and group_id is null and cancelled_at is null;
create unique index path_adjustments_item_idx on learning.path_adjustments (path_id, kind, coalesce(activity_id, module_id))
    where kind <> 'day' and cancelled_at is null;
create index path_adjustments_path_idx on learning.path_adjustments (path_id, created_at);
create index path_adjustments_group_idx on learning.path_adjustments (group_id) where group_id is not null;

-- --- Ressources du professeur ----------------------------------------------------------------------------------
-- Bibliothèque personnelle : document PDF, image, son (fichier chez Médias, media.teacher_files), lien https ou
-- consigne seule ; réutilisable pour plusieurs élèves ; archivée plutôt que supprimée (elle reste lisible là où elle
-- a déjà été placée). level_code facultatif (prépare EVO-053).
create table learning.teacher_resources (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null,
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    level_code text check (level_code ~ '^[ABC][12]$'),
    kind text not null check (kind in ('document', 'image', 'audio', 'link', 'instruction')),
    title text not null check (length(btrim(title)) between 2 and 120 and length(title) <= 120),
    instructions text not null default '' check (length(instructions) <= 3000),
    -- Lien https sans espace, 2 048 caractères au plus (les expressions de PostgreSQL bornent une répétition à 255).
    url text check (url ~ '^https://[^\s]{4,}$' and length(url) <= 2048),
    file_id uuid,
    estimated_minutes integer not null default 10 check (estimated_minutes between 1 and 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    archived_at timestamptz,
    check ((kind = 'link') = (url is not null)),
    check ((kind in ('document', 'image', 'audio')) = (file_id is not null)),
    check (kind <> 'instruction' or length(btrim(instructions)) > 0)
);
create index teacher_resources_owner_idx on learning.teacher_resources (owner_id, created_at desc);

-- --- Ajouts : ressource du professeur et placement « avant telle activité » ---------------------------------------
-- resource_id sans clé étrangère, comme les autres références : une ressource effacée avec le compte de son auteur
-- (EVO-049) laisse l'ajout en place, affiché « Ressource retirée ».
alter table learning.path_additions
    alter column source_version_id drop not null,
    alter column source_level_code drop not null,
    alter column module_id drop not null,
    add column resource_id uuid,
    add column before_activity_id text
        check (before_activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(before_activity_id) <= 120),
    drop constraint path_additions_placement_check,
    add constraint path_additions_placement_check check (placement in ('next', 'end_of_level', 'before')),
    add constraint path_additions_source_check check ((resource_id is null)
        = (source_version_id is not null and source_level_code is not null and module_id is not null)),
    add constraint path_additions_resource_check check (resource_id is null or activity_id is null),
    add constraint path_additions_before_check check ((placement = 'before') = (before_activity_id is not null));
create index path_additions_resource_idx on learning.path_additions (resource_id) where resource_id is not null;

-- Une ressource placée dans une séance est une activité de genre « resource », terminée par l'élève.
alter table learning.session_activities
    drop constraint session_activities_kind_check,
    add constraint session_activities_kind_check
        check (kind in ('lesson', 'exercise', 'review', 'assessment', 'mission', 'resource')),
    add column resource_id uuid,
    add constraint session_activities_resource_check check ((kind = 'resource') = (resource_id is not null));
create index session_activities_resource_idx on learning.session_activities (resource_id) where resource_id is not null;

-- --- Cours proposés hors planning ------------------------------------------------------------------------------
-- Comme les séquences du Ciné-club : sans effet sur le planning, le contrat ni les durées. Cible : activité ou module
-- d'une version de cours publiée de la langue de l'élève, ou ressource du professeur. Une proposition ouverte par
-- cible ; l'élève l'écarte ou la marque « Terminé ».
create table learning.course_recommendations (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    level_code text check (level_code ~ '^[ABC][12]$'),
    track_version_id uuid,
    module_id text check (module_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(module_id) <= 120),
    activity_id text check (activity_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(activity_id) <= 120),
    resource_id uuid,
    title text not null check (length(title) between 1 and 160),
    recommended_by uuid not null,
    recommended_by_role text not null check (recommended_by_role in ('teacher', 'admin')),
    note text not null default '' check (length(note) <= 300),
    created_at timestamptz not null default now(),
    done_at timestamptz,
    dismissed_at timestamptz,
    check ((resource_id is null) = (track_version_id is not null and module_id is not null)),
    check (resource_id is null or activity_id is null),
    check (done_at is null or done_at >= created_at),
    check (dismissed_at is null or dismissed_at >= created_at)
);
create unique index course_recommendations_open_idx on learning.course_recommendations
    (learner_id, coalesce(resource_id::text, track_version_id::text || '/' || module_id || '/' || coalesce(activity_id, '')))
    where dismissed_at is null and done_at is null;
create index course_recommendations_learner_idx on learning.course_recommendations (learner_id, created_at desc);
create index course_recommendations_resource_idx on learning.course_recommendations (resource_id)
    where resource_id is not null;

-- --- Examen de passage (EVO-017, Q11) ----------------------------------------------------------------------------
-- Règle de la dernière tentative d'examen de fin de niveau annoncée par Évaluations : « passage » (banque d'examens,
-- le niveau suivant attend la réussite) ou « course » (examen du cours, ouverture à la remise). Null : aucune
-- annonce encore (règle « course »).
alter table learning.enrollments
    add column final_exam_rule text check (final_exam_rule in ('course', 'passage'));

-- --- Événements : modifications et propositions -------------------------------------------------------------------
alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation'));

revoke all on learning.path_adjustments, learning.teacher_resources, learning.course_recommendations
    from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        -- Exceptions de jour passées purgées après 90 jours ; ressources et propositions effacées avec le compte.
        grant select, insert, update, delete on learning.path_adjustments, learning.teacher_resources,
            learning.course_recommendations to lingua_learning;
        -- Effacement d'un compte (EVO-049) : données propres de l'élève.
        grant delete on learning.goal_plans, learning.review_cards, learning.card_settings,
            learning.film_recommendations, learning.practice_recommendations to lingua_learning;
    end if;
end;
$$;
