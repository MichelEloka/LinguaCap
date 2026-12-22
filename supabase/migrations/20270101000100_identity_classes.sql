-- EVO-120 · Classes du professeur et de l'école (Identités), plan .travail/plan-classes-jeux.md §2.1 et §2.2.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (tables neuves seulement).
-- - identity.classes : une classe, son professeur responsable (owner_id), son école (school_id : classe de l'école ; null :
--   classe personnelle d'un professeur seul), son critère (mode target : même niveau visé, niveau fixe ; reached : la
--   classe suit le niveau atteint par la majorité stricte de ses élèves), son niveau (level_code A1 à C2, depuis
--   level_since), sa langue, son nom (2 à 60 caractères, unique sans tenir compte de la casse parmi les classes actives de
--   la même école, ou du même professeur seul) et sa description (500 caractères au plus). Une classe archivée garde sa
--   ligne et ses membres (archive_reason : manual, owner_erased, owner_left, school_deleted) ; client_id rend la
--   création rejouable (POST /classes { clientId }).
-- - identity.class_members : professeurs (5 au plus, le responsable compris) et élèves (60 au plus) d'une classe. Une
--   adhésion close (retrait, élève qui quitte l'école ou son professeur, professeur qui quitte l'école, compte effacé)
--   est effacée : son histoire est portée par les événements identity.class_* (auteur compris).
-- - temps réel (genre « classes ») : toute classe ou adhésion changée le signale aux membres de la classe, aux comptes
--   concernés et à l'administration.
-- Sort à l'effacement d'un compte (route interne /v1/internal/identity/erasure) :
-- - identity.class_members de la personne effacée : **effacées** (E) ;
-- - identity.classes : **gardées** (G : nom, niveau et identifiants appartiennent à la classe) ; classe d'école dont la
--   personne était responsable : confiée au principal de l'école ; classe personnelle : archivée (owner_erased),
--   description vidée ; owner_id, created_by et archived_by restent des identifiants seulement.
-- Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

create table identity.classes (
    id uuid primary key default gen_random_uuid(),
    name text not null constraint classes_name_check check (char_length(btrim(name)) between 2 and 60),
    description text not null default '' constraint classes_description_check check (char_length(description) <= 500),
    school_id uuid references identity.schools (id),
    owner_id uuid not null references identity.profiles (id),
    mode text not null constraint classes_mode_check check (mode in ('target', 'reached')),
    level_code text not null constraint classes_level_check check (level_code ~ '^[ABC][12]$'),
    level_since timestamptz not null default now(),
    language_id text not null default 'de' constraint classes_language_check check (language_id ~ '^[a-z]{2}$'),
    archived_at timestamptz,
    archived_by uuid references identity.profiles (id),
    archive_reason text constraint classes_archive_reason_check
        check (archive_reason in ('manual', 'owner_erased', 'owner_left', 'school_deleted')),
    client_id uuid,
    created_by uuid references identity.profiles (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint classes_archived_check check ((archived_at is null) = (archive_reason is null))
);
create unique index classes_name_idx on identity.classes (coalesce(school_id, owner_id), lower(btrim(name)))
    where archived_at is null;
create unique index classes_client_idx on identity.classes (created_by, client_id) where client_id is not null;
create index classes_school_idx on identity.classes (school_id) where archived_at is null and school_id is not null;
create index classes_owner_idx on identity.classes (owner_id) where archived_at is null;
revoke all on identity.classes from public, anon, authenticated;

create table identity.class_members (
    class_id uuid not null references identity.classes (id),
    profile_id uuid not null references identity.profiles (id),
    role text not null constraint class_members_role_check check (role in ('teacher', 'learner')),
    added_by uuid references identity.profiles (id),
    added_at timestamptz not null default now(),
    primary key (class_id, profile_id)
);
create index class_members_profile_idx on identity.class_members (profile_id);
create index class_members_class_idx on identity.class_members (class_id, role);
revoke all on identity.class_members from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update on identity.classes to lingua_identity;
        grant select, insert, update, delete on identity.class_members to lingua_identity;
    end if;
end $$;

-- Temps réel (genre « classes ») : membres des classes concernées, comptes dont l'adhésion change et administration.
-- tg_argv[0] : classes concernées ; tg_argv[1] : comptes concernés (requêtes sur la table de transition « changed »).
create function lingua_realtime.class_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    classes uuid[];
    people uuid[];
    members uuid[];
begin
    execute tg_argv[0] into classes;
    execute tg_argv[1] into people;
    select coalesce(array_agg(distinct m.profile_id), '{}') into members
    from identity.class_members m where m.class_id = any(coalesce(classes, '{}'));
    perform lingua_realtime.publish(lingua_realtime.admins() || coalesce(people, '{}') || members, 'classes');
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.class_changed() from public, anon, authenticated;
select lingua_realtime.watch('identity.class_members', 'class_changed',
    array['select array_agg(distinct class_id) from changed', 'select array_agg(distinct profile_id) from changed']);
select lingua_realtime.watch('identity.classes', 'class_changed',
    array['select array_agg(distinct id) from changed', 'select array_agg(distinct owner_id) from changed']);
