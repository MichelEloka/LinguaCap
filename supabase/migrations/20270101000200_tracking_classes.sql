-- EVO-120 · Classes dans Suivi : projection des événements identity.class_* (plan .travail/plan-classes-jeux.md §1.3 et
-- §2.1), pour autoriser les pages d'une classe (camarades, classement), les classements des jeux d'une classe (lot B),
-- le signal des quiz en direct (lot C) et les groupes de la messagerie (type class) sans appeler Identités à chaque
-- requête. Additif et compatible avec la version précédente de Suivi (tables neuves, fonction neuve).
-- - tracking.classes : classe projetée (nom, école, responsable, critère, niveau, état active ou archived) ;
-- - tracking.class_members : membres actuels (professeurs et élèves) d'une classe, depuis quand ;
-- - lingua_realtime.class_audience(class) : membres d'une classe (security definer), pour les déclencheurs des autres
--   lots (signal « live » des quiz, groupes de la messagerie).
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) :
-- - **effacés** (E) : ses adhésions projetées (class_members) ;
-- - **gardés** (G) : tracking.classes (nom, niveau et identifiants appartiennent à la classe ; owner_id reste un
--   identifiant).
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).
-- Temps réel : signal « classes » aux membres de la classe et aux comptes dont l'adhésion change.

create table tracking.classes (
    id uuid primary key,
    name text not null default '' check (length(name) <= 160),
    school_id uuid,
    owner_id uuid,
    mode text not null default 'target' check (mode in ('target', 'reached')),
    level_code text check (level_code is null or level_code ~ '^[ABC][12]$'),
    status text not null default 'active' check (status in ('active', 'archived')),
    updated_at timestamptz not null default now()
);
create index classes_school_idx on tracking.classes (school_id) where school_id is not null;

create table tracking.class_members (
    class_id uuid not null,
    profile_id uuid not null,
    role text not null check (role in ('teacher', 'learner')),
    since timestamptz not null default now(),
    primary key (class_id, profile_id)
);
create index class_members_profile_idx on tracking.class_members (profile_id);

revoke all on tracking.classes, tracking.class_members from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.classes, tracking.class_members to lingua_tracking;
    end if;
end;
$$;

-- Membres d'une classe (professeurs et élèves), quel que soit son état : les déclencheurs filtrent eux-mêmes.
create function lingua_realtime.class_audience(class uuid) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select coalesce(array_agg(m.profile_id), '{}') from tracking.class_members m where m.class_id = $1
$$;
revoke all on function lingua_realtime.class_audience(uuid) from public, anon, authenticated;

-- Adhésions et classes (nom, niveau, état) : membres de la classe et comptes dont l'adhésion change.
select lingua_realtime.watch('tracking.class_members', 'changed',
    array['classes', 'users', 'select array_agg(distinct x) from (select c.profile_id as x from changed c
      union select y from changed c cross join unnest(lingua_realtime.class_audience(c.class_id)) as y) as ids']);
select lingua_realtime.watch('tracking.classes', 'changed',
    array['classes', 'users', 'select array_agg(distinct x) from changed c
      cross join unnest(lingua_realtime.class_audience(c.id)) as x']);
