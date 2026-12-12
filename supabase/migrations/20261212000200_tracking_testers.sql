-- EVO-058 · Retours des testeurs.
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - tracking.reports : nouvelle cible « feature » (fonctionnalité du catalogue des testeurs, identifiant
--   « <profil>.<rubrique>.<fonction> ») et nouvelle catégorie « idea » (proposition d'amélioration, sur une
--   fonctionnalité seulement) ; le circuit des signalements (réponse de l'équipe, états, avis au testeur) porte les
--   retours des testeurs, hors de la file « Signalements » ;
-- - tracking.test_results : verdict courant d'un testeur sur une fonctionnalité (« ça marche », « ne marche pas »,
--   « à retester » après une correction annoncée par l'administration) ;
-- - tracking.module_reviews : avis d'un testeur sur un module de cours (note de qualité de 1 à 5, avis, axes
--   d'amélioration), lu puis « pris en compte » par l'administration ; une modification le remet à lire.
-- Sort à l'effacement d'un compte : verdicts et avis du compte **effacés** (E) ; handled_by à null pour un
-- administrateur effacé (A) ; retours « feature » anonymisés comme les autres signalements.

alter table tracking.reports drop constraint reports_category_check;
alter table tracking.reports add constraint reports_category_check
    check (category in ('bug', 'content', 'media', 'inappropriate', 'other', 'idea'));
alter table tracking.reports drop constraint reports_target_kind_check;
alter table tracking.reports add constraint reports_target_kind_check
    check (target_kind in ('activity', 'message', 'question_message', 'screen', 'feature'));
alter table tracking.reports
    add column feature_id text
        check (feature_id ~ '^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$'
            and length(feature_id) <= 120),
    add constraint reports_feature_check check ((target_kind = 'feature') = (feature_id is not null)),
    add constraint reports_idea_check check (category <> 'idea' or target_kind = 'feature');
-- Retours des testeurs : file de l'administration et historique d'une fonctionnalité.
create index reports_feature_idx on tracking.reports (feature_id, created_at desc) where feature_id is not null;

create table tracking.test_results (
    tester_id uuid not null,
    tester_role text not null check (tester_role in ('learner', 'teacher', 'staff', 'admin', 'follower')),
    feature_id text not null
        check (feature_id ~ '^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$'
            and length(feature_id) <= 120),
    verdict text not null check (verdict in ('ok', 'ko', 'retest')),
    updated_at timestamptz not null default now(),
    primary key (tester_id, feature_id)
);
create index test_results_feature_idx on tracking.test_results (feature_id);

create table tracking.module_reviews (
    id uuid primary key default gen_random_uuid(),
    reviewer_id uuid not null,
    reviewer_role text not null check (reviewer_role in ('learner', 'teacher', 'staff', 'admin', 'follower')),
    module_id text not null check (module_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(module_id) <= 120),
    module_title text not null check (char_length(btrim(module_title)) between 1 and 160),
    level_code text check (level_code ~ '^[ABC][12]$'),
    language_id text check (language_id ~ '^[a-z]{2}$'),
    track_version_id uuid,
    rating smallint not null check (rating between 1 and 5),
    opinion text not null default '' check (length(opinion) <= 2000),
    improvements text not null default '' check (length(improvements) <= 2000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    handled_at timestamptz,
    handled_by uuid,                                                  -- null après l'effacement de l'administrateur
    unique (reviewer_id, module_id),
    check (handled_by is null or handled_at is not null)
);
-- Avis d'un module (synthèse de l'administration) et avis à lire (cloche).
create index module_reviews_module_idx on tracking.module_reviews (module_id, updated_at desc);
create index module_reviews_todo_idx on tracking.module_reviews (updated_at) where handled_at is null;
create index module_reviews_handler_idx on tracking.module_reviews (handled_by) where handled_by is not null;

revoke all on tracking.test_results, tracking.module_reviews from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.test_results, tracking.module_reviews to lingua_tracking;
    end if;
end;
$$;
