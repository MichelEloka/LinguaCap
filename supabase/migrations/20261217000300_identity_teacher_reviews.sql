-- EVO-073 et EVO-074 · Avis et notes des élèves sur leur professeur.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (tables neuves) :
-- - identity.teacher_reviews : un avis par élève et par professeur (élève actuel ou ancien), note de 1 à 5 étoiles et
--   commentaire facultatif, modifiable à tout moment ; l'administration peut le masquer (motif gardé) ;
-- - identity.review_requests : dernière demande d'avis d'un professeur à un élève (une par élève tous les 30 jours).
-- Sort à l'effacement d'un compte (E) : ses avis donnés ou reçus et ses demandes sont supprimés.

create table identity.teacher_reviews (
    id uuid primary key default gen_random_uuid(),
    teacher_id uuid not null references identity.profiles (id) on delete cascade,
    learner_id uuid not null references identity.profiles (id) on delete cascade,
    rating smallint not null check (rating between 1 and 5),
    comment text not null default '' check (char_length(comment) <= 1000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    hidden_at timestamptz,
    hidden_by uuid references identity.profiles (id) on delete set null,
    hidden_reason text check (hidden_reason is null or char_length(hidden_reason) <= 500),
    unique (teacher_id, learner_id),
    check (teacher_id <> learner_id),
    check ((hidden_at is null) = (hidden_reason is null))
);
create index teacher_reviews_teacher_idx on identity.teacher_reviews (teacher_id, updated_at desc);
create index teacher_reviews_learner_idx on identity.teacher_reviews (learner_id);

create table identity.review_requests (
    teacher_id uuid not null references identity.profiles (id) on delete cascade,
    learner_id uuid not null references identity.profiles (id) on delete cascade,
    requested_at timestamptz not null default now(),
    primary key (teacher_id, learner_id)
);
create index review_requests_learner_idx on identity.review_requests (learner_id);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.teacher_reviews to lingua_identity;
        grant select, insert, update, delete on identity.review_requests to lingua_identity;
    end if;
end $$;
